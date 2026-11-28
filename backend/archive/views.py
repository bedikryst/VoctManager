# archive/views.py
"""
===============================================================================
Archive API ViewSets (Controllers)
===============================================================================
Domain: Archive
Description: 
    REST API boundary. Strictly enforces 'Thin Controller' architecture. 
    All complex business logic, aggregate validations, and state mutations 
    are delegated to the Domain Service Layer (services.py).

Standards: SaaS 2026, RFC 7807 (Global Exception Handling), Aggregate Roots.
===============================================================================
"""

import logging
import uuid
from collections.abc import Mapping
from datetime import datetime, timedelta
from typing import Any

from django.core.cache import cache
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.db.models import Count, Max, Q
from django.http import FileResponse, Http404
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.utils.translation import gettext as _
from django_filters.rest_framework import DjangoFilterBackend
from pydantic import ValidationError as PydanticValidationError
from rest_framework import permissions, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError
from rest_framework.generics import get_object_or_404
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.request import Request
from rest_framework.response import Response

from core.exceptions import format_pydantic_validation_errors, make_error_response
from core.permissions import IsManager, user_is_manager
from core.request_utils import client_payload, request_user, truthy_flag
from roster.permissions import led_piece_ids
from roster.queries import (
    artist_live_piece_ids,
    reader_section_letters,
    user_has_live_access_to_piece,
)

from . import services
from .annotation_palette import is_reserved_ink
from .dtos import PieceVoiceLayoutBulkDTO
from .models import (
    CONDUCTOR_ANNOTATION_LAYER,
    LEADER_ANNOTATION_LAYER,
    PERSONAL_ANNOTATION_LAYER,
    SHARED_ANNOTATION_LAYER,
    Annotation,
    AnnotationReadState,
    Composer,
    IngestionStatus,
    Movement,
    Piece,
    PieceVoiceRequirement,
    ProgramNote,
    Recording,
    ScoreEdition,
    Track,
    Translation,
)
from .serializers import (
    AnnotationSerializer,
    ComposerSerializer,
    MovementWriteSerializer,
    PieceSerializer,
    PieceVoiceRequirementSerializer,
    ProgramNoteWriteSerializer,
    RecordingWriteSerializer,
    ScoreEditionDetailSerializer,
    ScoreEditionListSerializer,
    ScoreEditionUploadSerializer,
    TrackSerializer,
    TranslationWriteSerializer,
)
from .services import composers, enrichment, provenance
from .services.field_edits import EditSuperseded, FieldEdit, Scalar
from .services.ingestion import (
    DispatchRefused,
    IngestionPreconditionError,
    cancel_ingestion,
    dispatch_ipa_recompute,
    dispatch_program_note,
    dispatch_translation,
    ingestion_is_available,
    start_ingestion,
)
from .services.ipa import DEFAULT_LATIN_SYSTEM
from .services.management import PROVENANCE_TRACKED_FIELDS
from .signals import piece_material_updated_event
from .tasks import live_preview_cache_key

logger = logging.getLogger(__name__)


# Thin module-local alias; the flag parser itself is shared with roster's views.
_truthy = truthy_flag


class ComposerViewSet(viewsets.ModelViewSet):
    """
    Endpoint for managing musical composers and arrangers.

    Manager-only (read + write): the raw repertoire archive is a back-office
    resource. Choristers receive composer/biography data exclusively through the
    project-scoped materials dashboard, never by browsing the whole library. The
    list endpoint annotates `pieces_count` so the composers page can show
    "Bach: 12 utworów" without a separate query.
    """
    serializer_class = ComposerSerializer
    permission_classes = [permissions.IsAuthenticated, IsManager]

    def get_queryset(self):
        return Composer.objects.annotate(
            pieces_count_annotated=Count(
                'pieces', filter=Q(pieces__is_deleted=False),
            ),
        ).order_by('last_name', 'first_name')

    @transaction.atomic
    def perform_update(self, serializer) -> None:
        """A hand edit stamps MANUAL provenance on each field it changed, which
        is what keeps a correction safe from a forced MusicBrainz refresh."""
        before = {name: getattr(serializer.instance, name) for name in serializer.validated_data}
        composer = serializer.save()
        actor = _actor_email(self.request)
        for name, previous in before.items():
            if getattr(composer, name) != previous:
                provenance.record_manual(target=composer, field_name=name, actor_email=actor)

    # -----------------------------------------------------------------
    # Custom actions
    # -----------------------------------------------------------------

    @action(detail=True, methods=['post'], url_path='merge_into/(?P<target_id>[^/.]+)')
    def merge_into(self, request, pk=None, target_id=None):
        """
        Merge this composer (source) into `target_id` and soft-delete the
        source: pieces, the target's missing data with its provenance, and the
        source's spellings as aliases (`services.composers.merge_composers`).
        Used to consolidate duplicates ingestion failed to dedupe, e.g.
        "J.S. Bach" and "Johann Sebastian Bach".

        Refuses to merge a composer into itself or into a deleted target.
        """
        source = self.get_object()
        try:
            target = Composer.objects.get(id=target_id)
            composers.merge_composers(source=source, target=target)
        except composers.MergeRefused as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except (Composer.DoesNotExist, DjangoValidationError):
            return Response(
                {'detail': f'Target composer {target_id} not found.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        # Re-annotate so pieces_count reflects the merged total.
        annotated = self.get_queryset().get(id=target.id)
        return Response(ComposerSerializer(annotated).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=['post'], url_path='refresh_mb')
    def refresh_mb(self, request, pk=None):
        """
        Re-pull MusicBrainz + Wikidata data for this composer.

        Modes (pass `?force=true` or body `{"force": true}`):
          * default — fill ONLY blank fields; existing data is untouched.
          * force   — also overwrite canonical fields with fresh external
                      values, EXCEPT any field a conductor edited by hand.

        Returns a diagnostic payload so a no-op is explained rather than
        looking like a silent failure: which fields were filled / overwritten /
        skipped, the resolved mbid + Wikidata QID, and which sources responded.
        """
        composer = self.get_object()
        force = _truthy(request.query_params.get('force')) or _truthy(
            request.data.get('force') if hasattr(request.data, 'get') else None
        )

        report = enrichment.refresh_composer(composer, force=force)
        if report.status == enrichment.STATUS_NO_NAME:
            return Response(
                {'detail': 'Composer has no name — cannot resolve.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Re-annotate so pieces_count is included in the response.
        annotated = self.get_queryset().filter(id=composer.id).first()
        return Response(
            {
                'composer': ComposerSerializer(annotated or composer).data,
                # `fields_filled` keeps its original meaning (every field that
                # changed) for backward compatibility with existing clients.
                'fields_filled': report.changed,
                'fields_overwritten': report.fields_overwritten,
                'fields_skipped_existing': report.fields_skipped_existing,
                'status': report.status,
                'mbid': report.mbid,
                'wikidata_qid': report.wikidata_qid,
                'sources': {
                    'musicbrainz': report.mbz_responded,
                    'wikidata': report.wiki_responded,
                },
            },
            status=status.HTTP_200_OK,
        )

    def destroy(self, request, *args, **kwargs):
        """Refuse to delete composers that still own pieces — safer than
        cascading the FK or silently orphaning sub-entities."""
        composer = self.get_object()
        pieces_count = composer.pieces.filter(is_deleted=False).count()
        if pieces_count > 0:
            return Response(
                {
                    'detail': (
                        f'Cannot delete composer with {pieces_count} associated pieces. '
                        f'Reassign or merge first.'
                    ),
                    'pieces_count': pieces_count,
                },
                status=status.HTTP_409_CONFLICT,
            )
        return super().destroy(request, *args, **kwargs)


_CHILD_EDITS = {
    'movement': (Movement, MovementWriteSerializer, ('title', 'tempo_marking'), 'title'),
    'translation': (Translation, TranslationWriteSerializer, ('text', 'translator'), 'text'),
    'program_note': (ProgramNote, ProgramNoteWriteSerializer, ('content',), None),
    'recording': (Recording, RecordingWriteSerializer, ('is_featured',), None),
}


class PieceViewSet(viewsets.ModelViewSet):
    """
    Core aggregate root endpoint for managing the musical repertoire.
    Strictly delegates all state mutations to ArchiveManagementService.
    """
    queryset = (
        Piece.objects
        .select_related('composer')
        .prefetch_related(
            'tracks',
            'voice_requirements',
            'movements',
            'translations',
            'recordings',
            'program_notes',
            'editions',
        )
        .all()
    )
    serializer_class = PieceSerializer
    permission_classes = [permissions.IsAuthenticated, IsManager]

    def get_serializer_context(self) -> dict:
        # Concrete dict: DRF stubs surface the base context as a read-only
        # Mapping, which blocks the keyed assignment + dict return below.
        ctx = dict(super().get_serializer_context())
        # Per-field provenance is one extra query; only the single-piece review
        # surfaces (detail / write responses) need it, never the list.
        ctx['include_provenance'] = self.action in (
            'retrieve', 'create', 'update', 'partial_update', 'verify_field',
            'recompute_ipa', 'generate_program_note', 'generate_translation', 'edit_field',
        )
        return ctx

    def create(self, request, *args, **kwargs) -> Response:
        serializer = PieceSerializer(data=request.data, context=self.get_serializer_context())
        serializer.is_valid(raise_exception=True)
        dto = serializer.to_dto()
        piece = services.ArchiveManagementService.create_piece(dto=dto)
        if 'print_text_choice' in serializer.validated_data:
            services.ArchiveManagementService.set_print_text_choice(
                piece, serializer.validated_data['print_text_choice'],
            )
        return Response(self.get_serializer(piece).data, status=status.HTTP_201_CREATED)

    def _locked_piece(self, request: Request, pk: str) -> Piece:
        piece = get_object_or_404(Piece.objects.select_for_update(), pk=pk)
        self.check_object_permissions(request, piece)
        return piece

    @transaction.atomic
    def update(self, request, *args, **kwargs) -> Response:
        partial = kwargs.pop('partial', False)
        instance = self._locked_piece(request, kwargs['pk'])
        serializer = PieceSerializer(
            instance, data=request.data, partial=partial,
            context=self.get_serializer_context(),
        )
        serializer.is_valid(raise_exception=True)
        piece = instance
        if 'print_text_choice' in serializer.validated_data:
            piece = services.ArchiveManagementService.set_print_text_choice(
                piece, serializer.validated_data['print_text_choice'],
            )
        # A PATCH carrying only the print-text choice stops here: the full
        # metadata save would stamp `updated_at` and age every score book
        # holding the piece.
        only_choice = set(serializer.validated_data) == {'print_text_choice'}
        if not (partial and only_choice):
            dto = serializer.to_dto(instance=piece)
            piece = services.ArchiveManagementService.update_piece(
                piece=piece, dto=dto, actor_email=_actor_email(request),
            )
        return Response(self.get_serializer(piece).data)

    def _field_edit(self, piece: Piece, kind: str, field: str, object_id: str) -> tuple[
        FieldEdit, type[serializers.ModelSerializer],
    ]:
        if kind == 'piece' and not object_id and field in (*PROVENANCE_TRACKED_FIELDS, 'composer_id'):
            return FieldEdit(piece, field, field in PROVENANCE_TRACKED_FIELDS), PieceSerializer
        if kind in _CHILD_EDITS and object_id:
            model, serializer, fields, tracked = _CHILD_EDITS[kind]
            if field in fields:
                target = get_object_or_404(
                    model._default_manager.select_for_update(), pk=object_id, piece=piece,
                )
                return FieldEdit(target, field, field == tracked), serializer
        raise ValidationError({'field': _('That field cannot be edited here.')})

    @action(detail=True, methods=['patch', 'post'])
    @transaction.atomic
    def edit_field(self, request: Request, pk: str) -> Response:
        """Commit one scalar or redeem the receipt from that exact commit."""
        piece = self._locked_piece(request, pk)
        data = client_payload(request.data)
        field = str(data.get('field') or '')
        kind = str(data.get('kind') or 'piece')
        object_id = str(data.get('object_id') or '')
        try:
            edit, serializer_class = self._field_edit(piece, kind, field, object_id)
        except DjangoValidationError as exc:
            raise ValidationError({'object_id': _('Invalid object identifier.')}) from exc

        user_id = str(request_user(request).pk)
        receipt = None
        if request.method == 'POST':
            try:
                edit.undo(piece, user_id, str(data.get('receipt') or ''))
            except EditSuperseded:
                return make_error_response(
                    request, status_code=status.HTTP_409_CONFLICT, error_code='edit_superseded',
                    detail=_('The edit can no longer be undone.'),
                )
        else:
            if 'value' not in data:
                raise ValidationError({'value': _('A value is required.')})
            serializer = serializer_class(edit.target, data={field: data['value']}, partial=True)
            serializer.is_valid(raise_exception=True)
            if field == 'composer_id':
                composer = serializer.validated_data['composer']
                value: Scalar = str(composer.pk) if composer else None
            else:
                value = serializer.validated_data[field]
            if edit.value() != value:
                previous = edit.previous()
                edit.write(value)
                if edit.tracked:
                    provenance.record_manual(target=edit.target, field_name=field, actor_email=_actor_email(request))
                receipt = edit.receipt(piece, user_id, previous)

        return Response({'piece': self.get_serializer(piece).data, 'receipt': receipt})

    @action(detail=False, methods=['put'], url_path='voice-requirements')
    def voice_requirements(self, request) -> Response:
        """One divisi stamped onto many pieces, as one act.

        Most of a choir's repertoire shares a layout, so the archive lets the
        manager select pieces and write the piece-wide layer to all of them
        at once. One transaction: a sweep half-written after a dropped
        connection would leave no trace of which pieces it reached.
        """
        try:
            dto = PieceVoiceLayoutBulkDTO(**client_payload(request.data))
        except PydanticValidationError as e:
            return make_error_response(
                request,
                status_code=status.HTTP_400_BAD_REQUEST,
                error_code="validation_error",
                detail="The submitted data is invalid.",
                validation_errors=format_pydantic_validation_errors(e),
            )

        pieces = list(Piece.objects.filter(pk__in=dto.piece_ids))
        if len(pieces) != len(dto.piece_ids):
            raise Http404("One of the submitted ids names a piece that does not exist.")

        updated = services.ArchiveManagementService.set_piece_wide_voice_requirements(
            pieces=pieces, requirements=dto.voice_requirements,
        )
        return Response(
            {'updated': updated, 'piece_ids': [str(piece.pk) for piece in pieces]},
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=['post'], url_path='generate_program_note')
    def generate_program_note(self, request, pk=None):
        """
        Generate (or, with `?force=true`, regenerate) the AI programme note for
        this piece on demand, optionally in a `language` (pl / en / fr) and a
        `tone` (accessible / scholarly / devotional). Program notes are no longer
        produced eagerly at ingest — the conductor asks for one from the review
        cockpit when wanted. Answers 202 with the piece, whose
        `program_note_job` the cockpit polls until it clears.
        """
        piece = self.get_object()
        data = request.data if hasattr(request.data, 'get') else {}
        force = _truthy(request.query_params.get('force')) or _truthy(data.get('force'))
        language = request.query_params.get('language') or data.get('language')
        tone = request.query_params.get('tone') or data.get('tone')
        try:
            dispatch_program_note(
                piece, force=force, language=language or None, tone=tone or None,
            )
        except IngestionPreconditionError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(self.get_serializer(piece).data, status=status.HTTP_202_ACCEPTED)

    @action(detail=True, methods=['post'], url_path='generate_translation')
    def generate_translation(self, request, pk=None):
        """Add an AI prose translation of the sung text in one audience
        language — the cockpit's "Przetłumacz". Body: ``{"language": "pl"|"en"|"fr"}``.
        Answers 202 with the piece, whose `translation_job` the cockpit polls
        until it clears. Every refusal carries an ``error_code`` the cockpit
        words itself.
        """
        piece = self.get_object()
        data = request.data if hasattr(request.data, 'get') else {}
        language = str(data.get('language') or '').strip().lower()
        try:
            dispatch_translation(piece, language=language)
        except DispatchRefused as exc:
            return make_error_response(
                request, status_code=exc.status, error_code=exc.code, detail=exc.message,
            )
        return Response(self.get_serializer(piece).data, status=status.HTTP_202_ACCEPTED)

    @action(detail=True, methods=['post'], url_path='verify_field')
    @transaction.atomic
    def verify_field(self, request, pk=None):
        """Mark one AI-extracted field as human-verified — the review cockpit's
        "this is already correct" affordance. Stamps MANUAL provenance without
        touching the value, flipping the field's chip AI → verified.

        Body: ``{"field": "<name>", "object_id": "<uuid>"?}``. ``object_id``
        defaults to the piece; pass a movement/translation id to verify a child.
        """
        piece = self._locked_piece(request, pk)
        data = request.data if hasattr(request.data, 'get') else {}
        field = str(data.get('field') or '').strip()
        object_id = str(data.get('object_id') or '').strip()
        if not field:
            return Response(
                {'detail': _('Field is required.')},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            services.ArchiveManagementService.verify_piece_field(
                piece=piece, field=field, object_id=object_id,
                actor_email=_actor_email(request),
            )
        except (ValueError, DjangoValidationError):
            return Response(
                {'detail': _('That field cannot be verified.')},
                status=status.HTTP_400_BAD_REQUEST,
            )
        piece.refresh_from_db()
        return Response(self.get_serializer(piece).data)

    @action(detail=True, methods=['post'], url_path='recompute_ipa')
    @transaction.atomic
    def recompute_ipa(self, request, pk=None):
        """Re-derive a Latin piece's IPA guide in a chosen pronunciation system
        — the card's "Przelicz wymowę". Runs in Celery; answers 202 with the
        piece, whose `lyrics_ipa_job` the card polls until it clears.

        Body: ``{"system": "germanic"|"italianate"|"classical",
        "replace_manual": bool}``. A hand-edited guide answers 409
        (``error_code: hand_edited``) until the request repeats with
        ``replace_manual``. Every refusal carries an ``error_code`` the card
        words itself.
        """
        piece = self._locked_piece(request, pk)
        data = request.data if hasattr(request.data, 'get') else {}
        system = str(data.get('system') or DEFAULT_LATIN_SYSTEM)
        try:
            dispatch_ipa_recompute(
                piece, system=system, replace_manual=_truthy(data.get('replace_manual')),
            )
        except DispatchRefused as exc:
            return make_error_response(
                request, status_code=exc.status, error_code=exc.code, detail=exc.message,
            )
        return Response(self.get_serializer(piece).data, status=status.HTTP_202_ACCEPTED)


class TrackViewSet(viewsets.ModelViewSet):
    """
    Endpoint for managing individual rehearsal audio tracks.
    """
    # The two prefetches are not decoration: a track's label is read against
    # its arrangement's divisi AND its sibling takes, so serializing one
    # without them costs two queries per row.
    queryset = (
        Track.objects
        .select_related('piece')
        .prefetch_related('piece__voice_requirements', 'piece__tracks')
        .all()
    )
    serializer_class = TrackSerializer
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['piece', 'voice_part', 'edition']
    permission_classes = [permissions.IsAuthenticated, IsManager]

    def create(self, request, *args, **kwargs) -> Response:
        """
        Delegates Track creation (and potential future audio-processing side-effects) 
        to the Domain Service Layer.
        """
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        track = services.ArchiveManagementService.create_track(serializer.validated_data)

        # Both the body and the headers are rendered from the SAVED row. A
        # serializer that was never saved represents its own `validated_data`,
        # and a plain dict has no `.piece` for the display fields to name the
        # voice line against.
        output = self.get_serializer(track)
        return Response(
            output.data,
            status=status.HTTP_201_CREATED,
            headers=self.get_success_headers(output.data),
        )

    def perform_update(self, serializer) -> None:
        """A replaced file replaces its name too.

        `original_filename` exists so a manager can tell which take landed on a
        line; a name left over from the previous upload is worse than none,
        because it reads as evidence. The field is read-only on the serializer,
        so it is stamped here rather than accepted from the client.
        """
        upload = serializer.validated_data.get('audio_file')
        name = getattr(upload, 'name', None)
        serializer.save(**({'original_filename': name[:255]} if name else {}))

    def perform_destroy(self, instance) -> None:
        """Ensures safe deletion via service layer."""
        services.ArchiveManagementService.delete_track(instance)


class PieceVoiceRequirementViewSet(viewsets.ReadOnlyModelViewSet):
    """
    Endpoint for viewing vocal arrangement requirements (divisi) per piece.
    
    ARCHITECTURAL RULE (Aggregate Roots):
    Write operations are explicitly disabled here (`ReadOnlyModelViewSet`). 
    Voice requirements are strictly sub-entities of a 'Piece'. They must never 
    be mutated independently of their parent to prevent orphaned records and 
    domain state corruption. Mutate them via PieceViewSet (`PieceWriteDTO`).
    """
    queryset = (
        PieceVoiceRequirement.objects
        .select_related('piece')
        .prefetch_related('piece__voice_requirements', 'piece__tracks')
        .all()
    )
    serializer_class = PieceVoiceRequirementSerializer
    permission_classes = [permissions.IsAuthenticated, IsManager]


# ===========================================================================
# AI artifacts — inline correction endpoints for the Review cockpit
# ===========================================================================
# Movements, translations and recordings are the AI's most error-prone outputs
# (a hallucinated movement, a wrong translation line, an irrelevant recording).
# They used to be read-only inside the Piece payload with nowhere to fix them.
# These manager-only endpoints let the conductor correct or delete them during
# review; editing a movement/translation by hand stamps MANUAL provenance so the
# field's chip flips from "AI-suggested" to "verified".
#
#   GET/POST           /api/archive/movements/        (?piece=<uuid>)
#   PATCH/DELETE       /api/archive/movements/{id}/
#   …likewise translations, recordings.
# ===========================================================================

def _actor_email(request) -> str:
    user = request_user(request)
    return getattr(user, 'email', '') or ''


class MovementViewSet(viewsets.ModelViewSet):
    """Inline CRUD for movements (manager-only). Editing stamps MANUAL provenance."""
    queryset = Movement.objects.select_related('piece').order_by('piece', 'order_index')
    serializer_class = MovementWriteSerializer
    permission_classes = [permissions.IsAuthenticated, IsManager]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['piece']

    @transaction.atomic
    def perform_update(self, serializer) -> None:
        serializer.instance = get_object_or_404(Movement.objects.select_for_update(), pk=serializer.instance.pk)
        current = serializer.instance
        previous = current.title
        piece = serializer.validated_data.get('piece')
        page = serializer.validated_data.get('starts_on_page', current.starts_on_page)
        stays_with_piece = piece is None or piece.pk == current.piece_id
        movement = serializer.save(
            starts_on_edition_id=current.starts_on_edition_id if stays_with_piece and page else None,
        )
        if movement.title != previous:
            provenance.record_manual(target=movement, field_name='title', actor_email=_actor_email(self.request))

    def perform_destroy(self, instance) -> None:
        instance.delete()  # SoftDeleteModel soft-delete


class TranslationViewSet(viewsets.ModelViewSet):
    """Inline CRUD for translations (manager-only). Editing stamps MANUAL provenance."""
    queryset = Translation.objects.select_related('piece').order_by('target_language')
    serializer_class = TranslationWriteSerializer
    permission_classes = [permissions.IsAuthenticated, IsManager]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['piece', 'target_language']

    @transaction.atomic
    def perform_update(self, serializer) -> None:
        serializer.instance = get_object_or_404(Translation.objects.select_for_update(), pk=serializer.instance.pk)
        previous = serializer.instance.text
        translation = serializer.save()
        if translation.text != previous:
            provenance.record_manual(target=translation, field_name='text', actor_email=_actor_email(self.request))

    def perform_destroy(self, instance) -> None:
        instance.delete()  # SoftDeleteModel soft-delete


class RecordingViewSet(viewsets.ModelViewSet):
    """Inline CRUD for reference recordings (manager-only): toggle the featured
    pick, drop an irrelevant hit, or add a hand-picked one."""
    queryset = Recording.objects.select_related('piece').order_by('-is_featured')
    serializer_class = RecordingWriteSerializer
    permission_classes = [permissions.IsAuthenticated, IsManager]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['piece', 'source']

    def perform_destroy(self, instance) -> None:
        instance.delete()  # SoftDeleteModel soft-delete


class ProgramNoteViewSet(viewsets.ModelViewSet):
    """Inline edit/delete for programme notes (manager-only).

    The AI draft is good but occasionally leaves a factual slip or a repeated
    phrase; this lets the conductor correct the note text in place instead of
    paying for a full regenerate. Unlike movements/translations the note is not
    a chip-backed field (it is shown in full, not summarised behind a provenance
    chip), so a hand-edit here deliberately does NOT stamp provenance — there is
    no AI baseline row to contrast against, and no chip that would read it."""
    queryset = ProgramNote.objects.select_related('piece').order_by('-created_at')
    serializer_class = ProgramNoteWriteSerializer
    permission_classes = [permissions.IsAuthenticated, IsManager]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['piece', 'project', 'language']

    def perform_destroy(self, instance) -> None:
        instance.delete()  # SoftDeleteModel soft-delete


# ===========================================================================
# Score Package Compiler — ScoreEdition endpoint
# ===========================================================================
# REST surface for the conductor's review workflow (Phase 3 UI):
#
#   POST   /api/archive/editions/                multipart upload + dispatch
#   GET    /api/archive/editions/                list (lean payload)
#   GET    /api/archive/editions/{id}/           detail (full nested payload)
#   PATCH  /api/archive/editions/{id}/           edit edition-level fields
#   DELETE /api/archive/editions/{id}/           soft-delete
#   POST   /api/archive/editions/{id}/approve/   mark AWAITING → READY
#   POST   /api/archive/editions/{id}/reingest/  re-run the pipeline
#   POST   /api/archive/editions/{id}/cancel/    stop an in-flight ingestion
#   GET    /api/archive/editions/active/         every in-flight ingestion
#   GET    /api/archive/editions/orphans/        ingestions that died piece-less
#
# Per-field edits to piece / composer / movements / etc. go through their
# existing dedicated endpoints (/api/pieces/, /api/composers/) — this
# ViewSet stays focused on the edition + workflow control actions.
# ===========================================================================

class FolioRuleSerializer(serializers.Serializer):
    first = serializers.IntegerField(min_value=1)
    last = serializers.IntegerField(min_value=1)
    parity = serializers.ChoiceField(choices=("all", "odd", "even"))
    mode = serializers.ChoiceField(choices=("cover", "keep"))
    x = serializers.FloatField(min_value=0, max_value=1)
    y = serializers.FloatField(min_value=0, max_value=1)
    w = serializers.FloatField(min_value=0.00001, max_value=1)
    h = serializers.FloatField(min_value=0.00001, max_value=1)
    tone = serializers.RegexField(r"^#[0-9a-fA-F]{6}$", default="#ffffff")

    def validate(self, attrs):
        if not (
            attrs["first"] <= attrs["last"] <= self.context["page_count"]
            and attrs["x"] + attrs["w"] <= 1.000001
            and attrs["y"] + attrs["h"] <= 1.000001
        ):
            raise ValidationError(_("The selection must stay inside the edition."))
        return attrs


class ScoreEditionViewSet(viewsets.ModelViewSet):
    """
    Edition lifecycle endpoint. Thin controller — delegates ingestion
    dispatch to `services.ingestion.start_ingestion` and never calls
    `tasks.s()` chains directly.
    """
    permission_classes = [permissions.IsAuthenticated, IsManager]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['ingestion_status', 'piece']
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    # A library page asks for one image per row at once, so the per-user rate
    # would refuse a long list; the route is manager-only and serves a few KB.
    @action(detail=True, methods=["get"], url_path="page-one", throttle_classes=[])
    def page_one(self, request, pk=None) -> FileResponse:
        """The top of the edition's first page, as the library row shows it. The
        serializer versions the URL by the file's name, so the browser keeps it."""
        edition = get_object_or_404(ScoreEdition.objects.only('id', 'page_one'), pk=pk)
        if not edition.page_one:
            raise Http404
        try:
            handle = edition.page_one.open('rb')
        except (FileNotFoundError, OSError):
            raise Http404 from None
        response = FileResponse(handle, content_type='image/webp')
        response['Cache-Control'] = 'private, max-age=31536000, immutable'
        return response

    @action(detail=True, methods=["get", "put"], url_path="folio-review")
    def folio_review(self, request, pk=None):
        from roster.score_folio_review import automatic_folio_boxes

        edition = self.get_object()
        # The detector reads the whole PDF, so it runs before the row lock and
        # is cached per file; the editor draws its boxes beside the manager's.
        detected_sha = edition.sha256
        automatic = automatic_folio_boxes(edition)
        with transaction.atomic():
            edition = ScoreEdition.objects.select_for_update().get(pk=edition.pk)
            if edition.sha256 != detected_sha:
                automatic = None
            rules = edition.reviewed_folios()
            if request.method == "PUT":
                if request.data.get("sha256") != edition.sha256 or request.data.get("previous") != rules:
                    return Response({"detail": _("The edition changed. Reopen the preview.")}, status=409)
                serializer: serializers.ListSerializer = serializers.ListSerializer(
                    child=FolioRuleSerializer(), max_length=1000, data=request.data.get("rules"),
                    context={"page_count": edition.page_count or 0},
                )
                serializer.is_valid(raise_exception=True)
                rules = serializer.validated_data
                edition.folio_review = {"sha256": edition.sha256, "rules": rules}
                edition.save(update_fields=["folio_review"])
            return Response({
                "sha256": edition.sha256,
                "rules": rules,
                "pages": edition.page_count or 0,
                # None: the file could not be read, so nothing automatic is known.
                "automatic": automatic,
            })

    def get_queryset(self):
        return (
            ScoreEdition.objects
            .select_related('piece', 'piece__composer', 'uploaded_by')
            .prefetch_related(
                'piece__movements',
                'piece__translations',
                'piece__recordings',
                'piece__program_notes',
                'piece__voice_requirements',
            )
            .order_by('-created_at')
        )

    def get_serializer_class(self):
        if self.action == 'create':
            return ScoreEditionUploadSerializer
        if self.action == 'list':
            return ScoreEditionListSerializer
        return ScoreEditionDetailSerializer

    def create(self, request, *args, **kwargs):
        """
        Upload a PDF and dispatch ingestion. The Workflow A pipeline:
          1. Extracts text from the first pages of the PDF.
          2. Identifies title/composer via Claude.
          3. Resolves / creates the canonical Piece and Composer.
          4. Generates movements, lyrics, IPA, program note.
          5. Looks up Spotify / YouTube recordings.
          6. Transitions status to AWAITING for conductor review.
        """
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        vd = serializer.validated_data

        # Fail fast on a missing pipeline prerequisite BEFORE persisting a row,
        # so an unconfigured deploy returns a clear, stable error instead of a
        # bare 400 and a trail of orphaned, un-processable editions.
        if not ingestion_is_available():
            logger.error("ingestion_unavailable: ANTHROPIC_API_KEY is not configured")
            return make_error_response(
                request,
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                error_code="ingestion_unavailable",
                detail="Automatic score processing is temporarily unavailable.",
            )

        uploaded_file = vd['pdf_file']
        # Optional: pre-attached piece when uploading from inside an
        # existing-piece editor. The pipeline's resolver step then skips
        # MusicBrainz lookup and reuses this FK.
        target_piece = None
        if vd.get('piece_id'):
            try:
                target_piece = Piece.objects.get(id=vd['piece_id'])
            except Piece.DoesNotExist:
                return make_error_response(
                    request,
                    status_code=status.HTTP_400_BAD_REQUEST,
                    error_code="piece_not_found",
                    detail=f"Piece {vd['piece_id']} not found.",
                )
        edition = ScoreEdition.objects.create(
            piece=target_piece,
            pdf_file=uploaded_file,
            original_filename=vd.get('original_filename') or uploaded_file.name,
            publisher=vd.get('publisher', ''),
            edition_year=vd.get('edition_year'),
            editor_name=vd.get('editor_name', ''),
            is_default=vd.get('is_default', False),
            sha256='',
            page_count=0,
            uploaded_by=request.user if request.user.is_authenticated else None,
        )

        try:
            ticket = start_ingestion(edition, latin_system=vd.get('latin_system') or '')
        except IngestionPreconditionError as exc:
            logger.warning("ingestion_dispatch_failed edition=%s err=%s", edition.id, exc)
            # Never leave an un-processable orphan behind.
            edition.delete()
            return make_error_response(
                request,
                status_code=status.HTTP_400_BAD_REQUEST,
                error_code="ingestion_precondition",
                detail=str(exc),
            )

        edition.refresh_from_db()
        body = ScoreEditionDetailSerializer(edition, context={'request': request}).data
        body['celery_task_id'] = ticket.celery_task_id
        return Response(body, status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        # Block full PUT on file-bearing rows; PATCH only for metadata.
        return Response(
            {'detail': 'Full replacement not allowed. Use PATCH or upload a new edition.'},
            status=status.HTTP_405_METHOD_NOT_ALLOWED,
        )

    def partial_update(self, request, *args, **kwargs):
        """Metadata-only PATCH (never the file). The detail serializer's writable
        set — publisher / edition_year / editor_name / is_default and the licence
        fields (license_type / copies_owned) — is the whole editable surface; the
        PDF, sha256 and ingestion state stay read-only."""
        instance = self.get_object()
        serializer = ScoreEditionDetailSerializer(
            instance, data=request.data, partial=True, context={'request': request},
        )
        serializer.is_valid(raise_exception=True)
        # Write only the columns this request names. The ingestion worker writes
        # status, progress, cost and the analysis suggestion on the same row while
        # the card stays open, and a full-row save would put back what
        # `get_object` read before the worker's last step.
        changed = list(serializer.validated_data)
        for field, value in serializer.validated_data.items():
            setattr(instance, field, value)
        if changed:
            instance.save(update_fields=[*changed, 'updated_at'])
        return Response(
            ScoreEditionDetailSerializer(instance, context={'request': request}).data,
            status=status.HTTP_200_OK,
        )

    def perform_destroy(self, instance: ScoreEdition) -> None:
        # Inherit SoftDeleteModel soft-delete (sets is_deleted=True).
        instance.delete()

    @action(detail=True, methods=['post'])
    def approve(self, request, pk=None):
        """
        Conductor approves AI extractions. Flips AWAITING → READY.
        Refuses to approve a FAILED or in-progress edition.
        """
        edition = self.get_object()
        if edition.ingestion_status != IngestionStatus.AWAITING:
            return Response(
                {
                    'detail': f'Cannot approve edition in status '
                              f'{edition.get_ingestion_status_display()!r}. '
                              f'Only AWAITING editions can be approved.',
                },
                status=status.HTTP_409_CONFLICT,
            )
        edition.ingestion_status = IngestionStatus.READY
        edition.save(update_fields=['ingestion_status', 'updated_at'])
        # Approval is the "identity is now confirmed" moment — so it is the
        # right trigger to generate the audience programme note (which is
        # deliberately kept OUT of the ingestion chain, to avoid writing prose
        # from un-reviewed AI identity). Only when none exists yet, so re-approve
        # never regenerates over a conductor's note. Best-effort: a note-dispatch
        # hiccup (missing key, budget) must never block the approval itself — the
        # cockpit's manual "Generuj notkę" button remains as the fallback.
        if edition.piece_id and not ProgramNote.objects.filter(
            piece_id=edition.piece_id, project__isnull=True,
        ).exists():
            try:
                dispatch_program_note(edition.piece)
            except IngestionPreconditionError as exc:
                logger.info(
                    "archive.approve note_skipped edition=%s reason=%s",
                    edition.id, exc,
                )
        # Notify project participants — approval is when materials become safe
        # to circulate (vs AWAITING which is mid-review and may still hallucinate).
        if edition.piece_id:
            piece_material_updated_event.send(
                sender=self.__class__, piece=edition.piece, kind="score",
            )
        return Response(
            ScoreEditionDetailSerializer(edition, context={'request': request}).data,
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=['post'])
    def reingest(self, request, pk=None):
        """
        Re-run the ingestion pipeline. Use after editing prompt text or to
        recover from a transient external-API failure. Resets cost counter.

        Pass `?force=true` to dispatch even if the edition status looks
        mid-pipeline — useful when a previous chain died silently (Celery
        crash / dead worker) and the row is stuck in EXTR / ENRI / GENR.
        """
        edition = self.get_object()
        force = str(request.query_params.get('force', '')).lower() in ('1', 'true', 'yes')
        try:
            ticket = start_ingestion(edition, force=force)
        except IngestionPreconditionError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        edition.refresh_from_db()
        body = ScoreEditionDetailSerializer(edition, context={'request': request}).data
        body['celery_task_id'] = ticket.celery_task_id
        return Response(body, status=status.HTTP_202_ACCEPTED)

    @action(detail=True, methods=['post'])
    def cancel(self, request, pk=None):
        """
        Cooperatively cancel an in-flight ingestion (wrong PDF, changed mind).
        Marks the edition FAILED immediately and stops the chain at its next
        task boundary so no further AI spend is incurred. 409 if already
        terminal (nothing to cancel).
        """
        edition = self.get_object()
        try:
            cancel_ingestion(edition)
        except IngestionPreconditionError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_409_CONFLICT)
        return Response(
            ScoreEditionDetailSerializer(edition, context={'request': request}).data,
            status=status.HTTP_200_OK,
        )

    @action(detail=False, methods=['get'])
    def active(self, request):
        """Every in-flight (non-terminal) ingestion across the archive.

        Powers the persistent "AI w toku" panel: a freshly uploaded edition is
        not attached to a Piece until the resolver step, so it never shows in
        the pieces list while it processes — and a page refresh wipes the
        client-side upload row. This endpoint is the durable source of truth, so
        the panel can repopulate after a reload and show exactly what the AI is
        doing right now.
        """
        qs = self.get_queryset().filter(
            ingestion_status__in=[
                IngestionStatus.PENDING,
                IngestionStatus.EXTRACTING,
                IngestionStatus.ENRICHING,
                IngestionStatus.GENERATING,
            ],
        )
        serializer = ScoreEditionListSerializer(
            qs, many=True, context={'request': request},
        )
        rows = serializer.data
        # Attach the live partial-analysis preview (published by the streaming
        # callback while Claude reads the score) so the panel shows the record
        # materialising — title, composer, current section — not just a label.
        keys = {row['id']: live_preview_cache_key(row['id']) for row in rows}
        found = cache.get_many(list(keys.values())) if keys else {}
        for row in rows:
            preview = found.get(keys[row['id']])
            row['live_preview'] = preview if isinstance(preview, dict) else None
        return Response(rows)

    @action(detail=False, methods=['get'])
    def orphans(self, request):
        """Ingestions that ended without ever reaching a Piece.

        The resolver is what attaches an edition to its Piece, so a pipeline
        that fails (or is cancelled) BEFORE that step leaves a row belonging to
        nothing: terminal, so it is gone from `active/`; piece-less, so it is on
        no piece's card. The upload row in the browser was its only trace and a
        page reload wiped that — the PDF, the error and the money it cost simply
        disappeared, with no way left to retry or delete it. This endpoint is
        that dead-letter queue.

        Failures AFTER the resolver are deliberately excluded: those sit on
        their piece's card with the same error and the same actions.
        """
        qs = self.get_queryset().filter(
            ingestion_status=IngestionStatus.FAILED,
            piece__isnull=True,
        ).order_by('-updated_at')
        serializer = ScoreEditionListSerializer(
            qs, many=True, context={'request': request},
        )
        return Response(serializer.data)


# ===========================================================================
# Score annotations — conductor markup overlay + personal pencil marks
# ===========================================================================
# Markings are stored as data (never mutating the source PDF) on a named layer:
#
#   layer_name = 'shared'    → conductor→choir: pushed to every chorister cast
#                              in a LIVE project featuring the piece.
#   layer_name = 'conductor' → the maestro's private cues, never sent to singers.
#   layer_name = 'leader'    → cues for whoever runs the rehearsal, readable by a
#                              delegate who is not a manager.
#   layer_name = 'personal'  → a single user's own pencil marks, scoped by
#                              created_by — invisible to everyone else,
#                              managers included.
#
# Access deliberately mirrors ScoreEditionDownloadView so a score and its
# markings appear and expire together:
#   * managers          → full CRUD on every layer but other people's
#                         'personal' (any edition), plus their OWN 'personal'.
#   * choristers/crew   → read 'shared' + full CRUD on their OWN 'personal'
#                         marks, only on editions whose piece they still have
#                         live access to.
#   * rehearsal leaders → the above, plus 'leader' on the music of the projects
#                         they run: the desk they share with the conductor. They
#                         read his cues there and write their OWN marks back to
#                         him; his rows stay his, as on every layer. A grant
#                         that carries `choir_marks` also opens 'shared' for
#                         their OWN marks on that project's music.
#
# Why 'leader' is a layer of its own and not a switch over 'conductor': that
# layer carries what the conductor thinks about the singers, so opening it to
# one of them opens the remarks about their own section. A note reaches a
# stand-in because it was written for one.
# ===========================================================================

#: Most mark ids one `clear` or `restore` may name. An edition carries a few
#: hundred marks at the very most; the cap keeps a hostile body from becoming an
#: IN clause with tens of thousands of parameters.
_MAX_BULK_MARK_IDS = 5000

#: How often an open stand asks whether its marks moved. Quiet: twenty seconds,
#: which a phone on a church basement's signal can afford all evening. Busy —
#: someone else touched a mark the reader can see within the window — four
#: seconds, the span between the conductor's pen lifting and the choir looking
#: down. The window outlasts a pause in the writing, so a rehearsal's run of
#: corrections stays fast between them.
_MARKS_QUIET_POLL_MS = 20_000
_MARKS_BUSY_POLL_MS = 4_000
_MARKS_BUSY_WINDOW = timedelta(minutes=5)


class AnnotationGone(APIException):
    """A replayed create names a mark its author has since erased.

    410 rather than the row: answering with the row would tell the offline queue
    the mark is alive, while the server keeps it erased.
    """
    status_code = status.HTTP_410_GONE
    default_code = 'gone'


def _edition_param(raw: object) -> uuid.UUID:
    """The edition a request names, checked to be an id."""
    if not raw:
        raise ValidationError({'edition': [_('edition is required.')]})
    try:
        return uuid.UUID(str(raw))
    except (ValueError, TypeError) as exc:
        raise ValidationError({'edition': [_('edition must be a valid id.')]}) from exc


def _body_object(request: Request) -> Mapping[str, Any]:
    """The request body, refused unless it is an object."""
    data = request.data
    if not isinstance(data, Mapping):
        raise ValidationError(_('The request body must be an object.'))
    return data


def _aware_moment(raw: object) -> datetime | None:
    """An aware ISO timestamp, or None for anything else. `parse_datetime`
    raises on a well-formed date that does not exist (30 February), and that is
    a bad request like any other, never a 500 that holds the offline queue."""
    if not isinstance(raw, str):
        return None
    try:
        moment = parse_datetime(raw)
    except ValueError:
        return None
    if moment is None or timezone.is_naive(moment):
        return None
    return moment


def _seen_moment(raw: object) -> datetime:
    """A body's `at`: an aware ISO timestamp."""
    moment = _aware_moment(raw)
    if moment is None:
        raise ValidationError({'at': [_('at must be a time with its time zone.')]})
    return moment


def _set_aside_moment(raw: object) -> datetime:
    """A body's `archived_at`: the aware moment that names a set-aside set."""
    moment = _aware_moment(raw)
    if moment is None:
        raise ValidationError(
            {'archived_at': [_('archived_at must be a time with its time zone.')]},
        )
    return moment


def _mark_ids(raw: object) -> list[uuid.UUID]:
    """A body's `ids`: a list of mark ids, bounded."""
    if not isinstance(raw, list):
        raise ValidationError({'ids': [_('ids must be a list of mark ids.')]})
    if len(raw) > _MAX_BULK_MARK_IDS:
        raise ValidationError({'ids': [_('Too many mark ids in one request.')]})
    try:
        return [uuid.UUID(str(item)) for item in raw]
    except (ValueError, TypeError) as exc:
        raise ValidationError({'ids': [_('ids must be a list of mark ids.')]}) from exc


class AnnotationViewSet(viewsets.ModelViewSet):
    """
    CRUD for score annotations. Thin controller: read scope is decided in
    `get_queryset` (role-aware; also bounds object lookup for writes), write
    scope in `_writable_layers` and the one gate every write passes
    (`_assert_can_write`), and `created_by` is stamped from the request — never
    trusted from the payload.
    """
    serializer_class = AnnotationSerializer
    permission_classes = [permissions.IsAuthenticated]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['edition', 'page_number', 'layer_name']

    def initial(self, request, *args, **kwargs) -> None:
        super().initial(request, *args, **kwargs)
        self._writable_by_edition: dict[uuid.UUID, frozenset[str]] = {}

    def _is_manager(self) -> bool:
        return user_is_manager(request_user(self.request))

    def _may_open(self, edition: ScoreEdition) -> bool:
        """Whether this reader may open the edition at all: a manager always,
        anyone else by the predicate every "may they read this edition" gate
        asks."""
        if self._is_manager():
            return True
        return user_has_live_access_to_piece(request_user(self.request), edition.piece_id)

    def get_queryset(self):
        user = request_user(self.request)
        # A soft-deleted edition takes its marks with it: they are neither
        # listed nor fingerprinted, and so not writable either. A set-aside
        # mark is off the page the same way until the conductor restores it.
        base = (
            Annotation.objects
            .select_related('edition')
            .filter(is_deleted=False, edition__is_deleted=False, archived_at__isnull=True)
            .order_by('created_at')
        )
        own_personal = Q(layer_name=PERSONAL_ANNOTATION_LAYER, created_by=user)
        if self._is_manager():
            # Everything except OTHER users' personal pencil marks — those stay
            # private even from the maestro.
            return base.filter(~Q(layer_name=PERSONAL_ANNOTATION_LAYER) | own_personal)
        # Chorister / crew: the shared layer plus their own personal marks, only
        # on still-accessible pieces — and, for whoever is standing in front of
        # the choir, the leader layer on the music of the projects they run.
        #
        # Two piece scopes, not one, because they answer different questions.
        # `readable` is "may they open this music at all" and mirrors
        # `user_has_live_access_to_piece` exactly — a seat in the cast OR running
        # the programme — so what a reader may DRAW on they may also read back,
        # and whoever takes an evening they do not sing in still sees the marks
        # the whole choir is looking at. The leader layer is the narrower
        # question and keeps its own scope: a delegation can open the music
        # without opening the conductor's cues for the stand-in.
        readable = Q(edition__piece_id__in=artist_live_piece_ids(user)) | Q(
            edition__piece_id__in=led_piece_ids(user, scope='materials')
        )
        return base.filter(
            ((Q(layer_name=SHARED_ANNOTATION_LAYER) | own_personal) & readable)
            | (
                Q(layer_name=LEADER_ANNOTATION_LAYER)
                & Q(edition__piece_id__in=led_piece_ids(user, scope='marks'))
            )
        )

    def _writable_layers(self, edition: ScoreEdition) -> frozenset[str]:
        """
        The layers a NON-manager may write on this edition, always in their own
        hand. The one answer behind every write — create, edit, erase, clear and
        restore — so the per-mark gate and the bulk ones cannot disagree about
        what a reader's pencil reaches.

        Their 'personal' layer, plus 'shared' where a delegation's `choir_marks`
        scope opens it on this music, plus 'leader' where the `marks` scope
        does: the scope that hands them the conductor's cues lets them answer
        on the same layer. Nothing at all without live access to the edition,
        by the union predicate (a seat in the cast OR running the project), so a
        stand-in rehearsing a programme they do not sing in still keeps their
        own pencil.

        The conductor's own rows on 'leader' and 'shared' stay his: the gate's
        own-row rule does not care which layer, so a stand-in who can FIND one
        of his marks is answered 403 when they try to move it.

        Memoised per request, because `restore` asks once per row.
        """
        known = self._writable_by_edition.get(edition.pk)
        if known is not None:
            return known
        user = request_user(self.request)
        piece_id = edition.piece_id
        if piece_id is None or not user_has_live_access_to_piece(user, piece_id):
            layers: frozenset[str] = frozenset()
        else:
            granted = {PERSONAL_ANNOTATION_LAYER}
            if led_piece_ids(user, scope='choir_marks').filter(piece_id=piece_id).exists():
                granted.add(SHARED_ANNOTATION_LAYER)
            if led_piece_ids(user, scope='marks').filter(piece_id=piece_id).exists():
                granted.add(LEADER_ANNOTATION_LAYER)
            layers = frozenset(granted)
        self._writable_by_edition[edition.pk] = layers
        return layers

    def _assert_can_write(
        self,
        *,
        layer_name: str,
        edition: ScoreEdition,
        instance: Annotation | None = None,
        color: str | None = None,
    ) -> None:
        """
        Non-managers write only their OWN marks, on the layers
        `_writable_layers` returns for this edition. Managers write every layer
        but other users' 'personal': `get_queryset` already hides those rows,
        and `restore`, which reads past it, is refused here. Nor may a manager
        move somebody else's mark ONTO 'personal', which would file it as that
        person's private note.

        The palette's reserved ink is gated here too: crimson is how the page
        says "the conductor wrote this", and one book can carry both hands at
        once.
        """
        user = request_user(self.request)
        if self._is_manager():
            if (
                instance is not None
                and instance.created_by_id != user.id
                and PERSONAL_ANNOTATION_LAYER in (instance.layer_name, layer_name)
            ):
                raise PermissionDenied(_('You may only modify your own annotations.'))
            return
        layers = self._writable_layers(edition)
        if not layers:
            raise PermissionDenied(_('No live access to this edition.'))
        if layer_name not in layers:
            raise PermissionDenied(_('Only personal-layer annotations may be written.'))
        if color is not None and is_reserved_ink(color):
            raise PermissionDenied(_('That ink is reserved for the conductor.'))
        if instance is not None and instance.created_by_id != user.id:
            raise PermissionDenied(_('You may only modify your own annotations.'))

    def _assert_can_edit(self, instance: Annotation, changes: Mapping[str, Any]) -> None:
        """
        An edit takes a mark off where it is and puts it where the patch says,
        so both ends are gated. Gating only the target would let a stand-in
        whose `choir_marks` scope was withdrawn pull their own rows off 'shared'.

        Colour is judged only when the patch RECOLOURS, so a mark that predates
        the palette can still be moved or erased by its owner.
        """
        target_layer = changes.get('layer_name', instance.layer_name)
        target_edition = changes.get('edition', instance.edition)
        if (target_layer, target_edition.pk) != (instance.layer_name, instance.edition_id):
            self._assert_can_write(
                layer_name=instance.layer_name, edition=instance.edition,
                instance=instance,
            )
        self._assert_can_write(
            layer_name=target_layer, edition=target_edition, instance=instance,
            color=changes.get('color'),
        )

    def list(self, request, *args, **kwargs):
        # Readers ask for one edition at a time; an unbounded list would hand a
        # manager every mark in the database, payloads included.
        _edition_param(request.query_params.get('edition'))
        return super().list(request, *args, **kwargs)

    def perform_create(self, serializer) -> None:
        # A client-chosen key means this POST may be a REPLAY: the mark was drawn
        # with no signal, the queued write went out on reconnect, and this is
        # either its first arrival or a later one (an earlier reply died in the
        # tunnel). A later one is answered from the row that already exists,
        # never with a second copy of the pencil line.
        supplied_id = serializer.validated_data.get('id')
        if supplied_id is not None:
            existing = self._stored_row(supplied_id)
            if existing is not None:
                self._answer_replay(serializer, existing)
                return
        edition = serializer.validated_data['edition']
        layer = serializer.validated_data.get('layer_name') or CONDUCTOR_ANNOTATION_LAYER
        self._assert_can_write(
            layer_name=layer, edition=edition,
            color=serializer.validated_data.get('color'),
        )
        try:
            with transaction.atomic():
                serializer.save(created_by=request_user(self.request))
        except IntegrityError:
            # Two replays of one create, both past the lookup above: the loser
            # answers from the winner's row instead of a 500.
            existing = self._stored_row(supplied_id) if supplied_id is not None else None
            if existing is None:
                raise
            self._answer_replay(serializer, existing)

    @staticmethod
    def _stored_row(pk: uuid.UUID) -> Annotation | None:
        # `all_objects`, because an erased row still exists for a replay.
        return Annotation.all_objects.filter(pk=pk).first()

    def _answer_replay(self, serializer, existing: Annotation) -> None:
        """
        A create naming a row that already exists.

        * Somebody else's row: the key is taken, and a chosen id is never a way
          into another person's mark.
        * An erased row: 410. The queue replays an erase right behind its
          create, and un-deleting here would bring back a mark the reader wiped.
          A set-aside row is answered the same way: the conductor took it off
          the page, and a late replay must not put it back on a device.
        * The author's own live row: the replayed body is applied as an edit,
          through the edit's gate. The client folds offline edits into the
          unsent create, so a later arrival can carry a newer body than the one
          that landed. An identical body writes nothing, so a plain duplicate
          does not move the fingerprint of every open stand.
        """
        if existing.created_by_id != request_user(self.request).id:
            raise PermissionDenied(_('That annotation id is already taken.'))
        if existing.is_deleted:
            raise AnnotationGone(_('This mark has been erased.'))
        if existing.archived_at is not None:
            raise AnnotationGone(_('This mark has been set aside.'))
        edit = self.get_serializer(existing, data=self.request.data, partial=True)
        edit.is_valid(raise_exception=True)
        self._assert_can_edit(existing, edit.validated_data)
        if any(
            getattr(existing, field) != value
            for field, value in edit.validated_data.items()
        ):
            edit.save()
        serializer.instance = edit.instance

    def perform_update(self, serializer) -> None:
        self._assert_can_edit(serializer.instance, serializer.validated_data)
        serializer.save()

    def perform_destroy(self, instance: Annotation) -> None:
        self._assert_can_write(
            layer_name=instance.layer_name,
            edition=instance.edition,
            instance=instance,
        )
        # Inherit SoftDeleteModel soft-delete (sets is_deleted=True).
        instance.delete()

    @action(detail=False, methods=['get'], url_path='fingerprint')
    def fingerprint(self, request):
        """
        Two numbers that change whenever anything this reader may see on one
        edition changes: how many marks there are, and the newest touch among
        them. Query params: {edition}.

        This exists so an OPEN score stand can keep up with the rehearsal it is
        sitting in without paying for it. Polling the list itself would move the
        whole markup — freehand strokes are hundreds of points each — over a
        church basement's signal every twenty seconds; polling this moves about
        sixty bytes, and the list is refetched only on the tick where the pair
        actually moved.

        The scope is `get_queryset`'s, so the fingerprint answers the question
        "did MY view change" — another singer's private pencil marks are as
        invisible here as they are in the list.

        A soft delete leaves the row out of the count, and every write bumps
        `updated_at`, so the pair moves on create, edit, erase and clear alike.

        It also answers `seen_at`, how far this reader has looked at the edition
        (see `AnnotationReadState`), because the first tick of an open stand is
        the moment the reader needs it, and `reader_sections`, the section
        letters their seat on this music answers to (see
        `archive/annotation_voices.py`), so that whichever surface opened the
        score, the stand knows which voice "Mój głos" means.

        And `poll_ms`, how soon the stand should ask again. Someone else
        writing on this edition right now — the conductor saying "zapiszcie
        sobie" — makes it short, so the mark reaches the choir in seconds; a
        quiet page keeps the long interval that spares phones on a weak signal.
        The reader's own writing does not count: their marks are already on
        their page.
        """
        edition_id = _edition_param(request.query_params.get('edition'))
        user = request_user(request)
        stats = self.get_queryset().filter(edition_id=edition_id).aggregate(
            count=Count('id'),
            latest=Max('updated_at'),
            latest_by_others=Max('updated_at', filter=~Q(created_by=user)),
        )
        latest = stats['latest']
        by_others = stats['latest_by_others']
        busy = by_others is not None and timezone.now() - by_others < _MARKS_BUSY_WINDOW
        seen_at = self._read_pointer(edition_id)
        return Response(
            {
                'count': stats['count'],
                'latest': latest.isoformat() if latest else None,
                'seen_at': seen_at.isoformat() if seen_at else None,
                'reader_sections': reader_section_letters(user, edition_id),
                'poll_ms': _MARKS_BUSY_POLL_MS if busy else _MARKS_QUIET_POLL_MS,
            },
            status=status.HTTP_200_OK,
        )

    def _read_pointer(self, edition_id: uuid.UUID) -> datetime | None:
        """
        This reader's `seen_at` on the edition, written now if they have none.

        A missing pointer means this is their first open since the feature
        existed, or ever, and everything already on the page is the score they
        asked for rather than news. Starting the pointer at this moment is what
        keeps the day this ships from showing the whole choir every mark as
        new. None for an edition that is gone or that this reader may not open:
        a pointer records what they read, and it would otherwise name, in their
        data export, a piece they were never handed.
        """
        user = request_user(self.request)
        state = (
            AnnotationReadState.objects
            .filter(user=user, edition_id=edition_id)
            .only('seen_at')
            .first()
        )
        if state is not None:
            return state.seen_at
        edition = ScoreEdition.objects.filter(pk=edition_id).only('id', 'piece_id').first()
        if edition is None or not self._may_open(edition):
            return None
        state, _created = AnnotationReadState.objects.get_or_create(
            user=user, edition_id=edition_id,
            defaults={'seen_at': timezone.now()},
        )
        return state.seen_at

    @action(detail=False, methods=['post'], url_path='seen')
    def seen(self, request):
        """
        Moves this reader's pointer on one edition forward, as they leave it.
        Body: {edition, at}. Answers {edition, seen_at}.

        `at` is the newest `content_at` among the marks the reader's device
        drew, never the device's clock: a phone set an hour fast would
        otherwise mark as seen whatever the conductor writes in that hour. The
        server's own clock caps it all the same. The pointer never moves back,
        so the offline queue may replay these in any order. 403 on an edition
        the reader may not open, whose pointer would record nothing they read.
        """
        data = _body_object(request)
        edition_id = _edition_param(data.get('edition'))
        moment = min(_seen_moment(data.get('at')), timezone.now())
        edition = ScoreEdition.objects.filter(pk=edition_id).only('id', 'piece_id').first()
        if edition is None:
            return Response(
                {'detail': _('edition not found.')},
                status=status.HTTP_404_NOT_FOUND,
            )
        if not self._may_open(edition):
            raise PermissionDenied(_('No live access to this edition.'))
        user = request_user(request)
        state, created = AnnotationReadState.objects.get_or_create(
            user=user, edition_id=edition_id, defaults={'seen_at': moment},
        )
        if not created and moment > state.seen_at:
            # Conditional, so two devices leaving at once keep the later answer.
            AnnotationReadState.objects.filter(
                pk=state.pk, seen_at__lt=moment,
            ).update(seen_at=moment)
            state.refresh_from_db(fields=['seen_at'])
        return Response(
            {'edition': str(edition_id), 'seen_at': state.seen_at.isoformat()},
            status=status.HTTP_200_OK,
        )

    @action(detail=False, methods=['post'], url_path='clear')
    def clear(self, request):
        """
        Bulk soft-delete on one edition. Managers wipe every layer that is not
        somebody's 'personal' — 'shared', 'conductor' AND 'leader'. The leader
        layer is never handled in bulk when it is being GIVEN, because that is
        the gesture that hands remarks about singers to one of them; taking a
        manager's own markings back carries no such risk, so the trash takes
        them with the rest. Pass `layer_name` to narrow ('personal' narrows to
        their own marks). Non-managers wipe only their OWN marks on the layers
        `_writable_layers` gives them — the personal layer, plus 'shared' and
        'leader' where their grant opens them — so "clear everything" reaches exactly
        what their pencil could; `layer_name` narrows that to one of them. The
        conductor's shared marks are never theirs.

        `ids` bounds the wipe to the marks the client showed as clearable when
        the gesture was made, queued creates included (their ids are minted on
        the device). A clear replayed late from the offline queue then cannot
        take marks drawn after it. Deliberately not a time bound: the queue
        replays a create drawn offline ahead of the clear that follows it, the
        server stamps that row with the replay time, and a bound would spare a
        mark the user wiped. Without `ids` the wipe stays unbounded, for clients
        that predate it.

        A manager's `ids` also reach his OWN 'personal' marks: they are named
        one by one (a selection's "Usuń"), so nothing is taken that he did not
        point at. The unbounded wipe still leaves his pencil alone.

        Body: {edition, layer_name?, ids?}. Answers {deleted, ids}: how many
        marks went and which, so an undo can hand the same list to `restore`.
        """
        data = _body_object(request)
        edition_id = _edition_param(data.get('edition'))
        layer = data.get('layer_name')
        if layer is not None and not isinstance(layer, str):
            raise ValidationError({'layer_name': [_('layer_name must be text.')]})
        bound_ids = _mark_ids(data['ids']) if 'ids' in data else None
        # Never blind-delete by raw id: confirm the edition exists so a stray or
        # forged id can't silently no-op (and so the response is an honest 404).
        edition = ScoreEdition.objects.filter(pk=edition_id).only('id', 'piece_id').first()
        if edition is None:
            return Response(
                {'detail': _('edition not found.')},
                status=status.HTTP_404_NOT_FOUND,
            )
        user = request_user(request)
        qs = Annotation.objects.filter(
            edition_id=edition_id, is_deleted=False, archived_at__isnull=True,
        )
        if self._is_manager():
            if layer:
                qs = qs.filter(layer_name=layer)
                if layer == PERSONAL_ANNOTATION_LAYER:
                    qs = qs.filter(created_by=user)
            elif bound_ids is None:
                qs = qs.exclude(layer_name=PERSONAL_ANNOTATION_LAYER)
            else:
                qs = qs.exclude(
                    Q(layer_name=PERSONAL_ANNOTATION_LAYER) & ~Q(created_by=user),
                )
        else:
            layers = self._writable_layers(edition)
            if layer:
                layers = layers & {layer}
            qs = qs.filter(layer_name__in=layers, created_by=user)
        if bound_ids is not None:
            qs = qs.filter(pk__in=bound_ids)
        # The rows are locked as they are listed, so the ids answered are
        # exactly the rows this request erased.
        with transaction.atomic():
            wiped = list(qs.select_for_update().values_list('id', flat=True))
            Annotation.objects.filter(pk__in=wiped).delete()  # soft delete
        return Response(
            {'deleted': len(wiped), 'ids': [str(pk) for pk in wiped]},
            status=status.HTTP_200_OK,
        )

    @action(detail=False, methods=['post'], url_path='restore')
    def restore(self, request):
        """
        Undo for an erase or a clear: brings the named marks back with the ids,
        authors and stacking order they had, rather than as fresh copies in the
        undoer's hand, and with the `content_at` they had, so undoing a
        mistaken clear shows the choir nothing new. Body: {ids}.

        Each row passes the same gate a write would, so a reader restores only
        what their pencil may touch today and a manager never another user's
        personal mark. Idempotent: a live row the caller may write is answered
        as it stands, and an id the server never had is skipped (an erase that
        only ever lived in the offline queue). Marks on a deleted edition stay
        gone with it, and a set-aside mark comes back only with its whole set
        (`set_aside_restore`), never one by one through an undo.

        Answers {restored: [rows]}.
        """
        ids = _mark_ids(_body_object(request).get('ids'))
        rows = (
            Annotation.all_objects
            .select_related('edition')
            .filter(pk__in=ids, edition__is_deleted=False, archived_at__isnull=True)
            .order_by('created_at')
        )
        restored: list[Annotation] = []
        for row in rows:
            try:
                self._assert_can_write(
                    layer_name=row.layer_name, edition=row.edition, instance=row,
                )
            except PermissionDenied:
                continue
            if row.is_deleted:
                row.restore()
            restored.append(row)
        return Response(
            {'restored': self.get_serializer(restored, many=True).data},
            status=status.HTTP_200_OK,
        )

    @action(detail=False, methods=['get', 'post'], url_path='set_aside')
    def set_aside(self, request):
        """
        "Odłóż uwagi" on one edition, for managers: a piece back for a new
        season brings last season's marks with its edition, and the conductor
        puts them away without erasing them.

        GET ?edition= lists the sets put aside on it, newest first:
        [{archived_at, count}]. POST {edition} puts every live mark on it that
        is not somebody's 'personal' — the choir's, his own and the leader's —
        into one set, and answers {archived_at, count}; `archived_at` is null
        when there was nothing to put away. A singer's own pencil is never
        touched: it is theirs, not the season's.

        Not replayed from the offline queue: it is a gesture made over the
        drawer with the stand in front of him, and a late replay would put away
        what he drew after it.
        """
        if not self._is_manager():
            raise PermissionDenied(_('Only a manager may set marks aside.'))
        if request.method == 'GET':
            edition_id = _edition_param(request.query_params.get('edition'))
            sets = (
                Annotation.objects
                .filter(
                    edition_id=edition_id,
                    edition__is_deleted=False,
                    archived_at__isnull=False,
                )
                .values('archived_at')
                .annotate(count=Count('id'))
                .order_by('-archived_at')
            )
            return Response(
                [
                    {'archived_at': row['archived_at'].isoformat(), 'count': row['count']}
                    for row in sets
                ],
                status=status.HTTP_200_OK,
            )
        edition_id = _edition_param(_body_object(request).get('edition'))
        if not ScoreEdition.objects.filter(pk=edition_id).exists():
            return Response(
                {'detail': _('edition not found.')},
                status=status.HTTP_404_NOT_FOUND,
            )
        moment = timezone.now()
        # `updated_at` moves with it, so every open stand's fingerprint moves too.
        count = (
            Annotation.objects
            .filter(edition_id=edition_id, archived_at__isnull=True)
            .exclude(layer_name=PERSONAL_ANNOTATION_LAYER)
            .update(archived_at=moment, updated_at=moment)
        )
        return Response(
            {'archived_at': moment.isoformat() if count else None, 'count': count},
            status=status.HTTP_200_OK,
        )

    @action(detail=False, methods=['post'], url_path='set_aside/restore')
    def set_aside_restore(self, request):
        """
        Puts one set back on the page. Body: {edition, archived_at}, the moment
        `set_aside` listed the set under. Answers {restored}: how many came back.

        Row by row through `Annotation.restore(as_news=True)`, which stamps
        `content_at`: the conductor brought those cues back for this season, so
        to the choir they are new again, in "what's new" and in "Powiadom chór"
        alike. The undo (`restore`) does not stamp it.
        """
        if not self._is_manager():
            raise PermissionDenied(_('Only a manager may restore marks set aside.'))
        data = _body_object(request)
        edition_id = _edition_param(data.get('edition'))
        moment = _set_aside_moment(data.get('archived_at'))
        restored = 0
        with transaction.atomic():
            rows = (
                Annotation.objects
                .select_for_update(of=('self',))
                .filter(
                    edition_id=edition_id,
                    edition__is_deleted=False,
                    archived_at=moment,
                )
            )
            for row in rows:
                row.restore(as_news=True)
                restored += 1
        return Response({'restored': restored}, status=status.HTTP_200_OK)
