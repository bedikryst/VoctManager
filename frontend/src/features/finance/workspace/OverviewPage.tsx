/**
 * @file OverviewPage.tsx
 * @description Finanse → Przegląd: what the office pays and what the board
 * must not miss, as sections of the sheet rather than cards (`.ai/04`
 * § Inside the sheet). Three figures open it: everything owed, what is past
 * its due date (in ink, the one that is work) and what falls due within
 * fourteen days, each with its count. Under them, two columns once the page
 * is wide enough: `Najbliższe płatności`, each row a cost with its project as
 * a fact column (in the byline until the row earns it) and its due date beside
 * its amount (`po terminie` under a date that has passed), opening the cost in
 * its project; then `Terminy źródeł`
 * and `Wymaga uwagi`, the budgets with open work. It has no cross-grant
 * balance: an agreement's remaining amount means something only on that
 * agreement's own page. A payment carries no quantity, so a row states none.
 * @module features/finance/workspace/OverviewPage
 */

import React from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { projectHubPath } from "@/features/projects/lib/projectHubRoutes";
import { useNow } from "@/shared/lib/dom/useNow";
import { MetricBlock } from "@/shared/ui/composites/MetricBlock";
import { RecordColumnHeads, RecordList, RecordRow, type RecordColumn } from "@/shared/ui/composites/RecordList";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { PageTransition } from "@/shared/ui/kinematics/PageTransition";
import { Button } from "@/shared/ui/primitives/Button";
import { Text } from "@/shared/ui/primitives/typography";
import { formatFinanceDate, todayIsoDate } from "../lib/financePresentation";
import { costItemHref } from "../lib/links";
import { formatAmount, formatTableAmount } from "../lib/money";
import { projectsRequiringWork, sourceDeadlines } from "../lib/portfolio";
import type { PayableDTO } from "../types/finance.dto";
import { useFinanceOutlet } from "./financeOutlet";

const PAYABLES_PATH = "/panel/finance/payables";

/**
 * The project, then the due date, then the amount. The project stands from
 * 42 rem: a 14 rem name, the date, the amount and a project column.
 */
const PAYMENT_COLUMNS: readonly RecordColumn[] = [
  { width: "fact", from: "2xl" },
  { width: "xl", compact: "stack" },
];

const payableName = (payable: PayableDTO): string =>
  payable.kind === "FEE" ? payable.payee_name : payable.vendor_name;

const payableDetail = (payable: PayableDTO): string =>
  payable.kind === "FEE" ? payable.payee_role : payable.description;

interface FigureProps {
  readonly label: string;
  readonly total: string;
  readonly count: string;
  readonly work?: boolean;
}

/** One of the three figures with its count under it; the one that is work reads in ink. */
const Figure = ({ label, total, count, work = false }: FigureProps): React.JSX.Element => (
  <div className="flex flex-col gap-1">
    <MetricBlock label={label} value={total} unit="PLN" reference={!work} />
    <Text as="span" size="sm" color={work ? "default" : "muted"}>
      {count}
    </Text>
  </div>
);

export default function OverviewPage(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const { overview } = useFinanceOutlet();
  const now = useNow(60_000);
  const deadlines = sourceDeadlines(overview.sources, now);
  const projects = projectsRequiringWork(overview.projects);
  const summary = overview.payables_summary;
  const today = todayIsoDate();
  const date = (value: string): string => formatFinanceDate(value, i18n.language);
  const payments = (count: number): string =>
    t("finance.workspace.overview.payments", { count, defaultValue: "{{count}} płatności" });

  return (
    <PageTransition>
      <div className="flex flex-col gap-12 pb-24 @container">
        <div className="flex flex-wrap gap-x-16 gap-y-6">
          <Figure
            label={t("finance.workspace.overview.outstanding", "Do zapłaty")}
            total={formatAmount(summary.total) ?? "–"}
            count={payments(summary.count)}
          />
          <Figure
            label={t("finance.workspace.overview.overdue", "Po terminie")}
            total={formatAmount(summary.overdue_total) ?? "–"}
            count={payments(summary.overdue_count)}
            work={summary.overdue_count > 0}
          />
          <Figure
            label={t("finance.workspace.overview.due_soon", "W ciągu 14 dni")}
            total={formatAmount(summary.due_soon_total) ?? "–"}
            count={payments(summary.due_soon_count)}
          />
        </div>

        <div className="grid grid-cols-1 gap-x-16 gap-y-12 @4xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @4xl:items-start">
          <section>
            <SectionLabel
              action={
                overview.payables.count > 0 ? (
                  <Button variant="ghost" size="sm" asChild>
                    <Link to={PAYABLES_PATH}>
                      {t("finance.workspace.overview.all_payments_count", "Wszystkie ({{count}})", {
                        count: overview.payables.count,
                      })}
                    </Link>
                  </Button>
                ) : undefined
              }
            >
              {t("finance.workspace.overview.next_payments", "Najbliższe płatności")}
            </SectionLabel>
            {overview.payables.results.length > 0 ? (
              <>
              <RecordColumnHeads
                columns={PAYMENT_COLUMNS}
                headMeta={[t("finance.workspace.overview.project_head", "Projekt")]}
                reserveFigure
              />
              <RecordList
                label={t("finance.workspace.overview.next_payments", "Najbliższe płatności")}
                columns={PAYMENT_COLUMNS}
              >
                {overview.payables.results.map((payable) => {
                  const overdue = payable.due_on !== null && payable.due_on < today;
                  return (
                    <RecordRow
                      key={payable.cost_item_id}
                      open={{ to: costItemHref(payable) }}
                      title={payableName(payable)}
                      voice="name"
                      facts={[payableDetail(payable) || null]}
                      meta={[
                        payable.project_title,
                        <span key="due" className="flex flex-col items-end">
                          <Text
                            as="span"
                            size="sm"
                            color={overdue ? "default" : "graphite"}
                            weight={overdue ? "medium" : undefined}
                          >
                            {payable.due_on
                              ? date(payable.due_on)
                              : t("finance.workspace.overview.no_due_date", "Bez terminu")}
                          </Text>
                          {overdue && (
                            <Text as="span" size="xs" color="muted">
                              {t("finance.workspace.overview.overdue_row", "po terminie")}
                            </Text>
                          )}
                        </span>,
                      ]}
                      figure={
                        // A floor under the sum keeps the due dates beside it on one line.
                        <Text as="span" size="sm" weight="medium" className="min-w-28 tabular-nums">
                          {formatTableAmount(payable.cost_amount) ?? "–"} PLN
                        </Text>
                      }
                    />
                  );
                })}
              </RecordList>
              </>
            ) : (
              <Text as="p" size="md" color="graphite">
                {t("finance.workspace.overview.payments_empty", "Fundacja nie ma płatności do wykonania.")}
              </Text>
            )}
          </section>

          <div className="flex flex-col gap-12">
            <section>
              <SectionLabel>{t("finance.workspace.overview.source_deadlines", "Terminy źródeł")}</SectionLabel>
              {deadlines.length > 0 ? (
                <RecordList label={t("finance.workspace.overview.source_deadlines", "Terminy źródeł")}>
                  {deadlines.map((deadline) => (
                    <RecordRow
                      key={`${deadline.source.id}-${deadline.kind}-${deadline.date}`}
                      open={{ to: `/panel/finance/sources/${deadline.source.id}` }}
                      title={deadline.source.name}
                      voice="name"
                      facts={[
                        deadline.kind === "report"
                          ? t("finance.workspace.overview.report_due", "Sprawozdanie")
                          : t("finance.workspace.overview.eligibility_ends", "Kwalifikowalność"),
                      ]}
                      figure={
                        <Text as="span" size="sm">
                          {date(deadline.date)}
                        </Text>
                      }
                    />
                  ))}
                </RecordList>
              ) : (
                <Text as="p" size="md" color="graphite">
                  {t("finance.workspace.overview.deadlines_empty", "W ciągu 60 dni nie ma terminu źródła.")}
                </Text>
              )}
            </section>

            <section>
              <SectionLabel count={projects.length > 0 ? projects.length : undefined}>
                {t("finance.workspace.overview.work", "Wymaga uwagi")}
              </SectionLabel>
              {projects.length > 0 ? (
                <RecordList label={t("finance.workspace.overview.work", "Wymaga uwagi")}>
                  {projects.map((project) => {
                    const { problem, work } = project.warning_counts;
                    return (
                      <RecordRow
                        key={project.project.id}
                        open={{ to: projectHubPath(project.project.id, "budget") }}
                        title={project.project.title}
                        voice="work"
                        facts={[
                          problem > 0
                            ? t("finance.workspace.overview.problems_count", {
                                count: problem,
                                defaultValue: "{{count}} problemów",
                              })
                            : null,
                          work > 0
                            ? t("finance.workspace.overview.work_items", {
                                count: work,
                                defaultValue: "{{count}} spraw do zrobienia",
                              })
                            : null,
                        ]}
                      />
                    );
                  })}
                </RecordList>
              ) : (
                <Text as="p" size="md" color="graphite">
                  {t("finance.workspace.overview.work_empty", "Żaden budżet nie wymaga teraz pracy.")}
                </Text>
              )}
            </section>
          </div>
        </div>
      </div>
    </PageTransition>
  );
}
