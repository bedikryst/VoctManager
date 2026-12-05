/**
 * @file LegalPage.tsx
 * @description Public, printable full-page view of a legal document (Terms of
 * Service or Privacy Policy). Satisfies the UŚUDE requirement that the terms
 * be retrievable and reproducible outside the app: linkable URL, plain
 * document layout, working print styling. Content comes from LegalContent.tsx,
 * the same source the sign-in's LegalModal renders.
 *
 * On screen the document is a sheet of paper on the desk, its back link and
 * print act on the desk above it; the title, then the date in a plain line. On
 * paper the chrome and the sheet's cast go and the page is white.
 * @module pages/auth/LegalPage
 */

import React from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useParams } from "react-router-dom";
import { ArrowLeft, Printer } from "lucide-react";
import { Heading, Text } from "@/shared/ui/primitives/typography";
import { Button } from "@/shared/ui/primitives/Button";
import {
  PrivacyContent,
  TermsContent,
  LEGAL_DOCS_UPDATED_DISPLAY,
} from "@features/auth/components/LegalContent";

export default function LegalPage(): React.JSX.Element {
  const { type } = useParams();
  const { t } = useTranslation();

  if (type !== "privacy" && type !== "terms") {
    return <Navigate to="/panel/legal/terms" replace />;
  }

  const title =
    type === "privacy"
      ? t("auth.legal.privacy.title")
      : t("auth.legal.terms.title");

  return (
    // `print:bg-white` is a literal on purpose: paper has no theme, so the
    // printable document leaves the ladder at the printer the same way the
    // score's page canvas does. A token here would print a member's dark stock.
    <div className="min-h-screen px-4 py-8 sm:px-6 sm:py-12 print:bg-white print:p-0">
      <div className="mx-auto w-full max-w-3xl">
        <div className="mb-6 flex items-center justify-between print:hidden">
          <Link
            to="/panel/login"
            className="group inline-flex items-center gap-2 rounded-chip text-ethereal-graphite transition-colors hover:text-ethereal-ink focus-ring"
          >
            <ArrowLeft
              className="h-4 w-4 transition-transform group-hover:-translate-x-0.5"
              aria-hidden="true"
            />
            <Text size="base" color="inherit" as="span">
              {t("auth.reset.back_to_login")}
            </Text>
          </Link>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => window.print()}
            leftIcon={<Printer className="h-4 w-4" aria-hidden="true" />}
          >
            {t("auth.legal.common.print")}
          </Button>
        </div>

        <article className="bg-ethereal-alabaster px-6 py-10 shadow-paper sm:px-12 sm:py-14 print:bg-white print:p-0 print:shadow-none">
          <header className="mx-auto mb-10 max-w-prose">
            <Heading as="h1" size="4xl" weight="medium" color="default">
              {title}
            </Heading>
            <Text size="base" color="graphite" className="mt-2">
              {t("auth.legal.common.last_updated", {
                date: LEGAL_DOCS_UPDATED_DISPLAY,
              })}
            </Text>
          </header>

          {type === "privacy" ? <PrivacyContent /> : <TermsContent />}
        </article>
      </div>
    </div>
  );
}
