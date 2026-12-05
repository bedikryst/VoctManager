/**
 * @file FundingPage.tsx
 * @description Finansowanie — where the project's money comes from. The
 * sources it counts on (a grant, a sponsor, tickets, the foundation's own
 * funds, work and gifts in kind), what it expects of each and what has
 * arrived, what is charged to each, and how much of the cost no source of
 * money carries yet, said as one line of facts over the `Źródła` section.
 * Every figure is the server's; the grant rules a source states come back as
 * warnings on its row.
 * What a project expects of a source belongs to the plan and changes while the
 * plan does; what arrives and what is charged are facts, recorded until the
 * budget closes.
 * @module features/finance/budget/FundingPage
 */

import React, { useEffect, useState } from "react";
import { useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { toast } from "sonner";
import { ExternalLink, HandCoins, Landmark, MoreHorizontal, Pencil, Trash2 } from "lucide-react";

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
import { RecordColumnHeads, RecordList, recordActionClass } from "@/shared/ui/composites/RecordList";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { Button } from "@/shared/ui/primitives/Button";
import { Text } from "@/shared/ui/primitives/typography";
import { useProjectBudget, useRemoveFunding } from "../api/finance.queries";
import { ActSheet } from "../components/ActSheet";
import { BudgetLoadError } from "../components/BudgetLoadError";
import { toastFinanceError } from "../lib/financeErrors";
import { isBudgetWritable, isPlanEditable, warningsFor } from "../lib/financePresentation";
import { chargeableCosts } from "../lib/funding";
import { formatAmount, isNegativeAmount, isPositiveAmount } from "../lib/money";
import type { ProjectBudgetDTO, ProjectFundingDTO } from "../types/finance.dto";
import { ChargeSheet } from "./components/ChargeSheet";
import { BudgetHeadMenu } from "./BudgetHeadMenu";
import { FUNDING_COLUMNS, FundingRecord, fundingColumnHeads } from "./components/FundingRecord";
import { FundingSheet } from "./components/FundingSheet";

type OpenSheet =
  | { readonly kind: "add" }
  | { readonly kind: "edit" | "charge" | "remove"; readonly funding: ProjectFundingDTO };

/**
 * The rail. The cost and what no source of money carries always stand; the
 * rest earns a slot once it exists — a sum expected, money arrived, a
 * contribution in kind, a plan whose part no source is asked for.
 */
/** The project's coverage as facts with commas, each only once it says something. */
const fundingFacts = (t: TFunction, budget: ProjectBudgetDTO): string[] => {
  const { funding } = budget;
  const currency = t("common.currency", "PLN");
  // A no-break space: a line never ends between a sum and its currency.
  const amount = (value: string): string => `${formatAmount(value) ?? "0"}\u00a0${currency}`;
  const facts = [
    t("finance.funding.fact_charged", "ze źródeł {{amount}}", { amount: amount(funding.charged) }),
    t("finance.funding.fact_uncovered", "własne lub niepokryte {{amount}}", { amount: amount(funding.uncovered) }),
  ];
  if (isPositiveAmount(funding.planned)) {
    facts.push(t("finance.funding.fact_expected", "oczekiwane ze źródeł {{amount}}", { amount: amount(funding.planned) }));
  }
  if (isPositiveAmount(funding.received)) {
    facts.push(t("finance.funding.fact_received", "wpłynęło {{amount}}", { amount: amount(funding.received) }));
  }
  if (isPositiveAmount(funding.in_kind_contributed)) {
    facts.push(
      t("finance.funding.fact_in_kind", "wkład niefinansowy {{amount}}", { amount: amount(funding.in_kind_contributed) }),
    );
  }
  const gap = funding.plan_uncovered;
  if (gap !== null && (isPositiveAmount(gap) || isNegativeAmount(gap))) {
    facts.push(
      isNegativeAmount(gap)
        ? t("finance.funding.fact_plan_over", "źródła ponad kosztorys {{amount}}", { amount: amount(gap.slice(1)) })
        : t("finance.funding.fact_plan_uncovered", "kosztorys bez źródła {{amount}}", { amount: amount(gap) }),
    );
  }
  return facts;
};

interface FundingWorkspaceProps {
  readonly projectId: string;
}

function FundingWorkspace({ projectId }: FundingWorkspaceProps): React.JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const query = useProjectBudget(projectId);
  const remove = useRemoveFunding(projectId);
  const isOnline = useIsOnline();
  const [searchParams] = useSearchParams();
  const focusId = searchParams.get("focus");
  const [openSheet, setOpenSheet] = useState<OpenSheet | null>(null);

  const budget = query.data;

  // Once, when the source a warning pointed at is on screen.
  const focusPresent = Boolean(focusId && budget?.fundings.some((funding) => funding.id === focusId));
  useEffect(() => {
    if (!focusPresent || !focusId) return;
    document.getElementById(`funding-${focusId}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [focusId, focusPresent]);

  if (query.isLoading) {
    return (
      <TabLoadingCard
        icon={<Landmark size={15} aria-hidden="true" />}
        title={t("finance.funding.title", "Finansowanie")}
      />
    );
  }
  if (!budget) return <BudgetLoadError onRetry={() => void query.refetch()} />;

  const status = budget.budget?.status ?? "PLANNING";
  const writable = isBudgetWritable(status) && isOnline;
  const planEditable = isPlanEditable(status);
  const fundings = budget.fundings;
  const taken = new Set(fundings.map((funding) => funding.source.id));

  const note = !isOnline
    ? t("finance.offline.short", "Brak połączenia — rozliczeń nie zapisuje się offline.")
    : status === "CLOSED"
      ? t("finance.plan.locked_closed", "Budżet jest zamknięty.")
      : status === "APPROVED"
        ? t(
            "finance.funding.locked_approved",
            "Kosztorys jest zatwierdzony: oczekiwane kwoty i podział pozycji są zamrożone. Wpływy i obciążenia kosztów zapisujesz dalej.",
          )
        : undefined;

  /** Why the source cannot leave the project now, or null when it can. */
  const removalBlock = (funding: ProjectFundingDTO): string | null => {
    if (funding.charged_count > 0) {
      return t("finance.funding.remove_blocked_charged", "Najpierw zdejmij z niego koszty ({{count}}).", {
        count: funding.charged_count,
      });
    }
    const inPlan = isPositiveAmount(funding.planned_amount) || isPositiveAmount(funding.line_allocated);
    if (inPlan && !planEditable) {
      return t(
        "finance.funding.remove_blocked_plan",
        "Źródło jest w zatwierdzonym kosztorysie — usunąć je można po otwarciu kosztorysu do korekty.",
      );
    }
    return null;
  };

  const renderMenu = (funding: ProjectFundingDTO): React.JSX.Element => {
    const settled = funding.source.status === "SETTLED";
    const { fees, expenses } = chargeableCosts(funding, budget.ledger, budget.expenses);
    const chargeable = fees.length + expenses.length;
    const blocked = removalBlock(funding);
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="icon"
            size="icon"
            className={recordActionClass}
            aria-label={t("finance.funding.menu_aria", "Działania — {{name}}", {
              name: funding.source.name,
            })}
          >
            <MoreHorizontal size={16} aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-72">
          {writable && !settled && (
            <DropdownMenuItem
              icon={<Pencil size={14} />}
              onSelect={() => setOpenSheet({ kind: "edit", funding })}
              description={t("finance.funding.edit_hint", "Ile projekt oczekuje, ile wpłynęło")}
            >
              {t("finance.funding.edit", "Zmień kwoty")}
            </DropdownMenuItem>
          )}
          {writable && !settled && chargeable > 0 && (
            <DropdownMenuItem
              icon={<HandCoins size={14} />}
              onSelect={() => setOpenSheet({ kind: "charge", funding })}
              description={t("finance.funding.charge_hint", "Kosztów bez pełnego pokrycia: {{count}}", {
                count: chargeable,
              })}
            >
              {t("finance.funding.charge", "Obciąż kosztami")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            icon={<ExternalLink size={14} />}
            onSelect={() => navigate(`/panel/finance/sources/${funding.source.id}`)}
            description={
              settled
                ? t("finance.funding.settled_hint", "Źródło jest rozliczone — jego kwot już się nie zmienia.")
                : t("finance.funding.open_source_hint", "Zasady, terminy i wszystkie obciążone koszty")
            }
          >
            {t("finance.funding.open_source", "Strona źródła")}
          </DropdownMenuItem>
          {writable && !settled && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                icon={<Trash2 size={14} />}
                onSelect={() => setOpenSheet({ kind: "remove", funding })}
                disabled={blocked !== null}
                description={blocked ?? undefined}
                destructive
              >
                {t("finance.funding.remove", "Usuń z projektu")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  const closeSheet = (): void => setOpenSheet(null);

  return (
    <>
      <BudgetHeadMenu projectId={projectId} />
      <div className="flex w-full flex-col gap-6 pb-24">
        <div className="flex max-w-4xl flex-col gap-1">
          <Text as="p" size="md" color="graphite" className="first-letter:uppercase">
            {fundingFacts(t, budget).join(", ")}.
          </Text>
          {note && (
            <Text as="p" size="sm" color="muted">
              {note}
            </Text>
          )}
        </div>

        <section>
          <SectionLabel
            count={fundings.length > 0 ? fundings.length : undefined}
            action={
              writable ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setOpenSheet({ kind: "add" })}
                >
                  {t("finance.funding.add", "Dodaj źródło")}
                </Button>
              ) : undefined
            }
          >
            {t("finance.funding.sources", "Źródła")}
          </SectionLabel>
          {fundings.length === 0 ? (
            <Text as="p" size="md" color="graphite" className="max-w-3xl">
              {t(
                "finance.funding.empty_desc",
                "Dodaj dotację, sponsora, bilety albo środki własne i wpisz, ile projekt z każdego oczekuje. Potem rozpiszesz między nie pozycje kosztorysu i obciążysz je kosztami — z tego powstaje rozliczenie grantu.",
              )}
            </Text>
          ) : (
            <>
            <RecordColumnHeads
              columns={FUNDING_COLUMNS}
              headMeta={fundingColumnHeads(t)}
              reserveFigure
              reserveActions
            />
            <RecordList label={t("finance.funding.sources", "Źródła")} columns={FUNDING_COLUMNS}>
              {fundings.map((funding) => (
                <FundingRecord
                  key={funding.id}
                  funding={funding}
                  warnings={warningsFor(budget.warnings, funding.id)}
                  current={funding.id === focusId}
                  onOpen={writable ? () => setOpenSheet({ kind: "edit", funding }) : undefined}
                  menu={renderMenu(funding)}
                />
              ))}
            </RecordList>
            </>
          )}
        </section>
      </div>

      {(openSheet?.kind === "add" || openSheet?.kind === "edit") && (
        <FundingSheet
          projectId={projectId}
          funding={openSheet.kind === "edit" ? openSheet.funding : undefined}
          taken={taken}
          planEditable={planEditable}
          onClose={closeSheet}
        />
      )}
      {openSheet?.kind === "charge" && (
        <ChargeSheet
          projectId={projectId}
          funding={openSheet.funding}
          budget={budget}
          onClose={closeSheet}
        />
      )}
      {openSheet?.kind === "remove" && (
        <ActSheet
          isOpen
          destructive
          onClose={closeSheet}
          title={t("finance.funding.remove_title", "Usuń źródło z projektu")}
          subtitle={openSheet.funding.source.name}
          confirmLabel={t("finance.funding.remove_confirm", "Usuń")}
          isPending={remove.isPending}
          onConfirm={() =>
            remove.mutate(openSheet.funding.id, {
              onSuccess: () => {
                toast.success(t("finance.funding.removed", "Usunięto źródło z projektu."));
                closeSheet();
              },
              onError: (error) =>
                toastFinanceError(error, t, t("finance.funding.remove_error", "Nie udało się usunąć źródła.")),
            })
          }
        >
          <Text size="sm" color="graphite">
            {t(
              "finance.funding.remove_plain",
              "Źródło zniknie z projektu razem ze swoim udziałem w kosztorysie. Samo źródło zostaje w Finansach.",
            )}
          </Text>
        </ActSheet>
      )}
    </>
  );
}

export default function FundingPage(): React.JSX.Element {
  const { project } = useOutletContext<ProjectHubContext>();
  return <FundingWorkspace projectId={String(project.id)} />;
}
