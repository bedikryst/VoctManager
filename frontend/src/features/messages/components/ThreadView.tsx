/**
 * @file ThreadView.tsx
 * @description Active 1:1 conversation: header (counterpart + an overflow menu
 * carrying the reading size, and triage on top of it for managers), day-grouped
 * scrolling history, and a composer with optimistic send. Marks the thread read
 * on open. Async by design — no presence/typing indicators.
 *
 * It fills whatever chassis it is handed and knows about neither: a `GlassCard`
 * pane on a desktop, `ConversationSurface` on a phone. Both give it a bounded
 * height, so the stream is the only band that scrolls.
 * @module features/messages/components
 */

import React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  Hand,
  FolderOpen,
  MoreVertical,
  RotateCcw,
  Undo2,
} from "lucide-react";

import { Avatar } from "@/shared/ui/composites/Avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/composites/DropdownMenu";
import { Heading, Label } from "@/shared/ui/primitives/typography";
import { Badge } from "@/shared/ui/primitives/Badge";
import { Button } from "@/shared/ui/primitives/Button";
import {
  useMarkThreadRead,
  useOlderThreadMessages,
  usePostMessage,
  useThread,
  useUpdateThread,
} from "../api/messages.queries";
import { useProjectsLite } from "../api/projects.lite";
import { hasSeveralCounterparts, startsSenderRun } from "../lib/messageRuns";
import { useMessageTextStep, useMessageTextStyle } from "../lib/messageTextScale";
import { dayLabel, groupMessagesByDay } from "../lib/time";
import { useConversationDraft } from "../lib/useConversationDraft";
import { useStickyScroll } from "../lib/useStickyScroll";
import type { UserBrief } from "../types/messages.dto";
import { ConversationGate } from "./ConversationGate";
import { EarlierMessages } from "./EarlierMessages";
import { MessageBubble } from "./MessageBubble";
import { MessageComposer } from "./MessageComposer";
import { MessageTextSizeControl } from "./MessageTextSizeControl";
import { DayDivider } from "@/shared/ui/composites/DayDivider";
import { projectHubPath } from "@/features/projects/lib/projectHubRoutes";

interface ThreadViewProps {
  threadId: string;
  isManager: boolean;
  me: UserBrief;
  onBack?: () => void;
}

export const ThreadView: React.FC<ThreadViewProps> = ({
  threadId,
  isManager,
  me,
  onBack,
}) => {
  const { t } = useTranslation();
  const { data: thread, isError, refetch } = useThread(threadId);
  const markRead = useMarkThreadRead();
  const updateThread = useUpdateThread(threadId);
  const {
    draft: body,
    setDraft: setBody,
    restoreUndelivered,
  } = useConversationDraft();
  const postMessage = usePostMessage(threadId, me, { onUndelivered: restoreUndelivered });
  const olderMessages = useOlderThreadMessages(threadId);
  const { data: projects = [] } = useProjectsLite(thread?.context_type === "PROJECT");

  const textStep = useMessageTextStep();
  const textStyle = useMessageTextStyle();
  const stream = useStickyScroll(thread?.messages.length ?? 0, textStep);

  // Mark read once whenever the thread surfaces as unread.
  React.useEffect(() => {
    if (thread?.unread) {
      markRead.mutate(threadId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread?.id, thread?.unread, threadId]);

  const handleSend = () => {
    const trimmed = body.trim();
    if (!trimmed) return;
    setBody("");
    // The reader may have scrolled back through the history before replying;
    // their own message is the one thing that always has to land in view.
    stream.pinToBottom();
    postMessage.mutate(trimmed);
  };

  const handleLoadOlder = () => {
    const oldest = thread?.messages[0];
    if (!oldest || olderMessages.isPending) return;
    // Measured on the way in, applied on the way out: the callback lands before
    // React commits the prepend, which is what makes the anchor exact.
    olderMessages.mutate(oldest.id, { onSuccess: stream.anchorTop });
  };

  // The gate is for having NOTHING to show. A poll that fails over a history
  // already on screen is not an error state — the messages in hand are still
  // true, the interval retries on its own, and replacing them with an alarm
  // would make a lift ride cost the reader their conversation.
  if (!thread) {
    return (
      <ConversationGate
        status={isError ? "failed" : "checking"}
        loadingMessage={t("messages.thread.loading", "Ładowanie rozmowy…")}
        onRetry={() => void refetch()}
        onBack={onBack}
      />
    );
  }

  // By side, not by role: a manager can be the artist of a thread.
  const counterpart = thread.viewer_is_party ? thread.assignee : thread.artist;
  const counterpartName = counterpart?.name ?? t("messages.list.management", "Zarząd");
  const avatar = (
    <Avatar
      size="md"
      src={counterpart?.avatar_url}
      name={counterpartName}
    />
  );
  // A manager writing to a singer opens that singer's dossier from the header,
  // attendance included. The deep link reaches archived singers too: the roster
  // loads them and starts unfiltered. A singer's counterpart is a manager, who
  // has no dossier to open.
  const dossierHref =
    isManager && !thread.viewer_is_party ? `/panel/artists?focus=${thread.artist.id}` : null;
  const openProfileLabel = t("messages.thread.open_profile", "Otwórz profil");
  const isResolved = thread.status === "RESOLVED";
  // The support assistant answered a report here. A reply goes to the manager, not
  // to the assistant, and a new problem belongs in a report filed from the screen
  // it happens on: that is what carries the screen and the app version along.
  const answersAReport =
    thread.viewer_is_party && thread.messages.some((message) => message.author_name);
  const ownedByMe = thread.assignee?.id === me.id;
  const groups = groupMessagesByDay(thread.messages);
  // A thread left in the management queue can be answered by several conductors,
  // and then "who wrote this" is a real question the header cannot answer — so it
  // borrows the channel's identity treatment. With one counterpart it stays off.
  const namesSenders = hasSeveralCounterparts(thread.messages);
  const menuLabel = t("messages.conversation.actions", "Opcje rozmowy");
  const claimLabel = t("messages.thread.claim", "Przejmij");
  const releaseLabel = t("messages.thread.release", "Do kolejki");
  const statusLabel = isResolved
    ? t("messages.thread.reopen", "Otwórz ponownie")
    : t("messages.thread.resolve", "Zamknij");

  const projectContext =
    thread.context_type === "PROJECT" && thread.context_id
      ? {
          id: thread.context_id,
          name:
            projects.find((p) => p.id === thread.context_id)?.title ??
            t("messages.context.project", "Projekt"),
        }
      : null;

  return (
    // The reading size is scoped to the conversation and set on its root, so
    // the bubbles and the composer inside it move together and nothing else does.
    <div className="flex h-full min-h-0 flex-col" style={textStyle}>
      {/* Header */}
      <div className="flex shrink-0 items-center gap-3 border-b border-hairline-strong px-3 py-3 sm:px-5 sm:py-4">
        {onBack && (
          <Button
            variant="icon"
            size="icon"
            type="button"
            onClick={onBack}
            aria-label={t("common.back", "Wstecz")}
            className="-ml-2 shrink-0 md:hidden"
          >
            <ArrowLeft size={18} />
          </Button>
        )}
        {dossierHref ? (
          // The name beside it is the same link and the one in the tab order.
          <Link
            to={dossierHref}
            title={openProfileLabel}
            tabIndex={-1}
            aria-hidden="true"
            className="shrink-0 rounded-full transition-opacity hover:opacity-80"
          >
            {avatar}
          </Link>
        ) : (
          avatar
        )}
        <div className="min-w-0 flex-1">
          <Heading as="h3" size="lg" color="graphite" className="truncate">
            {thread.subject}
          </Heading>
          {/* One line, and it stays one: wrapping put the counterpart's name on a
              second row the moment a project chip or a narrow phone joined it. */}
          <div className="flex min-w-0 items-center gap-x-2 overflow-hidden">
            {dossierHref ? (
              <Link to={dossierHref} title={openProfileLabel} className="group flex min-w-0">
                <Label
                  size="xs"
                  color="muted"
                  weight="medium"
                  className="truncate transition-colors group-hover:text-ethereal-gold"
                >
                  {counterpartName}
                </Label>
              </Link>
            ) : (
              <Label size="xs" color="muted" weight="medium" className="truncate">
                {counterpartName}
              </Label>
            )}
            {/* One chip for one fact. Only a manager can open the project, so the
                link — not a second colour — is what marks it as reachable. */}
            {projectContext &&
              (isManager ? (
                <Link
                  to={projectHubPath(projectContext.id)}
                  title={t("messages.context.view_project", "Otwórz projekt")}
                  className="min-w-0"
                >
                  <Badge
                    casing="natural"
                    variant="neutral"
                    icon={<FolderOpen size={11} className="text-ethereal-gold" />}
                    className="min-w-0 max-w-full py-0.5 transition-colors hover:border-ethereal-gold/50 hover:bg-ethereal-gold/10"
                  >
                    <span className="truncate">{projectContext.name}</span>
                  </Badge>
                </Link>
              ) : (
                <Badge
                  casing="natural"
                  variant="neutral"
                  icon={<FolderOpen size={11} className="text-ethereal-gold/70" />}
                  className="min-w-0 max-w-full py-0.5"
                >
                  <span className="truncate">{projectContext.name}</span>
                </Badge>
              ))}
          </div>
        </div>

        {/* Triage is two or three occasional actions on a conversation, which is
            what an overflow menu is for. As labelled buttons they were ~100px of
            the ~230px the name beside them had to live in. The menu is no longer
            manager-only: the reading size below it is everybody's, and it is set
            here because that is where the reader feels it. */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="icon"
              size="icon"
              type="button"
              className="shrink-0"
              aria-label={menuLabel}
              title={menuLabel}
            >
              <MoreVertical size={18} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {/* Triage is the managing side's. A manager who is this thread's
                artist reads it as an artist and would only take it from its owner. */}
            {isManager && !thread.viewer_is_party && (
              <>
                {ownedByMe ? (
                  <DropdownMenuItem
                    icon={<Undo2 size={15} />}
                    disabled={updateThread.isPending}
                    onSelect={() => updateThread.mutate({ assignee_id: null })}
                  >
                    {releaseLabel}
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem
                    icon={<Hand size={15} />}
                    disabled={updateThread.isPending}
                    onSelect={() => updateThread.mutate({ assignee_id: me.id })}
                  >
                    {claimLabel}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  icon={isResolved ? <RotateCcw size={15} /> : <Check size={15} />}
                  disabled={updateThread.isPending}
                  onSelect={() =>
                    updateThread.mutate({ status: isResolved ? "OPEN" : "RESOLVED" })
                  }
                >
                  {statusLabel}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            <MessageTextSizeControl />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Messages */}
      <div
        ref={stream.ref}
        onScroll={stream.onScroll}
        className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3 py-3 no-scrollbar sm:px-5 sm:py-4"
      >
        {thread.messages_page.has_older && (
          <EarlierMessages isLoading={olderMessages.isPending} onLoad={handleLoadOlder} />
        )}
        {groups.map((group) => (
          <React.Fragment key={group.key}>
            <DayDivider label={dayLabel(group.iso, t)} />
            {group.items.map((message, index) => (
              <MessageBubble
                key={message.id}
                message={message}
                group={
                  namesSenders
                    ? { startsRun: startsSenderRun(group.items, index) }
                    : undefined
                }
              />
            ))}
          </React.Fragment>
        ))}
      </div>

      <MessageComposer
        value={body}
        onChange={setBody}
        onSend={handleSend}
        placeholder={t("messages.thread.composer", "Napisz wiadomość…")}
        hint={
          isResolved
            ? t(
                "messages.thread.resolved_hint",
                "Wątek zamknięty — wysłanie odpowiedzi otworzy go ponownie.",
              )
            : answersAReport
              ? t("messages.thread.assistant_hint", {
                  name: counterpartName,
                  defaultValue:
                    "Odpowiedź przeczyta {{name}}, nie asystent. Nowy problem zgłoś dymkiem na ekranie, na którym go widać.",
                })
              : undefined
        }
      />
    </div>
  );
};
