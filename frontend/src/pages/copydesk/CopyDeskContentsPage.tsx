/**
 * @file CopyDeskContentsPage.tsx
 * @description The desk's front page: what the corpus contains, page by page,
 * and how much of it has been worked on. Default export required for the lazy
 * route.
 *
 * It answers the question an editor asked for by name — "what have I already
 * done" — and each row opens that page's text. The counts are what a returning
 * editor reads first: how big a page is and how much work stands on it are
 * plain type, while what is NEW and what has gone STALE wear a chip, because
 * those are the rows worth going back to.
 * @module pages/copydesk/CopyDeskContentsPage
 */

import React, { useMemo } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ExternalLink, HandCoins, Inbox } from "lucide-react";

import { CopyDeskPrimer } from "@/features/copydesk/components/CopyDeskPrimer";
import { ScopeContentsList } from "@/features/copydesk/components/ScopeContentsList";
import { commentModeHref } from "@/features/copydesk/lib/commentMode";
import { formatCount } from "@/features/copydesk/lib/scopeGroups";
import type { CopyDeskOutletContext } from "@/features/copydesk/components/CopyDeskWorkspace";
import { PageHeader } from "@/shared/ui/composites/PageHeader";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { StatLine, type StatLineItem } from "@/shared/ui/composites/StatLine";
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

  // One census, over the whole corpus, and the only place either figure is
  // stated: the cards below list their pages rather than counting them.
  const census: StatLineItem[] = [
    {
      id: "segments",
      value: formatCount(totalSegments, language),
      label: t("copy_desk.contents.segments", {
        count: totalSegments,
        defaultValue: "segmentów",
      }),
    },
    {
      id: "pages",
      value: formatCount(contents.scopes.length, language),
      label: t("copy_desk.contents.pages", {
        count: contents.scopes.length,
        defaultValue: "stron",
      }),
    },
  ];

  // `min-h-0`: the page sits in Biuro's sheet under the cover, so the
  // transition's own full-viewport floor would make every short state scroll.
  return (
    <PageTransition className="min-h-0">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 pb-16 pt-6">
        <PageHeader
          title={t("copy_desk.contents.title", "Teksty")}
          titleHighlight={t("copy_desk.contents.title_highlight", "serwisu")}
          rightContent={
            <div className="flex flex-wrap items-center justify-end gap-2">
              {/* A new tab, so the desk stays where the editor left it. */}
              <Button
                variant="secondary"
                size="sm"
                asChild
                rightIcon={<ExternalLink size={14} aria-hidden="true" />}
              >
                <a href={commentModeHref()} target="_blank" rel="noopener">
                  {t("copy_desk.contents.comment_mode", "Otwórz serwis w trybie uwag")}
                </a>
              </Button>
              {contents.is_reviewer && (
                <Button variant="secondary" size="sm" asChild>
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
                <Button
                  variant="secondary"
                  size="sm"
                  asChild
                  leftIcon={<HandCoins size={14} aria-hidden="true" />}
                >
                  <Link to="/panel/redakcja/zbiorka">
                    {t("copy_desk.collection.link", "Zbiórka")}
                  </Link>
                </Button>
              )}
            </div>
          }
        />

        {contents.scopes.length === 0 ? (
          <StatePanel
            icon={<Inbox size={22} aria-hidden="true" />}
            eyebrow={t("copy_desk.eyebrow", "Redakcja")}
            title={t("copy_desk.contents.empty_title", "Spis jest pusty")}
            description={t(
              "copy_desk.contents.empty_description",
              "Teksty serwisu jeszcze nie trafiły na desk. Korpus wchodzi tu osobnym krokiem, z repozytorium (copy:sync).",
            )}
          />
        ) : (
          <>
            <StatLine stats={census} />
            {/* Said once, because a page reporting 213 of something is
                otherwise a figure nobody can check: the desk counts rows, and
                one field of one page exists once per language. */}
            <Text size="sm" color="graphite">
              {t(
                "copy_desk.contents.segment_note",
                "Segment to jedno pole strony w jednym języku.",
              )}
            </Text>
            {/* Below the census and above the pages: an editor arriving for the
                first time needs the route their sentence takes before they need
                the list of pages, and one returning to finish a page scrolls
                past three lines. */}
            <CopyDeskPrimer />
            <ScopeContentsList scopes={contents.scopes} />
          </>
        )}
      </div>
    </PageTransition>
  );
}
