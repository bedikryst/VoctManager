/**
 * @file KnowledgeBaseModule.tsx
 * @description Niezbędnik as a singer reads it on Moja karta: the categories
 * they may see, each with its documents to open or download. The management
 * keeps it in Biuro (`KnowledgeBasePage`).
 * @module features/chorister-hub/components/KnowledgeBaseModule
 */
import React from "react";
import { Library } from "lucide-react";
import { useTranslation } from "react-i18next";

import { GlassCard } from "@/shared/ui/composites/GlassCard";
import { Heading, Text } from "@/shared/ui/primitives/typography";
import { useDocumentCategories } from "../api/chorister-hub.queries";
import { DocumentCategoryCard } from "./DocumentCategoryCard";
import type { DocumentFileDTO } from "../types/chorister-hub.dto";

interface KnowledgeBaseModuleProps {
  readonly onPreviewDocument: (doc: DocumentFileDTO) => void;
}

export const KnowledgeBaseModule = ({ onPreviewDocument }: KnowledgeBaseModuleProps): React.JSX.Element => {
  const { t } = useTranslation();
  const { data: categories } = useDocumentCategories();

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-ethereal-gold/10 border border-ethereal-gold/20 flex items-center justify-center text-ethereal-gold">
          <Library size={18} aria-hidden="true" />
        </div>
        <div>
          <Heading size="xl" className="tracking-tight">
            {t("chorister_hub.knowledge_base.title", "Niezbędnik")}
          </Heading>
          <Text size="xs" color="muted">
            {t("chorister_hub.knowledge_base.subtitle", "Regulaminy, zasady i dokumenty zespołu")}
          </Text>
        </div>
      </div>

      {categories.length === 0 ? (
        <GlassCard variant="ethereal" padding="lg" className="text-center py-12">
          <Library size={32} className="mx-auto text-ethereal-graphite/30 mb-3" aria-hidden="true" />
          <Text color="muted">
            {t("chorister_hub.knowledge_base.empty", "No document categories have been configured.")}
          </Text>
        </GlassCard>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {categories.map((category) => (
            <DocumentCategoryCard key={category.id} category={category} onPreviewDocument={onPreviewDocument} />
          ))}
        </div>
      )}
    </div>
  );
};
