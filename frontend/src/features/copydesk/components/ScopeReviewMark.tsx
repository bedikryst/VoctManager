/**
 * @file ScopeReviewMark.tsx
 * @description "I have read this page" — the one act that writes a reader's
 * watermark, and therefore the only thing that moves a page between the two
 * halves of the contents list.
 *
 * **At the foot of the column, deliberately.** The gesture asserts that the page
 * was read, and the foot is where a reader who has actually read one is
 * standing — a control at the page's head would be pressable from the first
 * paragraph and would mean nothing. The desk's other control (`SittingClosure`)
 * stands at the head for the opposite reason: it belongs to the sitting rather than to any
 * one page, and it is an accelerator nobody loses anything by missing. This one
 * is per page and the reader's own claim, so it sits where the claim becomes
 * true.
 *
 * It never gates and never saves: the words were on the server as they were
 * typed. All it does is clear a page off a list.
 * @module features/copydesk/components/ScopeReviewMark
 */

import React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/shared/ui/primitives/Button";
import { Text } from "@/shared/ui/primitives/typography";

import { useMarkScopeSeen } from "../api/copydesk.queries";
import { isPendingReview, seenOnDate } from "../lib/scopeGroups";
import type { CopyDeskScopeSummary } from "../types/copydesk.dto";

interface ScopeReviewMarkProps {
  readonly scope: string;
  /**
   * This page's line of the contents payload. Absent while the corpus is being
   * refreshed, or for a scope the mirror does not hold — the offer then simply
   * does not appear, rather than guessing at a state.
   */
  readonly summary: CopyDeskScopeSummary | undefined;
  readonly language: string;
}

export const ScopeReviewMark = ({
  scope,
  summary,
  language,
}: ScopeReviewMarkProps): React.JSX.Element | null => {
  const { t } = useTranslation();
  const mark = useMarkScopeSeen(scope);

  if (!summary) return null;

  const pending = isPendingReview(summary);
  const seenOn = summary.seen_at ? seenOnDate(summary.seen_at, language) : null;

  const press = (): void => {
    mark.mutate(undefined, {
      onSuccess: () =>
        toast.success(
          t(
            "copy_desk.review_mark.done",
            "Zapisane. Ta strona jest teraz wśród przejrzanych.",
          ),
        ),
      // Nothing was at stake: the mark is bookkeeping about a list, and the
      // words it sits under were saved as they were written.
      onError: () =>
        toast.error(
          t(
            "copy_desk.review_mark.failed",
            "Nie udało się tego zapisać. Spróbuj ponownie za chwilę.",
          ),
        ),
    });
  };

  return (
    // Stacked on a phone: beside the button the sentence gets about half the
    // measure and wraps to four ragged lines, and it is the sentence that has to
    // explain what pressing the button does.
    <div className="mt-4 flex flex-col items-start gap-3 border-t border-hairline pt-5 sm:flex-row sm:items-center sm:gap-5">
      {pending ? (
        <>
          <Button
            variant="outline"
            isLoading={mark.isPending}
            onClick={press}
          >
            {t("copy_desk.review_mark.action", "Przejrzane")}
          </Button>
          <Text color="graphite" className="min-w-0 flex-1 text-pretty">
            {seenOn
              ? t("copy_desk.review_mark.again_note", {
                  date: seenOn,
                  defaultValue:
                    "Czytałeś tę stronę {{date}}; od tego czasu tekst się ruszył. Kliknij, kiedy przejdziesz przez zmiany — strona wróci wtedy do przejrzanych.",
                })
              : t(
                  "copy_desk.review_mark.first_note",
                  "Kliknij, kiedy przejdziesz przez całą stronę — zniknie wtedy ze spisu „do przejrzenia”. Nic tu nie wysyłasz; tekst zapisuje się sam.",
                )}
          </Text>
        </>
      ) : (
        <Text color="graphite" className="text-pretty">
          {t("copy_desk.review_mark.settled", {
            date: seenOn ?? "",
            defaultValue:
              "Przejrzane {{date}}. Ta strona wróci do spisu sama, kiedy jej tekst się zmieni.",
          })}
        </Text>
      )}
    </div>
  );
};
