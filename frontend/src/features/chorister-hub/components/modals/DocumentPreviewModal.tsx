/**
 * @file DocumentPreviewModal.tsx
 * @description A Niezbędnik PDF in the panel's viewer, for a singer's card and
 * Biuro's Niezbędnik alike. Only a PDF is previewed: a row opens anything else
 * in a new tab, so the viewer is never handed a file it cannot draw.
 * @module features/chorister-hub/components/modals/DocumentPreviewModal
 */

import React, { useCallback } from "react";

import { PdfViewerModal } from "@/shared/ui/composites/PdfViewerModal";

import { ChoristerHubService } from "../../api/chorister-hub.service";
import { documentFacts } from "../../knowledge-base/documentFacts";
import type { DocumentFileDTO } from "../../types/chorister-hub.dto";

interface DocumentPreviewModalProps {
  /** The PDF to show; null while the viewer is closed. */
  readonly previewDocument: DocumentFileDTO | null;
  readonly onClose: () => void;
}

export const DocumentPreviewModal = ({
  previewDocument,
  onClose,
}: DocumentPreviewModalProps): React.JSX.Element => {
  const documentId = previewDocument?.id ?? null;
  const fetchBlob = useCallback(
    (): Promise<Blob> =>
      documentId ? ChoristerHubService.fetchDocumentBlob(documentId) : Promise.reject(new Error("No document")),
    [documentId],
  );

  return (
    <PdfViewerModal
      isOpen={previewDocument !== null}
      title={previewDocument?.title ?? ""}
      subtitle={previewDocument ? documentFacts(previewDocument).join(", ") : undefined}
      fileName={previewDocument?.title}
      fetchBlob={documentId ? fetchBlob : null}
      docKey={documentId ?? undefined}
      onClose={onClose}
    />
  );
};
