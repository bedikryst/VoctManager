/**
 * @file ConversationGate.tsx
 * @description What a conversation shows before it has a conversation to show —
 * and, either way, the way back out of it.
 *
 * Three states, never one. `checking` is a history still in flight; `failed` is a
 * request that came back with nothing and may come back with something on a
 * retry; `missing` is an answer that will not change (the conversation is gone,
 * or the reader is not part of it, as after a stale link), so it offers no
 * retry and does not blame the connection. On a desktop the difference is a detail
 * in a pane beside an inbox that is still there; on a phone the conversation
 * owns the display, so a loader that also stands in for a dead request is the
 * whole app spinning with no answer and no exit. The back band renders first,
 * from the same markup the loaded header uses, so the chrome does not jump when
 * the data lands.
 * @module features/messages/components
 */

import React from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, CircleAlert, MessageSquareOff, RotateCw } from "lucide-react";

import { parseApiError } from "@/shared/api/errors";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { Button } from "@/shared/ui/primitives/Button";

export type ConversationGateStatus = "checking" | "failed" | "missing";

/** The gate's state for a read that has no data yet: a 404 or a 403 is final. */
export const conversationGateStatus = (isError: boolean, error: unknown): ConversationGateStatus => {
  if (!isError) return "checking";
  const { kind } = parseApiError(error);
  return kind === "notfound" || kind === "permission" ? "missing" : "failed";
};

interface ConversationGateProps {
  status: ConversationGateStatus;
  /** Names what is being waited for — the one line that differs by kind. */
  loadingMessage: string;
  onRetry: () => void;
  onBack?: () => void;
}

export const ConversationGate: React.FC<ConversationGateProps> = ({
  status,
  loadingMessage,
  onRetry,
  onBack,
}) => {
  const { t } = useTranslation();

  return (
    <div className="flex h-full min-h-0 flex-col">
      {onBack && (
        <div className="flex shrink-0 items-center border-b border-hairline-strong px-3 py-3 sm:px-5 sm:py-4">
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
        </div>
      )}

      {status === "missing" ? (
        <StatePanel
          variant="inline"
          icon={<MessageSquareOff size={24} strokeWidth={1.5} />}
          title={t("messages.conversation.missing", "Ta rozmowa jest niedostępna")}
          description={t(
            "messages.conversation.missing_desc",
            "Mogła zostać usunięta albo nie bierzesz w niej udziału.",
          )}
          className="px-6"
        />
      ) : status === "failed" ? (
        <StatePanel
          variant="inline"
          tone="danger"
          icon={<CircleAlert size={24} strokeWidth={1.5} />}
          title={t("messages.conversation.load_failed", "Nie udało się wczytać rozmowy")}
          description={t(
            "messages.conversation.load_failed_desc",
            "Sprawdź połączenie i spróbuj ponownie.",
          )}
          actions={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onRetry}
              leftIcon={<RotateCw size={14} />}
            >
              {t("messages.conversation.retry", "Spróbuj ponownie")}
            </Button>
          }
          className="px-6"
        />
      ) : (
        <EtherealLoader fullHeight={false} message={loadingMessage} />
      )}
    </div>
  );
};

ConversationGate.displayName = "ConversationGate";
