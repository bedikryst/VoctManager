"""Carry every project's run sheet and its two typed windows into DayPlanPoint.

Each window with a start becomes a WARMUP or SOUNDCHECK point, its end turned
into minutes (none when the end is not after the start). Each run-sheet row
becomes a point: its clock, its title as the word, its description as the
note, its venue when the id resolves, its day, and `travellers_only` as
TRAVELLERS. A title equal (trimmed, case ignored) to a kind's Polish name
becomes that kind with no word, so an old plan starts printing in the reader's
language; any other title stays a word.

Nothing is cut: an unreadable clock (`ok. 18`) leaves the point without one and
opens its note; a title longer than a word may be opens the note whole, with
its first words as the word. A blank title takes the word `Punkt dnia`, since a
point needs a kind or a word (`day_plan_point_named`), and a null clock is no
clock rather than the text `None`. Production's run sheets were read before this was
written (2026-12-04): the longest description is 141 characters and the longest
title 44, so a note never outgrows its column.

The JSON is read by a frozen copy of the reader it replaces, since that reader
leaves the code in the same change. The reverse writes the points back into
`run_sheet` and the two windows and deletes them, so the change rolls back
with `migrate roster 0076`.
"""

import uuid
from datetime import time

from django.db import migrations

_TITLE_KEYS = ('title', 'label', 'task', 'activity', 'name')
_DESCRIPTION_KEYS = ('description', 'notes', 'details', 'location')
_FALLBACK_TITLE = 'Punkt dnia'
_MIN_DAY, _MAX_DAY = -3, 3
_LABEL_MAX = 120
_MINUTES_PER_DAY = 24 * 60

# The kinds' Polish names as the panel printed them on 2026-12-04.
_KIND_BY_POLISH_NAME = {
    'rozśpiewanie': 'WARMUP',
    'próba akustyczna': 'SOUNDCHECK',
    'próba': 'REHEARSAL',
    'sesja nagraniowa': 'SESSION',
    'przejazd': 'TRAVEL',
    'zakwaterowanie': 'LODGING',
    'posiłek': 'MEAL',
    'przebranie': 'DRESSING',
    'przerwa': 'BREAK',
    'montaż': 'LOAD_IN',
    'spotkanie po koncercie': 'RECEPTION',
}
_POLISH_NAME_BY_KIND = {
    kind: name[0].upper() + name[1:] for name, kind in _KIND_BY_POLISH_NAME.items()
}


def _parse_clock(value):
    hours, separator, minutes = value.strip().partition(':')
    if not separator:
        return None
    try:
        parsed = int(hours) * 60 + int(minutes)
    except ValueError:
        return None
    if not 0 <= parsed < _MINUTES_PER_DAY:
        return None
    return time(hour=parsed // 60, minute=parsed % 60)


def _read_day(value):
    if isinstance(value, int) and not isinstance(value, bool) and _MIN_DAY <= value <= _MAX_DAY:
        return value
    return 0


def _first_words(text, limit):
    words = []
    for word in text.split():
        candidate = ' '.join([*words, word])
        if len(candidate) > limit - 1:
            break
        words.append(word)
    return (' '.join(words) or text[: limit - 1]) + '…'


def _minutes_between(start, end):
    if start is None or end is None:
        return None
    minutes = (end.hour * 60 + end.minute) - (start.hour * 60 + start.minute)
    return minutes if minutes > 0 else None


def _window_point(kind, start, end, day):
    return {
        'kind': kind, 'label': '', 'note': '', 'day': day, 'starts_at': start,
        'minutes': _minutes_between(start, end), 'location_id': None,
        'called': 'ALL', 'called_sections': '',
    }


def _first_text(item, keys):
    """The first of ``keys`` whose value is text once trimmed: a blank title
    must not hide a word under a later key, nor leave a point with no name."""
    return next(
        (text for key in keys if (text := str(item.get(key) or '').strip())),
        '',
    )


def _row_point(item, venue_id, known_locations):
    raw_time = str(item.get('time') or '').strip()
    starts_at = _parse_clock(raw_time)
    title = _first_text(item, _TITLE_KEYS) or _FALLBACK_TITLE
    description = _first_text(item, _DESCRIPTION_KEYS)
    opening = []
    if raw_time and starts_at is None:
        opening.append(raw_time)
    kind = _KIND_BY_POLISH_NAME.get(title.casefold(), '')
    label = '' if kind else title
    if len(label) > _LABEL_MAX:
        opening.append(label)
        label = _first_words(label, _LABEL_MAX)
    note = ' · '.join(part for part in (*opening, description) if part)

    location_id = None
    raw_location = str(item.get('location_id') or '').strip()
    try:
        candidate = uuid.UUID(raw_location) if raw_location else None
    except ValueError:
        candidate = None
    if candidate is not None and candidate in known_locations and candidate != venue_id:
        location_id = candidate

    return {
        'kind': kind, 'label': label, 'note': note, 'day': _read_day(item.get('day')),
        'starts_at': starts_at, 'minutes': None, 'location_id': location_id,
        'called': 'TRAVELLERS' if item.get('travellers_only') is True else 'ALL',
        'called_sections': '',
    }


def carry_forward(apps, schema_editor):
    Project = apps.get_model('roster', 'Project')
    DayPlanPoint = apps.get_model('roster', 'DayPlanPoint')
    Location = apps.get_model('logistics', 'Location')
    known_locations = set(Location._base_manager.values_list('id', flat=True))

    points = []
    for project in Project._base_manager.all():
        carried = []
        for kind, start, end, day in (
            ('WARMUP', project.warmup_start, project.warmup_end, project.warmup_day),
            ('SOUNDCHECK', project.soundcheck_start, project.soundcheck_end, project.soundcheck_day),
        ):
            if start is not None:
                carried.append(_window_point(kind, start, end, _read_day(day)))
        for item in project.run_sheet or []:
            if isinstance(item, dict):
                carried.append(_row_point(item, project.location_id, known_locations))
        # The order the sheet printed: by day, then by clock, a point without
        # one last within its day.
        ordered = sorted(
            enumerate(carried),
            key=lambda pair: (
                pair[1]['day'],
                pair[1]['starts_at'] is None,
                pair[1]['starts_at'] or time(0),
                pair[0],
            ),
        )
        points.extend(
            DayPlanPoint(project_id=project.id, position=position, **point)
            for position, (_index, point) in enumerate(ordered)
        )
    DayPlanPoint.objects.bulk_create(points)


def _end_of(point):
    if point.starts_at is None or not point.minutes:
        return None
    end = point.starts_at.hour * 60 + point.starts_at.minute + point.minutes
    if end >= _MINUTES_PER_DAY:
        return None
    return time(hour=end // 60, minute=end % 60)


def carry_back(apps, schema_editor):
    Project = apps.get_model('roster', 'Project')
    DayPlanPoint = apps.get_model('roster', 'DayPlanPoint')

    for project in Project._base_manager.all():
        windows = {}
        rows = []
        for point in DayPlanPoint.objects.filter(project_id=project.id).order_by('position'):
            if (
                point.kind in ('WARMUP', 'SOUNDCHECK')
                and not point.label
                and point.starts_at is not None
                and point.kind not in windows
            ):
                windows[point.kind] = point
                continue
            rows.append({
                'time': point.starts_at.strftime('%H:%M') if point.starts_at else '',
                'title': point.label or _POLISH_NAME_BY_KIND.get(point.kind, _FALLBACK_TITLE),
                'description': point.note,
                'location_id': str(point.location_id) if point.location_id else '',
                'day': point.day,
                'travellers_only': point.called == 'TRAVELLERS',
            })
        warmup, soundcheck = windows.get('WARMUP'), windows.get('SOUNDCHECK')
        project.run_sheet = rows
        project.warmup_start = warmup.starts_at if warmup else None
        project.warmup_end = _end_of(warmup) if warmup else None
        project.warmup_day = warmup.day if warmup else 0
        project.soundcheck_start = soundcheck.starts_at if soundcheck else None
        project.soundcheck_end = _end_of(soundcheck) if soundcheck else None
        project.soundcheck_day = soundcheck.day if soundcheck else 0
        project.save(update_fields=[
            'run_sheet', 'warmup_start', 'warmup_end', 'warmup_day',
            'soundcheck_start', 'soundcheck_end', 'soundcheck_day',
        ])
    DayPlanPoint.objects.all().delete()


class Migration(migrations.Migration):

    dependencies = [
        ('logistics', '0005_alter_location_category'),
        ('roster', '0076_day_plan_point'),
    ]

    operations = [
        migrations.RunPython(carry_forward, carry_back),
    ]
