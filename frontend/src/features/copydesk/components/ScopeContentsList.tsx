/**
 * @file ScopeContentsList.tsx
 * @description The contents list — every page of the corpus with its counts,
 * in the two halves the desk is actually read in. Each row is the way into that
 * page's text.
 *
 * **The division is the surface's whole argument.** An editor arrives asking
 * where there is something they have not looked at, and the list answers before
 * they have read a title: pages they have never declared read, or that have
 * moved since they did, sit above; everything else sits below with the date it
 * was read. Neither half is a state anybody maintains — both are comparisons
 * against one watermark per page, so a page leaves the top half by being read
 * and comes back on its own when the site's text moves under it.
 *
 * Each half is a section on the sheet (`SectionLabel`) over `RecordRow`s. A
 * page's size, the work already done on it and the day it was read are facts,
 * so they are the row's byline. What is NEW, what has CHANGED, and what has
 * gone stale under an edited Polish are exceptions: they are the row's chips,
 * and a page nobody has touched says nothing beyond how big it is. A concert
 * is a titled work and reads in the serif; a page of the site (the home page,
 * the vault) is named in the sans.
 * @module features/copydesk/components/ScopeContentsList
 */

import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { RecordList, RecordRow } from "@/shared/ui/composites/RecordList";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { Badge } from "@/shared/ui/primitives/Badge";
import { Text } from "@/shared/ui/primitives/typography";

import { formatCount, scopeFamily, seenOnDate, splitScopes } from "../lib/scopeGroups";
import type { CopyDeskScopeSummary } from "../types/copydesk.dto";

interface ScopeContentsListProps {
  readonly scopes: readonly CopyDeskScopeSummary[];
}

export const ScopeContentsList = ({ scopes }: ScopeContentsListProps): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const language = i18n.language || "pl";
  const { pending, reviewed } = useMemo(() => splitScopes(scopes, language), [scopes, language]);
  const pendingTitle = t("copy_desk.contents.pending_title", "Do przejrzenia");
  const reviewedTitle = t("copy_desk.contents.reviewed_title", "Przejrzane");

  return (
    <div className="flex flex-col gap-12">
      <section>
        <SectionLabel count={pending.length > 0 ? pending.length : undefined}>{pendingTitle}</SectionLabel>
        {pending.length === 0 ? (
          // The resting case, and it earns a sentence rather than an empty
          // gap: an editor who has read everything should be told so, not
          // left wondering whether the list failed to load.
          <div className="max-w-2xl border-t border-hairline pt-4">
            <Text weight="medium">
              {t("copy_desk.contents.pending_empty_title", "Przejrzałeś wszystko")}
            </Text>
            <Text color="muted" className="mt-1 text-pretty">
              {t(
                "copy_desk.contents.pending_empty_description",
                "Żadna strona nie zmieniła się od czasu, kiedy ją czytałeś. Wrócą tu same, kiedy tekst serwisu się ruszy.",
              )}
            </Text>
          </div>
        ) : (
          <RecordList label={pendingTitle}>
            {pending.map((scope) => (
              <ScopeRow key={scope.scope} scope={scope} language={language} />
            ))}
          </RecordList>
        )}
      </section>

      {reviewed.length > 0 && (
        <section>
          <SectionLabel count={reviewed.length}>{reviewedTitle}</SectionLabel>
          <RecordList label={reviewedTitle}>
            {reviewed.map((scope) => (
              <ScopeRow key={scope.scope} scope={scope} language={language} />
            ))}
          </RecordList>
        </section>
      )}
    </div>
  );
};

interface ScopeRowProps {
  readonly scope: CopyDeskScopeSummary;
  readonly language: string;
}

const ScopeRow = ({ scope, language }: ScopeRowProps): React.JSX.Element => {
  const { t } = useTranslation();

  const facts: string[] = [
    `${formatCount(scope.segments, language)} ${t("copy_desk.contents.segments", {
      count: scope.segments,
      defaultValue: "segmentów",
    })}`,
  ];
  if (scope.touched > 0) {
    facts.push(
      `${formatCount(scope.touched, language)} ${t("copy_desk.contents.touched", {
        count: scope.touched,
        defaultValue: "ruszonych",
      })}`,
    );
  }
  if (scope.accepted > 0) {
    facts.push(
      `${formatCount(scope.accepted, language)} ${t("copy_desk.contents.accepted", {
        count: scope.accepted,
        defaultValue: "przyjętych",
      })}`,
    );
  }
  if (scope.seen_at !== null) {
    facts.push(
      t("copy_desk.contents.seen_fact", {
        date: seenOnDate(scope.seen_at, language),
        defaultValue: "przejrzane {{date}}",
      }),
    );
  }

  const flags = [
    // On a page never marked read everything is new, and the chip would only
    // repeat the byline's size.
    scope.seen_at !== null && scope.new > 0 && (
      <Badge key="new" variant="incense">
        {t("copy_desk.contents.new_badge", "{{count}} nowych", { count: scope.new })}
      </Badge>
    ),
    // Not "new" and not "broken": text that was already on the page when this
    // reader went through it, and has moved since.
    scope.changed > 0 && (
      <Badge key="changed" variant="incense">
        {t("copy_desk.contents.changed_badge", "{{count}} zmienionych", { count: scope.changed })}
      </Badge>
    ),
    // Ink, not crimson: a translation whose Polish has moved is work waiting,
    // not something broken. It sits on rows in BOTH halves — being read does
    // not clear it, which is why it takes no part in deciding the half.
    scope.stale > 0 && (
      <Badge key="stale" variant="ink">
        {t("copy_desk.contents.stale_badge", "{{count}} nieaktualnych", { count: scope.stale })}
      </Badge>
    ),
  ].filter(Boolean);

  return (
    <RecordRow
      open={{ to: `/panel/redakcja/${scope.scope}` }}
      title={scope.label || scope.scope}
      voice={scopeFamily(scope.scope) === "concert" ? "work" : "name"}
      flags={flags.length > 0 ? flags : undefined}
      facts={facts}
    />
  );
};
