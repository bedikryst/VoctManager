/**
 * @file CopyDeskContentsPage.tsx
 * @description The desk's front page: what the corpus contains, page by page,
 * and how much of it has been worked on. Default export required for the lazy
 * route.
 *
 * It answers the question an editor asked for by name — "what have I already
 * done" — and each row opens that page's text. The head says the corpus's
 * size in one muted line under the title, its acts are the ways out of the
 * list (the site in comment mode; for the publisher the review and the
 * collection), and the gold is `Skończyłem` while this visit holds work the
 * publisher has not been told of. The route a sentence takes to the site
 * stands under the list.
 * @module pages/copydesk/CopyDeskContentsPage
 */

import React, { useMemo } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ExternalLink } from "lucide-react";

import { CopyDeskPrimer } from "@/features/copydesk/components/CopyDeskPrimer";
import { DeskNotice } from "@/features/copydesk/components/DeskNotice";
import { ScopeContentsList } from "@/features/copydesk/components/ScopeContentsList";
import { SittingClosure } from "@/features/copydesk/components/SittingClosure";
import { commentModeHref } from "@/features/copydesk/lib/commentMode";
import { formatCount } from "@/features/copydesk/lib/scopeGroups";
import type { CopyDeskOutletContext } from "@/features/copydesk/components/CopyDeskWorkspace";
import { SheetHead } from "@/shared/ui/composites/SheetHead";
import { Button } from "@/shared/ui/primitives/Button";
import { Text } from "@/shared/ui/primitives/typography";
import { PageTransition } from "@/shared/ui/kinematics/PageTransition";

export default function CopyDeskContentsPage(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const { contents } = useOutletContext<CopyDeskOutletContext>();
  const language = i18n.language || "pl";

  const totalSegments = useMemo(
    () => contents.scopes.reduce((total, scope) => total + scope.segments, 0),
    [contents.scopes],
  );

  // The same figure the queue counts — a segment with an open proposal — so the
  // way in can say how much is waiting without a second request. Silent at zero:
  // a reviewer with nothing to settle is the resting case.
  const waiting = useMemo(
    () => contents.scopes.reduce((total, scope) => total + scope.touched, 0),
    [contents.scopes],
  );

  const title = t("copy_desk.contents.title", "Teksty serwisu");

  if (contents.scopes.length === 0) {
    return (
      <PageTransition className="min-h-0">
        <DeskNotice
          title={t("copy_desk.contents.empty_title", "Spis jest pusty")}
          description={t(
            "copy_desk.contents.empty_description",
            "Teksty serwisu jeszcze nie trafiły na desk. Korpus wchodzi tu osobnym krokiem, z repozytorium (copy:sync).",
          )}
        />
      </PageTransition>
    );
  }

  // One census, over the whole corpus, and the only place either figure is
  // stated; the segment explained in the same line, because a page reporting
  // 213 of something is otherwise a figure nobody can check: the desk counts
  // rows, and one field of one page exists once per language.
  const census = [
    `${formatCount(contents.scopes.length, language)} ${t("copy_desk.contents.pages", {
      count: contents.scopes.length,
      defaultValue: "stron",
    })}`,
    `${formatCount(totalSegments, language)} ${t("copy_desk.contents.segments", {
      count: totalSegments,
      defaultValue: "segmentów",
    })}`,
  ].join(", ");

  // `min-h-0`: the page sits in Biuro's sheet under the cover, so the
  // transition's own full-viewport floor would make every short state scroll.
  return (
    <PageTransition className="min-h-0">
      <SheetHead
        title={title}
        actions={
          // A row of its own under the title on a phone (`flex-1` makes the
          // head give it the full width), where the acts wrap; at their
          // natural width beside the title from `md`.
          <div className="flex flex-1 flex-wrap items-center gap-2 md:flex-none">
            {/* A new tab, so the desk stays where the editor left it. */}
            <Button variant="outline" asChild rightIcon={<ExternalLink size={14} aria-hidden="true" />}>
              <a href={commentModeHref()} target="_blank" rel="noopener">
                {t("copy_desk.contents.comment_mode", "Otwórz serwis w trybie uwag")}
              </a>
            </Button>
            {contents.is_reviewer && (
              <Button variant="outline" asChild>
                <Link to="/panel/redakcja/przeglad">
                  {waiting > 0
                    ? t("copy_desk.review.link_count", {
                        count: waiting,
                        defaultValue: "Przegląd zmian ({{count}})",
                      })
                    : t("copy_desk.review.link", "Przegląd zmian")}
                </Link>
              </Button>
            )}
            {/* The collection page is staff only, and `is_reviewer` is the
                server's staff answer, so the way in shows for exactly the
                accounts the endpoint admits. */}
            {contents.is_reviewer && (
              <Button variant="outline" asChild>
                <Link to="/panel/redakcja/zbiorka">{t("copy_desk.collection.link", "Zbiórka")}</Link>
              </Button>
            )}
            <SittingClosure />
          </div>
        }
      />
      <Text color="muted" className="-mt-1.5 mb-10 max-w-2xl text-pretty">
        {`${census}. ${t("copy_desk.contents.segment_note", "Segment to jedno pole strony w jednym języku.")}`}
      </Text>

      <ScopeContentsList scopes={contents.scopes} />

      <div className="mt-14 pb-8">
        <CopyDeskPrimer />
      </div>
    </PageTransition>
  );
}
