/**
 * @file NoteCard.tsx
 * @description Writing a text marking, and deciding who reads it.
 *
 * The words are TYPED where they will be read — as the mark itself on the stave,
 * or in the bubble a pin opens — so the card beside the anchor carries only
 * controls: the phrases this writer repeats all evening, pin vs on-score and
 * italic, size, reach, colour, delete, save. That card takes whichever side of the
 * anchor leaves the writing visible: a card sitting on the bar it annotates is
 * a card written blind.
 * @module features/annotations/components
 */

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Italic, Pin, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/shared/lib/utils";
import { FIELD_TEXT_SCALE } from "@/shared/ui/primitives/fieldShell";

import { MarkAudiencePicker } from "./MarkAudiencePicker";
import { MarkInkRow } from "./MarkInkRow";
import { MarkScaleControl } from "./MarkScaleControl";
import { MarkVoicePicker, type MarkVoices } from "./MarkVoicePicker";
import { placeNoteCard } from "../lib/noteCardPlacement";
import type { AnnotationInk } from "../lib/palette";
import { appendPhrase, type Phrase } from "../lib/quickPhrases";
import { STAMP_FACE_STYLE } from "../lib/stamps";
import { useMeasuredHeight } from "../lib/useMeasuredHeight";
import { clampMarkScale } from "../lib/useAnnotationTools";
import type { WriteLayer } from "../lib/layers";
import type { AnnotationLayer, NoteDisplay } from "../types/annotations.dto";

/**
 * Base font size of an on-score word, before the note's own scale multiplier:
 * a fixed fraction of the page, with no floor or ceiling. A note is part of the
 * page, so it has to cover the same music at every zoom and on every screen —
 * a clamped size grows or shrinks against the staves, and a word placed
 * between two systems on a tablet lands on one of them on a phone. A reader
 * who cannot read it zooms, as they would for the engraving beside it.
 * Print uses the same fraction (`_NOTE_SIZE_FRACTION` in score_markings.py).
 */
export const inlineFontSize = (pageWidth: number): number => pageWidth * 0.026;

/**
 * The on-score word's own box, shared by the composer and the placed mark so
 * that what is written is what stays: same padding, weight, wash and line
 * breaks. Padding and corners are in em for the reason the font is a page
 * fraction — a fixed pixel inset would change where a long note wraps, and so
 * how many staves it covers, from one zoom to the next. Rings are left to
 * each, because selection and focus differ, and they are drawn outside the box.
 */
export const INLINE_MARK_CLASS =
  "whitespace-pre-wrap break-words rounded-[0.35em] px-[0.35em] py-[0.12em] text-center font-semibold leading-snug shadow-sm ring-1";
/**
 * A boxed note — a rehearsal letter, a bar number — framed in its own ink
 * (`border-current`, the button's colour being the note's), square-cornered
 * and bold, the way an engraver sets one and the way print draws it. No
 * resting ring: the frame is the mark, and a second outline would read as a
 * double box. The frame is in em like the padding, so the box keeps its
 * proportions at every zoom.
 */
export const BOX_MARK_CLASS =
  "whitespace-pre-wrap break-words rounded-none border-[length:0.12em] border-current px-[0.35em] py-[0.12em] text-center font-bold leading-snug";
export const INLINE_MARK_BACKGROUND = "rgba(255,255,255,0.82)";

/** The notes whose words sit on the page itself, centred on their anchor. */
export const isOnPageDisplay = (display: NoteDisplay | undefined): boolean =>
  display === "inline" || display === "box";

/** How a note can sit on the page, in the order this card and the toolbar offer them. */
export const NOTE_DISPLAY_MODES: ReadonlyArray<{
  mode: NoteDisplay;
  labelKey: string;
  fallback: string;
}> = [
  { mode: "inline", labelKey: "annotations.note.inline", fallback: "Na nucie" },
  { mode: "box", labelKey: "annotations.note.box", fallback: "W ramce" },
  { mode: "pin", labelKey: "annotations.note.pin", fallback: "Pinezka" },
];

/**
 * Moving an EXISTING note to another audience. Absent for a note that does not
 * exist yet — the toolbar's write pill already chose the reach for the next mark,
 * and asking twice in one gesture is asking the writer to answer a question they
 * have answered.
 */
export interface NoteAudience {
  current: AnnotationLayer;
  options: readonly WriteLayer[];
  /** Commits immediately, like every other control on this card. */
  onChange: (next: WriteLayer) => void;
}

/** What the composer holds, as it would be submitted. */
export interface NoteDraft {
  readonly text: string;
  readonly display: NoteDisplay;
  readonly scale: number;
  readonly italic: boolean;
}

interface NoteCardProps {
  width: number;
  height: number;
  anchor: { x: number; y: number };
  /** Ink the note will carry — the mark being written is drawn in it. */
  color: string;
  /** One-tap words, the writer's own first; each appends to what is already written. */
  phrases: readonly Phrase[];
  /** A chip was tapped: its phrase moves to the front of the kept list. */
  onTakePhrase: (phrase: Phrase) => void;
  initialText: string;
  initialDisplay: NoteDisplay;
  /** Starting font-size multiplier (1 = medium). */
  initialScale: number;
  initialItalic: boolean;
  /**
   * The italic toggle was flipped by hand. A new note's composer hands it to
   * the tool, so the next note starts the same way; an existing note's keeps it
   * to that note.
   */
  onItalicChange?: (italic: boolean) => void;
  /**
   * Every change of what the composer holds, so the page can save it if it
   * leaves with the composer open (a page turned, the stand closed).
   */
  onDraftChange?: (draft: NoteDraft) => void;
  showDelete: boolean;
  audience: NoteAudience | null;
  /**
   * Which voices an EXISTING note is for. Absent for a new one, for the reason
   * `audience` is: the toolbar addressed the next mark already.
   */
  voices?: MarkVoices | null;
  /**
   * Swatches an EXISTING note may be recoloured from; absent for a new one,
   * which takes the toolbar's ink for the reason `audience` is absent. Fewer
   * than two hides the row.
   */
  inks?: readonly AnnotationInk[];
  /** Commits immediately, like the audience and voice rows. */
  onChangeColor?: (next: string) => void;
  onSubmit: (text: string, display: NoteDisplay, scale: number, italic: boolean) => void;
  onCancel: () => void;
  onDelete?: () => void;
}

/** Card box, in page-box pixels. Width is fixed so the placement maths and the
 *  rendered element cannot disagree; height is measured, never assumed. */
const NOTE_CARD_WIDTH = 240;
/** Only until the first measurement lands — one layout pass, before paint. */
const NOTE_CARD_ESTIMATED_HEIGHT = 170;
/** Half the pin marker (h-7), i.e. how far a pin's own ink reaches upward. */
const PIN_RADIUS = 14;
/** Air between the mark being written and the controls card. */
const CARD_CLEARANCE = 10;
/** Width of a pin's editable bubble, held between these bounds. */
const PIN_BUBBLE_MIN = 140;
const PIN_BUBBLE_MAX = 210;

/** Take focus and put the caret after the last character. */
const focusAtEnd = (element: HTMLElement): void => {
  element.focus();
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(element);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
};

interface AnchoredEditorProps {
  elementRef: React.RefObject<HTMLDivElement | null>;
  /** Read ONCE, when this editor mounts — see the seeding note below. */
  seedText: string;
  label: string;
  onInput: (text: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * The words themselves, edited where they will be read — as the mark on the
 * stave, or in the bubble a pin opens. There is no text field in the card,
 * because a field in a card asks the writer to imagine the result; this shows
 * it, in the ink and at the size it will have on the page.
 *
 * Uncontrolled by design: React must never re-render the node a caret is
 * sitting in. It is seeded once on mount and reports upward on every input;
 * the card writes back into it only when a phrase chip is tapped.
 *
 * The seed is captured at mount and never re-read, which is what makes
 * switching display mode safe: that swaps one editor for another, and re-
 * seeding from the note's ORIGINAL text would silently discard everything
 * written since the composer opened.
 */
const AnchoredEditor = ({
  elementRef,
  seedText,
  label,
  onInput,
  onSubmit,
  onCancel,
  className,
  style,
}: AnchoredEditorProps): React.JSX.Element => {
  const seed = useRef(seedText);
  useLayoutEffect(() => {
    const element = elementRef.current;
    if (!element) return;
    element.innerText = seed.current;
    focusAtEnd(element);
  }, [elementRef]);

  return (
    <div
      ref={elementRef}
      contentEditable
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      spellCheck={false}
      // A mark is a word, not a sentence: a keyboard capitalising "razem" would
      // make typed notes disagree with the phrase chips beside them.
      autoCapitalize="none"
      className={className}
      style={style}
      onInput={(event) => onInput(event.currentTarget.innerText)}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.shiftKey) {
          event.preventDefault();
          onSubmit();
        }
        if (event.key === "Escape") {
          event.preventDefault();
          onCancel();
        }
      }}
      onPaste={(event) => {
        // A marking is plain text; pasted markup would drag foreign type onto
        // the score. `insertText` keeps the browser's own undo stack intact.
        event.preventDefault();
        document.execCommand(
          "insertText",
          false,
          event.clipboardData.getData("text/plain"),
        );
      }}
      // The surface below reads a tap as "close the composer" — writing into
      // the mark is not that.
      onPointerDown={(event) => event.stopPropagation()}
    />
  );
};

export const NoteCard = ({
  width,
  height,
  anchor,
  color,
  phrases,
  onTakePhrase,
  initialText,
  initialDisplay,
  initialScale,
  initialItalic,
  onItalicChange,
  onDraftChange,
  showDelete,
  audience,
  voices = null,
  inks,
  onChangeColor,
  onSubmit,
  onCancel,
  onDelete,
}: NoteCardProps): React.JSX.Element => {
  const { t } = useTranslation();
  const [text, setText] = useState(initialText);
  const [display, setDisplay] = useState<NoteDisplay>(initialDisplay);
  const [scale, setScale] = useState<number>(() => clampMarkScale(initialScale));
  const [italic, setItalic] = useState(initialItalic);
  const face = italic ? STAMP_FACE_STYLE : null;
  useEffect(() => {
    onDraftChange?.({ text, display, scale, italic });
  }, [display, italic, onDraftChange, scale, text]);

  const cardRef = useRef<HTMLDivElement | null>(null);
  const markRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<HTMLDivElement | null>(null);

  const inline = isOnPageDisplay(display);
  const markFontSize = inlineFontSize(width) * scale;

  const cardHeight = useMeasuredHeight(cardRef, NOTE_CARD_ESTIMATED_HEIGHT);
  const markHeight = useMeasuredHeight(markRef, inline ? markFontSize * 1.7 : 96);

  const submit = () => {
    const trimmed = text.trim();
    if (trimmed) onSubmit(trimmed, display, scale, italic);
  };

  // How far the mark being written reaches from its anchor. An inline note is
  // centred on it; a pin sits ON it and hangs its bubble underneath, so the
  // card may come close from above and must stand clear from below.
  const gapAbove =
    (inline ? markHeight / 2 : PIN_RADIUS) + CARD_CLEARANCE;
  const gapBelow =
    (inline ? markHeight / 2 : markHeight - PIN_RADIUS) + CARD_CLEARANCE;
  const placement = placeNoteCard({
    anchor,
    pageWidth: width,
    pageHeight: height,
    cardWidth: NOTE_CARD_WIDTH,
    cardHeight,
    gapAbove,
    gapBelow,
  });

  // A switch between display modes, or of italic, leaves focus on its button,
  // and where the editor stays mounted it never takes it back by itself. The
  // words take it, so the next key typed goes into the note.
  useLayoutEffect(() => {
    if (editorRef.current) focusAtEnd(editorRef.current);
  }, [display, italic]);

  const label = t("annotations.note.text_label", "Treść notatki");
  /**
   * Write a phrase into the mark and hand the caret back after it. An italic
   * phrase opening an empty note makes the note italic; added to words already
   * there, it leaves the note's slant as the writer set it.
   */
  const takePhrase = (phrase: Phrase): void => {
    if (phrase.italic && !text.trim()) setItalic(true);
    onTakePhrase(phrase);
    const next = appendPhrase(text, phrase.text);
    setText(next);
    const element = editorRef.current;
    if (!element) return;
    element.innerText = next;
    focusAtEnd(element);
  };
  const toggleItalic = (): void => {
    setItalic(!italic);
    onItalicChange?.(!italic);
  };

  return (
    <>
      {/* The mark itself, live at its anchor. */}
      <div
        ref={markRef}
        className="absolute z-20"
        style={{
          left: anchor.x * width,
          top: inline ? anchor.y * height : anchor.y * height - PIN_RADIUS,
          transform: inline ? "translate(-50%, -50%)" : "translateX(-50%)",
          width: inline
            ? undefined
            : Math.min(PIN_BUBBLE_MAX, Math.max(PIN_BUBBLE_MIN, width * 0.4)),
          maxWidth: inline ? width * 0.5 : undefined,
          pointerEvents: "auto",
        }}
      >
        {inline ? (
          <AnchoredEditor
            elementRef={editorRef}
            seedText={text}
            label={label}
            onInput={setText}
            onSubmit={submit}
            onCancel={onCancel}
            className={cn(
              display === "box"
                ? cn(BOX_MARK_CLASS, "focus:ring-2")
                : cn(INLINE_MARK_CLASS, "ring-black/10 focus:ring-2"),
              "outline-none focus:ring-ethereal-gold",
              // Something to tap while the mark is still empty.
              text.length === 0 && "min-w-14",
            )}
            style={{
              ...face,
              color,
              backgroundColor: INLINE_MARK_BACKGROUND,
              // The mark's TRUE size — that is the whole point of writing here.
              // Below ~16px iOS magnifies the page on focus and a standalone
              // app does not zoom back out; the trade is deliberate.
              fontSize: markFontSize,
            }}
          />
        ) : (
          <div className="flex flex-col items-center">
            <span
              aria-hidden="true"
              className="flex h-7 w-7 items-center justify-center rounded-full text-white shadow-md ring-2 ring-white/80"
              style={{ backgroundColor: color }}
            >
              <Pin size={14} aria-hidden="true" />
            </span>
            {/* A pin shows nothing on the page, so its words are written where
                a reader will open them: in the bubble under the pin. */}
            <AnchoredEditor
              elementRef={editorRef}
              seedText={text}
              label={label}
              onInput={setText}
              onSubmit={submit}
              onCancel={onCancel}
              className={cn(
                "mt-1.5 w-full rounded-nested border border-hairline-strong bg-ethereal-marble px-2.5 py-2 leading-relaxed text-ethereal-ink shadow-glass-ethereal outline-none focus:border-ethereal-gold",
                FIELD_TEXT_SCALE.xs,
              )}
              style={face ?? undefined}
            />
          </div>
        )}
      </div>

      <div
        ref={cardRef}
        data-annotation-card
        // The card is CONTROLS, not the mark: it rides the ladder like the rest
        // of the chrome, so on a dark theme it reads as a panel over the page
        // rather than a second sheet of paper. Only the mark itself — drawn in
        // the note's own ink, on the white page — stays paper-side.
        className="absolute z-20 -translate-x-1/2 rounded-nested border border-hairline-strong bg-ethereal-marble p-2.5 shadow-glass-ethereal"
        style={{
          width: NOTE_CARD_WIDTH,
          left: placement.left,
          top: placement.top,
          pointerEvents: "auto",
        }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {/* The words this writer repeats all evening. On a tablet the keyboard
            is the real cost of a note — it covers the music while it is open —
            so every chip here is a tap instead of a word. Two rows, flowing
            sideways: the strip is longer than the card, and the fade at its
            edge is the only sign a reader gets that it goes on. */}
        {phrases.length > 0 && (
          <div className="relative">
            <div
              className="no-scrollbar grid auto-cols-max grid-flow-col grid-rows-2 gap-1 overflow-x-auto"
              role="group"
              aria-label={t("annotations.quick_phrases", "Szybkie frazy")}
            >
              {phrases.map((phrase) => (
                <button
                  key={phrase.text}
                  type="button"
                  onClick={() => takePhrase(phrase)}
                  className="rounded-full bg-ethereal-parchment/60 px-2 py-1 text-[11px] font-medium text-ethereal-graphite transition-colors hover:bg-ethereal-parchment"
                  style={phrase.italic ? STAMP_FACE_STYLE : undefined}
                >
                  {phrase.text}
                </button>
              ))}
            </div>
            {/* Over a strip that fits, this paints the card on the card and
                vanishes — so it has to be the card's own fill, not white. */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-linear-to-l from-ethereal-marble to-transparent"
            />
          </div>
        )}

        {/* On the page, in a box, or behind a pin; upright or italic. */}
        <div className="mt-2 flex items-center gap-1">
          {NOTE_DISPLAY_MODES.map(({ mode, labelKey, fallback }) => (
            <button
              key={mode}
              type="button"
              onClick={() => setDisplay(mode)}
              aria-pressed={display === mode}
              className={cn(
                // Narrow padding: the three labels share the row with the
                // italic toggle and must stay on one line each.
                "flex-1 rounded-md px-1 py-1 text-[11px] font-medium transition-colors",
                display === mode
                  ? "bg-ethereal-ink text-ethereal-marble"
                  : "bg-ethereal-parchment/60 text-ethereal-graphite hover:bg-ethereal-parchment",
              )}
            >
              {t(labelKey, fallback)}
            </button>
          ))}
          <button
            type="button"
            onClick={toggleItalic}
            aria-pressed={italic}
            aria-label={t("annotations.note.italic", "Kursywa")}
            title={t("annotations.note.italic", "Kursywa")}
            className={cn(
              "flex w-7 shrink-0 items-center justify-center self-stretch rounded-md transition-colors",
              italic
                ? "bg-ethereal-ink text-ethereal-marble"
                : "bg-ethereal-parchment/60 text-ethereal-graphite hover:bg-ethereal-parchment",
            )}
          >
            <Italic size={13} aria-hidden="true" />
          </button>
        </div>

        {/* Text size — only meaningful for words on the page (inline or
            boxed); what it drives is the mark itself, up on the page, so the
            mark is its own sample. */}
        {inline && (
          <div className="mt-2">
            <MarkScaleControl
              surface="card"
              value={scale}
              onChange={setScale}
              label={t("annotations.scale.text", "Rozmiar tekstu")}
            />
          </div>
        )}

        {/* Who reads it. Commits on tap rather than waiting for OK, so a writer
            who moves the reach and then dismisses the card has still moved it —
            the alternative is a control that silently did nothing. */}
        {audience && (
          <div className="mt-2.5">
            <MarkAudiencePicker
              current={audience.current}
              options={audience.options}
              onChange={audience.onChange}
            />
          </div>
        )}

        {/* Which voices it is for, committed on tap like the reach above. */}
        {voices && (
          <div className="mt-2.5">
            <MarkVoicePicker current={voices.current} onChange={voices.onChange} surface="card" />
          </div>
        )}

        {/* Its ink, committed on tap; the words up on the page recolour with it. */}
        {inks && onChangeColor && inks.length > 1 && (
          <div className="mt-2.5">
            <MarkInkRow inks={inks} current={color} onChange={onChangeColor} />
          </div>
        )}

        <div className="mt-2 flex items-center justify-between gap-2">
          {showDelete && onDelete ? (
            <button
              type="button"
              onClick={onDelete}
              className="rounded-md p-1 text-ethereal-graphite hover:text-ethereal-crimson"
              aria-label={t("annotations.note.delete", "Usuń notatkę")}
            >
              <Trash2 size={15} aria-hidden="true" />
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-md p-1 text-ethereal-ink/50 hover:text-ethereal-ink"
              aria-label={t("common.actions.cancel", "Anuluj")}
            >
              <X size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={!text.trim()}
              className="rounded-md bg-ethereal-ink px-3 py-1 text-xs font-medium text-ethereal-marble disabled:opacity-40"
            >
              {t("common.ok", "OK")}
            </button>
          </div>
        </div>
      </div>
    </>
  );
};
