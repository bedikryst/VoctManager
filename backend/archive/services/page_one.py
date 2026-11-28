"""
@file page_one.py
@description The library's face of an edition: the top of its first page, kept as a
    small WebP beside the PDF, so a list of two hundred pieces never opens a PDF to
    draw its rows. The pipeline renders it when it first reads an upload, and the
    migration that added the field rendered it for every edition uploaded before.
    A failure leaves the field empty, which the list draws as the empty slot of a
    piece without a score, and never stops an ingestion.
@module archive/services/page_one
"""

from __future__ import annotations

import hashlib
import logging

from django.core.files.base import ContentFile

from archive.models import ScoreEdition
from roster.infrastructure.pdf_raster import (
    PdfRasterDependencyError,
    PdfRasterError,
    render_pdf_page_top,
)

logger = logging.getLogger(__name__)


def render_page_one(edition: ScoreEdition) -> bool:
    """Render and store ``edition``'s page one; True when the field now holds it."""
    if not edition.pdf_file:
        return False
    try:
        with edition.pdf_file.open('rb') as handle:
            raster = render_pdf_page_top(handle.read())
    except PdfRasterDependencyError:
        logger.warning("page_one_unavailable edition=%s: PDFium is not loaded", edition.pk)
        return False
    except (PdfRasterError, OSError) as exc:
        logger.warning("page_one_failed edition=%s err=%s", edition.pk, exc)
        return False

    # The name carries the raster's own digest: the list's URL is versioned by
    # it, so a browser that keeps the image for good still sees a new render.
    if edition.page_one:
        edition.page_one.delete(save=False)
    digest = hashlib.sha256(raster).hexdigest()[:12]
    edition.page_one.save(f"{edition.pk}-{digest}.webp", ContentFile(raster), save=False)
    edition.save(update_fields=['page_one'])
    return True


__all__ = ["render_page_one"]
