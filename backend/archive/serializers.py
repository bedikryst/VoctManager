# archive/serializers.py
# ==========================================
# Archive API Serializers
# ==========================================
"""
REST API serializers for the Archive bounded context.

Read shape: PieceSerializer embeds composer + all AI-enriched relations
(movements, translations, recordings, program_notes, editions). One JSON
shape across every consumer — the Archive list, the AI Review tab, the
Materials dashboard.

Write shape: PATCH `/api/pieces/{id}/` accepts the JSON subset described by
[archive.dtos.PieceWriteDTO] plus `composer_id` (UUID). Sub-entities (PDF
editions, recordings, translations) have their own endpoints — never
mutated through PieceSerializer.

Ingestion status is computed at read-time from the attached editions —
a Piece has no status of its own. See [_aggregate_ingestion_status].
"""

import json
from collections.abc import Mapping
from typing import Any, cast
from uuid import UUID

from django.urls import reverse
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from pydantic import ValidationError as PydanticValidationError
from rest_framework import serializers

from core.constants import VoiceLine
from core.voice_labels import voice_line_label

from .annotation_palette import DEFAULT_INK, is_highlighter_ink, normalize_ink, paper_tone
from .annotation_sizes import (
    DEFAULT_HIGHLIGHT_WIDTH,
    DEFAULT_PEN_WIDTH,
    MAX_MARK_SCALE,
    MIN_MARK_SCALE,
)
from .annotation_stamps import get_stamp
from .annotation_voices import InvalidMarkVoices, clean_mark_voices, widens
from .dtos import PieceWriteDTO, VoiceRequirementDTO
from .models import (
    CONDUCTOR_ANNOTATION_LAYER,
    PERSONAL_ANNOTATION_LAYER,
    Annotation,
    AnnotationType,
    Composer,
    IngestionStatus,
    LatinPronunciation,
    Movement,
    Piece,
    PieceVoiceRequirement,
    ProgramNote,
    ProvenanceRecord,
    ProvenanceSource,
    Recording,
    ScoreEdition,
    Track,
    TrackKind,
    Translation,
)
from .score_protection import can_export as edition_can_export
from .score_protection import user_is_manager
from .services.audience_jobs import AudienceJob, audience_job
from .services.ipa import IpaJob, ipa_job, recompute_refusal
from .services.print_text import PrintTextRecommendationSummary, recommendation_summary
from .services.voice_scope import tracks_for_edition, voice_scope


def _edition_can_export(obj: "ScoreEdition", context: Mapping[str, Any]) -> bool:
    """Server-computed export permission for one edition, from licence and the
    requester's role. The frontend renders this bool — it never re-derives the
    policy (see archive.score_protection)."""
    request = context.get('request')
    is_manager = user_is_manager(request.user) if request is not None else False
    return edition_can_export(obj, is_manager=is_manager)


def build_piece_provenance_index(piece: "Piece") -> dict[str, dict[str, Any]]:
    """Latest `ProvenanceRecord` per (object, field) for a piece and its
    AI-enriched children (movements / translations / recordings), in ONE query.

    Keyed `"<object_id>:<field_name>"`, so the AI Review cockpit can show, per
    field, whether the value came from the AI (and at what self-rated
    confidence), from MusicBrainz / Wikidata, or from a human edit — i.e. the
    "AI-suggested vs verified" signal that the provenance log was built for but
    nothing surfaced. Children are read from the prefetch cache (`.all()`), so
    this stays a single extra query on the piece-detail endpoint.
    """
    target_ids: list[Any] = [piece.pk]
    for relation in ('movements', 'translations', 'recordings'):
        target_ids.extend(obj.pk for obj in getattr(piece, relation).all())

    source_labels = dict(ProvenanceSource.choices)
    index: dict[str, dict[str, Any]] = {}
    records = (
        ProvenanceRecord.objects
        .filter(object_id__in=target_ids)
        .order_by('object_id', 'field_name', '-retrieved_at')
    )
    for rec in records:
        key = f"{rec.object_id}:{rec.field_name}"
        if key in index:
            continue  # ordered newest-first; first row per key wins
        index[key] = {
            'source': rec.source,
            'source_display': str(source_labels.get(rec.source, rec.source)),
            'confidence': rec.confidence,
            'model_version': rec.model_version,
            'retrieved_at': rec.retrieved_at.isoformat() if rec.retrieved_at else None,
        }
    return index


def score_download_url(obj: "ScoreEdition", context: Mapping[str, Any]) -> str | None:
    """
    Resolve a ScoreEdition PDF to its authenticated, project-scoped download
    endpoint instead of a bare `/media/` link. Every consumer (manager Archive UI
    and chorister Songbook alike) goes through the same gate, so the raw files can
    be locked behind `internal` in nginx and access re-checked per request.
    """
    if not obj.pdf_file:
        return None
    url = reverse('score-edition-download', kwargs={'pk': obj.id})
    request = context.get('request')
    return request.build_absolute_uri(url) if request else url


# Lowest-status-wins across all attached editions; mirrors what the conductor
# would naturally describe ("we're still extracting" beats "one of three is done").
# Sorted from in-progress → terminal — first match returned.
_INGESTION_STATUS_PRIORITY: tuple[str, ...] = (
    IngestionStatus.EXTRACTING,
    IngestionStatus.ENRICHING,
    IngestionStatus.GENERATING,
    IngestionStatus.PENDING,
    IngestionStatus.FAILED,
    IngestionStatus.AWAITING,
    IngestionStatus.READY,
)


def _aggregate_ingestion_status(piece: Piece) -> str:
    """Derive a single piece-level ingestion status from its editions.

    Pieces with no editions are 'PEND' (manually entered, no AI run yet) so
    that the UI can still show a neutral chip. With editions present, we pick
    the lowest-progress status across all of them — that matches the user's
    mental model: "this piece is whatever the worst-positioned PDF is."
    """
    editions = getattr(piece, '_prefetched_editions', None)
    if editions is None:
        editions = list(piece.editions.all())
    if not editions:
        return IngestionStatus.PENDING

    present = {e.ingestion_status for e in editions}
    for status_value in _INGESTION_STATUS_PRIORITY:
        if status_value in present:
            return status_value
    return IngestionStatus.PENDING


class ComposerSerializer(serializers.ModelSerializer):
    """Serializes Composer entities and their biographical metadata.

    `pieces_count` is annotated by ComposerViewSet.get_queryset; falls back
    to a property lookup when this serializer is used outside the viewset
    (e.g. embedded in PieceSerializer responses).
    """
    full_name = serializers.SerializerMethodField()
    pieces_count = serializers.SerializerMethodField()
    is_orphan = serializers.SerializerMethodField()

    class Meta:
        model = Composer
        fields = [
            'id', 'first_name', 'last_name', 'full_name',
            'birth_year', 'death_year',
            'nationality', 'period', 'bio',
            'portrait_url', 'portrait_license',
            'mbid', 'wikidata_qid', 'aliases',
            'pieces_count', 'is_orphan',
            'created_at', 'updated_at',
        ]
        read_only_fields = [
            'id', 'mbid', 'wikidata_qid',
            'pieces_count', 'is_orphan',
            'created_at', 'updated_at',
        ]

    def get_full_name(self, obj: Composer) -> str:
        return f"{obj.first_name} {obj.last_name}".strip()

    def get_pieces_count(self, obj: Composer) -> int:
        # Prefer the annotated value when present (composer list view).
        annotated = getattr(obj, 'pieces_count_annotated', None)
        if annotated is not None:
            return annotated
        # Fallback: live count. OK for single-composer detail responses.
        return obj.pieces.filter(is_deleted=False).count()

    def get_is_orphan(self, obj: Composer) -> bool:
        return self.get_pieces_count(obj) == 0


def _piece_naming_scope(
    piece: Piece,
    edition_id: UUID | None,
    own_code: str | None = None,
) -> set[str]:
    """Every line a reader of this piece sees at once, inside one arrangement.

    Divisi rows AND practice tracks, because the Archive prints them side by
    side: a requirement badge reading "Tenor" beside a track badge reading
    "Tenor 2" is exactly the contradiction the naming rule exists to prevent.
    The call sheet and the singer's materials compose their scope the same way,
    so one part never reads two ways across surfaces.

    Both lists come from the prefetch when the caller set one up.
    """
    codes = voice_scope(list(piece.voice_requirements.all()), edition_id)
    codes.update(
        track.voice_part
        for track in tracks_for_edition(list(piece.tracks.all()), edition_id)
    )
    if own_code:
        codes.add(own_code)
    return codes


class TrackSerializer(serializers.ModelSerializer):
    """Serializes individual rehearsal tracks with human-readable voice line.

    `original_filename` is the manager's only way to check that the take that
    landed on a line is the take they picked — the stored path is renamed on
    collision, so it proves nothing.

    A tempo giusto take has no voices, so whatever line arrives with it is
    stored as Tutti — flipping an existing take to tempo giusto moves it there
    too, and the practice mixer never sees two claims on one line.
    """
    voice_part_display = serializers.SerializerMethodField()
    audio_file = serializers.FileField(use_url=True)

    class Meta:
        model = Track
        fields = [
            'id', 'piece', 'edition', 'voice_part', 'voice_part_display', 'kind',
            'audio_file', 'original_filename', 'description',
        ]
        read_only_fields = ['original_filename']

    def get_voice_part_display(self, obj: Track) -> str:
        """Named inside the arrangement the track belongs to: a guide track for
        a piece with one tenor line is "Tenor", not "Tenor 1"."""
        return voice_line_label(
            obj.voice_part,
            _piece_naming_scope(obj.piece, obj.edition_id, obj.voice_part),
        )

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        """An edition from another work would silently hide this track from
        every reader — nothing resolves to an arrangement the piece has no
        copy of. Rejected here rather than left to fail quietly downstream."""
        edition = attrs.get('edition') or getattr(self.instance, 'edition', None)
        piece = attrs.get('piece') or getattr(self.instance, 'piece', None)
        if edition is not None and piece is not None and edition.piece_id != piece.pk:
            raise serializers.ValidationError({
                'edition': _('That edition belongs to a different piece.'),
            })
        kind = attrs.get('kind') or getattr(self.instance, 'kind', TrackKind.PRACTICE)
        if kind == TrackKind.TEMPO_GIUSTO:
            attrs['voice_part'] = VoiceLine.TUTTI
        return attrs


class PieceVoiceRequirementSerializer(serializers.ModelSerializer):
    """Serializes vocal arrangement requirements (divisi) for a specific piece."""
    voice_line_display = serializers.SerializerMethodField()

    class Meta:
        model = PieceVoiceRequirement
        fields = ['id', 'piece', 'edition', 'voice_line', 'voice_line_display', 'quantity']

    def get_voice_line_display(self, obj: PieceVoiceRequirement) -> str:
        """Each layer names itself: a row is read against the other rows of its
        own arrangement, so an edition in unison prints "Tenor" while a
        three-part sibling edition keeps "Tenor 1"."""
        return voice_line_label(
            obj.voice_line,
            _piece_naming_scope(obj.piece, obj.edition_id, obj.voice_line),
        )


# ===========================================================================
# AI-enriched nested entities — read-only inside Piece responses
# ===========================================================================
# All four (Movement, Translation, Recording, ProgramNote) are populated by
# the Score Compiler pipeline. They have dedicated future write endpoints —
# inline editing inside Piece would conflate write semantics.

class MovementSerializer(serializers.ModelSerializer):
    """One movement within a multi-movement Piece."""
    class Meta:
        model = Movement
        fields = ['id', 'order_index', 'title', 'tempo_marking',
                  'duration_seconds', 'voicing_override', 'starts_on_page', 'starts_on_edition']
        read_only_fields = fields


class TranslationSerializer(serializers.ModelSerializer):
    """One language translation of a Piece's sung text."""
    class Meta:
        model = Translation
        fields = ['id', 'movement', 'target_language', 'text', 'is_singable', 'translator']
        read_only_fields = fields


class RecordingSerializer(serializers.ModelSerializer):
    """One reference recording (Spotify / YouTube / etc.) for a Piece."""
    source_display = serializers.CharField(source='get_source_display', read_only=True)

    class Meta:
        model = Recording
        fields = ['id', 'source', 'source_display', 'external_id', 'url',
                  'performer', 'year', 'duration_seconds', 'is_featured']
        read_only_fields = fields


class ProgramNoteSerializer(serializers.ModelSerializer):
    """Audience-facing program note for one Piece (canonical or per-project)."""
    class Meta:
        model = ProgramNote
        fields = ['id', 'project', 'language', 'target_tone',
                  'word_count_target', 'content', 'is_approved']
        read_only_fields = ['id', 'project', 'word_count_target']


# ---------------------------------------------------------------------------
# Write serializers for the three AI artifacts the conductor corrects inline.
# The read-only variants above stay embedded in PieceSerializer; these power the
# standalone Movement/Translation/Recording endpoints so a hallucinated movement,
# a wrong translation line, or an irrelevant recording can actually be fixed or
# deleted from the review cockpit.
# ---------------------------------------------------------------------------

class MovementWriteSerializer(serializers.ModelSerializer):
    """Read+write Movement payload for `MovementViewSet`."""
    class Meta:
        model = Movement
        fields = ['id', 'piece', 'order_index', 'title', 'tempo_marking',
                  'duration_seconds', 'voicing_override', 'starts_on_page', 'starts_on_edition']
        read_only_fields = ['id', 'starts_on_edition']


class TranslationWriteSerializer(serializers.ModelSerializer):
    """Read+write Translation payload for `TranslationViewSet`."""
    class Meta:
        model = Translation
        fields = ['id', 'piece', 'movement', 'target_language', 'text', 'is_singable', 'translator']
        read_only_fields = ['id']


class RecordingWriteSerializer(serializers.ModelSerializer):
    """Read+write Recording payload for `RecordingViewSet` — toggle the featured
    pick, drop an irrelevant hit, or paste a hand-picked URL."""
    source_display = serializers.CharField(source='get_source_display', read_only=True)

    class Meta:
        model = Recording
        fields = ['id', 'piece', 'source', 'source_display', 'external_id', 'url',
                  'performer', 'year', 'duration_seconds', 'is_featured']
        read_only_fields = ['id', 'source_display']


class ProgramNoteWriteSerializer(serializers.ModelSerializer):
    """Read+write ProgramNote payload for `ProgramNoteViewSet`. The AI draft is
    solid but occasionally leaves a factual slip or a repeated phrase; this lets
    the conductor fix the note text in place instead of paying for a full
    regenerate. `project`/`word_count_target` stay read-only — scope and length
    target belong to the generator, not the hand-edit."""
    class Meta:
        model = ProgramNote
        fields = ['id', 'piece', 'project', 'language', 'target_tone',
                  'word_count_target', 'content', 'is_approved']
        read_only_fields = ['id', 'project', 'word_count_target']


# Hard limits on stored markup — defensive bounds so a malformed or hostile
# payload can never bloat the row or persist a shape the renderer drops silently.
_MAX_PATHS = 256
_MAX_POINTS_PER_PATH = 8000
_MAX_TEXT_LEN = 2000
_MAX_STROKE_WIDTH = 0.2  # fraction of page width
# `box` is a rehearsal letter or a bar number: the words framed, as engraved.
_NOTE_DISPLAY_MODES = ('pin', 'inline', 'box')
# The shape tool's names for the ink it draws (`ShapeKind` in the editor's
# `lib/shapes.ts`). Descriptive only: a card names a hairpin by it, and print
# draws the paths and ignores it, so a name not on this list is dropped, never
# refused.
_INK_SHAPES = frozenset({
    'ellipse', 'rect', 'line', 'arrow', 'cresc', 'dim', 'slur', 'bracket',
    'wave', 'wave_strong',
})
# The stamps that are instructions to go somewhere: the stand follows them on a
# tap (`lib/stampJumps.ts`), so they alone keep a target set by hand.
_JUMP_STAMPS = frozenset({'ds', 'dc', 'to_coda'})
# A cover's narrowest side, as a share of the page. A drag along a line would
# otherwise store a box with no height: a cover nothing can see or tap.
_MIN_COVER_SIDE = 0.002
# The stored row as a whole, measured as compact JSON. The per-stroke caps above
# still let one row reach megabytes; a pen line held for a minute is about a
# tenth of this.
_MAX_PAYLOAD_BYTES = 256 * 1024


#: The layers no voice addresses: mirror of `layerTakesVoices` on the client.
_VOICELESS_LAYERS = frozenset({PERSONAL_ANNOTATION_LAYER, CONDUCTOR_ANNOTATION_LAYER})

#: The payload field that carries what a placed mark SAYS, per type. Strokes
#: have none: a redrawn line is a move.
_CONTENT_KEYS: dict[str, str] = {
    AnnotationType.COMMENT: 'text',
    AnnotationType.STAMP: 'symbol',
    AnnotationType.LINK: 'target_page',
}


def _payload_word(payload: Any, key: str) -> Any:
    return payload.get(key) if isinstance(payload, Mapping) else None


def _says_something_new(instance: Annotation, changes: Mapping[str, Any]) -> bool:
    """Whether an edit changes what a mark tells its reader.

    A note's words, a stamp's symbol, and where the mark is addressed (its layer,
    its edition, a voice it did not reach before): a mark moved onto the choir's
    layer is new to the choir, and a mark for the tenors opened to the basses is
    new to the basses. A mark has one `content_at`, so the tenors see that mark
    as new again too (`annotation_voices.widens`). Its place, size and ink say
    nothing new, so tidying a page never reads as news, and nor does narrowing
    a mark to fewer voices.
    """
    if changes.get('annotation_type', instance.annotation_type) != instance.annotation_type:
        return True
    if changes.get('layer_name', instance.layer_name) != instance.layer_name:
        return True
    if 'voices' in changes and widens(instance.voices, changes['voices']):
        return True
    edition = changes.get('edition')
    if edition is not None and edition.pk != instance.edition_id:
        return True
    if 'payload' not in changes:
        return False
    key = _CONTENT_KEYS.get(instance.annotation_type)
    if key is None:
        return False
    return _payload_word(changes['payload'], key) != _payload_word(instance.payload, key)


def _clamp01(value: Any) -> float:
    """Coerce to float and clamp into the normalized page box [0, 1]."""
    try:
        return min(1.0, max(0.0, float(value)))
    except (TypeError, ValueError) as exc:
        raise serializers.ValidationError(
            {'payload': _('Coordinates must be numbers.')}
        ) from exc


def _clamp_scale(value: Any) -> float:
    """Coerce a mark's size multiplier into sane bounds; absent/garbage -> 1.0."""
    try:
        return min(MAX_MARK_SCALE, max(MIN_MARK_SCALE, float(value)))
    except (TypeError, ValueError):
        return 1.0


class AnnotationSerializer(serializers.ModelSerializer):
    """
    PDF markup overlay — conductor score annotations (freehand ink, highlighter
    strokes, pinned/inline rehearsal comments). Used both nested-read inside
    ScoreEditionDetailSerializer and as the write payload for AnnotationViewSet,
    hence `edition` is writable here. `created_by` is stamped server-side from
    the request user and never trusted from the client.

    The `payload` shape is validated AND sanitized per `annotation_type` on
    write: coordinates are clamped to the normalized page box, sizes are bounded,
    and the cleaned object is what gets persisted — the DB never holds a shape
    the frontend type-guards would silently discard.

    `color` is checked against the palette here, because that is a fact about the
    data. WHO may write a reserved ink is a fact about the requester, so that
    half lives beside the layer gate in ``AnnotationViewSet._assert_can_write``.
    """
    #: Writable on create so a mark drawn WITHOUT SIGNAL owns its identity from
    #: the first stroke: the reader can then edit or erase it while still offline,
    #: and the replayed POST is idempotent (a reply lost on a dying connection
    #: must not leave two copies of the same pencil line). Declared explicitly —
    #: a ModelSerializer-built pk would carry a UniqueValidator that turns the
    #: replay into a 400; the replay is resolved in
    #: ``AnnotationViewSet.perform_create`` instead, which can tell "mine again"
    #: from "somebody else's id".
    id = serializers.UUIDField(required=False)
    #: The author as a string, the shape the client compares with its own
    #: ``String(user.id)``. A number would make every reader's own marks read
    #: as somebody else's: announced to their author as new, closed to a
    #: leader's edits, hidden from them under the voice filter.
    created_by = serializers.CharField(source='created_by_id', read_only=True, allow_null=True)

    class Meta:
        model = Annotation
        fields = ['id', 'edition', 'page_number', 'annotation_type', 'payload',
                  'color', 'layer_name', 'voices', 'created_by', 'created_at',
                  'updated_at', 'content_at']
        read_only_fields = ['created_by', 'created_at', 'updated_at', 'content_at']

    def update(self, instance: Annotation, validated_data: dict[str, Any]) -> Annotation:
        if _says_something_new(instance, validated_data):
            validated_data['content_at'] = timezone.now()
        # Only the columns this write carries. The instance was read when the
        # request began, and a set-aside or a clear that lands in between must
        # not have its `archived_at` / `is_deleted` written back from that copy.
        for field, value in validated_data.items():
            setattr(instance, field, value)
        instance.save(update_fields=[*validated_data, 'updated_at'])
        return instance

    def validate_color(self, value: str) -> str:
        """Only the palettes' colours, in the palette's own casing. Anything else
        used to persist verbatim — nine characters of whatever the client sent —
        and a colour nothing can render is a mark that prints as a surprise.
        Rows written before this rule are left exactly as they are. Which kind
        may wear a highlighter colour is judged in `validate`, where the kind is
        known."""
        normalized = normalize_ink(value, highlight=True)
        if not normalized:
            raise serializers.ValidationError(_('Unsupported marking colour.'))
        return normalized

    def validate_voices(self, value: Any) -> list[str]:
        try:
            return clean_mark_voices(value)
        except InvalidMarkVoices as exc:
            raise serializers.ValidationError(
                _('Voices must be a list of section letters: S, A, T, B.')
            ) from exc

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        # `id` is an offline-create affordance only. On an edit it is noise at
        # best and a request to move a row onto another row's key at worst, so
        # an existing mark keeps the key it was born with.
        if self.instance is not None:
            attrs.pop('id', None)
        # A private pencil has one reader and the conductor's desk has no
        # singing ones, so neither is addressed to a voice. A mark moved there
        # sheds the voices it was written for, rather than keeping them hidden
        # to come back if it is moved out again.
        layer = attrs.get('layer_name', getattr(self.instance, 'layer_name', None))
        if layer in _VOICELESS_LAYERS and ('voices' in attrs or 'layer_name' in attrs):
            attrs['voices'] = []
        # Each rule below judges only what this write carries, so a row stored
        # before the rule (page 0, a retired stamp) can still be moved and
        # erased by its owner. A move to another edition carries its page with
        # it, so the page is judged against the edition it lands on.
        if 'page_number' in attrs or 'edition' in attrs:
            page_number = attrs.get('page_number', getattr(self.instance, 'page_number', None))
            edition = attrs.get('edition', getattr(self.instance, 'edition', None))
            if page_number is not None:
                self._check_page(page_number, edition)
        # A cover is paper, not ink: its colour is never the writer's to choose,
        # so whatever arrives is stored as the default and the rule below has
        # nothing to judge.
        kind = attrs.get('annotation_type', getattr(self.instance, 'annotation_type', None))
        if kind == AnnotationType.COVER and ('color' in attrs or 'annotation_type' in attrs):
            attrs['color'] = DEFAULT_INK
        # A highlighter colour on anything but a highlight is a pale line nobody
        # can read. A highlight takes either palette: the ones written before
        # the highlighter had colours of its own are in inks.
        if 'color' in attrs or 'annotation_type' in attrs:
            color = attrs.get('color', getattr(self.instance, 'color', ''))
            kind = attrs.get('annotation_type', getattr(self.instance, 'annotation_type', None))
            if kind != AnnotationType.HIGHLIGHT and is_highlighter_ink(color):
                raise serializers.ValidationError(
                    {'color': _('This colour is for the highlighter only.')}
                )
        # On PATCH either field may be absent; resolve the effective pair so the
        # payload is always validated against the type it will be stored under.
        touches_shape = 'payload' in attrs or 'annotation_type' in attrs
        if not touches_shape:
            return attrs
        atype = attrs.get(
            'annotation_type', getattr(self.instance, 'annotation_type', None)
        )
        payload = attrs.get('payload', getattr(self.instance, 'payload', None))
        cleaned = self._clean_payload(
            atype, payload, attrs.get('edition', getattr(self.instance, 'edition', None)),
        )
        if len(json.dumps(cleaned, separators=(',', ':'))) > _MAX_PAYLOAD_BYTES:
            raise serializers.ValidationError(
                {'payload': _('This marking is too large to store.')}
            )
        attrs['payload'] = cleaned
        return attrs

    @staticmethod
    def _check_page(page_number: int, edition: ScoreEdition | None) -> None:
        """Pages count from 1, and stop at the edition's last page once
        ingestion has counted them (0 or null means not counted yet)."""
        if page_number < 1:
            raise serializers.ValidationError(
                {'page_number': _('Pages are numbered from 1.')}
            )
        if edition is not None and edition.page_count and page_number > edition.page_count:
            raise serializers.ValidationError(
                {'page_number': _('This edition has no such page.')}
            )

    def _clean_payload(
        self, atype: str | None, payload: Any, edition: ScoreEdition | None,
    ) -> dict[str, Any]:
        if not isinstance(payload, Mapping):
            raise serializers.ValidationError(
                {'payload': _('Payload must be an object.')}
            )
        if atype == AnnotationType.FREEHAND:
            cleaned = self._clean_strokes(payload, default_width=DEFAULT_PEN_WIDTH)
            shape = payload.get('shape')
            if isinstance(shape, str) and shape in _INK_SHAPES:
                cleaned['shape'] = shape
            return cleaned
        if atype == AnnotationType.HIGHLIGHT:
            return self._clean_strokes(payload, default_width=DEFAULT_HIGHLIGHT_WIDTH)
        if atype == AnnotationType.COMMENT:
            return self._clean_comment(payload)
        if atype == AnnotationType.STAMP:
            return self._clean_stamp(payload, edition)
        if atype == AnnotationType.LINK:
            return self._clean_link(payload, edition)
        if atype == AnnotationType.COVER:
            return self._clean_cover(payload)
        raise serializers.ValidationError(
            {'annotation_type': _('Unsupported annotation type.')}
        )

    def _clean_strokes(
        self, payload: Mapping[str, Any], *, default_width: float,
    ) -> dict[str, Any]:
        raw_paths = payload.get('paths')
        if not isinstance(raw_paths, (list, tuple)) or not raw_paths:
            raise serializers.ValidationError(
                {'payload': _('Freehand payload requires a non-empty "paths" list.')}
            )
        if len(raw_paths) > _MAX_PATHS:
            raise serializers.ValidationError(
                {'payload': _('Too many strokes in one marking.')}
            )
        cleaned_paths: list[list[list[float]]] = []
        for path in raw_paths:
            if not isinstance(path, (list, tuple)) or not path:
                raise serializers.ValidationError(
                    {'payload': _('Each stroke must be a non-empty list of points.')}
                )
            if len(path) > _MAX_POINTS_PER_PATH:
                raise serializers.ValidationError(
                    {'payload': _('A stroke has too many points.')}
                )
            cleaned_points: list[list[float]] = []
            for point in path:
                if not isinstance(point, (list, tuple)) or len(point) != 2:
                    raise serializers.ValidationError(
                        {'payload': _('Each point must be an [x, y] pair.')}
                    )
                cleaned_points.append([_clamp01(point[0]), _clamp01(point[1])])
            cleaned_paths.append(cleaned_points)
        try:
            width = float(payload.get('width', default_width))
        except (TypeError, ValueError) as exc:
            raise serializers.ValidationError(
                {'payload': _('Stroke width must be a number.')}
            ) from exc
        width = min(_MAX_STROKE_WIDTH, max(0.0005, width))
        return {'paths': cleaned_paths, 'width': width}

    def _clean_comment(self, payload: Mapping[str, Any]) -> dict[str, Any]:
        text = payload.get('text')
        if not isinstance(text, str) or not text.strip():
            raise serializers.ValidationError(
                {'payload': _('A comment requires non-empty text.')}
            )
        display = payload.get('display', 'pin')
        if display not in _NOTE_DISPLAY_MODES:
            display = 'pin'
        cleaned: dict[str, Any] = {
            'x': _clamp01(payload.get('x')),
            'y': _clamp01(payload.get('y')),
            'text': text.strip()[:_MAX_TEXT_LEN],
            'display': display,
            'scale': _clamp_scale(payload.get('scale', 1.0)),
        }
        # Set in the dynamics' face, so a typed "più mosso" passes for engraving.
        # A strict boolean or nothing: "false" is a truthy string.
        italic = payload.get('italic')
        if isinstance(italic, bool):
            cleaned['italic'] = italic
        return cleaned

    def _clean_stamp(
        self, payload: Mapping[str, Any], edition: ScoreEdition | None,
    ) -> dict[str, Any]:
        """A symbol at a point. D.S., D.C. and To Coda may also carry where
        they lead, set by hand on the stand where it cannot pair them with a
        Segno or Coda; any other symbol drops a target, and print ignores it."""
        symbol = payload.get('symbol')
        if not isinstance(symbol, str) or not symbol.strip():
            raise serializers.ValidationError(
                {'payload': _('A stamp requires a "symbol" code.')}
            )
        symbol = symbol.strip()[:40]
        # A symbol print cannot draw prints nothing where the conductor expected
        # a mark. The row's own symbol passes, so moving a stamp whose symbol
        # was retired is not a write of that symbol.
        if get_stamp(symbol) is None and symbol != self._stored_symbol():
            raise serializers.ValidationError(
                {'payload': _('Unknown stamp symbol.')}
            )
        cleaned: dict[str, Any] = {
            'x': _clamp01(payload.get('x')),
            'y': _clamp01(payload.get('y')),
            'symbol': symbol,
            'scale': _clamp_scale(payload.get('scale', 1.0)),
        }
        if symbol in _JUMP_STAMPS and payload.get('target_page') is not None:
            cleaned['target_page'] = self._target_page(payload, edition)
            cleaned['target_y'] = _clamp01(payload.get('target_y', 0.0))
        return cleaned

    @staticmethod
    def _target_page(payload: Mapping[str, Any], edition: ScoreEdition | None) -> int:
        """Where a jump leads, judged like a mark's own page: from 1, and no
        further than the edition's last page once ingestion has counted them."""
        target = payload.get('target_page')
        if isinstance(target, float) and target.is_integer():
            target = int(target)
        if not isinstance(target, int) or isinstance(target, bool):
            raise serializers.ValidationError(
                {'payload': _('A jump link requires a target page.')}
            )
        if target < 1 or (edition is not None and edition.page_count and target > edition.page_count):
            raise serializers.ValidationError(
                {'payload': _('This edition has no such page.')}
            )
        return target

    def _clean_link(
        self, payload: Mapping[str, Any], edition: ScoreEdition | None,
    ) -> dict[str, Any]:
        """A jump from where it sits to a page of the same edition, at a height
        on that page."""
        return {
            'x': _clamp01(payload.get('x')),
            'y': _clamp01(payload.get('y')),
            'target_page': self._target_page(payload, edition),
            'target_y': _clamp01(payload.get('target_y', 0.0)),
        }

    @staticmethod
    def _clean_cover(payload: Mapping[str, Any]) -> dict[str, Any]:
        """A rectangle of paper: its top-left corner and its size, on the page
        and never thinner than a sliver. A side that would run off the page is
        cut at the edge; one too thin grows back inside the page. `tone` is the
        paper colour the editor read round the box; anything but a light paper
        is dropped, and the cover is white."""
        x = _clamp01(payload.get('x'))
        y = _clamp01(payload.get('y'))
        w = _clamp01(payload.get('w'))
        h = _clamp01(payload.get('h'))
        w = max(_MIN_COVER_SIDE, min(w, 1.0 - x))
        h = max(_MIN_COVER_SIDE, min(h, 1.0 - y))
        cleaned: dict[str, Any] = {
            'x': min(x, 1.0 - w),
            'y': min(y, 1.0 - h),
            'w': w,
            'h': h,
        }
        tone = paper_tone(payload.get('tone'))
        if tone:
            cleaned['tone'] = tone
        return cleaned

    def _stored_symbol(self) -> str | None:
        instance = self.instance
        if not isinstance(instance, Annotation) or instance.annotation_type != AnnotationType.STAMP:
            return None
        stored = instance.payload.get('symbol') if isinstance(instance.payload, Mapping) else None
        return stored if isinstance(stored, str) else None


# ===========================================================================
# Edition serializers (read + write + upload)
# ===========================================================================

class PieceEditionSummarySerializer(serializers.ModelSerializer):
    """Lean ScoreEdition payload embedded in Piece read responses.

    Powers the PDF download list and per-edition status chips inside the
    Archive editor. The full review payload (with annotations + sha256) is
    only served from the ScoreEdition detail endpoint.
    """
    pdf_file = serializers.SerializerMethodField()
    can_export = serializers.SerializerMethodField()
    page_one = serializers.SerializerMethodField()
    ingestion_status_display = serializers.CharField(
        source='get_ingestion_status_display', read_only=True,
    )

    class Meta:
        model = ScoreEdition
        fields = [
            'id', 'pdf_file', 'can_export', 'page_one', 'original_filename', 'publisher',
            'edition_year', 'editor_name', 'page_count',
            'is_default', 'license_type', 'copies_owned',
            'stand_whole_page', 'stand_whole_page_suggested',
            'ingestion_status', 'ingestion_status_display',
            'ingestion_progress', 'ingestion_cost_cents', 'ingestion_error',
            'created_at', 'updated_at',
        ]
        # The method fields are read-only by nature and must not appear in
        # read_only_fields, so list the model fields explicitly.
        read_only_fields = [
            f for f in fields if f not in ('pdf_file', 'can_export', 'page_one')
        ]

    def get_pdf_file(self, obj: ScoreEdition) -> str | None:
        return score_download_url(obj, self.context)

    def get_can_export(self, obj: ScoreEdition) -> bool:
        return _edition_can_export(obj, self.context)

    def get_page_one(self, obj: ScoreEdition) -> str | None:
        """The manager-only route to the stored raster, versioned by the file's
        name so a browser may keep it for good; null while there is none."""
        if not obj.page_one:
            return None
        url = reverse('score-edition-page-one', kwargs={'pk': obj.id})
        version = (obj.page_one.name or '').rsplit('/', 1)[-1]
        request = self.context.get('request')
        absolute = request.build_absolute_uri(url) if request else url
        return f"{absolute}?v={version}"


class ScoreEditionListSerializer(serializers.ModelSerializer):
    """Lean ScoreEdition list payload — used by the Archive upload queue."""
    piece_title = serializers.CharField(source='piece.title', read_only=True, default='')
    composer_name = serializers.SerializerMethodField()
    ingestion_status_display = serializers.CharField(
        source='get_ingestion_status_display', read_only=True,
    )

    class Meta:
        model = ScoreEdition
        fields = [
            'id', 'original_filename', 'publisher', 'edition_year',
            'page_count', 'is_default', 'stand_whole_page',
            'piece', 'piece_title', 'composer_name',
            'ingestion_status', 'ingestion_status_display', 'ingestion_progress',
            'ingestion_run_started_at',
            'ingestion_cost_cents', 'ingestion_cost_cents_lifetime', 'ingestion_error',
            'created_at', 'updated_at',
        ]
        read_only_fields = fields

    def get_composer_name(self, obj: ScoreEdition) -> str:
        if not obj.piece or not obj.piece.composer:
            return ''
        c = obj.piece.composer
        return f"{c.first_name} {c.last_name}".strip()


class ScoreEditionDetailSerializer(serializers.ModelSerializer):
    """Full ScoreEdition payload — includes annotations and SHA-256.

    Also the write surface for edition metadata (manager PATCH): publisher,
    edition_year, editor_name, is_default, the licence fields
    (license_type / copies_owned) and the stand layout (stand_whole_page) are
    all writable here."""
    pdf_file = serializers.SerializerMethodField()
    can_export = serializers.SerializerMethodField()
    annotations = serializers.SerializerMethodField()
    ingestion_status_display = serializers.CharField(
        source='get_ingestion_status_display', read_only=True,
    )

    class Meta:
        model = ScoreEdition
        fields = [
            'id', 'pdf_file', 'can_export', 'original_filename', 'page_count',
            'publisher', 'edition_year', 'editor_name', 'is_default',
            'license_type', 'copies_owned',
            'stand_whole_page', 'stand_whole_page_suggested',
            'sha256', 'uploaded_by',
            'piece', 'annotations',
            'ingestion_status', 'ingestion_status_display', 'ingestion_progress',
            'ingestion_run_started_at',
            'ingestion_cost_cents', 'ingestion_cost_cents_lifetime', 'ingestion_error',
            'created_at', 'updated_at',
        ]
        # `pdf_file` / `can_export` (declared method fields) are read-only by
        # nature; never list them in read_only_fields or DRF raises an assertion.
        read_only_fields = [
            'id', 'page_count', 'sha256', 'uploaded_by',
            # The analysis's answer; only `stand_whole_page` is the librarian's.
            'stand_whole_page_suggested',
            'piece', 'annotations',
            'ingestion_status', 'ingestion_status_display', 'ingestion_progress',
            'ingestion_run_started_at',
            'ingestion_cost_cents', 'ingestion_cost_cents_lifetime', 'ingestion_error',
            'created_at', 'updated_at',
        ]

    def get_pdf_file(self, obj: ScoreEdition) -> str | None:
        return score_download_url(obj, self.context)

    def get_can_export(self, obj: ScoreEdition) -> bool:
        return _edition_can_export(obj, self.context)

    def get_annotations(self, obj: ScoreEdition) -> list[dict[str, Any]]:
        # The edition read carries the conductor-facing layers only. Personal
        # pencil marks (any user's) never ride along an edition payload — they
        # are served exclusively by AnnotationViewSet, which scopes them to
        # their owner. Marks the conductor set aside are off the page here too.
        qs = (
            obj.annotations
            .filter(archived_at__isnull=True)
            .exclude(layer_name=PERSONAL_ANNOTATION_LAYER)
            .order_by('created_at')
        )
        return list(AnnotationSerializer(qs, many=True).data)


class ScoreEditionUploadSerializer(serializers.Serializer):
    """Multipart payload — pdf_file plus optional descriptive metadata."""
    pdf_file = serializers.FileField(required=True)
    original_filename = serializers.CharField(max_length=255, required=False, allow_blank=True)
    publisher = serializers.CharField(max_length=120, required=False, allow_blank=True)
    edition_year = serializers.IntegerField(required=False, allow_null=True)
    editor_name = serializers.CharField(max_length=120, required=False, allow_blank=True)
    is_default = serializers.BooleanField(required=False, default=False)
    # When uploading a PDF for an *existing* Piece, the resolver step is
    # skipped — the caller already knows the work identity. Untyped Pieces
    # (no PDFs yet) get this from the manual-create flow; AI-discovered
    # Pieces get it from the resolver. Either way the FK is set explicitly.
    piece_id = serializers.UUIDField(required=False, allow_null=True)
    # The Latin pronunciation the uploader wants this score's guide in. Only a
    # Latin piece whose guide this upload writes is affected; blank keeps the
    # German one the analysis writes.
    latin_system = serializers.ChoiceField(
        choices=LatinPronunciation.choices, required=False, allow_blank=True,
    )


# ===========================================================================
# Piece — the aggregate root serializer
# ===========================================================================

# Fields the manager can edit by hand from the Archive editor.
# Sub-entities (editions, recordings, translations, movements, program_notes)
# go through their own endpoints.
_PIECE_WRITABLE_FIELDS: tuple[str, ...] = (
    'title',
    'composer_id',
    'arranger',
    'language',
    'estimated_duration',
    'voicing',
    'description',
    'lyrics_original',
    'lyrics_ipa',
    'composition_year',
    'epoch',
    'opus_catalog',
    'musical_key',
    'starting_pitches',
    'text_source',
    'voice_requirements',
)

# Bounds for the `starting_pitches` rehearsal payload.
_MAX_STARTING_PITCHES = 12
_MAX_VOICE_LABEL_LEN = 16


class PieceSerializer(serializers.ModelSerializer):
    """
    Single read+write serializer for the Piece aggregate root.

    Read shape: nested composer + all AI-enriched relations + editions list.
    Ingestion status is derived from editions.

    Write shape: send any subset of [_PIECE_WRITABLE_FIELDS] as JSON.
    `composer_id` (UUID) sets the composer FK. `voice_requirements` is a
    JSON list of `{voice_line, quantity}` objects — replaces the prior
    `requirements_data` write-only field with a same-named, same-shape field
    that round-trips cleanly with the read payload.
    """
    composer = ComposerSerializer(read_only=True)
    composer_id = serializers.PrimaryKeyRelatedField(
        source='composer',
        queryset=Composer.objects.all(),
        write_only=True,
        required=False,
        allow_null=True,
    )

    tracks = TrackSerializer(many=True, read_only=True)
    voice_requirements_read = PieceVoiceRequirementSerializer(
        source='voice_requirements', many=True, read_only=True,
    )
    voice_requirements = serializers.JSONField(write_only=True, required=False)

    movements = MovementSerializer(many=True, read_only=True)
    translations = TranslationSerializer(many=True, read_only=True)
    recordings = RecordingSerializer(many=True, read_only=True)
    program_notes = ProgramNoteSerializer(many=True, read_only=True)
    editions = PieceEditionSummarySerializer(many=True, read_only=True)

    epoch_display = serializers.CharField(source='get_epoch_display', read_only=True)
    ingestion_status = serializers.SerializerMethodField()
    ingestion_status_display = serializers.SerializerMethodField()
    # Per-field source attribution (AI / MusicBrainz / verified) + confidence.
    # Only populated on the piece-detail endpoint (review cockpit) — see
    # `PieceViewSet.get_serializer_context` — so the list stays a single query.
    provenance = serializers.SerializerMethodField()
    # Whether the card offers "Przelicz wymowę": decided here, from the saved
    # record the recompute will read, so the card never re-implements the rule.
    lyrics_ipa_recomputable = serializers.SerializerMethodField()
    # The running or just-failed recompute the card polls; detail endpoint only.
    lyrics_ipa_job = serializers.SerializerMethodField()
    # The same for a programme note and a translation the cockpit asked for.
    program_note_job = serializers.SerializerMethodField()
    translation_job = serializers.SerializerMethodField()
    # The analysis's view on printing the sung text in a score book, with
    # whether it still speaks for the current lyrics. The manager's own
    # decision is the writable `print_text_choice`.
    print_text_recommendation = serializers.SerializerMethodField()

    class Meta:
        model = Piece
        fields = [
            'id',
            'title',
            'composer', 'composer_id',
            'arranger',
            'language',
            'estimated_duration',
            'voicing',
            'description',
            'lyrics_original',
            'lyrics_ipa',
            'lyrics_ipa_system',
            'lyrics_ipa_recomputable',
            'lyrics_ipa_job',
            'composition_year',
            'epoch', 'epoch_display',
            'opus_catalog',
            'musical_key',
            'starting_pitches',
            'text_source',
            'mbid_work',
            'print_text_choice',
            'print_text_recommendation',
            # Derived
            'ingestion_status', 'ingestion_status_display',
            'provenance',
            # Read-only nested relations
            'tracks',
            'voice_requirements',          # write-only
            'voice_requirements_read',     # read-only mirror
            'movements',
            'translations',
            'translation_job',
            'recordings',
            'program_notes',
            'program_note_job',
            'editions',
            # Audit
            'created_at', 'updated_at',
        ]
        read_only_fields = [
            'id', 'mbid_work', 'lyrics_ipa_system', 'created_at', 'updated_at',
        ]

    # ---- Derived fields ----------------------------------------------------

    def get_lyrics_ipa_recomputable(self, obj: Piece) -> bool:
        return recompute_refusal(obj) is None

    def get_lyrics_ipa_job(self, obj: Piece) -> IpaJob | None:
        # Same gate as provenance: one cache read per piece is fine on the card,
        # not across the whole archive list.
        if not self.context.get('include_provenance'):
            return None
        return ipa_job(obj.pk)

    def get_program_note_job(self, obj: Piece) -> AudienceJob | None:
        if not self.context.get('include_provenance'):
            return None
        return audience_job('program_note', obj.pk)

    def get_translation_job(self, obj: Piece) -> AudienceJob | None:
        if not self.context.get('include_provenance'):
            return None
        return audience_job('translation', obj.pk)

    def get_print_text_recommendation(self, obj: Piece) -> PrintTextRecommendationSummary | None:
        return recommendation_summary(obj)

    def get_ingestion_status(self, obj: Piece) -> str:
        return _aggregate_ingestion_status(obj)

    def get_ingestion_status_display(self, obj: Piece) -> str:
        code = _aggregate_ingestion_status(obj)
        return str(dict(IngestionStatus.choices).get(code, code))

    def get_provenance(self, obj: Piece) -> dict[str, Any]:
        # Gated: skip the extra query on list responses (many pieces, no review).
        if not self.context.get('include_provenance'):
            return {}
        return build_piece_provenance_index(obj)

    # ---- Write validation --------------------------------------------------

    def validate_starting_pitches(self, value: Any) -> list[dict[str, Any]]:
        """
        Sanitize the rehearsal pitch list: ordered `{voice, note, octave}`
        entries, top voice first. `note` is a chromatic index (0=C … 11=B/H) so
        the client never has to parse pitch spellings; `octave` follows
        scientific pitch notation. The cleaned list is what gets persisted.
        """
        if not isinstance(value, list):
            raise serializers.ValidationError(
                _('starting_pitches must be a list of pitch entries.'),
            )
        if len(value) > _MAX_STARTING_PITCHES:
            raise serializers.ValidationError(
                _('Too many voices in starting_pitches (max %(max)d).')
                % {'max': _MAX_STARTING_PITCHES},
            )
        cleaned: list[dict[str, Any]] = []
        for entry in value:
            if not isinstance(entry, Mapping):
                raise serializers.ValidationError(
                    _('Each starting pitch must be an object.'),
                )
            voice = entry.get('voice')
            if not isinstance(voice, str) or not voice.strip():
                raise serializers.ValidationError(
                    _('Each starting pitch requires a voice label.'),
                )
            try:
                note = int(entry.get('note'))  # type: ignore[arg-type]
                octave = int(entry.get('octave'))  # type: ignore[arg-type]
            except (TypeError, ValueError) as exc:
                raise serializers.ValidationError(
                    _('Pitch note and octave must be numbers.'),
                ) from exc
            if not 0 <= note <= 11:
                raise serializers.ValidationError(
                    _('Pitch note must be a chromatic index 0-11.'),
                )
            if not 1 <= octave <= 7:
                raise serializers.ValidationError(
                    _('Pitch octave must be between 1 and 7.'),
                )
            cleaned.append({
                'voice': voice.strip()[:_MAX_VOICE_LABEL_LEN],
                'note': note,
                'octave': octave,
            })
        return cleaned

    def validate_voice_requirements(self, value: Any) -> list[dict[str, Any]] | None:
        """Validate the list-of-{voice_line, quantity} payload via Pydantic.

        Multipart uploads serialise nested JSON as a string; accept both raw
        lists and JSON strings so the form doesn't have to know the transport.
        """
        if value is None or value == '':
            return None

        if isinstance(value, str):
            try:
                value = json.loads(value)
            except json.JSONDecodeError as exc:
                raise serializers.ValidationError(
                    'voice_requirements must be valid JSON.',
                ) from exc

        if not isinstance(value, list):
            raise serializers.ValidationError(
                'voice_requirements must be a list of {voice_line, quantity} objects.',
            )

        validated: list[dict[str, Any]] = []
        # Keyed per arrangement: the same line may exist once on the piece-wide
        # layer and once inside an edition — that is an override, not a clash.
        seen: set[tuple[Any, str]] = set()
        duplicates: set[str] = set()
        for index, requirement in enumerate(value):
            if not isinstance(requirement, dict):
                raise serializers.ValidationError({
                    str(index): 'Requirement entries must be objects.',
                })
            try:
                dto = VoiceRequirementDTO(**requirement)
            except PydanticValidationError as exc:
                clean = exc.errors(include_url=False, include_input=False, include_context=False)
                raise serializers.ValidationError({str(index): cast("list[Any]", clean)}) from exc
            key = (dto.edition_id, dto.voice_line)
            if key in seen:
                duplicates.add(dto.voice_line)
            seen.add(key)
            validated.append(dto.model_dump(mode='json'))

        if duplicates:
            raise serializers.ValidationError(
                f"voice_requirements contains duplicate voice lines: "
                f"{', '.join(sorted(duplicates))}.",
            )
        return validated

    # ---- DTO assembly ------------------------------------------------------

    def to_dto(self, instance: Piece | None = None) -> PieceWriteDTO:
        """Assemble a PieceWriteDTO from validated data, defaulting from the instance for PATCH."""
        vd = self.validated_data

        req_dtos: tuple[VoiceRequirementDTO, ...] | None = None
        if 'voice_requirements' in vd and vd['voice_requirements'] is not None:
            req_dtos = tuple(
                VoiceRequirementDTO(
                    voice_line=req['voice_line'],
                    quantity=req['quantity'],
                    edition_id=req.get('edition_id'),
                )
                for req in vd['voice_requirements']
            )

        composer_id = None
        if 'composer' in vd:
            composer_id = vd['composer'].id if vd['composer'] else None
        elif instance is not None and instance.composer_id:
            composer_id = instance.composer_id

        def pick(field: str, default: Any) -> Any:
            return vd.get(field, getattr(instance, field, default) if instance else default)

        return PieceWriteDTO(
            title=pick('title', ''),
            composer_id=composer_id,
            arranger=pick('arranger', ''),
            language=pick('language', ''),
            estimated_duration=pick('estimated_duration', None),
            voicing=pick('voicing', ''),
            description=pick('description', ''),
            lyrics_original=pick('lyrics_original', ''),
            lyrics_ipa=pick('lyrics_ipa', ''),
            composition_year=pick('composition_year', None),
            epoch=pick('epoch', ''),
            opus_catalog=pick('opus_catalog', ''),
            musical_key=pick('musical_key', ''),
            text_source=pick('text_source', ''),
            starting_pitches=pick('starting_pitches', []),
            voice_requirements=req_dtos,
        )
