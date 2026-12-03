/**
 * @file PlanPage.tsx
 * @description Kosztorys — the project's plan: its lines under the two
 * chapters of a public-benefit kosztorys ("I. Koszty realizacji działań",
 * "II. Koszty administracyjne"), each chapter a `SectionLabel` with its
 * `Dodaj pozycję`, each line a row with its category in the byline and two
 * figure columns, the plan and what has actually been charged to it (the
 * difference under it, in ink once past the sources' tolerance). Numbers,
 * planned amounts, actuals and differences are the server's; the page
 * previews only the line being typed. `?focus=<line id>` marks a line current
 * and brings it into view, for a warning that points at it.
 * The plan is edited while the budget is being planned — its lines and how each
 * is split between the project's funding sources, the kosztorys's "z dotacji /
 * z innych środków" columns. Once the board has approved it the page reads,
 * and says who can open it for a correction.
 * "Honoraria z obsady", in the head's `⋯`, proposes a line (billable cast ×
 * the most common fee) and opens it in the form; it never writes one on its own.
 * @module features/finance/budget/PlanPage
 */

import React, { useEffect, useState } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowUp,
  ClipboardList,
  Landmark,
  Link2,
  MoreHorizontal,
  Pencil,
  Trash2,
  Users,
} from "lucide-react";

import type { ProjectHubContext } from "@/features/projects/ProjectHubLayout";
import { TabLoadingCard } from "@/features/projects/editors/tabs/components/TabLoadingCard";
import { useIsOnline } from "@/shared/lib/dom/useIsOnline";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/composites/DropdownMenu";
import {
  RecordColumnHeads,
  RecordList,
  recordActionClass,
  type RecordColumn,
} from "@/shared/ui/composites/RecordList";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { Button } from "@/shared/ui/primitives/Button";
import { Text } from "@/shared/ui/primitives/typography";
import {
  useChargeLine,
  useDeleteLine,
  useProjectBudget,
  useReorderLines,
} from "../api/finance.queries";
import { ActSheet } from "../components/ActSheet";
import { LineAllocationSheet } from "../components/AllocationSheet";
import { BudgetLoadError } from "../components/BudgetLoadError";
import { toastFinanceError } from "../lib/financeErrors";
import {
  allocationSummary,
  formatFinanceDate,
  isPlanEditable,
  sectionLabel,
} from "../lib/financePresentation";
import { formatGrosze, toAmountInput, toGrosze } from "../lib/money";
import type {
  CostCategory,
  PlanLineDTO,
  PlanSection,
  ProjectBudgetDTO,
} from "../types/finance.dto";
import { EMPTY_LINE, LineSheet, draftOfLine, type LineDraft } from "./components/LineSheet";
import { BudgetHeadMenu } from "./BudgetHeadMenu";
import { PlanLineRecord } from "./components/PlanLineRecord";

/** The plan, then what is charged: amounts up to 9 999 999,99 in their cells. */
const PLAN_COLUMNS: readonly RecordColumn[] = [
  { width: "lg", compact: "drop" },
  { width: "lg", compact: "stack" },
];

type OpenSheet =
  | { readonly kind: "line"; readonly line?: PlanLineDTO; readonly initial: LineDraft; readonly note?: string }
  | { readonly kind: "delete" | "sources"; readonly line: PlanLineDTO };

/** Costs of each category that count and sit outside the plan — what the
 * plan warning names, counted per category for the line's shortcut. */
const unplannedByCategory = (budget: ProjectBudgetDTO): Map<CostCategory, number> => {
  const counts = new Map<CostCategory, number>();
  const add = (category: CostCategory): void => {
    counts.set(category, (counts.get(category) ?? 0) + 1);
  };
  for (const row of budget.ledger) {
    if (row.counted && row.budget_line_id === null && row.form !== "VOLUNTEER" && row.category) {
      add(row.category);
    }
  }
  for (const expense of budget.expenses) {
    if (expense.budget_line_id === null) add(expense.category);
  }
  return counts;
};

/**
 * The cast line a manager would write by hand: every billable seat, at the fee
 * most of them are priced at. Counting and choosing, never summing.
 */
const castProposal = (budget: ProjectBudgetDTO): { readonly count: number; readonly rate: string | null } => {
  const cast = budget.ledger.filter((row) => row.origin === "cast" && row.billable);
  const frequency = new Map<string, number>();
  for (const row of cast) {
    if (row.contract_amount !== null && row.form !== "VOLUNTEER") {
      frequency.set(row.contract_amount, (frequency.get(row.contract_amount) ?? 0) + 1);
    }
  }
  let rate: string | null = null;
  let best = 0;
  for (const [amount, times] of frequency) {
    if (times > best) {
      rate = amount;
      best = times;
    }
  }
  return { count: cast.length, rate };
};

interface PlanWorkspaceProps {
  readonly projectId: string;
}

function PlanWorkspace({ projectId }: PlanWorkspaceProps): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const query = useProjectBudget(projectId);
  const reorder = useReorderLines(projectId);
  const charge = useChargeLine(projectId);
  const deleteLine = useDeleteLine(projectId);
  const isOnline = useIsOnline();
  const [searchParams] = useSearchParams();
  const focusId = searchParams.get("focus");
  const [openSheet, setOpenSheet] = useState<OpenSheet | null>(null);

  const budget = query.data;

  // Once, when the line a warning pointed at is on screen — not after every write.
  const focusPresent = Boolean(focusId && budget?.lines.some((line) => line.id === focusId));
  useEffect(() => {
    if (!focusPresent || !focusId) return;
    document
      .getElementById(`plan-line-${focusId}`)
      ?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [focusId, focusPresent]);

  if (query.isLoading) {
    return (
      <TabLoadingCard
        icon={<ClipboardList size={15} aria-hidden="true" />}
        title={t("finance.plan.title", "Kosztorys")}
      />
    );
  }
  if (!budget) return <BudgetLoadError onRetry={() => void query.refetch()} />;

  const status = budget.budget?.status ?? "PLANNING";
  const editable = isPlanEditable(status) && isOnline;
  const { lines } = budget;
  const currency = t("common.currency", "PLN");
  const unplanned = unplannedByCategory(budget);
  const offlineReason = isOnline
    ? null
    : t("finance.offline.short", "Brak połączenia — rozliczeń nie zapisuje się offline.");

  const lockNote =
    status === "APPROVED"
      ? t(
          "finance.plan.locked_approved",
          "Kosztorys zatwierdzony {{date}}. Zmienić go można po otwarciu do korekty — robi to zarząd na karcie Przegląd.",
          {
            date: budget.budget?.approved_at
              ? formatFinanceDate(budget.budget.approved_at.slice(0, 10), i18n.language)
              : "",
          },
        )
      : status === "CLOSED"
        ? t("finance.plan.locked_closed", "Budżet jest zamknięty.")
        : (offlineReason ?? undefined);

  const move = (line: PlanLineDTO, direction: -1 | 1): void => {
    const index = lines.findIndex((entry) => entry.id === line.id);
    const target = lines[index + direction];
    if (!target || target.category !== line.category) return;
    const order = lines.map((entry) => entry.id);
    order[index] = target.id;
    order[index + direction] = line.id;
    reorder.mutate(order, {
      onError: (error) =>
        toastFinanceError(error, t, t("finance.plan.reorder_error", "Nie udało się przestawić pozycji.")),
    });
  };

  const chargeUnplanned = (line: PlanLineDTO): void => {
    charge.mutate(line.id, {
      onSuccess: () =>
        toast.success(t("finance.plan.charged", "Przypisano koszty do pozycji {{number}}.", {
          number: line.number,
        })),
      onError: (error) =>
        toastFinanceError(error, t, t("finance.plan.charge_error", "Nie udało się przypisać kosztów.")),
    });
  };

  const proposeCastLine = (): void => {
    const proposal = castProposal(budget);
    setOpenSheet({
      kind: "line",
      initial: {
        category: "PERSONNEL_ARTISTIC",
        name: t("finance.plan.cast_line_name", "Honoraria obsady"),
        unit: "PERSON",
        quantity: String(proposal.count),
        unitCost: proposal.rate === null ? "" : toAmountInput(proposal.rate),
        note: "",
      },
      note:
        proposal.rate === null
          ? t(
              "finance.plan.cast_proposal_unpriced",
              "Propozycja z obsady: {{count}} os. Nikt nie ma jeszcze stawki — wpisz cenę jednostkową.",
              { count: proposal.count },
            )
          : t(
              "finance.plan.cast_proposal",
              "Propozycja z obsady: {{count}} os. po {{rate}} {{currency}} — tyle wynosi najczęstsza stawka. Sprawdź przed zapisaniem.",
              {
                count: proposal.count,
                rate: formatGrosze(toGrosze(proposal.rate) ?? 0),
                currency,
              },
            ),
    });
  };

  const renderMenu = (line: PlanLineDTO, index: number): React.JSX.Element => {
    const charges = unplanned.get(line.category) ?? 0;
    const canMoveUp = lines[index - 1]?.category === line.category;
    const canMoveDown = lines[index + 1]?.category === line.category;
    // Every row keeps the menu's width, so the figure columns stand in one line.
    if (!editable && (charges === 0 || status === "CLOSED" || !isOnline)) {
      return <span aria-hidden="true" className={recordActionClass} />;
    }
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="icon"
            size="icon"
            className={recordActionClass}
            aria-label={t("finance.plan.menu_aria", "Działania — {{name}}", { name: line.name })}
          >
            <MoreHorizontal size={16} aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-72">
          {editable && (
            <>
              <DropdownMenuItem
                icon={<Pencil size={14} />}
                onSelect={() => setOpenSheet({ kind: "line", line, initial: draftOfLine(line) })}
              >
                {t("finance.plan.edit", "Edytuj pozycję")}
              </DropdownMenuItem>
              {budget.fundings.length > 0 && (
                <DropdownMenuItem
                  icon={<Landmark size={14} />}
                  onSelect={() => setOpenSheet({ kind: "sources", line })}
                  description={t(
                    "finance.plan.sources_hint",
                    "Ile pokryje dotacja, sponsor, środki własne",
                  )}
                >
                  {t("finance.plan.split", "Podziel między źródła")}
                </DropdownMenuItem>
              )}
              {canMoveUp && (
                <DropdownMenuItem icon={<ArrowUp size={14} />} onSelect={() => move(line, -1)}>
                  {t("finance.plan.move_up", "Przesuń wyżej")}
                </DropdownMenuItem>
              )}
              {canMoveDown && (
                <DropdownMenuItem icon={<ArrowDown size={14} />} onSelect={() => move(line, 1)}>
                  {t("finance.plan.move_down", "Przesuń niżej")}
                </DropdownMenuItem>
              )}
            </>
          )}
          {charges > 0 && status !== "CLOSED" && isOnline && (
            <DropdownMenuItem
              icon={<Link2 size={14} />}
              onSelect={() => chargeUnplanned(line)}
              description={t(
                "finance.plan.charge_hint",
                "Koszty tego rodzaju bez pozycji w kosztorysie: {{count}}",
                { count: charges },
              )}
            >
              {t("finance.plan.charge", "Przypisz koszty spoza kosztorysu")}
            </DropdownMenuItem>
          )}
          {editable && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                icon={<Trash2 size={14} />}
                onSelect={() => setOpenSheet({ kind: "delete", line })}
                destructive
              >
                {t("finance.plan.delete", "Usuń pozycję")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  // Lines arrive in kosztorys order; each chapter heads its own run.
  const sections: { readonly section: PlanSection; readonly lines: PlanLineDTO[] }[] = [];
  for (const line of lines) {
    const last = sections[sections.length - 1];
    if (last?.section === line.section) last.lines.push(line);
    else sections.push({ section: line.section, lines: [line] });
  }
  if (sections.length === 0) sections.push({ section: "I", lines: [] });

  const hasCast = budget.ledger.some((row) => row.origin === "cast" && row.billable);
  const hasCastLine = lines.some((line) => line.category === "PERSONNEL_ARTISTIC");
  const addLine = (section: PlanSection): void =>
    setOpenSheet({
      kind: "line",
      initial: { ...EMPTY_LINE, category: section === "II" ? "ADMINISTRATION" : EMPTY_LINE.category },
    });

  const headMeta = [t("finance.figures.plan", "Plan"), t("finance.figures.actual", "Wykonanie")];

  return (
    <>
      <BudgetHeadMenu projectId={projectId}>
        {editable && hasCast && !hasCastLine && (
          <DropdownMenuItem
            icon={<Users size={16} />}
            description={t("finance.plan.from_cast_hint", "Pozycja z liczby osób w obsadzie i najczęstszej stawki")}
            onSelect={proposeCastLine}
          >
            {t("finance.plan.from_cast", "Honoraria z obsady")}
          </DropdownMenuItem>
        )}
      </BudgetHeadMenu>

      <div className="flex w-full flex-col gap-10 pb-24">
        {lockNote && (
          <Text as="p" size="sm" color="graphite" className="max-w-3xl">
            {lockNote}
          </Text>
        )}
        {sections.map(({ section, lines: sectionLines }) => (
          <section key={section}>
            <SectionLabel
              count={sectionLines.length > 0 ? sectionLines.length : undefined}
              action={
                editable ? (
                  <Button variant="outline" size="sm" casing="sentence" onClick={() => addLine(section)}>
                    {t("finance.plan.add", "Dodaj pozycję")}
                  </Button>
                ) : undefined
              }
            >
              {`${section}. ${sectionLabel(t, section)}`}
            </SectionLabel>
            {sectionLines.length === 0 ? (
              <Text as="p" size="md" color="graphite" className="max-w-3xl">
                {t(
                  "finance.plan.empty_desc",
                  "Rozpisz koszty koncertu na pozycje — tak jak we wniosku o grant: ilość, jednostka, cena. Potem zobaczysz tu, ile z każdej pozycji już wydano.",
                )}
              </Text>
            ) : (
              <>
                <RecordColumnHeads columns={PLAN_COLUMNS} headMeta={headMeta} reserveActions />
                <RecordList label={sectionLabel(t, section)} columns={PLAN_COLUMNS}>
                  {sectionLines.map((line) => (
                    <PlanLineRecord
                      key={line.id}
                      line={line}
                      sources={allocationSummary(line.allocations, budget.fundings)}
                      current={line.id === focusId}
                      onOpen={editable ? () => setOpenSheet({ kind: "line", line, initial: draftOfLine(line) }) : undefined}
                      menu={renderMenu(line, lines.indexOf(line))}
                    />
                  ))}
                </RecordList>
              </>
            )}
          </section>
        ))}
      </div>

      {openSheet?.kind === "line" && (
        <LineSheet
          projectId={projectId}
          line={openSheet.line}
          initial={openSheet.initial}
          proposalNote={openSheet.note}
          onClose={() => setOpenSheet(null)}
        />
      )}
      {openSheet?.kind === "sources" && (
        <LineAllocationSheet
          projectId={projectId}
          line={openSheet.line}
          fundings={budget.fundings}
          onClose={() => setOpenSheet(null)}
        />
      )}
      {openSheet?.kind === "delete" && (
        <ActSheet
          isOpen
          destructive
          onClose={() => setOpenSheet(null)}
          title={t("finance.plan.delete_title", "Usuń pozycję {{number}}", {
            number: openSheet.line.number,
          })}
          subtitle={openSheet.line.name}
          confirmLabel={t("finance.plan.delete_confirm", "Usuń")}
          isPending={deleteLine.isPending}
          onConfirm={() =>
            deleteLine.mutate(openSheet.line.id, {
              onSuccess: () => {
                toast.success(t("finance.plan.deleted", "Usunięto pozycję kosztorysu."));
                setOpenSheet(null);
              },
              onError: (error) =>
                toastFinanceError(error, t, t("finance.plan.delete_error", "Nie udało się usunąć pozycji.")),
            })
          }
        >
          <Text size="sm" color="graphite">
            {openSheet.line.cost_count > 0
              ? t(
                  "finance.plan.delete_with_costs",
                  "Przypisane do niej koszty ({{count}}) zostaną poza kosztorysem. Same koszty nie znikają.",
                  { count: openSheet.line.cost_count },
                )
              : t("finance.plan.delete_plain", "Pozycja zniknie z kosztorysu; zostanie w historii budżetu.")}
          </Text>
          {openSheet.line.allocations.length > 0 && (
            <Text size="sm" color="graphite">
              {t(
                "finance.plan.delete_with_sources",
                "Zniknie też jej podział między źródła; kwoty oczekiwane od źródeł zostają bez zmian.",
              )}
            </Text>
          )}
        </ActSheet>
      )}
    </>
  );
}

export default function PlanPage(): React.JSX.Element {
  const { project } = useOutletContext<ProjectHubContext>();
  return <PlanWorkspace projectId={String(project.id)} />;
}
