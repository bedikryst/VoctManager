# documents/services.py
# ==========================================
# Chorister Hub Service Layer
# ==========================================
import logging
from typing import TYPE_CHECKING, Any, ClassVar
from uuid import UUID

from django.core.files.uploadedfile import UploadedFile
from django.db.models import Count, Prefetch, Q
from django.utils.functional import Promise

if TYPE_CHECKING:
    from rest_framework.request import Request

from archive.services.voice_scope import voice_labels_for_pieces
from core.constants import AppRole, VoiceLine

from .dtos import (
    ArtistIdentityMetricsDTO,
    ConcertPieceDTO,
    ConcertRosterDTO,
    DocumentCategoryCreateDTO,
    DocumentCategoryUpdateDTO,
    DocumentCreateDTO,
    DocumentUpdateDTO,
    EnsembleMeDTO,
    MyEnsembleDTO,
    PieceVoiceSectionDTO,
    RepertoireEntryDTO,
    SectionMemberDTO,
    VocalLineEntryDTO,
)
from .models import Document, DocumentCategory

logger = logging.getLogger(__name__)


class DocumentCategoryNotFoundError(Exception):
    pass


class DocumentNotFoundError(Exception):
    pass


class InsufficientRoleError(Exception):
    pass


class DocumentService:
    """Encapsulates all business logic for the Knowledge Base module."""

    @staticmethod
    def get_visible_categories(user_role: str) -> list[DocumentCategory]:
        """
        Returns categories with their visible documents, filtered by the caller's role.
        Managers see all categories regardless of their allowed_roles configuration.
        """
        if user_role == AppRole.MANAGER:
            doc_qs = Document.objects.filter(is_deleted=False)
        else:
            doc_qs = Document.objects.filter(is_deleted=False).filter(
                Q(allowed_roles__contains=['ARTIST']) | Q(allowed_roles=[])
            )

        base_qs = DocumentCategory.objects.filter(
            is_deleted=False,
        ).prefetch_related(Prefetch('documents', queryset=doc_qs))

        if user_role == AppRole.MANAGER:
            return list(base_qs)

        return list(base_qs.filter(allowed_roles__contains=['ARTIST']))

    @staticmethod
    def get_all_categories_for_manager() -> list[DocumentCategory]:
        return list(
            DocumentCategory.objects.filter(is_deleted=False).prefetch_related(
                Prefetch('documents', queryset=Document.objects.filter(is_deleted=False))
            )
        )

    @staticmethod
    def get_artist_visible_categories() -> list[DocumentCategory]:
        return list(
            DocumentCategory.objects.filter(
                is_deleted=False,
                allowed_roles__contains=['ARTIST'],
            ).prefetch_related(
                Prefetch(
                    'documents',
                    queryset=Document.objects.filter(is_deleted=False).filter(
                        Q(allowed_roles__contains=['ARTIST']) | Q(allowed_roles=[])
                    ),
                )
            )
        )

    @staticmethod
    def create_category(dto: DocumentCategoryCreateDTO) -> DocumentCategory:
        return DocumentCategory.objects.create(
            name=dto.name,
            slug=dto.slug,
            description=dto.description,
            icon_key=dto.icon_key,
            order=dto.order,
            allowed_roles=list(dto.allowed_roles),
        )

    @staticmethod
    def update_category(category_id: UUID, dto: DocumentCategoryUpdateDTO) -> DocumentCategory:
        try:
            category = DocumentCategory.objects.get(id=category_id, is_deleted=False)
        except DocumentCategory.DoesNotExist:
            raise DocumentCategoryNotFoundError(f"DocumentCategory {category_id} not found.")

        patch_data = dto.model_dump(exclude_none=True, mode="json")
        for field, value in patch_data.items():
            setattr(category, field, value)
        category.save()
        return category

    @staticmethod
    def delete_category(category_id: UUID) -> None:
        updated = DocumentCategory.objects.filter(id=category_id, is_deleted=False).update(is_deleted=True)
        if not updated:
            raise DocumentCategoryNotFoundError(f"DocumentCategory {category_id} not found.")

    @staticmethod
    def create_document(
        dto: DocumentCreateDTO,
        file: UploadedFile,
        file_size_bytes: int,
        mime_type: str,
    ) -> Document:
        try:
            category = DocumentCategory.objects.get(id=dto.category_id, is_deleted=False)
        except DocumentCategory.DoesNotExist:
            raise DocumentCategoryNotFoundError(f"DocumentCategory {dto.category_id} not found.")

        return Document.objects.create(
            category=category,
            title=dto.title,
            description=dto.description,
            file=file,
            file_size_bytes=file_size_bytes,
            mime_type=mime_type,
            allowed_roles=list(dto.allowed_roles),
            order=dto.order,
            uploaded_by_id=dto.uploaded_by_id,
        )

    @staticmethod
    def update_document(document_id: UUID, dto: DocumentUpdateDTO) -> Document:
        """Rename a document or move it to another category, which must be live."""
        try:
            document = Document.objects.get(id=document_id, is_deleted=False)
        except Document.DoesNotExist:
            raise DocumentNotFoundError(f"Document {document_id} not found.")

        if dto.category_id is not None:
            try:
                document.category = DocumentCategory.objects.get(id=dto.category_id, is_deleted=False)
            except DocumentCategory.DoesNotExist:
                raise DocumentCategoryNotFoundError(f"DocumentCategory {dto.category_id} not found.")
        if dto.title is not None:
            document.title = dto.title
        document.save(update_fields=['title', 'category', 'updated_at'])
        return document

    @staticmethod
    def delete_document(document_id: UUID) -> None:
        updated = Document.objects.filter(id=document_id, is_deleted=False).update(is_deleted=True)
        if not updated:
            raise DocumentNotFoundError(f"Document {document_id} not found.")



class ArtistMetricsService:
    """
    Read-only analytics service for the Identity & Metrics module.
    Aggregates completed project history for a given artist.
    This service intentionally imports from `roster` as a read-only analytics layer.
    """

    # Labels stay lazy here so translation resolves in the active request language;
    # they are materialized to concrete strings at the DTO boundary below.
    _VOICE_LINE_LABELS: ClassVar[dict[str, str | Promise]] = {
        vl.value: vl.label for vl in VoiceLine
    }

    @classmethod
    def get_metrics_for_artist(cls, artist_id: UUID) -> ArtistIdentityMetricsDTO:
        from roster.models import Participation, ProjectPieceCasting, ProjectSoloAssignment

        completed_participations = list(
            Participation.objects.filter(
                artist_id=artist_id,
                status='CON',
                project__status='DONE',
                is_deleted=False,
            ).select_related('project')
        )

        completed_projects = [p.project for p in completed_participations]
        participation_ids = [p.id for p in completed_participations]

        total_concerts = len(completed_projects)
        season_years = sorted({p.date_time.year for p in completed_projects})
        active_seasons = len(season_years)
        first_project_year = min(season_years) if season_years else None

        # Counted per (piece, line) rather than per line alone: what a part is
        # CALLED depends on the piece it was sung in, so the tally has to be
        # folded by name. Ten evenings on the single tenor line of ten unison
        # pieces is ten evenings of "Tenor", not of "Tenor 1".
        casting_counts = (
            ProjectPieceCasting.objects.filter(participation_id__in=participation_ids)
            .exclude(voice_line=VoiceLine.SOLO)
            .values('piece_id', 'voice_line')
            .annotate(count=Count('id'))
        )
        counted: list[dict[str, Any]] = list(casting_counts)
        # A solo is one performance of the piece in that concert, however many
        # passages it spans and whether it was written as a named position or
        # a legacy SOLO row.
        solo_pairs = set(
            ProjectPieceCasting.objects.filter(
                participation_id__in=participation_ids, voice_line=VoiceLine.SOLO,
            ).values_list('participation_id', 'piece_id')
        ) | set(
            ProjectSoloAssignment.objects.filter(participation_id__in=participation_ids)
            .values_list('participation_id', 'piece_id')
        )
        solos_by_piece: dict[UUID, int] = {}
        for _, piece_id in solo_pairs:
            solos_by_piece[piece_id] = solos_by_piece.get(piece_id, 0) + 1
        counted += [
            {'piece_id': piece_id, 'voice_line': VoiceLine.SOLO.value, 'count': count}
            for piece_id, count in solos_by_piece.items()
        ]
        sung_codes: dict[UUID, set[str]] = {}
        for entry in counted:
            sung_codes.setdefault(entry['piece_id'], set()).add(entry['voice_line'])
        labels_by_piece = voice_labels_for_pieces(
            sung_codes.keys(), extra_codes_by_piece=sung_codes,
        )

        by_name: dict[str, VocalLineEntryDTO] = {}
        for entry in counted:
            piece_labels = labels_by_piece.get(entry['piece_id'], {})
            name = piece_labels.get(entry['voice_line']) or str(
                cls._VOICE_LINE_LABELS.get(entry['voice_line'], entry['voice_line'])
            )
            existing = by_name.get(name)
            by_name[name] = VocalLineEntryDTO(
                voice_line=existing.voice_line if existing else entry['voice_line'],
                voice_line_display=name,
                count=(existing.count if existing else 0) + entry['count'],
            )
        vocal_distribution = sorted(by_name.values(), key=lambda e: -e.count)

        repertoire = cls._build_repertoire(participation_ids)
        composer_names = {entry.composer_name for entry in repertoire if entry.composer_name}

        return ArtistIdentityMetricsDTO(
            total_concerts=total_concerts,
            active_seasons=active_seasons,
            season_years=season_years,
            vocal_line_distribution=vocal_distribution,
            first_project_year=first_project_year,
            total_pieces=len(repertoire),
            total_composers=len(composer_names),
            attendance_rate=cls._compute_attendance_rate(participation_ids),
            repertoire=repertoire,
        )

    @classmethod
    def _build_repertoire(cls, participation_ids: list[UUID]) -> tuple[RepertoireEntryDTO, ...]:
        """
        Repertoire passport: every distinct piece the artist was cast on across
        completed projects, with performance counts, voice lines sung and years.
        A named solo puts its piece in the passport as "Solo" even without a
        choir part; performances still count concerts, not passages.
        """
        from roster.models import ProjectPieceCasting, ProjectSoloAssignment

        castings = [
            (casting.piece, casting.voice_line, casting.participation.project)
            for casting in ProjectPieceCasting.objects.filter(
                participation_id__in=participation_ids
            ).select_related('piece__composer', 'participation__project')
        ] + [
            (solo.piece, VoiceLine.SOLO.value, solo.participation.project)
            for solo in ProjectSoloAssignment.objects.filter(
                participation_id__in=participation_ids
            ).select_related('piece__composer', 'participation__project')
            if solo.participation is not None
        ]

        # A career passport has no concert in hand, so lines are named against
        # the piece-wide divisi widened by what this singer actually sang.
        sung_codes: dict[UUID, set[str]] = {}
        for piece, voice_line, _ in castings:
            sung_codes.setdefault(piece.pk, set()).add(voice_line)
        labels_by_piece = voice_labels_for_pieces(
            sung_codes.keys(), extra_codes_by_piece=sung_codes,
        )

        grouped: dict[UUID, dict] = {}
        for piece, voice_line, project in castings:
            bucket = grouped.setdefault(piece.pk, {
                'title': piece.title,
                'composer_name': (
                    f"{piece.composer.first_name} {piece.composer.last_name}".strip()
                    if piece.composer else ''
                ),
                'epoch': piece.epoch or '',
                'voice_lines': set(),
                'projects': set(),
                'years': set(),
            })
            bucket['voice_lines'].add(
                labels_by_piece.get(piece.pk, {}).get(voice_line)
                or str(cls._VOICE_LINE_LABELS.get(voice_line, voice_line))
            )
            bucket['projects'].add(project.pk)
            bucket['years'].add(project.date_time.year)

        entries = [
            RepertoireEntryDTO(
                piece_id=piece_id,
                title=data['title'],
                composer_name=data['composer_name'],
                epoch=data['epoch'],
                voice_lines=tuple(sorted(data['voice_lines'])),
                performances=len(data['projects']),
                years=tuple(sorted(data['years'])),
            )
            for piece_id, data in grouped.items()
        ]
        # Most recently performed first, then alphabetically for stable display.
        entries.sort(key=lambda e: (-max(e.years), e.title.lower()))
        return tuple(entries)

    @staticmethod
    def _compute_attendance_rate(participation_ids: list[UUID]) -> float | None:
        """
        Share of recorded rehearsal attendances marked PRESENT or LATE.
        Private to the chorister — never exposed in rankings.
        """
        from roster.models import Attendance

        rows = (
            Attendance.objects.filter(participation_id__in=participation_ids)
            .values('status')
            .annotate(count=Count('id'))
        )
        total = sum(row['count'] for row in rows)
        if total == 0:
            return None
        attended = sum(
            row['count'] for row in rows if row['status'] in ('PRESENT', 'LATE')
        )
        return round(attended / total * 100, 1)

    @classmethod
    def get_empty_metrics(cls) -> ArtistIdentityMetricsDTO:
        return ArtistIdentityMetricsDTO(
            total_concerts=0,
            active_seasons=0,
            season_years=[],
            vocal_line_distribution=[],
            first_project_year=None,
            total_pieces=0,
            total_composers=0,
            attendance_rate=None,
            repertoire=(),
        )


class EnsembleDirectoryService:
    """
    Concert roster for the authenticated chorister ("Z kim śpiewam").

    For each of the caller's OWN confirmed, upcoming concerts, and only for the
    pieces they are cast on, it returns the co-singers grouped by the voice line
    each sings IN THAT PIECE (which may differ piece to piece). It is strictly
    scoped to the caller's concerts — it never reveals the full ensemble, anyone's
    default/assigned voice type, nor the conductor's private capability data
    (sight-reading skill, vocal range). It exists only to serve the concert.

    The data it surfaces is the same already shown on the materials "Obsada" tab
    (roster.dashboard_serializers.CastingSnippetSerializer).
    """

    # Published, in-prep concerts only. Closed and cancelled projects drop off, and
    # so do drafts: an unpublished concert has not been announced to its cast, so it
    # must not reveal who else is singing it.
    _OPEN_PROJECT_STATUSES: ClassVar[tuple[str, ...]] = ('ACTIVE',)

    @classmethod
    def get_ensemble(cls, user: object, request: "Request | None" = None) -> MyEnsembleDTO:
        from roster.models import ProjectPieceCasting, ProjectSoloAssignment

        me_artist = getattr(user, 'artist_profile', None)
        me = EnsembleMeDTO(
            # The word after the member's own name — their instrument for a
            # player — the same one the identity card and the call sheet print.
            voice_type_display=me_artist.role_label if me_artist is not None else None,
            is_active=bool(me_artist.is_active) if me_artist is not None else False,
            is_linked=me_artist is not None,
        )
        if me_artist is None:
            return MyEnsembleDTO(me=me, concerts=())

        # The pieces the caller themselves sings, across their open concerts, with
        # their own voice line per piece. This bounds the whole roster to "my pieces".
        my_castings = list(
            ProjectPieceCasting.objects.filter(
                participation__artist_id=me_artist.id,
                participation__status='CON',
                participation__is_deleted=False,
                participation__project__status__in=cls._OPEN_PROJECT_STATUSES,
                participation__project__is_deleted=False,
            ).select_related('participation__project')
        )
        # A named solo is a part in the piece too: a soloist with no choir seat
        # still sings with the people around them, and reads as "Solo" there.
        my_solos = list(
            ProjectSoloAssignment.objects.filter(
                participation__artist_id=me_artist.id,
                participation__status='CON',
                participation__is_deleted=False,
                project__status__in=cls._OPEN_PROJECT_STATUSES,
                project__is_deleted=False,
            )
        )
        if not my_castings and not my_solos:
            return MyEnsembleDTO(me=me, concerts=())

        my_pairs = {(c.participation.project_id, c.piece_id) for c in my_castings}
        my_pairs |= {(solo.project_id, solo.piece_id) for solo in my_solos}
        my_voice_lines: dict[tuple, set[str]] = {}
        for c in my_castings:
            my_voice_lines.setdefault((c.participation.project_id, c.piece_id), set()).add(c.voice_line)
        for solo in my_solos:
            my_voice_lines.setdefault((solo.project_id, solo.piece_id), set()).add(
                VoiceLine.SOLO.value
            )

        project_ids = {pid for pid, _ in my_pairs}
        piece_ids = {pid for _, pid in my_pairs}

        # Every confirmed singer cast on one of my pieces within one of my concerts.
        all_castings = (
            ProjectPieceCasting.objects.filter(
                participation__project_id__in=project_ids,
                piece_id__in=piece_ids,
                participation__status='CON',
                participation__is_deleted=False,
            )
            .select_related(
                'participation__artist__user__profile',
                'participation__project',
                'piece',
            )
        )

        vl_order = {value: idx for idx, (value, _) in enumerate(VoiceLine.choices)}

        # project_id → {title, date} and (project_id, piece_id) → {piece_title, voice_line → {artist_id → participation}}
        # The PARTICIPATION is kept rather than the artist alone: the section is
        # read in the order the conductor arranged it for that concert, and that
        # order lives on the seat, not on the person.
        projects: dict = {}
        pieces: dict = {}
        for casting in all_castings:
            key = (casting.participation.project_id, casting.piece_id)
            if key not in my_pairs:
                continue
            project = casting.participation.project
            projects.setdefault(
                project.id,
                {'title': project.title, 'date': project.date_time},
            )
            bucket = pieces.setdefault(key, {'title': casting.piece.title, 'voices': {}})
            members = bucket['voices'].setdefault(casting.voice_line, {})
            members.setdefault(casting.participation.artist_id, casting.participation)

        # Named soloists join the piece's "Solo" section once each, however many
        # passages they hold, beside anyone still on a legacy SOLO row.
        for solo in (
            ProjectSoloAssignment.objects.filter(
                project_id__in=project_ids,
                piece_id__in=piece_ids,
                participation__status='CON',
                participation__is_deleted=False,
            )
            .select_related('participation__artist__user__profile', 'project', 'piece')
        ):
            key = (solo.project_id, solo.piece_id)
            if key not in my_pairs or solo.participation is None:
                continue
            projects.setdefault(
                solo.project_id,
                {'title': solo.project.title, 'date': solo.project.date_time},
            )
            bucket = pieces.setdefault(key, {'title': solo.piece.title, 'voices': {}})
            members = bucket['voices'].setdefault(VoiceLine.SOLO.value, {})
            members.setdefault(solo.participation.artist_id, solo.participation)

        concerts = cls._build_concerts(
            user_artist_id=me_artist.id,
            my_pairs=my_pairs,
            my_voice_lines=my_voice_lines,
            projects=projects,
            pieces=pieces,
            vl_order=vl_order,
            labels=cls._section_labels(pieces),
            request=request,
        )
        return MyEnsembleDTO(me=me, concerts=concerts)

    @staticmethod
    def _section_labels(pieces: dict) -> dict[tuple, dict[str, str]]:
        """(project_id, piece_id) → voice code → display name.

        Each concert names its own sections: the arrangement it binds decides
        whether a tenor line is "Tenor" or "Tenor 1", and the same piece sung
        elsewhere from another edition may legitimately read differently.
        """
        from roster.queries.voice_naming import project_voice_labels

        return project_voice_labels(pieces.keys())

    @classmethod
    def _build_concerts(
        cls,
        *,
        user_artist_id: object,
        my_pairs: set,
        my_voice_lines: dict,
        projects: dict,
        pieces: dict,
        vl_order: dict,
        labels: dict[tuple, dict[str, str]],
        request: "Request | None",
    ) -> tuple[ConcertRosterDTO, ...]:
        # Deferred like every other roster import in this module — documents and
        # roster import each other at module scope.
        from roster.cast_order import participation_sort_key

        by_project: dict = {}
        for (project_id, piece_id), data in pieces.items():
            mine_lines = my_voice_lines.get((project_id, piece_id), set())
            piece_labels = labels.get((project_id, piece_id), {})
            sections = tuple(
                PieceVoiceSectionDTO(
                    voice_line=voice_line,
                    voice_line_display=piece_labels.get(voice_line, voice_line),
                    is_mine=voice_line in mine_lines,
                    members=tuple(
                        SectionMemberDTO(
                            artist_id=participation.artist.id,
                            first_name=participation.artist.first_name,
                            last_name=participation.artist.last_name,
                            avatar_thumb_url=cls._avatar_thumb_url(
                                participation.artist, request
                            ),
                            is_me=(participation.artist.id == user_artist_id),
                        )
                        for participation in sorted(
                            members.values(), key=participation_sort_key
                        )
                    ),
                )
                for voice_line, members in sorted(
                    data['voices'].items(), key=lambda kv: vl_order.get(kv[0], 99)
                )
            )
            by_project.setdefault(project_id, []).append(
                ConcertPieceDTO(piece_id=piece_id, title=data['title'], sections=sections)
            )

        concerts = [
            ConcertRosterDTO(
                project_id=project_id,
                title=projects[project_id]['title'],
                date=(
                    projects[project_id]['date'].isoformat()
                    if projects[project_id]['date'] is not None
                    else None
                ),
                pieces=tuple(sorted(piece_list, key=lambda p: p.title.lower())),
            )
            for project_id, piece_list in by_project.items()
        ]
        # Soonest concert first; undated last.
        concerts.sort(key=lambda c: (c.date is None, c.date or ''))
        return tuple(concerts)

    @staticmethod
    def _avatar_thumb_url(artist: object, request: "Request | None") -> str | None:
        """Mirror of ArtistBasicSerializer.get_avatar_thumb_url — small roster avatar."""
        profile = getattr(getattr(artist, 'user', None), 'profile', None)
        thumb = getattr(profile, 'avatar_thumb', None)
        if not thumb:
            return None
        if request is not None:
            return request.build_absolute_uri(thumb.url)
        return str(thumb.url)
