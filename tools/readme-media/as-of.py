"""
@file as-of.py
@description Runs a manage.py command with Django's clock set to
README_MEDIA_NOW, an ISO date-time with its offset, and running on from there.
The seed dates everything from the day it runs and the API marks a plan as sung
once its evening is over, so a clip retaken weeks after the others needs both on
the day the others were recorded. as-of.compose.yml mounts this file into the
dev `web` and serves the API through it; see the header of clips.mjs.

Tokens and throttling read the system clock, so signing in works as usual.
"""

import os
import sys
from datetime import datetime, timedelta

from django.core.management import execute_from_command_line
from django.utils import timezone

# The script lies outside the project, whose apps resolve from the working directory.
sys.path.insert(0, os.getcwd())
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

system_now = timezone.now
OFFSET: timedelta = datetime.fromisoformat(os.environ["README_MEDIA_NOW"]) - system_now()


def shifted_now() -> datetime:
    return system_now() + OFFSET


timezone.now = shifted_now
execute_from_command_line(["manage.py", *sys.argv[1:]])
