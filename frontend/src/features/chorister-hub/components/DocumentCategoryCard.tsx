/**
 * @file DocumentCategoryCard.tsx
 * @description One Niezbędnik category and its documents, as a singer reads
 * them on Moja karta: a PDF opens in the viewer, anything else in a new tab,
 * and every document downloads. Inside a manager's preview of a member the
 * rows only show which documents the member's shelf carries.
 * @module features/chorister-hub/components/DocumentCategoryCard
 */
import React from "react";
import { useTranslation } from "react-i18next";
import { BookOpen, Download, Eye, FileText } from "lucide-react";

import { useArtistPreview } from "@/app/providers/ArtistPreviewProvider";
import { INERT_SURFACE } from "@/shared/ui/primitives/inertSurface";
import { GlassCard } from "@/shared/ui/composites/GlassCard";
import { Button } from "@/shared/ui/primitives/Button";
import { Heading, Text, Caption } from "@/shared/ui/primitives/typography";
import { cn } from "@/shared/lib/utils";
import { CATEGORY_ICONS } from "../knowledge-base/categoryIcons";
import { documentFacts, isPdfDocument } from "../knowledge-base/documentFacts";
import type { DocumentCategoryDTO, DocumentFileDTO } from "../types/chorister-hub.dto";

interface DocumentRowProps {
  readonly doc: DocumentFileDTO;
  readonly onPreview: (doc: DocumentFileDTO) => void;
}

const DocumentRow = ({ doc, onPreview }: DocumentRowProps): React.JSX.Element => {
  const { t } = useTranslation();
  const isPdf = isPdfDocument(doc);
  // A preview answers WHICH documents the member's shelf carries — the row is
  // the answer. Opening or downloading one is the manager's own act, on the
  // manager's own device, and belongs to their surfaces rather than to a screen
  // that only looks.
  const { isPreview } = useArtistPreview();
  return (
    <GlassCard
      variant="light"
      padding="none"
      isHoverable={false}
      className={cn(
        "group/file p-4 transition-colors",
        isPreview
          ? INERT_SURFACE
          : "cursor-pointer active:scale-[0.99] hover:bg-ethereal-parchment/30",
      )}
      contentClassName="flex-row items-stretch justify-between"
      onClick={
        isPreview
          ? undefined
          : () => (isPdf ? onPreview(doc) : window.open(doc.file_url, "_blank", "noopener,noreferrer"))
      }
    >
      <div className="flex items-start gap-4 overflow-hidden pr-4 flex-1 min-w-0">
        <div className="w-10 h-10 rounded-xl flex items-center justify-center border border-ethereal-incense/20 bg-ethereal-alabaster text-ethereal-graphite group-hover/file:bg-ethereal-ink group-hover/file:text-ethereal-marble group-hover/file:border-transparent transition-colors shrink-0 shadow-sm">
          <FileText size={16} aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1 pt-0.5">
          <Text size="sm" weight="semibold" className="text-ethereal-ink block wrap-break-word" title={doc.title}>
            {doc.title}
          </Text>
          <Caption color="muted" className="mt-1 block">
            {documentFacts(doc).join(", ")}
          </Caption>
        </div>
      </div>

      {/* No second dimming here: the card above already carries it, and two
          coats of 55% sink the row below the one beside it. */}
      <div inert={isPreview} className="flex items-center gap-1 self-center shrink-0">
        {isPdf && (
          <Button
            variant="ghost"
            size="icon"
            onClick={(e) => {
              e.stopPropagation();
              onPreview(doc);
            }}
            aria-label={t("chorister_hub.category.preview_aria", "Preview {{title}}", { title: doc.title })}
          >
            <Eye size={15} aria-hidden="true" />
          </Button>
        )}
        <Button variant="ghost" size="icon" asChild>
          <a
            href={doc.file_url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            aria-label={t("chorister_hub.category.download_aria", "Download {{title}}", { title: doc.title })}
          >
            <Download size={16} aria-hidden="true" />
          </a>
        </Button>
      </div>
    </GlassCard>
  );
};

interface DocumentCategoryCardProps {
  readonly category: DocumentCategoryDTO;
  readonly onPreviewDocument: (doc: DocumentFileDTO) => void;
}

export const DocumentCategoryCard = ({
  category,
  onPreviewDocument,
}: DocumentCategoryCardProps): React.JSX.Element => {
  const IconComponent = CATEGORY_ICONS[category.icon_key] ?? BookOpen;
  const { t } = useTranslation();
  return (
    <GlassCard
      variant="ethereal"
      padding="lg"
      isHoverable={false}
      className="flex flex-col h-full group relative overflow-hidden"
    >
      <div className="absolute -right-6 -top-6 opacity-5 pointer-events-none text-ethereal-ink" aria-hidden="true">
        <IconComponent size={96} />
      </div>

      <div className="relative z-10 flex flex-col flex-1">
        <div className="flex items-start gap-4 mb-5">
          <div className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border border-ethereal-gold/20 bg-ethereal-gold/10 text-ethereal-gold shadow-sm">
            <IconComponent size={20} aria-hidden="true" />
          </div>
          <div>
            <Heading size="lg" className="tracking-tight text-ethereal-ink">
              {category.name}
            </Heading>
            {category.description && (
              <Text size="xs" color="muted" className="mt-1 leading-relaxed max-w-xs">
                {category.description}
              </Text>
            )}
          </div>
        </div>

        <div className={cn("mt-auto pt-4 space-y-3", category.documents.length === 0 && "pt-0")}>
          {category.documents.length === 0 && (
            <Text size="sm" color="muted" className="text-center py-4">
              {t("chorister_hub.category.no_documents", "No documents available.")}
            </Text>
          )}
          {category.documents.map((doc) => (
            <DocumentRow key={doc.id} doc={doc} onPreview={onPreviewDocument} />
          ))}
        </div>
      </div>
    </GlassCard>
  );
};
