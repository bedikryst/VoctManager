/**
 * @file PitchPipe.tsx
 * @description Web Audio pitch pipe (kamerton) for rehearsal use: a single soft
 * sine oscillator with attack/release envelope, a chromatic note grid, an octave
 * selector and a free-frequency field for anything the grid cannot name (a
 * historical A=415, a 528 Hz somebody asked for, a tone read off a tuner). Runs
 * on the shared `toneContext` — one context for the whole panel, primed for the
 * iOS audio session inside the tap. Also exports a best-effort musical-key
 * parser so callers can highlight a piece's tonic ("Ton utworu: D").
 *
 * Handed `pieces` (an evening's plan), it opens on one piece's starting
 * pitches over the free keys: each voice its own key and "Podaj dźwięki" for
 * all, the piece's title a choice among the others.
 *
 * Drawn as an instrument on a slip (`.ai/04` § Inside the sheet): alabaster
 * with `shadow-folio`, named by the slip's italic label `Kamerton`. The keys are
 * hairline tiles; a chosen key takes the instrument's other material, ink on
 * ivory. The octave is a `SegmentedTabs` beside its label, the frequency a
 * labelled field with its unit. Nothing on it is gold. `bare` drops the slip
 * for a host that is itself one (the evening's fork).
 */
import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Play, Square } from "lucide-react";

import {
  isToneContextRunning,
  openToneContext,
  releaseToneSession,
} from "@/shared/lib/audio/toneContext";
import {
  noteFrequency,
  playPitchSequence,
  type PitchSequenceHandle,
  type PitchToneNote,
} from "@/shared/lib/audio/pitchTones";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { SegmentedTabs } from "@/shared/ui/composites/SegmentedTabs";
import { Button } from "@/shared/ui/primitives/Button";
import { Input } from "@/shared/ui/primitives/Input";
import { Select } from "@/shared/ui/primitives/Select";
import { Heading, Text } from "@/shared/ui/primitives/typography";
import { cn } from "@/shared/lib/utils";

export const PITCH_NOTES = [
  "C",
  "C♯",
  "D",
  "D♯",
  "E",
  "F",
  "F♯",
  "G",
  "G♯",
  "A",
  "A♯",
  "H",
] as const;

const ENGLISH_NOTE_INDEX: Record<string, number> = {
  c: 0, "c#": 1, db: 1, d: 2, "d#": 3, eb: 3, e: 4, f: 5, "f#": 6, gb: 6,
  g: 7, "g#": 8, ab: 8, a: 9, "a#": 10, bb: 10, b: 11,
};

const GERMAN_NOTE_INDEX: Record<string, number> = {
  c: 0, cis: 1, des: 1, d: 2, dis: 3, es: 3, e: 4, f: 5, fis: 6, ges: 6,
  g: 7, gis: 8, as: 8, a: 9, ais: 10, b: 10, h: 11,
};

/**
 * Extracts the tonic from strings like "D minor", "Es-dur", "F# major",
 * "g-moll". Returns an index into PITCH_NOTES or null when unparseable.
 */
export const parseMusicalKeyTonic = (key: string): number | null => {
  const normalized = key.trim().toLowerCase();
  if (!normalized) return null;

  const isGerman = /(dur|moll)/.test(normalized);
  const token = normalized
    .replace(/[-_]/g, " ")
    .replace(/\b(major|minor|maj|min|dur|moll)\b/g, "")
    .trim()
    .split(/\s+/)[0]
    ?.replace("♯", "#")
    .replace("♭", "b");

  if (!token) return null;

  const primary = isGerman ? GERMAN_NOTE_INDEX : ENGLISH_NOTE_INDEX;
  const fallback = isGerman ? ENGLISH_NOTE_INDEX : GERMAN_NOTE_INDEX;
  return primary[token] ?? fallback[token] ?? null;
};

/** The note a free frequency lands nearest, with its deviation in cents. */
const describeFrequency = (
  hz: number,
): { readonly note: string; readonly cents: number } => {
  const midi = 69 + 12 * Math.log2(hz / 440);
  const nearest = Math.round(midi);
  const noteName = PITCH_NOTES[((nearest % 12) + 12) % 12];
  return {
    note: `${noteName}${Math.floor(nearest / 12) - 1}`,
    cents: Math.round((midi - nearest) * 100),
  };
};

/** Octave numbers are notation, not copy: never translated. */
const OCTAVES = ["3", "4", "5"] as const;
type Octave = (typeof OCTAVES)[number];
const OCTAVE_ITEMS = OCTAVES.map((id) => ({ id, label: id }));

// The audible band a voice ever needs a reference in, generously bounded — low
// enough for an organ pedal, high enough for a whistle register.
const MIN_HZ = 20;
const MAX_HZ = 8000;

/** Accepts both decimal separators — a Polish keyboard offers the comma. */
const parseFrequency = (raw: string): number | null => {
  const normalized = raw.replace(",", ".").trim();
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(normalized)) return null;
  const hz = Number(normalized);
  return hz >= MIN_HZ && hz <= MAX_HZ ? hz : null;
};

/** What is sounding: a key of the grid, or the frequency typed into the field. */
type ActiveTone =
  | { readonly kind: "note"; readonly note: number }
  | { readonly kind: "custom"; readonly hz: number };

/** A refusal we can actually detect, and therefore owe the singer a word about. */
type SoundIssue = "unsupported" | "blocked";

/** A piece the pipe gives starting pitches for, top voice first. */
export interface PitchPipePiece {
  readonly id: string;
  readonly title: string;
  readonly pitches: readonly (PitchToneNote & { readonly voice: string })[];
}

interface PitchPipeProps {
  /** PITCH_NOTES index to highlight as the piece tonic (optional). */
  suggestedTonic?: number | null;
  /** Pieces with stored starting pitches; the pipe opens on one of them. */
  pieces?: readonly PitchPipePiece[];
  /** The piece open first (an evening's current point); the first otherwise. */
  initialPieceId?: string | null;
  /** No slip of its own: the host is the slip. */
  bare?: boolean;
  className?: string;
}

/** "all" while "Podaj dźwięki" sounds, a voice's index for its own key. */
type Sequence = "all" | number;

/** A pitch name is notation, set in the serif (`.ai/04` § Voices), with lining figures. */
const PITCH_NAME = "font-serif text-lg font-medium leading-none lining-nums";

/** A key of the instrument: a hairline tile at rest, ink on ivory while it sounds. */
const keyClass = (isActive: boolean): string =>
  cn(
    "flex min-h-11 items-center justify-center gap-1.5 rounded-chip border px-2.5 text-sm transition-[background-color,border-color,color,transform] active:scale-95 focus-ring",
    isActive
      ? "border-ethereal-ink bg-ethereal-ink text-ethereal-alabaster"
      : "border-hairline-strong text-ethereal-ink hover:border-ethereal-ink/40",
  );

export const PitchPipe = ({
  suggestedTonic = null,
  pieces = [],
  initialPieceId = null,
  bare = false,
  className,
}: PitchPipeProps): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const octaveLabelId = useId();
  const frequencyId = useId();
  const contextRef = useRef<AudioContext | null>(null);
  const oscillatorRef = useRef<OscillatorNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const verifyTimerRef = useRef<number | null>(null);
  const sequenceRef = useRef<PitchSequenceHandle | null>(null);

  const [pieceId, setPieceId] = useState<string | null>(() => initialPieceId ?? pieces[0]?.id ?? null);
  const [sequence, setSequence] = useState<Sequence | null>(null);
  const piece = pieces.find((candidate) => candidate.id === pieceId) ?? pieces[0] ?? null;

  const stopSequence = useCallback((): void => {
    sequenceRef.current?.stop();
    sequenceRef.current = null;
    setSequence(null);
  }, []);

  const [octave, setOctave] = useState<Octave>("4");
  const [activeTone, setActiveTone] = useState<ActiveTone | null>(null);
  const [customValue, setCustomValue] = useState("440");
  const [customError, setCustomError] = useState(false);
  const [soundIssue, setSoundIssue] = useState<SoundIssue | null>(null);

  const formatHz = useCallback(
    (hz: number): string =>
      new Intl.NumberFormat(i18n.language, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }).format(hz),
    [i18n.language],
  );

  const stopTone = useCallback((): void => {
    const ctx = contextRef.current;
    const osc = oscillatorRef.current;
    const gain = gainRef.current;
    if (ctx && osc && gain) {
      const now = ctx.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0, now + 0.12);
      osc.stop(now + 0.14);
    }
    oscillatorRef.current = null;
    gainRef.current = null;
    setActiveTone(null);
    // Only a voice this instrument actually opened may hand the session back.
    if (osc) releaseToneSession();
  }, []);

  const playTone = useCallback(
    (hz: number, tone: ActiveTone): void => {
      // Opened inside the tap: that is the only moment iOS lets us resume the
      // context and take the playback audio session.
      const ctx = openToneContext();
      if (!ctx) {
        setSoundIssue("unsupported");
        return;
      }
      contextRef.current = ctx;

      // Release any tone already sounding before starting the next one.
      if (oscillatorRef.current) stopTone();
      stopSequence();

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = hz;
      const now = ctx.currentTime;
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.22, now + 0.04);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);

      oscillatorRef.current = osc;
      gainRef.current = gain;
      setActiveTone(tone);
      setSoundIssue(null);

      // A context still not rendering a moment after its own gesture means the
      // browser refused; without this the grid just lights up in silence.
      if (verifyTimerRef.current !== null) {
        window.clearTimeout(verifyTimerRef.current);
      }
      verifyTimerRef.current = window.setTimeout(() => {
        verifyTimerRef.current = null;
        if (!isToneContextRunning()) setSoundIssue("blocked");
      }, 400);
    },
    [stopTone, stopSequence],
  );

  /** A piece's pitches as the practice console gives them: an arpeggio, top voice first. */
  const soundSequence = (notes: readonly PitchToneNote[], which: Sequence): void => {
    if (oscillatorRef.current) stopTone();
    stopSequence();
    setSequence(which);
    sequenceRef.current = playPitchSequence(notes, () => setSequence(null));
  };

  const handleNoteTap = (noteIndex: number): void => {
    if (activeTone?.kind === "note" && activeTone.note === noteIndex) {
      stopTone();
    } else {
      playTone(noteFrequency(noteIndex, Number(octave)), {
        kind: "note",
        note: noteIndex,
      });
    }
  };

  const handleCustomTap = (): void => {
    if (activeTone?.kind === "custom") {
      stopTone();
      return;
    }
    const hz = parseFrequency(customValue);
    if (hz === null) {
      setCustomError(true);
      return;
    }
    setCustomError(false);
    playTone(hz, { kind: "custom", hz });
  };

  const handleCustomChange = (value: string): void => {
    setCustomValue(value);
    const hz = parseFrequency(value);
    setCustomError(value.trim().length > 0 && hz === null);
    // Retuning while the tone rings is the point of a free field — a singer
    // hunts for the pitch by ear rather than by committing a number.
    const ctx = contextRef.current;
    const osc = oscillatorRef.current;
    if (hz !== null && ctx && osc && activeTone?.kind === "custom") {
      osc.frequency.setTargetAtTime(hz, ctx.currentTime, 0.02);
      setActiveTone({ kind: "custom", hz });
    }
  };

  useEffect(
    () => () => {
      // Unmount silences the tone and hands the audio session back; the shared
      // context stays alive on purpose (see toneContext).
      if (verifyTimerRef.current !== null) {
        window.clearTimeout(verifyTimerRef.current);
      }
      stopTone();
      sequenceRef.current?.stop();
    },
    [stopTone],
  );

  const isCustomActive = activeTone?.kind === "custom";
  const nearest = isCustomActive ? describeFrequency(activeTone.hz) : null;
  const hasProblem = soundIssue !== null || customError;

  const statusLine = ((): string => {
    if (soundIssue === "unsupported") {
      return t(
        "schedule.pitch_pipe.unsupported",
        "Ta przeglądarka nie odtworzy tonu.",
      );
    }
    if (soundIssue === "blocked") {
      return t(
        "schedule.pitch_pipe.blocked",
        "Przeglądarka wyciszyła dźwięk — dotknij nuty jeszcze raz i sprawdź głośność telefonu.",
      );
    }
    if (customError) {
      return t("schedule.pitch_pipe.custom_range", {
        defaultValue: "Podaj częstotliwość od {{min}} do {{max}} Hz.",
        min: MIN_HZ,
        max: MAX_HZ,
      });
    }
    if (activeTone?.kind === "note") {
      return `${PITCH_NOTES[activeTone.note]}${octave} · ${formatHz(
        noteFrequency(activeTone.note, Number(octave)),
      )} Hz`;
    }
    if (nearest && isCustomActive) {
      const cents =
        nearest.cents === 0
          ? ""
          : ` ${nearest.cents > 0 ? "+" : "−"}${Math.abs(nearest.cents)} ct`;
      return `${formatHz(activeTone.hz)} Hz · ≈ ${nearest.note}${cents}`;
    }
    return t(
      "schedule.pitch_pipe.hint",
      "Dotknij nutę, aby usłyszeć ton. Dotknij ponownie, aby wyciszyć.",
    );
  })();

  const body = (
    <>
      <SectionLabel className="mb-3">{t("schedule.pitch_pipe.title", "Kamerton")}</SectionLabel>

      {piece && (
        <div className="mb-4 flex flex-col gap-2.5 border-b border-hairline pb-4">
          {pieces.length > 1 ? (
            <Select
              size="sm"
              value={piece.id}
              onValueChange={(next) => {
                stopSequence();
                setPieceId(next);
              }}
              options={pieces.map((candidate) => ({ value: candidate.id, label: candidate.title }))}
              ariaLabel={t("schedule.pitch_pipe.piece", "Utwór")}
            />
          ) : (
            <Heading as="p" size="lg" weight="medium">
              {piece.title}
            </Heading>
          )}
          <div className="flex flex-wrap gap-1.5">
            {piece.pitches.map((pitch, index) => (
              <button
                key={`${pitch.voice}-${index}`}
                type="button"
                onClick={() => (sequence === index ? stopSequence() : soundSequence([pitch], index))}
                aria-pressed={sequence === index}
                className={keyClass(sequence === index)}
              >
                <span className={sequence === index ? undefined : "text-ethereal-graphite"}>{pitch.voice}</span>
                <span className={PITCH_NAME}>
                  {PITCH_NOTES[pitch.note] ?? "?"}
                  {pitch.octave}
                </span>
              </button>
            ))}
          </div>
          <Button
            variant="outline"
            size="sm"
            casing="sentence"
            onClick={() => (sequence === "all" ? stopSequence() : soundSequence(piece.pitches, "all"))}
            leftIcon={
              sequence === "all" ? <Square size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />
            }
            className="self-start"
          >
            {sequence === "all"
              ? t("schedule.pitch_pipe.stop_pitches", "Zatrzymaj")
              : t("schedule.pitch_pipe.give_pitches", "Podaj dźwięki")}
          </Button>
        </div>
      )}

      {/* The octave belongs to the free keys, so it names itself beside them;
          over a piece's own pitches the row says which keys it tunes. */}
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <Text as="span" id={octaveLabelId} size="sm" color="graphite">
          {piece ? t("schedule.pitch_pipe.free_keys", "Dowolny dźwięk") : t("schedule.pitch_pipe.octave", "Oktawa")}
        </Text>
        <SegmentedTabs
          fill
          items={OCTAVE_ITEMS}
          value={octave}
          onChange={(id) => {
            setOctave(id);
            if (activeTone?.kind === "note") stopTone();
          }}
          {...(piece
            ? { ariaLabel: t("schedule.pitch_pipe.octave", "Oktawa") }
            : { ariaLabelledBy: octaveLabelId })}
          className="w-36 shrink-0"
        />
      </div>

      <div className="grid grid-cols-6 gap-1.5">
        {PITCH_NOTES.map((note, index) => {
          const isActive = activeTone?.kind === "note" && activeTone.note === index;
          const isTonic = suggestedTonic === index;
          return (
            <button
              key={note}
              type="button"
              onClick={() => handleNoteTap(index)}
              aria-pressed={isActive}
              className={cn(
                keyClass(isActive),
                "px-0",
                PITCH_NAME,
                !isActive && isTonic && "border-ethereal-ink/50 bg-ethereal-ink/6",
              )}
            >
              {note}
            </button>
          );
        })}
      </div>

      {/* Labelled in the instrument's voice, as `Oktawa` above it and the
          console's `Tempo`, rather than a form's `FieldLabel`. */}
      <Text as="label" htmlFor={frequencyId} size="sm" color="graphite" className="mt-3 block border-t border-hairline pt-3">
        {t("schedule.pitch_pipe.custom_label", "Własna częstotliwość")}
      </Text>
      <div className="mt-1.5 flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <Input
            id={frequencyId}
            value={customValue}
            onChange={(event) => handleCustomChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              if (!isCustomActive) handleCustomTap();
            }}
            // The message lives in the status line below, which every other
            // state of this instrument already speaks through.
            hasError={customError}
            inputMode="decimal"
            enterKeyHint="go"
            placeholder="440"
            rightElement="Hz"
            className="py-2.5"
          />
        </div>
        {/* The field's own key: it sounds the typed frequency, so it is a key
            of the instrument like the twelve above it. */}
        <button
          type="button"
          aria-pressed={isCustomActive}
          onClick={handleCustomTap}
          aria-label={
            isCustomActive
              ? t("schedule.pitch_pipe.custom_stop", "Wycisz ton")
              : t("schedule.pitch_pipe.custom_play", "Zagraj częstotliwość")
          }
          className={cn(keyClass(isCustomActive), "size-11 shrink-0 px-0")}
        >
          {isCustomActive ? (
            <Square size={15} aria-hidden="true" />
          ) : (
            <Play size={15} aria-hidden="true" />
          )}
        </button>
      </div>

      <Text
        size="xs"
        color={hasProblem ? "crimson" : "muted"}
        className="mt-2.5 px-0.5"
        role={hasProblem ? "alert" : undefined}
      >
        {statusLine}
      </Text>
    </>
  );

  return (
    <div
      className={cn(
        !bare && "rounded-control bg-ethereal-alabaster px-4 py-4 shadow-folio sm:px-5",
        className,
      )}
    >
      {body}
    </div>
  );
};
