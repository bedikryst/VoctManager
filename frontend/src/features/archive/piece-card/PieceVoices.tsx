/**
 * @file PieceVoices.tsx
 * @description Obsada drawn as a choir system (`.ai/04_design_system.md`,
 * § Voices): the singers' total as one sentence, then an engraved bracket
 * holding one row per line ("Soprany", or "Soprany I" and "Soprany II" under
 * divisi), each with a bar in its section's colour proportional to the largest
 * line and its count as a serif figure. A row is the line's control: it opens
 * a stepper with the count and the line's removal. Under the system, a
 * searchable "Dodaj głos". From two editions on, the piece-wide layer and every
 * edition that declares its own divisi get a system of their own, labelled
 * with the edition.
 *
 * The piece PATCH replaces every layer at once, so each edit sends the whole
 * list. Edits coalesce: a write takes the newest list when its turn in the
 * piece's queue comes, so a run of stepper taps keeps at most one request in
 * flight and one waiting, and never lands an older count over a newer one.
 */

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import * as Popover from "@radix-ui/react-popover";
import { Minus, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { useVoiceLines } from "@/shared/api/options.queries";
import { getSectionPresentation } from "@/features/artists/constants/voiceSections";
import { cn } from "@/shared/lib/utils";
import { collapseVoiceLabels } from "@/shared/lib/voiceLabels";
import { voiceFamilyOf } from "@/shared/lib/voiceFamilies";
import type { Piece, VoiceLineOption } from "@/shared/types";
import { PROPERTY_CONTROL_CLASS } from "@/shared/ui/composites/PropertyRow";
import { SearchSelect } from "@/shared/ui/composites/SearchSelect";
import { ACCENT_FILL } from "@/shared/ui/primitives/accents";
import { Button } from "@/shared/ui/primitives/Button";
import { Metric, Text } from "@/shared/ui/primitives/typography";
import { DIVISI_LINES } from "../components/DivisiEditor";
import { formatEditionLabel, getPiecePdfLinks } from "../constants/piecePdfs";
import type { PieceAutosave } from "./usePieceAutosave";
import {
  addLine,
  removeLine,
  sameRequirements,
  setQuantity,
  startEditionLayer,
  voiceLayout,
  voiceToken,
  writableRequirements,
  type Requirements,
  type VoiceLayer,
} from "./voiceBar";

const STEP_BUTTON_CLASS = "size-9 min-h-9 rounded-control pointer-coarse:size-11";

const ROMAN = ["I", "II", "III", "IV"] as const;

/**
 * A system row's name: a S/A/T/B line by its section's plural ("Soprany"),
 * with a Roman numeral while the family is divided in the layer ("Soprany II");
 * any other line by its dictionary name.
 */
const systemRowName = (
  line: string,
  layerLines: readonly string[],
  fallback: string,
  t: TFunction,
): string => {
  const family = voiceFamilyOf(line);
  const section = /^[SATB]$/.test(family) ? getSectionPresentation(family) : null;
  if (!section) return fallback;
  const plural = t(section.labelKey, section.defaultLabel);
  if (voiceToken(line, layerLines) === family) return plural;
  const numeral = ROMAN[Number(line.slice(family.length)) - 1];
  return numeral ? `${plural} ${numeral}` : fallback;
};

/** A line's section colour, at full strength like a singer's range bar; graphite outside S/A/T/B. */
const systemBarClass = (line: string): string => {
  const family = voiceFamilyOf(line);
  const section = /^[SATB]$/.test(family) ? getSectionPresentation(family) : null;
  return section ? ACCENT_FILL[section.accent] : ACCENT_FILL.graphite;
};

interface VoiceRowProps {
  readonly name: string;
  readonly quantity: number;
  /** The layer's largest count: the bar is drawn in proportion to it. */
  readonly largest: number;
  readonly barClass: string;
  readonly onQuantity: (quantity: number) => void;
  readonly onRemove: () => void;
}

const VoiceRow = ({ name, quantity, largest, barClass, onQuantity, onRemove }: VoiceRowProps) => {
  const { t } = useTranslation();
  // The bar shares its track with the figure after it, so the longest bar
  // leaves the figure's room (2.5 rem) at the track's end.
  const barWidth = `calc((100% - 2.5rem) * ${largest > 0 ? quantity / largest : 0})`;
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={t("archive.piece_card.voice_token", {
            voice: name,
            singers: t("archive.piece_card.singers_count", { count: quantity }),
          })}
          className="grid w-full grid-cols-[minmax(0,7rem)_minmax(0,1fr)] items-center gap-4 py-0.5 text-left transition-colors hover:bg-ethereal-ink/3 focus-ring data-[state=open]:bg-ethereal-ink/5 pointer-coarse:min-h-11"
        >
          <Text as="span" color="graphite" className="truncate">{name}</Text>
          <span className="flex max-w-72 items-center gap-3">
            <span aria-hidden="true" className={cn("h-1.5 shrink-0 rounded-full", barClass)} style={{ width: barWidth }} />
            <Metric size="3xl" className="leading-none">{quantity}</Metric>
          </span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label={name}
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="z-popover w-64 max-w-(--radix-popover-content-available-width) origin-(--radix-popover-content-transform-origin) rounded-nested border border-hairline-strong bg-ethereal-alabaster p-1.5 shadow-glass-ethereal popover-motion"
        >
          <div className="flex items-center gap-2 p-1.5">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className={STEP_BUTTON_CLASS}
              aria-label={t("archive.piece_card.voice_fewer")}
              disabled={quantity <= 1}
              onClick={() => onQuantity(quantity - 1)}
            >
              <Minus size={16} aria-hidden="true" />
            </Button>
            <Text as="output" size="xl" weight="semibold" align="center" className="min-w-8 tabular-nums" aria-live="polite">
              {quantity}
            </Text>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className={STEP_BUTTON_CLASS}
              aria-label={t("archive.piece_card.voice_more")}
              onClick={() => onQuantity(quantity + 1)}
            >
              <Plus size={16} aria-hidden="true" />
            </Button>
            <Text as="span" color="graphite" className="ml-1 min-w-0">{name}</Text>
          </div>
          <div className="my-1 border-t border-hairline" />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            casing="sentence"
            fullWidth
            className="justify-start text-ethereal-crimson hover:text-ethereal-crimson"
            leftIcon={<Trash2 size={14} aria-hidden="true" />}
            onClick={onRemove}
          >
            {t("archive.piece_card.voice_remove")}
          </Button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};

const lineOptions = (voiceLines: readonly VoiceLineOption[], taken: ReadonlySet<string>) =>
  voiceLines
    .filter((option) => DIVISI_LINES.has(String(option.value)) && !taken.has(String(option.value)))
    // The code rides along as the second line, so "t2" finds "Tenor 2".
    .map((option) => ({ value: String(option.value), label: option.label, description: String(option.value) }));

export const PieceVoices = ({ piece, autosave }: { piece: Piece; autosave: PieceAutosave }) => {
  const { t } = useTranslation();
  const { data: voiceLines = [] } = useVoiceLines();
  const label = t("archive.piece_card.voices_label");
  const draft = autosave.track("voice_requirements", label);
  const barId = useId();
  const server = useMemo(() => writableRequirements(piece), [piece]);
  const [pending, setPending] = useState<Requirements | null>(null);
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const latest = useRef<Requirements | null>(null);
  const waiting = useRef(false);
  const serverRef = useRef<Requirements>(server);
  useEffect(() => {
    serverRef.current = server;
  }, [server]);

  const requirements = pending ?? server;
  const editions = getPiecePdfLinks(piece);
  const layout = voiceLayout(
    requirements,
    editions.map((edition) => edition.id),
    voiceLines.map((option) => String(option.value)),
    opened,
  );
  const editionName = (id: string) => {
    const link = editions.find((edition) => edition.id === id);
    return link ? formatEditionLabel(link) : id;
  };

  const discard = () => {
    latest.current = null;
    setPending(null);
    draft.setDraft(draft.key, null);
  };

  const flush = () => {
    if (waiting.current) return;
    waiting.current = true;
    void autosave.enqueue(async () => {
      waiting.current = false;
      const next = latest.current;
      if (!next) return;
      try {
        await autosave.patchPiece({ voice_requirements: [...next] });
      } catch (error) {
        // Registered inside the queued write, so a write queued behind it (the
        // publication's check among them) already sees the failure.
        draft.setDraft(draft.key, { id: barId, label, discard, retry: flush });
        throw error;
      }
      // The server holds `next` now. The effect that reads the refreshed piece
      // runs only after the next paint, and a tap before it must not build its
      // edit on the list this write replaced.
      serverRef.current = next;
      if (latest.current !== next) return;
      discard();
    }).catch(autosave.showSaveError);
  };

  const current = () => latest.current ?? serverRef.current;

  const change = (next: Requirements) => {
    latest.current = next;
    setPending(next);
    flush();
  };

  const remove = (editionId: string | null, line: string, name: string) => {
    const before = current();
    const after = removeLine(before, editionId, line);
    change(after);
    // The token and its open popover leave with the line; keep focus in the bar.
    requestAnimationFrame(() => document.getElementById(barId)?.focus());
    toast.success(t("archive.piece_card.voice_removed", { voice: name }), {
      id: `piece-voices:${piece.id}`,
      action: {
        label: t("common.actions.undo"),
        onClick: () => {
          if (sameRequirements(current(), after)) change(before);
          else toast.info(t("archive.piece_card.undo_superseded"));
        },
      },
    });
  };

  const startLayer = (editionId: string) => {
    setOpened((previous) => new Set(previous).add(editionId));
    const base = current();
    const next = startEditionLayer(base, editionId);
    if (next.length !== base.length) change(next);
  };

  const layerTitle = (layer: VoiceLayer): string | null => {
    if (!layout.labelled) return null;
    if (layer.editionId) return editionName(layer.editionId);
    return t(layout.layers.length > 1 ? "archive.piece_card.voices_layer_others" : "archive.piece_card.voices_layer_all");
  };

  const renderLayer = (layer: VoiceLayer) => {
    const title = layerTitle(layer);
    const codes = layer.lines.map((requirement) => String(requirement.voice_line));
    const names = collapseVoiceLabels(codes, voiceLines, t);
    const largest = Math.max(0, ...layer.lines.map((requirement) => requirement.quantity));
    return (
      <div key={layer.editionId ?? "piece"} role={title ? "group" : undefined} aria-label={title ?? undefined}>
        {title && <Text as="p" weight="medium" className="mb-0.5">{title}</Text>}
        {layer.total > 0 && (
          <Text as="p" color="muted" className="mb-3 tabular-nums">
            {t("archive.piece_card.singers_count", { count: layer.total })}
          </Text>
        )}
        {layer.lines.length > 0 && (
          <div className="flex gap-3.5">
            {/* The engraved bracket that joins a choir's staves: a heavy stroke
                with a short serif at each end. */}
            <span
              aria-hidden="true"
              className="relative w-0.75 shrink-0 bg-ethereal-ink before:absolute before:top-0 before:left-0 before:h-0.5 before:w-2.5 before:bg-ethereal-ink after:absolute after:bottom-0 after:left-0 after:h-0.5 after:w-2.5 after:bg-ethereal-ink"
            />
            <ul className="min-w-0 flex-1 py-1.5">
              {layer.lines.map((requirement) => {
                const code = String(requirement.voice_line);
                const name = names[code] ?? code;
                return (
                  <li key={code}>
                    <VoiceRow
                      name={systemRowName(code, codes, name, t)}
                      quantity={requirement.quantity}
                      largest={largest}
                      barClass={systemBarClass(code)}
                      onQuantity={(quantity) => change(setQuantity(current(), layer.editionId, code, quantity))}
                      onRemove={() => remove(layer.editionId, code, name)}
                    />
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {layer.editionId && layer.lines.length === 0 && (
          <Text as="p" size="sm" color="graphite">{t("archive.piece_card.voices_layer_empty")}</Text>
        )}
        {/* Under the system, its first column's edge: a line not drawn yet,
            dashed because it is not one. */}
        <div className={cn("mt-3 min-w-0 max-w-full", layer.lines.length > 0 && "pl-4.25")}>
          <SearchSelect
            ariaLabel={title ? t("archive.piece_card.add_voice_to", { layer: title }) : t("archive.piece_card.add_voice")}
            variant="property"
            className={cn(PROPERTY_CONTROL_CLASS, "w-fit max-w-full border border-dashed border-hairline-strong px-2.5 pointer-coarse:min-h-11")}
            options={lineOptions(voiceLines, new Set(codes))}
            value=""
            placeholder={t("archive.piece_card.add_voice")}
            searchPlaceholder={t("archive.piece_card.voice_search")}
            onValueChange={(value) => {
              const option = voiceLines.find((entry) => String(entry.value) === value);
              if (option) change(addLine(current(), layer.editionId, option.value));
            }}
          />
        </div>
      </div>
    );
  };

  return (
    <div id={barId} tabIndex={-1} role="group" aria-label={label} className="mt-3 space-y-5 focus:outline-none">
      {layout.layers.map(renderLayer)}
      {layout.inheriting.length > 0 && (
        <div className="-ml-2 w-fit max-w-full">
          <SearchSelect
            ariaLabel={t("archive.piece_card.voices_layer_add")}
            variant="property"
            className={cn(PROPERTY_CONTROL_CLASS, "w-fit max-w-full")}
            options={layout.inheriting.map((id) => ({ value: id, label: editionName(id) }))}
            value=""
            placeholder={t("archive.piece_card.voices_layer_add")}
            searchPlaceholder={t("archive.piece_card.edition_search")}
            onValueChange={startLayer}
          />
        </div>
      )}
    </div>
  );
};
