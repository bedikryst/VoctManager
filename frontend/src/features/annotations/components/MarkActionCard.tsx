/**
 * @file MarkActionCard.tsx
 * @description What a reader can do with the ink, highlight, symbol or cover they
 * just tapped: change who reads it and which voices it is for, change its colour
 * (never a cover's, which is the paper's), resize a symbol, throw it away. A
 * cover is resized by deleting it and drawing it again. A D.S., D.C. or To Coda
 * says where it leads and takes a target set by hand ("Wskaż cel").
 *
 * Anchored to the marking rather than docked to the toolbar, and that is the
 * whole point. The control this replaces lived in the floating tool pill at the
 * top-left corner — an arm's length from the bar it acted on, on the tablet this
 * is actually used on — so it was a control nobody found and, once found, moved
 * a mark one way only. Here the answer to "who sees this?" is beside the thing
 * being asked about.
 *
 * Every control commits on tap. There is no draft here and therefore no OK: each
 * one states a single fact about a marking that already exists, and every one of
 * them is undoable with the history the toolbar already carries. The size slider
 * is the one control that moves through values on its way to one: it previews
 * while held and commits on release, so a resize is one edit; a size typed into
 * its number is one edit as it stands. Delete goes
 * unconfirmed for the same reason the eraser does — an arm-then-confirm here
 * would make the card stricter than the tool sitting next to it.
 *
 * A text note is NOT handled here: it opens its own composer, which carries the
 * same audience, voice and colour rows. One marking never gets two cards.
 * @module features/annotations/components
 */

import React, { useRef } from "react";
import type { TFunction } from "i18next";
import { Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Eyebrow, Text } from "@/shared/ui/primitives/typography";

import { MarkAudiencePicker } from "./MarkAudiencePicker";
import { MarkInkRow } from "./MarkInkRow";
import { MarkScaleControl } from "./MarkScaleControl";
import { MarkVoicePicker, type MarkVoices } from "./MarkVoicePicker";
import { boundsAnchor, markBounds } from "../lib/markBounds";
import { placeNoteCard } from "../lib/noteCardPlacement";
import { getShapeDef, isShapeKind } from "../lib/shapes";
import { getStampDef, stampSampleSize, StampGlyph } from "../lib/stamps";
import { useMeasuredHeight } from "../lib/useMeasuredHeight";
import { layerOf, type WriteLayer } from "../lib/layers";
import type { AnnotationInk } from "../lib/palette";
import { clampMarkScale } from "../lib/useAnnotationTools";
import type { JumpSign, StampJump } from "../lib/stampJumps";
import { isFreehand, isStamp, isStroke, type ScoreAnnotation } from "../types/annotations.dto";

interface MarkActionCardProps {
  /** The marking this card is about — never a text note. */
  annotation: ScoreAnnotation;
  /** Page box, in rendered pixels. */
  width: number;
  height: number;
  /**
   * Swatches this reader may write on this marking (the highlighter's on a
   * highlight); fewer than two hides the row.
   */
  inks: readonly AnnotationInk[];
  /** Reaches this marking may move between; fewer than two hides the ladder. */
  audiences: readonly WriteLayer[];
  onChangeLayer: (next: WriteLayer) => void;
  /** Which voices the marking is for; null hides the row. */
  voices: MarkVoices | null;
  onChangeColor: (next: string) => void;
  /** A symbol's size while its slider is held; null when nothing is held. */
  previewScale: number | null;
  onPreviewScale: (next: number) => void;
  /** The slider was let go: write the previewed size, once. */
  onCommitScale: () => void;
  /** A size typed and confirmed: write it, once. */
  onSetScale: (next: number) => void;
  /** Where a D.S., D.C. or To Coda leads; null for every other marking. */
  jump: MarkJump | null;
  onDelete: () => void;
  onClose: () => void;
}

/** The jump row of a navigation stamp's card. */
export interface MarkJump {
  jump: StampJump;
  /** The page it lands on as the document open numbers it; null where the book does not bind it. */
  page: number | null;
  /** "Wskaż cel": the next tap, on any page of the piece, sets where it leads. */
  onAim: () => void;
  /** Takes off a target set by hand, so the sign on the page leads again; null when none is set. */
  onForget: (() => void) | null;
}

/** What the jump row says, in the card's own words. */
const jumpLine = (t: TFunction, { jump, page }: MarkJump): string => {
  const signName = (sign: JumpSign): string =>
    sign === "segno"
      ? t("annotations.jump.sign_segno", "Segno")
      : t("annotations.jump.sign_coda", "Coda");
  if (jump.kind === "missing") {
    return t("annotations.jump.missing", "Na stronach nie ma znaku {{sign}}.", {
      sign: signName(jump.sign),
    });
  }
  if (jump.kind === "ambiguous") {
    return t("annotations.jump.ambiguous", "Znaków {{sign}} jest {{count}}.", {
      sign: signName(jump.sign),
      count: jump.count,
    });
  }
  if (page === null) {
    return t("annotations.link.unbound", "Strony, na którą prowadzi ten skok, nie ma w książce");
  }
  if (jump.source === "set") return t("annotations.jump.to_set", "Prowadzi na s. {{page}}.", { page });
  if (jump.source === "start") {
    return t("annotations.jump.to_start", "Prowadzi na początek utworu, s. {{page}}.", { page });
  }
  return t("annotations.jump.to_sign", "Prowadzi do znaku {{sign}}, s. {{page}}.", {
    sign: signName(jump.source),
    page,
  });
};

const jumpButton =
  "rounded-full border border-hairline-strong px-2.5 py-1 text-ethereal-ink transition-colors hover:border-ethereal-gold hover:text-ethereal-gold";

const CARD_WIDTH = 232;
/** One layout pass only — the real height is measured before paint. */
const CARD_ESTIMATED_HEIGHT = 150;
/** Air between the marking and the card talking about it. */
const CARD_CLEARANCE = 12;
/** The size sample's tile (h-8 w-8), less a little air either side of a word. */
const SAMPLE_TILE_PX = 32 - 4;

/**
 * What this marking is called, so the card says what it is acting on. Ink the
 * shape tool drew carries the shape's name, so a hairpin is not "a line".
 */
const kindLabelKey = (annotation: ScoreAnnotation): [string, string] => {
  if (annotation.annotation_type === "HL") {
    return ["annotations.mark.kind.highlight", "Zakreślenie"];
  }
  if (annotation.annotation_type === "ST") {
    return ["annotations.mark.kind.stamp", "Symbol"];
  }
  if (annotation.annotation_type === "CV") {
    return ["annotations.mark.kind.cover", "Korektor"];
  }
  const shape = isFreehand(annotation) ? annotation.payload.shape : undefined;
  const def = isShapeKind(shape) ? getShapeDef(shape) : undefined;
  if (def) return [def.markKey, def.markFallback];
  return ["annotations.mark.kind.freehand", "Kreska"];
};

export const MarkActionCard = ({
  annotation,
  width,
  height,
  inks,
  audiences,
  onChangeLayer,
  voices,
  onChangeColor,
  previewScale,
  onPreviewScale,
  onCommitScale,
  onSetScale,
  jump,
  onDelete,
  onClose,
}: MarkActionCardProps): React.JSX.Element | null => {
  const { t } = useTranslation();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const cardHeight = useMeasuredHeight(cardRef, CARD_ESTIMATED_HEIGHT);

  const bounds = markBounds(annotation);
  if (!bounds) return null;

  const stamp = isStamp(annotation) ? annotation.payload : null;
  const stampDef = stamp ? getStampDef(stamp.symbol) : null;
  // The card is placed from the STORED size: following the preview would slide
  // the slider out from under the thumb that is dragging it.
  const scale = clampMarkScale(stamp?.scale);
  const shownScale = previewScale ?? scale;

  // How far the marking's own ink reaches from the anchor, so the card clears
  // the whole drawing rather than its centre point. A stroke reaches half its
  // bounding box plus half its own width; a symbol reaches half its glyph.
  const strokeReach = isStroke(annotation) ? (annotation.payload.width * width) / 2 : 0;
  const glyphReach = stampDef ? (stampDef.sizeFraction * width * scale) / 2 : 0;
  const reach =
    ((bounds.maxY - bounds.minY) * height) / 2 +
    Math.max(strokeReach, glyphReach) +
    CARD_CLEARANCE;

  const placement = placeNoteCard({
    anchor: boundsAnchor(bounds),
    pageWidth: width,
    pageHeight: height,
    cardWidth: CARD_WIDTH,
    cardHeight,
    gapAbove: reach,
    gapBelow: reach,
  });

  const [kindKey, kindFallback] = kindLabelKey(annotation);

  return (
    <div
      ref={cardRef}
      data-annotation-mark
      data-annotation-card
      // Controls, not a marking: this rides the theme ladder like the rest of
      // the chrome, while the ink it acts on stays paper-side on a white page.
      className="absolute z-20 -translate-x-1/2 rounded-nested border border-hairline-strong bg-ethereal-marble p-2.5 shadow-glass-ethereal"
      style={{
        width: CARD_WIDTH,
        left: placement.left,
        top: placement.top,
        pointerEvents: "auto",
      }}
      // The surface below reads a tap as "place a mark here" — operating this
      // card is not that.
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2">
        <Eyebrow as="p" size="overline-sm" color="muted">
          {t(kindKey, kindFallback)}
        </Eyebrow>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("common.close_aria", "Zamknij")}
          className="-mr-1 rounded-md p-1 text-ethereal-ink/45 transition-colors hover:text-ethereal-ink"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>

      {audiences.length > 1 && (
        <div className="mt-2">
          <MarkAudiencePicker
            current={layerOf(annotation)}
            options={audiences}
            onChange={onChangeLayer}
          />
        </div>
      )}

      {voices && (
        <div className="mt-2.5">
          <MarkVoicePicker current={voices.current} onChange={voices.onChange} surface="card" />
        </div>
      )}

      {inks.length > 1 && (
        <div className="mt-2.5">
          <MarkInkRow inks={inks} current={annotation.color} onChange={onChangeColor} />
        </div>
      )}

      {/* A symbol placed too small to read from a stand used to be a symbol to
          delete and place again — the size control armed the NEXT one only. */}
      {stamp && stampDef && (
        <div className="mt-2.5">
          <MarkScaleControl
            surface="card"
            value={shownScale}
            onChange={onPreviewScale}
            // Release is a no-op when nothing is held.
            onRelease={onCommitScale}
            onCommit={onSetScale}
            label={t("annotations.scale.stamp", "Rozmiar symbolu")}
            sample={
              <StampGlyph
                symbol={stamp.symbol}
                color={annotation.color}
                size={stampSampleSize(stampDef, 10 + shownScale * 8, SAMPLE_TILE_PX)}
              />
            }
          />
        </div>
      )}

      {/* A target the stand worked out can still be the wrong one (a printed
          Segno it cannot see, a D.C. that skips an introduction), so "Wskaż
          cel" is offered whatever the line says. */}
      {jump && (
        <div className="mt-2.5 flex flex-col gap-1.5">
          <Text as="p" size="xs" color="muted" className="leading-snug">
            {jumpLine(t, jump)}
          </Text>
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={jump.onAim} className={jumpButton}>
              <Text as="span" size="xs" weight="medium" color="inherit">
                {jump.jump.kind === "target"
                  ? t("annotations.jump.reaim", "Zmień cel")
                  : t("annotations.jump.aim", "Wskaż cel")}
              </Text>
            </button>
            {jump.onForget && (
              <button type="button" onClick={jump.onForget} className={jumpButton}>
                <Text as="span" size="xs" weight="medium" color="inherit">
                  {t("annotations.jump.forget", "Według znaku")}
                </Text>
              </button>
            )}
          </div>
        </div>
      )}

      <div className="mt-2 flex items-center">
        <button
          type="button"
          onClick={onDelete}
          className="rounded-md p-1 text-ethereal-graphite transition-colors hover:text-ethereal-crimson"
          aria-label={t("annotations.mark.delete", "Usuń oznaczenie")}
        >
          <Trash2 size={15} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
