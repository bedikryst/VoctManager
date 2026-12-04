"""
@file day_plan_queries.py
@description What a project's day plan needs from the database beyond its own
    rows: the venues its points send the reader to, the flat plan-start facts a
    notification carries (the reminder, the invitation), and who a seat is to
    the plan (``PlanReader``): whether it travels, which sections it answers
    to, whether it holds a solo, whether it plays.
@module roster/queries/day_plan_queries
"""

from __future__ import annotations

import uuid
from collections import Counter
from collections.abc import Collection, Iterable
from typing import TYPE_CHECKING

from django.db.models import Exists, OuterRef

from logistics.models import Location
from roster.domain.day_plan import PlanReader
from roster.domain.day_timeline import PlanBounds, PlanPoint

if TYPE_CHECKING:
    from roster.models import Participation, Project


def resolve_point_venues(points: Iterable[PlanPoint]) -> dict[str, Location]:
    """The venues the given points send the reader to, keyed by the point's
    ``location_id``, in one query."""
    ids = {uuid.UUID(point.location_id) for point in points if point.location_id}
    if not ids:
        return {}
    return {str(pk): location for pk, location in Location.objects.in_bulk(list(ids)).items()}


def point_venue_name(point: PlanPoint | None, event_venue_id: object) -> str:
    """The name of the place a point sends the reader to, or nothing when the
    point is at the event's own venue. An empty place means the venue, and a
    surface that already states the venue does not repeat it."""
    if point is None or not point.location_id:
        return ''
    if event_venue_id and point.location_id == str(event_venue_id):
        return ''
    venue = resolve_point_venues([point]).get(point.location_id)
    return venue.name if venue is not None else ''


def plan_start_metadata(project: Project, bounds: PlanBounds | None) -> dict[str, str]:
    """Where one reader's plan starts, as the flat facts a notification payload
    carries, when that is before the call; empty otherwise, so a one-day
    concert's payload reads exactly as it always has.

    ``plan_starts_at`` is the ISO moment. The point travels as its word
    (``plan_start_title``, the manager's text, printed as typed) and its kind
    (``plan_start_kind``, a code each composer names in the reader's
    language); the word wins where both are set. ``plan_start_place`` names
    the point's venue, or nothing when the point is at the event's own.
    """
    if bounds is None or not bounds.opens_before_call:
        return {}
    first = bounds.first
    facts = {'plan_starts_at': first.at.isoformat()}
    if first.point is not None:
        if first.point.label:
            facts['plan_start_title'] = first.point.label
        if first.point.kind:
            facts['plan_start_kind'] = first.point.kind
    facts['plan_start_place'] = point_venue_name(first.point, project.location_id)
    return facts


# How many earlier words the editor's name field offers after the kinds.
DAY_PLAN_WORDS_LIMIT = 30


def day_plan_words() -> list[dict[str, str]]:
    """The words used on earlier plans, each with the kind it was given, most
    used first: distinct ``(kind, label)`` pairs, at most
    ``DAY_PLAN_WORDS_LIMIT``. Picking one in the editor sets both."""
    from roster.models import DayPlanPoint

    uses = Counter(DayPlanPoint.objects.exclude(label='').values_list('kind', 'label'))
    ranked = sorted(uses.items(), key=lambda item: (-item[1], item[0][1], item[0][0]))
    return [
        {'kind': kind, 'label': label}
        for (kind, label), _count in ranked[:DAY_PLAN_WORDS_LIMIT]
    ]


def soloist_seat_ids(project_ids: Collection[uuid.UUID | str]) -> set[uuid.UUID]:
    """The seats holding a named solo in their project's programme, which is
    what a point called for the soloists answers to. A solo left on a piece
    that has since left the programme does not count."""
    from roster.models import ProgramItem, ProjectSoloAssignment

    programmed = ProgramItem.objects.filter(
        project_id=OuterRef('project_id'), piece_id=OuterRef('piece_id'),
    )
    return {
        seat_id
        for seat_id in ProjectSoloAssignment.objects.filter(
            Exists(programmed),
            project_id__in=project_ids,
            participation__isnull=False,
        ).values_list('participation_id', flat=True)
        if seat_id is not None
    }


def seat_plan_reader(seat: Participation, *, soloist: bool) -> PlanReader:
    """Who ``seat`` is to the plan. Reads ``artist``; load it with the seat."""
    from roster.models import VoiceType

    return PlanReader(
        travels=not seat.joins_on_site,
        section_letters=seat.section_letters,
        soloist=soloist,
        plays=seat.artist.voice_type == VoiceType.INSTRUMENTALIST,
    )


def seat_plan_readers(seats: Iterable[Participation]) -> dict[uuid.UUID, PlanReader]:
    """``seat_plan_reader`` for many seats, keyed by participation id, with the
    soloists read in one query. Pass seats that select ``artist``."""
    seat_list = list(seats)
    soloists = soloist_seat_ids({seat.project_id for seat in seat_list})
    return {
        seat.id: seat_plan_reader(seat, soloist=seat.id in soloists)
        for seat in seat_list
    }
