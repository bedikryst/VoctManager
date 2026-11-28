"""
===============================================================================
Archive Database Models (Entities)
===============================================================================
Domain: Archive
Description:
    Data persistence layer for musical repertoire. Uses Django ORM with
    SoftDeleteModel for consistent audit trailing and soft-deletion.
    Adheres to Cloud-Native principles by externalizing limits to configurations.

Standards: SaaS 2026, Cloud-Native Storage Ready, Soft-Delete Compliant.
===============================================================================
"""

from django.conf import settings
from django.contrib.contenttypes.fields import GenericForeignKey
from django.core.exceptions import ValidationError
from django.core.validators import FileExtensionValidator
from django.db import models
from django.utils import timezone
from django.utils.translation import gettext_lazy as _

from core.constants import VoiceLine
from core.models import SoftDeleteModel


def validate_file_size(value) -> None:
    """
    Validates uploaded file size dynamically based on environment configuration.
    Eliminates 'Magic Numbers' to support tier-based SaaS limits (e.g., Free vs Pro).
    """
    max_size_mb = getattr(settings, 'MAX_UPLOAD_SIZE_MB', 50)
    max_size_bytes = max_size_mb * 1024 * 1024
    
    if value.size > max_size_bytes:
        raise ValidationError(
            _('File size must be under %(size)s MB. Current: %(current)s MB') % {
                'size': max_size_mb,
                'current': round(value.size / (1024 * 1024), 2)
            }
        )


class EpochChoices(models.TextChoices):
    MEDIEVAL = 'MED', _('Medieval')
    RENAISSANCE = 'REN', _('Renaissance')
    BAROQUE = 'BAR', _('Baroque')
    CLASSICAL = 'CLA', _('Classical')
    ROMANTIC = 'ROM', _('Romantic')
    MODERN_20 = 'M20', _('20th Century')
    CONTEMPORARY = 'CON', _('Contemporary')
    POP = 'POP', _('Popular Music')
    FOLK = 'FOLK', _('Folk / Traditional')
    OTHER = 'OTH', _('Other')


class LatinPronunciation(models.TextChoices):
    """The Latin pronunciation an IPA guide is written in.

    Latin is the one sung language whose pronunciation is the conductor's choice
    rather than a fact of the text: the same word is sung differently in the
    Central-European, the Roman and the restored classical tradition. German
    Bühnendeutsch and Parisian French have one stage standard each and carry no
    such choice.
    """
    GERMANIC = 'germanic', _('German (Central European)')
    ITALIANATE = 'italianate', _('Italianate (Roman)')
    CLASSICAL = 'classical', _('Classical (restored)')


class PrintTextChoice(models.TextChoices):
    """The librarian's decision on whether a score book's card prints the sung
    text of a piece (with its translation and IPA). Blank means no decision: the
    current analysis recommendation, if any, applies."""
    OMIT = 'omit', _('Omit the text')
    KEEP = 'keep', _('Print the text')


class ProgramNoteTone(models.TextChoices):
    """The register a programme note is written in, as `GENERATE_PROGRAM_NOTE`
    defines each one. Chosen per note, because it follows the concert: a church
    programme reads differently from a concert-hall one. Labels are the panel's
    to word; these are the values the prompt understands."""
    ACCESSIBLE = 'accessible'
    SCHOLARLY = 'scholarly'
    DEVOTIONAL = 'devotional'


class IngestionStatus(models.TextChoices):
    PENDING    = 'PEND', _('Pending')
    EXTRACTING = 'EXTR', _('Extracting metadata')
    ENRICHING  = 'ENRI', _('Looking up external sources')
    GENERATING = 'GENR', _('Generating program note & translations')
    AWAITING   = 'AWAI', _('Awaiting conductor review')
    READY      = 'RDY ', _('Ready')
    FAILED     = 'FAIL', _('Failed')


class IngestionProgress(models.TextChoices):
    """Fine-grained, human-facing label for the step the pipeline is on *right
    now* — the live "what is the AI doing?" signal, streamed to the UI over SSE.

    Distinct from `IngestionStatus` (the coarse, persisted phase). Empty string
    = no step active (queued, or terminal). `WAITING_OVERLOAD` is special: the
    step did not change, but Claude is temporarily overloaded and we are waiting
    to retry — the UI shows this so a long pause never looks like a freeze."""
    PREPARING        = 'preparing',        _('Preparing the document')
    ANALYZING        = 'analyzing',        _('Reading the score (AI)')
    RESOLVING        = 'resolving',        _('Matching against MusicBrainz & Wikidata')
    PERSISTING       = 'persisting',       _('Saving the results')
    PROGRAM_NOTE     = 'program_note',     _('Writing the programme note')
    RECORDINGS       = 'recordings',       _('Finding reference recordings')
    WAITING_OVERLOAD = 'waiting_overload', _('AI service is busy — retrying shortly')


class ProvenanceSource(models.TextChoices):
    MANUAL      = 'MAN', _('Manual entry')
    # Tier labels carry no version: the exact model id per row lives in
    # `ProvenanceRecord.model_version`, so a model upgrade never restates these.
    AI_HAIKU    = 'AIH', _('AI — Haiku')
    AI_SONNET   = 'AIS', _('AI — Sonnet')
    AI_OPUS     = 'AIO', _('AI — Opus')
    MUSICBRAINZ = 'MBZ', _('MusicBrainz')
    WIKIDATA    = 'WKD', _('Wikidata')
    SPOTIFY     = 'SPF', _('Spotify Web API')
    YOUTUBE     = 'YTB', _('YouTube Data API')
    IMSLP       = 'IMS', _('IMSLP')


class Composer(SoftDeleteModel):
    """
    Dictionary entity representing a musical composer or arranger.
    Enriched on demand from canonical external sources (MusicBrainz, Wikidata).
    """
    first_name = models.CharField(max_length=100, blank=True, verbose_name=_("First Name"))
    last_name = models.CharField(max_length=100, verbose_name=_("Last Name"))
    birth_year = models.CharField(max_length=50, blank=True, help_text=_("e.g. 1885"), verbose_name=_("Birth Year"))
    death_year = models.CharField(max_length=50, blank=True, verbose_name=_("Death Year"))

    # Canonical identity — highest-priority dedup key when present. Unique among
    # active rows only (see Meta): a merged-away or deleted composer keeps its
    # MBID, and must not block the entry that now holds it.
    mbid = models.UUIDField(null=True, blank=True, verbose_name=_("MusicBrainz ID"))
    wikidata_qid = models.CharField(max_length=20, blank=True, db_index=True, verbose_name=_("Wikidata QID"))

    nationality = models.CharField(max_length=80, blank=True, verbose_name=_("Nationality"))
    period = models.CharField(max_length=4, choices=EpochChoices.choices, blank=True, verbose_name=_("Period"))
    bio = models.TextField(blank=True, verbose_name=_("Biography"))
    portrait_url = models.URLField(blank=True, verbose_name=_("Portrait URL"))
    portrait_license = models.CharField(max_length=40, blank=True, verbose_name=_("Portrait License"))
    # Alternative names for fuzzy match against AI-extracted strings ("J.S. Bach", "Bach, J.S.").
    aliases = models.JSONField(default=list, blank=True, verbose_name=_("Aliases"))

    class Meta:
        verbose_name = _("Composer")
        verbose_name_plural = _("Composers")
        ordering = ['last_name']
        indexes = [
            models.Index(fields=['last_name', 'first_name']),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=['mbid'],
                condition=models.Q(is_deleted=False),
                name='unique_active_composer_mbid',
            ),
        ]

    def __str__(self) -> str:
        return f"{self.first_name} {self.last_name}".strip()


class Piece(SoftDeleteModel):
    """
    Aggregate Root for the musical repertoire.

    PDFs of this work live in [ScoreEdition] (one Piece → many editions,
    e.g. Bärenreiter, IMSLP scan, custom arrangement). Reference recordings
    live in [Recording]. Translations live in [Translation]. Ingestion status
    is per-edition — derived in the serializer if a piece-level signal is
    needed.
    """
    title = models.CharField(max_length=200, verbose_name=_("Title"))
    composer = models.ForeignKey(
        Composer,
        on_delete=models.RESTRICT,
        null=True,
        blank=True,
        related_name='pieces',
        verbose_name=_("Composer"),
    )
    arranger = models.CharField(max_length=150, blank=True, verbose_name=_("Arranger"))
    language = models.CharField(max_length=50, blank=True, help_text=_("e.g. Latin, English"), verbose_name=_("Language"))
    estimated_duration = models.PositiveIntegerField(blank=True, null=True, help_text=_("Duration in seconds"), verbose_name=_("Estimated Duration"))
    voicing = models.CharField(max_length=50, blank=True, help_text=_("e.g. SSAATTBB"), verbose_name=_("Voicing"))
    description = models.TextField(blank=True, verbose_name=_("Notes / Description"))

    lyrics_original = models.TextField(blank=True, help_text=_("Original sung text"), verbose_name=_("Lyrics (Original)"))

    composition_year = models.IntegerField(blank=True, null=True, verbose_name=_("Year of Composition"))
    epoch = models.CharField(max_length=4, choices=EpochChoices.choices, blank=True, verbose_name=_("Epoch"))

    # Canonical identity from MusicBrainz (one work can have many editions/recordings).
    # Unique among active rows only (see Meta), so a deleted piece does not hold
    # its work id against the next ingestion of the same work.
    mbid_work = models.UUIDField(null=True, blank=True, verbose_name=_("MusicBrainz Work ID"))
    opus_catalog = models.CharField(
        max_length=40, blank=True,
        help_text=_("e.g. BWV 243, K. 626, Op. 110 No. 2"),
        verbose_name=_("Opus / Catalog"),
    )
    musical_key = models.CharField(
        max_length=20, blank=True,
        help_text=_("e.g. D major, F# minor"),
        verbose_name=_("Key"),
    )
    starting_pitches = models.JSONField(
        default=list, blank=True,
        help_text=_(
            "Ordered starting pitches the conductor gives before the piece, "
            "top voice first: [{'voice': 'S', 'note': 6, 'octave': 4}, ...]. "
            "'note' is a chromatic index (0=C … 11=B/H). Validated and "
            "sanitized in PieceSerializer."
        ),
        verbose_name=_("Starting Pitches"),
    )
    text_source = models.CharField(
        max_length=200, blank=True,
        help_text=_("e.g. Luke 1:46-55, Psalm 23"),
        verbose_name=_("Text Source"),
    )
    lyrics_ipa = models.TextField(
        blank=True,
        help_text=_("IPA pronunciation guide for the sung text"),
        verbose_name=_("Lyrics (IPA)"),
    )
    # Blank means unknown: a guide written before the system was recorded, a
    # hand-typed one, or one for a piece that is not sung in Latin.
    lyrics_ipa_system = models.CharField(
        max_length=12,
        choices=LatinPronunciation.choices,
        blank=True,
        help_text=_("Latin pronunciation the IPA guide is written in"),
        verbose_name=_("IPA pronunciation system"),
    )
    # Both print-text fields are written with `update_fields` that leave out
    # `updated_at`: the score book's staleness reads `updated_at`, and only a
    # change to what a card resolves to may age a book (see
    # archive.services.print_text).
    print_text_choice = models.CharField(
        max_length=4,
        choices=PrintTextChoice.choices,
        blank=True,
        default='',
        help_text=_("Whether a score book's card prints this piece's sung text, "
                    "translation and IPA. Blank follows the analysis recommendation."),
        verbose_name=_("Sung text on the book card"),
    )
    print_text_recommendation = models.JSONField(
        null=True,
        blank=True,
        help_text=_("The analysis's view on printing the sung text: verdict, reason, "
                    "source prompt, fingerprint of the lyrics it read, time. A "
                    "suggestion only; ignored once the lyrics change."),
        verbose_name=_("Sung text on the book card — suggested by analysis"),
    )

    class Meta:
        verbose_name = _("Piece")
        verbose_name_plural = _("Pieces")
        ordering = ['title']
        indexes = [
            models.Index(fields=['title']),
            models.Index(fields=['epoch']),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=['mbid_work'],
                condition=models.Q(is_deleted=False),
                name='unique_active_piece_mbid_work',
            ),
        ]

    def __str__(self) -> str:
        suffix = f" (arr. {self.arranger})" if self.arranger else ""
        year_str = f" ({self.composition_year})" if self.composition_year else ""
        composer_str = f"{self.composer.last_name}: " if self.composer else ""
        return f"{composer_str}{self.title}{year_str}{suffix}"


class PieceVoiceRequirement(SoftDeleteModel):
    """
    Defines the specific vocal divisi requirements for a piece.
    Strictly managed as a sub-entity of the Piece Aggregate Root.

    `edition` scopes the requirement to one arrangement: the same work published
    once in unison and once in three parts is two [ScoreEdition] rows with two
    different divisi, and a concert reads the one its bound edition declares.
    Blank means the requirement holds for the whole piece — the resting state,
    and what every row written before editions carried a divisi of their own
    means. Resolution order lives in [archive.services.voice_scope].
    """
    piece = models.ForeignKey(
        Piece,
        on_delete=models.RESTRICT,
        related_name='voice_requirements',
        verbose_name=_("Piece")
    )
    edition = models.ForeignKey(
        'archive.ScoreEdition',
        on_delete=models.CASCADE,
        null=True, blank=True,
        related_name='voice_requirements',
        help_text=_("Arrangement this divisi belongs to. Blank = the whole piece."),
        verbose_name=_("Score Edition"),
    )
    voice_line = models.CharField(max_length=12, choices=VoiceLine.choices, verbose_name=_("Voice Line"))
    quantity = models.PositiveIntegerField(default=1, verbose_name=_("Required Singers"))

    class Meta:
        verbose_name = _("Voice Requirement")
        verbose_name_plural = _("Voice Requirements")
        constraints = [
            # Two constraints, not one: SQL treats NULLs as distinct, so a single
            # (piece, edition, voice_line) index would let the piece-wide layer
            # hold "T1" twice. Each layer therefore guards itself.
            # Both stay aware of the SoftDeleteModel soft-deletion mechanism.
            models.UniqueConstraint(
                fields=['piece', 'voice_line'],
                condition=models.Q(is_deleted=False, edition__isnull=True),
                name='unique_active_voice_requirement'
            ),
            models.UniqueConstraint(
                fields=['edition', 'voice_line'],
                condition=models.Q(is_deleted=False, edition__isnull=False),
                name='unique_active_edition_voice_requirement'
            ),
        ]

    def __str__(self) -> str:
        return f"{self.piece.title}: {self.quantity}x {self.get_voice_line_display()}"


class TrackKind(models.TextChoices):
    """What a take is FOR, which decides where a singer meets it.

    Practice takes (the voices and their Tutti mix) are recorded to one clock
    and play together in the practice mixer — every one must run the same
    length or the mix drifts apart. A tempo giusto take is the conductor's
    target reading of the whole piece: one recording, no voice split, heard on
    its own. Its label is the Italian term in every locale, as musicians say it.
    """
    PRACTICE = 'PRACTICE', _('Practice')
    TEMPO_GIUSTO = 'TEMPO_GIUSTO', 'Tempo giusto'


class Track(SoftDeleteModel):
    """
    Audio rehearsal materials (MIDI/MP3) associated with a piece.

    `edition` scopes the track the same way [PieceVoiceRequirement] is scoped:
    the unison arrangement's single guide track and the three-part
    arrangement's three belong to their own editions, and a singer is only
    served the ones their concert's bound edition owns. Blank = the whole piece.

    A tempo giusto take always sits on the Tutti line — it has no voices — so
    `voice_part` stays a plain fact about the recording and never needs a
    value of its own for it.
    """
    piece = models.ForeignKey(
        Piece,
        on_delete=models.RESTRICT,
        related_name='tracks',
        verbose_name=_("Piece")
    )
    edition = models.ForeignKey(
        'archive.ScoreEdition',
        on_delete=models.CASCADE,
        null=True, blank=True,
        related_name='tracks',
        help_text=_("Arrangement this track was recorded for. Blank = the whole piece."),
        verbose_name=_("Score Edition"),
    )
    voice_part = models.CharField(max_length=10, choices=VoiceLine.choices, verbose_name=_("Melody Line"))
    kind = models.CharField(
        max_length=16,
        choices=TrackKind.choices,
        default=TrackKind.PRACTICE,
        help_text=_("Practice takes play together in the mixer and must share one length; "
                    "a tempo giusto take is the target-tempo recording, heard on its own."),
        verbose_name=_("Take"),
    )

    audio_file = models.FileField(
        upload_to='audio_tracks/',
        validators=[FileExtensionValidator(['mp3', 'wav', 'midi']), validate_file_size],
        verbose_name=_("Audio File (MIDI/MP3)")
    )
    original_filename = models.CharField(
        max_length=255, blank=True,
        help_text=_("Name of the uploaded file, kept so a manager can tell at a glance "
                    "whether the right take landed on the right voice. Storage renames "
                    "collisions, so the served path is not proof of what was picked."),
        verbose_name=_("Original Filename"),
    )
    description = models.CharField(
        max_length=200, blank=True,
        help_text=_("Practice note shown with the track, e.g. 'tempo 90, from bar 34'."),
        verbose_name=_("Note"),
    )

    class Meta:
        verbose_name = _("Audio Track")
        verbose_name_plural = _("Audio Tracks")
        # Score order, top staff down, wherever a piece's takes are listed — the
        # practice mixer, the archive card, the printed sheet. Upload order is
        # the order a manager happened to drag files in and carries no meaning
        # for a singer looking for their line. Lines the enum does not know sort
        # after the ones it does; `created_at` keeps two takes on the same line
        # in the order they were added. Practice takes come before the tempo
        # giusto take, which stands apart from the voice set.
        ordering = [
            models.Case(
                models.When(kind=TrackKind.TEMPO_GIUSTO, then=models.Value(1)),
                default=models.Value(0),
                output_field=models.IntegerField(),
            ),
            models.Case(
                *(
                    models.When(voice_part=value, then=models.Value(index))
                    for index, value in enumerate(VoiceLine.values)
                ),
                default=models.Value(len(VoiceLine.values)),
                output_field=models.IntegerField(),
            ),
            'created_at',
        ]

    def __str__(self) -> str:
        if self.kind == TrackKind.TEMPO_GIUSTO:
            return f"{self.piece.title} - {self.get_kind_display()}"
        return f"{self.piece.title} - {self.get_voice_part_display()}"


# ==========================================================================
# Score Package Compiler — domain extensions
# Added 2026-05: AI-driven concert score assembly. See ARCHITECTURE.md.
# ==========================================================================


class Movement(SoftDeleteModel):
    """
    One movement of a multi-movement Piece (e.g., the 12 movements of Bach's Magnificat).
    Single-movement works use a single Movement with order_index=0.
    """
    piece = models.ForeignKey(
        Piece, on_delete=models.CASCADE, related_name='movements',
        verbose_name=_("Piece"),
    )
    order_index = models.PositiveIntegerField(verbose_name=_("Order"))
    title = models.CharField(max_length=200, verbose_name=_("Title"))
    tempo_marking = models.CharField(max_length=80, blank=True, verbose_name=_("Tempo Marking"))
    duration_seconds = models.PositiveIntegerField(null=True, blank=True, verbose_name=_("Duration (s)"))
    voicing_override = models.CharField(max_length=50, blank=True, verbose_name=_("Voicing Override"))
    starts_on_page = models.PositiveIntegerField(
        null=True, blank=True,
        help_text=_("Page in the source PDF where this movement begins"),
        verbose_name=_("Starts On Page"),
    )
    starts_on_edition = models.ForeignKey(
        'ScoreEdition', on_delete=models.SET_NULL, null=True, blank=True,
        related_name='+', verbose_name=_("Source Edition"),
    )

    class Meta:
        verbose_name = _("Movement")
        verbose_name_plural = _("Movements")
        ordering = ['piece', 'order_index']
        constraints = [
            models.UniqueConstraint(
                fields=['piece', 'order_index'],
                condition=models.Q(is_deleted=False),
                name='unique_active_movement_order_per_piece',
            ),
        ]

    def __str__(self) -> str:
        return f"{self.piece.title} — {self.order_index + 1}. {self.title}"


class ScoreLicenseType(models.TextChoices):
    """Copyright status of an edition — the single lever that drives export
    gating, server-side watermarking and access logging.

    UNKNOWN is the safe default: an unclassified edition is treated exactly like
    a protected one, so nothing licensed leaks before a manager has triaged it.
    Only PUBLIC_DOMAIN opts an edition out of every restriction."""
    PUBLIC_DOMAIN     = 'PD',  _('Public domain')
    LICENSED_COPIES   = 'LC',  _('Licensed — physical copies owned')
    PUBLISHER_DIGITAL = 'PDG', _('Publisher digital license')
    UNKNOWN           = 'UNK', _('Unclassified (treated as protected)')


class ScoreEdition(SoftDeleteModel):
    """
    A specific published PDF of a Piece (Bärenreiter vs. IMSLP scan vs. custom arrangement).
    One Piece can have many editions; conductors pick one per Concert.

    `piece` is nullable: at upload time the AI hasn't yet identified which
    work the PDF is. The Workflow A pipeline assigns it during
    `resolve_composer_and_piece`. A FAILED edition can stay pieceless.
    """
    piece = models.ForeignKey(
        Piece, on_delete=models.RESTRICT, related_name='editions',
        null=True, blank=True,
        verbose_name=_("Piece"),
    )
    pdf_file = models.FileField(
        upload_to='score_editions/',
        validators=[FileExtensionValidator(['pdf']), validate_file_size],
        verbose_name=_("PDF File"),
    )
    original_filename = models.CharField(max_length=255, verbose_name=_("Original Filename"))
    page_count = models.PositiveIntegerField(null=True, blank=True, verbose_name=_("Page Count"))
    publisher = models.CharField(max_length=120, blank=True, verbose_name=_("Publisher"))
    edition_year = models.PositiveIntegerField(null=True, blank=True, verbose_name=_("Edition Year"))
    editor_name = models.CharField(max_length=120, blank=True, verbose_name=_("Editor"))
    is_default = models.BooleanField(default=False, verbose_name=_("Default Edition"))
    license_type = models.CharField(
        max_length=3, choices=ScoreLicenseType.choices,
        default=ScoreLicenseType.UNKNOWN, db_index=True,
        help_text=_("Copyright status. Anything other than PUBLIC_DOMAIN — including "
                    "the UNKNOWN default — is treated as protected: choristers get an "
                    "in-app, watermarked copy only, and every access is logged."),
        verbose_name=_("License Type"),
    )
    copies_owned = models.PositiveIntegerField(
        null=True, blank=True,
        help_text=_("Number of physical copies the ensemble owns (LICENSED_COPIES). "
                    "Powers the 'more singers than copies' warning in the score-book cockpit."),
        verbose_name=_("Copies Owned"),
    )
    stand_whole_page = models.BooleanField(
        default=False,
        help_text=_("The score sets one system per page, so a partial view on the "
                    "stand would cut it. Opens every page whole in performance mode."),
        verbose_name=_("Whole pages on the stand"),
    )
    stand_whole_page_suggested = models.BooleanField(
        null=True, blank=True,
        help_text=_("What the ingestion analysis read off the pages: whether any page "
                    "of music carries a single system. A suggestion for the librarian, "
                    "never applied by itself. Blank when the analysis did not answer."),
        verbose_name=_("Whole pages on the stand — suggested by analysis"),
    )
    sha256 = models.CharField(
        max_length=64, db_index=True,
        help_text=_("Hex SHA-256 of the uploaded PDF — used for dedup across uploads"),
        verbose_name=_("SHA-256"),
    )
    # Under `score_editions/`, which nginx serves `internal` only: the top of a
    # licensed score is still the score, so it is handed out by the manager-only
    # `page-one` route, never as a bare media link.
    page_one = models.ImageField(
        upload_to='score_editions/page_one/', blank=True, editable=False,
        help_text=_("The top of the first page, as the library list shows it. "
                    "Rendered from the PDF when it is first read."),
        verbose_name=_("Page one"),
    )
    folio_review = models.JSONField(default=dict, blank=True, editable=False)

    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
        null=True, blank=True, related_name='+',
        verbose_name=_("Uploaded By"),
    )
    ingestion_status = models.CharField(
        max_length=4, choices=IngestionStatus.choices,
        default=IngestionStatus.PENDING, db_index=True,
        verbose_name=_("Ingestion Status"),
    )
    ingestion_cost_cents = models.PositiveIntegerField(
        default=0,
        help_text=_("AI cost of the CURRENT ingestion run, in USD cents. "
                    "Reset to 0 on every (re)ingest — enforces the per-run ceiling."),
        verbose_name=_("Ingestion Cost — this run (¢)"),
    )
    ingestion_cost_cents_lifetime = models.PositiveIntegerField(
        default=0,
        help_text=_("Cumulative AI cost across ALL ingestion runs of this edition, "
                    "in USD cents. Never reset — the true money spent on this PDF."),
        verbose_name=_("Ingestion Cost — lifetime (¢)"),
    )
    ingestion_progress = models.CharField(
        max_length=20, blank=True, choices=IngestionProgress.choices,
        help_text=_("Fine-grained current pipeline step, for the live ingestion UI. "
                    "Blank when queued or finished."),
        verbose_name=_("Ingestion Progress Step"),
    )
    ingestion_run_started_at = models.DateTimeField(
        null=True, blank=True,
        help_text=_("When the CURRENT ingestion run was dispatched. Reset on every "
                    "(re)ingest — the live elapsed timer counts from here, not from "
                    "created_at (which, on a re-ingest, can be days old)."),
        verbose_name=_("Ingestion Run Started At"),
    )
    ingestion_error = models.TextField(blank=True, verbose_name=_("Ingestion Error"))

    class Meta:
        verbose_name = _("Score Edition")
        verbose_name_plural = _("Score Editions")
        constraints = [
            models.UniqueConstraint(
                fields=['piece'],
                condition=models.Q(is_default=True, is_deleted=False),
                name='one_default_edition_per_piece',
            ),
        ]
        indexes = [
            models.Index(fields=['piece', 'ingestion_status']),
        ]

    def __str__(self) -> str:
        suffix = f" ({self.publisher})" if self.publisher else ""
        title = self.piece.title if self.piece else _("Unassigned edition")
        return f"{title}{suffix}"

    @property
    def is_license_protected(self) -> bool:
        """True for every edition that is not explicitly public domain (UNKNOWN
        included). The single predicate behind export gating + watermarking —
        see archive.score_protection for the role-aware policy that consumes it."""
        return self.license_type != ScoreLicenseType.PUBLIC_DOMAIN

    def reviewed_folios(self) -> list[dict]:
        """Only coordinates reviewed against these exact PDF bytes are usable."""
        if self.folio_review.get("sha256") == self.sha256:
            return self.folio_review.get("rules", [])
        return []


class Translation(SoftDeleteModel):
    """
    A translation of a Piece (or a single Movement) into a target language.
    Multiple translations per piece are common (English, French, Polish singers in one ensemble).
    """
    piece = models.ForeignKey(
        Piece, on_delete=models.CASCADE, related_name='translations',
        verbose_name=_("Piece"),
    )
    movement = models.ForeignKey(
        Movement, on_delete=models.CASCADE,
        null=True, blank=True, related_name='translations',
        verbose_name=_("Movement"),
    )
    target_language = models.CharField(
        max_length=8,
        help_text=_("ISO 639-1, e.g. 'en', 'pl', 'fr'"),
        verbose_name=_("Target Language"),
    )
    text = models.TextField(verbose_name=_("Translated Text"))
    is_singable = models.BooleanField(
        default=False,
        help_text=_("True if the translation preserves meter for singing; False if literal."),
        verbose_name=_("Singable"),
    )
    translator = models.CharField(
        max_length=120, blank=True,
        help_text=_("Credited translator, printed under the translation in concert materials."),
        verbose_name=_("Translator"),
    )

    class Meta:
        verbose_name = _("Translation")
        verbose_name_plural = _("Translations")
        indexes = [
            models.Index(fields=['piece', 'target_language']),
        ]

    def __str__(self) -> str:
        scope = self.movement.title if self.movement else self.piece.title
        return f"{scope} [{self.target_language}]"


class RecordingSource(models.TextChoices):
    SPOTIFY = 'SPF', _('Spotify')
    YOUTUBE = 'YTB', _('YouTube')
    APPLE   = 'APL', _('Apple Music')
    OTHER   = 'OTH', _('Other')


class Recording(SoftDeleteModel):
    """
    A specific recording of a Piece on Spotify / YouTube / etc.
    Replaces the single-URL fields on Piece (which remain for legacy compatibility).
    """
    piece = models.ForeignKey(
        Piece, on_delete=models.CASCADE, related_name='recordings',
        verbose_name=_("Piece"),
    )
    source = models.CharField(max_length=3, choices=RecordingSource.choices, verbose_name=_("Source"))
    external_id = models.CharField(max_length=100, db_index=True, verbose_name=_("External ID"))
    url = models.URLField(verbose_name=_("URL"))
    performer = models.CharField(max_length=200, blank=True, verbose_name=_("Performer / Ensemble"))
    year = models.PositiveIntegerField(null=True, blank=True, verbose_name=_("Year"))
    duration_seconds = models.PositiveIntegerField(null=True, blank=True, verbose_name=_("Duration (s)"))
    is_featured = models.BooleanField(default=False, verbose_name=_("Featured"))

    class Meta:
        verbose_name = _("Recording")
        verbose_name_plural = _("Recordings")
        constraints = [
            models.UniqueConstraint(
                fields=['source', 'external_id'],
                condition=models.Q(is_deleted=False),
                name='unique_active_recording_per_source',
            ),
        ]

    def __str__(self) -> str:
        return f"{self.piece.title} — {self.get_source_display()} ({self.performer or 'unknown'})"


class AnnotationType(models.TextChoices):
    HIGHLIGHT = 'HL', _('Highlight')
    COMMENT   = 'CM', _('Text Comment')
    FREEHAND  = 'FH', _('Freehand Pen')
    STAMP     = 'ST', _('Stamp / Symbol')
    # A jump the reader taps (D.S., a coda, a repeat across a turn). It moves the
    # stand and says nothing on paper, so print and the cockpit's census skip it.
    LINK      = 'LK', _('Jump link')
    # A rectangle of paper over the print ("Korektor"), so a printed sign can be
    # replaced cleanly. It hides the engraving, never another mark: every
    # renderer draws covers first, under everything else.
    COVER     = 'CV', _('Cover')


# Well-known annotation layers. `layer_name` stays a free CharField (ad-hoc
# layers like 'rehearsal-2026-05-18' remain possible), but access control in
# AnnotationViewSet keys off these four:
#   shared    → conductor→choir markings, pushed to every cast chorister
#   conductor → the maestro's private cues
#   leader    → cues for whoever is standing in front of the choir this evening,
#               readable by a delegate who is not a manager. Separate from
#               'conductor' on purpose: that layer carries judgements about the
#               singers themselves, so handing one of them the key to it would
#               hand them the remarks about their own section. A note reaches a
#               stand-in because it was written for one, never because a switch
#               was flipped over notes written for nobody.
#   personal  → a single user's own pencil marks, scoped by created_by and
#               invisible to everyone else (managers included)
SHARED_ANNOTATION_LAYER = 'shared'
CONDUCTOR_ANNOTATION_LAYER = 'conductor'
LEADER_ANNOTATION_LAYER = 'leader'
PERSONAL_ANNOTATION_LAYER = 'personal'


class Annotation(SoftDeleteModel):
    """
    A markup layer rendered on top of a ScoreEdition's PDF.
    Stored as data — never mutates the source PDF — and flattened into the
    final concert binder at compile time.
    """
    edition = models.ForeignKey(
        ScoreEdition, on_delete=models.CASCADE, related_name='annotations',
        verbose_name=_("Edition"),
    )
    page_number = models.PositiveIntegerField(verbose_name=_("Page Number"))
    annotation_type = models.CharField(max_length=2, choices=AnnotationType.choices, verbose_name=_("Type"))
    payload = models.JSONField(
        help_text=_(
            "Shape varies by annotation_type, validated + sanitized server-side: "
            "FH/HL store {paths:[[[x,y],...]], width} (normalized 0..1, width as a "
            "fraction of page width); CM stores {x, y, text, display:'pin'|'inline'}; "
            "ST stores {x, y, symbol}; LK stores {x, y, target_page, target_y}."
        ),
        verbose_name=_("Payload"),
    )
    # The palette's unreserved end (see archive/annotation_palette.py). A mark
    # written without naming a colour must never land in the conductor's ink.
    color = models.CharField(max_length=9, default='#1F2933', verbose_name=_("Color (RGBA Hex)"))
    layer_name = models.CharField(
        max_length=80, default='conductor',
        help_text=_(
            "e.g. 'conductor', 'shared', 'leader' (cues for whoever runs the "
            "rehearsal), 'personal' (the writer's private pencil marks), "
            "'rehearsal-2026-05-18'"
        ),
        verbose_name=_("Layer Name"),
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
        null=True, blank=True, related_name='+',
        verbose_name=_("Created By"),
    )
    # What a reader is told is new keys on this, never on `updated_at`: moving,
    # resizing or recolouring a mark says nothing new, and a tidy that nudges
    # forty marks would otherwise light up all forty on every stand.
    content_at = models.DateTimeField(
        default=timezone.now,
        help_text=_(
            "When this mark last said something new: created, restored, its "
            "words or symbol changed, or it was moved to another layer or edition."
        ),
        verbose_name=_("Content changed at"),
    )
    # "Odłóż uwagi": a piece returning next season brings its marks back with
    # the edition, and the conductor sets last season's aside rather than
    # erasing them. Every mark set aside in one gesture shares this moment, so
    # the moment is also the name of the set it is restored by. A set-aside
    # mark is out of every reader's view, the book and the print alike, but it
    # is not erased: it keeps its id, author and stacking order for the restore.
    archived_at = models.DateTimeField(
        null=True, blank=True, db_index=True,
        help_text=_("When the conductor set this mark aside. Empty while it is on the page."),
        verbose_name=_("Set aside at"),
    )
    # Which sections the mark is for (see archive/annotation_voices.py). A
    # reader's filter and "Powiadom chór" read it on the choir's layer; on the
    # leader's it is a label. The layer stays the only rule of who may read
    # the mark at all.
    voices = models.JSONField(
        default=list, blank=True,
        help_text=_("Section letters (S, A, T, B) the mark is addressed to. Empty means tutti."),
        verbose_name=_("Voices"),
    )

    class Meta:
        verbose_name = _("Annotation")
        verbose_name_plural = _("Annotations")
        indexes = [
            models.Index(fields=['edition', 'page_number']),
            models.Index(fields=['edition', 'layer_name']),
        ]

    def __str__(self) -> str:
        return f"{self.get_annotation_type_display()} on {self.edition} p.{self.page_number}"

    def restore(self, *, as_news: bool = False) -> None:
        """
        Puts an erased or set-aside mark back on the page.

        `as_news` stamps `content_at`: a set the conductor brings back for a new
        season is news to the choir again. An undo is not. A mark put back
        seconds after a mistaken erase says nothing it did not say before, so it
        keeps the moment it last said something, and the choir is neither shown
        it as new nor offered it again under "Powiadom chór".
        """
        now = timezone.now()
        self.is_deleted = False
        self.archived_at = None
        self.updated_at = now
        fields = ['is_deleted', 'archived_at', 'updated_at']
        if as_news:
            self.content_at = now
            fields.append('content_at')
        self.save(update_fields=fields)


class AnnotationReadState(models.Model):
    """
    How far one reader has looked at the marks on one edition: every mark whose
    `content_at` is later than `seen_at` is new to them.

    No row means nothing is new. The first open writes one, so a reader meets
    marks that existed before that open as the score they asked for, not as a
    list of news. `seen_at` only moves forward, and only to a `content_at` the
    reader's device rendered, so a phone's wrong clock cannot hide a mark.

    A plain model, not a SoftDeleteModel: a read pointer has no history worth
    keeping, and account erasure deletes these rows outright.
    """
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
        related_name='annotation_read_states',
        verbose_name=_("User"),
    )
    edition = models.ForeignKey(
        ScoreEdition, on_delete=models.CASCADE, related_name='read_states',
        verbose_name=_("Edition"),
    )
    seen_at = models.DateTimeField(
        help_text=_("Marks that changed after this moment are new to this reader."),
        verbose_name=_("Seen up to"),
    )

    class Meta:
        verbose_name = _("Annotation read state")
        verbose_name_plural = _("Annotation read states")
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'edition'], name='unique_annotation_read_state',
            ),
        ]

    def __str__(self) -> str:
        return f"{self.user_id} read {self.edition_id} up to {self.seen_at:%Y-%m-%d %H:%M}"


class ProgramNote(SoftDeleteModel):
    """
    Audience-facing program note for a Piece. May be canonical (no project)
    or concert-specific (tied to a roster.Project).
    """
    piece = models.ForeignKey(
        Piece, on_delete=models.CASCADE, related_name='program_notes',
        verbose_name=_("Piece"),
    )
    project = models.ForeignKey(
        'roster.Project', on_delete=models.CASCADE,
        null=True, blank=True, related_name='program_notes',
        verbose_name=_("Project"),
    )
    language = models.CharField(max_length=8, default='en', verbose_name=_("Language"))
    target_tone = models.CharField(
        max_length=40, default='accessible',
        help_text=_("e.g. 'accessible', 'scholarly', 'devotional'"),
        verbose_name=_("Target Tone"),
    )
    word_count_target = models.PositiveIntegerField(default=250, verbose_name=_("Word Count Target"))
    content = models.TextField(verbose_name=_("Content"))
    is_approved = models.BooleanField(default=False, verbose_name=_("Approved by Conductor"))

    class Meta:
        verbose_name = _("Program Note")
        verbose_name_plural = _("Program Notes")
        indexes = [
            models.Index(fields=['piece', 'language']),
            models.Index(fields=['project', 'language']),
        ]

    def __str__(self) -> str:
        scope = f"{self.project.title} / " if self.project else ""
        return f"{scope}{self.piece.title} ({self.language})"


class ProvenanceRecord(SoftDeleteModel):
    """
    Records WHERE a specific field's value came from. Powers the
    "AI-suggested vs. verified" UI, one-click regenerate, and audit reporting.

    Every field populated by AI or by an external API gets a row here.
    The generic FK lets one log table serve every domain entity.
    """
    content_type = models.ForeignKey(
        'contenttypes.ContentType', on_delete=models.CASCADE,
        verbose_name=_("Content Type"),
    )
    object_id = models.UUIDField(verbose_name=_("Object ID"))
    target = GenericForeignKey('content_type', 'object_id')

    field_name = models.CharField(max_length=80, verbose_name=_("Field Name"))
    source = models.CharField(max_length=3, choices=ProvenanceSource.choices, verbose_name=_("Source"))
    source_reference = models.CharField(
        max_length=200, blank=True,
        help_text=_("mbid, Wikidata QID, Spotify track ID, URL, etc."),
        verbose_name=_("Source Reference"),
    )
    confidence = models.FloatField(default=1.0, verbose_name=_("Confidence"))
    prompt_version = models.CharField(max_length=80, blank=True, verbose_name=_("Prompt Version"))
    model_version = models.CharField(max_length=80, blank=True, verbose_name=_("Model Version"))
    retrieved_at = models.DateTimeField(auto_now_add=True, verbose_name=_("Retrieved At"))

    class Meta:
        verbose_name = _("Provenance Record")
        verbose_name_plural = _("Provenance Records")
        indexes = [
            models.Index(fields=['content_type', 'object_id', 'field_name']),
            models.Index(fields=['source', 'retrieved_at']),
        ]

    def __str__(self) -> str:
        return f"{self.field_name} ← {self.get_source_display()} @ {self.retrieved_at:%Y-%m-%d}"


class ScoreAccessLog(SoftDeleteModel):
    """
    Append-only record of every served access to a protected score — the single
    edition download AND the concert score-book binder. This is the due-diligence
    trail a publisher audit would ask for: who received a copy, of what, when.

    `copy_number` is the per-recipient sequence stamped into the watermark
    footer ("Egzemplarz nr N"): assigned once per (scope, user) and reused on
    every re-download, so one singer's printed copy always carries one number.
    It is null for a clean (unwatermarked) manager serve — those are logged too,
    but consume no copy number since no physical stamped copy leaves.

    Scope is the edition (single download) or the (project, build_version) pair
    (binder): a fresh build re-arms numbering, matching a new physical print run.
    """
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL,
        null=True, blank=True, related_name='+',
        verbose_name=_("User"),
    )
    edition = models.ForeignKey(
        ScoreEdition, on_delete=models.SET_NULL,
        null=True, blank=True, related_name='access_logs',
        verbose_name=_("Edition"),
    )
    project = models.ForeignKey(
        'roster.Project', on_delete=models.SET_NULL,
        null=True, blank=True, related_name='+',
        verbose_name=_("Project"),
    )
    build_version = models.PositiveIntegerField(
        null=True, blank=True,
        help_text=_("Score-book build the binder access served (null for a single edition)."),
        verbose_name=_("Build Version"),
    )
    copy_number = models.PositiveIntegerField(
        null=True, blank=True,
        help_text=_("Per-recipient copy sequence stamped in the watermark; null for a clean serve."),
        verbose_name=_("Copy Number"),
    )
    was_watermarked = models.BooleanField(
        default=False,
        help_text=_("Whether the served PDF carried the personal watermark footer."),
        verbose_name=_("Watermarked"),
    )

    class Meta:
        verbose_name = _("Score Access Log")
        verbose_name_plural = _("Score Access Logs")
        indexes = [
            models.Index(fields=['edition', 'user']),
            models.Index(fields=['project', 'build_version', 'user']),
            models.Index(fields=['-created_at']),
        ]

    def __str__(self) -> str:
        scope = self.edition_id or f"project {self.project_id} v{self.build_version}"
        num = f" #{self.copy_number}" if self.copy_number else ""
        return f"access{num} · {scope} @ {self.created_at:%Y-%m-%d %H:%M}"
