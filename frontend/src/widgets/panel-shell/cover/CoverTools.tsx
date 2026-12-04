/**
 * @file CoverTools.tsx
 * @description The tools at the cover's right end and the person after them.
 * From 1600 px search is a field with its shortcut, and the notes and the
 * feedback stand as glyphs beside the bell; below that search is a glyph and
 * the notes and the feedback move into the avatar menu, which always holds
 * the settings and the way out. A manager's Niezbędnik is Biuro's, so the
 * menu holds no card of theirs; the photo is changed in Ustawienia. The
 * phone's top bar keeps the feedback glyph, the bell and the avatar, the two
 * glyphs at a 44 px target: reporting stays one tap from every page without
 * a button lying over the content.
 * @module widgets/panel-shell/cover/CoverTools
 */

import React, { forwardRef } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { LogOut, MessageCircleHeart, NotebookPen, Search, Settings } from "lucide-react";

import { useFeedbackStore } from "@/app/store/useFeedbackStore";
import { NotificationCenter } from "@/features/notifications/components/NotificationCenter";
import { useNotes } from "@/features/notes/api/notes.queries";
import { useNotesPanel } from "@/features/notes/hooks/useNotesPanel";
import { cn } from "@/shared/lib/utils";
import { Avatar } from "@/shared/ui/composites/Avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/composites/DropdownMenu";
import { Label, Text } from "@/shared/ui/primitives/typography";
import { Tooltip } from "@/shared/ui/primitives/Tooltip";
import { useCommandPalette } from "../command/CommandPaletteProvider";

// Windows conductors get Ctrl, macOS gets ⌘: show the key they actually press.
const SHORTCUT_LABEL =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K";

const GLYPH_CLASS =
  "relative grid size-9 shrink-0 place-items-center rounded-full text-folder-quiet outline-none transition-colors hover:text-folder-ink focus-ring-inverse";

interface CoverToolsProps {
  readonly form: "desk" | "phone";
  readonly userFullName: string;
  readonly roleLabel: string;
  readonly avatarUrl: string | null;
  readonly logout: () => void;
}

/** A glyph that names itself on hover and focus; its name is also its label. */
const Glyph = forwardRef<
  HTMLButtonElement,
  { readonly label: string; readonly onPress: () => void; readonly className?: string; readonly children: React.ReactNode }
>(({ label, onPress, className, children }, ref) => (
  <Tooltip content={label}>
    <button ref={ref} type="button" aria-label={label} onClick={onPress} className={cn(GLYPH_CLASS, className)}>
      {children}
    </button>
  </Tooltip>
));
Glyph.displayName = "Glyph";

export const CoverTools = forwardRef<HTMLDivElement, CoverToolsProps>(
  ({ form, userFullName, roleLabel, avatarUrl, logout }, ref) => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { open: openCommandPalette } = useCommandPalette();
    const notesPanel = useNotesPanel();
    // The desk has a keyboard, so the notes open on the composer. The phone
    // opens the list: a caret in the composer would raise the on-screen
    // keyboard over a third of the screen before anything was decided.
    const openNotes = form === "desk" ? notesPanel.openToCompose : notesPanel.open;
    const { data: notes } = useNotes();
    const openNotesCount = (notes ?? []).filter((note) => !note.is_done).length;
    const openFeedback = useFeedbackStore((state) => state.openFeedback);

    const searchLabel = t("dashboard.layout.command.open", "Szukaj");
    const notesLabel = t("dashboard.layout.actions.notes", "Notatki");
    const feedbackLabel = t("feedback.dock.aria", "Zgłoś problem lub pomysł");
    const accountLabel = t("dashboard.layout.actions.account", { name: userFullName, defaultValue: "Konto: {{name}}" });
    const isDesk = form === "desk";

    return (
      <div ref={ref} className="flex shrink-0 items-center gap-1.5 self-center">
        {isDesk && (
          <>
            <button
              type="button"
              onClick={openCommandPalette}
              aria-keyshortcuts="Control+K Meta+K"
              className="mr-1.5 hidden items-center gap-2.5 rounded-full bg-folder-ink/9 py-2.25 pl-3.5 pr-3 text-folder-quiet outline-none transition-colors hover:text-folder-ink focus-ring-inverse cover-wide:inline-flex"
            >
              <Search size={18} strokeWidth={1.5} aria-hidden="true" />
              <Text as="span" size="base" color="inherit" className="leading-none">
                {searchLabel}
              </Text>
              <Label
                as="kbd"
                size={null}
                weight="medium"
                color="inherit"
                className="rounded-[5px] border border-folder-rule px-1.25 py-0.75 font-sans text-[11px] leading-none"
              >
                {SHORTCUT_LABEL}
              </Label>
            </button>
            <Glyph label={`${searchLabel} · ${SHORTCUT_LABEL}`} onPress={openCommandPalette} className="cover-wide:hidden">
              <Search size={18} strokeWidth={1.5} aria-hidden="true" />
            </Glyph>
            <Glyph label={`${notesLabel} · N`} onPress={() => openNotes()} className="hidden cover-wide:grid">
              <NotebookPen size={18} strokeWidth={1.5} aria-hidden="true" />
              {openNotesCount > 0 && (
                <span aria-hidden="true" className="absolute right-2 top-2 size-1.5 rounded-full bg-folder-ink" />
              )}
            </Glyph>
            <Glyph label={feedbackLabel} onPress={() => openFeedback()} className="hidden cover-wide:grid">
              <MessageCircleHeart size={18} strokeWidth={1.5} aria-hidden="true" />
            </Glyph>
          </>
        )}

        {!isDesk && (
          <Glyph label={feedbackLabel} onPress={() => openFeedback()} className="size-11">
            <MessageCircleHeart size={19} strokeWidth={1.5} aria-hidden="true" />
          </Glyph>
        )}

        <Tooltip content={t("notifications.title")}>
          <span className="flex">
            <NotificationCenter className={isDesk ? undefined : "size-11"} />
          </span>
        </Tooltip>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={accountLabel}
              className="ml-1 flex rounded-full outline-none focus-ring-inverse"
            >
              <Avatar
                size="xs"
                src={avatarUrl}
                name={userFullName}
                className="size-8.5 border-0 bg-folder-ink/15 text-folder-ink"
              />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="bottom" align="end">
            <div className="flex flex-col gap-0.5 px-2.5 pb-2 pt-1">
              <Text as="span" size="base" weight="medium" className="truncate">
                {userFullName}
              </Text>
              <Label size="sm" weight="normal" color="muted" className="truncate">
                {roleLabel}
              </Label>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              icon={<NotebookPen size={16} strokeWidth={1.75} />}
              onSelect={() => openNotes()}
              className="cover-wide:hidden"
            >
              {notesLabel}
            </DropdownMenuItem>
            {isDesk && (
              <DropdownMenuItem
                icon={<MessageCircleHeart size={16} strokeWidth={1.75} />}
                onSelect={() => openFeedback()}
                className="cover-wide:hidden"
              >
                {feedbackLabel}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator className="cover-wide:hidden" />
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
    );
  },
);
CoverTools.displayName = "CoverTools";
