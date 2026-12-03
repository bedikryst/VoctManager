/**
 * @file ShellCover.tsx
 * @description The cover: the dark board that frames the panel, dark in both
 * themes (`--color-folder`). Along its top edge stands the shelf, one tab per
 * project in preparation, the open one paper joined to the sheet laid in the
 * cover below it. The rooms outside any project (a manager's Biblioteka,
 * Zespół and Biuro, then everyone's Kalendarz and Wiadomości) are words on the
 * cover, and the current room takes the screen's one gold stroke under its
 * word. The cover never moves: the page scrolls inside the sheet, which is the
 * element marked `data-page-scroller`.
 *
 * From 1024 px the cover is a 72 px top bar with 28 px of it around the sheet:
 * the sign (home), the shelf, the rooms, the tools. The bar fits by
 * measurement (`useCoverFit`): `Nowy projekt` shrinks to a `+`, the tabs other
 * than the open one collapse into `+N`, and `Archiwum` hides, in that order and
 * only as far as the bar needs. On a phone the top bar holds the mark, the open
 * tab (or "Projekty") and the person; tapping the tab drops the shelf as a slip
 * (`ShelfSlip`), and the bottom bar, the back of the cover, holds at most four
 * rooms as words.
 *
 * Each tab and each room remembers the last address inside it, so a click
 * returns to the page left there (`shared/lib/navigation/shellMemory`). Where
 * the page already offers a new project (the empty shelf's gold button, the
 * project list's, the new project's own form), the cover leaves its
 * `Nowy projekt` pill out.
 *
 * From 1024 px to 1280 px the open tab also holds its sheet's index
 * (`shellIndexFold`): the cover owns that fold and hands it to the sheet
 * below, and it hands the account's rooms
 * down too (`shellRooms`), so a room's page and Biuro's index know what the
 * room holds without reading the role again.
 *
 * Side panels and dialogs lie on the sheet (`SheetOverlay`): the cover hosts
 * their slot over the sheet's cell, keeps the page inert under them, and asks
 * before a click on the cover drops typed work.
 * @module widgets/panel-shell/ShellCover
 */

import React, { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ChevronDown, Plus } from "lucide-react";
import { motion } from "framer-motion";

import type { AuthUser } from "@/shared/auth/auth.types";
import { roomOfPath, type ShellRoom } from "@/shared/config/navigation/dashboard.config";
import { cn } from "@/shared/lib/utils";
import { ShellIndexFoldProvider, useShellIndexFoldState } from "@/shared/lib/navigation/shellIndexFold";
import { ShellRoomsProvider } from "@/shared/lib/navigation/shellRooms";
import { SheetOverlayHostProvider, useSheetOverlayHost } from "@/shared/ui/composites/SheetOverlay";
import { Heading, Text } from "@/shared/ui/primitives/typography";
import { TooltipProvider } from "@/shared/ui/primitives/Tooltip";
import { UnreadMessagesBadge } from "@/features/messages/components/UnreadMessagesBadge";
import { useUnreadThreadCount } from "@/features/messages/api/messages.queries";
import {
  NEW_PROJECT_PATH,
  PROJECTS_PATH,
  projectListHref,
  projectListQuery,
} from "@/features/projects/lib/projectListScope";
import { MATERIALS_ARCHIVE_PATH, MATERIALS_PATH } from "@/features/materials/lib/materialsViews";
import {
  placeAddress,
  recallShellPlace,
  rememberShellPlace,
  roomMemoryKey,
} from "@/shared/lib/navigation/shellMemory";
import { useShellNavigation } from "./hooks/useShellNavigation";
import { VoctMark } from "./VoctMark";
import { CoverTools } from "./cover/CoverTools";
import { ShelfSlip } from "./cover/ShelfSlip";
import { ShelfTab, type ShelfPaperRest } from "./cover/ShelfTab";
import { formatShelfDate } from "./cover/shelfDate";
import { useCoverFit } from "./cover/useCoverFit";
import { projectPlaceOfPath, useShelf, type ShelfFlag, type ShelfProject } from "./cover/useShelf";

/** The sign's word. The ensemble's name, not a string to translate. */
const SIGN_WORD = "VoctEnsemble";

const FLAG_KEYS: Readonly<Record<ShelfFlag, string>> = {
  draft: "dashboard.shell.shelf.draft",
  overdue: "dashboard.shell.shelf.overdue",
};

/**
 * The sheet's place in the cover: its grid cell, the cover around it (8 px on
 * a phone; 28 px from 1024, the pinned notes rail's room on the right) and its
 * corners. The page and the overlays' slot over it share it, so an overlay
 * lies exactly on the sheet.
 */
const SHEET_CELL =
  "col-start-1 row-start-2 mx-2 min-h-0 rounded-2xl lg:mb-7 lg:ml-7 lg:mr-[calc(var(--rail-pad,0px)+1.75rem)] lg:rounded-sheet";

/** A step of the cover's fit, in the order the steps apply. */
type FitStep = { readonly kind: "new" } | { readonly kind: "tab"; readonly id: string } | { readonly kind: "archive" };

/**
 * The gold stroke under the current room: 2 px, the word's width. It grows
 * from the left as the room opens (260 ms, ease-ink) and fades when the room
 * is left (160 ms), as the mock plays it.
 */
const RoomStroke = ({ isCurrent }: { readonly isCurrent: boolean }): React.JSX.Element => (
  <span
    aria-hidden="true"
    className={cn(
      "pointer-events-none absolute inset-x-0 -bottom-0.5 h-0.5 origin-left bg-ethereal-gold",
      isCurrent
        ? "opacity-100 [transform:scaleX(1)] [transition:transform_260ms_var(--ease-ink),opacity_260ms_var(--ease-ink)]"
        : "opacity-0 [transform:scaleX(0)] [transition:opacity_160ms_var(--ease-std),transform_0s_linear_160ms]",
    )}
  />
);

const RoomWord = ({
  room,
  to,
  isCurrent,
  label,
  className,
}: {
  readonly room: ShellRoom;
  readonly to: string;
  readonly isCurrent: boolean;
  readonly label: string;
  readonly className?: string;
}): React.JSX.Element => (
  <Link
    to={to}
    aria-current={isCurrent ? "page" : undefined}
    className={cn(
      "relative inline-flex items-center whitespace-nowrap rounded-sm text-folder-ink outline-none focus-ring-inverse",
      className,
    )}
  >
    <Text as="span" size="base" weight="medium" color="inherit" className="leading-none">
      {label}
    </Text>
    {room.id === "messages" && <UnreadMessagesBadge placement="cover" className="ml-1.5 inline-flex" />}
    <RoomStroke isCurrent={isCurrent} />
  </Link>
);

/** The caret beside the phone's tab, turning over while the shelf slip is down. */
const Caret = ({ isOpen }: { readonly isOpen: boolean }): React.JSX.Element => (
  <ChevronDown
    size={16}
    strokeWidth={1.75}
    aria-hidden="true"
    className={cn("ml-2 shrink-0 transition-transform duration-260 ease-ink", isOpen && "rotate-180")}
  />
);

interface ShellCoverProps {
  readonly user: AuthUser | null;
  readonly logout: () => void;
  /** The sheet's content: the routed page. */
  readonly children: React.ReactNode;
}

export const ShellCover = ({ user, logout, children }: ShellCoverProps): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const { pathname, search } = useLocation();
  const nav = useShellNavigation(user);
  const shelf = useShelf(user);
  const fold = useShellIndexFoldState(shelf.openId !== null);
  const { data: unread = 0 } = useUnreadThreadCount();
  const isManager = nav.isManagerUser;
  const currentRoom = roomOfPath(nav.rooms, pathname) ?? null;
  // The places are this account's: a second sign-in on the tab starts afresh.
  const owner = user ? String(user.id) : "";

  useEffect(() => {
    if (!owner) return;
    const address = placeAddress(pathname, search);
    const place = projectPlaceOfPath(pathname);
    if (place) rememberShellPlace(owner, place.key, address);
    if (currentRoom) rememberShellPlace(owner, roomMemoryKey(currentRoom.id), address);
  }, [owner, pathname, search, currentRoom]);

  const roomHref = (room: ShellRoom): string =>
    recallShellPlace(owner, roomMemoryKey(room.id)) ?? room.places[0]?.to ?? "/panel";
  const tabHref = (project: ShelfProject): string => recallShellPlace(owner, project.memoryKey) ?? project.entry;

  const archiveTo = isManager
    ? projectListHref(projectListQuery("archive", { search: "", only: "" }))
    : MATERIALS_ARCHIVE_PATH;
  const shelfAllTo = isManager ? projectListHref("") : MATERIALS_PATH;
  // The page offers a new project itself: the empty shelf's gold button, the
  // list's, the form's own page.
  const pageOffersNewProject =
    shelf.projects.length === 0 || pathname === PROJECTS_PATH || pathname === NEW_PROJECT_PATH;
  const showsNewProject = isManager && !pageOffersNewProject;
  const rest: ShelfPaperRest = currentRoom ? "room" : "away";
  const dateOf = (project: ShelfProject): string => formatShelfDate(project.dateTime, i18n.language);
  const flagOf = (project: ShelfProject): string | null => (project.flag ? t(FLAG_KEYS[project.flag]) : null);

  // ---- The desk's fit ----
  const barRef = useRef<HTMLElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const steps: FitStep[] = [
    ...(showsNewProject ? [{ kind: "new" } as const] : []),
    ...shelf.projects
      .filter((project) => project.id !== shelf.openId)
      .reverse()
      .map((project) => ({ kind: "tab", id: project.id }) as const),
    { kind: "archive" },
  ];
  // Everything that changes the bar's width but not the window's. The open
  // tab's caret comes with the fold, after the sheet below has mounted.
  const contentKey = [
    i18n.language,
    shelf.openId ?? "",
    fold.hasIndex ? "fold" : "",
    showsNewProject ? "new" : "",
    shelf.projects.map((project) => `${project.id}:${project.title}:${project.flag ?? ""}`).join(","),
    nav.rooms.map((room) => room.id).join(","),
    Math.min(unread, 10),
  ].join("|");
  const level = useCoverFit(barRef, endRef, steps.length, contentKey);
  const applied = steps.slice(0, level);
  const compactNew = applied.some((step) => step.kind === "new");
  const hiddenTabs = new Set(applied.flatMap((step) => (step.kind === "tab" ? [step.id] : [])));
  const hidesArchive = applied.some((step) => step.kind === "archive");

  // ---- The phone's shelf slip ----
  const [slipOpen, setSlipOpen] = useState(false);
  const [slipPath, setSlipPath] = useState(pathname);
  if (slipPath !== pathname) {
    setSlipPath(pathname);
    setSlipOpen(false);
  }
  const slipTriggerRef = useRef<HTMLButtonElement>(null);
  const closeSlip = useCallback((): void => {
    setSlipOpen(false);
    slipTriggerRef.current?.focus({ preventScroll: true });
  }, []);
  const openProject = shelf.projects.find((project) => project.id === shelf.openId) ?? null;

  const newProjectLabel = t("dashboard.shell.shelf.new");

  // ---- Overlays on the sheet ----
  const [coverRoot, setCoverRoot] = useState<HTMLDivElement | null>(null);
  const overlays = useSheetOverlayHost(coverRoot);

  return (
    <ShellRoomsProvider value={nav.rooms}>
    <ShellIndexFoldProvider value={fold}>
    <SheetOverlayHostProvider value={overlays.context}>
    <TooltipProvider delayDuration={10} disableHoverableContent>
      {/* One column held to the window: a column sized by its content would
          grow to the whole shelf, and the bar would never measure as full. */}
      <div
        ref={setCoverRoot}
        className="relative grid h-dvh grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden bg-folder font-sans text-folder-ink antialiased"
      >
        {/* ---- The desk: one top bar ---- */}
        <header
          ref={barRef}
          className="col-start-1 row-start-1 hidden h-18 min-w-0 items-end gap-7 overflow-x-clip px-7 lg:flex"
        >
          <Link
            to="/panel"
            aria-label={SIGN_WORD}
            className="flex shrink-0 items-center gap-2.5 self-center rounded-control text-folder-ink outline-none focus-ring-inverse"
          >
            <VoctMark stem className="h-10 w-auto" />
            <Heading
              as="span"
              size={null}
              weight="medium"
              color="inherit"
              aria-hidden="true"
              className="hidden text-sign leading-none tracking-[0.01em] cover-wide:inline"
            >
              {SIGN_WORD}
            </Heading>
          </Link>

          <nav aria-label={t("dashboard.shell.shelf.label")} className="flex shrink-0 items-end gap-1 self-stretch">
            {shelf.projects
              .filter((project) => !hiddenTabs.has(project.id))
              .map((project) => (
                <ShelfTab
                  key={project.id}
                  title={project.title}
                  when={dateOf(project)}
                  flagLabel={flagOf(project)}
                  to={tabHref(project)}
                  isOpen={project.id === shelf.openId}
                  rest={rest}
                  fold={
                    project.id === shelf.openId && fold.hasIndex
                      ? { isOpen: fold.isOpen, onToggle: fold.toggle, anchorRef: fold.anchorRef }
                      : undefined
                  }
                />
              ))}
            {hiddenTabs.size > 0 && (
              <Link
                to={shelfAllTo}
                aria-label={t("dashboard.shell.shelf.more_aria", { count: hiddenTabs.size })}
                className="ml-2 mr-1 self-center rounded-full bg-folder-ink/10 px-3 py-2.25 text-folder-ink outline-none focus-ring-inverse"
              >
                <Text as="span" size={null} weight="medium" color="inherit" className="text-meta leading-none tabular-nums">
                  +{hiddenTabs.size}
                </Text>
              </Link>
            )}
            {showsNewProject && (
              <Link
                to={NEW_PROJECT_PATH}
                aria-label={compactNew ? newProjectLabel : undefined}
                className={cn(
                  "ml-2.5 inline-flex h-9.5 shrink-0 items-center self-center rounded-full border border-dashed border-folder-ink/35 text-folder-ink outline-none focus-ring-inverse",
                  compactNew ? "w-9.5 justify-center" : "gap-2 px-4",
                )}
              >
                <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
                {!compactNew && (
                  <Text as="span" size={null} weight="medium" color="inherit" className="whitespace-nowrap text-meta leading-none">
                    {newProjectLabel}
                  </Text>
                )}
              </Link>
            )}
            {!hidesArchive && (
              <Link
                to={archiveTo}
                className="ml-3.5 self-center whitespace-nowrap rounded-sm text-folder-quiet outline-none transition-colors hover:text-folder-ink focus-ring-inverse"
              >
                <Text as="span" size={null} weight="medium" color="inherit" className="text-meta leading-none">
                  {t("dashboard.shell.shelf.archive")}
                </Text>
              </Link>
            )}
          </nav>

          <nav
            aria-label={t("dashboard.layout.nav.main_menu")}
            className="ml-auto flex shrink-0 items-center gap-5 self-center cover-wide:gap-6.5"
          >
            {nav.rooms.map((room, index) => (
              <Fragment key={room.id}>
                {index > 0 && nav.rooms[index - 1]?.kind !== room.kind && (
                  <span aria-hidden="true" className="h-4.5 w-px bg-folder-rule" />
                )}
                <RoomWord
                  room={room}
                  to={roomHref(room)}
                  isCurrent={room.id === currentRoom?.id}
                  label={t(room.labelKey)}
                  className="py-2"
                />
              </Fragment>
            ))}
          </nav>

          <CoverTools
            ref={endRef}
            form="desk"
            isManager={isManager}
            userFullName={nav.userFullName}
            roleLabel={nav.roleLabel}
            avatarUrl={nav.avatarUrl}
            logout={logout}
          />
        </header>

        {/* ---- The phone: the top bar ---- */}
        <header className="col-start-1 row-start-1 box-content flex h-15 min-w-0 items-end gap-2.5 pl-4 pr-1.5 pt-[env(safe-area-inset-top)] lg:hidden">
          <Link
            to="/panel"
            aria-label={SIGN_WORD}
            className="flex shrink-0 self-center rounded-control text-folder-ink outline-none focus-ring-inverse"
          >
            <VoctMark stem className="h-7.5 w-auto" />
          </Link>
          {openProject ? (
            <button
              ref={slipTriggerRef}
              type="button"
              onClick={() => setSlipOpen((open) => !open)}
              aria-expanded={slipOpen}
              aria-haspopup="dialog"
              className="shelf-tab-clip relative grid h-12 min-w-0 rounded-t-tab text-ethereal-ink outline-none focus-ring-inverse"
            >
              <span aria-hidden="true" className="shelf-paper col-start-1 row-start-1" />
              <span className="relative col-start-1 row-start-1 flex min-w-0 items-center px-3.5">
                <motion.span
                  key={openProject.id}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.2, ease: "linear" }}
                  className="min-w-0 truncate"
                >
                  <Heading as="span" size={null} weight="medium" color="inherit" className="text-[19px] leading-[1.1] tracking-normal">
                    {openProject.title}
                  </Heading>
                </motion.span>
                <Caret isOpen={slipOpen} />
              </span>
            </button>
          ) : (
            <button
              ref={slipTriggerRef}
              type="button"
              onClick={() => setSlipOpen((open) => !open)}
              aria-expanded={slipOpen}
              aria-haspopup="dialog"
              className="flex items-center self-center rounded-control px-1.5 py-2 text-folder-ink outline-none focus-ring-inverse"
            >
              <Text as="span" size="md" weight="medium" color="inherit" className="leading-none">
                {t("dashboard.shell.shelf.projects")}
              </Text>
              <Caret isOpen={slipOpen} />
            </button>
          )}
          <div className="ml-auto flex shrink-0 self-center">
            <CoverTools
              form="phone"
              isManager={isManager}
              userFullName={nav.userFullName}
              roleLabel={nav.roleLabel}
              avatarUrl={nav.avatarUrl}
              logout={logout}
            />
          </div>
        </header>

        {/* ---- The sheet ---- */}
        {/* `data-page-scroller` is what `pageScroller()` finds. Under an
            overlay the page is inert: the overlay is not modal, so the cover
            stays live, and only the veiled page is out of reach. */}
        <main
          id="main-content"
          data-page-scroller=""
          inert={overlays.isCovered}
          className={cn("relative overflow-y-auto overscroll-contain bg-ethereal-marble text-ethereal-ink", SHEET_CELL)}
        >
          {children}
        </main>

        {/* The overlays' slot: the sheet's cell and corners, over it. It
            takes no pointer until an overlay's layer lies in it. */}
        <div
          ref={overlays.slotRef}
          className={cn("pointer-events-none relative z-focus-trap overflow-hidden", SHEET_CELL)}
        />

        {/* ---- The phone: the back of the cover ---- */}
        <nav
          aria-label={t("dashboard.layout.nav.main_menu")}
          className="col-start-1 row-start-3 box-content flex h-14.5 items-center justify-around px-1 pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          {nav.backRooms.map((room) => (
            <RoomWord
              key={room.id}
              room={room}
              to={roomHref(room)}
              isCurrent={room.id === currentRoom?.id}
              label={t(room.labelKey)}
              className="px-1 py-3"
            />
          ))}
        </nav>

        <ShelfSlip
          isOpen={slipOpen}
          onClose={closeSlip}
          projects={shelf.projects.map((project) => ({
            id: project.id,
            title: project.title,
            when: dateOf(project),
            flagLabel: flagOf(project),
            to: tabHref(project),
          }))}
          openId={shelf.openId}
          archiveTo={archiveTo}
          newProjectTo={isManager ? NEW_PROJECT_PATH : null}
          rooms={nav.slipRooms.map((room) => ({ room, to: roomHref(room), isCurrent: room.id === currentRoom?.id }))}
          className="col-start-1 row-start-2 row-end-4 mx-2 lg:hidden"
        />
      </div>
      {overlays.confirm}
    </TooltipProvider>
    </SheetOverlayHostProvider>
    </ShellIndexFoldProvider>
    </ShellRoomsProvider>
  );
};
