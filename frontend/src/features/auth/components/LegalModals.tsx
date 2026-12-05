/**
 * @file LegalModals.tsx
 * @description The Terms of Service or the Privacy Policy read in place, from
 * the sign-in and the activation form: a `SheetDialog` (alabaster, the sans
 * title, the date under it, the close button), the document scrolling inside.
 * `Drukuj` beside the close opens the printable `/panel/legal/:type` page,
 * since the dialog has no print styling of its own. Section bodies and the
 * document version live in LegalContent.tsx.
 * @module features/auth/components/LegalModals
 */

import React from "react";
import { useTranslation } from "react-i18next";
import { Printer } from "lucide-react";
import { SheetDialog } from "@/shared/ui/composites/SheetDialog";
import { Button } from "@/shared/ui/primitives/Button";
import {
  PrivacyContent,
  TermsContent,
  LEGAL_DOCS_UPDATED_DISPLAY,
} from "./LegalContent";

export interface LegalModalProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly type: "privacy" | "terms";
}

export const LegalModal = ({
  isOpen,
  onClose,
  type,
}: LegalModalProps): React.JSX.Element => {
  const { t } = useTranslation();

  const handleOpenPrintable = (): void => {
    window.open(`/panel/legal/${type}`, "_blank", "noopener");
  };

  return (
    <SheetDialog
      isOpen={isOpen}
      onClose={onClose}
      size="xl"
      anchor="record"
      title={
        type === "privacy"
          ? t("auth.legal.privacy.title")
          : t("auth.legal.terms.title")
      }
      description={t("auth.legal.common.last_updated", {
        date: LEGAL_DOCS_UPDATED_DISPLAY,
      })}
      actions={
        <Button
          variant="ghost"
          size="sm"
          onClick={handleOpenPrintable}
          className="max-sm:hidden"
          leftIcon={<Printer className="h-4 w-4" aria-hidden="true" />}
        >
          {t("auth.legal.common.print")}
        </Button>
      }
    >
      <div className="pb-6">
        {type === "privacy" ? <PrivacyContent /> : <TermsContent />}
      </div>
    </SheetDialog>
  );
};
