# roster/views.py
# ==========================================
# Roster API ViewSets (Thin Controllers)
# ==========================================
"""
REST API Controllers for the Roster application.
Strictly handles HTTP protocol parsing, RBAC-based QuerySet routing, and Response formatting. 
Delegates ALL state-mutating business logic to the Service Layer.
"""
import io
import logging
import os
import uuid
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import asdict
from datetime import datetime
from typing import Any

from django.core.cache import cache
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Count, Exists, OuterRef, Prefetch, Q, QuerySet
from django.http import FileResponse, Http404, HttpResponse, StreamingHttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.translation import gettext as _
from django_filters.rest_framework import DjangoFilterBackend
from pydantic import ValidationError
from rest_framework import permissions, status, views, viewsets
from rest_framework.decorators import action, api_view
from rest_framework.exceptions import APIException, PermissionDenied
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle

from archive.models import (
    CONDUCTOR_ANNOTATION_LAYER,
    LEADER_ANNOTATION_LAYER,
    PERSONAL_ANNOTATION_LAYER,
    Piece,
    PieceVoiceRequirement,
    Recording,
    ScoreEdition,
    Track,
)
from archive.score_protection import (
    build_watermark_footer,
    copy_holder_name,
    record_binder_access,
    record_edition_access,
)
from core.constants import VoiceLine
from core.exceptions import format_pydantic_validation_errors, make_error_response
from core.permissions import IsManager, IsManagerOrReadOnly, user_is_manager
from core.preview import resolve_preview_target
from core.request_utils import client_payload, request_user, truthy_flag
from finance.exceptions import FinanceError, finance_error_response
from finance.services.ledger import LedgerService
from notifications.announcement_queue import AnnouncementQueue
from notifications.models import PendingAnnouncement, PushDevice

from .cast_order import participation_sort_key
from .dashboard_serializers import (
    LedProjectMaterialsSerializer,
    ParticipationMaterialsSerializer,
)
from .domain.attendance_window import (
    SELF_REPORT_CLOSED_CODE,
    SELF_REPORT_CLOSED_MESSAGE,
    is_open_to_self_report,
)
from .domain.day_plan import PlanReader
from .domain.liturgy import vocabulary_payload
from .dtos import (
    ArtistCreateDTO,
    AttendanceFillUndoDTO,
    AttendanceRangeDTO,
    AttendanceRangeWindowDTO,
    AttendanceRecordDTO,
    CastOrderDTO,
    ConvertLegacySoloDTO,
    LeadSheetUpdateDTO,
    ParticipationStatusUpdateDTO,
    PieceCastingBoardDTO,
    PieceCastingBoardsDTO,
    PieceReadinessUpdateDTO,
    PieceSoloAssignmentsDTO,
    ProgrammeOrderDTO,
    ProjectCreateDTO,
    ProjectUpdateDTO,
    RehearsalCreateDTO,
    RehearsalPlanDTO,
    RehearsalPlanItemDoneDTO,
    RehearsalSeriesDatesDTO,
    RehearsalUpdateDTO,
    VocalRangeProposalDTO,
)
from .duplicates import find_duplicate_groups
from .exceptions import (
    ArtistProvisioningException,
    AttendanceValidationException,
    CastingValidationException,
    SelfReportWindowClosedException,
)
from .infrastructure.document_generator import (
    Audience,
    DocumentGenerator,
    DocumentKind,
    DocumentRenderDependencyError,
)
from .infrastructure.score_markings import (
    MarkingRenderError,
    apply_markings,
    plan_markings,
)
from .infrastructure.score_watermark import stamp_pdf
from .marks_news import (
    MarksNoticeRefused,
    MarksNoticeUndelivered,
    marks_news_payload,
    notify_choir,
    read_marks_news,
)

# Models & Exceptions
from .models import (
    Artist,
    Attendance,
    Collaborator,
    CrewAssignment,
    Participation,
    ProgramItem,
    Project,
    ProjectPieceCasting,
    ProjectSoloAssignment,
    Rehearsal,
    RehearsalDelegate,
    RehearsalPlanItem,
    ScorePackage,
    VoiceType,
    is_instrumentalist_account,
)
from .permissions import (
    led_piece_ids,
    led_project_ids,
    led_projects_q,
    live_delegate_q,
    user_holds_podium,
    user_leads_project,
    user_may_plan,
)
from .queries import (
    get_artist_dossier,
    get_artist_materials_queryset,
    get_artist_schedule,
    get_led_materials_projects,
    user_has_live_access_to_piece,
)
from .queries.calendar_queries import manager_calendar, season_of, season_register
from .queries.day_plan_queries import day_plan_words, point_venue_name
from .queries.materials_queries import (
    CLOSED_PROJECT_STATUSES,
    user_is_refused_instrumental,
)
from .queries.plan_editor_queries import plan_editor_payload
from .queries.plan_queries import plan_readings_for_user, plan_row_context
from .queries.schedule_queries import with_project_place
from .score_book_cache import CompositionBusy, open_choir_copy
from .score_package_config import (
    book_binds_instrumental_item,
    books_binding_instrumental_items,
    resolve_item_edition,
)
from .score_package_markings import (
    READER_MARK_LAYERS,
    MarkAudience,
    ReaderMarks,
    reader_marks_for_book,
    servable_layers,
)
from .score_package_service import ScorePackageItemError, ScorePackageService
from .score_page_map import book_frames, book_item_spans, book_page_labels

# Serializers
from .serializers import (
    AnnouncementPublishSerializer,
    ArtistBasicSerializer,
    ArtistDetailedSerializer,
    ArtistMeSerializer,
    AttendanceSerializer,
    CollaboratorBasicSerializer,
    CollaboratorSerializer,
    CrewAssignmentSerializer,
    ParticipationSerializer,
    ProgramItemSerializer,
    ProjectPieceCastingSerializer,
    ProjectSerializer,
    ProjectSoloAssignmentSerializer,
    RehearsalDelegateSerializer,
    RehearsalPlanItemSerializer,
    RehearsalSerializer,
)
from .services import (
    ArtistHRService,
    CastingAndCrewService,
    ParticipationService,
    PieceReadinessService,
    ProgrammeService,
    ProjectManagementService,
    ProjectPublicationService,
    RehearsalDelegationService,
    RehearsalOperationsService,
    VocalRangeService,
)

# Chorister material-access rule now lives in roster.queries.materials_queries so
# the archive AnnotationViewSet can share the exact same gate (scores + their
# shared markings expire together when every project featuring the piece closes).
logger = logging.getLogger(__name__)

# Thin module-local aliases preserve the existing private call sites below.
_CLOSED_PROJECT_STATUSES = CLOSED_PROJECT_STATUSES
_user_has_live_access_to_piece = user_has_live_access_to_piece


class PdfRenderUnavailable(APIException):
    """503 raised when WeasyPrint's native rendering libraries are missing on the host."""
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = "PDF rendering is temporarily unavailable on the server."
    default_code = "pdf_render_unavailable"


# On-demand watermarking is not a hot path (scores are read, not spammed), but a
# per-recipient binder can be many MB — cache the stamped bytes briefly, keyed by
# (scope, user, copy number), and skip the cache for anything oversized.
_WATERMARK_CACHE_TTL_SECONDS = 60 * 30
_WATERMARK_CACHE_MAX_BYTES = 30 * 1024 * 1024


def _watermarked_pdf(raw: bytes, *, cache_key: str, footer_text: str) -> bytes:
    """Return ``raw`` stamped with ``footer_text``, memoised per recipient/build.
    Propagates DocumentRenderDependencyError so the caller can refuse to serve an
    unstamped protected score when the renderer is unavailable."""
    cached = cache.get(cache_key)
    if isinstance(cached, bytes):
        return cached
    stamped = stamp_pdf(raw, footer_text)
    if len(stamped) <= _WATERMARK_CACHE_MAX_BYTES:
        cache.set(cache_key, stamped, _WATERMARK_CACHE_TTL_SECONDS)
    return stamped


def _binder_bytes_stamp(generated_at: datetime | None) -> str:
    """Identity of the stored book's BYTES, as a short opaque string.

    ``build_version`` describes a *generated* build and deliberately stands still
    when a manager replaces the book by hand, so only the timestamp moves on
    every route that can change the file. Anything that keys a copy of those
    bytes — a memoised watermark, a service-worker cache entry on a singer's
    phone — has to key on this, or it will keep serving the previous book under
    the current book's name. Empty means "unknown", which every caller must read
    as "do not keep a copy".
    """
    return f"{generated_at.timestamp()}" if generated_at else ""


def _requested_mark_layers(
    raw: object, *, is_manager: bool, leads_project: bool = False,
) -> list[str]:
    """Which mark layers a download asked for.

    Layers are named outright (``?marks=shared,personal``); ``?marks=1`` is
    shorthand for the reader's own pencil alone. Nothing is composed unless asked
    for: the stored book is clean, the in-app reader draws every layer live over
    it, and each surface that hands the file out of the app asks for ``shared``
    itself. A surface that forgets serves a book without the conductor's marks,
    which shows, instead of one that draws them twice. Asking for a layer that
    is not this reader's is refused rather than quietly downgraded: a copy that
    silently lacks the cues it was asked for is worse than an error.

    ``leads_project`` is what separates a stand-in from any other singer. They
    are not a manager and must not reach the conductor's private layer, but the
    ``leader`` layer was written for them — including on the paper copy, since a
    rehearsal is run off a printed book as often as off a screen.
    """
    text = str(raw or "").strip().lower()
    if not text:
        return []
    if truthy_flag(text):
        return [PERSONAL_ANNOTATION_LAYER]
    # De-duplicated in the order asked, so `shared,shared` names the same cached
    # copy as `shared` instead of a fresh render under a key of its own.
    layers = list(dict.fromkeys(part.strip() for part in text.split(',') if part.strip()))
    unknown = [layer for layer in layers if layer not in READER_MARK_LAYERS]
    if unknown:
        raise DRFValidationError({"marks": f"Unknown marking layer: {unknown[0]}."})
    allowed = {MarkAudience.ANY}
    if leads_project:
        allowed.add(MarkAudience.LEADER)
    if is_manager:
        allowed |= {MarkAudience.LEADER, MarkAudience.MANAGER}
    if any(READER_MARK_LAYERS[layer] not in allowed for layer in layers):
        raise PermissionDenied("That marking layer is not yours to download.")
    return layers


def _book_copy_suffix(layers: Sequence[str]) -> str:
    """The filename's word for whose copy this is.

    The choir's copy and the clean book carry the plain name. Any copy with a
    layer meant for one reader or one role says so, because once it is a file
    in a downloads folder nothing else tells it apart from the choir's book.
    """
    if CONDUCTOR_ANNOTATION_LAYER in layers:
        return "_dyrygencka"
    if LEADER_ANNOTATION_LAYER in layers:
        return "_prowadzacy"
    if PERSONAL_ANNOTATION_LAYER in layers:
        return "_moje_oznaczenia"
    return ""


def _marked_pdf(
    raw: bytes, *, cache_key: str, page_map: list[Any], marks: ReaderMarks,
) -> bytes:
    """Return ``raw`` with this reader's own marks drawn on it, memoised the same
    way and for the same reason as the watermark: composing costs a render, and a
    book is opened far more often than it is drawn on."""
    cached = cache.get(cache_key)
    if isinstance(cached, bytes):
        return cached
    composed = apply_markings(raw, page_map, marks.by_source)
    if len(composed) <= _WATERMARK_CACHE_MAX_BYTES:
        cache.set(cache_key, composed, _WATERMARK_CACHE_TTL_SECONDS)
    return composed


def _pdf_bytes_response(data: bytes, *, filename: str) -> FileResponse:
    """Wrap in-memory PDF bytes (e.g. a freshly watermarked score) as an inline
    FileResponse, matching the header shape of the raw-file streaming path."""
    response = FileResponse(io.BytesIO(data), content_type='application/pdf')
    response['Content-Disposition'] = f'inline; filename="{filename}"'
    response['Access-Control-Expose-Headers'] = 'Content-Disposition'
    return response


def _led_by_payload(rehearsal: Rehearsal) -> dict[str, str] | None:
    """`Rehearsal.led_by` as the schedule and the lead sheet state it: explicit
    only, so null still means "the conductor" and no client has to know who
    that is to render the resting case as silence. Reads the select_related
    row — callers prefetch `led_by`."""
    if rehearsal.led_by_id is None or rehearsal.led_by is None:
        return None
    # The bare name: this line says who stands in front of the choir, and the
    # voice they sing when they are not standing there belongs to their seat.
    artist = rehearsal.led_by
    return {
        'artist_id': str(rehearsal.led_by_id),
        'name': f"{artist.first_name} {artist.last_name}".strip(),
    }


def _reader_plan_payload(project: Project, reader: PlanReader | None) -> dict[str, object]:
    """A project's plan as one reader is due at it, for the schedule card.

    ``reader`` is the seat's (``None``: the whole plan, for a project the
    reader runs without a seat). ``plan_start`` is the moment the reader is
    first due somewhere when that is before the call (the departure for a
    traveller, the evening sound check for a singer who joins on site), else
    null: the card states the call alone. The point travels as its word
    (``title``, the manager's own text) and its kind (``kind``, a code the
    client names in the reader's language); the word wins where both are set.
    ``place`` names the point's venue when it is not the event's, as the
    feed's description does: a departure is useless without where it leaves
    from. ``calendar_entry`` is the block the reader's subscribed feed
    reserves, so the card's "Add to calendar" books the same one. Both come
    from ``Project.plan_bounds``; the client derives neither.
    """
    bounds = project.plan_bounds(reader)
    calendar_start, calendar_end = project.calendar_span(bounds)
    plan_start: dict[str, object] | None = None
    if bounds is not None and bounds.opens_before_call:
        first = bounds.first
        plan_start = {
            'at': first.at.isoformat(),
            'day_offset': first.day_offset,
            'title': first.point.label if first.point is not None else '',
            'kind': first.point.kind if first.point is not None else '',
            'place': point_venue_name(first.point, project.location_id),
        }
    return {
        'plan_start': plan_start,
        'calendar_entry': {
            'starts_at': calendar_start.isoformat(),
            'ends_at': calendar_end.isoformat(),
        },
    }


class ResendActivationThrottle(UserRateThrottle):
    """Per-manager cap on re-sending activation invites, under the
    ``resend_activation`` rate. Subclasses ``UserRateThrottle`` so the bucket is
    keyed on the acting manager's id, independent of the coarse project-wide
    ``user`` scope."""

    scope = 'resend_activation'


class ArtistViewSet(viewsets.ModelViewSet):
    """
    Artist Lifecycle & HR Management.
    Read access is public to authenticated users (for roster visibility).
    Write access is restricted to Managers.
    """
    permission_classes = [permissions.IsAuthenticated, IsManagerOrReadOnly]

    def get_queryset(self):
        # Data Partitioning: Managers see everyone, Artists see only themselves;
        # the serializers strip sensitive data either way.
        # select_related user__profile so the avatar thumbnail does not trigger
        # an extra query per artist card.
        #
        # Archived singers stay out of the default LIST because it also feeds the
        # pickers — project invitations, season setup, new message, command
        # palette — where offering an archived person would be wrong. The roster
        # screen alone opts in via ?include_archived=true, which is what keeps
        # restoring somebody reachable at all: without it an archived artist is
        # invisible everywhere and the restore action can never be aimed.
        #
        # Detail routes carry no such risk and must reach archived records
        # regardless: correcting, inspecting or restoring somebody after they were
        # archived is precisely why the row is kept.
        is_manager = user_is_manager(self.request.user)
        opted_in = str(
            self.request.query_params.get('include_archived', '')
        ).lower() in {'1', 'true'}
        include_archived = is_manager and (
            getattr(self, 'action', None) != 'list' or opted_in
        )

        manager = Artist.all_objects if include_archived else Artist.objects
        qs = manager.select_related('user', 'user__profile').all()
        if not is_manager:
            return qs.filter(user=request_user(self.request))
        # "Leads an open project today" — the same predicate the permission
        # gates use, so the badge and the powers agree. Closed projects are
        # excluded here as they are in `led_projects_q`: a leadership that
        # ended with the concert is the dossier's story, not a badge.
        return qs.annotate(
            is_project_leader=Exists(
                RehearsalDelegate.objects
                .filter(live_delegate_q(scope='any'), artist=OuterRef('pk'))
                .exclude(project__status__in=Project.CLOSED_STATUSES)
            ),
            has_push=Exists(
                PushDevice.objects.filter(user=OuterRef('user'), is_active=True)
            ),
        )
    
    def get_serializer_class(self):
        if user_is_manager(self.request.user):
            return ArtistDetailedSerializer
        if self.action in ('me', 'vocal_range'):
            return ArtistMeSerializer
        return ArtistBasicSerializer
    
    def create(self, request, *args, **kwargs) -> Response:
        try:
            dto = ArtistCreateDTO(**client_payload(request.data))
        except ValidationError as e:
            return make_error_response(
                request,
                status_code=status.HTTP_400_BAD_REQUEST,
                error_code="validation_error",
                detail="The submitted data is invalid.",
                validation_errors=format_pydantic_validation_errors(e),
            )

        try:
            artist = ArtistHRService.provision_artist(dto)
            return Response(self.get_serializer(artist).data, status=status.HTTP_201_CREATED)
        except ArtistProvisioningException as e:
            # The only thing provisioning rejects is a duplicate email, so say
            # exactly that — a stable `email_taken` code the client maps to clear
            # copy, plus a field error so the email input lights up inline,
            # instead of the old opaque 409 that read as a generic "conflict".
            logger.info("artist_provision_rejected email_in_use: %s", e)
            return make_error_response(
                request,
                status_code=status.HTTP_409_CONFLICT,
                error_code="email_taken",
                detail=str(e),
                validation_errors={"email": [str(e)]},
            )

    def update(self, request, *args, **kwargs) -> Response:
        """Mirrors DRF's update flow but hands persistence to the service, so an
        e-mail edit cannot land on the roster row alone while the account keeps
        signing in at the old address."""
        partial = kwargs.pop('partial', False)
        artist = self.get_object()
        serializer = self.get_serializer(artist, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)

        updated = ArtistHRService.update_artist(artist, serializer.validated_data)
        return Response(self.get_serializer(updated).data)

    def partial_update(self, request, *args, **kwargs) -> Response:
        kwargs['partial'] = True
        return self.update(request, *args, **kwargs)

    @action(detail=True, methods=['post'], permission_classes=[IsManager])
    def archive(self, request, pk=None) -> Response:
        """Executes a Soft Delete (Archiving) of an Artist."""
        artist = self.get_object()
        ArtistHRService.archive_artist(artist)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['post'], permission_classes=[IsManager])
    def restore(self, request, pk=None) -> Response:
        """Restores a previously archived Artist."""
        try:
            artist = Artist.all_objects.get(pk=pk)
        except Artist.DoesNotExist:
            return Response({"detail": "Archived artist not found."}, status=status.HTTP_404_NOT_FOUND)
            
        ArtistHRService.restore_artist(artist)
        return Response(self.get_serializer(artist).data, status=status.HTTP_200_OK)

    @action(
        detail=True,
        methods=['post'],
        permission_classes=[IsManager],
        throttle_classes=[ResendActivationThrottle],
        url_path='resend-activation',
    )
    def resend_activation(self, request, pk=None) -> Response:
        """Re-sends the account-activation invite to an artist who was invited
        but never activated (e.g. lost the original email). Manager-only. The
        service refuses already-activated accounts, surfacing a stable
        `account_already_active` code the client maps to clear copy."""
        artist = self.get_object()
        ArtistHRService.resend_activation(artist)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=['get'])
    def me(self, request) -> Response:
        artist = Artist.objects.filter(user=request.user).first()
        if not artist:
            return Response(None, status=status.HTTP_204_NO_CONTENT)
        return Response(self.get_serializer(artist).data)

    @action(
        detail=False, methods=['put'], url_path='me/vocal-range',
        permission_classes=[permissions.IsAuthenticated],
    )
    def vocal_range(self, request) -> Response:
        """The singer's own tessitura/extremes self-report — first-person only,
        like the readiness self-report on `ParticipationViewSet`. The class's
        default `IsManagerOrReadOnly` would refuse this PUT to every non-manager,
        so it is overridden here: any authenticated artist may write their own
        row. Answered in the shape `me` answers for the same reader, so the
        client can take either response as the singer's own record. Only
        singing voice types may submit — see `Artist.is_singer`.
        """
        artist = Artist.objects.filter(user=request.user).first()
        if artist is None or not artist.is_singer:
            return Response(
                {"detail": _("Only a singer may submit a vocal range proposal.")},
                status=status.HTTP_403_FORBIDDEN,
            )

        try:
            dto = VocalRangeProposalDTO(**client_payload(request.data))
        except ValidationError as e:
            return Response(
                {"validation_errors": format_pydantic_validation_errors(e)},
                status=status.HTTP_400_BAD_REQUEST,
            )

        updated = VocalRangeService.submit_proposal(artist, dto)
        return Response(self.get_serializer(updated).data)

    @action(detail=False, methods=['get'], permission_classes=[IsManager])
    def duplicates(self, request) -> Response:
        """Roster rows that are probably one human, strongest signal first.

        Candidates, not verdicts — two people can share a name — so this only
        reports; `merge` is where a manager acts on one with both records in
        front of them. The rows themselves come back serialized so the client
        needs no second round trip to show what it is asking about.
        """
        groups = find_duplicate_groups()
        artist_ids = {artist_id for group in groups for artist_id in group.artist_ids}
        by_id = {
            str(artist.pk): artist
            for artist in Artist.objects.filter(pk__in=artist_ids).select_related(
                'user', 'user__profile'
            )
        }
        return Response([
            {
                'signal': group.signal.value,
                'key': group.key,
                'artists': [
                    self.get_serializer(by_id[artist_id]).data
                    for artist_id in group.artist_ids
                    if artist_id in by_id
                ],
            }
            for group in groups
        ])

    @action(detail=True, methods=['post'], permission_classes=[IsManager])
    def merge(self, request, pk=None) -> Response:
        """Folds another roster row into this one, which survives.

        The surviving row is the URL's, so the choice of who keeps the history
        is made by the caller and is visible in the request — this is the one
        roster operation that cannot be undone from the panel.
        """
        primary = self.get_object()
        duplicate_id = request.data.get('duplicate_id')
        if not duplicate_id:
            return make_error_response(
                request,
                status_code=status.HTTP_400_BAD_REQUEST,
                error_code="validation_error",
                detail="The submitted data is invalid.",
                validation_errors={"duplicate_id": ["This field is required."]},
            )

        try:
            duplicate = Artist.objects.get(pk=duplicate_id)
        except (Artist.DoesNotExist, DjangoValidationError, ValueError):
            return Response(
                {"detail": "Duplicate artist not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        report = ArtistHRService.merge_artists(primary, duplicate, actor=request_user(request))
        return Response({
            'artist': self.get_serializer(primary).data,
            'merged': asdict(report),
        })

    @action(detail=True, methods=['get'], permission_classes=[IsManager])
    def dossier(self, request, pk=None) -> Response:
        """Read-only HR dossier: project track record, casting history and
        attendance reliability, aggregated from relational state. Resolves
        against all_objects so an archived artist's history stays reachable."""
        try:
            artist = Artist.all_objects.get(pk=pk)
        except Artist.DoesNotExist:
            return Response({"detail": "Artist not found."}, status=status.HTTP_404_NOT_FOUND)
        return Response(get_artist_dossier(artist))


class ProjectViewSet(viewsets.ModelViewSet):
    """
    Project Orchestration.
    Write operations restricted to Managers. Artists only see projects they are cast in.
    """
    serializer_class = ProjectSerializer
    permission_classes = [permissions.IsAuthenticated, IsManagerOrReadOnly]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['status']

    def get_queryset(self):
        user = request_user(self.request)
        now = timezone.now()
        
        # The podium is `Project.conductor`, never a seat in the cast: a
        # conductor who also holds a Participation is not a singer awaiting an
        # answer (the same rule as the hub's ensemble tile and the report).
        _active_parts = Q(participations__is_deleted=False) & ~Q(
            participations__artist__voice_type=VoiceType.CONDUCTOR
        )
        base_qs = Project.objects.select_related('conductor', 'location').prefetch_related(
            'participations__artist',
            'program_items__piece',
            'day_plan_points',
            # Who leads the project, as a fact on the card. Live rows only, by
            # the same predicate the permission uses; the project's own status
            # is deliberately not part of it (a finished concert was still led
            # by somebody). Every reader gets it — a chorister may know who
            # stands in front of the choir.
            Prefetch(
                'rehearsal_delegates',
                queryset=(
                    RehearsalDelegate.objects
                    .filter(live_delegate_q(scope='any'))
                    .select_related('artist')
                    .order_by('created_at')
                ),
                to_attr='live_leaders',
            ),
        ).annotate(
            rehearsals_total=Count('rehearsals', distinct=True),
            rehearsals_upcoming=Count(
                'rehearsals',
                filter=Q(rehearsals__date_time__gt=now),
                distinct=True
            ),
            # The ensemble on stage, as the hub's index counts it: a declined
            # seat is not part of it (it stays in `cast_declined`).
            cast_total=Count(
                'participations',
                filter=_active_parts & ~Q(participations__status='DEC'),
                distinct=True,
            ),
            cast_confirmed=Count(
                'participations',
                filter=_active_parts & Q(participations__status='CON'),
                distinct=True
            ),
            cast_pending=Count(
                'participations',
                filter=_active_parts & Q(participations__status='INV'),
                distinct=True
            ),
            cast_declined=Count(
                'participations',
                filter=_active_parts & Q(participations__status='DEC'),
                distinct=True
            ),
            pieces_total=Count('program_items', distinct=True),
            crew_total=Count('crew_assignments', distinct=True)
        )

        if user_is_manager(user):
            # Whether the announcement queue is holding anything — a correlated
            # EXISTS rather than a sixth Count join, because this table holds dozens
            # of rows per project and joining it would multiply the intermediate
            # rows every other aggregate above is counted over. Deliberately a
            # boolean: the honest number of *changes* only exists after collapsing,
            # which no annotation can do. The filter mirrors
            # `AnnouncementQueue.pending_for` so the badge and the queue agree.
            return base_qs.annotate(
                has_pending_announcements=Exists(
                    PendingAnnouncement.objects.filter(
                        project=OuterRef('pk'), published_at__isnull=True,
                    )
                )
            )
        return self._reader_scope(base_qs, user)

    @staticmethod
    def _reader_scope(queryset: QuerySet[Project], user: Any) -> QuerySet[Project]:
        """The projects that exist for this reader: every one for a manager.

        The seat decides, not the join: being named in a project is not the
        same as holding a place in it. Dropping off the dashboards is what a
        singer sees; dropping off here is what a bookmark or a stale client
        gets. The subquery also keeps the census annotations of `get_queryset`
        honest — they count the whole cast, and a join to one member would have
        needed `distinct()` to say so.

        A seat is not the only way in, though: whoever runs the project reaches
        it too, cast or not. Every project-scoped door a non-manager can open —
        the binder, the page map, the day sheet — resolves through this scope,
        so widening it here is what lets a stand-in actually take the evening
        instead of meeting a 404 at each of them. Both ids come from subqueries
        rather than joins, so the census annotations stay honest and no
        `distinct()` is needed.

        `any`, not `materials`: this decides whether the project EXISTS for the
        reader, and every capability needs that much. Each door behind it still
        asks for its own scope, so a grant of the roll call alone reaches the
        attendance sheet and not the music.
        """
        if user_is_manager(user):
            return queryset
        return queryset.filter(
            Q(id__in=Participation.live_seats(artist__user=user).values('project_id'))
            | Q(id__in=led_project_ids(user, scope='any'))
        )

    def create(self, request, *args, **kwargs) -> Response:
        try:
            dto = ProjectCreateDTO(**client_payload(request.data))
        except ValidationError as e:
            return Response({"validation_errors": format_pydantic_validation_errors(e)}, status=status.HTTP_400_BAD_REQUEST)
            
        project = ProjectManagementService.create_project_with_creator(user=request.user, dto=dto)
        return Response(self.get_serializer(project).data, status=status.HTTP_201_CREATED)
    
    def update(self, request, *args, **kwargs) -> Response:
        project = self.get_object()
        try:
            dto = ProjectUpdateDTO(**client_payload(request.data))
        except ValidationError as e:
            return Response({"validation_errors": format_pydantic_validation_errors(e)}, status=status.HTTP_400_BAD_REQUEST)
            
        updated_project = ProjectManagementService.update_project(project, dto)
        return Response(self.get_serializer(updated_project).data, status=status.HTTP_200_OK)

    def partial_update(self, request, *args, **kwargs) -> Response:
        return self.update(request, *args, **kwargs)

    @action(
        detail=False, methods=['get'], url_path='day-plan-words',
        permission_classes=[IsManager],
    )
    def day_plan_words(self, request) -> Response:
        """The words producers have given points on earlier plans, each with
        its kind, most used first: the editor offers them after the kinds, so
        a conductor's vocabulary is typed once."""
        return Response(day_plan_words())

    @action(detail=True, methods=['get'])
    def roster(self, request, pk=None) -> Response:
        project = self.get_object()
        participations = Participation.objects.filter(project=project, is_deleted=False).select_related('artist')
        roster_data = [
            {"id": p.artist.id, "name": f"{p.artist.first_name} {p.artist.last_name}", "voice_type": p.artist.get_voice_type_display()}
            for p in participations
        ]
        return Response(roster_data)
    
    @action(detail=True, methods=['get', 'post', 'delete'], url_path='score_pdf',
            permission_classes=[permissions.IsAuthenticated])
    def score_pdf(self, request, pk=None) -> Response | FileResponse:
        """
        Manages the project score PDF.
        GET  — All authenticated users who have access to this project.
               A plain GET is the clean book, which the in-app reader draws
               marks over. ``?marks=`` names the layers composed onto the copy
               served: ``shared`` (for a singer only while the book's
               ``include_markings`` is on), ``personal``, ``leader`` and the
               manager-only ``conductor``. Nothing is written back: the stored
               book is one file, and everything per-recipient happens on the
               way out. A composition that cannot place every planned sheet
               answers 409 ``marks_render_failed`` and caches nothing.
        POST — Managers only. Multipart upload with field name 'score_pdf'.
        DELETE — Managers only. Clears the stored file.
        """
        from django.core.exceptions import ValidationError as DjangoValidationError

        project = self.get_object()

        if request.method == 'GET':
            is_manager = user_is_manager(request.user)
            # Choristers lose access to the concert score once the project is
            # completed or cancelled — the score is the conductor's property and
            # is not retained on personal devices via the app after the event.
            if not is_manager and project.status in _CLOSED_PROJECT_STATUSES:
                return Response(
                    {"detail": "Score access for this project has closed."},
                    status=status.HTTP_403_FORBIDDEN,
                )
            if not project.score_pdf:
                return Response(
                    {"detail": "This project has no score PDF."},
                    status=status.HTTP_404_NOT_FOUND,
                )
            # A book bound before an item turned instrumental still carries
            # that item's pages. Until it is rebuilt it is not the choir's book,
            # and a singer's seat is refused it as it is refused the edition.
            if (
                not is_manager
                and user_is_refused_instrumental(request.user, project.pk)
                and book_binds_instrumental_item(project)
            ):
                return Response(
                    {"detail": "The score book is awaiting a rebuild."},
                    status=status.HTTP_403_FORBIDDEN,
                )
            # Read what was asked for BEFORE anything is recorded: a request that
            # is going to be refused must not leave a distribution stamp or an
            # access-log row behind it.
            leads_project = user_leads_project(
                request.user, project.pk, scope='marks',
            )
            layers = _requested_mark_layers(
                request.query_params.get('marks'),
                is_manager=is_manager,
                leads_project=leads_project,
            )

            # The binder physically contains the licensed editions' pages, so it is
            # watermarked whenever ANY bound edition is protected — protecting the
            # single editions without protecting the book they compose is worthless.
            protected = ScorePackageService.uses_protected_edition(project)
            # `build_version` scopes the audit trail and the copy numbering;
            # `generated_at` identifies the BYTES (see `_binder_bytes_stamp`). The
            # watermark cache is keyed on the latter — see below.
            build_version, generated_at, page_map, include_markings, build_format = (
                ScorePackage.objects.filter(project=project)
                .values_list(
                    'build_version', 'generated_at', 'page_map', 'include_markings',
                    'build_format',
                )
                .first()
            ) or (None, None, [], False, 0)
            # Resolve the layers before looking up a composition.
            layers = servable_layers(
                layers,
                include_markings=include_markings,
                is_manager=is_manager,
                legacy_ink=bool(page_map) and build_format == 1,
            )
            marks = (
                reader_marks_for_book(page_map or [], request.user, layers)
                if layers
                else ReaderMarks(by_source={}, fingerprint="0")
            )
            filename = (
                f"Score_{project.title.replace(' ', '_')}{_book_copy_suffix(layers)}.pdf"
            )
            marks_stamp = _binder_bytes_stamp(generated_at)

            # The copy is produced before anything is recorded: a missing file
            # or marks that cannot be placed must not stamp the book as handed
            # out, nor consume a copy number for a file nobody received.
            # The shared choir composition can stream directly; personal copies
            # and the watermark are produced in memory for this reader.
            file_handle = None
            raw = b""
            try:
                if marks:
                    reader = request.user.pk if marks.per_reader else "any"
                    if layers == ['shared'] and marks_stamp:
                        def compose_choir_copy() -> bytes:
                            with project.score_pdf.open('rb') as source:
                                return apply_markings(source.read(), page_map or [], marks.by_source)

                        file_handle = open_choir_copy(
                            project.pk, marks_stamp, marks.fingerprint, compose_choir_copy,
                        )
                    else:
                        with project.score_pdf.open('rb') as source:
                            raw = source.read()
                        raw = _marked_pdf(
                            raw,
                            cache_key=(
                                f"score_marks:binder:{project.pk}:{marks_stamp}:"
                                f"{reader}:{marks.fingerprint}"
                            ),
                            page_map=page_map or [],
                            marks=marks,
                        )
                else:
                    file_handle = project.score_pdf.open('rb')
            except OSError:
                return Response(
                    {"detail": "Score PDF file not found on the server."},
                    status=status.HTTP_404_NOT_FOUND,
                )
            except CompositionBusy:
                raise PdfRenderUnavailable() from None
            except DocumentRenderDependencyError:
                raise PdfRenderUnavailable() from None
            except MarkingRenderError as exc:
                logger.error(
                    "score_pdf.marks_render_failed project=%s layers=%s reason=%s",
                    project.pk, ",".join(layers), exc,
                )
                return Response(
                    {
                        "detail": _(
                            "The markings could not be placed on this book. "
                            "Download the clean copy, or rebuild the book and try again."
                        ),
                        "code": "marks_render_failed",
                    },
                    status=status.HTTP_409_CONFLICT,
                )

            # A singer downloading the book is the moment it "leaves the building";
            # flag it so the conductor's cockpit warns before a rebuild silently
            # replaces what is already in their folders. Managers previewing it do
            # not count as distribution — nor does whoever is running the evening
            # off it, for the same reason: the book has not reached the choir,
            # and a false flag here is a rebuild warning about nothing. The
            # access log still records them; that is the ledger, this is a state.
            if not is_manager and not leads_project:
                ScorePackageService.mark_distributed(project)
            decision = record_binder_access(
                request.user, project,
                build_version=build_version, protected=protected, is_manager=is_manager,
            )

            if file_handle is not None and not decision.watermark:
                response = FileResponse(
                    file_handle,
                    content_type='application/pdf',
                    filename=filename,
                )
                response['Access-Control-Expose-Headers'] = 'Content-Disposition'
                return response

            if file_handle is not None:
                with file_handle:
                    raw = file_handle.read()

            if not decision.watermark:
                return _pdf_bytes_response(raw, filename=filename)

            # Protected + chorister: stamp the personal watermark before serving.
            footer = build_watermark_footer(
                copy_number=decision.copy_number,
                holder_name=copy_holder_name(request.user),
                context_label=project.title,
                when=timezone.now(),
            )
            # Keyed on when the file was produced, not on the build version: a
            # hand-uploaded replacement keeps the version, so a version-keyed entry
            # would serve the PREVIOUS book — stamped with this reader's name, and
            # looking entirely authoritative — for the rest of the TTL.
            # The composed marks are part of the bytes being stamped, so their
            # fingerprint is part of the identity of the stamped result too.
            cache_key = (
                f"score_wm:binder:{project.pk}:{build_version}:{marks_stamp}:"
                f"{marks.fingerprint}:{request.user.pk}:{decision.copy_number}"
            )
            try:
                stamped = (
                    stamp_pdf(raw, footer)
                    if layers == ['shared'] and marks and marks_stamp
                    else _watermarked_pdf(raw, cache_key=cache_key, footer_text=footer)
                )
            except DocumentRenderDependencyError:
                raise PdfRenderUnavailable() from None
            return _pdf_bytes_response(stamped, filename=filename)

        if not user_is_manager(request.user):
            return Response(
                {"detail": "Manager access required to modify the score PDF."},
                status=status.HTTP_403_FORBIDDEN,
            )

        if request.method == 'DELETE':
            if project.score_pdf:
                project.score_pdf.delete(save=False)
                project.score_pdf = None
                project.save(update_fields=['score_pdf', 'updated_at'])
                # Keep the score-package read model in step with the cleared file.
                ScorePackageService.mark_score_cleared(project)
            return Response(status=status.HTTP_204_NO_CONTENT)

        # POST — upload a new PDF
        if 'score_pdf' not in request.FILES:
            return Response(
                {"error": "A 'score_pdf' file is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        uploaded_file = request.FILES['score_pdf']

        # Run model-level validators (extension + size) before persisting
        score_pdf_field = project._meta.get_field('score_pdf')
        try:
            for validator in score_pdf_field.validators:
                validator(uploaded_file)
        except DjangoValidationError as exc:
            return Response({"error": exc.messages}, status=status.HTTP_400_BAD_REQUEST)

        if project.score_pdf:
            project.score_pdf.delete(save=False)

        project.score_pdf = uploaded_file
        project.save(update_fields=['score_pdf', 'updated_at'])
        # Reconcile the cockpit: this hand-uploaded file is the current book, so the
        # generator's version/staleness must not be shown over it.
        ScorePackageService.mark_manual_upload(project)

        return Response(self.get_serializer(project).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=['get'], url_path='score_marks',
            permission_classes=[permissions.IsAuthenticated])
    def score_marks(self, request, pk=None) -> Response:
        """
        Whether the marks this caller could ask for exist on the stored book, and
        how many of them would actually land. ``?layers=`` names the layers
        (default: the caller's own); asking for a manager-only layer follows the
        same rule as downloading it.

        Every control that offers marked ink is offered on the strength of this
        and nothing else. A hand-uploaded book has no page map, so no mark can be
        placed on it at all; marks that all sit on trimmed-away pages would make
        an identical file. Both must read as "no control" rather than as one that
        quietly does nothing.

        ``layers`` answers the same question for each layer this caller may ask
        for at all, one entry apiece, so a reader's copy selector can offer
        "my pencil", "for the choir" and "for the rehearsal leader" side by side.
        Authorisation comes first: a layer the caller may not download is not
        counted, let alone listed.
        """
        project = self.get_object()
        is_manager = user_is_manager(request.user)
        leads_project = user_leads_project(request.user, project.pk, scope='marks')
        layers = _requested_mark_layers(
            request.query_params.get('layers') or '1',
            is_manager=is_manager,
            leads_project=leads_project,
        )
        empty: dict[str, Any] = {
            "available": False, "count": 0,
            "map_available": False, "legacy_ink": False, "layers": {},
        }
        if not is_manager and project.status in _CLOSED_PROJECT_STATUSES:
            return Response(empty)
        if not project.score_pdf:
            return Response(empty)
        page_map, include_markings, build_format = (
            ScorePackage.objects.filter(project=project)
            .values_list('page_map', 'include_markings', 'build_format')
            .first()
        ) or ([], False, 0)
        page_map = page_map or []
        legacy_ink = bool(page_map) and build_format == 1

        def landed(asked: Sequence[str]) -> int:
            servable = servable_layers(
                asked, include_markings=include_markings,
                is_manager=is_manager, legacy_ink=legacy_ink,
            )
            if not servable:
                return 0
            marks = reader_marks_for_book(page_map, request.user, servable)
            planned = plan_markings(page_map, marks.by_source)
            return sum(len(page_marks) for _, page_marks in planned)

        allowed = {MarkAudience.ANY}
        if leads_project:
            allowed.add(MarkAudience.LEADER)
        if is_manager:
            allowed |= {MarkAudience.LEADER, MarkAudience.MANAGER}
        per_layer = {
            layer: {
                "count": landed([layer]),
                # Whether asking for it changes the copy at all. The choir's
                # layer is withheld from a singer while the switch is off, and
                # from everyone on a book that already has it in its pages.
                "servable": bool(servable_layers(
                    [layer], include_markings=include_markings,
                    is_manager=is_manager, legacy_ink=legacy_ink,
                )),
            }
            for layer, audience in READER_MARK_LAYERS.items()
            if audience in allowed
        } if page_map else {}
        count = landed(layers) if page_map else 0
        return Response({
            "available": count > 0,
            "count": count,
            "map_available": bool(page_map),
            "legacy_ink": legacy_ink,
            "include_markings": include_markings,
            "layers": per_layer,
        })

    def _marks_notifier_project(self) -> Project:
        """The project behind "Powiadom chór", for whoever may press it: a
        manager, or the podium conductor of this one project.

        A plain row behind the same reader scope as `get_queryset`, not its
        annotated queryset: these two endpoints read nothing of the census, and
        the stand asks for them as marks are written."""
        user = request_user(self.request)
        project = get_object_or_404(
            self._reader_scope(Project.objects.all(), user), pk=self.kwargs['pk'],
        )
        self.check_object_permissions(self.request, project)
        if not (user_is_manager(user) or user_holds_podium(user, project)):
            raise PermissionDenied(_("Only the conductor or a manager may tell the choir."))
        return project

    @action(detail=True, methods=['get'], url_path='marks_news',
            permission_classes=[permissions.IsAuthenticated])
    def marks_news(self, request, pk=None) -> Response:
        """
        What "Powiadom chór" would send now: the programme's pieces carrying
        choir marks that said something new since the cast was last told, how
        many people would hear, and when the cooldown ends while it runs.
        """
        project = self._marks_notifier_project()
        return Response(marks_news_payload(read_marks_news(project, request_user(request))))

    @action(detail=True, methods=['post'], url_path='notify_marks',
            permission_classes=[permissions.IsAuthenticated])
    def notify_marks(self, request, pk=None) -> Response:
        """
        Tells the live cast which pieces carry new marks: one notice each, with
        a deep link. 409 when there is nothing to say or nobody to say it to
        (`unreached` names, in `sections`, the voices the marks are for), 429
        while the last notice is too recent, 503 when the notice could not be
        queued (the press may simply be repeated).
        """
        project = self._marks_notifier_project()
        try:
            sent = notify_choir(project, request_user(request))
        except MarksNoticeUndelivered:
            return Response(
                {
                    "detail": _("The choir could not be told just now. Try again in a moment."),
                    "code": "unavailable",
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        except MarksNoticeRefused as refusal:
            if refusal.reason == MarksNoticeRefused.TOO_SOON:
                return Response(
                    {
                        "detail": _("The choir was told a moment ago. Try again in a few minutes."),
                        "code": refusal.reason,
                        "next_allowed_at": (
                            refusal.next_allowed_at.isoformat()
                            if refusal.next_allowed_at else None
                        ),
                    },
                    status=status.HTTP_429_TOO_MANY_REQUESTS,
                )
            if refusal.reason == MarksNoticeRefused.UNREACHED:
                return Response(
                    {
                        "detail": _(
                            "The new marks are only for the sections %(sections)s, and "
                            "nobody in the cast from them can receive this yet."
                        ) % {"sections": ", ".join(refusal.sections)},
                        "code": refusal.reason,
                        "sections": refusal.sections,
                    },
                    status=status.HTTP_409_CONFLICT,
                )
            detail = (
                _("No marks have changed since the choir was last told.")
                if refusal.reason == MarksNoticeRefused.NOTHING_NEW
                else _("Nobody in the cast can receive this yet.")
            )
            return Response(
                {"detail": detail, "code": refusal.reason},
                status=status.HTTP_409_CONFLICT,
            )
        return Response({
            "notified_at": sent.notified_at.isoformat(),
            "recipients": sent.recipients,
            "pieces": sent.pieces,
        })

    @action(detail=True, methods=['get'], url_path='score_map',
            permission_classes=[permissions.IsAuthenticated])
    def score_map(self, request, pk=None) -> Response:
        """
        What each page of the concert book actually is — the bridge that lets the
        binder be read with a pencil in hand.

        The book is a re-typeset object: it trims, scales and re-centres pages
        out of several editions onto A4, and nothing about that transform
        survives in the finished PDF. Markings, though, belong to the EDITION and
        are stored normalized against its page, which is what keeps one mark the
        same mark whether the singer opened the piece on its own or found it in
        the binder. This read model is the only thing that can put the two
        together on screen: page N of the book shows edition E's page P inside
        rectangle B.

        A hand-uploaded book has no map at all (see `mark_manual_upload`), and
        neither does one that has never been generated. Both answer
        ``available: false`` with empty lists — a book without a pencil, which is
        what it was before, rather than an error.

        `stamp` rides along even when there is no map, because it is about the
        FILE and not about the pencil: it is what the reader's device puts on the
        request for the bytes, so that a downloaded book can be recognised on
        disk and a rebuilt one can never be mistaken for it. Map and bytes are
        therefore fetched under one identity — the two can never end up
        describing different builds of the same concert.

        `labels` gives every page its printed folio, so the stand counts pages
        the way the conductor's printed copy does. A book printed without page
        numbers answers with none, and the reader keeps the file's page order.

        `unbound` lists the programme items the book holds no pages for, so the
        stand's programme is the whole running order, with those marked as
        outside the book.
        """
        project = self.get_object()
        is_manager = user_is_manager(request.user)
        empty: dict[str, Any] = {
            "available": False, "pages": [], "items": [], "unbound": [], "labels": [], "stamp": "",
        }
        # Same lifecycle gate as the file itself: once the concert is over the
        # singer's access to the binder closes, and a map of a book they may not
        # open would only describe someone else's property.
        if not is_manager and project.status in _CLOSED_PROJECT_STATUSES:
            return Response(empty)
        if not project.score_pdf:
            return Response(empty)
        # Same gate as the file: a book still binding an item now instrumental
        # is withheld from a singer's seat until it is rebuilt.
        if (
            not is_manager
            and user_is_refused_instrumental(request.user, project.pk)
            and book_binds_instrumental_item(project)
        ):
            return Response(empty)

        page_map, generated_at, is_numbered, has_title_page = (
            ScorePackage.objects.filter(project=project)
            .values_list(
                'page_map', 'generated_at', 'include_page_numbers', 'include_title_page',
            )
            .first()
        ) or ([], None, False, False)
        page_map = page_map or []
        stamp = _binder_bytes_stamp(generated_at)
        frames = book_frames(page_map)
        if not frames:
            return Response({**empty, "stamp": stamp})

        spans = {span["item"]: span for span in book_item_spans(page_map)}
        # Titles come from the live programme, spans from the map: a piece
        # renamed since the build keeps its pages and gains its new name, and a
        # piece dropped from the programme since the build has no row here at
        # all — its pages are still bound, they simply answer to nothing. A
        # programme item with no pages in the book (instrumental, no edition,
        # added since the build) is listed apart, so the stand's programme
        # still reads as the concert's running order.
        program = list(
            ProgramItem.objects
            .filter(project=project)
            .select_related('piece__composer')
            .order_by('order')
        )

        def describe(item: ProgramItem) -> dict[str, Any]:
            return {
                "id": str(item.pk),
                "order": item.order,
                "title": item.piece.title,
                "composer": item.piece.composer.last_name if item.piece.composer else "",
                "is_encore": item.is_encore,
            }

        items = [
            {
                **describe(item),
                "first_page": spans[str(item.pk)]["first_page"],
                "last_page": spans[str(item.pk)]["last_page"],
            }
            for item in program
            if str(item.pk) in spans
        ]
        unbound = [describe(item) for item in program if str(item.pk) not in spans]
        # The map records a folio for every content page whether or not the
        # book prints it; only a numbered book has numbers to speak of.
        labels = book_page_labels(page_map, has_title_page=has_title_page) if is_numbered else []
        return Response(
            {
                "available": True,
                "pages": frames,
                "items": items,
                "unbound": unbound,
                "labels": labels,
                "stamp": stamp,
            },
        )

    @action(detail=True, methods=['get', 'post'], url_path='delegates', permission_classes=[IsManager])
    def delegates(self, request, pk=None) -> Response:
        """
        The project's leaders — who may run its rehearsals besides a manager.
        Manager-only: lending the conductor's markings is his decision, not a
        leader's. The URL keeps the model's name; people read it as
        "Asystent dyrygenta".

        GET  — the live delegations, newest first.
        POST — grant one: `{artist, can_see_leader_marks?, can_take_roll_call?,
               can_open_materials?, can_mark_for_choir?,
               can_manage_led_rehearsals?, expires_at?, note?}`.
               Re-granting to the same
               artist revives and overwrites the existing row rather than
               colliding with the uniqueness constraint — the manager's gesture
               is "this person leads it", not "insert a row".

        `Project.conductor` is not listed here and does not need to be: the
        podium carries these rights on its own.
        """
        project = self.get_object()

        if request.method == 'POST':
            serializer = RehearsalDelegateSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            delegate = RehearsalDelegationService.grant(
                project=project,
                granted_by=request.user,
                **serializer.validated_data,
            )
            return Response(
                RehearsalDelegateSerializer(delegate).data,
                status=status.HTTP_201_CREATED,
            )

        rows = (
            RehearsalDelegate.objects
            .filter(project=project, is_deleted=False)
            .select_related('artist', 'granted_by')
            .order_by('-created_at')
        )
        return Response(RehearsalDelegateSerializer(rows, many=True).data)

    @action(
        detail=True, methods=['get'], url_path='delegates/suggested',
        permission_classes=[IsManager],
    )
    def delegates_suggested(self, request, pk=None) -> Response:
        """
        `{"artist": <id>|null}` — who the add form should pre-select. A
        suggestion the manager confirms with a click, never a grant; see
        `RehearsalDelegationService.suggested_leader`.
        """
        project = self.get_object()
        artist = RehearsalDelegationService.suggested_leader(project)
        return Response({"artist": str(artist.pk) if artist else None})

    # The id segment is spelled as a UUID rather than "anything": DRF registers
    # extra actions in name order, so `delegate_detail` is matched before
    # `delegates_suggested`, and a catch-all here would swallow `/suggested/`
    # with a 405.
    @action(
        detail=True, methods=['patch', 'delete'],
        url_path=r'delegates/(?P<delegate_id>[0-9a-f-]{36})',
        permission_classes=[IsManager],
    )
    def delegate_detail(self, request, pk=None, delegate_id=None) -> Response:
        """
        Narrow a delegation's scope (PATCH) or end it (DELETE).

        Ending it closes the source and nothing more: a score already open on
        somebody's tablet stays open until that client next asks the server,
        and what they have already read they have read. Say so on the screen
        rather than promising a recall the web cannot perform.
        """
        project = self.get_object()
        try:
            delegate = RehearsalDelegate.objects.get(
                pk=delegate_id, project=project, is_deleted=False,
            )
        except (RehearsalDelegate.DoesNotExist, DjangoValidationError, ValueError):
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        if request.method == 'DELETE':
            RehearsalDelegationService.revoke(delegate, revoked_by=request.user)
            return Response(status=status.HTTP_204_NO_CONTENT)

        serializer = RehearsalDelegateSerializer(
            delegate, data=request.data, partial=True,
        )
        serializer.is_valid(raise_exception=True)
        # The artist a delegation is about is its identity, not its content:
        # re-pointing one would silently move a grant from the person the
        # manager named to somebody else, leaving the audit line describing the
        # wrong hand-over. Grant a new one and end this one instead.
        serializer.validated_data.pop('artist', None)
        had_roll_call = delegate.can_take_roll_call
        serializer.save()
        # Taking the register back takes the evenings with it, exactly as a
        # revocation does: an evening announced as hers that she can no longer
        # run is a lie on the timeline, and one the rehearsal form cannot save
        # past. Widening the scope again does not re-announce them — the
        # conductor names an evening on purpose.
        if had_roll_call and not delegate.can_take_roll_call:
            RehearsalDelegationService.release_future_rehearsals(
                project_id=delegate.project_id, artist_id=delegate.artist_id,
            )
        RehearsalDelegationService.log_change(delegate, changed_by=request.user)
        return Response(serializer.data)

    @action(detail=True, methods=['get', 'post'], url_path='score_package', permission_classes=[IsManager])
    def score_package(self, request, pk=None) -> Response:
        """
        Concert score-book generator (conductor cockpit). Manager-only.

        GET  — build state: status, staleness, page count, and per-piece readiness
               (which program pieces still lack a bindable PDF).
        POST — queue an (re)assembly. Optional layout settings in the JSON body
               (`density_mode`, `include_title_page`, `include_toc`,
               `include_page_numbers`, `include_bookmarks`, `normalize_to_a4`).
               The finished PDF is served through the existing `score_pdf` action.
        """
        project = self.get_object()

        if request.method == 'POST':
            config_patch = request.data if isinstance(request.data, dict) else {}
            ScorePackageService.request_generation(project, config_patch)
            return Response(
                ScorePackageService.compute_state(project),
                status=status.HTTP_202_ACCEPTED,
            )

        return Response(ScorePackageService.compute_state(project))

    @action(detail=True, methods=['patch'], url_path='score_package/config', permission_classes=[IsManager])
    def score_package_config(self, request, pk=None) -> Response:
        """
        Persist the global layout settings (density, card content, structure, A4,
        translation language) without queuing a build, and return the recomputed
        cockpit state. Manager-only.
        """
        project = self.get_object()
        patch = request.data if isinstance(request.data, dict) else {}
        return Response(ScorePackageService.update_config(project, patch))

    @action(detail=True, methods=['patch'], url_path='score_package/item', permission_classes=[IsManager])
    def score_package_item(self, request, pk=None) -> Response:
        """
        Persist one program item's build-cockpit overrides (edition, page-range
        trim, card elements + per-item text/note overrides) and return the
        recomputed cockpit state. Manager-only.

        Body: ``{"item_id": "<uuid>", ...overrides}``.
        """
        project = self.get_object()
        body = request.data if isinstance(request.data, dict) else {}
        item_id = body.get('item_id')
        if not item_id:
            return Response({"detail": "item_id jest wymagane."}, status=status.HTTP_400_BAD_REQUEST)
        patch = {k: v for k, v in body.items() if k != 'item_id'}
        try:
            state = ScorePackageService.update_item(project, str(item_id), patch)
        except ScorePackageItemError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(state)

    @action(detail=True, methods=['get'], url_path='score_package/preview', permission_classes=[IsManager])
    def score_package_preview(self, request, pk=None) -> Response | FileResponse:
        """
        Live card preview for the build cockpit: render one program item's
        frontispiece/placeholder card to a PDF and stream it inline. Manager-only.

        Query: ``?item=<uuid>``.
        """
        project = self.get_object()
        item_id = request.query_params.get('item')
        if not item_id:
            return Response({"detail": "item jest wymagane."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            pdf_bytes = ScorePackageService.render_item_preview(project, str(item_id))
        except ScorePackageItemError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_404_NOT_FOUND)
        except DocumentRenderDependencyError as exc:
            raise PdfRenderUnavailable() from exc
        buffer = io.BytesIO(pdf_bytes)
        buffer.seek(0)
        response = FileResponse(buffer, content_type='application/pdf')
        response['Content-Disposition'] = 'inline; filename="card_preview.pdf"'
        response['Access-Control-Expose-Headers'] = 'Content-Disposition'
        return response

    @action(detail=True, methods=['get'], url_path='score_package/thumbnails', permission_classes=[IsManager])
    def score_package_thumbnails(self, request, pk=None) -> Response:
        """
        Page thumbnails for a program item's resolved edition, powering the build
        cockpit's visual page-range trimming. Manager-only; the edition is resolved
        server-side from the item, so a client cannot request a foreign score's
        pages. Always 200: an empty strip means no readable edition, ``available``
        ``False`` means the host has no rasteriser (the cockpit keeps manual entry).

        Query: ``?item=<uuid>``.
        """
        project = self.get_object()
        item_id = request.query_params.get('item')
        if not item_id:
            return Response({"detail": "item jest wymagane."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            manifest = ScorePackageService.thumbnails_for_item(project, str(item_id))
        except ScorePackageItemError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_404_NOT_FOUND)
        return Response(manifest)

    @action(detail=True, methods=['get', 'post'], url_path='publish', permission_classes=[IsManager])
    def publish(self, request, pk=None) -> Response:
        """
        Publication of a project — its own endpoint rather than a status PATCH,
        because it has a side effect the conductor must see first: it is the
        moment the whole cast learns the concert exists.

        GET returns the preview (who would be written to, what is still missing).
        POST takes the project from DRAFT to ACTIVE and dispatches one full
        invitation per artist still awaiting an answer. Manager-only: publishing
        speaks to the whole ensemble, and `Project.conductor` is an Artist link,
        not a permission.
        """
        project = self.get_object()
        if request.method == 'GET':
            return Response(ProjectPublicationService.preview(project))

        published = ProjectPublicationService.publish(project)
        return Response(self.get_serializer(published).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=['get', 'post', 'delete'], url_path='announcements',
            permission_classes=[IsManager])
    def announcements(self, request, pk=None) -> Response:
        """
        The project's announcement queue — what the cast has not been told yet.

        On a live project a save changes the data at once but only accrues here,
        so a run of edits reaches the choir as one considered message instead of
        one alarm per keystroke.

        GET returns what publishing would send, after collapsing (a value moved
        and moved back is already gone by this point) and after the per-recipient
        fold — `message_count` is how many messages actually leave, which is the
        number worth putting on a confirm button. It answers for a *selection*:
        `?exclude=<row id>,<row id>` holds those lines back and `?with_note=1`
        applies the note's fold, so the review sheet's counts follow the boxes the
        conductor has unticked. Only the note's presence changes the arithmetic,
        which is why the flag carries no text.

        POST sends it and consumes the rows it sent, optionally carrying a `note`
        in the conductor's own words and an `exclude` list of rows to leave pending.
        DELETE abandons the queue — the saved data stands either way; only the
        announcement is dropped.
        """
        project = self.get_object()

        if request.method == 'GET':
            raw_exclude = request.query_params.get('exclude', '')
            return Response(AnnouncementQueue.preview(
                project,
                has_note=request.query_params.get('with_note', '') in ('1', 'true', 'True'),
                exclude=[value for value in raw_exclude.split(',') if value],
            ))

        if request.method == 'DELETE':
            return Response({"discarded": AnnouncementQueue.discard(project)})

        serializer = AnnouncementPublishSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(
            AnnouncementQueue.publish(
                project,
                note=serializer.validated_data.get('note', ''),
                exclude=[str(value) for value in serializer.validated_data.get('exclude', [])],
            ),
            status=status.HTTP_200_OK,
        )

    @staticmethod
    def _call_sheet_querysets(project: Project):
        """Shared, fully-prefetched querysets feeding the concert-day sheet.
        Used by both the production export and the personalized day sheet."""
        participations = (
            Participation.objects
            .filter(project=project, is_deleted=False)
            .select_related('artist')
            .order_by('artist__last_name')
        )
        crew = CrewAssignment.objects.filter(project=project).select_related('collaborator')
        program = (
            ProgramItem.objects
            .filter(project=project)
            .select_related('piece', 'piece__composer')
            .prefetch_related(
                Prefetch(
                    'piece__tracks',
                    # No order_by: alphabetical on the code files Alto before
                    # Soprano. Track's own Meta ordering is score order.
                    queryset=Track.objects.filter(is_deleted=False),
                    to_attr='prefetched_tracks',
                ),
                Prefetch(
                    'piece__voice_requirements',
                    queryset=PieceVoiceRequirement.objects.filter(is_deleted=False).order_by('voice_line'),
                    to_attr='prefetched_voice_requirements',
                ),
                Prefetch(
                    'piece__editions',
                    queryset=ScoreEdition.objects.filter(is_deleted=False).order_by('-is_default', '-created_at'),
                    to_attr='prefetched_editions',
                ),
                Prefetch(
                    'piece__recordings',
                    queryset=Recording.objects.filter(is_deleted=False).order_by('-is_featured', 'source'),
                    to_attr='prefetched_recordings',
                ),
            )
            .order_by('order')
        )
        rehearsals = (
            Rehearsal.objects
            .filter(project=project, is_deleted=False)
            .select_related('location')
            .prefetch_related('invited_participations__artist')
            .order_by('date_time')
        )
        castings = (
            ProjectPieceCasting.objects
            .filter(participation__project=project, participation__is_deleted=False)
            .select_related('piece', 'participation__artist')
            .order_by('piece__title', 'voice_line', 'participation__artist__last_name')
        )
        return participations, crew, program, rehearsals, castings

    def _render_call_sheet(
        self,
        request,
        project: Project,
        audience: Audience,
        recipient: Participation | None,
        filename_stub: str,
        kind: DocumentKind,
    ) -> FileResponse | Response:
        """Renders the sheet for a resolved kind and audience, degrading
        gracefully if the PDF engine's native libraries are unavailable
        (rather than 500).

        The sheet is set in its *reader's* language, which the generator
        resolves from the recipient. What only this layer knows is who asked, so
        that is what it passes: it decides the language of the two sheets with
        no named reader (the report and the stage manager's day card). The
        request's own active language is deliberately not used — `Accept-Language`
        follows the panel's UI, not the person the document is for.
        """
        participations, crew, program, rehearsals, castings = self._call_sheet_querysets(project)
        requester_profile = getattr(request_user(request), 'profile', None)
        try:
            pdf_bytes = DocumentGenerator.generate_call_sheet_pdf(
                project,
                participations,
                crew,
                program,
                rehearsals,
                castings,
                audience=audience,
                recipient=recipient,
                base_url=request.build_absolute_uri('/'),
                kind=kind,
                requester_language=getattr(requester_profile, 'language', None),
            )
        except DocumentRenderDependencyError:
            logger.exception("Call sheet render failed: WeasyPrint native dependencies missing")
            return Response(
                {"detail": _("Generator PDF jest chwilowo niedostępny. Spróbuj ponownie za chwilę.")},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        buffer = io.BytesIO(pdf_bytes)
        buffer.seek(0)
        safe_title = project.title.replace(' ', '_')
        response = FileResponse(
            buffer,
            as_attachment=True,
            filename=f"{filename_stub}_{safe_title}.pdf",
            content_type='application/pdf',
        )
        response['Access-Control-Expose-Headers'] = 'Content-Disposition'
        return response

    @action(detail=True, methods=['get'], permission_classes=[IsManager])
    def export_call_sheet(self, request, pk=None) -> FileResponse | Response:
        """Production report — managers only. Opens on the blocker list, then
        coverage, the full rehearsal plan including what has passed, casting,
        the roster with statuses and the operational contact directory.

        The URL keeps its historic name so existing links and the frontend menu
        entry do not break; what it produces is the report half of the split.
        """
        project = self.get_object()
        return self._render_call_sheet(
            request, project, Audience.PRODUCTION, recipient=None,
            filename_stub="Raport", kind=DocumentKind.PRODUCTION_REPORT,
        )

    @staticmethod
    def _resolve_day_sheet_audience(
        project: Project,
        user,
    ) -> tuple[Audience | None, Participation | None]:
        """Maps the requesting user to the day sheet they're entitled to:
        the maestro gets the conductor sheet, a cast singer gets their own
        personalized sheet, everyone else is denied (managers use the full
        production export instead)."""
        if project.conductor_id and project.conductor and project.conductor.user_id == user.id:
            return Audience.CONDUCTOR, None
        recipient = (
            # `live_seats`, like every other chorister-facing door: the seat
            # exists, it was not declined, and the project is one the cast may
            # see at all. Hand-rolling the first two conditions here left the
            # third out, so a singer cast into an unpublished draft could still
            # fetch its day card. The conductor's branch above keeps drafts on
            # purpose — they are the one assembling them.
            Participation.live_seats(project=project, artist__user=user)
            # The profile comes along because the sheet is set in the singer's
            # own language, which is stored on it.
            .select_related('artist', 'artist__user__profile')
            .first()
        )
        if recipient is not None:
            return Audience.CHORISTER, recipient
        return None, None

    @action(
        detail=True,
        methods=['get'],
        url_path='export_day_sheet',
        permission_classes=[permissions.IsAuthenticated],
    )
    def export_day_sheet(self, request, pk=None) -> FileResponse | Response:
        """Personalized concert-day sheet for the people performing it.

        Unlike the manager-only production export, this is scoped to the
        recipient: a cast singer receives their own sheet (their voice, casting
        and pitch duties; no private contact directory), and the project's
        conductor receives the music-forward maestro sheet. Not tied to
        ``get_queryset`` on purpose — a conductor who isn't a participant would
        otherwise be invisible to the project scope.
        """
        project = get_object_or_404(
            # The maestro's sheet is set in the maestro's language, which lives
            # on his profile — two levels past the conductor row.
            Project.objects.select_related(
                'conductor', 'conductor__user__profile', 'location'
            ),
            pk=pk,
        )
        user = request_user(request)
        # A manager may ask for the day card in its production shape — the same
        # document the stage manager runs the day from, rather than the report.
        # Anyone else asking for it falls through to their own entitlement.
        if request.query_params.get('audience') == Audience.PRODUCTION.value and IsManager().has_permission(request, self):
            return self._render_call_sheet(
                request, project, Audience.PRODUCTION, recipient=None,
                filename_stub="Karta", kind=DocumentKind.DAY_CARD,
            )
        audience, recipient = self._resolve_day_sheet_audience(project, user)
        if audience is None:
            raise PermissionDenied(
                _("Nie masz dostępu do karty tego wydarzenia.")
            )
        return self._render_call_sheet(
            request, project, audience, recipient,
            filename_stub="Karta", kind=DocumentKind.DAY_CARD,
        )

    @action(detail=True, methods=['get'], permission_classes=[IsManager])
    def export_zaiks(self, request, pk=None) -> StreamingHttpResponse:
        project = self.get_object()
        program = ProgramItem.objects.filter(project=project).select_related('piece').order_by('order')
        response = StreamingHttpResponse(DocumentGenerator.generate_zaiks_csv_iterator(program), content_type='text/csv; charset=utf-8-sig')
        response['Content-Disposition'] = f'attachment; filename="ZAiKS_{project.title.replace(" ", "_")}.csv"'
        response['Access-Control-Expose-Headers'] = 'Content-Disposition'
        return response

    @action(detail=True, methods=['get'], permission_classes=[IsManager])
    def export_dtp(self, request, pk=None) -> HttpResponse:
        project = self.get_object()
        # Ordered in Python, not in SQL: the printed cast reads in the order the
        # conductor arranged each section, which no ORDER BY expresses — see
        # [roster.cast_order]. The generator groups by voice and keeps what it is
        # given.
        participations = sorted(
            Participation.objects
            .filter(project=project, is_deleted=False)
            .select_related('artist'),
            key=participation_sort_key,
        )
        content = DocumentGenerator.generate_dtp_export_text(project, participations)
        response = HttpResponse(content, content_type='text/plain; charset=utf-8')
        response['Content-Disposition'] = f'attachment; filename="Sklad_DTP_{project.title.replace(" ", "_")}.txt"'
        response['Access-Control-Expose-Headers'] = 'Content-Disposition'
        return response


class ParticipationViewSet(viewsets.ModelViewSet):
    permission_classes = [permissions.IsAuthenticated, IsManagerOrReadOnly]
    serializer_class = ParticipationSerializer
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['project', 'artist', 'status']

    def get_queryset(self):
        user = request_user(self.request)
        qs = Participation.objects.select_related('artist__user', 'artist', 'project').all()
        return qs if user_is_manager(user) else qs.filter(artist__user=user)

    def create(self, request, *args, **kwargs) -> Response:
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        participation = ProjectManagementService.create_or_restore_participation(serializer.validated_data)
        return Response(self.get_serializer(participation).data, status=status.HTTP_201_CREATED)

    def perform_update(self, serializer) -> None:
        # Routed through the service because one of these edits is not a field
        # write: moving a seat back to INVITED re-asks the singer, and on a live
        # project that has to carry an invitation with it.
        ParticipationService.update_by_manager(
            serializer.instance, serializer.validated_data
        )

    def perform_destroy(self, instance) -> None:
        ProjectManagementService.delete_participation(instance)

    @action(detail=False, methods=['put'], url_path='order', permission_classes=[IsManager])
    def order(self, request) -> Response:
        """One voice section, in the order the conductor just gave it.

        Separate from the PATCH above because it is a different kind of edit:
        that one re-asks a singer about their engagement, this one only decides
        who is read before whom. It writes the whole section in one transaction
        and tells nobody — a name that moved up one place is not news.
        """
        try:
            dto = CastOrderDTO(**client_payload(request.data))
        except ValidationError as e:
            return make_error_response(
                request,
                status_code=status.HTTP_400_BAD_REQUEST,
                error_code="validation_error",
                detail="The submitted data is invalid.",
                validation_errors=format_pydantic_validation_errors(e),
            )

        project = get_object_or_404(Project, pk=dto.project)
        ordered = ProjectManagementService.reorder_cast(project, dto.order)
        return Response(
            self.get_serializer(ordered, many=True).data, status=status.HTTP_200_OK
        )

    @action(detail=False, methods=['get'], url_path='materials-dashboard')
    def materials_dashboard(self, request) -> Response:
        """
        Read-only materials tree for the authenticated user.
        Returns the full project → program → piece hierarchy for every project
        the user sings in (their participations, with personalised castings and
        readiness) *and* every project they conduct (full cast, no self-report),
        each resolved in a fixed number of SQL queries via pre-fetched to_attr
        lists. Both slices share the row shape; conductor rows carry
        `is_conducting: true` and a null participation.

        A manager may ask for a member's tree with ``?artist=<id>`` — the same
        rows that member is served, minus their practice readiness, which they
        were promised nobody else can see.
        """
        target = resolve_preview_target(request)
        readiness_visible = not target.is_preview
        ctx = {
            'request': request,
            'readiness_visible': readiness_visible,
            # Who the tree is ABOUT, which under ``?artist=`` is not who is
            # asking. Both lead flags are claims about that person.
            'viewer_user_id': target.user.id,
            # Whether the seatless rows below reached this person by running the
            # choir rather than by being handed one programme. Asked of the
            # preview target, like every other claim here: previewing a member
            # must not stamp the manager's own standing onto their songbook.
            'viewer_is_manager': user_is_manager(target.user),
            # `any`, because this flag answers "do they run this programme" and
            # a delegation that only hands over the roll call still does. Which
            # projects have MUSIC here is a different question, decided by
            # `get_led_materials_projects` on the `materials` scope.
            'led_project_ids': {
                str(pid) for pid in led_project_ids(target.user, scope='any')
            },
            # The door that opens MUSIC, for the one place the songbook is
            # stricter than the download gate: an instrumental item is withheld
            # from a singer's seat, but not from a singer who also runs the
            # evening — the download view already lets them through.
            'materials_led_project_ids': {
                str(pid) for pid in led_project_ids(target.user, scope='materials')
            },
            # Bound books that still carry an item now instrumental, which a
            # refused reader is not offered until the conductor rebuilds.
            'withheld_book_project_ids': {
                str(pid) for pid in books_binding_instrumental_items(
                    Participation.live_seats(artist__user=target.user)
                    .values_list('project_id', flat=True)
                )
            },
            # Per PIECE, not per project, because that is the shape of the
            # server rule: `AnnotationViewSet._assert_can_write` opens 'shared'
            # on an edition by its piece, so a piece programmed in two projects
            # is writable wherever it is opened once one grant carries the
            # scope. The stand reads this to arm its choir pill.
            'choir_marks_piece_ids': set(
                led_piece_ids(target.user, scope='choir_marks')
            ),
            # The same, for the desk shared with the conductor ('leader'),
            # which the `marks` scope opens.
            'leader_marks_piece_ids': set(
                led_piece_ids(target.user, scope='marks')
            ),
        }
        sung = ParticipationMaterialsSerializer(
            get_artist_materials_queryset(
                target.user, include_readiness=readiness_visible
            ),
            many=True,
            context=ctx,
        ).data
        led = LedProjectMaterialsSerializer(
            get_led_materials_projects(target.user),
            many=True,
            context=ctx,
        ).data
        return Response([*sung, *led])

    @action(detail=False, methods=['get'], url_path='schedule-dashboard')
    def schedule_dashboard(self, request) -> Response:
        """
        Pre-joined personal schedule for the authenticated artist: the projects
        they are cast in and the rehearsals they are invited to, each carrying
        their own participation id and (for rehearsals) their attendance. The
        server owns the join so the client never re-joins four collections.
        Returns a flat, discriminated list of {type: PROJECT|REHEARSAL, ...}.

        A manager may ask for a member's timeline with ``?artist=<id>``.
        """
        target = resolve_preview_target(request)
        target_user = target.user
        schedule = get_artist_schedule(target_user)
        participation_by_project = schedule.participation_by_project
        # The day plan is served as the person whose timeline this is reads it,
        # so a manager's preview of a singer leaves the crew's points out.
        ctx = {'request': request, 'day_plan_reader': target_user}
        # Which of these evenings this person is expected to RUN — the only thing
        # that puts a roll call in a singer's hands. A separate scope from the
        # one that put the project on their timeline: a delegation can open the
        # music without handing over the attendance record.
        roll_call_project_ids = {
            str(pid) for pid in led_project_ids(target_user, scope='roll_call')
        }
        # `user_may_plan` for the whole list in two set lookups: the card's one
        # door to the lead sheet must say when the plan editor is behind it,
        # or an assistant with the planning grant reads "check attendance" and
        # never opens it.
        plan_project_ids = {
            str(pid) for pid in led_project_ids(target_user, scope='manage_rehearsals')
        }
        # Who this reader IS on the roster, for "who stands in front" — a
        # different question from `i_lead` above: a leader of the project may
        # take the roll of an evening the conductor announced for himself, and
        # the conductor's own timeline must not badge an evening handed to her.
        my_artist_id = (
            Artist.objects.filter(user=target_user, is_deleted=False)
            .values_list('id', flat=True)
            .first()
        )

        project_objs = list(schedule.projects)
        items: list[dict] = []
        for proj_obj, project in zip(
            project_objs,
            ProjectSerializer(project_objs, many=True, context=ctx).data,
            strict=True,
        ):
            # Read from this reader's own seat, so a preview shows the member's
            # plan as the member sees it; the whole plan without a seat.
            # The seat itself travels too, so the day page mutes the points
            # called for others (DP5); null without a seat: the whole plan.
            reader = schedule.plan_reader_by_project.get(str(proj_obj.id))
            items.append({
                'type': 'PROJECT',
                'participation_id': participation_by_project.get(str(proj_obj.id)),
                'plan_reader': (
                    {
                        'travels': reader.travels,
                        'section_letters': reader.section_letters,
                        'soloist': reader.soloist,
                        'plays': reader.plays,
                    }
                    if reader is not None
                    else None
                ),
                **_reader_plan_payload(proj_obj, reader),
                'project': project,
            })

        rehearsal_objs = list(schedule.rehearsals)
        # The plan read through this person's seat, for the whole list at
        # once: "Twoja część 19:00-21:00" sits on the collapsed card. A
        # preview reads the member's plans, drafts withheld as they are from
        # the member.
        rehearsal_data = RehearsalSerializer(
            rehearsal_objs,
            many=True,
            context={
                **ctx,
                'plan_readings': plan_readings_for_user(target_user, rehearsal_objs),
                'plan_drafts_visible': (
                    not target.is_preview and user_is_manager(request_user(request))
                ),
            },
        ).data
        for reh_obj, rehearsal in zip(rehearsal_objs, rehearsal_data, strict=True):
            my_attendances = getattr(reh_obj, 'my_attendances', None) or []
            mine = my_attendances[0] if my_attendances else None
            standing_in_front_id = reh_obj.led_by_id or reh_obj.project.conductor_id
            items.append({
                'type': 'REHEARSAL',
                'participation_id': participation_by_project.get(str(reh_obj.project_id)),
                'project_title': reh_obj.project.title,
                'i_lead': str(reh_obj.project_id) in roll_call_project_ids,
                'led_by': _led_by_payload(reh_obj),
                'i_stand_in_front': (
                    my_artist_id is not None and standing_in_front_id == my_artist_id
                ),
                'i_plan': (
                    str(reh_obj.project_id) in plan_project_ids
                    and my_artist_id is not None
                    and my_artist_id in (reh_obj.led_by_id, reh_obj.project.conductor_id)
                ),
                'my_attendance': (
                    {
                        'id': str(mine.id),
                        'status': mine.status,
                        'excuse_note': mine.excuse_note,
                    }
                    if mine
                    else None
                ),
                'rehearsal': rehearsal,
            })

        return Response(items)

    @action(detail=True, methods=['put'], url_path='readiness', permission_classes=[permissions.IsAuthenticated])
    def readiness(self, request, pk=None) -> Response:
        """
        Artist self-report: upserts practice readiness for one piece of this
        participation.

        Strictly first-person — a manager is refused on somebody else's seat
        just like anyone else. Practice readiness is the singer's own working
        note, so nobody else may assert what a singer knows.
        """
        participation = self.get_object()

        if participation.artist.user_id != request.user.id:
            return Response(
                {"detail": "You do not have permission to modify readiness for this participation."},
                status=status.HTTP_403_FORBIDDEN,
            )

        try:
            dto = PieceReadinessUpdateDTO(**client_payload(request.data))
        except ValidationError as e:
            return Response({"validation_errors": format_pydantic_validation_errors(e)}, status=status.HTTP_400_BAD_REQUEST)

        entry = PieceReadinessService.upsert_readiness(participation, dto)
        return Response(
            {"piece": str(entry.piece_id), "status": entry.status, "updated_at": entry.updated_at},
            status=status.HTTP_200_OK,
        )

    @action(detail=True, methods=['patch'], url_path='status', permission_classes=[permissions.IsAuthenticated])
    def update_status(self, request, pk=None) -> Response:
        """
        Endpoint for artists to update their own participation status (e.g., Accept/Decline invitation).
        Managers can update any status.
        """
        participation = self.get_object()
        
        if not user_is_manager(request.user) and participation.artist.user_id != request.user.id:
            return Response(
                {"detail": "You do not have permission to modify this participation status."}, 
                status=status.HTTP_403_FORBIDDEN
            )

        try:
            dto = ParticipationStatusUpdateDTO(**client_payload(request.data))
        except ValidationError as e:
            return Response({"validation_errors": format_pydantic_validation_errors(e)}, status=status.HTTP_400_BAD_REQUEST)

        updated_participation = ParticipationService.update_status_by_artist(participation, dto.status)

        return Response(self.get_serializer(updated_participation).data, status=status.HTTP_200_OK)

# Every attendance payload is whitelisted rather than splatted: the caller must
# not be able to name `requesting_user_id` or `is_manager`, which the view alone
# decides. On the row endpoints the whitelist also holds the row's *identity*
# (`rehearsal`, `participation`) out of an edit — see `update` below.
#
# The cost is that a misspelled field is dropped here instead of refused by the
# DTO's `extra="forbid"`. Worth it only where the view supplies arguments of its
# own — everywhere else `client_payload` passes the whole body through and the
# DTO keeps the last word.
_ATTENDANCE_RECORD_FIELDS = frozenset(
    {'rehearsal', 'participation', 'status', 'minutes_late', 'excuse_note'}
)
_ATTENDANCE_ROW_FIELDS = frozenset({'status', 'minutes_late', 'excuse_note'})
_ATTENDANCE_RANGE_FIELDS = frozenset({'artist', 'starts_at', 'ends_at', 'status', 'excuse_note'})
_ATTENDANCE_WINDOW_FIELDS = frozenset({'artist', 'starts_at', 'ends_at'})


class AttendanceViewSet(viewsets.ModelViewSet):
    serializer_class = AttendanceSerializer
    permission_classes = [permissions.IsAuthenticated]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['rehearsal', 'participation', 'rehearsal__project', 'participation__artist']

    def _can_take_roll_call(self, rehearsal_id: uuid.UUID | str | None) -> bool:
        """Whether the caller may write the CHOIR's record for this evening,
        rather than only their own report of it.

        Takes the id rather than the row because the two callers hold different
        things — a payload on the way in, a loaded row on the way to an edit —
        and one question must not be asked two ways. An unknown id answers False
        and the service's own lookup produces the 400.
        """
        if user_is_manager(self.request.user):
            return True
        if rehearsal_id is None:
            return False
        try:
            return Rehearsal.objects.filter(
                led_projects_q(
                    request_user(self.request),
                    scope='roll_call',
                    prefix='project__',
                ),
                pk=rehearsal_id,
            ).exists()
        except (DjangoValidationError, ValueError, TypeError):
            # A malformed id is not an authority question; let the DTO say so.
            return False

    def get_queryset(self):
        qs = Attendance.objects.select_related('rehearsal', 'rehearsal__project', 'participation', 'participation__artist', 'participation__artist__user')
        user = request_user(self.request)
        if user_is_manager(self.request.user):
            return qs
        # Own rows always; everybody's rows for the rehearsals of a project this
        # user runs. Somebody has to be able to read the sheet they are about to
        # fill in, and a stand-in seeing one name on it — theirs — could not take
        # a roll call at all. `.distinct()` because the lead branch traverses a
        # multi-valued relation.
        return qs.filter(
            Q(participation__artist__user=user)
            | led_projects_q(user, scope='roll_call', prefix='rehearsal__project__')
        ).distinct()

    def _window_closed_response(self, request) -> Response:
        """One refusal, whichever door the singer came through.

        A coded 403 rather than a plain message: a 403 with no code renders as
        "you do not have access", which is not the reason — the row is not out of
        bounds, the evening is over. The code carries curated copy on the client,
        in the reader's own language.
        """
        return make_error_response(
            request,
            status_code=status.HTTP_403_FORBIDDEN,
            error_code=SELF_REPORT_CLOSED_CODE,
            detail=str(SELF_REPORT_CLOSED_MESSAGE),
        )

    def _refuse_closed_row(self, request, attendance: Attendance) -> Response | None:
        """The 403 for a singer reaching for a rehearsal that has already been held.

        The queryset above answers *whose* row this is; this answers *when* they
        may still touch it. Whoever takes the roll call is never refused —
        correcting the record after the evening is exactly that job, and a
        stand-in tidying up the morning after is doing it, not rewriting their
        own history.
        """
        if self._can_take_roll_call(attendance.rehearsal_id):
            return None
        if is_open_to_self_report(attendance.rehearsal):
            return None
        return self._window_closed_response(request)

    def create(self, request, *args, **kwargs) -> Response:
        payload = client_payload(request.data, only=_ATTENDANCE_RECORD_FIELDS)
        try:
            dto = AttendanceRecordDTO(
                requesting_user_id=request.user.id,
                can_take_roll_call=self._can_take_roll_call(payload.get('rehearsal')),
                is_manager=user_is_manager(request.user),
                **payload,
            )
        except ValidationError as e:
            return Response({"validation_errors": format_pydantic_validation_errors(e)}, status=status.HTTP_400_BAD_REQUEST)
        try:
            attendance = RehearsalOperationsService.record_attendance(dto)
            return Response(self.get_serializer(attendance).data, status=status.HTTP_201_CREATED)
        except SelfReportWindowClosedException:
            # The service owns the rule; the view only decides how a refusal of
            # *this* kind reads on the wire. Same answer as an edit's.
            return self._window_closed_response(request)
        except AttendanceValidationException as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)

    def update(self, request, *args, **kwargs) -> Response:
        """
        Edit what a row *says*, never who it is about.

        `rehearsal` and `participation` are the row's identity and are dropped
        from the payload: the queryset scopes a singer to rows of their own, so a
        writable `participation` would let them re-point one of those at a
        colleague and file an attendance in someone else's name. Both clients
        already re-send the values they read, so nothing legitimate is lost —
        which is also why PUT is served with the same partial semantics as PATCH
        rather than failing on two fields it is not allowed to set.
        """
        attendance = self.get_object()
        refusal = self._refuse_closed_row(request, attendance)
        if refusal is not None:
            return refusal

        serializer = self.get_serializer(
            attendance,
            data=client_payload(request.data, only=_ATTENDANCE_ROW_FIELDS),
            partial=True,
        )
        serializer.is_valid(raise_exception=True)
        # A row set by hand is no longer the bulk fill's.
        serializer.save(filled_in_bulk=False)
        return Response(serializer.data, status=status.HTTP_200_OK)

    def destroy(self, request, *args, **kwargs) -> Response:
        refusal = self._refuse_closed_row(request, self.get_object())
        if refusal is not None:
            return refusal
        return super().destroy(request, *args, **kwargs)

    @action(detail=False, methods=['post'], url_path='range')
    def report_range(self, request) -> Response:
        """
        One absence over a span of days: an upsert of one row per rehearsal the
        artist takes part in inside the window, all carrying the same note.

        Self-scoped like every other attendance write — a singer may only speak
        for themselves unless they are a manager, and only about rehearsals that
        have not been held yet. The window is wall-clock and inclusive; `updated`
        is the authoritative count of rows the range reached, which is the number
        the client previewed before sending.
        """
        try:
            dto = AttendanceRangeDTO(
                requesting_user_id=request.user.id,
                is_manager=user_is_manager(request.user),
                **client_payload(request.data, only=_ATTENDANCE_RANGE_FIELDS),
            )
        except ValidationError as e:
            return Response({"validation_errors": format_pydantic_validation_errors(e)}, status=status.HTTP_400_BAD_REQUEST)

        try:
            written = RehearsalOperationsService.record_attendance_range(dto)
        except AttendanceValidationException as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(
            {
                "updated": len(written),
                "attendances": self.get_serializer(written, many=True).data,
            },
            status=status.HTTP_200_OK,
        )

    @action(detail=False, methods=['get'], url_path='range-preview')
    def preview_range(self, request) -> Response:
        """
        Which rehearsals a span would actually reach, before anything is written.

        A chorister needs no round trip — their own schedule read-model *is* the
        set, and answering it locally keeps the count honest offline. A manager
        excusing somebody else holds no such list, and rebuilding the seat rule on
        the client is how the number stated and the rows written start to
        disagree. So this resolves through the very predicate the write uses.
        """
        try:
            dto = AttendanceRangeWindowDTO(
                requesting_user_id=request.user.id,
                is_manager=user_is_manager(request.user),
                # `.dict()` first: a query string is multi-valued, and unpacking a
                # QueryDict hands every field over as a one-item list.
                **client_payload(
                    request.query_params.dict(), only=_ATTENDANCE_WINDOW_FIELDS
                ),
            )
        except ValidationError as e:
            return Response({"validation_errors": format_pydantic_validation_errors(e)}, status=status.HTTP_400_BAD_REQUEST)

        try:
            matched = RehearsalOperationsService.preview_attendance_range(dto)
        except AttendanceValidationException as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)

        recorded = dict(
            Attendance.objects.filter(
                rehearsal_id__in=[rehearsal.id for rehearsal, _ in matched],
                participation_id__in={pid for _, pid in matched},
            ).values_list('rehearsal_id', 'status')
        )

        return Response(
            {
                "count": len(matched),
                "rehearsals": [
                    {
                        "id": str(rehearsal.id),
                        "date_time": rehearsal.date_time,
                        "timezone": rehearsal.timezone,
                        "project": str(rehearsal.project_id),
                        "project_title": rehearsal.project.title,
                        # What is already written there, so a manager sees which
                        # evenings the span would overwrite rather than fill in.
                        "current_status": recorded.get(rehearsal.id),
                    }
                    for rehearsal, _participation_id in matched
                ],
            },
            status=status.HTTP_200_OK,
        )


class RehearsalViewSet(viewsets.ModelViewSet):
    serializer_class = RehearsalSerializer
    permission_classes = [permissions.IsAuthenticated, IsManagerOrReadOnly]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['project', 'invited_participations__artist']

    def get_queryset(self):
        user = request_user(self.request)
        absent_annotation = Count('attendances', filter=Q(attendances__status__in=['ABSENT', 'EXCUSED']))
        qs = with_project_place(
            Rehearsal.objects.select_related('project', 'led_by', 'debrief_by').prefetch_related(
                'invited_participations', 'invited_participations__artist', 'plan_items__piece',
            ).annotate(absent_count=absent_annotation)
        )

        if user_is_manager(user):
            return qs
        # An evening leading to a concert they no longer hold a place at must not
        # be reachable on its own — that is the orphan the schedule stopped
        # listing. The sectional check reads the same seats, so an invitation
        # addressed to a seat since given up does not resurrect the rehearsal.
        seats = Participation.live_seats(artist__user=user)
        called = Rehearsal.objects.filter(project_id__in=seats.values('project_id')).filter(
            Rehearsal.calling_q(
                seats,
                instrumentalist=is_instrumentalist_account(user),
                section_letters=Participation.section_letters_of_seats(
                    seats.select_related('artist')
                ),
            )
        )
        visible = Q(id__in=called.values('id'))
        # One evening opens for whoever runs its project, seat or none: the
        # timeline lists every evening of a led project and its card links
        # here. The list stays the seat's — `?project=` is the cast's view of
        # a programme, and a leader without a seat is not in it. A leader
        # holds no seat to read a window through, so the page carries none.
        if self.action == 'retrieve':
            visible |= Q(project_id__in=led_project_ids(user, scope='any'))
        return qs.filter(visible)

    def retrieve(self, request, *args, **kwargs) -> Response:
        """One rehearsal, read through the reader's own seat: the plan rows
        say whether they call this reader and `my_plan_window` says which
        part of the evening is theirs. Past rehearsals included — the
        queryset narrows to evenings that call the reader, or belong to a
        project the reader runs, not to future ones — because "co
        przerobiliście w środę?" is read after the fact.

        A manager may read it as a member with ``?artist=<id>`` — the same
        seat the schedule dashboard answers through, so the window on the
        member's card and the one on their page are one answer. The
        queryset stays the manager's own: the preview changes whose seat the
        plan is read through, not which evenings exist. It reads the member's
        plan too: a draft the member cannot see is not on the previewed page."""
        rehearsal = self.get_object()
        target = resolve_preview_target(request)
        serializer = self.get_serializer(
            rehearsal,
            context={
                **self.get_serializer_context(),
                'plan_readings': plan_readings_for_user(target.user, [rehearsal]),
                'plan_drafts_visible': (
                    not target.is_preview and user_is_manager(request_user(request))
                ),
            },
        )
        return Response(serializer.data)

    def _plan_access(self, request, pk) -> tuple[Rehearsal, bool] | None:
        """The rehearsal a plan request is about, for a reader entitled to
        the plan, and whether that reader is on the conductor's side of it: a
        manager or a project leader with the roll call (the lead sheet's own
        gate) is — they read drafts and write the debrief; a member the
        rehearsal calls is not. ``None`` for anyone else — the evening is
        not theirs to know about. Selected with what `user_may_plan` reads."""
        try:
            rehearsal = (
                Rehearsal.objects
                .select_related('project__conductor', 'led_by')
                .filter(pk=pk)
                .first()
            )
        except (DjangoValidationError, ValueError):
            rehearsal = None
        if rehearsal is None:
            return None
        user = request_user(request)
        if user_is_manager(user) or user_leads_project(
            user, rehearsal.project_id, scope='roll_call',
        ):
            return rehearsal, True
        if self.get_queryset().filter(pk=rehearsal.pk).exists():
            return rehearsal, False
        return None

    @action(
        detail=True, methods=['get', 'put'], url_path='plan',
        permission_classes=[permissions.IsAuthenticated],
    )
    def plan(self, request, pk=None) -> Response:
        """The plan, whole.

        GET for anyone the rehearsal concerns — a member reads `rows: []`
        while the plan is a draft (`Rehearsal.plan_is_public`); PUT for
        whoever `user_may_plan` admits — a manager, the project's conductor,
        or the assistant conductor announced for this evening under a
        `manage_rehearsals` grant — taking the complete list (pattern:
        `piece-castings/boards/`) and answering with what was persisted and
        `plan_changed_at`, so the editor re-baselines on both. Saving is
        silent — see `announce`. The last write wins between two writers.
        `delivery` is what became of the last send (`plan_delivery`), so the
        editor never calls a waiting or dropped notice "sent".
        """
        access = self._plan_access(request, pk)
        if access is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        rehearsal, runs_evening = access

        if request.method == 'PUT':
            if not user_may_plan(request_user(request), rehearsal):
                return Response(
                    {"detail": _("Only the conductor or the assistant conductor "
                                 "leading this rehearsal may write its plan.")},
                    status=status.HTTP_403_FORBIDDEN,
                )
            try:
                dto = RehearsalPlanDTO(**client_payload(request.data))
            except ValidationError as e:
                return make_error_response(
                    request,
                    status_code=status.HTTP_400_BAD_REQUEST,
                    error_code="validation_error",
                    detail="The submitted data is invalid.",
                    validation_errors=format_pydantic_validation_errors(e),
                )
            try:
                RehearsalOperationsService.replace_plan(rehearsal=rehearsal, rows=dto.rows)
            except ValueError as exc:
                return make_error_response(
                    request,
                    status_code=status.HTTP_400_BAD_REQUEST,
                    error_code="validation_error",
                    detail=str(exc),
                    validation_errors={"rows": [str(exc)]},
                )

        now = timezone.now()
        items = list(
            RehearsalPlanItem.objects.filter(rehearsal=rehearsal).select_related('piece')
            if runs_evening or rehearsal.plan_is_public(now)
            else RehearsalPlanItem.objects.none()
        )
        rows = RehearsalPlanItemSerializer(
            items, many=True, context=plan_row_context(rehearsal, items, now),
        ).data
        return Response({
            'rehearsal': str(rehearsal.id),
            'plan_announced_at': rehearsal.plan_announced_at,
            'plan_changed_at': rehearsal.plan_changed_at,
            'delivery': RehearsalOperationsService.plan_delivery(rehearsal),
            'rows': rows,
            'carry_over': (
                self._carry_over_offer(request, rehearsal, now) if runs_evening else None
            ),
        })

    @staticmethod
    def _carry_over_offer(request, rehearsal: Rehearsal, now) -> dict[str, object] | None:
        """What `Przenieś niezrobione` would do now, for a reader who may
        write the next evening's plan: where the points go and which. ``None``
        when there is no next evening before the concert or nothing to carry,
        so the page shows the act exactly when the server would take it."""
        target = RehearsalOperationsService.carry_over_target(rehearsal, now=now)
        if target is None or not user_may_plan(request_user(request), target):
            return None
        carried = RehearsalOperationsService.carry_over_rows(rehearsal, target, now=now)
        if not carried:
            return None
        return {
            'rehearsal': str(target.id),
            'date_time': target.date_time,
            'timezone': target.timezone,
            'titles': [item.title for item in carried],
        }

    @action(
        detail=True, methods=['post'], url_path='plan/carry-over',
        permission_classes=[permissions.IsAuthenticated],
    )
    def plan_carry_over(self, request, pk=None) -> Response:
        """`Przenieś niezrobione na <data>`: the points this evening did not
        get to join the next evening's plan (`carry_over_plan`). Behind the
        conductor's side of this evening (`_plan_access`) and the next
        evening's plan gate (`user_may_plan`), since that is the plan written.
        Silent like every plan save; the next plan asks to be sent again."""
        access = self._plan_access(request, pk)
        if access is None or not access[1]:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        rehearsal = access[0]
        target = RehearsalOperationsService.carry_over_target(rehearsal)
        if target is None:
            return make_error_response(
                request,
                status_code=status.HTTP_400_BAD_REQUEST,
                error_code="validation_error",
                detail=str(_("There is no rehearsal left before the concert to carry the plan to.")),
            )
        if not user_may_plan(request_user(request), target):
            return Response(
                {"detail": _("Only the conductor or the assistant conductor "
                             "leading the next rehearsal may write its plan.")},
                status=status.HTTP_403_FORBIDDEN,
            )
        try:
            carried = RehearsalOperationsService.carry_over_plan(rehearsal, target)
        except ValueError as exc:
            return make_error_response(
                request,
                status_code=status.HTTP_400_BAD_REQUEST,
                error_code="validation_error",
                detail=str(exc),
            )
        return Response({
            'rehearsal': str(target.id),
            'date_time': target.date_time,
            'timezone': target.timezone,
            'carried': len(carried),
        })

    def _roll_call_rehearsal(self, request, pk) -> Rehearsal | None:
        """The evening whose roll ``request``'s user may take — a manager, or
        a project leader with the roll call — else ``None`` (a 404: the
        evening is not theirs to know about)."""
        try:
            rehearsal = (
                Rehearsal.objects.select_related('project')
                .filter(pk=pk, is_deleted=False)
                .first()
            )
        except (DjangoValidationError, ValueError):
            return None
        if rehearsal is None:
            return None
        user = request_user(request)
        if user_is_manager(user) or user_leads_project(
            user, rehearsal.project_id, scope='roll_call',
        ):
            return rehearsal
        return None

    @action(
        detail=True, methods=['post'], url_path='attendance/fill',
        permission_classes=[permissions.IsAuthenticated],
    )
    def attendance_fill(self, request, pk=None) -> Response:
        """`Wszyscy obecni` / `Pozostali obecni`: the roll's gaps written
        present in one request (`fill_attendance_gaps`), answering with the
        rows written, which the toast's undo sends back."""
        rehearsal = self._roll_call_rehearsal(request, pk)
        if rehearsal is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        try:
            written = RehearsalOperationsService.fill_attendance_gaps(rehearsal)
        except AttendanceValidationException as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            {'attendances': AttendanceSerializer(written, many=True).data},
            status=status.HTTP_200_OK,
        )

    @action(
        detail=True, methods=['post'], url_path='attendance/fill/undo',
        permission_classes=[permissions.IsAuthenticated],
    )
    def attendance_fill_undo(self, request, pk=None) -> Response:
        """The fill's undo: `{ids}` are the rows the fill answered with; those
        still standing as it wrote them go (`undo_attendance_fill`)."""
        rehearsal = self._roll_call_rehearsal(request, pk)
        if rehearsal is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        try:
            dto = AttendanceFillUndoDTO(**client_payload(request.data))
        except ValidationError as e:
            return Response(
                {"validation_errors": format_pydantic_validation_errors(e)},
                status=status.HTTP_400_BAD_REQUEST,
            )
        removed = RehearsalOperationsService.undo_attendance_fill(rehearsal, dto.ids)
        return Response({'removed': removed}, status=status.HTTP_200_OK)

    @action(
        detail=True, methods=['get'], url_path='plan/editor',
        permission_classes=[permissions.IsAuthenticated],
    )
    def plan_editor(self, request, pk=None) -> Response:
        """What the plan editor needs of the project beyond the plan, for
        whoever may write this evening's plan (`plan_editor_payload`).

        One read model behind one gate rather than five list endpoints widened
        for the assistant conductor: those serialize every field of their
        models, and each would have carried its own copy of the rule. The
        gate is this evening, not the project — a planner reads the programme
        and the cast's voices of a project only through an evening they may
        plan. 404 for anyone else, as `plan` answers a stranger.
        """
        access = self._plan_access(request, pk)
        if access is None or not user_may_plan(request_user(request), access[0]):
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        return Response(plan_editor_payload(access[0]))

    @action(
        detail=True, methods=['patch'],
        url_path=r'plan/(?P<item_id>[0-9a-f-]{36})/done',
        permission_classes=[permissions.IsAuthenticated],
    )
    def plan_item_done(self, request, pk=None, item_id=None) -> Response:
        """Write the debrief's verdict on one row — the first step of the
        debrief, behind the same gate (a manager, or the project's roll-call
        holder) and the same clock: refused before the rehearsal has started."""
        access = self._plan_access(request, pk)
        if access is None or not access[1]:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        rehearsal = access[0]
        try:
            dto = RehearsalPlanItemDoneDTO(**client_payload(request.data))
        except ValidationError as e:
            return Response(
                {"validation_errors": format_pydantic_validation_errors(e)},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            item = RehearsalOperationsService.mark_plan_item(
                rehearsal=rehearsal, item_id=str(item_id), done=dto.done,
            )
        except RehearsalPlanItem.DoesNotExist:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        except ValueError as exc:
            return make_error_response(
                request,
                status_code=status.HTTP_400_BAD_REQUEST,
                error_code="validation_error",
                detail=str(exc),
                validation_errors={"done": [str(exc)]},
            )
        return Response(
            RehearsalPlanItemSerializer(
                item, context=plan_row_context(rehearsal, list(rehearsal.plan_items.all())),
            ).data
        )

    @action(
        detail=True, methods=['post'], url_path='plan/announce',
        permission_classes=[permissions.IsAuthenticated],
    )
    def plan_announce(self, request, pk=None) -> Response:
        """"Wyślij plan": the one moment the cast hears about the plan.

        Whoever `user_may_plan` admits — a manager included — sends at once
        (`announce_plan(published_by=...)`): the button is the considered
        act, and a second review in the queue would leave it saying "sent"
        over a notice that waits. Resolved like `plan`, never through
        `get_queryset`, which answers "which evenings call me as a singer"
        and would 404 an assistant who is not cast.

        `delivery` says what became of the notice, because "sent" is not the
        only answer (`plan_delivery`): `queued` — held with the evening's own
        creation, still unannounced; `withheld` — the project is a draft, so
        nobody is told now and the plan reaches the cast with the project;
        `sent` — on its way to the called seats.
        """
        access = self._plan_access(request, pk)
        if access is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        rehearsal = access[0]
        user = request_user(request)
        if not user_may_plan(user, rehearsal):
            return Response(
                {"detail": _("Only the conductor or the assistant conductor "
                             "leading this rehearsal may send its plan.")},
                status=status.HTTP_403_FORBIDDEN,
            )
        try:
            rehearsal = RehearsalOperationsService.announce_plan(
                rehearsal=rehearsal, published_by=user,
            )
        except Rehearsal.DoesNotExist:
            # Deleted between the gate above and the send's own locked read.
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        except ValueError as exc:
            return make_error_response(
                request,
                status_code=status.HTTP_400_BAD_REQUEST,
                error_code="validation_error",
                detail=str(exc),
                validation_errors={"plan": [str(exc)]},
            )
        return Response({
            'rehearsal': str(rehearsal.id),
            'plan_announced_at': rehearsal.plan_announced_at,
            'delivery': RehearsalOperationsService.plan_delivery(rehearsal),
        })

    @action(
        detail=True, methods=['get', 'patch'], url_path='lead-sheet',
        permission_classes=[permissions.IsAuthenticated],
    )
    def lead_sheet(self, request, pk=None) -> Response:
        """
        One evening, as the person running it needs to see it: when and where,
        the work plan, and the choir to be called over.

        A read model rather than three widened list endpoints. The roll call is
        the ONLY thing a delegation of `roll_call` opens, and answering it here
        means one authority check in one place and a cast projection that says
        exactly what a register needs — a name, a voice, a face — instead of the
        contract rows a generic `/participations/` would have had to start
        returning to somebody who is not a manager.

        PATCH `{focus}` / `{debrief}` are the leader's two writes on the
        evening — what it is about, and how it went — behind the same authority
        as the read (project-wide `roll_call`, so a forgotten `led_by` does not
        block them), answering with the read model so the page has nothing to
        reconcile. The plan goes through the manager's `update_rehearsal`: the
        cast is told of a changed plan the same way whoever changed it. The
        debrief goes through `post_debrief`: it is a report to the managers,
        never a diff for the cast, and it is refused before the start.

        The programme is deliberately absent. Knowing who to call over is the
        roll call's business; what the choir is singing belongs to the materials
        scope, which a grant can withhold, and which has its own surface. The
        one other door to it is the plan editor (`plan/editor`), for a reader
        `may_plan` admits: a plan is written against the programme, and the
        planning switch says so on the grant.

        Resolved outside `get_queryset` on purpose: that one answers "which
        rehearsals are MINE as a singer", and a stand-in is usually not cast in
        the programme they were handed. 404 rather than 403 for a stranger —
        the evening is not theirs to know about.
        """
        try:
            rehearsal = (
                with_project_place(Rehearsal.objects.all())
                .select_related('project__conductor', 'location', 'led_by', 'debrief_by')
                .prefetch_related('invited_participations', 'plan_items__piece')
                .filter(pk=pk)
                .first()
            )
        except (DjangoValidationError, ValueError):
            rehearsal = None
        if rehearsal is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        may_take_roll_call = user_is_manager(request.user) or user_leads_project(
            request.user, rehearsal.project_id, scope='roll_call',
        )
        if not may_take_roll_call:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        if request.method == 'PATCH':
            try:
                dto = LeadSheetUpdateDTO(**request.data)
            except ValidationError as e:
                return Response(
                    {"validation_errors": format_pydantic_validation_errors(e)},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if 'focus' in dto.model_fields_set:
                rehearsal = RehearsalOperationsService.update_rehearsal(
                    rehearsal=rehearsal, dto=dto.as_rehearsal_update(),
                )
            if 'debrief' in dto.model_fields_set:
                try:
                    rehearsal = RehearsalOperationsService.post_debrief(
                        rehearsal=rehearsal, text=dto.debrief, author=request.user,
                    )
                except ValueError as exc:
                    return make_error_response(
                        request,
                        status_code=status.HTTP_400_BAD_REQUEST,
                        error_code="validation_error",
                        detail=str(exc),
                        validation_errors={"debrief": [str(exc)]},
                    )

        # Who was summoned — `Rehearsal.called_participations`, the same rule
        # `resolveInvited` reads on the client — minus anyone who turned the
        # project down. A declined seat is not an empty row to be chased at the
        # door.
        seats: list[Participation] = list(
            rehearsal.called_participations()
            .exclude(status=Participation.Status.DECLINED)
            .select_related('artist', 'artist__user', 'artist__user__profile')
        )
        seats.sort(key=participation_sort_key)

        artist_ctx = {'request': request}
        return Response({
            # `show_debrief`: this reader passed the `roll_call` gate above, so
            # the report is theirs to read and to write — the rehearsal LIST
            # withholds it, because it is served to the whole cast. The same
            # gate puts them on the conductor's side of the plan: drafts show.
            'rehearsal': RehearsalSerializer(
                rehearsal,
                context={**artist_ctx, 'show_debrief': True, 'plan_drafts_visible': True},
            ).data,
            'project': {
                'id': str(rehearsal.project_id),
                'title': rehearsal.project.title,
                'status': rehearsal.project.status,
            },
            # Stated rather than implied: a manager reaching this page is not a
            # delegate, and the client must not infer the authority from the
            # mere fact that the read succeeded.
            'is_manager': user_is_manager(request.user),
            # Whether this reader writes and sends the plan — the same
            # predicate `plan` PUT and `plan/announce` ask.
            'may_plan': user_may_plan(request_user(request), rehearsal),
            # Who was announced for this evening, explicit only — null is the
            # conductor. The page compares it with the reader to say "you run
            # this one" against "X runs this one, you may still take the roll".
            'led_by': _led_by_payload(rehearsal),
            'cast': [
                {
                    'id': str(seat.id),
                    'artist': str(seat.artist_id),
                    'project': str(seat.project_id),
                    'status': seat.status,
                    'default_voice_line': seat.default_voice_line,
                    'is_section_leader': seat.is_section_leader,
                    'section_rank': seat.section_rank,
                    # The register's projection of a colleague: enough to call a
                    # name and recognise a face, and nothing a roll call has no
                    # business carrying — no contact details, no settlement.
                    'artist_detail': ArtistBasicSerializer(
                        seat.artist, context=artist_ctx,
                    ).data,
                }
                for seat in seats
            ],
        })

    @staticmethod
    def _build_create_dto_payload(validated_data):
        return {
            "project_id": validated_data["project"].id,
            "date_time": validated_data["date_time"],
            # Absent means "nobody timed it", which is the DTO's own default —
            # but it has to be copied across explicitly: this payload is built by
            # hand, so a field the serializer accepts and this dict never names
            # is a field the client can write to and never read back.
            "duration_minutes": validated_data.get("duration_minutes"),
            "timezone": validated_data["timezone"],
            "location_id": validated_data.get("location").id if validated_data.get("location") else None,
            "focus": validated_data.get("focus", ""),
            "is_mandatory": validated_data.get("is_mandatory", True),
            "calls_instrumentalists": validated_data.get("calls_instrumentalists", False),
            "called_sections": validated_data.get("called_sections", ""),
            "led_by_id": validated_data["led_by"].id if validated_data.get("led_by") else None,
        }

    @staticmethod
    def _build_update_dto_payload(validated_data):
        payload = {}

        if "date_time" in validated_data:
            payload["date_time"] = validated_data["date_time"]

        # Presence-gated, because null is a real value here: sending the key is
        # how a conductor withdraws an end they can no longer promise, while a
        # patch that never mentions it must leave the length alone.
        if "duration_minutes" in validated_data:
            payload["duration_minutes"] = validated_data["duration_minutes"]

        if "timezone" in validated_data:
            payload["timezone"] = validated_data["timezone"]

        if "location" in validated_data:
            payload["location_id"] = (
                validated_data["location"].id if validated_data["location"] else None
            )

        if "focus" in validated_data:
            payload["focus"] = validated_data["focus"]

        if "is_mandatory" in validated_data:
            payload["is_mandatory"] = validated_data["is_mandatory"]

        if "calls_instrumentalists" in validated_data:
            payload["calls_instrumentalists"] = validated_data["calls_instrumentalists"]

        if "called_sections" in validated_data:
            payload["called_sections"] = validated_data["called_sections"]

        # Presence-gated like the length: null hands the evening back to the
        # conductor, silence leaves the leader alone.
        if "led_by" in validated_data:
            payload["led_by_id"] = (
                validated_data["led_by"].id if validated_data["led_by"] else None
            )

        return payload

    def create(self, request, *args, **kwargs) -> Response:
        # 1. Validate HTTP payload and relational references via DRF
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        # 2. Validate Domain Data via Pydantic
        try:
            dto = RehearsalCreateDTO(**self._build_create_dto_payload(serializer.validated_data))
        except ValidationError as e:
            return Response({"validation_errors": format_pydantic_validation_errors(e)}, status=status.HTTP_400_BAD_REQUEST)

        # 3. Extract validated Many-To-Many relations
        invited = serializer.validated_data.get('invited_participations', None)

        # 4. Delegate to Strict Service Layer
        rehearsal = RehearsalOperationsService.schedule_rehearsal(dto=dto, invited_participations=invited)
        return Response(self.get_serializer(rehearsal).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=['post'], url_path='series')
    def series(self, request) -> Response:
        """`Nowa próba`, once or `Co tydzień do koncertu`: one evening on each
        of `date_times`, everything else from the single create's payload.

        Each date is checked exactly as `create` checks one (the serializer,
        then the DTO), and the evenings are created all or none: a series
        with one refused date is a series the conductor has to look at
        again, not a calendar with a hole in it. A refusal names the date's
        index under `date_times`.
        """
        try:
            dates = RehearsalSeriesDatesDTO(
                **client_payload(request.data, only=('date_times',)),
            )
        except ValidationError as e:
            return Response(
                {"validation_errors": format_pydantic_validation_errors(e)},
                status=status.HTTP_400_BAD_REQUEST,
            )
        shared = {
            key: value for key, value in client_payload(request.data).items() if key != 'date_times'
        }

        prepared: list[tuple[RehearsalCreateDTO, list[Participation] | None]] = []
        for index, date_time in enumerate(dates.date_times):
            serializer = self.get_serializer(data={**shared, 'date_time': date_time.isoformat()})
            if not serializer.is_valid():
                return Response(
                    {"date_times": {str(index): serializer.errors}},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            try:
                dto = RehearsalCreateDTO(**self._build_create_dto_payload(serializer.validated_data))
            except ValidationError as e:
                return Response(
                    {"date_times": {str(index): format_pydantic_validation_errors(e)}},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            prepared.append((dto, serializer.validated_data.get('invited_participations', None)))

        with transaction.atomic():
            created = [
                RehearsalOperationsService.schedule_rehearsal(dto=dto, invited_participations=invited)
                for dto, invited in prepared
            ]
        return Response(self.get_serializer(created, many=True).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=['get'], url_path='calendar', permission_classes=[IsManager])
    def calendar(self, request) -> Response:
        """A manager's Terminy: every evening and performance of the projects
        in preparation, each begun evening with its roll's figures."""
        return Response(manager_calendar())

    @action(detail=False, methods=['get'], url_path='season', permission_classes=[IsManager])
    def season(self, request) -> Response:
        """A manager's Frekwencja: the register of one season
        (``?season=2026`` is 1 September 2026 to 31 August 2027; the current
        one without it)."""
        raw = request.query_params.get('season')
        if raw is None:
            return Response(season_register(season_of(timezone.now())))
        if not raw.isdigit() or not 2000 <= int(raw) <= 2100:
            return Response(
                {'season': [_('A season is named by the year it starts in.')]},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(season_register(int(raw)))

    def update(self, request, *args, **kwargs) -> Response:
        rehearsal = self.get_object()

        serializer = self.get_serializer(rehearsal, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)

        try:
            dto = RehearsalUpdateDTO(**self._build_update_dto_payload(serializer.validated_data))
        except ValidationError as e:
            return Response({"validation_errors": format_pydantic_validation_errors(e)}, status=status.HTTP_400_BAD_REQUEST)

        invited = serializer.validated_data.get('invited_participations', None)
        
        updated_rehearsal = RehearsalOperationsService.update_rehearsal(
            rehearsal=rehearsal, 
            dto=dto, 
            invited_participations=invited
        )
        return Response(self.get_serializer(updated_rehearsal).data, status=status.HTTP_200_OK)

    def partial_update(self, request, *args, **kwargs) -> Response:
        return self.update(request, *args, **kwargs)

    def perform_destroy(self, instance) -> None:
        RehearsalOperationsService.delete_rehearsal(instance)

class ProgramItemViewSet(viewsets.ModelViewSet):
    serializer_class = ProgramItemSerializer
    permission_classes = [permissions.IsAuthenticated, IsManagerOrReadOnly]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['project', 'piece']

    @action(detail=False, methods=['get'], url_path='slots')
    def slots(self, request) -> Response:
        """The liturgical vocabulary in the reader's language, for the setlist's
        slot picker. Served rather than restated in the client: two copies of one
        moment's name is how a singer ends up reading two names for one moment.
        Static per language, so the client may cache it for the session."""
        return Response(vocabulary_payload())

    @action(detail=False, methods=['post'], url_path='reorder', permission_classes=[IsManager])
    def reorder(self, request) -> Response:
        """A programme in its new order, with any moment or encore the same edit
        gave a piece, written in one transaction and filed by the pieces'
        places. Answers with the whole programme as stored."""
        try:
            dto = ProgrammeOrderDTO(**client_payload(request.data))
        except ValidationError as e:
            return make_error_response(
                request,
                status_code=status.HTTP_400_BAD_REQUEST,
                error_code="validation_error",
                detail="The submitted data is invalid.",
                validation_errors=format_pydantic_validation_errors(e),
            )

        project = get_object_or_404(Project, pk=dto.project)
        items = ProgrammeService.reorder(project, dto.order)
        return Response(self.get_serializer(items, many=True).data, status=status.HTTP_200_OK)

    # Adding, changing and removing a piece can each move it (a new moment, a
    # gap left behind), so each is followed by the programme's filing.
    def perform_create(self, serializer) -> None:
        item = serializer.save()
        ProgrammeService.refile(item.project)
        item.refresh_from_db(fields=['order'])

    def perform_update(self, serializer) -> None:
        item = serializer.save()
        ProgrammeService.refile(item.project)
        item.refresh_from_db(fields=['order'])

    def perform_destroy(self, instance) -> None:
        project = instance.project
        instance.delete()
        ProgrammeService.refile(project)

    def get_queryset(self):
        # Data partitioning: a chorister may read the setlist only for projects
        # they hold a seat in — never the whole organisation's programming.
        qs = ProgramItem.objects.select_related('piece').order_by('order')
        if user_is_manager(self.request.user):
            return qs
        return qs.filter(
            project_id__in=Participation.live_seats(
                artist__user=request_user(self.request)
            ).values('project_id')
        )


class ProjectPieceCastingViewSet(viewsets.ModelViewSet):
    serializer_class = ProjectPieceCastingSerializer
    permission_classes = [permissions.IsAuthenticated, IsManagerOrReadOnly]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['piece', 'participation__project', 'participation']

    def get_queryset(self):
        # Data partitioning: a chorister sees the divisi (and casting notes) only
        # for projects they are cast in, mirroring ProgramItem/Project scoping.
        #
        # `piece__voice_requirements` is what NAMES each seat — a piece with one
        # tenor line reads "Tenor", not "Tenor 1" — so it is prefetched rather
        # than paid for per row.
        qs = (
            ProjectPieceCasting.objects
            .select_related('piece')
            .prefetch_related('piece__voice_requirements')
        )
        if user_is_manager(self.request.user):
            return qs
        return qs.filter(
            participation__project_id__in=Participation.live_seats(
                artist__user=request_user(self.request)
            ).values('project_id')
        )

    def _scoped_project_id(self) -> str | None:
        """The project this request is about, from the list filter or the board
        payload. Without one there is no bound edition and no sibling seats to
        widen the naming scope with — the piece-wide divisi is all there is."""
        param = self.request.query_params.get('participation__project')
        if param:
            return str(param)
        payload_project = getattr(self.request, 'data', {})
        if isinstance(payload_project, dict) and payload_project.get('project'):
            return str(payload_project['project'])
        return None

    def get_serializer_context(self) -> dict:
        ctx = dict(super().get_serializer_context())
        project_id = self._scoped_project_id()
        if not project_id:
            return ctx
        # Two small reads that spare the serializer a query per row: which
        # arrangement each piece is bound to, and every seat already filled on
        # it — a singer sitting on T2 must keep the rest of the board from
        # collapsing T1 to a plain "Tenor".
        program_items = (
            ProgramItem.objects
            .filter(project_id=project_id)
            .select_related('piece')
            .prefetch_related('piece__editions')
        )
        ctx['bound_edition_by_piece'] = {
            item.piece_id: (edition.pk if (edition := resolve_item_edition(item)) else None)
            for item in program_items
        }
        cast_codes: defaultdict[uuid.UUID, set[str]] = defaultdict(set)
        for piece_id, voice_line in (
            ProjectPieceCasting.objects
            .filter(participation__project_id=project_id, participation__is_deleted=False)
            .values_list('piece_id', 'voice_line')
        ):
            cast_codes[piece_id].add(voice_line)
        ctx['cast_codes_by_piece'] = dict(cast_codes)
        return ctx

    def create(self, request, *args, **kwargs) -> Response:
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            casting = CastingAndCrewService.assign_piece_casting(serializer.validated_data)
        except CastingValidationException as exc:
            return Response({"error": str(exc)}, status=status.HTTP_422_UNPROCESSABLE_ENTITY)
        return Response(self.get_serializer(casting).data, status=status.HTTP_201_CREATED)

    def perform_update(self, serializer) -> None:
        CastingAndCrewService.update_piece_casting(serializer.instance, serializer.validated_data)

    def perform_destroy(self, instance) -> None:
        CastingAndCrewService.delete_piece_casting(instance)

    def _solo_response(self, project: Project, piece: Piece | None = None) -> Response:
        """Named and legacy solos of one programmed piece, or of the whole programme."""
        piece_filter = {} if piece is None else {'piece': piece}
        items = (
            ProgramItem.objects.filter(project=project, **piece_filter)
            .select_related('piece').prefetch_related('piece__editions').order_by('order')
        )
        # A piece repeated in the programme may bind a different edition per
        # appearance; a reference written against any other one needs review.
        edition_ids: dict[uuid.UUID, list[uuid.UUID | None]] = {}
        for item in items:
            edition = resolve_item_edition(item)
            edition_ids.setdefault(item.piece_id, []).append(edition.pk if edition else None)
        solos = list(
            ProjectSoloAssignment.objects.filter(project=project, **piece_filter)
            .select_related('participation__artist')
            .order_by('piece_id', 'position', 'id')
        )
        legacy = list(
            ProjectPieceCasting.objects.filter(
                participation__project=project, voice_line=VoiceLine.SOLO,
                participation__is_deleted=False, **piece_filter,
            ).select_related('participation__artist', 'piece')
            .prefetch_related('piece__voice_requirements')
        )
        return Response({
            'solo_assignments': ProjectSoloAssignmentSerializer(
                solos, many=True, context={'edition_ids_by_piece': edition_ids}
            ).data,
            'legacy_solos': self.get_serializer(legacy, many=True).data,
        })

    @action(detail=False, methods=['get', 'put'], url_path='solos', permission_classes=[IsManager])
    def solos(self, request) -> Response:
        if request.method == 'GET' and not request.query_params.get('piece'):
            try:
                project_id = uuid.UUID(str(request.query_params.get('project')))
            except ValueError:
                return make_error_response(
                    request, status_code=status.HTTP_400_BAD_REQUEST,
                    error_code='validation_error', detail='A project id is required.',
                )
            return self._solo_response(get_object_or_404(Project, pk=project_id))
        try:
            payload = (
                {'project': request.query_params.get('project'),
                 'piece': request.query_params.get('piece'), 'solo_assignments': []}
                if request.method == 'GET' else client_payload(request.data)
            )
            dto = PieceSoloAssignmentsDTO(**payload)
        except ValidationError as exc:
            return make_error_response(
                request, status_code=status.HTTP_400_BAD_REQUEST,
                error_code='validation_error', detail='The submitted data is invalid.',
                validation_errors=format_pydantic_validation_errors(exc),
            )
        project = get_object_or_404(Project, pk=dto.project)
        piece = get_object_or_404(Piece, pk=dto.piece)
        # A write is refused by the service's own programme check.
        if request.method == 'PUT':
            CastingAndCrewService.save_solo_assignments(dto)
        elif not ProgramItem.objects.filter(project=project, piece=piece).exists():
            raise CastingValidationException(_('This piece is not in the project programme.'))
        return self._solo_response(project, piece)

    @action(detail=False, methods=['post'], url_path='convert-solo', permission_classes=[IsManager])
    def convert_solo(self, request) -> Response:
        try:
            dto = ConvertLegacySoloDTO(**client_payload(request.data))
        except ValidationError as exc:
            return make_error_response(
                request, status_code=status.HTTP_400_BAD_REQUEST,
                error_code='validation_error', detail='The submitted data is invalid.',
                validation_errors=format_pydantic_validation_errors(exc),
            )
        get_object_or_404(ProjectPieceCasting, pk=dto.casting)
        assignment = CastingAndCrewService.convert_legacy_solo(dto)
        return self._solo_response(assignment.project, assignment.piece)

    @action(detail=False, methods=['put'], url_path='board', permission_classes=[IsManager])
    def board(self, request) -> Response:
        """
        One piece's divisi board, saved whole.

        The per-casting endpoints above turn a single Save into one request (and
        one notification) per drag — a full choir's worth of pushes for one
        editing session. This takes the board as the conductor sees it and
        reconciles it server-side, inside one transaction: one request, one
        atomic write, at most one message per affected singer.

        Returns the resulting board, so the client re-baselines on what was
        actually persisted rather than on what it hoped it sent.
        """
        try:
            dto = PieceCastingBoardDTO(**client_payload(request.data))
        except ValidationError as e:
            return make_error_response(
                request,
                status_code=status.HTTP_400_BAD_REQUEST,
                error_code="validation_error",
                detail="The submitted data is invalid.",
                validation_errors=format_pydantic_validation_errors(e),
            )

        project = get_object_or_404(Project, pk=dto.project)
        piece = get_object_or_404(Piece, pk=dto.piece)
        castings = CastingAndCrewService.save_piece_board(
            project=project, piece=piece, rows=dto.castings
        )
        return Response(self.get_serializer(castings, many=True).data, status=status.HTTP_200_OK)

    @action(detail=False, methods=['put'], url_path='boards', permission_classes=[IsManager])
    def boards(self, request) -> Response:
        """Several pieces' boards, saved as one act.

        What filling the whole programme from the line-up sends. Each entry is a
        complete board and is reconciled exactly as the single-piece endpoint
        reconciles one — the difference is the transaction around all of them:
        casting a programme is one decision by the conductor, and half of it
        written is worse than none of it, because nothing on screen says which
        half.
        """
        try:
            dto = PieceCastingBoardsDTO(**client_payload(request.data))
        except ValidationError as e:
            return make_error_response(
                request,
                status_code=status.HTTP_400_BAD_REQUEST,
                error_code="validation_error",
                detail="The submitted data is invalid.",
                validation_errors=format_pydantic_validation_errors(e),
            )

        project = get_object_or_404(Project, pk=dto.project)
        pieces = {
            piece.pk: piece
            for piece in Piece.objects.filter(pk__in=[board.piece for board in dto.boards])
        }
        if any(board.piece not in pieces for board in dto.boards):
            raise Http404("One of the submitted boards names a piece that does not exist.")

        saved: list[ProjectPieceCasting] = []
        with transaction.atomic():
            for board in dto.boards:
                saved.extend(
                    CastingAndCrewService.save_piece_board(
                        project=project, piece=pieces[board.piece], rows=board.castings
                    )
                )
        return Response(self.get_serializer(saved, many=True).data, status=status.HTTP_200_OK)


class CollaboratorViewSet(viewsets.ModelViewSet):
    queryset = Collaborator.objects.all()
    serializer_class = CollaboratorSerializer
    permission_classes = [permissions.IsAuthenticated, IsManagerOrReadOnly]

    def get_serializer_class(self):
        # Contact PII (email / phone) is manager-only, mirroring the crew and
        # participation serializers. Non-managers get the PII-stripped payload.
        return CollaboratorSerializer if user_is_manager(self.request.user) else CollaboratorBasicSerializer


class CrewAssignmentViewSet(viewsets.ModelViewSet):
    queryset = CrewAssignment.objects.all()
    serializer_class = CrewAssignmentSerializer
    permission_classes = [permissions.IsAuthenticated, IsManagerOrReadOnly]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['project', 'collaborator']

    def get_queryset(self):
        # A chorister may see who the crew are on their own projects, but not the
        # crew bookings of projects they have nothing to do with.
        qs = CrewAssignment.objects.all()
        if user_is_manager(self.request.user):
            return qs
        return qs.filter(
            project_id__in=Participation.live_seats(
                artist__user=request_user(self.request)
            ).values('project_id')
        )

    def create(self, request, *args, **kwargs) -> Response:
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        assignment = CastingAndCrewService.assign_crew(serializer.validated_data)
        return Response(self.get_serializer(assignment).data, status=status.HTTP_201_CREATED)

    def destroy(self, request, *args, **kwargs) -> Response:
        """Unassigning goes through the ledger first. An unpaid, uncontracted fee
        goes with the assignment; a paid or contracted one refuses the removal
        with 409 `crew_has_settled_fee` — unpay or annul it first. The ledger's
        foreign key is PROTECT, so a delete that skipped this could not succeed."""
        assignment = self.get_object()
        try:
            with transaction.atomic():
                LedgerService.release_crew_assignment(assignment, actor=request_user(request))
                assignment.delete()
        except FinanceError as exc:
            return finance_error_response(request, exc)
        return Response(status=status.HTTP_204_NO_CONTENT)


class ScoreEditionDownloadView(views.APIView):
    """
    GET /api/materials/scores/<uuid:pk>/download/

    Authenticated, project-scoped, status-aware delivery of a ScoreEdition PDF.
    This is the ONLY chorister-facing path to a score: the raw archive endpoints
    are manager-only and the materials dashboard hands out this URL (never a bare
    /media/ link), so access is re-evaluated on every request. The moment a
    chorister's projects featuring the piece are all closed, the PDF stops
    resolving for them — managers retain access unconditionally.

    Running a project opens its music by the same door: a stand-in handed an
    evening is usually not cast in the programme, and a rehearsal cannot be led
    off a score the leader is refused.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk) -> Response | FileResponse:
        try:
            edition = ScoreEdition.objects.select_related('piece').get(id=pk, is_deleted=False)
        except ScoreEdition.DoesNotExist:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        if not user_is_manager(request.user) and not _user_has_live_access_to_piece(
            request.user, edition.piece_id
        ):
            # Deliberately 404 (not 403): a chorister who has lost access must not
            # even be able to confirm the score still exists on the server.
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        if not edition.pdf_file:
            return Response({"detail": "No file on this edition."}, status=status.HTTP_404_NOT_FOUND)

        is_manager = user_is_manager(request.user)
        # Log every served access (managers included — that trail is the point) and
        # decide clean-vs-watermarked from licence status and role.
        decision = record_edition_access(request.user, edition, is_manager=is_manager)
        filename = os.path.basename(edition.pdf_file.name or '') or 'score.pdf'

        if not decision.watermark:
            # Public domain, or a manager (the licence holder): stream the raw file.
            try:
                file_handle = edition.pdf_file.open('rb')
            except (FileNotFoundError, OSError):
                return Response({"detail": "File not found on storage."}, status=status.HTTP_404_NOT_FOUND)
            response = FileResponse(file_handle, content_type='application/pdf')
            response['Content-Disposition'] = f'inline; filename="{filename}"'
            response['Access-Control-Expose-Headers'] = 'Content-Disposition'
            return response

        # Protected + chorister: stamp the personal watermark before serving.
        try:
            with edition.pdf_file.open('rb') as handle:
                raw = handle.read()
        except (FileNotFoundError, OSError):
            return Response({"detail": "File not found on storage."}, status=status.HTTP_404_NOT_FOUND)
        footer = build_watermark_footer(
            copy_number=decision.copy_number,
            holder_name=copy_holder_name(request.user),
            context_label=edition.piece.title if edition.piece else '',
            when=timezone.now(),
        )
        cache_key = (
            f"score_wm:edition:{edition.sha256 or edition.pk}:"
            f"{request.user.pk}:{decision.copy_number}"
        )
        try:
            stamped = _watermarked_pdf(raw, cache_key=cache_key, footer_text=footer)
        except DocumentRenderDependencyError:
            raise PdfRenderUnavailable() from None
        return _pdf_bytes_response(stamped, filename=filename)


@api_view(['GET'])
def get_voice_lines(request) -> Response:
    return Response([{"value": choice[0], "label": str(choice[1])} for choice in VoiceLine.choices])

@api_view(['GET'])
def get_voice_types(request) -> Response:
    return Response([{"value": choice[0], "label": str(choice[1])} for choice in VoiceType.choices])
