# roster/dtos.py
# ==========================================
# Roster Data Transfer Objects (DTOs)
# ==========================================
from datetime import datetime, time, timedelta
from typing import Annotated, Self
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    ValidationInfo,
    field_validator,
    model_validator,
)

from core.constants import VoiceLine
from core.voice_labels import SECTION_LETTERS, canonical_section_letters

from .domain.day_plan import (
    LABEL_MAX_LENGTH,
    NOTE_MAX_LENGTH,
    DayPlanCalled,
    DayPlanKind,
    default_called,
)
from .domain.day_timeline import MAX_DAY_OFFSET, MIN_DAY_OFFSET, MINUTES_PER_DAY
from .domain.liturgy import SLOTS_BY_CODE
from .domain.vocal_range import VOCAL_RANGE_MIDI_MAX, VOCAL_RANGE_MIDI_MIN, range_shape_error
from .models import Attendance, Participation, PieceReadiness, Project, VoiceType

# A point's day, counted from concert day. Strict, because ``bool`` is an
# ``int`` subclass and lax mode would store ``true`` as the day after.
DayOffset = Annotated[int, Field(ge=MIN_DAY_OFFSET, le=MAX_DAY_OFFSET, strict=True)]
DAY_PLAN_KIND_VALUES = frozenset(DayPlanKind.values)
DAY_PLAN_CALLED_VALUES = frozenset(DayPlanCalled.values)

SUPPORTED_LANGUAGE_CODES = frozenset({"en", "pl", "fr"})
SALUTATION_VALUES = frozenset({"F", "M", "N"})
ATTENDANCE_STATUS_VALUES = frozenset(Attendance.Status.values)
ABSENCE_RANGE_STATUS_VALUES = frozenset(
    {Attendance.Status.ABSENT.value, Attendance.Status.EXCUSED.value}
)
MAX_ABSENCE_RANGE = timedelta(days=366)
PROJECT_STATUS_VALUES = frozenset(Project.Status.values)
PROJECT_EVENT_KIND_VALUES = frozenset(Project.EventKind.values)
PARTICIPATION_STATUS_VALUES = frozenset(Participation.Status.values)
VOICE_TYPE_VALUES = frozenset(VoiceType.values)
VOICE_LINE_VALUES = frozenset(VoiceLine.values)
PIECE_READINESS_STATUS_VALUES = frozenset(PieceReadiness.Status.values)


def _require_choice(value: str, allowed_values: frozenset[str], field_name: str) -> str:
    if value not in allowed_values:
        allowed = ", ".join(sorted(allowed_values))
        raise ValueError(f"{field_name} must be one of: {allowed}.")
    return value


def _validate_timezone(value: str) -> str:
    try:
        ZoneInfo(value)
    except ZoneInfoNotFoundError as exc:
        raise ValueError("timezone must be a valid IANA timezone name.") from exc
    return value


def _validate_called_sections(value: str) -> str:
    """The model's own rule (`validate_called_sections`), surfaced as the DTO's
    error so a wrong spelling is refused before the service writes."""
    if value != canonical_section_letters(value):
        raise ValueError(
            f"called_sections must be letters from '{SECTION_LETTERS}' in that order, each at most once."
        )
    return value


def validate_instrument(voice_type: str, instrument: str | None) -> None:
    """An instrument belongs to an instrumentalist and to nobody else.

    Shared by the create DTO and the manager's PATCH serializer so the two
    write paths cannot drift: a player without an instrument would print as a
    bare "Instrumentalist" on every sheet, and a singer carrying one would
    print it as if it were their voice.
    """
    if voice_type == VoiceType.INSTRUMENTALIST:
        if not instrument:
            raise ValueError("instrument is required for an instrumentalist.")
    elif instrument:
        raise ValueError("instrument may only be set for an instrumentalist.")


def _strip_required_text(value: object) -> object:
    if not isinstance(value, str):
        return value
    stripped = value.strip()
    if not stripped:
        raise ValueError("Value cannot be blank.")
    return stripped


def _blankable_string(value: object) -> object:
    if value is None:
        return ""
    if not isinstance(value, str):
        return value
    return value.strip()


def _blankable_optional_string(value: object) -> object:
    if value is None:
        return None
    if not isinstance(value, str):
        return value
    stripped = value.strip()
    return stripped or None


def _freeze_sequence(value: object) -> object:
    """Container coercion only — a DTO field must not be a mutable list shared
    with the caller."""
    if value is None:
        return ()
    if isinstance(value, list | tuple):
        return tuple(value)
    return value


class StrictDTO(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid", validate_by_name=True, validate_by_alias=True)


class DayPlanPointDTO(StrictDTO):
    """One point of the day plan as the editor sends it. Position is the index
    in the list; the service orders the list by the plan's rule before it is
    stored. The plan is saved whole, so a point carries no id.

    ``called`` left out takes the kind's default (``day_plan.default_called``):
    a journey is the travelling party's, a set-up the crew's. ``called_sections``
    is set exactly when ``called`` is ``SECTIONS``."""

    kind: str = Field(default='', max_length=12)
    label: str = Field(default='', max_length=LABEL_MAX_LENGTH)
    note: str = Field(default='', max_length=NOTE_MAX_LENGTH)
    day: DayOffset = 0
    starts_at: time | None = None
    minutes: int | None = Field(default=None, gt=0, le=MINUTES_PER_DAY)
    location_id: UUID | None = None
    called: str | None = None
    called_sections: str = Field(default='', max_length=len(SECTION_LETTERS))

    @field_validator("label", "note", "called_sections", mode="before")
    @classmethod
    def normalize_text(cls, value: object) -> object:
        return _blankable_string(value)

    @field_validator("kind")
    @classmethod
    def validate_kind(cls, value: str) -> str:
        return _require_choice(value, DAY_PLAN_KIND_VALUES, "kind") if value else value

    @field_validator("called")
    @classmethod
    def validate_called(cls, value: str | None) -> str | None:
        return _require_choice(value, DAY_PLAN_CALLED_VALUES, "called") if value is not None else value

    @field_validator("called_sections")
    @classmethod
    def validate_called_sections(cls, value: str) -> str:
        return _validate_called_sections(value)

    @model_validator(mode="after")
    def require_a_name(self):
        if not self.kind and not self.label:
            raise ValueError("A point needs a kind or a label.")
        return self

    @model_validator(mode="after")
    def sections_only_for_a_sectional_call(self):
        if (self.called == DayPlanCalled.SECTIONS) != bool(self.called_sections):
            raise ValueError("called_sections is set exactly when called is SECTIONS.")
        return self

    @property
    def resolved_called(self) -> str:
        """Who the point is for, the kind's default when the editor sent none."""
        return self.called if self.called is not None else default_called(self.kind)


def _day_plan_rows(value: object) -> object:
    return _freeze_sequence(value)


class ArtistCreateDTO(StrictDTO):
    # Widths track `AbstractUser` (150), which is where these values are actually
    # persisted — a narrower limit here would reject a name the account accepts.
    first_name: str = Field(..., min_length=1, max_length=150)
    last_name: str = Field(..., min_length=1, max_length=150)
    first_name_vocative: str | None = Field(None, max_length=150)
    # A member who will not use the app is added without an address, and only
    # when the client says so explicitly: a blank field alone is a mistake to
    # refuse, not a decision. Declared before `email`, whose validator reads it.
    without_email: bool = False
    email: EmailStr | None = Field(None, validate_default=True)
    voice_type: str = Field(..., min_length=2, max_length=5)
    instrument: str | None = Field(None, max_length=60)
    phone_number: str | None = Field(None, max_length=32)
    sight_reading_skill: int | None = Field(None, ge=1, le=5)
    # The conductor's assessment, as MIDI (see `Artist.assessed_*`). All four
    # empty is the usual answer when adding somebody.
    assessed_tessitura_low: int | None = Field(None, ge=VOCAL_RANGE_MIDI_MIN, le=VOCAL_RANGE_MIDI_MAX)
    assessed_tessitura_high: int | None = Field(None, ge=VOCAL_RANGE_MIDI_MIN, le=VOCAL_RANGE_MIDI_MAX)
    assessed_extreme_low: int | None = Field(None, ge=VOCAL_RANGE_MIDI_MIN, le=VOCAL_RANGE_MIDI_MAX)
    assessed_extreme_high: int | None = Field(None, ge=VOCAL_RANGE_MIDI_MIN, le=VOCAL_RANGE_MIDI_MAX)
    language: str = Field(default='pl', max_length=10)
    salutation: str = Field(default='N', max_length=1)

    @field_validator("first_name", "last_name", mode="before")
    @classmethod
    def normalize_required_text(cls, value: object) -> object:
        return _strip_required_text(value)

    @field_validator(
        "first_name_vocative", "instrument", "phone_number",
        mode="before",
    )
    @classmethod
    def normalize_optional_text(cls, value: object) -> object:
        return _blankable_optional_string(value)

    @field_validator("email", mode="before")
    @classmethod
    def normalize_email(cls, value: object) -> object:
        return _blankable_optional_string(value)

    @field_validator("email")
    @classmethod
    def require_email_unless_waived(cls, value: str | None, info: ValidationInfo) -> str | None:
        """The address and the waiver have to agree. Either one alone would let a
        member be added without an address by accident — an empty field that
        nobody noticed, or a stale flag riding along with a typed address."""
        waived = bool(info.data.get("without_email", False))
        if waived and value:
            raise ValueError("email must be empty when without_email is set.")
        if not waived and not value:
            raise ValueError("email is required unless without_email is set.")
        return value

    @field_validator("voice_type")
    @classmethod
    def validate_voice_type(cls, value: str) -> str:
        return _require_choice(value, VOICE_TYPE_VALUES, "voice_type")

    @model_validator(mode="after")
    def validate_instrument_for_voice_type(self) -> Self:
        validate_instrument(self.voice_type, self.instrument)
        return self

    @model_validator(mode="after")
    def validate_assessed_range_shape(self) -> Self:
        error = range_shape_error(
            self.assessed_tessitura_low, self.assessed_tessitura_high,
            self.assessed_extreme_low, self.assessed_extreme_high,
            required=False,
        )
        if error is not None:
            raise ValueError(f"assessed_{error.slot}: {error.message}")
        return self

    @field_validator("language")
    @classmethod
    def validate_language(cls, value: str) -> str:
        return _require_choice(value, SUPPORTED_LANGUAGE_CODES, "language")

    @field_validator("salutation")
    @classmethod
    def validate_salutation(cls, value: str) -> str:
        return _require_choice((value or "N").upper(), SALUTATION_VALUES, "salutation")


class AttendanceRecordDTO(StrictDTO):
    """One attendance row, written by either of its two authors.

    Two flags, because the roll call and the verdict are two different powers and
    only one of them is lent out:

    `can_take_roll_call` is the authority to write the CHOIR's record rather than
    one's own report, and it carries three consequences: rows about other
    singers, the evening's window no longer applying, and no manager
    notification — a roll call of forty is not forty absence requests. A manager
    holds it, and so does whoever was handed the project for a fortnight.

    `is_manager` decides only whether marking somebody EXCUSED or ABSENT is a
    VERDICT on their request, which notifies them. A stand-in ticking a box in
    front of the choir is recording who turned up, not ruling on anyone's
    excuse — so they take the roll call without ever answering a request.
    """

    requesting_user_id: int | str
    can_take_roll_call: bool = False
    is_manager: bool = False
    participation_id: UUID = Field(alias="participation")
    rehearsal_id: UUID = Field(alias="rehearsal")
    status: str = Field(..., min_length=1, max_length=10)
    minutes_late: int | None = Field(None, ge=0)
    excuse_note: str = Field(default='', max_length=255)

    @field_validator("status")
    @classmethod
    def validate_status(cls, value: str) -> str:
        return _require_choice(value, ATTENDANCE_STATUS_VALUES, "status")

    @field_validator("excuse_note", mode="before")
    @classmethod
    def normalize_excuse_note(cls, value: object) -> object:
        return _blankable_string(value)


class AttendanceRangeWindowDTO(StrictDTO):
    """One artist, one span of days — the question both the preview and the write
    ask, so neither can resolve a different set of rehearsals than the other.

    The window is wall-clock (`yyyy-MM-ddTHH:mm`, no offset) and inclusive at both
    ends, because "away until the 21st" is a calendar fact and not an instant —
    the service reads it against each rehearsal's own venue clock.
    """

    requesting_user_id: int | str
    is_manager: bool = False
    artist_id: UUID = Field(alias="artist")
    window_start: datetime = Field(alias="starts_at")
    window_end: datetime = Field(alias="ends_at")

    @field_validator("window_start", "window_end")
    @classmethod
    def require_wall_clock(cls, value: datetime) -> datetime:
        if value.tzinfo is not None:
            raise ValueError("The range is wall-clock — send it without a UTC offset.")
        return value

    @model_validator(mode="after")
    def validate_window(self) -> Self:
        if self.window_end < self.window_start:
            raise ValueError("ends_at must not precede starts_at.")
        # A mistyped year would otherwise reach back over a singer's whole
        # history and rewrite it in one request.
        if self.window_end - self.window_start > MAX_ABSENCE_RANGE:
            raise ValueError("The range may not span more than a year.")
        return self


class AttendanceRangeDTO(AttendanceRangeWindowDTO):
    """One absence stated once for a span of days, instead of once per evening.

    Only the two absence statuses ride a range. A run of days is a statement about
    being away; lateness and presence are statements about one evening, and
    `minutes_late` has no meaning spread over a fortnight.
    """

    status: str = Field(..., min_length=1, max_length=10)
    excuse_note: str = Field(default='', max_length=255)

    @field_validator("status")
    @classmethod
    def validate_status(cls, value: str) -> str:
        return _require_choice(value, ABSENCE_RANGE_STATUS_VALUES, "status")

    @field_validator("excuse_note", mode="before")
    @classmethod
    def normalize_excuse_note(cls, value: object) -> object:
        return _blankable_string(value)


class ParticipationStatusUpdateDTO(StrictDTO):
    """Data contract for artist or manager participation status changes."""

    status: str = Field(..., max_length=3)

    @field_validator("status")
    @classmethod
    def validate_status(cls, value: str) -> str:
        return _require_choice(value, PARTICIPATION_STATUS_VALUES, "status")


class CastOrderRowDTO(StrictDTO):
    """One singer's place in the section the conductor just arranged."""

    participation: UUID
    section_rank: int = Field(..., ge=0)


class CastOrderDTO(StrictDTO):
    """A rearranged voice section, sent whole.

    Reordering is not a per-singer edit: moving one name moves every name under
    it, so a drag that arrived as forty PATCHes would be forty requests, forty
    chances to half-succeed, and an order nobody could reconstruct from the ones
    that landed. The client sends the section as it now reads and the server
    writes it in one transaction.

    Only the rows named here are touched — sections nobody rearranged keep
    whatever they had, including nothing at all.
    """

    project: UUID
    order: tuple[CastOrderRowDTO, ...] = Field(default_factory=tuple)

    @field_validator("order", mode="before")
    @classmethod
    def normalize_order(cls, value: object) -> object:
        if value is None:
            return ()
        if isinstance(value, list | tuple):
            return tuple(value)
        return value

    @model_validator(mode="after")
    def reject_repeated_participations(self) -> Self:
        seen: set[UUID] = set()
        for row in self.order:
            if row.participation in seen:
                raise ValueError("order must name each participation at most once.")
            seen.add(row.participation)
        return self


class ProgrammeOrderRowDTO(StrictDTO):
    """One piece's place in the programme the manager just arranged. The place
    may come with the moment or the encore that put it there: a piece moved to
    another moment of the rite is one edit, not a moment and then an order."""

    id: UUID
    order: int = Field(..., ge=1)
    liturgical_slot: str | None = None
    is_encore: bool | None = None

    @field_validator("liturgical_slot")
    @classmethod
    def validate_slot(cls, value: str | None) -> str | None:
        if value is None or value == "":
            return value
        return _require_choice(value, frozenset(SLOTS_BY_CODE), "liturgical_slot")


class ProgrammeOrderDTO(StrictDTO):
    """A project's programme, sent whole in its new order.

    Whole, because positions are unique per project: a part of a programme
    renumbered on its own collides with the rest of it. The server writes the
    order in one transaction and files it by the pieces' places
    (`programme_sort_key`), so what it stores is what every reader shows.
    """

    project: UUID
    order: tuple[ProgrammeOrderRowDTO, ...] = Field(default_factory=tuple)

    @field_validator("order", mode="before")
    @classmethod
    def normalize_order(cls, value: object) -> object:
        if value is None:
            return ()
        if isinstance(value, list | tuple):
            return tuple(value)
        return value

    @model_validator(mode="after")
    def reject_repeats(self) -> Self:
        ids = [row.id for row in self.order]
        if len(set(ids)) != len(ids):
            raise ValueError("order must name each programme item once.")
        positions = [row.order for row in self.order]
        if len(set(positions)) != len(positions):
            raise ValueError("order must give each programme item its own position.")
        return self


class PieceReadinessUpdateDTO(StrictDTO):
    """Data contract for an artist's practice-readiness self report on one piece."""

    piece: UUID
    status: str = Field(..., max_length=12)

    @field_validator("status")
    @classmethod
    def validate_status(cls, value: str) -> str:
        return _require_choice(value, PIECE_READINESS_STATUS_VALUES, "status")


class VocalRangeProposalDTO(StrictDTO):
    """A singer's own tessitura, written by touching sounding keys, never typed
    note names — see docs/specs/vocal-range-self-report-2026-09.md ("Thesis").
    All values are MIDI numbers; notation is presentation only.

    The tessitura is required; the extremes are optional and null means
    "nothing beyond the tessitura", not zero.
    """

    tessitura_low: int = Field(..., ge=VOCAL_RANGE_MIDI_MIN, le=VOCAL_RANGE_MIDI_MAX)
    tessitura_high: int = Field(..., ge=VOCAL_RANGE_MIDI_MIN, le=VOCAL_RANGE_MIDI_MAX)
    extreme_low: int | None = Field(None, ge=VOCAL_RANGE_MIDI_MIN, le=VOCAL_RANGE_MIDI_MAX)
    extreme_high: int | None = Field(None, ge=VOCAL_RANGE_MIDI_MIN, le=VOCAL_RANGE_MIDI_MAX)
    comment: str = Field(default='', max_length=500)

    @field_validator("comment", mode="before")
    @classmethod
    def normalize_comment(cls, value: object) -> object:
        return _blankable_string(value)

    @model_validator(mode="after")
    def validate_range_shape(self) -> Self:
        error = range_shape_error(
            self.tessitura_low, self.tessitura_high, self.extreme_low, self.extreme_high,
            required=True,
        )
        if error is not None:
            raise ValueError(error.message)
        return self


class PieceCastingRowDTO(StrictDTO):
    """One seat on the divisi board: this participant, on this voice line."""

    participation: UUID
    voice_line: str = Field(..., max_length=5)
    gives_pitch: bool = False
    notes: str = Field(default='', max_length=200)

    @field_validator("voice_line")
    @classmethod
    def validate_voice_line(cls, value: str) -> str:
        return _require_choice(value, VOICE_LINE_VALUES - {VoiceLine.SOLO}, "voice_line")

    @field_validator("notes", mode="before")
    @classmethod
    def normalize_notes(cls, value: object) -> object:
        return _blankable_string(value)


class PieceBoardDTO(StrictDTO):
    """The complete divisi board for one piece.

    Declarative rather than incremental: whatever the conductor sees on screen is
    what gets sent, and the server reconciles. One save is one request and at most
    one announcement per affected singer — where the per-casting endpoints issued
    one of each per drag, and could leave the board half-written when a later call
    failed.

    An empty `castings` list is legitimate — it clears the piece.
    """

    piece: UUID
    castings: tuple[PieceCastingRowDTO, ...] = Field(default_factory=tuple)

    @field_validator("castings", mode="before")
    @classmethod
    def normalize_castings(cls, value: object) -> object:
        if value is None:
            return ()
        if isinstance(value, list | tuple):
            return tuple(value)
        return value

    @model_validator(mode="after")
    def reject_repeated_participants(self):
        seen: set[UUID] = set()
        for row in self.castings:
            if row.participation in seen:
                raise ValueError("castings must hold at most one voice line per participant.")
            seen.add(row.participation)
        return self


class PieceCastingBoardDTO(PieceBoardDTO):
    """One piece's board, named with the project it belongs to."""

    project: UUID


class PieceCastingBoardsDTO(StrictDTO):
    """Several boards of one project, saved as one act.

    What the line-up fill sends: the programme is cast in a single stroke, so it
    must land as a single stroke — a per-piece loop that fails on the eighth
    request leaves the conductor guessing which seven took.

    Each entry is a whole board, exactly as the single-piece endpoint takes one,
    which is what lets both paths share the same reconciliation.
    """

    project: UUID
    boards: tuple[PieceBoardDTO, ...] = Field(default_factory=tuple)

    @field_validator("boards", mode="before")
    @classmethod
    def normalize_boards(cls, value: object) -> object:
        if value is None:
            return ()
        if isinstance(value, list | tuple):
            return tuple(value)
        return value

    @model_validator(mode="after")
    def reject_repeated_pieces(self):
        seen: set[UUID] = set()
        for board in self.boards:
            if board.piece in seen:
                raise ValueError("boards must hold at most one board per piece.")
            seen.add(board.piece)
        return self


# A place in the score ("lit. 7, bars 12-20"), not a passage's text. The column
# is unbounded; the cap belongs to the write contract.
SCORE_REFERENCE_MAX_LENGTH = 500


class SoloAssignmentRowDTO(StrictDTO):
    """One ordered named solo position; an empty performer leaves it open."""

    id: UUID | None = None
    label: str = Field(..., min_length=1, max_length=200)
    score_reference: str = Field(default='', max_length=SCORE_REFERENCE_MAX_LENGTH)
    participation: UUID | None = None
    notes: str = Field(default='', max_length=200)
    gives_pitch: bool = False
    position: int = Field(..., ge=0)

    @field_validator('label')
    @classmethod
    def validate_label(cls, value: str) -> str:
        label = value.strip()
        if not label:
            raise ValueError('label must not be blank.')
        return label

    @field_validator('notes', 'score_reference', mode='before')
    @classmethod
    def normalize_text(cls, value: object) -> object:
        return _blankable_string(value)


class PieceSoloAssignmentsDTO(StrictDTO):
    project: UUID
    piece: UUID
    solo_assignments: tuple[SoloAssignmentRowDTO, ...]

    @model_validator(mode='after')
    def reject_duplicate_ids_and_positions(self):
        ids = [row.id for row in self.solo_assignments if row.id is not None]
        positions = [row.position for row in self.solo_assignments]
        if len(ids) != len(set(ids)) or len(positions) != len(set(positions)):
            raise ValueError('Solo assignment IDs and positions must be unique.')
        return self


class ConvertLegacySoloDTO(StrictDTO):
    casting: UUID
    label: str = Field(..., min_length=1, max_length=200)
    score_reference: str = Field(default='', max_length=SCORE_REFERENCE_MAX_LENGTH)
    position: int = Field(..., ge=0)

    @field_validator('label')
    @classmethod
    def validate_label(cls, value: str) -> str:
        label = value.strip()
        if not label:
            raise ValueError('label must not be blank.')
        return label

    @field_validator('score_reference', mode='before')
    @classmethod
    def normalize_reference(cls, value: object) -> object:
        return _blankable_string(value)


class ProjectCreateDTO(StrictDTO):
    """Data contract for creating a new project."""
    title: str = Field(..., min_length=1, max_length=200)
    date_time: datetime
    timezone: str = 'Europe/Warsaw'
    call_time: datetime | None = None
    conductor: UUID | None = None
    location_id: UUID | None = None
    description: str = Field(default='')
    dress_code_male: str = Field(default='', max_length=100)
    dress_code_female: str = Field(default='', max_length=100)
    status: str = Field(default='DRAFT', max_length=10)
    event_kind: str = Field(default='CONCERT', max_length=12)
    spotify_playlist_url: str = Field(default='', max_length=500)
    day_plan: tuple[DayPlanPointDTO, ...] = Field(default_factory=tuple)
    entrance_note: str = Field(default='', max_length=200)
    parking_note: str = Field(default='', max_length=200)
    dressing_room_note: str = Field(default='', max_length=200)
    onsite_contact_name: str = Field(default='', max_length=120)
    onsite_contact_phone: str = Field(default='', max_length=32)

    @field_validator("title", mode="before")
    @classmethod
    def normalize_title(cls, value: object) -> object:
        return _strip_required_text(value)

    @field_validator("timezone")
    @classmethod
    def validate_timezone(cls, value: str) -> str:
        return _validate_timezone(value)

    @field_validator("status")
    @classmethod
    def validate_status(cls, value: str) -> str:
        return _require_choice(value, PROJECT_STATUS_VALUES, "status")

    @field_validator("event_kind")
    @classmethod
    def validate_event_kind(cls, value: str) -> str:
        return _require_choice(value, PROJECT_EVENT_KIND_VALUES, "event_kind")

    @field_validator(
        "description",
        "dress_code_male",
        "dress_code_female",
        "spotify_playlist_url",
        "entrance_note",
        "parking_note",
        "dressing_room_note",
        "onsite_contact_name",
        "onsite_contact_phone",
        mode="before",
    )
    @classmethod
    def normalize_blankable_strings(cls, value: object) -> object:
        return _blankable_string(value)

    @field_validator("day_plan", mode="before")
    @classmethod
    def normalize_day_plan(cls, value: object) -> object:
        return _day_plan_rows(value)


class ProjectUpdateDTO(StrictDTO):
    """Data contract for partial or full updates of a project."""
    title: str | None = Field(None, min_length=1, max_length=200)
    date_time: datetime | None = None
    timezone: str | None = None
    call_time: datetime | None = None
    conductor: UUID | None = None
    location_id: UUID | None = None
    description: str | None = None
    dress_code_male: str | None = Field(None, max_length=100)
    dress_code_female: str | None = Field(None, max_length=100)
    status: str | None = Field(None, max_length=10)
    event_kind: str | None = Field(None, max_length=12)
    spotify_playlist_url: str | None = None
    # The whole plan, replaced as one act; absent leaves it as it is, and an
    # empty list clears it.
    day_plan: tuple[DayPlanPointDTO, ...] | None = None
    entrance_note: str | None = Field(None, max_length=200)
    parking_note: str | None = Field(None, max_length=200)
    dressing_room_note: str | None = Field(None, max_length=200)
    onsite_contact_name: str | None = Field(None, max_length=120)
    onsite_contact_phone: str | None = Field(None, max_length=32)

    @field_validator("title", mode="before")
    @classmethod
    def normalize_title(cls, value: object) -> object:
        if value is None:
            return value
        return _strip_required_text(value)

    @field_validator("timezone")
    @classmethod
    def validate_timezone(cls, value: str | None) -> str | None:
        return _validate_timezone(value) if value is not None else value

    @field_validator("status")
    @classmethod
    def validate_status(cls, value: str | None) -> str | None:
        return _require_choice(value, PROJECT_STATUS_VALUES, "status") if value is not None else value

    @field_validator("event_kind")
    @classmethod
    def validate_event_kind(cls, value: str | None) -> str | None:
        return (
            _require_choice(value, PROJECT_EVENT_KIND_VALUES, "event_kind")
            if value is not None else value
        )

    @field_validator(
        "description",
        "dress_code_male",
        "dress_code_female",
        "spotify_playlist_url",
        "entrance_note",
        "parking_note",
        "dressing_room_note",
        "onsite_contact_name",
        "onsite_contact_phone",
        mode="before",
    )
    @classmethod
    def normalize_nullable_blankable_strings(cls, value: object) -> object:
        return _blankable_string(value)

    @field_validator("day_plan", mode="before")
    @classmethod
    def normalize_nullable_day_plan(cls, value: object) -> object:
        return None if value is None else _day_plan_rows(value)

    @model_validator(mode="after")
    def reject_null_for_required_fields(self):
        for field_name in ("title", "date_time", "timezone", "status"):
            if field_name in self.model_fields_set and getattr(self, field_name) is None:
                raise ValueError(f"{field_name} cannot be null.")
        return self


class RehearsalCreateDTO(StrictDTO):
    """Data contract for scheduling a new rehearsal."""
    project_id: UUID
    date_time: datetime
    # How long the session runs. Optional because a date can be fixed before the
    # conductor knows how much of the evening they need; null then means "not
    # timed", never "assume the usual" — no surface derives an end from silence.
    duration_minutes: int | None = Field(None, ge=5, le=MINUTES_PER_DAY)
    timezone: str = 'Europe/Warsaw'
    location_id: UUID | None = None
    # The column's length (`Rehearsal.focus`): a longer topic past this
    # contract would reach the database and fail there, not here.
    focus: str = Field(default='', max_length=200)
    is_mandatory: bool = True
    calls_instrumentalists: bool = False
    # The sections a sectional calls, as canonical SATB letters ("SA"); '' is
    # the whole cast. Validated by the model field's validator on the way in.
    called_sections: str = ''
    # Who stands in front of the choir; None = the project's conductor. The
    # serializer has already checked the person may lead — this is a name.
    led_by_id: UUID | None = None

    @field_validator("timezone")
    @classmethod
    def validate_timezone(cls, value: str) -> str:
        return _validate_timezone(value)

    @field_validator("focus", mode="before")
    @classmethod
    def normalize_focus(cls, value: object) -> object:
        return _blankable_string(value)

    @field_validator("called_sections")
    @classmethod
    def validate_called_sections(cls, value: str) -> str:
        return _validate_called_sections(value)


class RehearsalUpdateDTO(StrictDTO):
    """Data contract for updating an existing rehearsal."""
    date_time: datetime | None = None
    # Null is a real value here, unlike on the required fields below: clearing
    # the length is how a conductor withdraws an end they can no longer promise.
    duration_minutes: int | None = Field(None, ge=5, le=MINUTES_PER_DAY)
    timezone: str | None = None
    location_id: UUID | None = None
    focus: str | None = Field(None, max_length=200)
    is_mandatory: bool | None = None
    calls_instrumentalists: bool | None = None
    called_sections: str | None = None
    # Null is a real value, as for `duration_minutes`: sending it hands the
    # evening back to the conductor; a patch that never mentions it leaves the
    # leader alone.
    led_by_id: UUID | None = None

    @field_validator("timezone")
    @classmethod
    def validate_timezone(cls, value: str | None) -> str | None:
        return _validate_timezone(value) if value is not None else value

    @field_validator("focus", mode="before")
    @classmethod
    def normalize_focus(cls, value: object) -> object:
        return _blankable_string(value)

    @field_validator("called_sections")
    @classmethod
    def validate_called_sections(cls, value: str | None) -> str | None:
        return _validate_called_sections(value) if value is not None else value

    @model_validator(mode="after")
    def reject_null_for_required_fields(self):
        for field_name in (
            "date_time", "timezone", "is_mandatory", "calls_instrumentalists", "called_sections",
        ):
            if field_name in self.model_fields_set and getattr(self, field_name) is None:
                raise ValueError(f"{field_name} cannot be null.")
        return self


class LeadSheetUpdateDTO(StrictDTO):
    """What the person running one evening may change about it: the work plan
    before, the debrief after.

    A separate contract from `RehearsalUpdateDTO` rather than a subset flag on
    it, because the lead sheet is the one write surface a non-manager reaches
    on a rehearsal, and the list of fields it accepts IS the permission. Null
    is not a value here: either text is cleared by sending "". The two travel
    to different places — the plan is a change the cast is told about, the
    debrief is a report to the managers — so the view reads `model_fields_set`
    and routes each one; a patch naming neither is refused.
    """
    focus: str = Field("", max_length=200)
    debrief: str = Field("", max_length=4000)

    @field_validator("focus", "debrief", mode="before")
    @classmethod
    def normalize_text(cls, value: object) -> object:
        return _blankable_string(value)

    @model_validator(mode="after")
    def require_one_field(self):
        if not self.model_fields_set:
            raise ValueError("Nothing to change: send focus or debrief.")
        return self

    def as_rehearsal_update(self) -> RehearsalUpdateDTO:
        """The same write the manager's form makes, so the cast's change diff
        and the announcement queue see one kind of edit whoever made it. Only
        the plan travels — the debrief is not a field of the rehearsal's
        contract and is never a diff for the cast."""
        return RehearsalUpdateDTO(**self.model_dump(include={"focus"}, exclude_unset=True))


class RehearsalPlanRowDTO(StrictDTO):
    """One row of the plan as the editor sends it. Position is the index in
    the list — the client never numbers rows. `id` names an existing row so
    its debrief verdict survives a re-save; a row without one is new.

    A break is a labelled row that calls nobody, so it carries nothing that
    would name who it calls: no piece, no excluded lines, no players flag."""

    id: UUID | None = None
    piece: UUID | None = None
    label: str = Field(default='', max_length=120)
    note: str = Field(default='', max_length=200)
    starts_at: time | None = None
    # A break may carry minutes: its length moves every clock after it.
    minutes: int | None = Field(default=None, gt=0, le=600)
    excluded_voice_lines: tuple[str, ...] = Field(default_factory=tuple)
    excludes_instrumentalists: bool = False
    is_reserve: bool = False
    is_break: bool = False

    @field_validator("label", "note", mode="before")
    @classmethod
    def normalize_text(cls, value: object) -> object:
        return _blankable_string(value)

    @field_validator("excluded_voice_lines", mode="before")
    @classmethod
    def normalize_lines(cls, value: object) -> object:
        if value is None:
            return ()
        if isinstance(value, list | tuple):
            return tuple(value)
        return value

    @field_validator("excluded_voice_lines")
    @classmethod
    def validate_lines(cls, value: tuple[str, ...]) -> tuple[str, ...]:
        for code in value:
            _require_choice(code, VOICE_LINE_VALUES, "excluded_voice_lines")
        if len(set(value)) != len(value):
            raise ValueError("excluded_voice_lines must name each line at most once.")
        return value

    @model_validator(mode="after")
    def require_a_title(self):
        if self.piece is None and not self.label:
            raise ValueError("A row needs a piece or a label.")
        return self

    @model_validator(mode="after")
    def keep_a_break_empty(self):
        if self.is_break and (
            self.piece is not None
            or self.excluded_voice_lines
            or self.excludes_instrumentalists
        ):
            raise ValueError("A break names no piece and excludes nobody.")
        return self


class RehearsalPlanDTO(StrictDTO):
    """The whole plan of one rehearsal, saved as one act — declarative like a
    divisi board: what is on screen is what is sent, and the server
    reconciles. An empty list clears the plan.

    The reserve closes the plan: every row after the first reserve row is
    reserve too. The editor derives the flag from its divider at save, so a
    list that breaks this was not drawn by the editor and is refused whole."""

    rows: tuple[RehearsalPlanRowDTO, ...] = Field(default_factory=tuple)

    @field_validator("rows", mode="before")
    @classmethod
    def normalize_rows(cls, value: object) -> object:
        if value is None:
            return ()
        if isinstance(value, list | tuple):
            return tuple(value)
        return value

    @model_validator(mode="after")
    def reject_repeated_ids(self):
        seen: set[UUID] = set()
        for row in self.rows:
            if row.id is None:
                continue
            if row.id in seen:
                raise ValueError("rows must name each existing row at most once.")
            seen.add(row.id)
        return self

    @model_validator(mode="after")
    def keep_the_reserve_last(self):
        in_reserve = False
        for row in self.rows:
            if row.is_reserve:
                in_reserve = True
            elif in_reserve:
                raise ValueError("A main row cannot follow a reserve row: the reserve closes the plan.")
        return self


class RehearsalPlanItemDoneDTO(StrictDTO):
    """The one thing the debrief writes per row."""

    done: bool


class AttendanceFillUndoDTO(StrictDTO):
    """The rows one bulk fill answered with, sent back by its undo."""

    ids: tuple[UUID, ...] = Field(min_length=1, max_length=500)


# A weekly series to a concert runs a season at most.
REHEARSAL_SERIES_MAX = 60


class RehearsalSeriesDatesDTO(StrictDTO):
    """The dates of a `Nowa próba` series (`Co tydzień do koncertu`), each
    an instant; the rest of the evening is the single create's payload."""

    date_times: tuple[datetime, ...] = Field(min_length=1, max_length=REHEARSAL_SERIES_MAX)

    @model_validator(mode="after")
    def reject_repeated_dates(self):
        if len(set(self.date_times)) != len(self.date_times):
            raise ValueError("date_times must name each date at most once.")
        return self
