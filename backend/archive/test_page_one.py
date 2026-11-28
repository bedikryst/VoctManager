"""Page one: the top of an edition's first page, as the library row shows it."""

import shutil
import tempfile
from io import BytesIO
from unittest import skipUnless

from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.test import override_settings
from django.urls import reverse
from pypdf import PdfWriter
from rest_framework.test import APITestCase

from archive.models import Piece, ScoreEdition
from archive.services.page_one import render_page_one
from core.constants import AppRole
from core.models import UserProfile
from roster.infrastructure.pdf_raster import (
    PAGE_TOP_HEIGHT_PX,
    PAGE_TOP_WIDTH_PX,
    render_pdf_page_top,
)

try:
    import pypdfium2 as _pdfium  # noqa: F401

    _HAS_PDFIUM = True
except (ImportError, OSError):
    _HAS_PDFIUM = False


def _pdf_bytes(width: float, height: float) -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=width, height=height)
    buffer = BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


def _webp_size(raster: bytes) -> tuple[int, int]:
    from PIL import Image

    with Image.open(BytesIO(raster)) as image:
        assert image.format == "WEBP"
        return image.size


@skipUnless(_HAS_PDFIUM, "pypdfium2 is not installed on this host")
class PageTopRasterTests(APITestCase):
    def test_a_portrait_page_is_cut_to_the_slot(self) -> None:
        raster = render_pdf_page_top(_pdf_bytes(595, 842))
        self.assertEqual(_webp_size(raster), (PAGE_TOP_WIDTH_PX, PAGE_TOP_HEIGHT_PX))

    def test_a_wide_page_stands_on_white_in_the_same_slot(self) -> None:
        raster = render_pdf_page_top(_pdf_bytes(842, 200))
        self.assertEqual(_webp_size(raster), (PAGE_TOP_WIDTH_PX, PAGE_TOP_HEIGHT_PX))


@skipUnless(_HAS_PDFIUM, "pypdfium2 is not installed on this host")
class PageOneTests(APITestCase):
    def setUp(self) -> None:
        self.media = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.media, ignore_errors=True)
        override = override_settings(MEDIA_ROOT=self.media)
        override.enable()
        self.addCleanup(override.disable)

        manager = get_user_model().objects.create_user("librarian")
        UserProfile.objects.create(user=manager, role=AppRole.MANAGER)
        self.manager = manager
        self.piece = Piece.objects.create(title="Ave verum corpus")
        self.edition = ScoreEdition(piece=self.piece, original_filename="ave.pdf", sha256="a" * 64)
        self.edition.pdf_file.save("ave.pdf", ContentFile(_pdf_bytes(595, 842)), save=False)
        self.edition.save()

    def _stored_path(self) -> str:
        return str(self.edition.page_one.name or "")

    def test_render_stores_the_raster_and_the_list_links_it(self) -> None:
        self.assertTrue(render_page_one(self.edition))
        self.edition.refresh_from_db()
        self.assertTrue(self._stored_path().startswith("score_editions/page_one/"))

        self.client.force_authenticate(self.manager)
        listing = self.client.get(reverse("piece-detail", args=[self.piece.pk]))
        self.assertEqual(listing.status_code, 200)
        url = listing.data["editions"][0]["page_one"]
        file_name = self._stored_path().rsplit("/", 1)[-1]
        self.assertTrue(url.endswith(f"/page-one/?v={file_name}"), url)

        response = self.client.get(reverse("score-edition-page-one", args=[self.edition.pk]))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "image/webp")
        self.assertIn("immutable", response["Cache-Control"])
        self.assertEqual(
            _webp_size(b"".join(response.streaming_content)),  # type: ignore[attr-defined]
            (PAGE_TOP_WIDTH_PX, PAGE_TOP_HEIGHT_PX),
        )

    def test_a_second_render_leaves_one_file(self) -> None:
        render_page_one(self.edition)
        render_page_one(self.edition)
        _, files = self.edition.page_one.storage.listdir("score_editions/page_one")
        self.assertEqual(files, [self._stored_path().rsplit("/", 1)[-1]])

    def test_an_unreadable_pdf_leaves_the_slot_empty(self) -> None:
        self.edition.pdf_file.save("broken.pdf", ContentFile(b"%PDF-1.4 not really"), save=True)
        self.assertFalse(render_page_one(self.edition))
        self.edition.refresh_from_db()
        self.assertFalse(self.edition.page_one)

    def test_without_a_raster_the_list_says_null_and_the_route_404s(self) -> None:
        self.client.force_authenticate(self.manager)
        listing = self.client.get(reverse("piece-detail", args=[self.piece.pk]))
        self.assertIsNone(listing.data["editions"][0]["page_one"])
        response = self.client.get(reverse("score-edition-page-one", args=[self.edition.pk]))
        self.assertEqual(response.status_code, 404)

    def test_a_singer_is_refused(self) -> None:
        render_page_one(self.edition)
        singer = get_user_model().objects.create_user("alto")
        UserProfile.objects.create(user=singer, role=AppRole.ARTIST)
        self.client.force_authenticate(singer)
        response = self.client.get(reverse("score-edition-page-one", args=[self.edition.pk]))
        self.assertEqual(response.status_code, 403)
