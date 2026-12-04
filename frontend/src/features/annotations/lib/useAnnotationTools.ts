/**
 * @file useAnnotationTools.ts
 * @description Local editor state for the annotation tools — held tool, ink
 * colour and the highlighter's own, stroke weight, the shape in hand, note display mode, the selected
 * musical stamp, the target layer and voices, which layers are visible and
 * whether the reader reads only their own voice. Component-local React state
 * (not a global store) except for the two reading switches: it is ephemeral
 * UI, scoped to one open score, and dies with the viewer.
 *
 * What describes this device outlives the viewer (`deviceStorage`), because a
 * rehearsal gives you a bar and a half to write something down: the tool last in
 * hand and the shape it draws, the last tool that writes, the size of notes and
 * stamps (per edition, see `usePersistedScale`), whether notes are italic,
 * whether the finger draws, which layers are shown and whether the reader's
 * voice filters them, and, where the stand names a scope (a project), the
 * layer the next mark goes to.
 * None of it is server state. The two values every mounted stand reads live are
 * the reading switches (see `hiddenLayers` and `voiceFilter`); the rest is read
 * as a stand mounts.
 * @module features/annotations/lib
 */

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";

import type { AnnotationLayer, NoteDisplay } from "../types/annotations.dto";
import { readStored, writeStored } from "./deviceStorage";
import { DEFAULT_STAMP } from "./stamps";
import { DEFAULT_SHAPE, isShapeKind, type ShapeKind } from "./shapes";
import {
  DEFAULT_HIGHLIGHT_INK,
  defaultInk,
  HIGHLIGHT_INKS,
  inksFor,
  type AnnotationInk,
  type HighlightInk,
} from "./palette";
import { useStylusPresence, readStylusSeen } from "./useStylusPresence";
import type { VoiceFilter, VoiceSection } from "./voices";

export type AnnotationTool =
  | "pointer"
  | "pen"
  | "highlighter"
  | "shape"
  | "note"
  | "stamp"
  | "eraser"
  | "select"
  | "link";

/**
 * Tools that put ink on the page under a moving pointer. They need room to aim,
 * so a page too small to write on coerces them to browse.
 */
export const DRAWING_TOOLS: ReadonlySet<AnnotationTool> = new Set<AnnotationTool>([
  "pen",
  "highlighter",
  "shape",
]);

/**
 * Tools whose drag traces a line: the drawing tools, and the selection's loop.
 * Each owns every touch while armed, so the finger is routed the same way for
 * all of them.
 */
export const TRACING_TOOLS: ReadonlySet<AnnotationTool> = new Set<AnnotationTool>([
  ...DRAWING_TOOLS,
  "select",
]);

/**
 * One plain key per tool, named in each tool's tooltip and in the guide. Taken
 * from the drawing programs a conductor may already know (V move, L lasso,
 * R rectangle, T text) and otherwise from the English name, because the Polish
 * names collide in pairs (Symbol and Kształty, Zaznacz and Zakreślacz). The
 * link takes J, for jump: L is the lasso's.
 */
export const TOOL_KEYS: Readonly<Record<AnnotationTool, string>> = {
  pointer: "v",
  select: "l",
  pen: "p",
  highlighter: "h",
  shape: "r",
  note: "t",
  stamp: "s",
  eraser: "e",
  link: "j",
};

const TOOL_STORAGE_KEY = "voct.annotations.tool";
/** The last tool that writes, which a stand opened ready puts in hand. */
const WRITING_TOOL_STORAGE_KEY = "voct.annotations.writing_tool";
/** The layer the next mark goes to, per scope (a project), suffixed with it. */
const LAYER_STORAGE_KEY = "voct.annotations.layer";
const FINGER_DRAW_STORAGE_KEY = "voct.annotations.finger_draw";
const TEXT_SCALE_STORAGE_KEY = "voct.annotations.text_scale";
const STAMP_SCALE_STORAGE_KEY = "voct.annotations.stamp_scale";
const NOTE_ITALIC_STORAGE_KEY = "voct.annotations.note_italic";
const SHAPE_STORAGE_KEY = "voct.annotations.shape";
/** The layers the reader HID, comma-separated: a layer that is new is shown. */
const HIDDEN_LAYERS_STORAGE_KEY = "voct.annotations.hidden_layers";
/** "mine" when the reader reads only their voice and tutti; anything else is everything. */
const VOICE_FILTER_STORAGE_KEY = "voct.annotations.voice_filter";

const ALL_LAYERS: readonly AnnotationLayer[] = ["shared", "conductor", "leader", "personal"];

/**
 * Which layers are hidden is one fact per device, not one per open score. A
 * songbook mounts a stand for every row, each holding its own tools, so a
 * switch flipped in one has to reach the others while they sit closed — or the
 * next score opens showing what the reader just hid. Held here, read through
 * `useSyncExternalStore`, and copied to storage for the next visit; with
 * storage unavailable the choice still holds for the session.
 */
let hiddenLayers: string | null = null;
const hiddenLayerListeners = new Set<() => void>();

const readHiddenLayers = (): string => {
  if (hiddenLayers === null) hiddenLayers = readStored(HIDDEN_LAYERS_STORAGE_KEY) ?? "";
  return hiddenLayers;
};

const subscribeHiddenLayers = (listener: () => void): (() => void) => {
  hiddenLayerListeners.add(listener);
  return () => {
    hiddenLayerListeners.delete(listener);
  };
};

const writeHiddenLayers = (next: string): void => {
  hiddenLayers = next;
  writeStored(HIDDEN_LAYERS_STORAGE_KEY, next);
  for (const listener of hiddenLayerListeners) listener();
};

/**
 * Whether the reader reads only their own voice is the same kind of fact, and
 * is held the same way, so a stand in the songbook opens filtered once one in
 * the book was. Everything is the default: a mark for the tenors is still on a
 * soprano's page until she asks for less.
 */
let voiceFilter: VoiceFilter | null = null;
const voiceFilterListeners = new Set<() => void>();

const readVoiceFilter = (): VoiceFilter => {
  if (voiceFilter === null) {
    voiceFilter = readStored(VOICE_FILTER_STORAGE_KEY) === "mine" ? "mine" : "all";
  }
  return voiceFilter;
};

const subscribeVoiceFilter = (listener: () => void): (() => void) => {
  voiceFilterListeners.add(listener);
  return () => {
    voiceFilterListeners.delete(listener);
  };
};

const writeVoiceFilter = (next: VoiceFilter): void => {
  voiceFilter = next;
  writeStored(VOICE_FILTER_STORAGE_KEY, next);
  for (const listener of voiceFilterListeners) listener();
};

const visibilityOf = (stored: string): LayerVisibility => {
  const hidden = new Set(stored.split(","));
  return {
    shared: !hidden.has("shared"),
    conductor: !hidden.has("conductor"),
    leader: !hidden.has("leader"),
    personal: !hidden.has("personal"),
  };
};

const isAnnotationTool = (value: string | null): value is AnnotationTool =>
  value === "pointer" ||
  value === "pen" ||
  value === "highlighter" ||
  value === "shape" ||
  value === "note" ||
  value === "stamp" ||
  value === "eraser" ||
  value === "select" ||
  value === "link";

/**
 * Size multiplier for a placed mark (text note / musical stamp), 1 = base size.
 * Continuous rather than stepped: how big a word sits over a stave is a matter
 * of the hand writing it and the eyes reading it from a stand, and four fixed
 * steps left every mark slightly wrong. The range sits inside the server's own
 * clamp (0.4 – 4.0), which also accepts every legacy stepped value. The floor
 * sets a note below the size of the engraved lyrics, so a word fits between
 * two staves without covering either.
 */
export const MARK_SCALE_MIN = 0.5;
export const MARK_SCALE_MAX = 2.4;
export const MARK_SCALE_STEP = 0.05;
export const DEFAULT_MARK_SCALE = 1;

/** Coerce a stored/edited scale into the slider's range; garbage → base size. */
export const clampMarkScale = (scale: number | undefined): number => {
  if (scale == null || !Number.isFinite(scale)) return DEFAULT_MARK_SCALE;
  return Math.min(MARK_SCALE_MAX, Math.max(MARK_SCALE_MIN, scale));
};

/**
 * The size as a number a writer can repeat: `scale × 20`, so one whole number
 * per slider step, 10 to 48, and 20 the base size, the way a text editor
 * numbers type. Only shown and typed; the stored value stays the scale.
 */
const SIZE_NUMBER_PER_SCALE = 20;
export const MARK_SIZE_NUMBER_MIN = Math.round(MARK_SCALE_MIN * SIZE_NUMBER_PER_SCALE);
export const MARK_SIZE_NUMBER_MAX = Math.round(MARK_SCALE_MAX * SIZE_NUMBER_PER_SCALE);

export const markSizeNumber = (scale: number | undefined): number =>
  Math.round(clampMarkScale(scale) * SIZE_NUMBER_PER_SCALE);

/** The scale a typed size number stands for, clamped into the slider's range. */
export const scaleOfSizeNumber = (sizeNumber: number): number =>
  clampMarkScale(Math.round(sizeNumber) / SIZE_NUMBER_PER_SCALE);

const readScale = (key: string, editionId: string | null, fallback: number): number => {
  const stored = (editionId ? readStored(`${key}.${editionId}`) : null) ?? readStored(key);
  return stored === null ? fallback : clampMarkScale(Number(stored));
};

/**
 * A remembered mark size, kept in the slider's range, per edition. A size is a
 * share of the page width, so the value that suits a dense engraving is wrong
 * on a loose one: the open edition's own value wins, then the device's last
 * value, then the base. A change writes both. In the concert book the edition
 * changes with the page, and the size follows it.
 */
const usePersistedScale = (
  key: string,
  editionId: string | null,
): [number, (scale: number) => void] => {
  const [held, setHeld] = useState(() => ({
    editionId,
    scale: readScale(key, editionId, DEFAULT_MARK_SCALE),
  }));
  let current = held;
  if (held.editionId !== editionId) {
    // With storage unavailable the size in hand carries over, as it would
    // through the device's last value.
    current = { editionId, scale: readScale(key, editionId, held.scale) };
    setHeld(current);
  }
  const commit = useCallback(
    (next: number) => {
      const clamped = clampMarkScale(next);
      setHeld({ editionId, scale: clamped });
      if (editionId) writeStored(`${key}.${editionId}`, String(clamped));
      writeStored(key, String(clamped));
    },
    [editionId, key],
  );
  return [current.scale, commit];
};

/**
 * Who draws: the finger, or only a stylus. An explicit choice wins; otherwise
 * the device decides — a tablet that has never seen a pen would have no way to
 * draw at all if the finger were reserved for panning.
 */
const resolveFingerDraw = (stylusSeen: boolean): boolean => {
  const stored = readStored(FINGER_DRAW_STORAGE_KEY);
  if (stored === "1") return true;
  if (stored === "0") return false;
  return !stylusSeen;
};

/** Stroke weight presets for pen + highlighter. */
export type StrokeSize = "fine" | "medium" | "bold";


/** Per-tool stroke width as a fraction of page width (so it scales with zoom). */
const PEN_WIDTHS: Record<StrokeSize, number> = {
  fine: 0.0022,
  medium: 0.0038,
  bold: 0.0065,
};
const HIGHLIGHT_WIDTHS: Record<StrokeSize, number> = {
  fine: 0.013,
  medium: 0.021,
  bold: 0.032,
};

/** Resolve the stored stroke-width fraction for the active drawing tool + size. */
export const strokeFraction = (
  tool: "pen" | "highlighter",
  size: StrokeSize,
): number => (tool === "highlighter" ? HIGHLIGHT_WIDTHS : PEN_WIDTHS)[size];

export type LayerVisibility = Record<AnnotationLayer, boolean>;

export interface AnnotationToolState {
  tool: AnnotationTool;
  setTool: (tool: AnnotationTool) => void;
  /** True → a finger draws; false → only a stylus/mouse does, the finger pans. */
  fingerDraw: boolean;
  setFingerDraw: (fingerDraw: boolean) => void;
  /** Whether an active stylus has ever touched this device (drives the default). */
  stylusSeen: boolean;
  /** The ink of every tool but the highlighter. */
  color: string;
  setColor: (color: string) => void;
  /** The swatches this writer may use — the conductor's cue ink is not among a
   *  chorister's. */
  inks: readonly AnnotationInk[];
  /**
   * The highlighter's colour, held apart from the ink so that switching between
   * pen and highlighter returns each to its own.
   */
  highlightColor: string;
  setHighlightColor: (color: string) => void;
  highlightInks: readonly HighlightInk[];
  size: StrokeSize;
  setSize: (size: StrokeSize) => void;
  /** Size multiplier applied to the NEXT text note placed (see MARK_SCALE_*). */
  textScale: number;
  setTextScale: (scale: number) => void;
  /** Size multiplier applied to the NEXT musical stamp placed. */
  stampScale: number;
  setStampScale: (scale: number) => void;
  /** Which shape the shape tool draws. Its line weight is the pen's `size`. */
  shape: ShapeKind;
  setShape: (shape: ShapeKind) => void;
  noteDisplay: NoteDisplay;
  setNoteDisplay: (display: NoteDisplay) => void;
  /**
   * Whether the NEXT note is set italic, in the dynamics' face. Remembered per
   * device: printed dynamics are replaced in series, and a toggle that reset
   * would cost a tap per note.
   */
  noteItalic: boolean;
  setNoteItalic: (italic: boolean) => void;
  stamp: string;
  setStamp: (stamp: string) => void;
  layer: AnnotationLayer;
  setLayer: (layer: AnnotationLayer) => void;
  /**
   * The sections the NEXT mark is for; none is tutti. Held for one piece on one
   * open stand only (the stand resets it): a conductor who wrote for the tenors
   * yesterday, or in the previous piece of the book, must not find the next
   * mark silently addressed to them.
   */
  voices: readonly VoiceSection[];
  setVoices: (voices: readonly VoiceSection[]) => void;
  visibleLayers: LayerVisibility;
  toggleLayerVisibility: (layer: AnnotationLayer) => void;
  /** What the reader is shown: their voice and tutti, or everything. */
  voiceFilter: VoiceFilter;
  setVoiceFilter: (filter: VoiceFilter) => void;
}

/** A tool that puts something on the page, as opposed to browsing or erasing it. */
const isWritingTool = (value: string | null): value is AnnotationTool =>
  isAnnotationTool(value) && value !== "pointer" && value !== "eraser" && value !== "select";

export interface AnnotationToolOptions {
  /**
   * The stand opens to write: the last writing tool in hand (the pen the first
   * time) on every device, the finger's first touch included. For a reader who
   * writes for others on a project, whose evening is spent writing.
   */
  readonly ready?: boolean;
  /**
   * Remember the layer the next mark goes to under this key (a project), so a
   * conductor writing privately keeps writing privately. Null: every open
   * starts at `initialLayer`.
   */
  readonly layerScope?: string | null;
  /** Whether a remembered layer is one this reader may still write to. */
  readonly acceptsLayer?: (layer: AnnotationLayer) => boolean;
}

const isAnnotationLayer = (value: string | null): value is AnnotationLayer =>
  value === "shared" || value === "conductor" || value === "leader" || value === "personal";

export const useAnnotationTools = (
  initialLayer: AnnotationLayer = "shared",
  isManager = true,
  /** The edition open on the stand; the sizes are remembered per edition. */
  editionId: string | null = null,
  { ready = false, layerScope = null, acceptsLayer }: AnnotationToolOptions = {},
): AnnotationToolState => {
  const stylusSeen = useStylusPresence();
  const [fingerDraw, setFingerDrawState] = useState<boolean>(() =>
    resolveFingerDraw(readStylusSeen()),
  );
  const [tool, setToolState] = useState<AnnotationTool>(() => {
    if (ready) {
      const writing = readStored(WRITING_TOOL_STORAGE_KEY);
      return isWritingTool(writing) ? writing : "pen";
    }
    const stored = readStored(TOOL_STORAGE_KEY);
    // The eraser is never restored: a tool that deletes on contact has to be
    // picked up on purpose, every time.
    if (!isAnnotationTool(stored) || stored === "eraser") return "pointer";
    // A remembered pencil is a gift where the finger still pans and only the
    // stylus writes. Where the finger draws it would hijack the first scroll,
    // so that device always opens in browse — one tap from the pen either way.
    // The selection's loop owns the finger the same way.
    return TRACING_TOOLS.has(stored) && resolveFingerDraw(readStylusSeen())
      ? "pointer"
      : stored;
  });

  const setTool = useCallback((next: AnnotationTool) => {
    setToolState(next);
    writeStored(TOOL_STORAGE_KEY, next);
    if (isWritingTool(next)) writeStored(WRITING_TOOL_STORAGE_KEY, next);
  }, []);

  const setFingerDraw = useCallback((next: boolean) => {
    setFingerDrawState(next);
    writeStored(FINGER_DRAW_STORAGE_KEY, next ? "1" : "0");
  }, []);

  // The first stylus touch is the device answering the question for us — but
  // only while nobody has answered it by hand.
  useEffect(() => {
    if (!stylusSeen || readStored(FINGER_DRAW_STORAGE_KEY) !== null) return;
    setFingerDrawState(false);
  }, [stylusSeen]);

  const [color, setColor] = useState<string>(() => defaultInk(isManager));
  const inks = useMemo(() => inksFor(isManager), [isManager]);
  const [highlightColor, setHighlightColor] = useState<string>(DEFAULT_HIGHLIGHT_INK);
  const [size, setSize] = useState<StrokeSize>("medium");
  // Remembered: a writer settles on a size that reads from their stand and
  // should not have to find it again when the piece comes back.
  const [textScale, setTextScale] = usePersistedScale(TEXT_SCALE_STORAGE_KEY, editionId);
  const [stampScale, setStampScale] = usePersistedScale(STAMP_SCALE_STORAGE_KEY, editionId);
  // Remembered with the tool itself: a restored shape tool that forgot WHICH
  // shape would draw an oval where the writer last ruled lines.
  const [shape, setShapeState] = useState<ShapeKind>(() => {
    const stored = readStored(SHAPE_STORAGE_KEY);
    return isShapeKind(stored) ? stored : DEFAULT_SHAPE;
  });
  const setShape = useCallback((next: ShapeKind) => {
    setShapeState(next);
    writeStored(SHAPE_STORAGE_KEY, next);
  }, []);
  const [noteDisplay, setNoteDisplay] = useState<NoteDisplay>("inline");
  const [noteItalic, setNoteItalicState] = useState<boolean>(
    () => readStored(NOTE_ITALIC_STORAGE_KEY) === "1",
  );
  const setNoteItalic = useCallback((next: boolean) => {
    setNoteItalicState(next);
    writeStored(NOTE_ITALIC_STORAGE_KEY, next ? "1" : "0");
  }, []);
  const [stamp, setStamp] = useState<string>(DEFAULT_STAMP);
  const [layer, setLayerState] = useState<AnnotationLayer>(() => {
    if (!layerScope) return initialLayer;
    const stored = readStored(`${LAYER_STORAGE_KEY}.${layerScope}`);
    return isAnnotationLayer(stored) && (acceptsLayer?.(stored) ?? true) ? stored : initialLayer;
  });
  const setLayer = useCallback(
    (next: AnnotationLayer) => {
      setLayerState(next);
      if (layerScope) writeStored(`${LAYER_STORAGE_KEY}.${layerScope}`, next);
    },
    [layerScope],
  );
  const [voices, setVoices] = useState<readonly VoiceSection[]>([]);
  const currentVoiceFilter = useSyncExternalStore(subscribeVoiceFilter, readVoiceFilter);
  // Remembered too: a conductor previewing what the choir sees, or a singer who
  // reads without their own pencil marks, set the page up once.
  const hidden = useSyncExternalStore(subscribeHiddenLayers, readHiddenLayers);
  const visibleLayers = useMemo(() => visibilityOf(hidden), [hidden]);

  const toggleLayerVisibility = useCallback((target: AnnotationLayer) => {
    const current = visibilityOf(readHiddenLayers());
    const next = { ...current, [target]: !current[target] };
    writeHiddenLayers(ALL_LAYERS.filter((layer) => !next[layer]).join(","));
  }, []);

  return {
    tool,
    setTool,
    fingerDraw,
    setFingerDraw,
    stylusSeen,
    color,
    setColor,
    inks,
    highlightColor,
    setHighlightColor,
    highlightInks: HIGHLIGHT_INKS,
    size,
    setSize,
    textScale,
    setTextScale,
    stampScale,
    setStampScale,
    shape,
    setShape,
    noteDisplay,
    setNoteDisplay,
    noteItalic,
    setNoteItalic,
    stamp,
    setStamp,
    layer,
    setLayer,
    voices,
    setVoices,
    visibleLayers,
    toggleLayerVisibility,
    voiceFilter: currentVoiceFilter,
    setVoiceFilter: writeVoiceFilter,
  };
};
