/**
 * @file MobileNavTrigger.tsx
 * @description The phone dock: the desk's bottom edge. The desk's own opaque
 * ground with a hairline above it, and seven items: four role-scoped places,
 * the bell, the notes and "Więcej", which opens the sheet with search and the
 * long tail. Every item carries its label (recognition over recall).
 *
 * The current place is the rail's slip, worn at the bottom: a square of the
 * sheet's alabaster with paper's small cast, its label ink at weight 500
 * (`.ai/04_design_system.md` § The desk). Gold is not spent here; what is
 * unread is a count or a dot in ink, so the eye finds one current place.
 *
 * Always mounted (the sheet overlays it) and with no `backdrop-filter`: it is
 * opaque, so a blur would re-sample the page under it on every frame for
 * nothing.
 * @module widgets/panel-shell/mobile
 */

import React from "react";
import { motion } from "framer-motion";
import { NavLink } from "react-router-dom";
import { LayoutGrid, NotebookPen } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import { hapticsService } from "@/shared/lib/hardware/hapticsService";
import { Label } from "@/shared/ui/primitives/typography";
import { UnreadMessagesBadge } from "@/features/messages/components/UnreadMessagesBadge";
import { NotificationCenter } from "@/features/notifications/components/NotificationCenter";
import { useNotes } from "@/features/notes/api/notes.queries";
import { useNotesPanel } from "@/features/notes/hooks/useNotesPanel";
import { useNavigationAura } from "../hooks/useNavigationAura";

interface MobileNavTriggerProps {
  readonly onOpen: () => void;
  readonly isMenuOpen: boolean;
  readonly aura: ReturnType<typeof useNavigationAura>;
}

/** One dock item: a 22 px glyph over an 11 px label, graphite at rest. */
const slotClass =
  "relative flex min-w-0 flex-1 select-none flex-col items-center gap-0.5 pt-4.25 pb-0.5 outline-none transition-colors duration-200 focus-ring-inset";

/** The current item: the slip, set 7 px into the dock so the desk shows above it. */
const currentClass = "mx-0.5 mt-1.75 bg-ethereal-alabaster pt-2.5 text-ethereal-ink shadow-folio";

const restingClass = "text-ethereal-graphite hover:text-ethereal-ink";

export const MobileNavTrigger = ({
  onOpen,
  isMenuOpen,
  aura,
}: MobileNavTriggerProps): React.JSX.Element => {
  const { mobileTabs, t } = aura;
  const { open: openNotes } = useNotesPanel();
  const { data: notes } = useNotes();
  const hasOpenNotes = (notes ?? []).some((note) => !note.is_done);

  return (
    <motion.nav
      aria-label={t("dashboard.layout.nav.main_menu", "Primary navigation")}
      initial={{ opacity: 0, transform: "translateY(28px)" }}
      animate={{ opacity: 1, transform: "translateY(0px)" }}
      transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
      className={cn(
        "fixed inset-x-0 bottom-0 z-nav-dock flex flex-col fine-pointer:hidden",
        // As tall as the token every page clears it by, so a bar seated at
        // `--nav-dock-h` meets the dock's edge with no seam between them.
        "min-h-[var(--nav-dock-h)]",
        "border-t border-hairline-strong bg-score-desk",
      )}
    >
      <div className="mx-auto flex w-full max-w-md flex-1 items-stretch px-1 pb-[max(env(safe-area-inset-bottom),0.5rem)]">
        {mobileTabs.map(({ to, icon: Icon, labelKey }) => (
          <NavLink
            key={to}
            to={to}
            end={to === "/panel"}
            onClick={() => hapticsService.playEtherealTick()}
            className={({ isActive }) => cn(slotClass, isActive ? currentClass : restingClass)}
          >
            {({ isActive }) => (
              <>
                <span className="relative flex items-center justify-center">
                  <Icon size={22} strokeWidth={1.6} aria-hidden="true" />
                  {to === "/panel/messages" && <UnreadMessagesBadge />}
                </span>
                <Label
                  size="caption"
                  weight={isActive ? "medium" : "normal"}
                  color="inherit"
                  className="max-w-full truncate leading-snug"
                >
                  {t(labelKey)}
                </Label>
              </>
            )}
          </NavLink>
        ))}

        <NotificationCenter
          variant="tab"
          label={t("dashboard.layout.mobile_tabs.alerts", "Alerty")}
        />

        <button
          type="button"
          onClick={() => {
            hapticsService.playEtherealTick();
            openNotes();
          }}
          aria-label={t("dashboard.layout.actions.notes", "Notatki")}
          className={cn(slotClass, restingClass)}
        >
          <span className="relative flex items-center justify-center">
            <NotebookPen size={22} strokeWidth={1.6} aria-hidden="true" />
            {hasOpenNotes && (
              <span
                aria-hidden="true"
                className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-ethereal-ink ring-2 ring-score-desk"
              />
            )}
          </span>
          <Label size="caption" weight="normal" color="inherit" className="max-w-full truncate leading-snug">
            {t("dashboard.layout.mobile_tabs.notes", "Notatki")}
          </Label>
        </button>

        <button
          type="button"
          onClick={onOpen}
          aria-label={t("dashboard.layout.actions.open_menu", "Open menu")}
          aria-haspopup="dialog"
          aria-expanded={isMenuOpen}
          className={cn(slotClass, isMenuOpen ? currentClass : restingClass)}
        >
          <span className="flex items-center justify-center">
            <LayoutGrid size={22} strokeWidth={1.6} aria-hidden="true" />
          </span>
          <Label
            size="caption"
            weight={isMenuOpen ? "medium" : "normal"}
            color="inherit"
            className="max-w-full truncate leading-snug"
          >
            {t("dashboard.layout.mobile_tabs.more", "Więcej")}
          </Label>
        </button>
      </div>
    </motion.nav>
  );
};

MobileNavTrigger.displayName = "MobileNavTrigger";
