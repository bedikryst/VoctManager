/**
 * @file CopyDeskPrimer.tsx
 * @description What happens to a sentence after it is edited here, in three
 * steps, at the foot of the desk's front page: a section on the sheet, its
 * steps numbered in plain figures.
 *
 * It exists because the desk is the one surface in the app whose effect is not
 * visible from the surface itself: an edit changes nothing a reader can see,
 * and the distance between "I fixed that word" and "the site says it" is a
 * review, a command run from a checkout, and a deploy. An editor who does not
 * know that reads their own untouched page as a bug and edits it again.
 *
 * Stated once, under the contents, and not repeated on the pages themselves —
 * the text is what those are for. Under the list rather than above it: the
 * desk has one reader, who comes back to finish pages, and the list is what
 * they came for; the route a sentence takes is there to look up. The third step is deliberately vague about
 * timing: the honest answer is "when the developer next writes the patch out",
 * and inventing an interval would promise something nobody is holding.
 * @module features/copydesk/components/CopyDeskPrimer
 */

import React from "react";
import { useTranslation } from "react-i18next";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { Text } from "@/shared/ui/primitives/typography";

interface PrimerStep {
  readonly id: string;
  readonly titleKey: string;
  readonly titleFallback: string;
  readonly bodyKey: string;
  readonly bodyFallback: string;
}

const STEPS: readonly PrimerStep[] = [
  {
    id: "propose",
    titleKey: "copy_desk.primer.propose.title",
    titleFallback: "Piszesz propozycję",
    bodyKey: "copy_desk.primer.propose.body",
    bodyFallback:
      "Klikasz w zdanie, poprawiasz je, zapis idzie sam. Serwis się nie zmienia — przy tym zdaniu staje propozycja.",
  },
  {
    id: "review",
    titleKey: "copy_desk.primer.review.title",
    titleFallback: "Recenzent ją rozstrzyga",
    bodyKey: "copy_desk.primer.review.body",
    bodyFallback:
      "Widzi stare i nowe brzmienie obok siebie i przyjmuje albo odrzuca. Przyjęcie wciąż nie dotyka strony.",
  },
  {
    id: "publish",
    titleKey: "copy_desk.primer.publish.title",
    titleFallback: "Zmiana wchodzi na stronę",
    bodyKey: "copy_desk.primer.publish.body",
    bodyFallback:
      "Przyjęte zdania wpisuje do repozytorium osobne polecenie, a na serwis wprowadza je wdrożenie. Do tego czasu strona mówi to, co mówiła.",
  },
];

export const CopyDeskPrimer = (): React.JSX.Element => {
  const { t } = useTranslation();
  const title = t("copy_desk.primer.title", "Jak to działa");

  return (
    <section aria-label={title} className="max-w-2xl">
      <SectionLabel>{title}</SectionLabel>
      <ol className="flex flex-col gap-4 border-t border-hairline pt-4">
        {STEPS.map((step, index) => (
          <li key={step.id} className="flex gap-3">
            {/* The numeral carries the ordering, so the text never has to say
                "first" or "then" in three languages. */}
            <Text as="span" weight="medium" aria-hidden="true" className="w-4 shrink-0 tabular-nums">
              {index + 1}
            </Text>
            <div className="flex min-w-0 flex-col gap-0.5">
              <Text weight="medium">{t(step.titleKey, step.titleFallback)}</Text>
              <Text color="graphite" className="text-pretty">
                {t(step.bodyKey, step.bodyFallback)}
              </Text>
            </div>
          </li>
        ))}
      </ol>

      {/* The one rule that explains a chip an editor will otherwise read as an
          error: Polish is the source, and a translation whose source moved is
          work waiting rather than something broken. */}
      <Text color="graphite" className="mt-5 border-t border-hairline pt-4 text-pretty">
        {t(
          "copy_desk.primer.source_note",
          "Polski jest źródłem. Kiedy polskie zdanie się zmieni, tłumaczenia przy nim zostają oznaczone jako nieaktualne — nic nie znika i nic nie publikuje się samo.",
        )}
      </Text>
    </section>
  );
};

CopyDeskPrimer.displayName = "CopyDeskPrimer";
