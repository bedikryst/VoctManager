/**
 * @file MessageComposer.tsx
 * @description The one composer both conversation panes use — a thread and a
 * channel had a copy each.
 *
 * Three things it settles. The field grows with what is being written instead of
 * standing two rows tall while empty and scrolling internally once full. It
 * carries `resize-none`: `Textarea`'s drag handle is a pointer affordance and on
 * a phone it is a grab target in the corner of the one control that matters.
 * And Enter sends only where there is a keyboard to press it on — on touch the
 * return key writes a second paragraph, which is the only way to write one.
 * The same desktop gets a smiley (`EmojiPicker`); touch has the keyboard's own.
 *
 * It wears the conversation's own type scale rather than the form shell's: the
 * reading size the member picked is the size they write at too, held at 16px on
 * touch however small they set the reading (see `MESSAGE_COMPOSER_TEXT`).
 * @module features/messages/components
 */

import React, { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Send } from "lucide-react";

import { Button } from "@/shared/ui/primitives/Button";
import { Textarea } from "@/shared/ui/primitives/Textarea";
import { Text } from "@/shared/ui/primitives/typography";
import { cn } from "@/shared/lib/utils";
import { useIsFinePointer } from "@/shared/lib/dom/useMediaQuery";
import { MESSAGE_COMPOSER_TEXT, useMessageTextStep } from "../lib/messageTextScale";
import type { ConversationForm } from "./ConversationHead";
import { EmojiPicker } from "./EmojiPicker";

/**
 * A share of the screen, not a line count: about six lines at the default touch
 * size and fewer as the reader raises it. Past this the composer would be eating
 * the conversation it is a reply to; the field scrolls inside itself instead.
 */
const MAX_FIELD_HEIGHT_PX = 168;

interface MessageComposerProps {
  /**
   * On the room's page the composer stands on the page's edges and `Wyślij` is
   * an outline: the gold there is the state's act (`Przejmij wątek`). On the
   * phone's surface it is the bar's one act.
   */
  form: ConversationForm;
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  placeholder: string;
  /**
   * Stated above the field when sending does something the writer would not
   * assume: it reopens a closed thread, or it reaches someone other than the
   * author of the message being answered.
   */
  hint?: string;
}

export const MessageComposer: React.FC<MessageComposerProps> = ({
  form,
  value,
  onChange,
  onSend,
  placeholder,
  hint,
}) => {
  const { t } = useTranslation();
  const isFinePointer = useIsFinePointer();
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  // Not read, only depended on: a taller type scale rewraps what is already
  // typed, and a height measured at the old size is wrong from that instant on.
  const textStep = useMessageTextStep();

  // Measured, not counted: the height depends on the wrapped line count, which
  // only the browser knows. Reset to `auto` first or `scrollHeight` can never
  // report a shrink — and add the border back, because Preflight makes every box
  // `border-box` while `scrollHeight` reports the padding box: assigning it
  // straight leaves the field permanently two pixels short of its own content.
  useLayoutEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    field.style.height = "auto";
    const borderHeight = field.offsetHeight - field.clientHeight;
    field.style.height = `${Math.min(
      field.scrollHeight + borderHeight,
      MAX_FIELD_HEIGHT_PX,
    )}px`;
  }, [value, textStep]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!isFinePointer) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      onSend();
    }
  };

  // Where the caret stood when the smiley took focus: the field keeps its
  // selection while blurred, and the emoji goes there, not to the end.
  const insertEmoji = (emoji: string) => {
    const field = fieldRef.current;
    const start = field?.selectionStart ?? value.length;
    const end = field?.selectionEnd ?? value.length;
    onChange(value.slice(0, start) + emoji + value.slice(end));
    const caret = start + emoji.length;
    requestAnimationFrame(() => fieldRef.current?.setSelectionRange(caret, caret));
  };

  const sendLabel = t("messages.send", "Wyślij");
  const isEmpty = !value.trim();

  return (
    <div
      className={cn(
        "shrink-0 border-t",
        form === "page" ? "border-hairline pb-6 pt-4" : "border-hairline-strong p-3",
      )}
    >
      {hint && (
        <Text size="xs" color="muted" className="mb-2 px-1">
          {hint}
        </Text>
      )}
      <div className="flex items-end gap-2">
        {isFinePointer && (
          <EmojiPicker onPick={insertEmoji} onDone={() => fieldRef.current?.focus()} />
        )}
        {/* min-w-0 defeats the textarea's intrinsic `cols` width, which would
            otherwise keep the composer wider than a phone. */}
        <div className="min-w-0 flex-1">
          <Textarea
            ref={fieldRef}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={handleKeyDown}
            rows={1}
            placeholder={placeholder}
            aria-label={placeholder}
            // The shell's own scale is replaced, not overlaid: reading size IS
            // writing size, so the field grows with the bubbles above it. That
            // replacement takes the shell's line-height with it — tailwind-merge
            // resolves a font-size as owning one — so the leading is restated
            // here, unitless so it follows the step, and AFTER the size or the
            // same rule would delete it too.
            //
            // The transition is narrowed for the same reason the size is
            // replaced: the shell animates `all`, and a field that measures
            // itself cannot have its own type metrics arrive 300ms late — the
            // layout effect below would read the size the reader just left. The
            // listed properties are what the shell actually animates, plus the
            // height this composer sets itself.
            className={cn(
              "resize-none overflow-y-auto",
              "transition-[height,color,background-color,border-color,box-shadow,opacity]",
              MESSAGE_COMPOSER_TEXT,
              "leading-normal",
            )}
          />
        </div>
        {isFinePointer ? (
          <Button
            type="button"
            variant={form === "page" ? "outline" : "primary"}
            onClick={onSend}
            disabled={isEmpty}
            leftIcon={<Send size={14} />}
          >
            {sendLabel}
          </Button>
        ) : (
          <Button
            type="button"
            size="icon"
            onClick={onSend}
            disabled={isEmpty}
            aria-label={sendLabel}
            title={sendLabel}
            className="shrink-0"
          >
            <Send size={18} />
          </Button>
        )}
      </div>
    </div>
  );
};

MessageComposer.displayName = "MessageComposer";
