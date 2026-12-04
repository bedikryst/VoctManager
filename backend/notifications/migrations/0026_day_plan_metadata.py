"""Stored notification metadata follows the day plan's shape.

The plan's start travels as a point's kind, not as one of two typed windows:
`plan_start_window` (`warmup`, `soundcheck`) becomes `plan_start_kind`
(`WARMUP`, `SOUNDCHECK`). The plan's label-only change row is `day_plan`, not
`run_sheet`, in a notification's metadata, in a briefing's nested items and in
a pending announcement's `change_field`. The rows that named the two windows
(`warmup`, `soundcheck`) keep their keys: a day plan key reads them as the
kinds they were.
"""

from django.db import migrations

_FORWARD_FIELDS = {'run_sheet': 'day_plan'}
_BACKWARD_FIELDS = {new: old for old, new in _FORWARD_FIELDS.items()}


def _rewrite(value, *, forward):
    """The metadata with the renamed keys and change rows, and whether any
    changed. Walks nested dicts and lists, which is where a briefing keeps
    its items' payloads."""
    if isinstance(value, list):
        changed = False
        items = []
        for item in value:
            new_item, item_changed = _rewrite(item, forward=forward)
            items.append(new_item)
            changed = changed or item_changed
        return items, changed
    if not isinstance(value, dict):
        return value, False

    changed = False
    result = {}
    old_key, new_key = (
        ('plan_start_window', 'plan_start_kind')
        if forward
        else ('plan_start_kind', 'plan_start_window')
    )
    fields = _FORWARD_FIELDS if forward else _BACKWARD_FIELDS
    for key, item in value.items():
        if key == old_key:
            result[new_key] = item.upper() if forward else item.lower()
            changed = True
            continue
        if key == 'field' and item in fields:
            result[key] = fields[item]
            changed = True
            continue
        new_item, item_changed = _rewrite(item, forward=forward)
        result[key] = new_item
        changed = changed or item_changed
    return result, changed


def _migrate(apps, *, forward):
    fields = _FORWARD_FIELDS if forward else _BACKWARD_FIELDS
    for model_name in ('Notification', 'PendingAnnouncement'):
        model = apps.get_model('notifications', model_name)
        changed_rows = []
        for row in model._base_manager.only('id', 'metadata').iterator(chunk_size=500):
            metadata, changed = _rewrite(row.metadata, forward=forward)
            if changed:
                row.metadata = metadata
                changed_rows.append(row)
        model._base_manager.bulk_update(changed_rows, ['metadata'], batch_size=500)

    PendingAnnouncement = apps.get_model('notifications', 'PendingAnnouncement')
    for old, new in fields.items():
        PendingAnnouncement._base_manager.filter(change_field=old).update(change_field=new)


def forward(apps, schema_editor):
    _migrate(apps, forward=True)


def backward(apps, schema_editor):
    _migrate(apps, forward=False)


class Migration(migrations.Migration):

    dependencies = [
        ('notifications', '0025_alter_notification_notification_type_and_more'),
    ]

    operations = [
        migrations.RunPython(forward, backward),
    ]
