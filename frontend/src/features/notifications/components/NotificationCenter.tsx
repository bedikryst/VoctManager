/**
 * @file NotificationCenter.tsx
 * @description The bell on the cover (`ShellCover`) and the surface it opens.
 * Where the cover is a top bar (from 1024 px) it is a slip of paper dropping
 * from under the bell at the sheet's right edge; on the phone it rises as a
 * draggable bottom sheet. Both share one body (header +
 * unread/earlier sections + empty/loading states); each section folds a burst
 * or a thread into one row (lib/notificationFold). Real enter/exit animations:
 * the scrim and panel are direct `AnimatePresence` children (motion elements),
 * not wrapped in a static div, so closing animates instead of snapping.
 * @module features/notifications/components
 */

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  AnimatePresence,
  motion,
  useDragControls,
  useMotionValue,
  type PanInfo,
  type Transition,
} from "framer-motion";
import { useTranslation } from "react-i18next";
import { Bell, BellOff, Check, ChevronDown, Info, X } from "lucide-react";

import {
  useNotifications,
  useUnreadNotificationCount,
  useMarkAllNotificationsRead,
  useMarkNotificationsSeen,
} from "../api/notifications.queries";
import { foldNotifications, type BellEntry } from "../lib/notificationFold";
import type { NotificationDTO } from "../types/notifications.dto";
import { NotificationItem } from "./NotificationItem";
import { NotificationItemBoundary } from "./NotificationItemBoundary";
import { PushInboxRow } from "./PushInboxRow";

import { Heading, Eyebrow, Text } from "@/shared/ui/primitives/typography";
import { Badge } from "@/shared/ui/primitives/Badge";
import { Button } from "@/shared/ui/primitives/Button";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { cn } from "@/shared/lib/utils";
import { useAuth } from "@/app/providers/AuthProvider";
import { useIsShellDesk } from "@/shared/lib/dom/useMediaQuery";
import { BodyScrollLock } from "@/shared/lib/dom/useBodyScrollLock";
import { useCloseWatcher } from "@/shared/lib/dom/useCloseWatcher";
import { useFocusTrap } from "@/shared/lib/dom/useFocusTrap";

interface NotificationCenterProps {
  className?: string;
}

const DRAWER_SPRING: Transition = {
  type: "spring",
  stiffness: 400,
  damping: 40,
  mass: 0.8,
};

const SHEET_SPRING: Transition = {
  type: "spring",
  stiffness: 340,
  damping: 36,
  mass: 0.8,
};

const SCRIM_TRANSITION: Transition = {
  duration: 0.18,
  ease: [0.22, 1, 0.36, 1],
};

const SWIPE_OFFSET_THRESHOLD = 90;
const SWIPE_VELOCITY_THRESHOLD = 420;

type DayBucketKey = "today" | "yesterday" | "this_week" | "this_month" | "older";
const BUCKET_ORDER: readonly DayBucketKey[] = [
  "today",
  "yesterday",
  "this_week",
  "this_month",
  "older",
];

const startOfDayMs = (date: Date): number => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

const bucketFor = (iso: string, todayStart: number): DayBucketKey => {
  const DAY = 86_400_000;
  const created = startOfDayMs(new Date(iso));
  if (created >= todayStart) return "today";
  if (created >= todayStart - DAY) return "yesterday";
  if (created >= todayStart - 7 * DAY) return "this_week";
  if (created >= todayStart - 30 * DAY) return "this_month";
  return "older";
};

/** Buckets read entries into ordered day groups by their newest row, preserving
 *  newest-first order within each group and dropping any empty bucket. */
const groupByDay = (
  items: readonly BellEntry[],
): { key: DayBucketKey; items: BellEntry[] }[] => {
  const todayStart = startOfDayMs(new Date());
  const map = new Map<DayBucketKey, BellEntry[]>();
  for (const item of items) {
    const key = bucketFor(item.lead.created_at, todayStart);
    const bucket = map.get(key);
    if (bucket) bucket.push(item);
    else map.set(key, [item]);
  }
  return BUCKET_ORDER.filter((key) => map.has(key)).map((key) => ({
    key,
    items: map.get(key)!,
  }));
};

/** Quiet placeholder shown when a single row fails to render (see boundary). */
const FallbackRow: React.FC = () => {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-3 rounded-nested p-3">
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-control bg-ethereal-graphite/10 text-ethereal-graphite/45">
        <Info size={16} strokeWidth={2} aria-hidden="true" />
      </div>
      <Text size="sm" color="muted">
        {t("notifications.render_error", "Nie udało się wyświetlić tego powiadomienia.")}
      </Text>
    </div>
  );
};

export const NotificationCenter: React.FC<NotificationCenterProps> = ({
  className,
}) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const isDesk = useIsShellDesk();

  const panelRef = useRef<HTMLDivElement>(null);
  const dragControls = useDragControls();
  const y = useMotionValue(0);

  const { data: counts } = useUnreadNotificationCount(!!user);
  // `unreadCount` = true per-item unread (header + "mark all read"); `newCount` =
  // new-since-seen (the bell badge, cleared on open).
  const unreadCount = counts?.unread_count ?? 0;
  const newCount = counts?.new_count ?? 0;
  const {
    data: notifications = [],
    isLoading,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useNotifications(!!user);
  const { mutate: markAllRead } = useMarkAllNotificationsRead();
  const { mutate: markSeen } = useMarkNotificationsSeen();

  const close = useCallback(() => setIsOpen(false), []);

  useCloseWatcher(isOpen, close);
  useFocusTrap(panelRef, isOpen);

  // The drag offset survives a swipe-dismiss (see `handleDragEnd`); each open
  // starts the sheet from rest.
  useLayoutEffect(() => {
    if (isOpen) y.set(0);
  }, [isOpen, y]);

  // Opening the centre "sees" everything currently new — clears the bell badge
  // without marking anything read (per-item unread state is untouched).
  useEffect(() => {
    if (isOpen && newCount > 0) markSeen();
  }, [isOpen, newCount, markSeen]);

  // Folded within each read state: the new section holds only what is new, and
  // a thread's read history does not climb back above it.
  const { unread, read } = useMemo(() => {
    const unreadList: NotificationDTO[] = [];
    const readList: NotificationDTO[] = [];
    for (const item of notifications) {
      (item.is_read ? readList : unreadList).push(item);
    }
    return { unread: foldNotifications(unreadList), read: foldNotifications(readList) };
  }, [notifications]);

  const readGroups = useMemo(() => groupByDay(read), [read]);

  const handleDragEnd = (
    _: PointerEvent | MouseEvent | TouchEvent,
    info: PanInfo,
  ) => {
    if (
      info.offset.y > SWIPE_OFFSET_THRESHOLD ||
      info.velocity.y > SWIPE_VELOCITY_THRESHOLD
    ) {
      // Hold the sheet where the finger let go and let the exit carry it down
      // from there; drag's snap-back would pull it up against the exit.
      y.stop();
      close();
    }
  };

  // The count is of notifications, not rows — the unit of the header and the
  // bell badge — and a folded row states how many it holds.
  const renderSection = (
    label: string,
    items: readonly BellEntry[],
    withCount: boolean,
  ): React.JSX.Element => (
    <div className="mb-1.5 last:mb-0">
      <div className="flex items-center gap-2 px-3 pb-1.5 pt-3">
        <Eyebrow
          color="muted"
          weight="medium"
        >
          {label}
        </Eyebrow>
        {withCount && (
          <Badge variant="ink" casing="natural" className="tabular-nums">
            {items.reduce((total, entry) => total + entry.members.length, 0)}
          </Badge>
        )}
      </div>
      <div className="flex flex-col gap-0.5">
        {items.map((entry) => (
          <NotificationItemBoundary key={entry.lead.id} fallback={<FallbackRow />}>
            <NotificationItem
              notification={entry.lead}
              members={entry.members}
              onClosePanel={close}
            />
          </NotificationItemBoundary>
        ))}
      </div>
    </div>
  );

  const header = (
    <div className="flex shrink-0 items-center justify-between gap-3 px-5 pt-4 pb-3">
      <div className="flex min-w-0 flex-col">
        <Heading size="2xl" className="leading-tight text-ethereal-ink">
          {t("notifications.title")}
        </Heading>
        <Text as="span" size="sm" color="muted" className="mt-0.5">
          {unreadCount > 0
            ? t("notifications.unread_count", { count: unreadCount })
            : t("notifications.all_read", "Wszystko przeczytane")}
        </Text>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => markAllRead()}
            title={t("notifications.mark_all_read")}
            aria-label={t("notifications.mark_all_read")}
            className="grid h-9 w-9 place-items-center rounded-control text-ethereal-graphite/60 outline-none transition-colors hover:bg-ethereal-ink/5 hover:text-ethereal-ink focus-ring"
          >
            <Check size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          onClick={close}
          aria-label={t("common.close", "Zamknij")}
          className="grid h-9 w-9 place-items-center rounded-control text-ethereal-graphite/60 outline-none transition-colors hover:bg-ethereal-crimson/10 hover:text-ethereal-crimson focus-ring"
        >
          <X size={16} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    </div>
  );

  const body = (
    <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-[max(env(safe-area-inset-bottom),1rem)]">
      <PushInboxRow onNavigate={close} />
      {isLoading ? (
        <div className="flex h-40 items-center justify-center">
          <EtherealLoader fullHeight={false} />
        </div>
      ) : notifications.length === 0 ? (
        <StatePanel
          variant="inline"
          className="min-h-[240px] px-6"
          icon={<BellOff size={26} strokeWidth={1.5} aria-hidden="true" />}
          title={t("notifications.empty_title")}
          description={t("notifications.empty_subtitle")}
        />
      ) : (
        <>
          {unread.length > 0 &&
            renderSection(t("notifications.section_new", "Nowe"), unread, true)}

          {readGroups.map((group) => (
            <React.Fragment key={group.key}>
              {renderSection(
                t(`notifications.groups.${group.key}`),
                group.items,
                false,
              )}
            </React.Fragment>
          ))}

          {hasNextPage && (
            <div className="flex justify-center pb-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => fetchNextPage()}
                isLoading={isFetchingNextPage}
                leftIcon={<ChevronDown size={14} strokeWidth={2.5} aria-hidden="true" />}
              >
                {t("notifications.show_older", "Pokaż starsze")}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );

  // A count is a measurement: a pill in the cover's ink, ringed in the cover it
  // stands on, as the messages' count beside the rooms is.
  const countBadge = newCount > 0 && (
    <motion.span
      initial={{ transform: "scale(0)", opacity: 0 }}
      animate={{ transform: "scale(1)", opacity: 1 }}
      exit={{ transform: "scale(0)", opacity: 0 }}
      aria-hidden="true"
      className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-folder-ink px-1 text-[10px] font-semibold leading-none text-folder tabular-nums ring-2 ring-folder"
    >
      {newCount > 99 ? "99+" : newCount}
    </motion.span>
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        aria-label={t("notifications.title")}
        aria-haspopup="dialog"
        className={cn(
          "relative flex size-9 items-center justify-center rounded-full text-folder-quiet outline-none transition-colors hover:text-folder-ink focus-ring-inverse",
          className,
        )}
      >
        <Bell size={18} strokeWidth={1.5} aria-hidden="true" />
        <AnimatePresence>{countBadge}</AnimatePresence>
      </button>

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {isOpen && (
              <motion.div
                key="notif-scrim"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={SCRIM_TRANSITION}
                onClick={close}
                aria-hidden="true"
                className={cn(
                  "fixed inset-0 z-focus-trap",
                  // Both veils are black — a scrim is the absence of light, not
                  // a rung. Desktop gets a tenth of one because the panel there
                  // is a dropdown beside its trigger rather than a sheet over
                  // the whole screen.
                  isDesk
                    ? "bg-black/10"
                    : "bg-black/45 backdrop-blur-[3px]",
                )}
              />
            )}

            {isOpen &&
              (isDesk ? (
                <motion.div
                  key="notif-drawer"
                  ref={panelRef}
                  role="dialog"
                  aria-modal="true"
                  aria-label={t("notifications.title")}
                  initial={{ opacity: 0, transform: "translateY(-8px) scale(0.985)" }}
                  animate={{ opacity: 1, transform: "translateY(0px) scale(1)" }}
                  exit={{ opacity: 0, transform: "translateY(-8px) scale(0.985)" }}
                  transition={DRAWER_SPRING}
                  style={{ originX: 1, originY: 0 }}
                  className="fixed right-7 top-18 bottom-7 z-focus-trap flex w-96 flex-col overflow-hidden rounded-nested bg-ethereal-alabaster shadow-folio outline-none"
                >
                  <BodyScrollLock />
                  {header}
                  <div className="mx-3 h-px shrink-0 bg-hairline-strong" />
                  {body}
                </motion.div>
              ) : (
                // Entrance and exit ride this wrapper as a `transform` string,
                // on the compositor; the sheet inside keeps `y` for the drag,
                // which an animated `transform` on it would override.
                <motion.div
                  key="notif-sheet"
                  initial={{ transform: "translateY(100%)" }}
                  animate={{ transform: "translateY(0%)" }}
                  exit={{
                    transform: "translateY(100%)",
                    transition: { duration: 0.2, ease: "circIn" },
                  }}
                  transition={SHEET_SPRING}
                  className="fixed inset-x-0 bottom-0 z-focus-trap"
                >
                  <BodyScrollLock />
                  <motion.div
                    ref={panelRef}
                    role="dialog"
                    aria-modal="true"
                    aria-label={t("notifications.title")}
                    style={{ y, contain: "paint" }}
                    drag="y"
                    dragControls={dragControls}
                    dragListener={false}
                    dragConstraints={{ top: 0, bottom: 0 }}
                    dragElastic={0.05}
                    onDragEnd={handleDragEnd}
                    className="flex max-h-[85dvh] flex-col overflow-hidden rounded-t-surface border-t border-glass-border bg-ethereal-alabaster shadow-[0_-12px_40px_-8px_var(--glass-shade-lifted)] outline-none"
                  >
                    <div
                      className="flex w-full shrink-0 cursor-grab justify-center py-3 touch-none active:cursor-grabbing"
                      onPointerDown={(event) => dragControls.start(event)}
                      aria-hidden="true"
                    >
                      <span className="block h-[3px] w-9 rounded-full bg-ethereal-graphite/15" />
                    </div>
                    {header}
                    <div className="mx-3 h-px shrink-0 bg-hairline-strong" />
                    {body}
                  </motion.div>
                </motion.div>
              ))}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
};
