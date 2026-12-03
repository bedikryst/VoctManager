"""
@file calendar_queries.py
@description A manager's Kalendarz across projects (`.ai/04` § Inside the sheet):
    Terminy, the dates of every project in preparation with each begun evening's
    roll, and Frekwencja, the season's register.

    Both read a roll the way the roll call takes it: the seats an evening calls
    (`Rehearsal.called_among`, the in-memory form of `called_participations`)
    less the declined, and the rows written for them. `fill_attendance_gaps`
    counts its gaps on the same seats, so the number a row offers to fill is the
    number the fill writes. The casts, the named calls and the rows are loaded
    once for all the evenings asked about, so a season costs a handful of
    queries, not a few per evening.
@module roster/queries/calendar_queries
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo

from django.db.models import Count
from django.utils import timezone

from roster.domain.attendance_window import is_open_to_bulk_fill
from roster.models import (
    DEFAULT_EVENT_TIMEZONE,
    Attendance,
    Participation,
    Project,
    Rehearsal,
    VoiceType,
)

# A choir's year: 1 September to 31 August, named by the year it starts in and
# read on the ensemble's own clock (the server's is UTC).
SEASON_START_MONTH = 9
_SEASON_ZONE = ZoneInfo(DEFAULT_EVENT_TIMEZONE)

# The projects a manager's shelf holds (`.ai/04` § Cover and shelf).
_IN_PREPARATION = (Project.Status.DRAFT, Project.Status.ACTIVE)


@dataclass(frozen=True)
class _Roll:
    """One evening's register: the seats it calls (less the declined) and every
    row written for it, keyed by seat."""

    seats: list[Participation]
    rows: dict[UUID, Attendance]


def _rolls(rehearsals: Sequence[Rehearsal]) -> dict[UUID, _Roll]:
    project_ids = {rehearsal.project_id for rehearsal in rehearsals}
    rehearsal_ids = [rehearsal.id for rehearsal in rehearsals]

    casts: dict[UUID, list[Participation]] = defaultdict(list)
    for seat in Participation.objects.filter(
        project_id__in=project_ids, is_deleted=False
    ).select_related('artist'):
        casts[seat.project_id].append(seat)
    live_ids = {seat.id for seats in casts.values() for seat in seats}

    named: dict[UUID, set[UUID]] = defaultdict(set)
    through = Rehearsal.invited_participations.through
    for rehearsal_id, seat_id in through.objects.filter(
        rehearsal_id__in=rehearsal_ids
    ).values_list('rehearsal_id', 'participation_id'):
        if seat_id in live_ids:
            named[rehearsal_id].add(seat_id)

    rows: dict[UUID, dict[UUID, Attendance]] = defaultdict(dict)
    # The seat comes along for a row whose seat the evening no longer calls
    # (declined since, or dropped from a named call): the register still shows it.
    for row in Attendance.objects.filter(rehearsal_id__in=rehearsal_ids).select_related(
        'participation__artist'
    ):
        rows[row.rehearsal_id][row.participation_id] = row

    return {
        rehearsal.id: _Roll(
            seats=[
                seat
                for seat in rehearsal.called_among(casts[rehearsal.project_id], named[rehearsal.id])
                if seat.status != Participation.Status.DECLINED
            ],
            rows=rows[rehearsal.id],
        )
        for rehearsal in rehearsals
    }


def _census(roll: _Roll) -> dict[str, int]:
    """What a Terminy row says about a begun evening's roll: how many it calls,
    how many have a row, and of those how many came, came late, were excused
    or absent. `gaps` is what `Wszyscy obecni` would write."""
    statuses = [roll.rows[seat.id].status for seat in roll.seats if seat.id in roll.rows]
    late = statuses.count(Attendance.Status.LATE)
    return {
        'called': len(roll.seats),
        'entered': len(statuses),
        'gaps': len(roll.seats) - len(statuses),
        'attended': statuses.count(Attendance.Status.PRESENT) + late,
        'late': late,
        'excused': statuses.count(Attendance.Status.EXCUSED),
        'absent': statuses.count(Attendance.Status.ABSENT),
    }


def _place(location: Any) -> dict[str, str] | None:
    return {'id': str(location.id), 'name': location.name} if location else None


def _iso(moment: datetime | None) -> str | None:
    return moment.isoformat() if moment else None


def manager_calendar(now: datetime | None = None) -> dict[str, Any]:
    """Terminy: every rehearsal and performance of the projects in preparation,
    past and coming. A begun evening (its register open, `is_open_to_bulk_fill`)
    carries its roll; one still ahead carries `null`."""
    moment = now or timezone.now()
    projects = list(
        Project.objects.filter(is_deleted=False, status__in=_IN_PREPARATION)
        .select_related('location')
        .order_by('date_time')
    )
    rehearsals = list(
        Rehearsal.objects.filter(project__in=projects, is_deleted=False)
        .select_related('location')
        .prefetch_related('invited_participations')
        .annotate(plan_size=Count('plan_items'))
        .order_by('date_time')
    )
    rolls = _rolls([r for r in rehearsals if is_open_to_bulk_fill(r, now=moment)])

    return {
        'projects': [
            {
                'id': str(project.id),
                'title': project.title,
                'status': project.status,
                'date_time': _iso(project.date_time),
                'timezone': project.timezone,
                'call_time': _iso(project.call_time),
                'event_kind': project.event_kind,
                'location': _place(project.location),
            }
            for project in projects
        ],
        'evenings': [
            {
                'id': str(rehearsal.id),
                'project': str(rehearsal.project_id),
                'date_time': _iso(rehearsal.date_time),
                'end_date_time': _iso(rehearsal.end_date_time),
                'timezone': rehearsal.timezone,
                'duration_minutes': rehearsal.duration_minutes,
                'focus': rehearsal.focus,
                'is_mandatory': rehearsal.is_mandatory,
                'called_sections': rehearsal.called_sections,
                'calls_instrumentalists': rehearsal.calls_instrumentalists,
                # The named call, so `Kolejna za tydzień` calls the same people.
                'invited_participations': [
                    str(seat.id)
                    for seat in rehearsal.invited_participations.all()
                    if not seat.is_deleted
                ],
                'location': _place(rehearsal.location),
                'has_plan': rehearsal.plan_size > 0,
                'roll': _census(rolls[rehearsal.id]) if rehearsal.id in rolls else None,
            }
            for rehearsal in rehearsals
        ],
    }


def season_of(moment: datetime) -> int:
    """The season a moment falls in, named by the year it starts in."""
    local = timezone.localtime(moment, _SEASON_ZONE)
    return local.year if local.month >= SEASON_START_MONTH else local.year - 1


def season_bounds(season: int) -> tuple[datetime, datetime]:
    """The season's first instant and the first instant after it."""
    return (
        datetime(season, SEASON_START_MONTH, 1, tzinfo=_SEASON_ZONE),
        datetime(season + 1, SEASON_START_MONTH, 1, tzinfo=_SEASON_ZONE),
    )


def _mark(row: Attendance | None) -> dict[str, Any]:
    if row is None:
        return {'status': None}
    return {
        'status': row.status,
        'minutes_late': row.minutes_late,
        'filled_in_bulk': row.filled_in_bulk,
        'recorded_at': _iso(row.recorded_at),
    }


def season_register(season: int, now: datetime | None = None) -> dict[str, Any]:
    """Frekwencja: the season's register, one strip of marks per singer.

    The columns are the season's begun evenings of projects the cast could see
    (a draft's or a cancelled project's evenings called nobody who knew), the
    projects in the order they first met and each project's evenings in date
    order, so a project is one run of columns. A singer is anyone a column
    calls or has a row for; a player is not, the register being the choir's.
    A mark is `null` where the evening did not call them and wrote nothing,
    `{status: null}` where it called them and nobody entered them.
    """
    moment = now or timezone.now()
    starts, ends = season_bounds(season)
    evenings = [
        rehearsal
        for rehearsal in Rehearsal.objects.filter(
            is_deleted=False,
            project__is_deleted=False,
            date_time__gte=starts,
            date_time__lt=ends,
        )
        .exclude(project__status__in=Project.HIDDEN_FROM_CAST_STATUSES)
        .select_related('project')
        .order_by('date_time')
        if is_open_to_bulk_fill(rehearsal, now=moment)
    ]
    first_met: dict[UUID, int] = {}
    for index, rehearsal in enumerate(evenings):
        first_met.setdefault(rehearsal.project_id, index)
    evenings.sort(key=lambda rehearsal: (first_met[rehearsal.project_id], rehearsal.date_time))

    rolls = _rolls(evenings)
    people: dict[UUID, dict[str, Any]] = {}
    marks: dict[UUID, dict[UUID, Attendance | None]] = defaultdict(dict)
    for rehearsal in evenings:
        roll = rolls[rehearsal.id]
        seats = {seat.id: seat for seat in roll.seats}
        for seat_id in {*seats, *roll.rows}:
            seat = seats.get(seat_id)
            if seat is None:
                seat = roll.rows[seat_id].participation
            artist = seat.artist
            if artist.voice_type == VoiceType.INSTRUMENTALIST:
                continue
            people.setdefault(artist.id, {
                'artist': str(artist.id),
                'first_name': artist.first_name,
                'last_name': artist.last_name,
                'voice_type': artist.voice_type,
            })
            marks[artist.id][rehearsal.id] = roll.rows.get(seat_id)

    first_season = (
        Rehearsal.objects.filter(is_deleted=False)
        .order_by('date_time')
        .values_list('date_time', flat=True)
        .first()
    )
    current = season_of(moment)
    oldest = min(season_of(first_season), current) if first_season else current

    return {
        'season': season,
        'starts_on': date(season, SEASON_START_MONTH, 1).isoformat(),
        'ends_on': (date(season + 1, SEASON_START_MONTH, 1) - timedelta(days=1)).isoformat(),
        'seasons': list(range(current, oldest - 1, -1)),
        'projects': [
            {'id': str(project.id), 'title': project.title}
            for project in {r.project_id: r.project for r in evenings}.values()
        ],
        'evenings': [
            {
                'id': str(rehearsal.id),
                'project': str(rehearsal.project_id),
                'date_time': _iso(rehearsal.date_time),
                'timezone': rehearsal.timezone,
                'focus': rehearsal.focus,
                'is_mandatory': rehearsal.is_mandatory,
                'called_sections': rehearsal.called_sections,
            }
            for rehearsal in evenings
        ],
        'singers': [
            {
                **person,
                'marks': [
                    _mark(marks[artist_id][rehearsal.id]) if rehearsal.id in marks[artist_id] else None
                    for rehearsal in evenings
                ],
            }
            for artist_id, person in people.items()
        ],
    }
