/**
 * @file DesktopSidebar.tsx
 * @description The rail: the desk's left margin on a fine pointer, at any width.
 * It draws no fill, edge or rule of its own; the desk shows through it.
 *
 * From 1280 px it is 220 px (`--spacing-sidebar`) and it is set as words, in
 * three voices. The signature at the head is the family's mark as the V of
 * "VoctManager", axis and note included, the way the ensemble signs. The places
 * are the panel's serif, the voice of the page titles they lead to, with no
 * glyphs: a word is the place's name, and an icon beside it only repeated it.
 * The tools (the search above the places; the notifications, the notes and the
 * feedback below them) and the person are the small sans, so a place and a tool
 * never read as the same kind of thing. The current place is its word in ink,
 * underlined in gold like the current tab on the page it opened.
 *
 * Below 1280 px it is a 92 px column of glyphs, each named by a tooltip on hover
 * and focus, the current one in ink over the same gold stroke. Nothing expands
 * over the page and nothing is pinned: a label behind a hover hides the place
 * from anyone who has not learned its icon yet.
 *
 * When the window is too short for every place, the list scrolls and each edge
 * that hides a place fades and carries a chevron, as `SectionIndex` does sideways.
 * @module widgets/panel-shell/DesktopSidebar
 */

import React, { forwardRef, useLayoutEffect, useRef, useState } from "react";
import { NavLink, useNavigate, type NavLinkProps } from "react-router-dom";
import {
  ChevronDown,
  ChevronUp,
  LogOut,
  MessageCircleHeart,
  NotebookPen,
  Search,
  Settings,
} from "lucide-react";

import { useNavigationAura } from "./hooks/useNavigationAura";
import { useCommandPalette } from "./command/CommandPaletteProvider";
import { VOCT_STEM_DESCENT_RATIO, VOCT_STEM_HEIGHT_RATIO, VoctMark } from "./VoctMark";
import { useFeedbackStore } from "@/app/store/useFeedbackStore";
import { NotificationCenter } from "@/features/notifications/components/NotificationCenter";
import { UnreadMessagesBadge } from "@/features/messages/components/UnreadMessagesBadge";
import { useNotes } from "@/features/notes/api/notes.queries";
import { useNotesPanel } from "@/features/notes/hooks/useNotesPanel";
import type { AuthUser } from "@/shared/auth/auth.types";
import { useMediaQuery } from "@/shared/lib/dom/useMediaQuery";
import { cn } from "@/shared/lib/utils";
import { Heading, Label } from "@/shared/ui/primitives/typography";
import { Avatar } from "@/shared/ui/composites/Avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/ui/composites/DropdownMenu";
import { Tooltip, TooltipProvider } from "@/shared/ui/primitives/Tooltip";

interface DesktopSidebarProps {
  user: AuthUser | null;
  logout: () => void;
}

/** Tailwind's `xl`, the width from which the rail shows its words. */
const LABELS_QUERY = "(min-width: 80rem)";

// A bare letter, so no platform split: the notes hotkey takes no modifier.
const NOTES_SHORTCUT_LABEL = "N";

// Windows conductors get Ctrl, macOS gets ⌘: show the key they actually press.
const SHORTCUT_LABEL =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)
    ? "⌘K"
    : "Ctrl K";

/**
 * The V's height: Cormorant's cap height, 0.625 em, plus the vertex's 0.003 em
 * overshoot (measured from the panel's woff2). The drawing's 1000 × 924.6 letter
 * box makes that 0.679 em wide.
 */
const MARK_CAP_EM = 0.628;

/**
 * The whole mark as the first letter of "VoctManager": the V at cap height on
 * the baseline, the axis and the note hanging below it. Its right edge is pulled
 * in so that the "o" lands where Cormorant's V–o kern (−72) would put it.
 */
const STEM_INITIAL_STYLE: React.CSSProperties = {
  width: "0.679em",
  height: `${MARK_CAP_EM * VOCT_STEM_HEIGHT_RATIO}em`,
  verticalAlign: `-${MARK_CAP_EM * VOCT_STEM_DESCENT_RATIO + 0.003}em`,
  marginRight: "-0.086em",
};

/** Slack for subpixel scroll positions. */
const EDGE_SLACK_PX = 1;
/** Share of the list's height one chevron press scrolls. */
const PAGE_SHARE = 0.7;

interface HiddenEdges {
  readonly start: boolean;
  readonly end: boolean;
}

/** Which ends of a vertical scroller hide content, kept current on scroll and resize. */
const useHiddenEdges = (ref: React.RefObject<HTMLElement | null>): HiddenEdges => {
  const [hidden, setHidden] = useState<HiddenEdges>({ start: false, end: false });

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const measure = (): void => {
      const start = element.scrollTop > EDGE_SLACK_PX;
      const end = element.scrollTop + element.clientHeight < element.scrollHeight - EDGE_SLACK_PX;
      setHidden((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
    };
    measure();
    element.addEventListener("scroll", measure, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(element);
    return () => {
      element.removeEventListener("scroll", measure);
      observer?.disconnect();
    };
  }, [ref]);

  return hidden;
};

/**
 * A pointer shortcut over a faded edge. Hidden from the keyboard and from
 * assistive tech, which reach every place in order anyway.
 */
const EdgeChevron = ({
  side,
  onPress,
}: {
  side: "start" | "end";
  onPress: () => void;
}): React.JSX.Element => (
  <button
    type="button"
    tabIndex={-1}
    aria-hidden="true"
    onClick={onPress}
    className={cn(
      "absolute inset-x-0 z-10 flex h-6 justify-center text-ethereal-graphite transition-colors hover:text-ethereal-ink xl:justify-start xl:pl-7",
      side === "start" ? "top-0 items-start" : "bottom-0 items-end",
    )}
  >
    {side === "start" ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
  </button>
);

/**
 * The gold stroke under the current place: 2 px, as under the page's current
 * tab (`UnderlineTab`). Under a word it spans the word; under a glyph, 16 px.
 */
const CURRENT_STROKE_CLASS =
  "after:pointer-events-none after:absolute after:h-0.5 after:bg-ethereal-gold";

/**
 * One place: 36 px tall on a tall window, 32 px otherwise. With words the word
 * starts on the rail's one column, 28 px in, under the mark's V; without, the
 * glyph is centred in the 92 px column.
 *
 * The pitches, gaps and the foot are sized so that the longest list (a manager
 * who edits the site's copy: thirteen places) stands whole in a 762 px window,
 * and in 856 px with the tall window's rhythm, which starts at 864.
 */
const PLACE_ROW_CLASS =
  "relative flex h-8 w-full items-center text-ethereal-graphite outline-none transition-colors hover:text-ethereal-ink focus-ring-inset tall-window:h-9";

/** A tool as words: the small sans, on the places' column. */
const TOOL_ROW_CLASS =
  "relative flex h-7 w-full items-center pl-7 pr-7 text-left font-sans text-[13px] leading-none text-ethereal-graphite outline-none transition-colors hover:text-ethereal-ink focus-ring-inset";

/** A tool as a glyph in the 92 px column, at the places' pitch. */
const TOOL_GLYPH_SLOT_CLASS = "h-8 w-10 shrink-0 tall-window:h-9";
const TOOL_GLYPH_CLASS = cn(
  TOOL_GLYPH_SLOT_CLASS,
  "relative flex items-center justify-center rounded-control text-ethereal-graphite outline-none transition-colors hover:bg-ethereal-ink/5 hover:text-ethereal-ink focus-ring",
);

/** Group gap: wide enough to read as a break, not as uneven spacing. */
const GROUP_GAP_CLASS = "mt-3 xl:mt-4 tall-window:xl:mt-5";

interface RailLinkProps extends Omit<NavLinkProps, "className"> {
  /** What a wrapping trigger (the tooltip's `Slot`) adds, as a plain string. */
  readonly className?: string;
}

/**
 * One place. A `forwardRef` wrapper because the tooltip's trigger (`asChild`)
 * merges `className` as strings: handed `NavLink`'s function form directly, it
 * would stringify the function's source and apply every class named in it to
 * every link. Here the wrapper's string and the active state meet in one
 * function.
 */
const RailLink = forwardRef<HTMLAnchorElement, RailLinkProps>(
  ({ className, ...props }, ref) => (
    <NavLink
      ref={ref}
      {...props}
      className={({ isActive }) =>
        cn(PLACE_ROW_CLASS, isActive && "text-ethereal-ink", className)
      }
    />
  ),
);
RailLink.displayName = "RailLink";

export const DesktopSidebar = ({
  user,
  logout,
}: DesktopSidebarProps): React.JSX.Element => {
  const { navGroups, userFullName, roleLabel, avatarUrl, t } = useNavigationAura(user);
  const showsLabels = useMediaQuery(LABELS_QUERY);
  const navigate = useNavigate();
  const { open: openCommandPalette } = useCommandPalette();
  // Opens with the caret already in the composer. The rail exists only under
  // `fine-pointer`, so there is no on-screen keyboard to summon.
  const { openToCompose: openNotes } = useNotesPanel();
  const { data: notes } = useNotes();
  const openNotesCount = (notes ?? []).filter((note) => !note.is_done).length;
  const openFeedback = useFeedbackStore((state) => state.openFeedback);

  const listRef = useRef<HTMLUListElement>(null);
  const hidden = useHiddenEdges(listRef);

  const scrollPage = (direction: 1 | -1): void => {
    const list = listRef.current;
    if (!list) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    list.scrollBy({ top: direction * list.clientHeight * PAGE_SHARE, behavior: reduce ? "auto" : "smooth" });
  };

  const searchLabel = t("dashboard.layout.command.open", "Szukaj");
  const notesLabel = t("dashboard.layout.actions.notes", "Notatki");
  const feedbackLabel = t("feedback.dock.aria", "Zgłoś problem lub pomysł");
  const accountLabel = t("dashboard.layout.actions.account", {
    name: userFullName,
    defaultValue: "Konto: {{name}}",
  });

  return (
    <TooltipProvider delayDuration={10} disableHoverableContent>
      <aside className="fixed inset-y-0 left-0 z-nav-dock hidden w-sidebar flex-col pt-5.5 pb-4 fine-pointer:flex">
        {/* The signature, in ink: upright "Voct", italic "Manager", as the
            sign-in sets it, its V the family's whole mark. Without words the
            mark alone, centred. On a tall window its baseline is the page
            title's (`PageHeader`, 77 px from the window's top): 22 px of the
            rail's padding, 26 px here, and the mark's 29 px from its axis's top
            to the baseline. */}
        <div
          role="img"
          aria-label="VoctManager"
          className="flex shrink-0 justify-center whitespace-nowrap leading-none text-ethereal-ink tall-window:mt-6.5 xl:justify-start xl:pl-7"
        >
          <Heading
            as="span"
            aria-hidden="true"
            color="default"
            // 360, not the headings' weight: the drawn V's strokes are lighter
            // than Cormorant's own, and the word has to match its first letter.
            className="text-[27px] font-[360] leading-none tracking-normal"
          >
            <VoctMark stem className="inline-block" style={STEM_INITIAL_STYLE} />
            {showsLabels && (
              <>
                oct<span className="italic">Manager</span>
              </>
            )}
          </Heading>
        </div>

        {showsLabels ? (
          <button
            type="button"
            onClick={openCommandPalette}
            aria-keyshortcuts="Control+K Meta+K"
            className={cn(TOOL_ROW_CLASS, "mt-5 shrink-0")}
          >
            <Label size={null} weight={null} color="inherit" className="leading-none">
              {searchLabel}
            </Label>
            <Label
              as="kbd"
              size="caption"
              weight="normal"
              color="muted"
              className="ml-auto font-sans leading-none"
            >
              {SHORTCUT_LABEL}
            </Label>
          </button>
        ) : (
          <Tooltip content={`${searchLabel} · ${SHORTCUT_LABEL}`}>
            <button
              type="button"
              onClick={openCommandPalette}
              aria-label={searchLabel}
              aria-keyshortcuts="Control+K Meta+K"
              className={cn(PLACE_ROW_CLASS, "mt-5 shrink-0 justify-center")}
            >
              <Search size={18} strokeWidth={1.6} aria-hidden="true" />
            </button>
          </Tooltip>
        )}

        <nav
          aria-label={t("dashboard.layout.nav.main_menu")}
          className={cn("relative min-h-0 flex-1", GROUP_GAP_CLASS)}
        >
          {hidden.start && <EdgeChevron side="start" onPress={() => scrollPage(-1)} />}
          {hidden.end && <EdgeChevron side="end" onPress={() => scrollPage(1)} />}
          <ul
            ref={listRef}
            className={cn(
              "no-scrollbar h-full overflow-y-auto overscroll-contain",
              hidden.start && "mask-t-from-85%",
              hidden.end && "mask-b-from-85%",
            )}
          >
            {navGroups.map((group, groupIndex) =>
              group.links.map((link, linkIndex) => {
                const Icon = link.icon;
                const label = t(link.labelKey);
                const isMessages = link.to === "/panel/messages";
                return (
                  <li
                    key={link.to}
                    // Groups are parted by space alone, with no labels.
                    className={groupIndex > 0 && linkIndex === 0 ? GROUP_GAP_CLASS : undefined}
                  >
                    {showsLabels ? (
                      <RailLink to={link.to} end={link.to === "/panel"} className="pl-7 pr-7">
                        {({ isActive }) => (
                          <>
                            <Heading
                              as="span"
                              size={null}
                              color="inherit"
                              weight={isActive ? "semibold" : "medium"}
                              className={cn(
                                "relative truncate pb-2 text-[20px] leading-none tracking-normal",
                                // `truncate` clips overflow, so the stroke
                                // stays inside the word's box: on its last
                                // pixels, below the descenders.
                                isActive && cn(CURRENT_STROKE_CLASS, "after:inset-x-0 after:bottom-0"),
                              )}
                            >
                              {label}
                            </Heading>
                            {isMessages && <UnreadMessagesBadge placement="inline" className="ml-auto" />}
                          </>
                        )}
                      </RailLink>
                    ) : (
                      <Tooltip content={label}>
                        <RailLink
                          to={link.to}
                          end={link.to === "/panel"}
                          aria-label={label}
                          className="justify-center"
                        >
                          {({ isActive }) => (
                            <span
                              className={cn(
                                "relative flex h-full items-center",
                                isActive &&
                                  cn(CURRENT_STROKE_CLASS, "after:bottom-1 after:left-px after:right-px"),
                              )}
                            >
                              <span className="relative flex">
                                <Icon size={18} strokeWidth={1.6} aria-hidden="true" />
                                {isMessages && <UnreadMessagesBadge />}
                              </span>
                            </span>
                          )}
                        </RailLink>
                      </Tooltip>
                    )}
                  </li>
                );
              }),
            )}
          </ul>
        </nav>

        {showsLabels ? (
          <div className="flex shrink-0 flex-col pt-3">
            <NotificationCenter variant="row" className={TOOL_ROW_CLASS} />
            <button
              type="button"
              onClick={() => openNotes()}
              aria-keyshortcuts="N"
              className={TOOL_ROW_CLASS}
            >
              <Label size={null} weight={null} color="inherit" className="leading-none">
                {notesLabel}
              </Label>
              {openNotesCount > 0 && (
                <Label
                  size={null}
                  weight="normal"
                  color="inherit"
                  className="ml-auto leading-none tabular-nums"
                >
                  {openNotesCount}
                </Label>
              )}
            </button>
            <button type="button" onClick={() => openFeedback()} className={TOOL_ROW_CLASS}>
              <Label size={null} weight={null} color="inherit" className="truncate leading-none">
                {feedbackLabel}
              </Label>
            </button>

            {/* The person, last: the avatar's left edge on the rail's column
                (16 + 12 = 28), the menu's hover tone inset from both sides. */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={accountLabel}
                  className="mx-4 mt-2 flex min-w-0 items-center gap-2.5 rounded-control py-1.5 pl-3 pr-2 text-left outline-none transition-colors hover:bg-ethereal-ink/5 focus-ring"
                >
                  <Avatar size="xs" src={avatarUrl} name={userFullName} />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <Label size={null} weight="medium" color="default" className="truncate text-[13px] leading-tight">
                      {userFullName}
                    </Label>
                    <Label size="sm" weight="normal" color="muted" className="truncate leading-tight">
                      {roleLabel}
                    </Label>
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start">
                <DropdownMenuItem
                  icon={<Settings size={16} strokeWidth={1.75} />}
                  onSelect={() => navigate("/panel/settings")}
                >
                  {t("dashboard.layout.actions.settings")}
                </DropdownMenuItem>
                <DropdownMenuItem icon={<LogOut size={16} strokeWidth={1.75} />} onSelect={logout}>
                  {t("dashboard.layout.actions.logout")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : (
          <div className="flex shrink-0 flex-col items-center pt-2">
            <Tooltip content={t("notifications.title")}>
              <div className={TOOL_GLYPH_SLOT_CLASS}>
                <NotificationCenter />
              </div>
            </Tooltip>

            <Tooltip content={`${notesLabel} · ${NOTES_SHORTCUT_LABEL}`}>
              <button
                type="button"
                onClick={() => openNotes()}
                aria-label={notesLabel}
                aria-keyshortcuts="N"
                className={TOOL_GLYPH_CLASS}
              >
                <NotebookPen size={18} strokeWidth={1.6} aria-hidden="true" />
                {openNotesCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute right-2 top-2 size-2 rounded-full bg-ethereal-ink ring-2 ring-score-desk"
                  />
                )}
              </button>
            </Tooltip>

            <Tooltip content={feedbackLabel}>
              <button
                type="button"
                onClick={() => openFeedback()}
                aria-label={feedbackLabel}
                className={TOOL_GLYPH_CLASS}
              >
                <MessageCircleHeart size={18} strokeWidth={1.6} aria-hidden="true" />
              </button>
            </Tooltip>

            <DropdownMenu>
              <Tooltip content={userFullName}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={accountLabel}
                    className="mt-2 flex rounded-control p-1 outline-none transition-colors hover:bg-ethereal-ink/5 focus-ring"
                  >
                    <Avatar size="xs" src={avatarUrl} name={userFullName} />
                  </button>
                </DropdownMenuTrigger>
              </Tooltip>
              <DropdownMenuContent side="top" align="start">
                <DropdownMenuItem
                  icon={<Settings size={16} strokeWidth={1.75} />}
                  onSelect={() => navigate("/panel/settings")}
                >
                  {t("dashboard.layout.actions.settings")}
                </DropdownMenuItem>
                <DropdownMenuItem icon={<LogOut size={16} strokeWidth={1.75} />} onSelect={logout}>
                  {t("dashboard.layout.actions.logout")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </aside>
    </TooltipProvider>
  );
};
