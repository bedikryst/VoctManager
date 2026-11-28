"""
@file pdf_raster.py
@description Page rasteriser for score PDFs. Two products: a WebP thumbnail of every
    page for the score-book build cockpit, so the conductor can *see* where the music
    starts and trim the publisher's front matter by eye; and the top of page one,
    cropped to the library row's slot, which is the face a piece wears in the list.
    Pure CPU, no AI, never mutates the source. Isolated in the infrastructure layer
    (like the WeasyPrint adapter) so the rasteriser engine can be swapped without
    touching domain logic, and so its native dependency loads lazily: a host without
    PDFium degrades (manual page numbers in the cockpit, an empty slot in the list)
    instead of failing.
@module roster/infrastructure/pdf_raster
"""

from __future__ import annotations

import logging
from io import BytesIO
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from PIL.Image import Image

logger = logging.getLogger(__name__)

# Thumbnails exist to let the conductor *recognise* a page (publisher front matter
# vs the first system of music), not to read it. A small width keeps the rendered
# manifest light and the round-trip fast.
DEFAULT_THUMBNAIL_WIDTH_PX = 150
# A scanned full score can run to dozens of pages; cap the strip so one runaway
# edition cannot rasterise hundreds of bitmaps into a single response.
MAX_THUMBNAIL_PAGES = 80
# WebP encode quality — high enough to tell staves from text at thumbnail size,
# low enough that an 80-page edition stays well under a megabyte in the manifest.
_WEBP_QUALITY = 72

# The library row's slot for page one is 86 x 62 CSS px (`.ai/04_design_system.md`,
# "The score as the library's face"); the raster is twice that, for a dense screen.
PAGE_TOP_WIDTH_PX = 172
PAGE_TOP_HEIGHT_PX = 124
# Engraving at this width is hairlines: rendered straight to 172 px, a staff line
# falls between pixels and greys out. Rendering larger and downsampling keeps it.
_PAGE_TOP_SUPERSAMPLE = 3
_PAGE_TOP_QUALITY = 80


class PdfRasterDependencyError(RuntimeError):
    """Raised when the PDFium rasteriser cannot be loaded on this host, so callers
    can degrade gracefully instead of surfacing a 500."""


class PdfRasterError(RuntimeError):
    """Raised when PDFium cannot open or draw the document (a damaged or
    encrypted file, or one with no pages)."""


def _pdfium() -> Any:
    try:
        import pypdfium2 as pdfium
    except (ImportError, OSError) as exc:
        raise PdfRasterDependencyError(
            "pypdfium2 is unavailable or its native library could not be loaded."
        ) from exc
    return pdfium


def _render_page(page: Any, width_px: float) -> Image:
    """One page as an RGB image ``width_px`` wide, never upscaled past 4x."""
    page_width = float(page.get_size()[0]) or 1.0
    bitmap = page.render(scale=min(width_px / page_width, 4.0))
    try:
        image = bitmap.to_pil()
    finally:
        bitmap.close()
    return _flatten_onto_white(image)


def _flatten_onto_white(image: Image) -> Image:
    # Engraving is black-on-white, so an alpha channel only inflates the WebP and
    # risks a black background in some viewers.
    from PIL import Image as PilImage

    if image.mode in ("RGBA", "LA", "P"):
        background = PilImage.new("RGB", image.size, (255, 255, 255))
        rgba = image.convert("RGBA")
        background.paste(rgba, mask=rgba.split()[-1])
        return background
    return image.convert("RGB")


def _webp(image: Image, quality: int) -> bytes:
    buffer = BytesIO()
    image.save(buffer, format="WEBP", quality=quality, method=6)
    return buffer.getvalue()


def render_pdf_thumbnails(
    pdf_bytes: bytes,
    *,
    width_px: int = DEFAULT_THUMBNAIL_WIDTH_PX,
    max_pages: int = MAX_THUMBNAIL_PAGES,
) -> list[bytes]:
    """
    Rasterise each page of a PDF to a small WebP thumbnail — one ``bytes`` blob per
    page, in page order, capped at ``max_pages``.

    Raises ``PdfRasterDependencyError`` when PDFium is unavailable so the cockpit
    can fall back to manual page-number entry rather than failing the request.
    """
    pdfium = _pdfium()
    pdf = pdfium.PdfDocument(pdf_bytes)
    try:
        thumbnails: list[bytes] = []
        for index in range(min(len(pdf), max_pages)):
            page = pdf[index]
            try:
                image = _render_page(page, width_px)
            finally:
                page.close()
            thumbnails.append(_webp(image, _WEBP_QUALITY))
        return thumbnails
    finally:
        pdf.close()


def render_pdf_page_top(
    pdf_bytes: bytes,
    *,
    width_px: int = PAGE_TOP_WIDTH_PX,
    height_px: int = PAGE_TOP_HEIGHT_PX,
) -> bytes:
    """
    The top of a PDF's first page as a ``width_px`` x ``height_px`` WebP: the page
    scaled to the width and cut at the height, so a title and the first system
    show. A page shorter than the cut (a wide landscape one) stands on white.

    Raises ``PdfRasterDependencyError`` when PDFium is unavailable and
    ``PdfRasterError`` when the document cannot be drawn.
    """
    pdfium = _pdfium()
    from PIL import Image as PilImage

    try:
        pdf = pdfium.PdfDocument(pdf_bytes)
    except pdfium.PdfiumError as exc:
        raise PdfRasterError(str(exc)) from exc
    try:
        if len(pdf) == 0:
            raise PdfRasterError("The document has no pages.")
        page = pdf[0]
        try:
            large = _render_page(page, width_px * _PAGE_TOP_SUPERSAMPLE)
        except pdfium.PdfiumError as exc:
            raise PdfRasterError(str(exc)) from exc
        finally:
            page.close()
    finally:
        pdf.close()

    scaled_height = max(1, round(large.height * width_px / large.width))
    scaled = large.resize((width_px, scaled_height), PilImage.Resampling.LANCZOS)
    top = scaled.crop((0, 0, width_px, min(scaled_height, height_px)))
    canvas = PilImage.new("RGB", (width_px, height_px), (255, 255, 255))
    canvas.paste(top, (0, 0))
    return _webp(canvas, _PAGE_TOP_QUALITY)


__all__ = [
    "DEFAULT_THUMBNAIL_WIDTH_PX",
    "MAX_THUMBNAIL_PAGES",
    "PAGE_TOP_HEIGHT_PX",
    "PAGE_TOP_WIDTH_PX",
    "PdfRasterDependencyError",
    "PdfRasterError",
    "render_pdf_page_top",
    "render_pdf_thumbnails",
]
