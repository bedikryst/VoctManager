/**
 * @file CopyDeskCollectionPage.tsx
 * @description `/panel/redakcja/zbiorka` — where the people who see the money arrive
 * (Zrzutka, the bank statement, cash) bring the vault's collection figure up to
 * date themselves. Default export required for the lazy route.
 *
 * It lives in the desk because that is where these editors already work, but it
 * is not copy: a save is live backend data that reaches the site within a
 * minute, with no review, no `copy:apply` and no deploy. Staff only, which is a
 * narrower gate than the desk's own; an editor who reaches the address without
 * it is refused here, inside the desk. Laid as the desk's other pages are:
 * under the back link, the title, what the vault prints now, then the form's
 * sections and the trail of changes on the page's left edge.
 * @module pages/copydesk/CopyDeskCollectionPage
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { useCollectionDesk } from "@/features/copydesk/api/collection.queries";
import { CollectionForm } from "@/features/copydesk/components/CollectionForm";
import { CollectionHistory } from "@/features/copydesk/components/CollectionHistory";
import { CopyDeskAccessRefusal } from "@/features/copydesk/components/CopyDeskAccessRefusal";
import { DeskNotice } from "@/features/copydesk/components/DeskNotice";
import {
  effectiveGoal,
  formatPln,
  goalPercent,
} from "@/features/copydesk/lib/collection";
import { formatCount } from "@/features/copydesk/lib/scopeGroups";
import { parseApiError } from "@/shared/api/errors";
import { SheetHead } from "@/shared/ui/composites/SheetHead";
import { StatLine, type StatLineItem } from "@/shared/ui/composites/StatLine";
import { Text } from "@/shared/ui/primitives/typography";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { PageTransition } from "@/shared/ui/kinematics/PageTransition";

export default function CopyDeskCollectionPage(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const language = i18n.language || "pl";
  const { data: desk, isLoading, error, refetch } = useCollectionDesk();

  if (!desk) {
    const { kind } = parseApiError(error);
    return (
      <PageTransition className="min-h-0">
        {isLoading ? (
          <EtherealLoader fullHeight={false} />
        ) : kind === "permission" || kind === "auth" ? (
          <DeskNotice
            title={t("copy_desk.collection.refused_title", "Zbiórkę prowadzą administratorzy")}
            description={t(
              "copy_desk.collection.refused_description",
              "Ta strona zmienia kwotę, którą widzi każdy odwiedzający, więc mają do niej dostęp tylko konta administratorów.",
            )}
          />
        ) : (
          <CopyDeskAccessRefusal error={error} onRetry={() => void refetch()} />
        )}
      </PageTransition>
    );
  }

  const percent = goalPercent(desk);
  // The figure the vault prints, stated once and above the form, so nobody
  // copies it into a source row.
  const site: StatLineItem[] = [
    {
      id: "raised",
      value: formatPln(desk.total.raised, language),
      label: t("copy_desk.collection.stat_raised", "zebrane"),
    },
    {
      id: "donors",
      value: formatCount(desk.total.donors, language),
      label: t("copy_desk.collection.stat_donors", {
        count: desk.total.donors,
        defaultValue: "darczyńców",
      }),
    },
    {
      id: "percent",
      value: `${percent}%`,
      label: t("copy_desk.collection.stat_goal", {
        amount: formatPln(effectiveGoal(desk), language),
        defaultValue: "celu {{amount}}",
      }),
    },
  ];

  return (
    <PageTransition className="min-h-0">
      <SheetHead title={t("copy_desk.collection.title", "Stan zbiórki")} />
      <div className="flex max-w-2xl flex-col gap-12 pb-16">
        <div className="-mt-1.5 flex flex-col gap-2">
          <StatLine stats={site} />
          <Text color="muted" className="text-pretty">
            {t(
              "copy_desk.collection.intro",
              "Tyle pokazuje skarbiec na stronie. Płatności przez stronę liczą się same; Zrzutkę, przelewy i gotówkę wpisujecie tutaj.",
            )}
          </Text>
        </div>
        <CollectionForm desk={desk} />
        <CollectionHistory revisions={desk.revisions} />
      </div>
    </PageTransition>
  );
}
