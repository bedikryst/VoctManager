"""
@file serializers.py
@description DRF serializers for the messaging domain. Read serializers compute
             per-viewer state (unread, is_mine) from request/context; write
             serializers validate inbound payloads only — role resolution and
             persistence live in the view + service layers.
@module messaging/serializers
"""
from typing import Any

from rest_framework import serializers

from .models import (
    ChannelMessage,
    Message,
    ProjectChannel,
    Thread,
    ThreadContextType,
    ThreadStatus,
)
from .selectors import MessagePage, avatar_thumb_url, user_brief, viewer_last_read

_SNIPPET_LEN = 140


def message_page_meta(page: MessagePage[Any]) -> dict[str, bool]:
    """The two facts a client needs about the window it was just handed."""
    return {'has_older': page.has_older, 'reset': page.reset}


class MessageSerializer(serializers.ModelSerializer):
    """A single message with author brief and a viewer-relative ``is_mine`` flag.
    ``author_name`` names an author with no account (the support assistant)."""
    sender = serializers.SerializerMethodField()
    is_mine = serializers.SerializerMethodField()

    class Meta:
        model = Message
        fields = ['id', 'body', 'created_at', 'sender', 'author_name', 'is_mine']
        read_only_fields = fields

    def get_sender(self, obj: Message) -> dict[str, Any] | None:
        return user_brief(obj.sender, self.context.get('request'))

    def get_is_mine(self, obj: Message) -> bool:
        request = self.context.get('request')
        return bool(request and obj.sender_id == request.user.id)


class _ThreadBaseSerializer(serializers.ModelSerializer):
    """Shared read fields for thread list/detail representations.

    ``viewer_is_party`` says which side the viewer is on, so the client picks the
    counterpart by side rather than by role: a manager can be a thread's artist.
    """
    artist = serializers.SerializerMethodField()
    assignee = serializers.SerializerMethodField()
    unread = serializers.SerializerMethodField()
    viewer_is_party = serializers.SerializerMethodField()

    class Meta:
        model = Thread
        fields = [
            'id', 'subject', 'context_type', 'context_id', 'status',
            'last_message_at', 'created_at', 'artist', 'assignee', 'unread',
            'viewer_is_party',
        ]
        read_only_fields = fields

    def get_artist(self, obj: Thread) -> dict[str, Any]:
        artist = obj.artist
        return {
            'id': str(artist.id),
            'name': f"{artist.first_name} {artist.last_name}".strip(),
            'voice_type': artist.voice_type,
            'avatar_url': avatar_thumb_url(
                getattr(artist, 'user', None), self.context.get('request')
            ),
        }

    def get_assignee(self, obj: Thread) -> dict[str, Any] | None:
        return user_brief(obj.assignee, self.context.get('request'))

    def get_unread(self, obj: Thread) -> bool:
        last_read = viewer_last_read(self.context, obj.id)
        return last_read is None or obj.last_message_at > last_read

    def get_viewer_is_party(self, obj: Thread) -> bool:
        request = self.context.get('request')
        return bool(request and obj.artist.user_id == request.user.id)


class ThreadListSerializer(_ThreadBaseSerializer):
    """Inbox row. Relies on a ``last_body`` annotation for the preview snippet."""
    snippet = serializers.SerializerMethodField()

    class Meta(_ThreadBaseSerializer.Meta):
        fields = [*_ThreadBaseSerializer.Meta.fields, 'snippet']
        read_only_fields = fields

    def get_snippet(self, obj: Thread) -> str:
        body = getattr(obj, 'last_body', None) or ''
        return body[:_SNIPPET_LEN]


class ThreadDetailSerializer(_ThreadBaseSerializer):
    """
    Conversation head plus ONE WINDOW of its history.

    The window is built by the view and handed over in ``context['message_page']``
    — never read off the ``messages`` relation. This endpoint is polled every 10s
    for as long as a conversation is open, and a thread accumulates across a
    season: served whole, the payload grows without bound on the one connection
    least able to carry it.
    """
    messages = serializers.SerializerMethodField()
    messages_page = serializers.SerializerMethodField()

    class Meta(_ThreadBaseSerializer.Meta):
        fields = [*_ThreadBaseSerializer.Meta.fields, 'messages', 'messages_page']
        read_only_fields = fields

    def _page(self) -> MessagePage[Message]:
        page: MessagePage[Message] = self.context['message_page']
        return page

    def get_messages(self, obj: Thread) -> Any:
        return MessageSerializer(self._page().items, many=True, context=self.context).data

    def get_messages_page(self, obj: Thread) -> dict[str, bool]:
        return message_page_meta(self._page())


class ThreadCreateSerializer(serializers.Serializer):
    """
    Inbound payload for opening a thread. ``artist_id`` is consumed only when the
    requester is a manager; ``assignee_id`` is the optional manager an artist directs
    the thread to. Role resolution happens in the view.
    """
    subject = serializers.CharField(max_length=160)
    body = serializers.CharField(max_length=4000)
    context_type = serializers.ChoiceField(choices=ThreadContextType.choices, default=ThreadContextType.GENERAL)
    context_id = serializers.UUIDField(required=False, allow_null=True)
    artist_id = serializers.UUIDField(required=False, allow_null=True)
    assignee_id = serializers.IntegerField(required=False, allow_null=True)


class MessageCreateSerializer(serializers.Serializer):
    """Inbound payload for posting a reply."""
    body = serializers.CharField(max_length=4000)


class ThreadUpdateSerializer(serializers.Serializer):
    """Manager-only triage payload. At least one field must be present."""
    assignee_id = serializers.IntegerField(required=False, allow_null=True)
    status = serializers.ChoiceField(choices=ThreadStatus.choices, required=False)

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        if 'assignee_id' not in attrs and 'status' not in attrs:
            raise serializers.ValidationError("Provide at least one of: assignee_id, status.")
        return attrs


# ===========================================================================
# Project channels (group conversation per project)
# ===========================================================================


class ChannelMessageSerializer(serializers.ModelSerializer):
    """A single channel message with author brief and a viewer-relative flag."""
    sender = serializers.SerializerMethodField()
    is_mine = serializers.SerializerMethodField()

    class Meta:
        model = ChannelMessage
        fields = ['id', 'body', 'created_at', 'is_pinned', 'sender', 'is_mine']
        read_only_fields = fields

    def get_sender(self, obj: ChannelMessage) -> dict[str, Any] | None:
        return user_brief(obj.sender, self.context.get('request'))

    def get_is_mine(self, obj: ChannelMessage) -> bool:
        request = self.context.get('request')
        return bool(request and obj.sender_id == request.user.id)


class _ChannelBaseSerializer(serializers.ModelSerializer):
    """
    Shared read fields for channel list/detail. Relies on a `member_count` annotation.

    ``project_status`` lets the inbox fold the channels of finished and cancelled
    projects under one line (`Archiwum: N`) without a second request.
    """
    project_id = serializers.UUIDField(source='project.id', read_only=True)
    project_name = serializers.CharField(source='project.title', read_only=True)
    project_status = serializers.CharField(source='project.status', read_only=True)
    unread = serializers.SerializerMethodField()
    member_count = serializers.SerializerMethodField()

    class Meta:
        model = ProjectChannel
        fields = [
            'id', 'project_id', 'project_name', 'project_status',
            'last_message_at', 'created_at', 'unread', 'member_count',
        ]
        read_only_fields = fields

    def get_unread(self, obj: ProjectChannel) -> bool:
        if obj.last_message_at is None:
            return False
        last_read = viewer_last_read(self.context, obj.id)
        return last_read is None or obj.last_message_at > last_read

    def get_member_count(self, obj: ProjectChannel) -> int:
        return int(getattr(obj, 'member_count', 0) or 0)


class ChannelListSerializer(_ChannelBaseSerializer):
    """Inbox row for a project channel."""
    snippet = serializers.SerializerMethodField()

    class Meta(_ChannelBaseSerializer.Meta):
        fields = [*_ChannelBaseSerializer.Meta.fields, 'snippet']
        read_only_fields = fields

    def get_snippet(self, obj: ProjectChannel) -> str:
        body = getattr(obj, 'last_body', None) or ''
        return body[:_SNIPPET_LEN]


class ChannelDetailSerializer(_ChannelBaseSerializer):
    """
    Channel head, one window of its stream, and the viewer's push opt-in.

    ``pinned_messages`` is its own field for the same reason the window exists: an
    announcement pinned in March is what the banner is FOR, and it stopped being
    reachable from the tail the moment the tail stopped being the whole channel.
    """
    messages = serializers.SerializerMethodField()
    messages_page = serializers.SerializerMethodField()
    pinned_messages = serializers.SerializerMethodField()
    my_push_enabled = serializers.SerializerMethodField()

    class Meta(_ChannelBaseSerializer.Meta):
        fields = [
            *_ChannelBaseSerializer.Meta.fields,
            'my_push_enabled', 'messages', 'messages_page', 'pinned_messages',
        ]
        read_only_fields = fields

    def _page(self) -> MessagePage[ChannelMessage]:
        page: MessagePage[ChannelMessage] = self.context['message_page']
        return page

    def get_messages(self, obj: ProjectChannel) -> Any:
        return ChannelMessageSerializer(self._page().items, many=True, context=self.context).data

    def get_messages_page(self, obj: ProjectChannel) -> dict[str, bool]:
        return message_page_meta(self._page())

    def get_pinned_messages(self, obj: ProjectChannel) -> Any:
        pinned = self.context.get('pinned') or []
        return ChannelMessageSerializer(pinned, many=True, context=self.context).data

    def get_my_push_enabled(self, obj: ProjectChannel) -> bool:
        return bool(self.context.get('my_push_enabled', False))


class ChannelMessageCreateSerializer(serializers.Serializer):
    """Inbound payload for posting a channel message. ``pinned`` is a manager's
    announcement; the view refuses it from anyone else."""
    body = serializers.CharField(max_length=4000)
    pinned = serializers.BooleanField(required=False, default=False)


class ChannelPushPrefSerializer(serializers.Serializer):
    """Toggle the viewer's per-channel push opt-in."""
    push_enabled = serializers.BooleanField()


class ChannelPinSerializer(serializers.Serializer):
    """Manager pin/unpin of a channel message."""
    pinned = serializers.BooleanField()
