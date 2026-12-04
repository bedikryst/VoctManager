"""
@file 0079_refile_programmes_by_place.py
@description Files every stored programme by its pieces' places, as
    `ProgrammeService.refile` keeps it from now on: in a Mass or a wedding the
    pieces run in the rite's order of their moments, pieces with no moment after
    them, and in every programme the encores after the main pieces. The relative
    order inside each place is kept, and positions become 1..n. The ranks are
    copied from `roster.domain.liturgy` as they stand today, so a later change
    to the vocabulary cannot change what this migration did.
@module roster/migrations/0079_refile_programmes_by_place
"""

from collections import defaultdict

from django.db import migrations

LITURGICAL_EVENT_KINDS = frozenset({"MASS", "WEDDING"})
UNPLACED_RANK = 10_000
SLOT_RANKS = {
    "prelude": 10,
    "entrance": 20,
    "kyrie": 30,
    "gloria": 40,
    "psalm": 50,
    "acclamation": 60,
    "vows": 70,
    "rings": 80,
    "intercessions": 90,
    "offertory": 100,
    "sanctus": 110,
    "benedictus": 120,
    "agnus_dei": 130,
    "communion": 140,
    "thanksgiving": 150,
    "recessional": 160,
}


def refile(apps, schema_editor):
    ProgramItem = apps.get_model("roster", "ProgramItem")
    by_project = defaultdict(list)
    for item in ProgramItem.objects.select_related("project").order_by("project_id", "order"):
        by_project[item.project_id].append(item)

    for items in by_project.values():
        liturgical = items[0].project.event_kind in LITURGICAL_EVENT_KINDS

        def key(item):
            if item.is_encore:
                return (1, 0, item.order)
            if not liturgical:
                return (0, 0, item.order)
            return (0, SLOT_RANKS.get(item.liturgical_slot or "", UNPLACED_RANK), item.order)

        filed = sorted(items, key=key)
        moving = [(item, position) for position, item in enumerate(filed, start=1) if item.order != position]
        if not moving:
            continue
        clear_of = max(item.order for item in items) + 1
        for offset, (item, _position) in enumerate(moving):
            item.order = clear_of + offset
        ProgramItem.objects.bulk_update([item for item, _ in moving], ["order"])
        for item, position in moving:
            item.order = position
        ProgramItem.objects.bulk_update([item for item, _ in moving], ["order"])


class Migration(migrations.Migration):
    dependencies = [
        ("roster", "0078_remove_run_sheet_and_day_windows"),
    ]

    operations = [
        migrations.RunPython(refile, migrations.RunPython.noop),
    ]
