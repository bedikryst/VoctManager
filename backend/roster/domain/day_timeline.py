"""
@file day_timeline.py
@description The concert's plan as one axis: the two anchors a producer plans
    around — the call time and the downbeat — merged with the plan's points
    (``DayPlanPoint``) between them, plus the relation between the anchors
    themselves.
    Kept in one module because they are one fact: a call time is only meaningful
    *relative to* the concert, and the arithmetic has failure modes a bare
    subtraction states as truth (a call after the downbeat, or one entered on the
    wrong date, which prints as a plausible hour while sitting weeks away).
    The plan may span several days (an out-of-town concert is a trip): every
    point sits on a day counted from concert day, so the plan moves with the
    concert.
    Time is the rehearsal plan's recipe: a point with a clock is a promise, a
    point without one starts where the point above it in its day ends. The
    panel's editor (``frontend/src/features/projects/lib/dayTimeline.ts``) keeps
    the same rule, and both suites replay ``day_timeline_cases.json``.
    Every document and read-model that shows an arrival time or a day plan reads
    this, so none of them can invent its own threshold or its own ordering.
@module roster/domain/day_timeline
"""

from __future__ import annotations

import zoneinfo
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, tzinfo
from enum import StrEnum
from typing import overload

from django.utils import timezone

from roster.domain.day_plan import (
    PlanReader,
    called_tag,
    kind_name,
    point_calls,
)

# Beyond this, the gap is not a call window but a date entered on the wrong day,
# and must be reported as such instead of stated as an arrival window.
#
# The ceiling is a full day because the legitimate long call is real: an evening
# call for a late-morning concert on tour runs 14-16 h, and the bus for an
# out-of-town date leaves in the morning for an evening downbeat. A tighter
# ceiling flags those as faults — and would contradict ``crosses_day`` below,
# which exists precisely to bless them. One day is the widest gap that can still
# belong to this concert; the errors this guards against (a call entered a day,
# a month or, as observed, twenty days early) all clear it comfortably.
MAX_PLAUSIBLE_BUFFER_MINUTES = 24 * 60

MINUTES_PER_DAY = 24 * 60

# The days a plan may reach, counted from concert day. A trip leaves the day
# before and may come back the day after; three either way leaves room for a
# longer journey without letting a mistyped value push a point into another
# week, where it would print as a plausible date.
MIN_DAY_OFFSET = -3
MAX_DAY_OFFSET = 3

# The one numeric date of every language-neutral value: a field change row, and
# a point stated off concert day. One format, so the two never disagree.
DATE_FORMAT = '%d.%m.%Y'

# Between the two ends of a point's hours, on every surface that prints them:
# an en dash.
HOURS_DASH = '\u2013'


class CallWindowProblem(StrEnum):
    """Why the arrival window cannot be stated as a fact. ``NONE`` is the only
    value on which a derived "X before the downbeat" line may be printed."""

    NONE = "none"
    MISSING = "missing"
    NOT_BEFORE = "not_before"
    IMPLAUSIBLE = "implausible"


@dataclass(frozen=True)
class CallWindow:
    """Both ends of the arrival window in the project's own clock, plus what is
    wrong with them.

    ``crosses_day`` is a display requirement, not a fault: an evening call for a
    morning concert is ordinary on tour. It means no surface may print the call
    as a bare hour — an hour without its date reads as concert-day, which is the
    single most dangerous thing a call sheet can get wrong.
    """

    call_local: datetime | None
    event_local: datetime | None
    buffer_minutes: int | None
    problem: CallWindowProblem
    crosses_day: bool

    @property
    def is_stated(self) -> bool:
        """True when the window may be presented as a derived fact."""
        return self.problem is CallWindowProblem.NONE and self.buffer_minutes is not None


class TimelineEntryKind(StrEnum):
    """An entry is either one of the day's two fixed anchors or a point of the
    plan between them."""

    CALL = "call"
    CONCERT = "concert"
    POINT = "point"


@dataclass(frozen=True)
class PlanPoint:
    """One point of the plan as stored (``DayPlanPoint``), free of the model.

    ``kind`` is a ``DayPlanKind`` code or empty; ``label`` the word of its own
    or empty, and at least one of the two is set. ``starts_at`` is a wall-clock
    time on the day ``day`` names, counted from concert day, or ``None`` when
    the point takes its start from the point above it. ``location_id`` is set
    only when the point is not at the event's venue. ``called`` and
    ``called_sections`` say who the point is for (``day_plan.point_calls``).
    """

    kind: str
    label: str
    note: str = ''
    day: int = 0
    starts_at: time | None = None
    minutes: int | None = None
    location_id: str = ''
    called: str = 'ALL'
    called_sections: str = ''

    @property
    def title(self) -> str:
        """The word when there is one, as typed, for everybody; else the kind
        in the active language."""
        return self.label or kind_name(self.kind)

    @property
    def tag(self) -> str:
        """Who the point is for, in the active language; empty when it is
        everybody's."""
        return called_tag(self.called, self.called_sections)

    def calls(self, reader: PlanReader | None) -> bool:
        """Whether the point is due for ``reader`` (``None``: the whole plan)."""
        return point_calls(self.kind, self.called, self.called_sections, reader)


@dataclass(frozen=True)
class PlacedPoint:
    """A point with the clock it actually runs on.

    ``start`` and ``end`` are minutes from the start of the point's own day; an
    end past midnight is simply larger than a day. ``derived`` is a start taken
    from the point above, drawn muted as a consequence rather than a promise.
    ``overlaps`` marks a clock earlier than the end of the point above it:
    reported, never moved.
    """

    point: PlanPoint
    start: int | None
    end: int | None
    derived: bool = False
    overlaps: bool = False

    @property
    def clock(self) -> str:
        return format_clock(self.start) if self.start is not None else ''

    @property
    def hours(self) -> str:
        """Both ends joined by ``HOURS_DASH``, the start alone without
        minutes, empty without a clock."""
        if self.start is None:
            return ''
        if self.end is None:
            return format_clock(self.start)
        return f'{format_clock(self.start)}{HOURS_DASH}{format_clock(self.end)}'


@dataclass(frozen=True)
class PlanMoment:
    """One dated moment of the plan and what it is, so a surface that states
    the moment can also say what happens then. ``point`` is ``None`` for one of
    the two anchors, the call or the downbeat."""

    at: datetime
    day_offset: int
    point: PlanPoint | None = None

    @property
    def is_anchor(self) -> bool:
        return self.point is None


@dataclass(frozen=True)
class PlanBounds:
    """The first and the last moment of a plan, in the project's zone.

    ``last`` is ``None`` when nothing is planned after the downbeat: the end of
    a concert is not stored anywhere, and a caller that needs one supplies its
    own stated fallback rather than this module inventing an hour.
    """

    first: PlanMoment
    last: PlanMoment | None

    @property
    def start(self) -> datetime:
        return self.first.at

    @property
    def end(self) -> datetime | None:
        return self.last.at if self.last is not None else None

    @property
    def opens_before_call(self) -> bool:
        """Whether the reader is due somewhere before the call: the departure
        for a traveller, the acoustic rehearsal the evening before for a singer
        who joins on site. An anchor wins a tie, so with a stated call this is
        strictly earlier. A surface that shows only the call would otherwise
        let a traveller conclude they may arrive on concert day."""
        return not self.first.is_anchor


@dataclass(frozen=True)
class TimelineEntry:
    """A placed entry of the plan. ``point`` is set only for ``POINT`` entries.
    ``day_offset`` is the entry's day counted from concert day: a point's own
    ``day``, and for an anchor the distance between its date and the
    concert's. ``time`` is the entry's opening clock, empty for a point that
    has none."""

    kind: TimelineEntryKind
    time: str
    day_offset: int
    point: PlacedPoint | None = None

    @property
    def is_anchor(self) -> bool:
        return self.kind is not TimelineEntryKind.POINT


def _resolve_zone(timezone_name: str | None) -> zoneinfo.ZoneInfo:
    """The given IANA zone, falling back to UTC for an unknown one rather than
    raising — a mistyped zone must not take a document down."""
    try:
        return zoneinfo.ZoneInfo(timezone_name or "UTC")
    except (zoneinfo.ZoneInfoNotFoundError, ValueError):
        return zoneinfo.ZoneInfo("UTC")


@overload
def localize(value: datetime, timezone_name: str | None) -> datetime: ...
@overload
def localize(value: None, timezone_name: str | None) -> None: ...
@overload
def localize(value: datetime | None, timezone_name: str | None) -> datetime | None: ...
def localize(value: datetime | None, timezone_name: str | None) -> datetime | None:
    """A datetime in the given IANA zone (UTC for an unknown one)."""
    if not value:
        return None
    return timezone.localtime(value, _resolve_zone(timezone_name))


def resolve_call_window(
    call_time: datetime | None,
    event_time: datetime | None,
    timezone_name: str | None,
) -> CallWindow:
    """Resolve the arrival window, both ends localized to the project's clock."""
    call_local = localize(call_time, timezone_name)
    event_local = localize(event_time, timezone_name)

    if call_local is None or event_local is None:
        return CallWindow(
            call_local=call_local,
            event_local=event_local,
            buffer_minutes=None,
            problem=CallWindowProblem.MISSING,
            crosses_day=False,
        )

    # Elapsed time, not the clock-face gap: two datetimes sharing one zone
    # subtract as wall clocks and drop or add the hour of a DST change between.
    buffer_minutes = int((event_local.timestamp() - call_local.timestamp()) // 60)
    crosses_day = call_local.date() != event_local.date()

    if buffer_minutes <= 0:
        problem = CallWindowProblem.NOT_BEFORE
    elif buffer_minutes > MAX_PLAUSIBLE_BUFFER_MINUTES:
        problem = CallWindowProblem.IMPLAUSIBLE
    else:
        problem = CallWindowProblem.NONE

    return CallWindow(
        call_local=call_local,
        event_local=event_local,
        buffer_minutes=buffer_minutes,
        problem=problem,
        crosses_day=crosses_day,
    )


def format_clock(minutes: int) -> str:
    """``HH:MM`` for minutes from the start of a day; a later day wraps."""
    hours, remainder = divmod(minutes % MINUTES_PER_DAY, 60)
    return f'{hours:02d}:{remainder:02d}'


def _clock_minutes(value: time) -> int:
    return value.hour * 60 + value.minute


def order_points(points: Sequence[PlanPoint]) -> list[PlanPoint]:
    """The plan in the order every surface reads it: by day, then by the clock
    that heads each run.

    A run is a point with a clock and the unclocked points under it on the same
    day, which travel with it, as a rehearsal's rows flow under their anchor: a
    ``17:30`` typed below never tears a break away from the sound check it
    follows. Unclocked points that open their day form a run of their own,
    first in that day. Runs with the same clock keep the order they came in.
    The editor sorts on commit by this rule and the server on save, so the
    stored order is always this one.
    """
    runs: list[tuple[int, int, int, list[PlanPoint]]] = []
    current_by_day: dict[int, list[PlanPoint]] = {}
    for index, point in enumerate(points):
        current = current_by_day.get(point.day)
        if point.starts_at is not None or current is None:
            head = -1 if point.starts_at is None else _clock_minutes(point.starts_at)
            current = [point]
            current_by_day[point.day] = current
            runs.append((point.day, head, index, current))
        else:
            current.append(point)
    runs.sort(key=lambda run: (run[0], run[1], run[2]))
    return [point for run in runs for point in run[3]]


def place_points(points: Sequence[PlanPoint]) -> list[PlacedPoint]:
    """The clock each point runs on, in the order given (:func:`order_points`).

    A point with ``starts_at`` starts then. A point without one starts where
    the point above it in its day ends; when that point has no minutes, or the
    point opens its day, it has no clock. ``minutes`` gives the end. A clock
    earlier than the end above it is an overlap, marked and kept.
    """
    placed: list[PlacedPoint] = []
    previous_day: int | None = None
    previous_end: int | None = None
    for point in points:
        if point.day != previous_day:
            previous_day, previous_end = point.day, None
        if point.starts_at is not None:
            start: int | None = _clock_minutes(point.starts_at)
            derived = False
            overlaps = previous_end is not None and start is not None and start < previous_end
        else:
            start, derived, overlaps = previous_end, previous_end is not None, False
        end = start + point.minutes if start is not None and point.minutes else None
        placed.append(
            PlacedPoint(point=point, start=start, end=end, derived=derived, overlaps=overlaps)
        )
        previous_end = end
    return placed


def _anchor_sort_key(anchor: TimelineEntry) -> float:
    hours, _separator, minutes = anchor.time.partition(':')
    clock = int(hours) * 60 + int(minutes)
    # Tie-break, so a point sharing an anchor's minute reads as happening inside
    # the day the anchors bracket rather than before it opens or after it ends.
    nudge = -0.5 if anchor.kind is TimelineEntryKind.CALL else 0.5
    return anchor.day_offset * MINUTES_PER_DAY + clock + nudge


def _build_anchors(window: CallWindow) -> list[TimelineEntry]:
    anchors: list[TimelineEntry] = []
    if window.call_local is not None:
        day_offset = (
            0
            if window.event_local is None
            else (window.call_local.date() - window.event_local.date()).days
        )
        anchors.append(
            TimelineEntry(
                kind=TimelineEntryKind.CALL,
                time=window.call_local.strftime('%H:%M'),
                day_offset=day_offset,
            )
        )
    if window.event_local is not None:
        anchors.append(
            TimelineEntry(
                kind=TimelineEntryKind.CONCERT,
                time=window.event_local.strftime('%H:%M'),
                day_offset=0,
            )
        )
    anchors.sort(key=_anchor_sort_key)
    return anchors


def build_day_timeline(
    points: Sequence[PlacedPoint],
    window: CallWindow,
) -> list[TimelineEntry]:
    """Merge the anchors INTO the points without reordering the points.

    Concert day is the plan's frame: a point runs on a wall clock on the day
    its ``day`` offset names, while an anchor carries a real date and is placed
    by the distance between its date and the concert's. Both land on one axis
    of minutes from the start of concert day, so a departure the day before
    opens the list and a call the evening before sits among that evening's
    points.

    The points arrive in their order (:func:`order_points`), which is why this
    never sorts them: on the panel a half-typed time would otherwise yank the
    row being edited out from under the cursor.
    """
    anchors = _build_anchors(window)

    # A point without a clock keeps its predecessor's position, so it stays
    # between the same neighbours instead of collapsing to the start of the
    # day. The position is clamped to the point's own day: every surface groups
    # the plan under a heading per day, and an entry placed on a neighbouring
    # day would split its day's group in two. The seed is the start of the
    # earliest day, so a first point without a clock opens its day.
    carried = MIN_DAY_OFFSET * MINUTES_PER_DAY
    point_keys: list[int] = []
    for placed in points:
        day_start = placed.point.day * MINUTES_PER_DAY
        if placed.start is not None:
            carried = day_start + placed.start
        else:
            carried = min(max(carried, day_start), day_start + MINUTES_PER_DAY - 1)
        point_keys.append(carried)

    entries: list[TimelineEntry] = []
    next_anchor = 0
    for index, placed in enumerate(points):
        while (
            next_anchor < len(anchors)
            and _anchor_sort_key(anchors[next_anchor]) < point_keys[index]
        ):
            entries.append(anchors[next_anchor])
            next_anchor += 1
        entries.append(
            TimelineEntry(
                kind=TimelineEntryKind.POINT,
                time=placed.clock,
                day_offset=placed.point.day,
                point=placed,
            )
        )

    entries.extend(anchors[next_anchor:])
    return entries


def is_multi_day(entries: Sequence[TimelineEntry]) -> bool:
    """Whether the plan reaches past concert day — any entry, the call
    included. There is no switch for a trip: a plan with a point the evening
    before is one, and every surface then groups it under a heading per day."""
    return any(entry.day_offset != 0 for entry in entries)


def _instant_on_day(
    concert_date: date, day: int, minutes: int, zone: tzinfo | None
) -> datetime:
    """A wall-clock time on the plan's ``day`` as a real instant. The offset is
    resolved for that date, so a trip across a DST change keeps its hours. An
    end past midnight lands on the next day."""
    days, clock = divmod(minutes, MINUTES_PER_DAY)
    return datetime.combine(
        concert_date + timedelta(days=day + days),
        time(hour=clock // 60, minute=clock % 60),
        tzinfo=zone,
    )


def format_point_window(placed: PlacedPoint, concert_date: date) -> str | None:
    """A point's hours as one language-neutral value that also says which day
    it is on: the bare hours on concert day, the date first off it, because an
    hour without its date reads as concert day. ``None`` without a clock."""
    hours = placed.hours
    if not hours:
        return None
    if placed.point.day == 0:
        return hours
    on = concert_date + timedelta(days=placed.point.day)
    return f'{on.strftime(DATE_FORMAT)} {hours}'


def plan_bounds(
    points: Sequence[PlacedPoint],
    window: CallWindow,
    reader: PlanReader | None,
) -> PlanBounds | None:
    """The first moment of the plan and its last planned moment after the
    downbeat, for one reader (``None``: the whole plan, as the conductor and
    the managers read it).

    A reader's bounds count the points called for them (``PlanPoint.calls``):
    a singer who joins on site starts at the first point they are due at, a
    crew point never opens a singer's day, nor a warm-up a player's. A point's
    end counts as well as its start. The concert counts for everyone; so does
    the call, but only while :func:`resolve_call_window` can state it: a call
    typed on the wrong date, or after the downbeat, would otherwise open the
    plan weeks early or close it on an hour nobody planned.

    Every wall-clock value is placed in the zone the downbeat was localized
    in, so the plan cannot be counted in one zone and dated in another. A
    point without a clock has no instant and is skipped; it cannot open or
    close the plan. The anchors come first among the candidates, so a point
    sharing the call's minute leaves the call opening the plan and a point at
    the downbeat's minute does not end it. ``None`` only when there is no
    downbeat to count the days from.
    """
    concert = window.event_local
    if concert is None:
        return None
    zone = concert.tzinfo
    concert_date = concert.date()

    moments: list[PlanMoment] = [PlanMoment(at=concert, day_offset=0)]
    if window.is_stated and window.call_local is not None:
        moments.append(
            PlanMoment(
                at=window.call_local,
                day_offset=(window.call_local.date() - concert_date).days,
            )
        )
    for placed in points:
        point = placed.point
        if placed.start is None or not point.calls(reader):
            continue
        for minutes in (placed.start, placed.end):
            if minutes is None:
                continue
            moments.append(
                PlanMoment(
                    at=_instant_on_day(concert_date, point.day, minutes, zone),
                    day_offset=point.day,
                    point=point,
                )
            )

    # Compared as instants: two wall-clock values in one zone compare by their
    # face, which is wrong inside the hour a DST change repeats. ``min`` and
    # ``max`` keep the first of equals, which is what lets the anchors win.
    first = min(moments, key=lambda moment: moment.at.timestamp())
    last = max(moments, key=lambda moment: moment.at.timestamp())
    return PlanBounds(
        first=first,
        last=last if last.at.timestamp() > concert.timestamp() else None,
    )


__all__ = [
    "DATE_FORMAT",
    "HOURS_DASH",
    "MAX_DAY_OFFSET",
    "MAX_PLAUSIBLE_BUFFER_MINUTES",
    "MINUTES_PER_DAY",
    "MIN_DAY_OFFSET",
    "CallWindow",
    "CallWindowProblem",
    "PlacedPoint",
    "PlanBounds",
    "PlanMoment",
    "PlanPoint",
    "PlanReader",
    "TimelineEntry",
    "TimelineEntryKind",
    "build_day_timeline",
    "format_clock",
    "format_point_window",
    "is_multi_day",
    "localize",
    "order_points",
    "place_points",
    "plan_bounds",
    "resolve_call_window",
]
