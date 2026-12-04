# roster/invitations.py
# ==========================================
# Publication invitation payload composition
# ==========================================
"""
Builds the metadata behind a PROJECT_INVITATION.

Under the publication model the invitation is the only message a singer receives
before deciding, so it has to carry the whole cost of saying yes: the concert,
the rehearsals they are expected at, the programme, their own voice line, and on
a trip the departure that comes before the concert.
An invitation naming only the concert date asks for a commitment whose price is
hidden.

The shared half of that picture (schedule, programme) is identical for the whole
cast, so it is resolved ONCE per publication into a context and reused; only the
personal half (voice lines, and a rehearsal roster restricted to named singers)
is per participation. Composing it naively per artist would issue a fresh set of
queries for every member of a forty-person choir.
"""
from __future__ import annotations

import logging
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any
from uuid import UUID

from archive.services.voice_scope import voice_scope
from core.constants import VoiceLine
from notifications.dtos import InvitationRehearsalMetadata, ProjectInvitationMetadata
from notifications.time_metadata import build_event_time_metadata

from .domain.day_plan import PlanReader
from .models import (
    DEFAULT_EVENT_TIMEZONE,
    Participation,
    ProgramItem,
    Project,
    ProjectPieceCasting,
    ProjectSoloAssignment,
    Rehearsal,
    VoiceType,
)
from .queries.day_plan_queries import plan_start_metadata, seat_plan_readers
from .score_package_config import resolve_item_edition

logger = logging.getLogger(__name__)


# A rehearsal paired with its own moment. The pair exists so the merge below can
# order by a real datetime — sorting the serialized ISO strings would compare
# offsets as text and misorder a project whose rehearsals straddle a DST change.
_TimedRehearsal = tuple[datetime, InvitationRehearsalMetadata]


@dataclass(frozen=True)
class ProjectInvitationContext:
    """Everything the cast shares, resolved once per publication.

    `rehearsals_for_all` are the rehearsals the whole cast is called to, players
    included; `rehearsals_for_choir` are whole-cast calls that leave the
    instrumentalists out (`Rehearsal.calls_instrumentalists` unset);
    `rehearsals_by_section` holds the sectionals, keyed by each SATB letter
    they call (`Rehearsal.called_sections` — a singer answering to any of
    their letters gets it); `rehearsals_for_players` holds the sectionals that
    call the players too, who have no letter to be found under;
    `rehearsals_by_participation` holds the ones restricted to named people
    (`Rehearsal.invited_participations`), so a sectional never appears in the
    schedule of someone who was not called to it. The five are the same rule
    `Rehearsal.called_participations` applies, pre-split so one publication
    resolves them once rather than per recipient.
    """
    program: tuple[str, ...] = ()
    rehearsals_for_all: tuple[_TimedRehearsal, ...] = ()
    rehearsals_for_choir: tuple[_TimedRehearsal, ...] = ()
    rehearsals_by_section: dict[str, list[_TimedRehearsal]] = field(default_factory=dict)
    rehearsals_for_players: tuple[_TimedRehearsal, ...] = ()
    rehearsals_by_participation: dict[UUID, list[_TimedRehearsal]] = field(
        default_factory=dict
    )
    voice_lines_by_participation: dict[UUID, tuple[str, ...]] = field(default_factory=dict)
    # Naming scope for those codes — see `_project_voice_scope`.
    voice_scope: tuple[str, ...] = ()
    # Who each seat is to the day plan, and where the plan starts for each
    # distinct reader, filled as the readers come — see `_plan_start_for`.
    plan_readers: dict[UUID, PlanReader] = field(default_factory=dict)
    plan_start_by_reader: dict[PlanReader, dict[str, str]] = field(default_factory=dict)


def _rehearsal_payload(rehearsal: Rehearsal) -> InvitationRehearsalMetadata:
    return InvitationRehearsalMetadata(
        rehearsal_id=rehearsal.id,
        **build_event_time_metadata(
            rehearsal.date_time,
            rehearsal.timezone,
            fallback_timezone=DEFAULT_EVENT_TIMEZONE,
            end=rehearsal.end_date_time,
        ),
        location=rehearsal.location.name if rehearsal.location else "",
        focus=rehearsal.focus or "",
        is_mandatory=rehearsal.is_mandatory,
        sections=tuple(rehearsal.called_sections),
    )


def build_invitation_context(project: Project) -> ProjectInvitationContext:
    """Resolve the shared and personal facts of a project in a fixed number of queries."""
    program = tuple(
        item.piece.title
        for item in ProgramItem.objects.filter(project=project)
        .select_related("piece")
        .order_by("order")
    )

    shared: list[_TimedRehearsal] = []
    choir_only: list[_TimedRehearsal] = []
    by_section: dict[str, list[_TimedRehearsal]] = defaultdict(list)
    sectional_players: list[_TimedRehearsal] = []
    personal: dict[UUID, list[_TimedRehearsal]] = defaultdict(list)
    for rehearsal in (
        Rehearsal.objects.filter(project=project)
        .select_related("location")
        .prefetch_related("invited_participations")
        .order_by("date_time")
    ):
        entry: _TimedRehearsal = (rehearsal.date_time, _rehearsal_payload(rehearsal))
        invited = list(rehearsal.invited_participations.all())
        if invited:
            for participation in invited:
                personal[participation.id].append(entry)
        elif rehearsal.called_sections:
            for letter in rehearsal.called_sections:
                by_section[letter].append(entry)
            if rehearsal.calls_instrumentalists:
                sectional_players.append(entry)
        else:
            (shared if rehearsal.calls_instrumentalists else choir_only).append(entry)

    voice_lines: dict[UUID, list[str]] = defaultdict(list)
    for participation_id, voice_line in (
        ProjectPieceCasting.objects.filter(participation__project=project)
        .order_by("piece__title")
        .values_list("participation_id", "voice_line")
    ):
        if voice_line and voice_line not in voice_lines[participation_id]:
            voice_lines[participation_id].append(voice_line)
    # A named solo reads as one "Solo" beside the singer's choir parts, however
    # many passages they hold — the invitation names parts, not passages, and
    # the passages reach them in the songbook.
    for participation_id in (
        ProjectSoloAssignment.objects.filter(project=project, participation__isnull=False)
        .values_list("participation_id", flat=True)
        .distinct()
    ):
        if VoiceLine.SOLO not in voice_lines[participation_id]:
            voice_lines[participation_id].append(VoiceLine.SOLO.value)

    return ProjectInvitationContext(
        program=program,
        rehearsals_for_all=tuple(shared),
        rehearsals_for_choir=tuple(choir_only),
        rehearsals_by_section=dict(by_section),
        rehearsals_for_players=tuple(sectional_players),
        rehearsals_by_participation=dict(personal),
        voice_lines_by_participation={
            key: tuple(value) for key, value in voice_lines.items()
        },
        voice_scope=_project_voice_scope(project),
        plan_readers=seat_plan_readers(
            Participation.objects.filter(project=project, is_deleted=False)
            .select_related("artist")
        ),
    )


def _plan_start_for(project: Project, reader: PlanReader) -> dict[str, str]:
    """Where a reader's plan starts, when that is before the call. A trip's
    departure the day before is part of the price of saying yes, and a reader
    who knows only the concert's hour would not see it. A singer who joins on
    site, or a section called early, starts at the first point that is theirs."""
    return plan_start_metadata(project, project.plan_bounds(reader))


def _project_voice_scope(project: Project) -> tuple[str, ...]:
    """Every voice line this concert's programme divides into, as codes.

    An invitation names a singer's part before any page of it exists, and it
    names it once for the whole evening — so the scope is the union across the
    programme rather than one piece's divisi. A concert with a single tenor line
    anywhere calls it "Tenor"; one that divides the tenors somewhere keeps the
    index everywhere, which is the honest reading of a mixed programme.
    """
    items = list(
        ProgramItem.objects
        .filter(project=project)
        .select_related("piece")
        .prefetch_related("piece__editions", "piece__voice_requirements")
    )
    # Seats hanging off a soft-deleted participation are off the board, so they
    # must not keep a family numbered: a singer who was removed cannot be the
    # reason everyone else still reads "Tenor 1".
    codes: set[str] = set(
        ProjectPieceCasting.objects
        .filter(participation__project=project, participation__is_deleted=False)
        .values_list("voice_line", flat=True)
    )
    for item in items:
        edition = resolve_item_edition(item)
        codes.update(voice_scope(
            list(item.piece.voice_requirements.all()),
            edition.pk if edition else None,
        ))
    return tuple(sorted(code for code in codes if code))


def build_invitation_metadata(
    participation: Participation,
    context: ProjectInvitationContext | None = None,
) -> dict[str, Any]:
    """Invitation payload for one participation, serialized for the task queue.

    Without a context the payload degrades to the bare facts of the concert —
    which is what an artist added to an already-published project should get,
    since the schedule and programme reach them through the ordinary channels.
    """
    # Blank when unset → the composer falls back to localized neutral copy
    # (e.g. "the management team", and it simply omits a missing venue).
    project = participation.project
    location_name = project.location.name if project.location else ""
    inviter_name = (
        f"{project.conductor.first_name} {project.conductor.last_name}"
        if project.conductor else ""
    )

    event_time_metadata = build_event_time_metadata(
        project.date_time,
        project.timezone,
        fallback_timezone=DEFAULT_EVENT_TIMEZONE,
    )

    call_time_at = ""
    call_time_display = ""
    if project.call_time:
        call_time_metadata = build_event_time_metadata(
            project.call_time,
            project.timezone,
            fallback_timezone=DEFAULT_EVENT_TIMEZONE,
        )
        call_time_at = call_time_metadata["starts_at"]
        call_time_display = call_time_metadata["starts_at_display"]

    rehearsals: tuple[InvitationRehearsalMetadata, ...] = ()
    program: tuple[str, ...] = ()
    voice_lines: tuple[str, ...] = ()
    scope: tuple[str, ...] = ()
    # The plan's start is a fact of the concert itself, so it travels without a
    # context too: a singer added to a live trip is deciding on the same night away.
    if context is not None and participation.id in context.plan_readers:
        reader = context.plan_readers[participation.id]
        if reader not in context.plan_start_by_reader:
            context.plan_start_by_reader[reader] = _plan_start_for(project, reader)
        plan_start = context.plan_start_by_reader[reader]
    else:
        reader = seat_plan_readers([participation])[participation.id]
        plan_start = _plan_start_for(project, reader)
    if context is not None:
        program = context.program
        voice_lines = context.voice_lines_by_participation.get(participation.id, ())
        scope = context.voice_scope
        is_player = participation.artist.voice_type == VoiceType.INSTRUMENTALIST
        # A player's invitation lists only the evenings that call them: the
        # choir-only rehearsals would promise dates they are not expected at.
        # A sectional has no letter they could be found under, so the ones
        # that call the players are listed for them directly.
        choir_only = () if is_player else context.rehearsals_for_choir
        player_sectionals = context.rehearsals_for_players if is_player else ()
        # A sectional calling two of the reader's sections (a mezzo at "SA")
        # sits under both letters; the id set keeps it to one line.
        sectionals: list[_TimedRehearsal] = []
        listed: set[UUID] = set()
        for letter in participation.section_letters:
            for entry in context.rehearsals_by_section.get(letter, ()):
                if entry[1].rehearsal_id not in listed:
                    listed.add(entry[1].rehearsal_id)
                    sectionals.append(entry)
        rehearsals = tuple(
            payload
            for _, payload in sorted(
                (
                    *context.rehearsals_for_all,
                    *choir_only,
                    *sectionals,
                    *player_sectionals,
                    *context.rehearsals_by_participation.get(participation.id, ()),
                ),
                key=lambda entry: entry[0],
            )
        )

    return ProjectInvitationMetadata(
        project_id=participation.project_id,
        project_name=project.title,
        participation_id=participation.id,
        event_kind=project.event_kind,
        inviter_name=inviter_name,
        **event_time_metadata,
        date_range=event_time_metadata["starts_at_display"],
        location=location_name,
        description=project.description or "",
        call_time_at=call_time_at,
        call_time_display=call_time_display,
        **plan_start,
        # Both dress codes travel as one line: the roster records no gender, so
        # picking one for the reader would be a guess. Stating both is honest and
        # is how the call sheet already reads.
        dress_code=" · ".join(
            part for part in (project.dress_code_male, project.dress_code_female) if part
        ),
        rehearsals=rehearsals,
        program=program,
        voice_lines=voice_lines,
        voice_scope=scope,
    ).model_dump(mode="json")
