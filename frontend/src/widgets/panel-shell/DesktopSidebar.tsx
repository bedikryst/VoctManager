/**
 * @file DesktopSidebar.tsx
 * @description The rail: the desk's left margin on a fine pointer, at any width.
 * It draws no fill, edge or rule of its own; the desk shows through it, and the
 * current place is a slip of the sheet's paper running off the window's edge
 * (`.ai/04_design_system.md` § The desk, "Rail and dock").
 *
 * From 1280 px it is about 14 rem (`--spacing-sidebar`, 220 px) with every label
 * shown; below that a 92 px column of icons, each named by a tooltip on hover and
 * focus. Nothing expands over the page and nothing is pinned: a label behind a
 * hover hides the place from anyone who has not learned its icon yet.
 *
 * Top to bottom: the product's signature, the search (the command palette, a
 * row like the places, so it never reads as a second field beside the page's
 * own search), the places in groups parted by space, then the foot: the bell,
 * the notes and the feedback button, and last the person (a menu holding
 * settings and log-out). Every glyph stands on one axis and every label on one
 * column. When the window is too short for every place, the list scrolls and
 * each edge that hides a place fades and carries a chevron, as `SectionIndex`
 * does sideways.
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
import { VoctMark } from "./VoctMark";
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

/** Tailwind's `xl`, the width from which the rail shows its labels. */
const LABELS_QUERY = "(min-width: 80rem)";

// A bare letter, so no platform split: the notes hotkey takes no modifier.
const NOTES_SHORTCUT_LABEL = "N";

// Windows conductors get Ctrl, macOS gets ⌘: show the key they actually press.
const SHORTCUT_LABEL =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)
    ? "⌘K"
    : "Ctrl K";

/**
 * The family's V as the first letter of "VoctManager", sized as Cormorant's own
 * V (measured from the panel's woff2): the cap height, 0.625 em, plus the vertex's 0.003 em
 * overshoot, and the drawing's 1000 × 924.6 box makes that 0.679 em wide. With
 * the rest of the word beside it, its right edge is pulled in so that the "o"
 * lands where Cormorant's V–o kern (−72) would put it.
 */
const INITIAL_STYLE: React.CSSProperties = {
  width: "0.679em",
  height: "0.628em",
  verticalAlign: "-0.003em",
  marginRight: "-0.086em",
};
/** Standing alone in the icon column, the V a size up (about 19 px): at cap
 * height its thin arm is a quarter pixel beside the icons' 1.6 px strokes. */
const LONE_INITIAL_STYLE: React.CSSProperties = {
  width: "0.883em",
  height: "0.816em",
  verticalAlign: "-0.004em",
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
 * One row of the rail, a place or the search above them: the glyph on the
 * icon axis (37 px from the window's edge with labels, the 92 px column's
 * centre without) and the label on the label column, 58 px in. 34 px apart,
 * 36 px on a tall window.
 */
const ROW_CLASS =
  "relative flex h-8.5 w-full items-center gap-3 pl-9.25 text-left text-ethereal-graphite outline-none transition-colors hover:text-ethereal-ink focus-ring-inset tall-window:h-9 xl:pl-7";

/** Group gap: wide enough with labels to read as a break, not as uneven spacing. */
const GROUP_GAP_CLASS = "mt-3 xl:mt-5 tall-window:xl:mt-6";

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
        cn(
          ROW_CLASS,
          isActive && "w-auto mr-4.5 bg-ethereal-alabaster text-ethereal-ink shadow-folio",
          className,
        )
      }
    />
  ),
);
RailLink.displayName = "RailLink";

/**
 * The foot's tools: a glyph in graphite, ink under the pointer. 40 px squares
 * in a row with labels; in the icon column they keep the places' 34 px pitch,
 * so the foot does not push the last places under the list's edge.
 */
const TOOL_SLOT_CLASS = "h-8.5 w-10 shrink-0 tall-window:max-xl:h-9 xl:h-10";
const TOOL_CLASS = cn(
  TOOL_SLOT_CLASS,
  "relative flex items-center justify-center rounded-control text-ethereal-graphite outline-none transition-colors hover:bg-ethereal-ink/5 hover:text-ethereal-ink focus-ring",
);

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
  const hasOpenNotes = (notes ?? []).some((note) => !note.is_done);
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

  return (
    <TooltipProvider delayDuration={10} disableHoverableContent>
      <aside className="fixed inset-y-0 left-0 z-nav-dock hidden w-sidebar flex-col pt-5.5 pb-4.5 fine-pointer:flex">
        {/* The signature: the product the member installed, as the sign-in
            sets it (upright "Voct", italic "Manager"), in ink, its V the
            family's drawn V standing on the icon column; without labels the V
            alone, centred. On a tall
            window its baseline is the page title's (`PageHeader`, 77 px from
            the window's top: 22 + 37 + 18.8). */}
        <div
          role="img"
          aria-label="VoctManager"
          className="mt-1 flex shrink-0 justify-center whitespace-nowrap leading-none text-ethereal-ink tall-window:mt-9.25 xl:justify-start xl:pl-7"
        >
          <Heading
            as="span"
            aria-hidden="true"
            color="default"
            // 360, not the headings' weight: the drawn V's strokes are lighter
            // than Cormorant's own, and the word has to match its first letter.
            className="text-[23px] font-[360] leading-none"
          >
            <VoctMark
              className="inline-block"
              style={showsLabels ? INITIAL_STYLE : LONE_INITIAL_STYLE}
            />
            {showsLabels && (
              <>
                oct<span className="italic">Manager</span>
              </>
            )}
          </Heading>
        </div>

        <Tooltip content={`${searchLabel} · ${SHORTCUT_LABEL}`} disabled={showsLabels}>
          <button
            type="button"
            onClick={openCommandPalette}
            aria-label={searchLabel}
            aria-keyshortcuts="Control+K Meta+K"
            className={cn(ROW_CLASS, "mt-5 shrink-0")}
          >
            <Search size={18} strokeWidth={1.6} aria-hidden="true" className="shrink-0" />
            <Label
              size="base"
              weight="normal"
              color="inherit"
              className="sr-only text-[14.5px] xl:not-sr-only"
            >
              {searchLabel}
            </Label>
            <Label
              as="kbd"
              size="caption"
              weight="normal"
              color="muted"
              className="ml-auto mr-7 hidden font-sans xl:inline"
            >
              {SHORTCUT_LABEL}
            </Label>
          </button>
        </Tooltip>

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
                    <Tooltip content={label} disabled={showsLabels}>
                      <RailLink to={link.to} end={link.to === "/panel"}>
                        {({ isActive }) => (
                          <>
                            <span className="relative flex shrink-0">
                              <Icon size={18} strokeWidth={1.6} aria-hidden="true" />
                              {isMessages && <UnreadMessagesBadge className="xl:hidden" />}
                            </span>
                            <Label
                              size="base"
                              weight={isActive ? "medium" : "normal"}
                              color="inherit"
                              className="sr-only text-[14.5px] xl:not-sr-only xl:truncate"
                            >
                              {label}
                            </Label>
                            {isMessages && (
                              <UnreadMessagesBadge
                                placement="inline"
                                // 192 px from the window's edge on every row: the
                                // current row's slip already stops 18 px short.
                                className={cn("ml-auto hidden xl:flex", isActive ? "mr-2.5" : "mr-7")}
                              />
                            )}
                          </>
                        )}
                      </RailLink>
                    </Tooltip>
                  </li>
                );
              }),
            )}
          </ul>
        </nav>

        <div className="flex shrink-0 flex-col items-center pt-2 xl:items-stretch">
          {/* The first tool's glyph on the icon axis: 17 px in, plus half of 40. */}
          <div className="flex flex-col items-center xl:flex-row xl:gap-1 xl:pl-4.25">
            <Tooltip content={t("notifications.title")}>
              <div className={TOOL_SLOT_CLASS}>
                <NotificationCenter />
              </div>
            </Tooltip>

            <Tooltip content={`${notesLabel} · ${NOTES_SHORTCUT_LABEL}`}>
              <button
                type="button"
                onClick={() => openNotes()}
                aria-label={notesLabel}
                aria-keyshortcuts="N"
                className={TOOL_CLASS}
              >
                <NotebookPen size={18} strokeWidth={1.6} aria-hidden="true" />
                {hasOpenNotes && (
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
                className={TOOL_CLASS}
              >
                <MessageCircleHeart size={18} strokeWidth={1.6} aria-hidden="true" />
              </button>
            </Tooltip>
          </div>

          {/* The person, last. With labels the avatar's centre is on the icon
              axis (12 + 11 + 14 = 37) and the name on the label column
              (51 + 7 = 58); the menu's hover tone ends where the slip does. */}
          <DropdownMenu>
            <Tooltip content={userFullName} disabled={showsLabels}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={t("dashboard.layout.actions.account", {
                    name: userFullName,
                    defaultValue: "Konto: {{name}}",
                  })}
                  className="mt-2 flex min-w-0 items-center gap-1.75 rounded-control p-1 text-left outline-none transition-colors hover:bg-ethereal-ink/5 focus-ring xl:ml-3 xl:mr-4.5 xl:py-1.5 xl:pl-2.75"
                >
                  <Avatar size="xs" src={avatarUrl} name={userFullName} />
                  <span className="hidden min-w-0 flex-col xl:flex">
                    <Label
                      size="base"
                      weight="medium"
                      className="truncate text-[14.5px] text-ethereal-ink"
                    >
                      {userFullName}
                    </Label>
                    <Label size="sm" color="muted" className="truncate">
                      {roleLabel}
                    </Label>
                  </span>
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
      </aside>
    </TooltipProvider>
  );
};
