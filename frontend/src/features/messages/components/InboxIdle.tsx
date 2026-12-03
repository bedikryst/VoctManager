/**
 * @file InboxIdle.tsx
 * @description The room's page on the desk while no conversation is open: one
 * sentence on the inbox's state, set in the serif. It lists nothing: every
 * conversation already stands in the column beside it, and the work waiting
 * is counted on the column's tabs (`Nowe`, `Bez opieki`), so a list here would
 * be a second directory of the same rows. An inbox with no conversation at
 * all offers the one act there is, `Nowa wiadomość`, in gold.
 * @module features/messages/components/InboxIdle
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/shared/ui/primitives/Button";
import { Heading, Text } from "@/shared/ui/primitives/typography";
import type { ChannelSummary, ThreadSummary } from "../types/messages.dto";

interface InboxIdleProps {
  readonly threads: readonly ThreadSummary[];
  readonly channels: readonly ChannelSummary[];
  readonly isManager: boolean;
  readonly onCompose: () => void;
}

export const InboxIdle = ({ threads, channels, isManager, onCompose }: InboxIdleProps): React.JSX.Element => {
  const { t } = useTranslation();

  const live = threads.filter((thread) => thread.status !== "ARCHIVED");
  const awaitsAssignment = isManager && live.some((thread) => thread.status === "OPEN" && !thread.assignee);
  const hasUnread = live.some((thread) => thread.unread) || channels.some((channel) => channel.unread);
  const isEmpty = threads.length === 0 && channels.length === 0;

  const sentence = isEmpty
    ? t("messages.deck.empty_title", "Cisza w skrzynce")
    : awaitsAssignment
      ? t("messages.deck.lead_assign", "Zgłoszenia czekają na przydział.")
      : hasUnread
        ? isManager
          ? t("messages.deck.lead_unread", "Są nowe wiadomości.")
          : t("messages.deck.lead_unread_artist", "Masz nowe wiadomości.")
        : isManager
          ? t("messages.deck.summary_clear", "Wszystko ogarnięte.")
          : t("messages.deck.summary_clear_artist", "Brak nowych wiadomości.");

  const hint = isEmpty
    ? t("messages.deck.empty", "Nie ma jeszcze żadnych rozmów. Zacznij nową wiadomością.")
    : t("messages.idle.pick", "Wybierz rozmowę z listy obok.");

  return (
    <div className="flex max-w-xl flex-col items-start pt-24">
      <Heading as="h1" size="3xl" weight="medium" className="text-balance">
        {sentence}
      </Heading>
      <Text as="p" size="base" color="muted" className="mt-3">
        {hint}
      </Text>
      {isEmpty && (
        <Button type="button" variant="primary" casing="sentence" onClick={onCompose} className="mt-6">
          {t("messages.new", "Nowa wiadomość")}
        </Button>
      )}
    </div>
  );
};
