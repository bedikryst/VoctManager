/**
 * @file MessagesPage.tsx
 * @description Wiadomości, a room with its own column, as Biuro is. On the desk
 * (from 1024 px) the column holds the inbox (search and the new message, the
 * triage tabs, the project channels, then the threads) and the page holds the
 * open conversation, its head the page's (`ConversationHead`), or one sentence
 * on the inbox's state while none is open (`InboxIdle`). On a phone the inbox
 * is the page, and an open conversation leaves it for `ConversationSurface`.
 * Entry point for both roles.
 *
 * The channels of finished and cancelled projects fold into one line at the
 * foot of `Projekty` (`Archiwum: N`, the cover's word for them); one with
 * unread messages stays above the fold, with its project's state as a chip,
 * until it is read. A manager's closed threads are an archive reached from an
 * entry under the list.
 * @module features/messages/MessagesPage
 */

import React, { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Archive, ArrowLeft, ChevronRight, CircleAlert, Plus, RotateCw, Search, SearchX } from "lucide-react";

import { FoldLine } from "@/shared/ui/composites/FoldLine";
import { PageHeader } from "@/shared/ui/composites/PageHeader";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { SheetTabs, type SheetTabItem } from "@/shared/ui/composites/SheetTabs";
import { ShellSheet } from "@/shared/ui/composites/ShellSheet";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { PageTransition } from "@/shared/ui/kinematics/PageTransition";
import { Button } from "@/shared/ui/primitives/Button";
import { Input } from "@/shared/ui/primitives/Input";
import { Caption, Label, Text } from "@/shared/ui/primitives/typography";
import { foldDiacritics } from "@/shared/lib/text";
import { useIsShellDesk } from "@/shared/lib/dom/useMediaQuery";
import { useAuth } from "@/app/providers/AuthProvider";
import { isManager as resolveIsManager } from "@/shared/auth/rbac";
import { isClosedProjectStatus } from "@/features/projects/constants/projectDomain";

import { useChannels, useThreads } from "./api/messages.queries";
import { ThreadList } from "./components/ThreadList";
import { ThreadView } from "./components/ThreadView";
import { ChannelList } from "./components/ChannelList";
import { ChannelView } from "./components/ChannelView";
import { InboxIdle } from "./components/InboxIdle";
import { ConversationSurface } from "./components/ConversationSurface";
import { NewThreadModal } from "./components/NewThreadModal";
import type { ChannelSummary, ThreadSummary, UserBrief } from "./types/messages.dto";

type TriageFilter = "all" | "unread" | "unassigned" | "mine";

/**
 * Filters whose size is WORK the reader has to do, so the figure earns its place on
 * the control. "Wszystkie" is the resting default, not a backlog, and a number on it
 * would put a chip on every segment.
 */
const COUNTED_FILTERS: ReadonlySet<TriageFilter> = new Set(["unread", "unassigned", "mine"]);

/** A channel that has gone under the `Archiwum` fold: its project is over and nothing in it is unread. */
const isArchivedChannel = (channel: ChannelSummary): boolean =>
  isClosedProjectStatus(channel.project_status) && !channel.unread;

const MessagesPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { threadId, channelId } = useParams<{ threadId?: string; channelId?: string }>();
  const { user } = useAuth();

  const isManager = resolveIsManager(user);
  const isDesk = useIsShellDesk();
  const threadsQuery = useThreads();
  const channelsQuery = useChannels();
  const { data: threads = [], isPending: threadsLoading } = threadsQuery;
  const { data: channels = [], isPending: channelsLoading } = channelsQuery;
  const [isComposerOpen, setComposerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<TriageFilter>("all");
  // Closed threads are an archive the manager visits, not a queue beside the
  // others, so they are reached from an entry under the list rather than a filter.
  const [showClosed, setShowClosed] = useState(false);
  const [isArchiveOpen, setArchiveOpen] = useState(false);

  const me = useMemo<UserBrief>(
    () => ({
      id: Number(user?.id ?? 0),
      name:
        [user?.first_name, user?.last_name].filter(Boolean).join(" ") ||
        user?.email ||
        "",
    }),
    [user],
  );

  const hasSelection = !!(threadId || channelId);
  /** The conversation owns the whole screen: a phone with one open. */
  const isImmersive = hasSelection && !isDesk;
  const isLoading = threadsLoading || channelsLoading;
  const inboxPaused = (threadsLoading && threadsQuery.isPaused) || (channelsLoading && channelsQuery.isPaused);
  // Only a list that never arrived is a failure. A poll failing over an inbox
  // already on screen keeps it — the interval retries on its own. Either half
  // missing counts: an inbox without its channels would read as complete.
  const inboxFailed =
    (threadsQuery.isError && !threadsQuery.data) ||
    (channelsQuery.isError && !channelsQuery.data);
  const isRetryingInbox = threadsQuery.isFetching || channelsQuery.isFetching;
  const retryInbox = () => {
    if (!threadsQuery.data) void threadsQuery.refetch();
    if (!channelsQuery.data) void channelsQuery.refetch();
  };
  const isSearching = query.trim().length > 0;
  const isNarrowed = isSearching || filter !== "all" || showClosed;

  const q = foldDiacritics(query.trim());

  /**
   * One predicate per axis, shared by the visible list and by the tab counts. A
   * count computed on its own copy of the rules is a count that eventually
   * disagrees with the rows it promises — and it disagrees silently.
   */
  const select = useMemo(() => {
    const matchesThread = (th: ThreadSummary, f: TriageFilter): boolean => {
      switch (f) {
        // ARCHIVED is out of every live view, "Moje" included: a thread the
        // default hides must not reappear under a sibling filter.
        case "all":
          return th.status !== "ARCHIVED";
        case "unread":
          return th.unread && th.status !== "ARCHIVED";
        case "unassigned":
          return !th.assignee && th.status === "OPEN";
        case "mine":
          return th.assignee?.id === me.id && th.status !== "ARCHIVED";
      }
    };
    const threadMatchesQuery = (th: ThreadSummary): boolean =>
      !q ||
      foldDiacritics(
        `${th.subject} ${th.snippet} ${th.artist.name} ${th.assignee?.name ?? ""}`,
      ).includes(q);
    const channelMatchesQuery = (ch: ChannelSummary): boolean =>
      !q || foldDiacritics(`${ch.project_name} ${ch.snippet}`).includes(q);

    // Channels only belong to the views that do not talk about assignment or
    // thread status — a group channel has neither.
    const showsChannels = (f: TriageFilter): boolean => f === "all" || f === "unread";

    return {
      threads: (f: TriageFilter) =>
        threads.filter((th) => matchesThread(th, f) && threadMatchesQuery(th)),
      channels: (f: TriageFilter) =>
        showsChannels(f)
          ? channels.filter((ch) => (f !== "unread" || ch.unread) && channelMatchesQuery(ch))
          : [],
      closed: () => threads.filter((th) => th.status === "RESOLVED" && threadMatchesQuery(th)),
    };
  }, [threads, channels, q, me.id]);

  const closedThreads = useMemo(() => select.closed(), [select]);
  const visibleThreads = useMemo(
    () => (showClosed ? closedThreads : select.threads(filter)),
    [select, filter, showClosed, closedThreads],
  );
  const visibleChannels = useMemo(
    () => (showClosed ? [] : select.channels(filter)),
    [select, filter, showClosed],
  );
  const liveChannels = visibleChannels.filter((channel) => !isArchivedChannel(channel));
  const archivedChannels = visibleChannels.filter(isArchivedChannel);
  // A search reaches into the fold: a match the reader cannot see is no match.
  const showsArchive = isArchiveOpen || isSearching;

  // No icons: four segments and their figures have to hold one row of the
  // column, and the words are what tell the filters apart.
  const filterItems = useMemo<SheetTabItem<TriageFilter>[]>(() => {
    const defs: Array<{ id: TriageFilter; label: string }> = isManager
      ? [
          { id: "all", label: t("messages.filter.all", "Wszystkie") },
          { id: "unread", label: t("messages.filter.unread", "Nowe") },
          { id: "unassigned", label: t("messages.filter.unassigned", "Bez opieki") },
          { id: "mine", label: t("messages.filter.mine", "Moje") },
        ]
      : [
          { id: "all", label: t("messages.filter.all", "Wszystkie") },
          { id: "unread", label: t("messages.filter.unread", "Nowe") },
        ];

    return defs.map((def) => {
      if (!COUNTED_FILTERS.has(def.id)) return def;
      const size = select.threads(def.id).length + select.channels(def.id).length;
      // Zero is the resting state and says nothing; the segment keeps its label.
      return size > 0 ? { ...def, count: size } : def;
    });
  }, [isManager, select, t]);

  const selectThread = (id: string) => navigate(`/panel/messages/${id}`);
  const selectChannel = (id: string) => navigate(`/panel/messages/channel/${id}`);
  // `replace`, not push: leaving a conversation by the in-app arrow used to
  // stack [list, thread, list], so the hardware back button re-opened the
  // conversation the member had just closed.
  const clearSelection = () => navigate("/panel/messages", { replace: true });
  const handleCreated = (id: string) => navigate(`/panel/messages/${id}`);
  const handleAnnounced = (id: string) => navigate(`/panel/messages/channel/${id}`);
  const openComposer = () => setComposerOpen(true);

  const resetView = () => {
    setQuery("");
    setFilter("all");
    setShowClosed(false);
  };

  const nothingToShow = visibleChannels.length === 0 && visibleThreads.length === 0;
  const newMessageLabel = t("messages.new", "Nowa wiadomość");
  const form = isDesk ? "page" : "surface";

  // Built once and mounted in exactly ONE chassis: rendering it in a hidden
  // pane as well would put a second live conversation behind the surface —
  // two polls, and two components racing to mark the same thread read.
  const conversation = channelId ? (
    <ChannelView
      key={channelId}
      channelId={channelId}
      isManager={isManager}
      me={me}
      form={form}
      onBack={isDesk ? undefined : clearSelection}
    />
  ) : threadId ? (
    <ThreadView
      key={threadId}
      threadId={threadId}
      isManager={isManager}
      me={me}
      form={form}
      onBack={isDesk ? undefined : clearSelection}
    />
  ) : null;

  const inboxList = inboxFailed ? (
    <StatePanel
      variant="inline"
      tone="danger"
      icon={<CircleAlert size={24} strokeWidth={1.5} />}
      title={t("messages.list.load_failed", "Nie udało się wczytać skrzynki")}
      description={t("messages.conversation.load_failed_desc", "Sprawdź połączenie i spróbuj ponownie.")}
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={retryInbox}
          isLoading={isRetryingInbox}
          leftIcon={<RotateCw size={14} />}
        >
          {t("messages.conversation.retry", "Spróbuj ponownie")}
        </Button>
      }
    />
  ) : isLoading ? null : nothingToShow ? (
    isNarrowed ? (
      <StatePanel
        variant="inline"
        icon={<SearchX size={24} strokeWidth={1.5} />}
        title={t("messages.list.no_match", "Brak rozmów dla tego filtra.")}
        actions={
          <Button type="button" variant="ghost" size="sm" onClick={resetView}>
            {t("messages.list.reset", "Pokaż wszystkie")}
          </Button>
        }
      />
    ) : isDesk ? null : (
      <StatePanel
        variant="inline"
        sign={{ kind: "stave" }}
        title={t("messages.list.empty_title", "Cisza w skrzynce")}
        description={t("messages.list.empty", "Nie ma jeszcze żadnych rozmów. Zacznij nową wiadomością.")}
      />
    )
  ) : (
    <div className="flex flex-col gap-7 pt-4">
      {visibleChannels.length > 0 && (
        <section className="flex flex-col">
          <SectionLabel className="mb-1">{t("messages.section.channels", "Projekty")}</SectionLabel>
          {liveChannels.length > 0 && (
            <ChannelList channels={liveChannels} activeId={channelId} onSelect={selectChannel} />
          )}
          {archivedChannels.length > 0 && (
            <div className="pt-2">
              <FoldLine
                label={t("messages.list.archive_label", "Kanały zakończonych projektów")}
                summary={t("messages.list.archive", "Archiwum: {{count}}", { count: archivedChannels.length })}
                icon={<Archive size={16} strokeWidth={1.75} className="text-ethereal-graphite" />}
                open={showsArchive}
                onToggle={() => setArchiveOpen((open) => !open)}
              >
                <ChannelList
                  channels={archivedChannels}
                  activeId={channelId}
                  onSelect={selectChannel}
                  marksClosed={false}
                />
              </FoldLine>
            </div>
          )}
        </section>
      )}
      {visibleThreads.length > 0 && (
        <section className="flex flex-col">
          <SectionLabel className="mb-1">{t("messages.section.threads", "Wątki")}</SectionLabel>
          <ThreadList threads={visibleThreads} activeId={threadId} onSelect={selectThread} />
        </section>
      )}
      {isManager && !showClosed && closedThreads.length > 0 && (
        <button
          type="button"
          onClick={() => setShowClosed(true)}
          className="flex w-full items-center gap-2 rounded-control py-2.5 text-left text-ethereal-graphite outline-none transition-colors hover:text-ethereal-ink focus-ring"
        >
          <Archive size={14} aria-hidden="true" className="shrink-0 opacity-60" />
          <Label size="sm" color="inherit">
            {t("messages.list.closed_entry", "Zamknięte rozmowy")}
          </Label>
          <Caption color="muted" className="tabular-nums">
            {closedThreads.length}
          </Caption>
          <ChevronRight size={14} aria-hidden="true" className="ml-auto shrink-0 opacity-40" />
        </button>
      )}
    </div>
  );

  const inbox = (
    <div className="flex flex-col">
      <div className="flex items-center gap-2 pb-3">
        <div className="min-w-0 flex-1">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            leftIcon={<Search />}
            placeholder={t("messages.search", "Szukaj rozmowy…")}
            aria-label={t("messages.search", "Szukaj rozmowy…")}
          />
        </div>
        {/* On the desk the new message waits beside the search, in outline:
            the gold belongs to what an open conversation's state asks. */}
        {isDesk && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={openComposer}
            aria-label={newMessageLabel}
            title={newMessageLabel}
            className="shrink-0"
          >
            <Plus size={18} aria-hidden="true" />
          </Button>
        )}
      </div>
      {showClosed ? (
        <div className="flex items-center gap-1">
          <Button
            variant="icon"
            size="icon"
            type="button"
            onClick={() => setShowClosed(false)}
            aria-label={t("messages.list.back_to_inbox", "Wróć do skrzynki")}
            className="-ml-2 shrink-0"
          >
            <ArrowLeft size={16} />
          </Button>
          <Text as="span" size="sm" weight="medium" color="graphite">
            {t("messages.list.closed_entry", "Zamknięte rozmowy")}
          </Text>
        </div>
      ) : (
        <SheetTabs
          dense={isDesk}
          items={filterItems}
          value={filter}
          onChange={setFilter}
          ariaLabel={t("messages.filter.aria", "Filtruj rozmowy")}
        />
      )}
      <div className="relative">
        {!inboxFailed && (isDesk || isLoading || !nothingToShow) && (
          <EtherealLoader
            state={inboxPaused ? "held" : isLoading ? "opening" : "ready"}
            fullHeight={false}
            className={isLoading ? undefined : "pointer-events-none absolute inset-x-0 top-0 h-auto"}
            message={t("messages.list.loading", "Wczytywanie rozmów…")}
          />
        )}
        {inboxList}
      </div>
    </div>
  );

  const composer = (
    <NewThreadModal
      isOpen={isComposerOpen}
      onClose={() => setComposerOpen(false)}
      isManager={isManager}
      onCreated={handleCreated}
      onAnnounced={handleAnnounced}
    />
  );

  if (isDesk) {
    return (
      <PageTransition className="flex min-h-full flex-col">
        <ShellSheet index={inbox} fill>
          {conversation ?? (!inboxFailed && !isLoading && (
            <InboxIdle threads={threads} channels={channels} isManager={isManager} onCompose={openComposer} />
          ))}
        </ShellSheet>
        {composer}
      </PageTransition>
    );
  }

  return (
    <PageTransition className="flex min-h-full flex-col">
      <ShellSheet index={null}>
        <PageHeader
          size="compact"
          title={t("messages.title", "Wiadomości")}
          rightContent={
            // The page's one primary action: the 44 px gold square of the
            // title row, named for screen readers in full.
            <Button
              type="button"
              variant="primary"
              size="icon"
              onClick={openComposer}
              aria-label={newMessageLabel}
              className="h-11 w-11"
            >
              <Plus size={18} aria-hidden="true" />
            </Button>
          }
        />
        {inbox}
      </ShellSheet>
      {isImmersive && <ConversationSurface>{conversation}</ConversationSurface>}
      {composer}
    </PageTransition>
  );
};

export default MessagesPage;
