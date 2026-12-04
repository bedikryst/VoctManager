# documents/views.py
# ==========================================
# Chorister Hub API Views
# ==========================================
import logging
import os
from uuid import UUID

from django.http import FileResponse
from django.utils.text import slugify
from rest_framework import status, views, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response

from core.constants import AppRole
from core.permissions import IsManagerOrReadOnly, user_is_manager
from core.preview import resolve_preview_target

from .dtos import (
    DocumentCategoryCreateDTO,
    DocumentCategoryUpdateDTO,
    DocumentCreateDTO,
    DocumentUpdateDTO,
)
from .file_detection import FileTypeDetectionUnavailableError, detect_mime_from_buffer
from .models import Document, DocumentCategory
from .serializers import (
    DocumentCategoryCreateSerializer,
    DocumentCategorySerializer,
    DocumentCategoryUpdateSerializer,
    DocumentSerializer,
    DocumentUpdateSerializer,
    DocumentUploadSerializer,
)
from .services import (
    ArtistMetricsService,
    DocumentCategoryNotFoundError,
    DocumentNotFoundError,
    DocumentService,
    EnsembleDirectoryService,
)

logger = logging.getLogger(__name__)


class DocumentCategoryViewSet(viewsets.ViewSet):
    """
    Manages Knowledge Base document categories.
    GET is role-filtered but open to all authenticated users.
    CUD operations and a document's upload, edit and removal require Manager role.
    """
    permission_classes = [IsManagerOrReadOnly]

    def list(self, request: Request) -> Response:
        # The shelf is filtered by the ROLE OF THE PERSON WHOSE VIEW THIS IS —
        # normally the caller, and the named member under `?artist=`. Reading the
        # role off the target rather than the caller is what makes a preview of a
        # member who happens to hold the manager role show their real shelf
        # instead of a chorister's, and it collapses to the previous behaviour
        # everywhere else. The gate still runs first, so an artist cannot reach
        # the manager's shelf by naming somebody.
        target = resolve_preview_target(request)
        if user_is_manager(target.user):
            categories = DocumentService.get_all_categories_for_manager()
        else:
            categories = DocumentService.get_artist_visible_categories()

        serializer = DocumentCategorySerializer(categories, many=True, context={'request': request})
        return Response(serializer.data)

    def create(self, request: Request) -> Response:
        serializer = DocumentCategoryCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        slug_base = slugify(data['name'])
        slug = slug_base
        counter = 1
        while DocumentCategory.objects.filter(slug=slug).exists():
            slug = f"{slug_base}-{counter}"
            counter += 1

        dto = DocumentCategoryCreateDTO(
            name=data['name'],
            slug=slug,
            description=data.get('description', ''),
            icon_key=data['icon_key'],
            order=data.get('order', 0),
            allowed_roles=data['allowed_roles'],
        )
        category = DocumentService.create_category(dto)
        out = DocumentCategorySerializer(category, context={'request': request})
        return Response(out.data, status=status.HTTP_201_CREATED)

    def partial_update(self, request: Request, pk: str) -> Response:
        serializer = DocumentCategoryUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        dto = DocumentCategoryUpdateDTO(**serializer.validated_data)
        try:
            category = DocumentService.update_category(UUID(pk), dto)
        except DocumentCategoryNotFoundError:
            return Response({'detail': 'Category not found.'}, status=status.HTTP_404_NOT_FOUND)

        out = DocumentCategorySerializer(category, context={'request': request})
        return Response(out.data)

    def destroy(self, request: Request, pk: str) -> Response:
        try:
            DocumentService.delete_category(UUID(pk))
        except DocumentCategoryNotFoundError:
            return Response({'detail': 'Category not found.'}, status=status.HTTP_404_NOT_FOUND)

        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['post'], url_path='documents')
    def upload_document(self, request: Request, pk: str) -> Response:
        serializer = DocumentUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        uploaded_file = data['file']
        chunk = uploaded_file.read(2048)
        uploaded_file.seek(0)
        try:
            detected_mime = detect_mime_from_buffer(chunk)
        except FileTypeDetectionUnavailableError:
            return Response(
                {'detail': 'File type detection is unavailable on this server.'},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        dto = DocumentCreateDTO(
            category_id=UUID(pk),
            title=data['title'],
            description=data.get('description', ''),
            allowed_roles=data.get('allowed_roles', []),
            order=data.get('order', 0),
            uploaded_by_id=request.user.id,
        )

        try:
            document = DocumentService.create_document(
                dto=dto,
                file=uploaded_file,
                file_size_bytes=uploaded_file.size,
                mime_type=detected_mime,
            )
        except DocumentCategoryNotFoundError:
            return Response({'detail': 'Category not found.'}, status=status.HTTP_404_NOT_FOUND)

        out = DocumentSerializer(document, context={'request': request})
        return Response(out.data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['patch', 'delete'], url_path=r'documents/(?P<doc_id>[^/.]+)')
    def document(self, request: Request, pk: str, doc_id: str) -> Response:
        """PATCH renames the document or moves it to another category; DELETE removes it."""
        if request.method == 'DELETE':
            try:
                DocumentService.delete_document(UUID(doc_id))
            except DocumentNotFoundError:
                return Response({'detail': 'Document not found.'}, status=status.HTTP_404_NOT_FOUND)
            return Response(status=status.HTTP_204_NO_CONTENT)

        serializer = DocumentUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            document = DocumentService.update_document(
                UUID(doc_id), DocumentUpdateDTO(**serializer.validated_data),
            )
        except DocumentNotFoundError:
            return Response({'detail': 'Document not found.'}, status=status.HTTP_404_NOT_FOUND)
        except DocumentCategoryNotFoundError:
            return Response({'detail': 'Category not found.'}, status=status.HTTP_400_BAD_REQUEST)

        out = DocumentSerializer(document, context={'request': request})
        return Response(out.data)


class DocumentDownloadView(views.APIView):
    """
    Authenticated, role-gated file download endpoint.
    Replaces direct MEDIA_URL access to enforce allowed_roles on every download.
    """
    permission_classes = [IsAuthenticated]

    def get(self, request: Request, pk: UUID) -> Response | FileResponse:
        try:
            document = Document.objects.select_related('category').get(
                id=pk, is_deleted=False
            )
        except Document.DoesNotExist:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)

        user_role = AppRole.MANAGER if user_is_manager(request.user) else AppRole.ARTIST

        effective_roles = document.effective_roles
        if effective_roles and user_role != AppRole.MANAGER and user_role not in effective_roles:
            return Response({'detail': 'Permission denied.'}, status=status.HTTP_403_FORBIDDEN)

        try:
            file_handle = document.file.open('rb')
        except (FileNotFoundError, OSError):
            return Response({'detail': 'File not found on storage.'}, status=status.HTTP_404_NOT_FOUND)

        filename = os.path.basename(document.file.name or '')
        response = FileResponse(
            file_handle,
            content_type=document.mime_type or 'application/octet-stream',
        )
        response['Content-Disposition'] = f'attachment; filename="{filename}"'
        return response


class ArtistMetricsAPIView(views.APIView):
    """
    Returns aggregated performance history for the currently authenticated artist.
    Returns zeroed metrics for users without a linked artist profile (e.g. pure managers).

    A manager may ask for a member's figures with ``?artist=<id>``.
    """
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        target = resolve_preview_target(request)
        artist_profile = getattr(target.user, 'artist_profile', None)

        if artist_profile is None:
            return Response(ArtistMetricsService.get_empty_metrics().model_dump(mode="json"))

        metrics = ArtistMetricsService.get_metrics_for_artist(artist_profile.id)

        return Response(metrics.model_dump(mode="json"))


class MyEnsembleAPIView(views.APIView):
    """
    Ensemble directory for the authenticated chorister: active singers grouped by
    stable voice type, plus the caller's own standing. Whitelisted output — never
    exposes the conductor's private capability data (sight-reading, vocal range).

    A manager may ask for a member's directory with ``?artist=<id>``; "me" and
    every `is_me` flag then resolve to that member, which is the whole point.
    """
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        target = resolve_preview_target(request)
        ensemble = EnsembleDirectoryService.get_ensemble(target.user, request=request)
        return Response(ensemble.model_dump(mode="json"))
