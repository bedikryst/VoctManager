/**
 * @file FeesPage.tsx
 * @description Honoraria — the project's fee ledger, in three sections: the
 * cast, the crew, and payees from outside both, each a `SectionLabel` with its
 * size and, as its action, the standard rate (or adding a payee). Two kinds of change live here and
 * they behave differently on purpose:
 *  - amounts and forms are DRAFTS. They preview in the rows, and
 *    the shared save bar commits them as one atomic batch, so a whole repricing
 *    can be looked at before it lands.
 *  - issuing a contract, marking it signed, marking a fee paid and charging it
 *    to a funding source are ACTS. They happen at once, per row or on a
 *    selection, and a row whose price is still a draft cannot take one — it
 *    would settle the old price.
 * Most of a concert's fees go through the same steps on the same day, so the
 * selection carries every step, the form included (as a draft), and each
 * ledger can select all its rows at once. The row menu stays for exceptions.
 * Nothing is queued offline: while the device has no network the save bar and
 * every act are disabled, and each says why.
 * @module features/finance/budget/FeesPage
 */

import React, { useEffect, useMemo, useState } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AlertTriangle, RefreshCw, UserPlus, Wallet } from "lucide-react";

import { useAuth } from "@/app/providers/AuthProvider";
import type { ProjectHubContext } from "@/features/projects/ProjectHubLayout";
import { TabLoadingCard } from "@/features/projects/editors/tabs/components/TabLoadingCard";
import { canApproveFinance } from "@/shared/auth/rbac";
import { useIsOnline } from "@/shared/lib/dom/useIsOnline";
import { useNow } from "@/shared/lib/dom/useNow";
import { EditorActionBar } from "@/shared/ui/composites/EditorActionBar";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { Button } from "@/shared/ui/primitives/Button";
import { useIssueContract, useReleaseFee } from "../api/finance.queries";
import { FinanceService } from "../api/finance.service";
import { CostAllocationSheet } from "../components/AllocationSheet";
import { toastFinanceError } from "../lib/financeErrors";
import { allocationSummary, isBudgetWritable } from "../lib/financePresentation";
import { canAllocateRow, canChargeRow, fundingTally, isValuationRow } from "../lib/funding";
import { canIssue, canPay, canSign, isSelectable } from "../lib/ledgerActs";
import { isPriceEditable } from "../lib/feeDraft";
import {
  type FeeForm,
  type LedgerRowDTO,
  type ProjectFundingDTO,
} from "../types/finance.dto";
import { ChargeSelectionSheet } from "./components/ChargeSheet";
import { FeeDetailsSheet } from "./components/FeeDetailsSheet";
import { FeeRow } from "./components/FeeRow";
import { HoursSheet, PaySheet, ReasonSheet, SignSheet } from "./components/ActSheets";
import { BudgetHeadMenu } from "./BudgetHeadMenu";
import { LedgerSection, type LedgerSelectAll } from "./components/LedgerSection";
import { OneOffPayeeSheet } from "./components/OneOffPayeeSheet";
import { RowActionsMenu } from "./components/RowActionsMenu";
import { SelectionBar } from "./components/SelectionBar";
import { StandardRateField } from "./components/StandardRateField";
import { useFeeLedger } from "./useFeeLedger";

type OpenAct =
  | { readonly kind: "pay" | "sign" | "charge"; readonly rows: readonly LedgerRowDTO[] }
  | {
      readonly kind: "unpay" | "annul" | "hours" | "details" | "funding";
      readonly row: LedgerRowDTO;
    }
  | { readonly kind: "one_off" };

const MINUTE_MS = 60_000;

const NO_FUNDINGS: readonly ProjectFundingDTO[] = [];

interface FeesWorkspaceProps {
  readonly projectId: string;
  readonly onDirtyStateChange?: (isDirty: boolean) => void;
}

function FeesWorkspace({
  projectId,
  onDirtyStateChange,
}: FeesWorkspaceProps): React.JSX.Element {
  const { t } = useTranslation();
  const { user } = useAuth();
  const isBoard = canApproveFinance(user);
  const isOnline = useIsOnline();
  const ledger = useFeeLedger(projectId, onDirtyStateChange);
  const issueContract = useIssueContract(projectId);
  const releaseFee = useReleaseFee(projectId);
  const [searchParams] = useSearchParams();
  const focusKey = searchParams.get("focus");

  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [openAct, setOpenAct] = useState<OpenAct | null>(null);
  const [isIssuing, setIsIssuing] = useState(false);

  // One clock for the whole ledger, quantised to the minute: "the concert has
  // passed" is an answer about now, and the rows below must not disagree.
  const now = useNow(MINUTE_MS);
  const nowMinute = Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS;
  const concertAt = ledger.budget ? Date.parse(ledger.budget.project.date_time) : Number.NaN;
  const concertPassed = Number.isFinite(concertAt) && concertAt <= nowMinute;

  const { rows, isDirty } = ledger;
  const fundings = ledger.budget?.fundings ?? NO_FUNDINGS;

  // A selection only holds rows that can still take a bulk act; a row that
  // got past every one of them under it drops out.
  useEffect(() => {
    setSelected((previous) => {
      const reachable = new Set(
        rows.filter((row) => isSelectable(row, fundings)).map((row) => row.key),
      );
      const next = new Set([...previous].filter((key) => reachable.has(key)));
      return next.size === previous.size ? previous : next;
    });
  }, [rows, fundings]);

  // A warning names its row by key; a payable on the portfolio page knows only
  // its cost item. Either reaches the same row.
  const isFocus = (row: LedgerRowDTO): boolean =>
    focusKey !== null && (row.key === focusKey || row.cost_item_id === focusKey);
  const focusedKey = rows.find(isFocus)?.key ?? null;

  useEffect(() => {
    if (!focusedKey) return;
    document
      .getElementById(`fee-row-${focusedKey}`)
      ?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [focusedKey]);

  const selectedRows = useMemo(
    () => rows.filter((row) => selected.has(row.key)),
    [rows, selected],
  );
  const formable = selectedRows.filter(isPriceEditable);
  const chargeable = selectedRows.filter((row) => canChargeRow(row, fundings));
  const issuable = selectedRows.filter(canIssue);
  const signable = selectedRows.filter(canSign);
  const payable = selectedRows.filter(canPay);

  // The form the whole selection would read after the save, when it agrees.
  const formsAfterSave = new Set(formable.map((row) => ledger.previewOf(row).next.form));
  const commonForm: FeeForm | null =
    formsAfterSave.size === 1 ? ([...formsAfterSave][0] ?? null) : null;

  const setSelectionForm = (form: FeeForm): void => {
    for (const row of formable) ledger.setForm(row, form);
  };

  /** Ticks every row of a ledger a bulk act can reach, or unticks them once all are. */
  const toggleSection = (sectionRows: readonly LedgerRowDTO[]): void => {
    const keys = sectionRows.filter((row) => isSelectable(row, fundings)).map((row) => row.key);
    setSelected((previous) => {
      const next = new Set(previous);
      const all = keys.every((key) => next.has(key));
      for (const key of keys) {
        if (all) next.delete(key);
        else next.add(key);
      }
      return next;
    });
  };

  const offlineReason = isOnline
    ? null
    : t("finance.offline.short", "Brak połączenia — rozliczeń nie zapisuje się offline.");

  const toggle = (key: string): void =>
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const issueOne = (row: LedgerRowDTO): void => {
    if (!row.cost_item_id) return;
    issueContract.mutate(row.cost_item_id, {
      onSuccess: () =>
        toast.success(t("finance.issue.done_one", "Wystawiono umowę: {{name}}.", {
          name: row.payee_name,
        })),
      onError: (error) =>
        toastFinanceError(error, t, t("finance.issue.error", "Nie udało się wystawić umowy.")),
    });
  };

  // No confirmation: only an unpaid fee without a contract can be released,
  // and the history keeps what it was.
  const releaseOne = (row: LedgerRowDTO): void => {
    if (!row.cost_item_id) return;
    releaseFee.mutate(row.cost_item_id, {
      onSuccess: () =>
        toast.success(t("finance.release.done", "Usunięto honorarium z rozliczenia: {{name}}.", {
          name: row.payee_name,
        })),
      onError: (error) =>
        toastFinanceError(error, t, t("finance.release.error", "Nie udało się usunąć honorarium.")),
    });
  };

  // Sequential, not parallel: each contract takes the next number in its
  // series, and a refusal halfway should stop the run with the rest untouched.
  const issueSelected = async (): Promise<void> => {
    setIsIssuing(true);
    const toastId = toast.loading(t("finance.issue.working", "Wystawiam umowy…"));
    let issued = 0;
    try {
      for (const row of issuable) {
        if (!row.cost_item_id) continue;
        await issueContract.mutateAsync(row.cost_item_id);
        issued += 1;
      }
      toast.success(t("finance.issue.done_many", "Wystawiono umowy: {{count}}.", { count: issued }), {
        id: toastId,
      });
      setSelected(new Set());
    } catch (error) {
      toastFinanceError(
        error,
        t,
        t("finance.issue.partial", "Wystawione umowy: {{done}} z {{total}}. Pozostałe czekają.", {
          done: issued,
          total: issuable.length,
        }),
        toastId,
      );
    } finally {
      setIsIssuing(false);
    }
  };

  const download = (run: () => Promise<void>): void => {
    void run().catch((error: unknown) =>
      toastFinanceError(
        error,
        t,
        t("finance.download.error", "Nie udało się pobrać dokumentu."),
      ),
    );
  };

  if (ledger.isLoading) {
    return (
      <TabLoadingCard
        icon={<Wallet size={15} aria-hidden="true" />}
        title={t("finance.fees.title", "Honoraria")}
      />
    );
  }

  if (ledger.isError || !ledger.budget) {
    return (
      <StatePanel
        tone="danger"
        icon={<AlertTriangle size={28} strokeWidth={1.5} />}
        title={t("finance.load_error.title", "Nie udało się wczytać budżetu.")}
        description={t(
          "finance.load_error.description",
          "Serwer nie odpowiedział. Spróbuj ponownie za chwilę.",
        )}
        actions={
          <Button
            variant="secondary"
            onClick={ledger.refetch}
            leftIcon={<RefreshCw size={14} aria-hidden="true" />}
          >
            {t("common.actions.retry", "Ponów")}
          </Button>
        }
      />
    );
  }

  const hasPlan = ledger.budget.lines.length > 0;
  // A closed budget is the record the board closed: its rows read, and every
  // write — a price, an act, a detail, a new payee — waits for it to reopen.
  const budgetOpen = isBudgetWritable(ledger.budget.budget?.status ?? "PLANNING");
  const closedReason = budgetOpen
    ? null
    : t("finance.fees.closed", "Budżet jest zamknięty. Zmiany wymagają jego ponownego otwarcia.");

  const renderRow = (row: LedgerRowDTO): React.JSX.Element => {
    const preview = ledger.previewOf(row);
    const blockedReason =
      offlineReason ??
      closedReason ??
      (preview.isPending || preview.isInvalid
        ? t("finance.acts.blocked_by_draft", "Najpierw zapisz albo odrzuć zmianę stawki.")
        : null);
    return (
      <FeeRow
        key={row.key}
        row={row}
        preview={preview}
        concertPassed={concertPassed}
        outsidePlan={
          hasPlan && row.counted && row.budget_line_id === null && row.form !== "VOLUNTEER"
        }
        isFocused={row.key === focusedKey}
        selection={
          budgetOpen && isSelectable(row, fundings)
            ? { selected: selected.has(row.key), onToggle: () => toggle(row.key) }
            : null
        }
        onAmountChange={(value) => ledger.setAmount(row, value)}
        budgetClosed={!budgetOpen}
        menu={
          <RowActionsMenu
            row={row}
            currentForm={preview.next.form}
            formEditable={budgetOpen && isPriceEditable(row)}
            blockedReason={blockedReason}
            isBoard={isBoard}
            fundingSummary={allocationSummary(row.allocations, fundings)}
            acts={{
              ...(budgetOpen && canAllocateRow(row, fundings)
                ? { onFunding: () => setOpenAct({ kind: "funding", row }) }
                : {}),
              onFormChange: (form) => ledger.setForm(row, form),
              onDetails: () => setOpenAct({ kind: "details", row }),
              onIssue: () => issueOne(row),
              onDownloadContract: () => {
                if (row.contract) {
                  const id = row.contract.id;
                  download(() => FinanceService.downloadContract(id));
                }
              },
              onDownloadBill: () => {
                if (row.contract) {
                  const id = row.contract.id;
                  download(() => FinanceService.downloadBill(id));
                }
              },
              onSign: () => setOpenAct({ kind: "sign", rows: [row] }),
              onHours: () => setOpenAct({ kind: "hours", row }),
              onPay: () => setOpenAct({ kind: "pay", rows: [row] }),
              onRelease: () => releaseOne(row),
              onUnpay: () => setOpenAct({ kind: "unpay", row }),
              onAnnul: () => setOpenAct({ kind: "annul", row }),
            }}
          />
        }
      />
    );
  };

  const unpricedIn = (sectionRows: readonly LedgerRowDTO[]): number =>
    sectionRows.filter((row) => row.billable && ledger.previewOf(row).next.grosze === null).length;

  const selectAllOf = (sectionRows: readonly LedgerRowDTO[]): LedgerSelectAll | undefined => {
    if (!budgetOpen) return undefined;
    const reachable = sectionRows.filter((row) => isSelectable(row, fundings));
    return {
      selected: reachable.filter((row) => selected.has(row.key)).length,
      total: reachable.length,
      onToggle: () => toggleSection(sectionRows),
    };
  };

  const fundingNoteOf = (sectionRows: readonly LedgerRowDTO[]): string | undefined => {
    const tally = fundingTally(sectionRows, fundings);
    if (!tally) return undefined;
    const parts = [
      ...tally.sources.map((source) => `${source.name} ${source.count}`),
      ...(tally.uncharged > 0
        ? [t("finance.ledger.uncharged", "bez źródła {{count}}", { count: tally.uncharged })]
        : []),
    ];
    return t("finance.ledger.funding_tally", "źródła: {{list}}", { list: parts.join(", ") });
  };

  const closeAct = (): void => setOpenAct(null);

  return (
    <>
      <BudgetHeadMenu projectId={projectId} />
      <div className="flex w-full flex-col gap-12 pb-24">
        <LedgerSection
          title={t("finance.fees.cast", "Obsada")}
          rowCount={ledger.sections.cast.length}
          unpricedCount={unpricedIn(ledger.sections.cast)}
          selectAll={selectAllOf(ledger.sections.cast)}
          fundingNote={fundingNoteOf(ledger.sections.cast)}
          emptyText={t(
            "finance.fees.cast_empty_desc",
            "Honoraria pojawią się tutaj, gdy dodasz muzyków w zakładce Obsada.",
          )}
          action={
            budgetOpen && ledger.repriceable("cast") > 0 ? (
              <StandardRateField
                value={ledger.standardRateOf("cast")}
                affectedCount={ledger.repriceable("cast")}
                isInvalid={ledger.isStandardRateInvalid("cast")}
                onChange={(value) => ledger.setStandardRate("cast", value)}
              />
            ) : undefined
          }
        >
          {ledger.sections.cast.map(renderRow)}
        </LedgerSection>

        <LedgerSection
          title={t("finance.fees.crew", "Ekipa")}
          rowCount={ledger.sections.crew.length}
          unpricedCount={unpricedIn(ledger.sections.crew)}
          selectAll={selectAllOf(ledger.sections.crew)}
          fundingNote={fundingNoteOf(ledger.sections.crew)}
          emptyText={t(
            "finance.fees.crew_empty_desc",
            "Stawki współpracowników pojawią się tutaj, gdy zatrudnisz ich w zakładce Ekipa.",
          )}
          action={
            budgetOpen && ledger.repriceable("crew") > 0 ? (
              <StandardRateField
                value={ledger.standardRateOf("crew")}
                affectedCount={ledger.repriceable("crew")}
                isInvalid={ledger.isStandardRateInvalid("crew")}
                onChange={(value) => ledger.setStandardRate("crew", value)}
              />
            ) : undefined
          }
        >
          {ledger.sections.crew.map(renderRow)}
        </LedgerSection>

        <LedgerSection
          title={t("finance.fees.one_off", "Spoza obsady")}
          rowCount={ledger.sections.oneOff.length}
          unpricedCount={unpricedIn(ledger.sections.oneOff)}
          selectAll={selectAllOf(ledger.sections.oneOff)}
          fundingNote={fundingNoteOf(ledger.sections.oneOff)}
          emptyText={t(
            "finance.fees.one_off_empty_desc",
            "Ktoś, komu fundacja płaci, choć nie występuje ani nie pracuje przy koncercie — np. tłumacz tekstów programu.",
          )}
          action={
            budgetOpen ? (
              <Button
                variant="outline"
                size="sm"
                casing="sentence"
                // Live even offline: the sheet it opens says why it cannot save.
                onClick={() => setOpenAct({ kind: "one_off" })}
                leftIcon={<UserPlus size={14} aria-hidden="true" />}
              >
                {t("finance.fees.add_one_off", "Dodaj osobę")}
              </Button>
            ) : undefined
          }
        >
          {ledger.sections.oneOff.map(renderRow)}
        </LedgerSection>
      </div>

      <EditorActionBar
        isOpen={budgetOpen && isDirty}
        description={
          offlineReason ??
          t(
            "finance.draft.description",
            "Zmiany stawek. Wystawianie umów i wypłaty poczekają na zapis.",
          )
        }
        onCancel={ledger.reset}
        onConfirm={() => void ledger.save()}
        isLoading={ledger.isSaving}
        isConfirmDisabled={!isOnline}
      />

      <SelectionBar
        isOpen={budgetOpen && !isDirty && selected.size > 0}
        selectedCount={selected.size}
        form={{ count: formable.length, current: commonForm, onChange: setSelectionForm }}
        charge={{
          count: chargeable.length,
          onRun: () => setOpenAct({ kind: "charge", rows: chargeable }),
        }}
        issue={{ count: issuable.length, onRun: () => void issueSelected() }}
        sign={{ count: signable.length, onRun: () => setOpenAct({ kind: "sign", rows: signable }) }}
        payableCount={payable.length}
        blockedReason={offlineReason}
        isWorking={isIssuing}
        onPay={() => setOpenAct({ kind: "pay", rows: payable })}
        onClear={() => setSelected(new Set())}
      />

      {openAct?.kind === "pay" && (
        <PaySheet
          projectId={projectId}
          kind="fee"
          targets={openAct.rows.flatMap((row) =>
            row.cost_item_id ? [{ id: row.cost_item_id, label: row.payee_name }] : [],
          )}
          onClose={closeAct}
        />
      )}
      {openAct?.kind === "unpay" && openAct.row.cost_item_id && (
        <ReasonSheet
          projectId={projectId}
          mode="unpay"
          targetId={openAct.row.cost_item_id}
          subtitle={openAct.row.payee_name}
          onClose={closeAct}
        />
      )}
      {openAct?.kind === "annul" && openAct.row.contract && (
        <ReasonSheet
          projectId={projectId}
          mode="annul"
          targetId={openAct.row.contract.id}
          subtitle={`${openAct.row.contract.number} · ${openAct.row.payee_name}`}
          onClose={closeAct}
        />
      )}
      {openAct?.kind === "sign" && (
        <SignSheet projectId={projectId} rows={openAct.rows} onClose={closeAct} />
      )}
      {openAct?.kind === "charge" && (
        <ChargeSelectionSheet
          projectId={projectId}
          rows={openAct.rows}
          fundings={fundings}
          onClose={closeAct}
        />
      )}
      {openAct?.kind === "hours" && (
        <HoursSheet projectId={projectId} row={openAct.row} onClose={closeAct} />
      )}
      {openAct?.kind === "details" && (
        <FeeDetailsSheet
          projectId={projectId}
          row={openAct.row}
          lines={ledger.budget.lines}
          onClose={closeAct}
        />
      )}
      {openAct?.kind === "one_off" && (
        <OneOffPayeeSheet projectId={projectId} onClose={closeAct} />
      )}
      {openAct?.kind === "funding" && openAct.row.cost_item_id && (
        <CostAllocationSheet
          projectId={projectId}
          costItemId={openAct.row.cost_item_id}
          label={openAct.row.payee_name}
          available={openAct.row.allocatable}
          valuation={isValuationRow(openAct.row)}
          allocations={openAct.row.allocations}
          fundings={fundings}
          onClose={closeAct}
        />
      )}
    </>
  );
}

export default function FeesPage(): React.JSX.Element {
  const { project, setDirty } = useOutletContext<ProjectHubContext>();
  return <FeesWorkspace projectId={String(project.id)} onDirtyStateChange={setDirty} />;
}
