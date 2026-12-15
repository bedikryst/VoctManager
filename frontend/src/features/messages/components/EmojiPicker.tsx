/**
 * @file EmojiPicker.tsx
 * @description The composer's smiley: a fixed set of the emoji a choir's
 * conversation actually uses, one tap each, in a popover above the field.
 *
 * It exists because people do not know their system's own picker, and a page
 * cannot open that picker for them: a script's key events are untrusted and
 * never reach the operating system. So the button does something itself, and
 * its last line teaches the shortcut where the reader is already looking for
 * emoji ("Wszystkie emoji: Win + ."), on the two desktops that have one.
 *
 * Offered only to a fine pointer. A phone's or tablet's keyboard carries its
 * own emoji key, and on a phone the button would take its width from the field.
 * @module features/messages/components
 */

import React, { useState } from "react";
import * as RadixPopover from "@radix-ui/react-popover";
import { Smile } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/primitives/Button";
import { Caption } from "@/shared/ui/primitives/typography";

/**
 * Ordered by how often a rehearsal thread reaches for them: agreement and
 * thanks first, then faces, then celebration, then the choir's own.
 */
const EMOJI: readonly string[] = [
  "👍", "❤️", "😂", "🙏", "👏", "🎶",
  "😊", "😉", "😅", "🤔", "😮", "😢",
  "🎉", "🙌", "👌", "💪", "🔥", "✨",
  "🎵", "🎼", "🎤", "☕", "✅", "👋",
];

/** The system picker's shortcut on this desktop, or null where there is none to teach. */
const systemShortcut = (): "windows" | "mac" | null => {
  if (typeof navigator === "undefined") return null;
  if (/Windows/i.test(navigator.userAgent)) return "windows";
  if (/Macintosh/i.test(navigator.userAgent)) return "mac";
  return null;
};

interface EmojiPickerProps {
  /** Puts the emoji into the message, where the caret was. */
  onPick: (emoji: string) => void;
  /** Hands focus back to the field once the popover has closed. */
  onDone: () => void;
}

export const EmojiPicker = ({ onPick, onDone }: EmojiPickerProps): React.JSX.Element => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const shortcut = systemShortcut();
  const label = t("messages.emoji.open", "Emoji");

  return (
    <RadixPopover.Root open={open} onOpenChange={setOpen}>
      <RadixPopover.Trigger asChild>
        <Button
          type="button"
          variant="icon"
          size="icon"
          aria-label={label}
          title={label}
          className="shrink-0"
        >
          <Smile size={18} aria-hidden="true" />
        </Button>
      </RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          // The field, not the smiley, is where the writer goes on typing.
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onDone();
          }}
          // The menus' skin, but opaque: a grid of small coloured glyphs over
          // the conversation's own lines reads as noise.
          className={cn(
            "z-popover rounded-nested border border-ethereal-incense/15 bg-ethereal-alabaster p-1.5 shadow-glass-ethereal outline-none",
            "origin-(--radix-popover-content-transform-origin) popover-motion",
          )}
        >
          <div
            role="group"
            aria-label={t("messages.emoji.group", "Wstaw emoji")}
            className="grid grid-cols-6 gap-0.5"
          >
            {EMOJI.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  onPick(emoji);
                  setOpen(false);
                }}
                aria-label={emoji}
                className="flex h-10 w-10 items-center justify-center rounded-control text-xl leading-none transition-colors hover:bg-ethereal-marble focus-ring"
              >
                {emoji}
              </button>
            ))}
          </div>
          {shortcut && (
            <Caption as="p" className="mt-1.5 border-t border-hairline px-1.5 pb-0.5 pt-1.5">
              {shortcut === "windows"
                ? t("messages.emoji.all_windows", "Wszystkie emoji: Win + .")
                : t("messages.emoji.all_mac", "Wszystkie emoji: Ctrl + Cmd + Spacja")}
            </Caption>
          )}
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
};
