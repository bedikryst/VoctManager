/**
 * @file ConversationHead.tsx
 * @description The head of an open conversation, in the two forms its chassis
 * need. On the desk the conversation is the room's page, so its head is the
 * page's: an optional overline that says what the state asks (`Do
 * przydziału`), the title in Cormorant, one byline of facts joined by commas,
 * and the acts at the right, the state's gold among them. On a phone it is the
 * surface's compact bar: the way back, the counterpart's avatar, the title and
 * the byline on one line each, the acts at the end.
 * @module features/messages/components/ConversationHead
 */

import React from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft } from "lucide-react";

import { Button } from "@/shared/ui/primitives/Button";
import { Heading, Text } from "@/shared/ui/primitives/typography";

export type ConversationForm = "page" | "surface";

interface ConversationHeadProps {
  readonly form: ConversationForm;
  readonly title: string;
  /** Facts about the conversation; empty ones are dropped, the rest joined by commas. */
  readonly byline: readonly React.ReactNode[];
  /** What the state asks, above the title on the desk. */
  readonly overline?: string | null;
  /** The counterpart's avatar, on the phone's bar only. */
  readonly leading?: React.ReactNode;
  readonly actions: React.ReactNode;
  readonly onBack?: () => void;
}

const joinFacts = (facts: readonly React.ReactNode[]): React.ReactNode[] =>
  facts
    .filter((fact) => fact !== null && fact !== undefined && fact !== false && fact !== "")
    .flatMap((fact, index) => (index === 0 ? [fact] : [", ", fact]))
    .map((part, index) => <React.Fragment key={index}>{part}</React.Fragment>);

export const ConversationHead = ({
  form,
  title,
  byline,
  overline,
  leading,
  actions,
  onBack,
}: ConversationHeadProps): React.JSX.Element => {
  const { t } = useTranslation();

  if (form === "page") {
    return (
      <header className="flex shrink-0 items-end justify-between gap-6 border-b border-hairline pb-5">
        <div className="min-w-0">
          {overline && (
            <Text as="p" size="sm" weight="medium" color="graphite" className="mb-1">
              {overline}
            </Text>
          )}
          <Heading as="h1" size="3xl" weight="medium" className="text-balance">
            {title}
          </Heading>
          <Text as="p" size="sm" color="muted" className="mt-1.5">
            {joinFacts(byline)}
          </Text>
        </div>
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      </header>
    );
  }

  return (
    <header className="flex shrink-0 items-center gap-3 border-b border-hairline-strong px-3 py-3 sm:px-5 sm:py-4">
      {onBack && (
        <Button
          variant="icon"
          size="icon"
          type="button"
          onClick={onBack}
          aria-label={t("common.back", "Wstecz")}
          className="-ml-2 shrink-0"
        >
          <ArrowLeft size={18} />
        </Button>
      )}
      {leading}
      <div className="min-w-0 flex-1">
        <Heading as="h1" size="lg" color="graphite" className="truncate">
          {title}
        </Heading>
        {/* One line, and it stays one: wrapping put the counterpart's name on a
            second row the moment a project joined it on a narrow phone. */}
        <Text as="p" size="xs" color="muted" className="truncate">
          {joinFacts(byline)}
        </Text>
      </div>
      <div className="flex shrink-0 items-center gap-1">{actions}</div>
    </header>
  );
};
