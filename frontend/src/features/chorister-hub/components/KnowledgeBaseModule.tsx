/**
 * @file KnowledgeBaseModule.tsx
 * @description Niezbędnik as a singer reads it on Moja karta, in the grammar
 * Biuro's Niezbędnik keeps it (`KnowledgeBasePage`): each category a section
 * of the sheet under its label and description, each document a row. A row
 * opens its document (a PDF in the viewer, anything else in a new tab) and
 * carries one action, the download. A category with nothing in it is left out:
 * an empty heading tells a singer nothing. Inside a manager's preview of a
 * member the rows only show which documents the member's shelf carries, so
 * they open nothing and offer nothing.
 * @module features/chorister-hub/components/KnowledgeBaseModule
 */
import React from "react";
import { Download } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useArtistPreview } from "@/app/providers/ArtistPreviewProvider";
import { RecordList, RecordRow, recordActionClass } from "@/shared/ui/composites/RecordList";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { Button } from "@/shared/ui/primitives/Button";
import { Text } from "@/shared/ui/primitives/typography";
import { useDocumentCategories } from "../api/chorister-hub.queries";
import { documentFacts, isPdfDocument } from "../knowledge-base/documentFacts";
import type { DocumentFileDTO } from "../types/chorister-hub.dto";

interface KnowledgeBaseModuleProps {
  readonly onPreviewDocument: (doc: DocumentFileDTO) => void;
}

export const KnowledgeBaseModule = ({ onPreviewDocument }: KnowledgeBaseModuleProps): React.JSX.Element => {
  const { t } = useTranslation();
  const { data: categories } = useDocumentCategories();
  const { isPreview } = useArtistPreview();
  const shelves = categories.filter((category) => category.documents.length > 0);

  const open = (doc: DocumentFileDTO): void => {
    if (isPdfDocument(doc)) onPreviewDocument(doc);
    else window.open(doc.file_url, "_blank", "noopener,noreferrer");
  };

  if (shelves.length === 0) {
    return (
      <Text as="p" size="md" color="graphite">
        {t("chorister_hub.knowledge_base.empty", "W Niezbędniku nie ma jeszcze dokumentów.")}
      </Text>
    );
  }

  return (
    <div className="flex flex-col gap-10">
      {shelves.map((category) => {
        const headingId = `kb-shelf-${category.id}`;
        return (
          <section key={category.id} aria-labelledby={headingId}>
            <SectionLabel id={headingId} count={category.documents.length} className="mb-1">
              {category.name}
            </SectionLabel>
            {category.description && (
              <Text as="p" size="sm" color="muted" className="mb-3 max-w-2xl">
                {category.description}
              </Text>
            )}
            <RecordList label={category.name}>
              {category.documents.map((doc) => (
                <RecordRow
                  key={doc.id}
                  open={isPreview ? undefined : { onOpen: () => open(doc) }}
                  title={doc.title}
                  voice="name"
                  facts={documentFacts(doc)}
                  actions={
                    isPreview ? undefined : (
                      <Button variant="icon" size="icon" asChild className={recordActionClass}>
                        <a
                          href={doc.file_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={t("chorister_hub.category.download_aria", "Pobierz: {{title}}", {
                            title: doc.title,
                          })}
                        >
                          <Download size={16} aria-hidden="true" />
                        </a>
                      </Button>
                    )
                  }
                />
              ))}
            </RecordList>
          </section>
        );
      })}
    </div>
  );
};
