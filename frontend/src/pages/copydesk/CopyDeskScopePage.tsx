/**
 * @file CopyDeskScopePage.tsx
 * @description `/panel/redakcja/:scope` — one page of the site, editable, in the
 * order it is read. Default export required for the lazy route.
 *
 * The surface is a column of the page's own text, not a table of keys: the
 * contract's declaration order IS the sequence `/koncerty/[id]` prints, so an
 * editor scrolling this is walking the concert page. Everything else on screen
 * is either a language of the same paragraph or an exception worth a chip.
 *
 * The page opens under its title (`SheetHead`, the page's name), a muted line
 * of where the reader stands, and the languages on screen as the sheet's tab
 * row (`SheetTabs`, in words). The legend of the fields' controls and chips is
 * folded into one line; only the notes with a consequence (markup, French
 * spacing) stand open. Everything starts on the page's left edge, under the
 * back link, and the width follows the locale switch: one language wants a
 * measure a person can read; three want the room, and a column that stayed
 * 3xl wide would print the French of a several-hundred-word `note` in a ribbon.
 * @module pages/copydesk/CopyDeskScopePage
 */

import React, { useCallback, useMemo, useState } from "react";
import { useOutletContext, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { CircleHelp, ExternalLink } from "lucide-react";

import { DeskNotice } from "@/features/copydesk/components/DeskNotice";
import { ScopeReviewMark } from "@/features/copydesk/components/ScopeReviewMark";
import { SegmentRow } from "@/features/copydesk/components/SegmentRow";
import { SittingClosure } from "@/features/copydesk/components/SittingClosure";
import {
  useCopyDeskSegments,
  useSaveProposal,
  useWithdrawProposal,
} from "@/features/copydesk/api/copydesk.queries";
import { commentModeHref } from "@/features/copydesk/lib/commentMode";
import { buildFields } from "@/features/copydesk/lib/fields";
import { formatCount, seenOnDate } from "@/features/copydesk/lib/scopeGroups";
import {
  LOCALE_VIEWS,
  LOCALE_VIEW_ORDER,
  type LocaleViewId,
} from "@/features/copydesk/lib/localeView";
import { isOwnRevisable } from "@/features/copydesk/lib/proposals";
import { useCopyDeskSitting } from "@/features/copydesk/model/sittingStore";
import type { CopyDeskProposalWrite } from "@/features/copydesk/types/copydesk.dto";
import type { CopyDeskOutletContext } from "@/features/copydesk/components/CopyDeskWorkspace";
import { cn } from "@/shared/lib/utils";
import { AutosaveStatus } from "@/shared/ui/composites/AutosaveStatus";
import { FoldLine } from "@/shared/ui/composites/FoldLine";
import { SheetHead } from "@/shared/ui/composites/SheetHead";
import { SheetTabs } from "@/shared/ui/composites/SheetTabs";
import { Button } from "@/shared/ui/primitives/Button";
import { Text } from "@/shared/ui/primitives/typography";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { PageTransition } from "@/shared/ui/kinematics/PageTransition";

/**
 * Whole strings: a width assembled from a variable generates no CSS.
 *
 * One language is capped at a reading measure and the others are not: a column
 * of prose stops being readable somewhere past 80 characters, but two or three
 * columns each need that measure of their own, and a cap sized for one of them
 * squeezes all three into ribbons with the screen empty on both sides. `all`
 * takes whatever the sheet allows.
 */
const VIEW_WIDTH: Readonly<Record<LocaleViewId, string>> = {
  pl: "max-w-3xl",
  "pl-en": "max-w-295",
  "pl-fr": "max-w-295",
  all: "max-w-none",
};

/**
 * In French, to a French typist, whatever language the desk's chrome is in.
 * `lib/typo.ts` only upgrades a space that is already typed before `? ! : ;` to
 * a no-break one and never inserts it (an inserting rule breaks HTML entities),
 * so a missing space is published as typed: "Pourquoi?".
 */
const FRENCH_SPACING_NOTE =
  "Mettez une espace avant « ? ! : ; » : le site la rend insécable.";

export default function CopyDeskScopePage(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const language = i18n.language || "pl";
  const { scope = "" } = useParams<{ scope: string }>();
  const { contents } = useOutletContext<CopyDeskOutletContext>();

  const view = useCopyDeskSitting((state) => state.localeView);
  const setView = useCopyDeskSitting((state) => state.setLocaleView);
  const noteEdit = useCopyDeskSitting((state) => state.noteEdit);
  const [isLegendOpen, setIsLegendOpen] = useState(false);

  const { data, isLoading, error, refetch } = useCopyDeskSegments(scope);
  // `mutate` is stable across renders; the mutation object is not, and a cell
  // holds its save callback in a ref for the flush it runs on unmount.
  const save = useSaveProposal(scope);
  const withdraw = useWithdrawProposal(scope);
  const { mutate: saveProposal } = save;
  const { mutate: withdrawProposal } = withdraw;

  const segments = useMemo(() => data?.segments ?? [], [data]);
  const fields = useMemo(() => buildFields(segments), [segments]);
  const hasMarkup = useMemo(
    () => fields.some((field) => field.kind === "HTML"),
    [fields],
  );
  const locales = LOCALE_VIEWS[view];

  const summary = contents.scopes.find((entry) => entry.scope === scope);
  const title = summary?.label || segments[0]?.scope_label || scope;

  const onSave = useCallback(
    (payload: CopyDeskProposalWrite) => {
      saveProposal(payload, {
        onSuccess: () => noteEdit(),
        onError: () =>
          toast.error(
            t(
              "copy_desk.editor.save_failed",
              "Nie udało się zapisać tej zmiany. Sprawdź połączenie — tekst nadal jest w polu.",
            ),
          ),
      });
    },
    [noteEdit, saveProposal, t],
  );

  const onWithdraw = useCallback(
    (proposalId: string) => {
      withdrawProposal(proposalId, {
        onError: () =>
          toast.error(
            t("copy_desk.editor.withdraw_failed", "Nie udało się cofnąć zmiany."),
          ),
      });
    },
    [t, withdrawProposal],
  );

  // Counted from the payload this page is drawing, not from the contents list:
  // two figures beside each other have to answer for the same set of rows.
  const touched = useMemo(
    () =>
      segments.filter((segment) => segment.proposals.some(isOwnRevisable))
        .length,
    [segments],
  );

  const lede = useMemo(() => {
    const parts = [
      `${formatCount(fields.length, language)} ${t("copy_desk.editor.fields", {
        count: fields.length,
        defaultValue: "pól",
      })}`,
      `${formatCount(segments.length, language)} ${t("copy_desk.contents.segments", {
        count: segments.length,
        defaultValue: "segmentów",
      })}`,
    ];
    if (touched > 0) {
      parts.push(
        `${formatCount(touched, language)} ${t("copy_desk.contents.touched", {
          count: touched,
          defaultValue: "ruszonych",
        })}`,
      );
    }
    // Silent on a page never marked: that is the resting state, and a line
    // saying "not yet read" would stand on every page of a corpus nobody has
    // started.
    if (summary?.seen_at) {
      parts.push(
        t("copy_desk.contents.seen_fact", {
          date: seenOnDate(summary.seen_at, language),
          defaultValue: "przejrzane {{date}}",
        }),
      );
    }
    return `${parts.join(", ")}.`;
  }, [fields.length, language, segments.length, summary?.seen_at, t, touched]);

  const viewLabels: Readonly<Record<LocaleViewId, string>> = {
    pl: t("copy_desk.editor.views.pl", "Polski"),
    "pl-en": t("copy_desk.editor.views.pl_en", "Z angielskim"),
    "pl-fr": t("copy_desk.editor.views.pl_fr", "Z francuskim"),
    all: t("copy_desk.editor.views.all", "Trzy języki"),
  };

  if (isLoading) {
    return <EtherealLoader fullHeight={false} message={t("copy_desk.editor.loading", "Otwieram stronę...")} />;
  }

  if (error || fields.length === 0) {
    return (
      <PageTransition className="min-h-0">
        <DeskNotice
          isAlert={Boolean(error)}
          title={t("copy_desk.editor.missing_title", "Tej strony nie ma w redakcji")}
          description={t(
            "copy_desk.editor.missing_description",
            "Korpus wchodzi tu prosto z repozytorium, osobnym krokiem (copy:sync). Wróć do spisu i wybierz stronę z listy.",
          )}
          action={
            error ? (
              <Button variant="outline" onClick={() => void refetch()}>
                {t("copy_desk.unreachable.retry", "Spróbuj ponownie")}
              </Button>
            ) : undefined
          }
        />
      </PageTransition>
    );
  }

  return (
    <PageTransition className="min-h-0">
      <SheetHead
        title={title}
        actions={
          // A row of its own under the title on a phone (`flex-1` makes the
          // head give it the full width), where the acts wrap; at their
          // natural width beside the title from `md`.
          <div className="flex flex-1 flex-wrap items-center gap-2 md:flex-none">
            {/* Absent where the page has no route the mode runs on: the 404,
                the vault, the legal pages, a concert without a page. */}
            {summary?.path && (
              <Button variant="outline" asChild rightIcon={<ExternalLink size={14} aria-hidden="true" />}>
                <a href={commentModeHref(summary.path)} target="_blank" rel="noopener">
                  {t("copy_desk.editor.comment_mode", "Otwórz tę stronę w trybie uwag")}
                </a>
              </Button>
            )}
            <SittingClosure />
          </div>
        }
      />
      {/* Where the reader stands on arrival: the page's size, the work on it,
          and the day it was read. The ACT of marking it read is at the foot,
          where a page has actually been read; this states the same fact on
          the way in, from the same summary, so the two cannot disagree. */}
      <Text color="muted" className="-mt-1.5 mb-6 max-w-3xl text-pretty">
        {lede}
      </Text>

      <SheetTabs
        items={LOCALE_VIEW_ORDER.map((id) => ({ id, label: viewLabels[id] }))}
        value={view}
        onChange={setView}
        ariaLabel={t("copy_desk.editor.locale_switch", "Języki na ekranie")}
        className="mb-4"
      />

      <div className={cn("flex w-full flex-col gap-3 pb-16", VIEW_WIDTH[view])}>
        {/* The controls appear under a field only once it has been touched, and
            the chips only where a fact exists, so the legend is the one place
            an editor can meet either before meeting it unannounced. Folded:
            it is chrome about chrome, and the page opens on its text. */}
        <FoldLine
          label={t("copy_desk.editor.legend_label", "Objaśnienia")}
          summary={t("copy_desk.editor.legend", "Co znaczą przyciski i oznaczenia przy polach")}
          icon={<CircleHelp size={16} aria-hidden="true" className="text-ethereal-graphite" />}
          open={isLegendOpen}
          onToggle={() => setIsLegendOpen((open) => !open)}
        >
          <div className="flex flex-col gap-2 pb-2 pl-7">
            <Text color="graphite" className="text-pretty">
              {t(
                "copy_desk.editor.controls_note",
                "Pod polem, kiedy coś w nim napiszesz: „Oryginał” pokazuje tekst, który jest teraz na stronie, „Uwaga” dopisuje notkę dla wydawcy, „Cofnij” kasuje Twoją propozycję i zostawia tekst ze strony.",
              )}
            </Text>
            <Text color="graphite" className="text-pretty">
              {t(
                "copy_desk.editor.marks_note",
                "Oznaczenia przy polu: „Przyjęte” i „Odrzucone” to werdykt wydawcy, „Polski się zmienił” znaczy, że tłumaczenie napisano do starszej wersji polskiego, a „Nowe” — że pole pojawiło się od Twojej ostatniej wizyty.",
              )}
            </Text>
          </div>
        </FoldLine>

        {/* Not folded, because it has a consequence: a field carrying tags is
            self-identifying (the editor can see them), and what they cannot
            see is that a tag they delete takes the emphasis or the link off
            the site with it. Said once for the page rather than on each of
            its markup rows. */}
        {hasMarkup && (
          <Text color="graphite" className="text-pretty">
            {t(
              "copy_desk.editor.markup_note",
              "W niektórych polach widać znaczniki strony: „<em>” wyróżnia słowo, „<a …>” robi odnośnik. Poprawiaj tekst między nimi i zostaw je na miejscu — skasowany znacznik zabiera ze strony wyróżnienie albo odnośnik.",
            )}
          </Text>
        )}

        {locales.includes("fr") && (
          <Text color="graphite" lang="fr">
            {FRENCH_SPACING_NOTE}
          </Text>
        )}

        <ul className="mt-2 flex flex-col">
          {fields.map((field) => (
            <SegmentRow
              key={field.key}
              field={field}
              locales={locales}
              readBefore={Boolean(summary?.seen_at)}
              onSave={onSave}
              onWithdraw={onWithdraw}
            />
          ))}
        </ul>

        {/* Two sentences at the foot, and they answer different questions. This
            one is the reader's claim about the PAGE — it clears it off the
            contents list and nothing else. */}
        <ScopeReviewMark scope={scope} summary={summary} language={language} />

        {/* And this one is the desk explaining its own silence. An editor who
            never presses "Skończyłem" has lost nothing, and the sentence that
            says so belongs where the question arises. */}
        <Text color="muted" className="text-pretty">
          {t(
            "copy_desk.editor.autosave_note",
            "Zapisuje się samo. Wydawca dostaje zestawienie pół godziny po tym, jak przestaniesz pisać — albo od razu, kiedy klikniesz „Skończyłem” u góry.",
          )}
        </Text>
      </div>

      {/* The panel's own answer to "is my work saved". It costs the page no
          space — it is portalled, transient, and the desk's surface is already
          full of text. */}
      <AutosaveStatus isSaving={save.isPending || withdraw.isPending} />
    </PageTransition>
  );
}
