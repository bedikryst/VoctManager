/**
 * @file CopyDeskReviewPage.tsx
 * @description `/panel/redakcja/przeglad` — the reviewer's queue: everything an
 * editor is waiting on a verdict for, and the pile of decisions the repository
 * has not yet been told about. Default export required for the lazy route.
 *
 * The address was promised by stage B in three places — the push, the digest
 * e-mail's CTA and the bell's deep link — and this is what it finally answers.
 *
 * Two things the surface has to keep saying, because getting either wrong makes
 * it lie:
 *
 *  - **Accepting is not publishing.** It marks a value as one the reviewer
 *    means to commit. The road to the site is `copy:apply` → `git diff` →
 *    commit, and `PatchBand` is what keeps that visible after the queue empties.
 *  - **Two proposals on one field are not a conflict to resolve automatically.**
 *    §6b keeps both, the queue prints both, and accepting one leaves the other
 *    open — which the field says, because nothing else on screen could.
 *
 * Reviewing is `is_staff` and not the copy-desk capability: accepting is not an
 * opinion about wording, it is the decision to put a value into the repository.
 * An editor who reaches this address is told that rather than shown a queue
 * they could look at and never settle.
 *
 * Laid as the desk's other pages are: the back link and the title on the
 * page's left edge, the rule as the muted line under it, each page of the
 * site a section (`SectionLabel`, with `Cała strona` as its act) over its
 * fields on hairlines, and the pile waiting for `copy:apply` last. No verdict
 * is gold: the queue holds one per proposal, so none of them is the page's
 * one primary act.
 * @module pages/copydesk/CopyDeskReviewPage
 */

import React, { useCallback, useMemo } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { DeskNotice } from "@/features/copydesk/components/DeskNotice";
import { PatchBand } from "@/features/copydesk/components/PatchBand";
import { QueueField } from "@/features/copydesk/components/QueueField";
import {
  useCopyDeskQueue,
  useReviewProposal,
} from "@/features/copydesk/api/copydesk.queries";
import { buildQueue } from "@/features/copydesk/lib/queue";
import { formatCount } from "@/features/copydesk/lib/scopeGroups";
import type { CopyDeskOutletContext } from "@/features/copydesk/components/CopyDeskWorkspace";
import { parseApiError } from "@/shared/api/errors/parseApiError";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { SheetHead } from "@/shared/ui/composites/SheetHead";
import { Button } from "@/shared/ui/primitives/Button";
import { Text } from "@/shared/ui/primitives/typography";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { PageTransition } from "@/shared/ui/kinematics/PageTransition";

export default function CopyDeskReviewPage(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const language = i18n.language || "pl";
  const { contents } = useOutletContext<CopyDeskOutletContext>();
  const isReviewer = contents.is_reviewer;

  const { data, isLoading, error, refetch } = useCopyDeskQueue(isReviewer);
  const review = useReviewProposal();
  const pendingId = review.isPending
    ? (review.variables?.proposalId ?? null)
    : null;

  const groups = useMemo(() => buildQueue(data?.segments ?? []), [data]);

  const onDecide = useCallback(
    (proposalId: string, status: "ACCEPTED" | "REJECTED", value?: string) => {
      review.mutate(
        { proposalId, status, value },
        {
          onSuccess: () =>
            toast.success(
              status === "ACCEPTED"
                ? t(
                    "copy_desk.queue.accepted_toast",
                    "Przyjęte — czeka w paczce do wpisania.",
                  )
                : t("copy_desk.queue.rejected_toast", "Odrzucone."),
            ),
          onError: (error) =>
            toast.error(
              parseApiError(error).code === "empty_acceptance"
                ? t(
                    "copy_desk.queue.empty_acceptance",
                    "Pusta wartość usunęłaby pole z pliku zamiast je zmienić, więc nie da się jej przyjąć. Odrzuć propozycję.",
                  )
                : t(
                    "copy_desk.queue.verdict_failed",
                    "Nie udało się zapisać decyzji. Spróbuj jeszcze raz.",
                  ),
            ),
        },
      );
    },
    [review, t],
  );

  if (!isReviewer) {
    return (
      <PageTransition className="min-h-0">
        <DeskNotice
          title={t("copy_desk.review.refused_title", "Przegląd należy do wydawcy")}
          description={t(
            "copy_desk.review.refused_description",
            "Przyjęcie zmiany kończy się wpisem do repozytorium, więc rozstrzyga ją osoba, która publikuje serwis. Twoje propozycje czekają na nią w spisie.",
          )}
        />
      </PageTransition>
    );
  }

  if (isLoading) {
    return <EtherealLoader fullHeight={false} message={t("copy_desk.queue.loading", "Zbieram propozycje...")} />;
  }

  if (error || !data) {
    return (
      <PageTransition className="min-h-0">
        <DeskNotice
          isAlert
          title={t("copy_desk.unreachable.title", "Redakcja się nie otworzyła")}
          description={t(
            "copy_desk.queue.unreachable_description",
            "Nie udało się pobrać kolejki. Nic nie zostało rozstrzygnięte — spróbuj ponownie za chwilę.",
          )}
          action={
            <Button variant="outline" onClick={() => void refetch()}>
              {t("copy_desk.unreachable.retry", "Spróbuj ponownie")}
            </Button>
          }
        />
      </PageTransition>
    );
  }

  return (
    <PageTransition className="min-h-0">
      <SheetHead title={t("copy_desk.review.link", "Przegląd zmian")} />
      {/* The rule, said once and before the first verdict — the moment the
          question "what does this button do to the site" actually arises. */}
      <Text color="muted" className="-mt-1.5 mb-10 max-w-3xl text-pretty">
        {t(
          "copy_desk.queue.rule",
          "Przyjęcie nie dotyka serwisu: zbiera zmianę do paczki, którą wpisuje się do repozytorium osobnym poleceniem. Na stronę wchodzi dopiero przez commit.",
        )}
      </Text>

      <div className="flex max-w-4xl flex-col gap-12 pb-16">
        {groups.length === 0 ? (
          <div className="max-w-2xl border-t border-hairline pt-4">
            <Text weight="medium">{t("copy_desk.queue.empty_title", "Nic nie czeka na decyzję")}</Text>
            <Text color="muted" className="mt-1 text-pretty">
              {t(
                "copy_desk.queue.empty_description",
                "Kiedy redaktor zapisze zmianę, pojawi się tutaj — ze starym i nowym brzmieniem obok siebie.",
              )}
            </Text>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-12">
            {groups.map((group) => (
              <section key={group.scope} aria-label={group.label}>
                <SectionLabel
                  count={formatCount(group.proposals, language)}
                  action={
                    <Link
                      to={`/panel/redakcja/${group.scope}`}
                      className="rounded-chip text-sm text-ethereal-ink underline decoration-ethereal-ink/40 underline-offset-4 transition-colors hover:decoration-ethereal-ink focus-ring"
                    >
                      {t("copy_desk.queue.open_page", "Cała strona")}
                    </Link>
                  }
                >
                  {group.label}
                </SectionLabel>
                <ul className="flex flex-col border-b border-hairline">
                  {group.entries.map((entry) => (
                    <QueueField key={entry.segment.id} entry={entry} onDecide={onDecide} pendingId={pendingId} />
                  ))}
                </ul>
              </section>
            ))}
            </div>

            {/* The consequence a reviewer cannot see from any one row, and the
                reason §2 exists: the translations built on a Polish sentence are
                out of date the moment it is accepted. */}
            <Text color="graphite" className="max-w-3xl text-pretty">
              {t(
                "copy_desk.queue.polish_note",
                "Przyjęcie polskiego unieważnia tłumaczenia tego pola — wrócą tu jako nieaktualne, kiedy paczka trafi do repozytorium.",
              )}
            </Text>
          </div>
        )}

        <PatchBand patch={data.patch} />
      </div>
    </PageTransition>
  );
}
