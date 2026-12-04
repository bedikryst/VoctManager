"""
@file day_plan.py
@description The vocabulary of the concert day's plan: the kinds of point the
    system knows, who a point is for, and the names both carry in each reader's
    language.

    A point is a kind, a word of its own, or both. A kind prints in the reader's
    language (the francophone conductor reads ``Mise en voix`` where the
    producer typed nothing); a word prints as typed, for everybody. The call
    and the downbeat are not kinds: they are the project's anchors
    (``Project.call_time``, ``Project.date_time``), and every reminder, feed
    and masthead reads them there.

    Who a point is for is a rule resolved against each reader
    (``point_calls``), as a sectional's letters are: a seat added after the plan
    was written is called without anyone saving it again.

    The change key is how a kind point is news (DP9): rows are saved whole and
    get new ids, so a change row names its point by kind, day and ordinal, and
    carries who it is for after an ``@`` so the message can say so. The diff and
    the announcement queue compare points by the key without that suffix.
@module roster/domain/day_plan
"""

from __future__ import annotations

from dataclasses import dataclass

from django.db import models
from django.utils.translation import pgettext, pgettext_lazy

from core.voice_labels import section_names_label

# The longest word a point may carry of its own, and its note. The note's
# limit was checked against the run sheets the plan was carried over from.
LABEL_MAX_LENGTH = 120
NOTE_MAX_LENGTH = 200


class DayPlanKind(models.TextChoices):
    """What a point of the day is, in the order the editor offers them.

    ``REHEARSAL`` is the church's rehearsal before a Mass or a run-through with
    the players; ``SESSION`` a recording session, which is an ``OTHER`` event
    with sessions instead of a performance."""

    WARMUP = 'WARMUP', pgettext_lazy('day plan', 'Warm-up')
    SOUNDCHECK = 'SOUNDCHECK', pgettext_lazy('day plan', 'Sound check')
    REHEARSAL = 'REHEARSAL', pgettext_lazy('day plan', 'Rehearsal')
    SESSION = 'SESSION', pgettext_lazy('day plan', 'Recording session')
    TRAVEL = 'TRAVEL', pgettext_lazy('day plan', 'Travel')
    LODGING = 'LODGING', pgettext_lazy('day plan', 'Accommodation')
    MEAL = 'MEAL', pgettext_lazy('day plan', 'Meal')
    DRESSING = 'DRESSING', pgettext_lazy('day plan', 'Changing')
    BREAK = 'BREAK', pgettext_lazy('day plan', 'Break')
    LOAD_IN = 'LOAD_IN', pgettext_lazy('day plan', 'Set-up')
    RECEPTION = 'RECEPTION', pgettext_lazy('day plan', 'Reception')


class DayPlanCalled(models.TextChoices):
    """Who a point is for. ``SECTIONS`` reads its letters from the point's
    ``called_sections``; ``CREW`` is the one a singer never sees."""

    ALL = 'ALL', pgettext_lazy('day plan called', 'Everyone')
    TRAVELLERS = 'TRAVELLERS', pgettext_lazy('day plan called', 'The travelling party')
    SECTIONS = 'SECTIONS', pgettext_lazy('day plan called', 'Some sections')
    SOLOISTS = 'SOLOISTS', pgettext_lazy('day plan called', 'Soloists')
    PLAYERS = 'PLAYERS', pgettext_lazy('day plan called', 'Players')
    CREW = 'CREW', pgettext_lazy('day plan called', 'Crew')


# What a kind calls when the producer has not said otherwise. The journey and
# the hotel are the travelling party's; the stage being built is the crew's.
_DEFAULT_CALLED: dict[str, str] = {
    DayPlanKind.TRAVEL: DayPlanCalled.TRAVELLERS,
    DayPlanKind.LODGING: DayPlanCalled.TRAVELLERS,
    DayPlanKind.LOAD_IN: DayPlanCalled.CREW,
}


def default_called(kind: str) -> str:
    """Who a point of this kind is for until the producer says otherwise."""
    return _DEFAULT_CALLED.get(kind, DayPlanCalled.ALL)


def kind_name(kind: str) -> str:
    """The kind in the active language; an unknown code passes through, so a
    stored value never prints as a hole."""
    try:
        return str(DayPlanKind(kind).label)
    except ValueError:
        return kind


@dataclass(frozen=True)
class PlanReader:
    """What the plan needs to know about one seat to say which points are its
    own. ``travels`` is false for a seat that joins on site;
    ``section_letters`` are the SATB letters the seat answers a sectional by
    (``Participation.section_letters``: a mezzo answers to S and A);
    ``soloist`` holds a named solo in the programme; ``plays`` is an
    instrumentalist. No reader at all is the whole plan, which is what the
    conductor and the managers read."""

    travels: bool = True
    section_letters: str = ''
    soloist: bool = False
    plays: bool = False


def point_calls(
    kind: str, called: str, called_sections: str, reader: PlanReader | None
) -> bool:
    """Whether a point is due for ``reader``; every point is, for the whole plan.

    A warm-up calls the voices whatever its ``called`` says, so a player never
    has one, as a rehearsal row leaves the players out. A crew point is never a
    singer's."""
    if reader is None:
        return True
    if called == DayPlanCalled.CREW:
        return False
    if kind == DayPlanKind.WARMUP and reader.plays:
        return False
    if called == DayPlanCalled.TRAVELLERS:
        return reader.travels
    if called == DayPlanCalled.SECTIONS:
        return any(letter in called_sections for letter in reader.section_letters)
    if called == DayPlanCalled.SOLOISTS:
        return reader.soloist
    if called == DayPlanCalled.PLAYERS:
        return reader.plays
    return True


def _sections_phrase(letters: str) -> str:
    """The sections as a phrase with its conjunction (``soprany i alty``,
    ``soprany, alty i tenory``). A bare comma list after a name that is
    itself followed by a comma (``Rozśpiewanie, tylko soprany, alty``) reads
    as three things."""
    names = [section_names_label(letter) for letter in letters]
    if len(names) < 2:
        return ''.join(names)
    return pgettext('day plan', '%(names)s and %(last)s') % {
        'names': ', '.join(names[:-1]),
        'last': names[-1],
    }


def called_tag(called: str, called_sections: str) -> str:
    """Who a point is for, as the short tag printed under its name; empty for
    a point that is everybody's."""
    if called == DayPlanCalled.TRAVELLERS:
        return pgettext('day plan', 'for the travelling party')
    if called == DayPlanCalled.SECTIONS:
        return pgettext('day plan', 'only %(sections)s') % {
            'sections': _sections_phrase(called_sections),
        }
    if called == DayPlanCalled.SOLOISTS:
        return pgettext('day plan', 'for the soloists')
    if called == DayPlanCalled.PLAYERS:
        return pgettext('day plan', 'for the players')
    if called == DayPlanCalled.CREW:
        return pgettext('day plan', 'crew')
    return ''


# The suffix of a change key that says who the point is for. Section letters
# are written as they are (``@SA``); the other rules by their lower-case code.
_WHO_SEPARATOR = '@'
_DAY_SEPARATOR = ':'
_ORDINAL_SEPARATOR = '#'


def change_key(
    kind: str, day: int, ordinal: int, called: str, called_sections: str
) -> str:
    """The stable key of a kind point's change row: the kind in lower case,
    ``:<day>`` off concert day, ``#<n>`` for the n-th point of that kind on
    that day, and ``@<who>`` when it is not everybody's."""
    key = kind.lower()
    if day:
        key += f'{_DAY_SEPARATOR}{day}'
    if ordinal > 1:
        key += f'{_ORDINAL_SEPARATOR}{ordinal}'
    if called == DayPlanCalled.SECTIONS:
        key += f'{_WHO_SEPARATOR}{called_sections}'
    elif called != DayPlanCalled.ALL:
        key += f'{_WHO_SEPARATOR}{called.lower()}'
    return key


def change_identity(key: str) -> str:
    """The part of a change key that names the point, without who it is for:
    what two rows about one point have in common."""
    return key.partition(_WHO_SEPARATOR)[0]


def change_label(key: str) -> str | None:
    """A kind point's change row named in the active language
    (``Rozśpiewanie, tylko soprany i alty``), or ``None`` when the key is not a
    day plan key. The day is not named: the row's values carry the date
    whenever the point is off concert day."""
    identity, _separator, who = key.partition(_WHO_SEPARATOR)
    kind = identity.partition(_DAY_SEPARATOR)[0].partition(_ORDINAL_SEPARATOR)[0].upper()
    if kind not in DayPlanKind.values:
        return None
    name = kind_name(kind)
    if not who:
        return name
    upper = who.upper()
    tag = (
        called_tag(upper, '')
        if upper in DayPlanCalled.values
        else called_tag(DayPlanCalled.SECTIONS, who)
    )
    return f'{name}, {tag}' if tag else name


__all__ = [
    'LABEL_MAX_LENGTH',
    'NOTE_MAX_LENGTH',
    'DayPlanCalled',
    'DayPlanKind',
    'PlanReader',
    'called_tag',
    'change_identity',
    'change_key',
    'change_label',
    'default_called',
    'kind_name',
    'point_calls',
]
