/**
 * @file VoiceMixerPanel.tsx
 * @description Multitrack practice mixer for one piece: shared transport
 * (play/seek/tempo/A-B loop) plus a channel strip per voice with volume,
 * mute and solo. "Hear the whole choir, lift your own line" — the core
 * practice workflow choristers otherwise emulate with multiple tabs.
 *
 * Where the engine plays the take as decoded stems (iPhone, iPad) only the
 * three presets exist: the strips are left out, and the first play of a piece
 * shows the recordings loading under the presets.
 */
import React from "react";
import { useTranslation } from "react-i18next";
import {
  Headphones,
  Mic,
  Repeat,
  User,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { GlassCard } from "@/shared/ui/composites/GlassCard";
import { Eyebrow, Text } from "@/shared/ui/primitives/typography";
import { cn } from "@/shared/lib/utils";
import {
  usePracticePlayer,
  buildPracticeSources,
  practiceTracksOf,
} from "./PracticePlayerProvider";
import {
  PRACTICE_RATES,
  holdsTake,
  type PracticePreset,
} from "./practicePlayerEngine";
import { practiceDiagnostics } from "./practicePlayerDiagnostics";
import { PlayerTransport, formatPlayerTime } from "./PlayerTransport";
import type { MaterialsPiece } from "../types/materials.dto";

const PRESETS: readonly {
  id: PracticePreset;
  labelKey: string;
  fallback: string;
  Icon: LucideIcon;
  /** solo-mine / minus-mine are meaningless without the chorister's own track. */
  requiresMine: boolean;
  activeClass: string;
}[] = [
  {
    id: "blend",
    labelKey: "materials.player.preset_blend",
    fallback: "Cały chór",
    Icon: Users,
    requiresMine: false,
    activeClass: "border-ethereal-sage/40 bg-ethereal-sage/12 text-ethereal-sage",
  },
  {
    id: "solo-mine",
    labelKey: "materials.player.preset_solo_mine",
    fallback: "Tylko mój głos",
    Icon: User,
    requiresMine: true,
    activeClass: "border-ethereal-gold/40 bg-ethereal-gold/12 text-ethereal-gold",
  },
  {
    id: "minus-mine",
    labelKey: "materials.player.preset_minus_mine",
    fallback: "Bez mojego głosu",
    Icon: Mic,
    requiresMine: true,
    activeClass: "border-ethereal-incense/40 bg-ethereal-incense/12 text-ethereal-incense",
  },
];

interface VoiceMixerPanelProps {
  piece: MaterialsPiece;
  projectId: string;
}

export const VoiceMixerPanel = ({
  piece,
  projectId,
}: VoiceMixerPanelProps): React.JSX.Element | null => {
  const { t, i18n } = useTranslation();
  const { engine, snapshot } = usePracticePlayer();
  // Percent of tempo, as a conductor says it; the locale owns the spacing.
  const ratePercent = new Intl.NumberFormat(i18n.language, { style: "percent" });

  if (practiceTracksOf(piece).length === 0) return null;

  const isLoaded = holdsTake(snapshot, piece.id, "practice");
  const tracks = isLoaded
    ? snapshot.tracks
    : buildPracticeSources(piece, projectId).tracks;

  const ensureLoadedThen = (action?: () => void) => {
    if (!isLoaded) {
      const { source, tracks: sources } = buildPracticeSources(piece, projectId);
      engine.load(source, sources, { autoplay: true });
      return;
    }
    action?.();
  };

  // Presets must load the piece first, then apply — load() commits tracks
  // synchronously, so applyPreset right after sees the populated mix.
  const handlePreset = (preset: PracticePreset) => {
    if (!isLoaded) {
      const { source, tracks: sources } = buildPracticeSources(piece, projectId);
      engine.load(source, sources, { autoplay: true });
    }
    engine.applyPreset(preset);
  };

  const hasMine = tracks.some((track) => track.isMine);
  const activePreset = isLoaded ? snapshot.activePreset : null;
  const loopActive = snapshot.loop.a !== null && snapshot.loop.b !== null;
  const isLoading = isLoaded && snapshot.isLoading;
  const loadFailed = isLoaded && snapshot.loadFailed;

  return (
    <GlassCard variant="ethereal" padding="none" isHoverable={false}>
      {/* ── practice presets — the one-tap mixes choristers actually reach for ── */}
      <div className="border-b border-ethereal-marble/60 p-3 sm:p-4">
        {/* Five quick taps on this label toggle the engine's diagnostics log —
            the way in from a home-screen app, which has no address bar. */}
        <Eyebrow
          color="muted"
          className="mb-2 block px-0.5"
          onClick={practiceDiagnostics.tap}
        >
          {t("materials.player.presets_label", "Tryb ćwiczeń")}
        </Eyebrow>
        <div role="group" className="grid grid-cols-3 gap-1.5">
          {PRESETS.map(({ id, labelKey, fallback, Icon, requiresMine, activeClass }) => {
            const disabled = requiresMine && !hasMine;
            const isActive = activePreset === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handlePreset(id)}
                disabled={disabled}
                aria-pressed={isActive}
                title={
                  disabled
                    ? t(
                        "materials.player.preset_needs_my_voice",
                        "Brak Twojej partii w nagraniach tego utworu.",
                      )
                    : undefined
                }
                className={cn(
                  "flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-nested border px-1.5 py-2 text-center transition-all active:scale-[0.97] disabled:opacity-40",
                  isActive
                    ? cn(activeClass, "shadow-glass-ethereal")
                    : "border-ethereal-marble bg-ethereal-alabaster text-ethereal-graphite shadow-glass-solid hover:border-ethereal-gold/30 hover:text-ethereal-ink",
                )}
              >
                <Icon size={17} aria-hidden="true" className="shrink-0" />
                <Eyebrow size="overline-sm" color="inherit">
                  {t(labelKey, fallback)}
                </Eyebrow>
              </button>
            );
          })}
        </div>

        {/* Stems path only: every recording downloads and decodes before the
            first note, which on mobile data takes a moment. */}
        {isLoading && (
          <div role="status" className="mt-3 px-0.5">
            <Text size="xs" color="muted">
              {t("materials.player.loading_recordings", "Wczytuję nagrania…")}
            </Text>
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-ethereal-marble/70">
              <div
                className="h-full w-full origin-left rounded-full bg-ethereal-sage transition-transform duration-300"
                style={{ transform: `scaleX(${snapshot.loadProgress})` }}
              />
            </div>
          </div>
        )}
        {loadFailed && (
          <Text role="alert" size="xs" color="crimson" className="mt-3 block px-0.5">
            {t(
              "materials.player.loading_failed",
              "Nie udało się wczytać nagrań. Naciśnij przycisk odtwarzania, aby spróbować ponownie.",
            )}
          </Text>
        )}
      </div>

      {/* ── transport ─────────────────────────────────────────────── */}
      <div className="border-b border-ethereal-marble/60 p-4">
        <PlayerTransport
          isPlaying={isLoaded && snapshot.isPlaying}
          position={isLoaded ? snapshot.position : 0}
          duration={isLoaded ? snapshot.duration : 0}
          onToggle={() => ensureLoadedThen(() => engine.toggle())}
          onSeek={(seconds) => ensureLoadedThen(() => engine.seek(seconds))}
        />

        {/* tempo + loop */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label={t("materials.player.tempo", "Tempo")}
            className="flex items-center gap-1 rounded-lg border border-ethereal-marble bg-ethereal-alabaster px-1 py-1 shadow-glass-solid"
          >
            <Eyebrow color="muted" aria-hidden="true" className="pl-1.5 pr-0.5">
              {t("materials.player.tempo", "Tempo")}
            </Eyebrow>
            {PRACTICE_RATES.map((rate) => (
              <button
                key={rate}
                type="button"
                onClick={() => ensureLoadedThen(() => engine.setRate(rate))}
                aria-pressed={snapshot.rate === rate}
                className={cn(
                  "min-h-8 rounded-md border px-2.5 py-1 transition-all active:scale-95",
                  snapshot.rate === rate
                    ? "border-ethereal-sage/20 bg-ethereal-sage/10 shadow-glass-ethereal"
                    : "border-transparent hover:border-ethereal-marble",
                )}
              >
                <Eyebrow color={snapshot.rate === rate ? "default" : "muted"}>
                  {ratePercent.format(rate)}
                </Eyebrow>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <Repeat
              size={13}
              className={
                loopActive ? "text-ethereal-gold" : "text-ethereal-graphite/40"
              }
              aria-hidden="true"
            />
            <button
              type="button"
              disabled={!isLoaded}
              onClick={() => engine.setLoopPointA()}
              className={cn(
                "min-h-8 rounded-md border px-2.5 py-1 transition-all active:scale-95 disabled:opacity-40",
                snapshot.loop.a !== null
                  ? "border-ethereal-gold/30 bg-ethereal-gold/10"
                  : "border-ethereal-marble bg-ethereal-alabaster",
              )}
            >
              <Eyebrow color={snapshot.loop.a !== null ? "default" : "muted"}>
                A{" "}
                {snapshot.loop.a !== null && formatPlayerTime(snapshot.loop.a)}
              </Eyebrow>
            </button>
            <button
              type="button"
              disabled={!isLoaded || snapshot.loop.a === null}
              onClick={() => engine.setLoopPointB()}
              className={cn(
                "min-h-8 rounded-md border px-2.5 py-1 transition-all active:scale-95 disabled:opacity-40",
                snapshot.loop.b !== null
                  ? "border-ethereal-gold/30 bg-ethereal-gold/10"
                  : "border-ethereal-marble bg-ethereal-alabaster",
              )}
            >
              <Eyebrow color={snapshot.loop.b !== null ? "default" : "muted"}>
                B{" "}
                {snapshot.loop.b !== null && formatPlayerTime(snapshot.loop.b)}
              </Eyebrow>
            </button>
            {loopActive && (
              <button
                type="button"
                onClick={() => engine.clearLoop()}
                aria-label={t("materials.player.clear_loop", "Wyłącz pętlę")}
                className="flex h-8 w-8 items-center justify-center rounded-md border border-ethereal-marble bg-ethereal-alabaster text-ethereal-graphite transition-all hover:text-ethereal-crimson active:scale-95"
              >
                <X size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── channel strips ────────────────────────────────────────── */}
      {!engine.presetsOnly && (
        <div className="flex flex-col divide-y divide-ethereal-marble/50">
          {tracks.map((track) => {
            const volume = isLoaded ? (snapshot.volumes[track.id] ?? 1) : 1;
            const isMuted = isLoaded ? Boolean(snapshot.muted[track.id]) : false;
            const isSolo = isLoaded && snapshot.soloTrackId === track.id;
            const isSilencedBySolo =
              isLoaded &&
              snapshot.soloTrackId !== null &&
              snapshot.soloTrackId !== track.id;

            return (
              <div
                key={track.id}
                className={cn(
                  "px-4 py-3 transition-colors",
                  track.isMine && "bg-ethereal-sage/5",
                  (isMuted || isSilencedBySolo) && "opacity-55",
                )}
              >
                <div className="flex items-center gap-3">
                  <div className="w-24 shrink-0 sm:w-28">
                    <Eyebrow
                      color={track.isMine ? "incense" : "muted"}
                      className="block truncate"
                    >
                      {track.label}
                    </Eyebrow>
                    {track.isMine && (
                      <Eyebrow color="sage" className="block">
                        {t("materials.player.your_voice_short", "Twój głos")}
                      </Eyebrow>
                    )}
                  </div>

                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={volume}
                    onChange={(event) =>
                      ensureLoadedThen(() =>
                        engine.setVolume(track.id, Number(event.target.value)),
                      )
                    }
                    aria-label={t(
                      "materials.player.volume_for",
                      "Głośność: {{voice}}",
                      { voice: track.label },
                    )}
                    className="min-w-0 flex-1 accent-ethereal-sage"
                  />

                  <button
                    type="button"
                    onClick={() =>
                      ensureLoadedThen(() => engine.toggleMute(track.id))
                    }
                    aria-pressed={isMuted}
                    aria-label={t("materials.player.mute_for", "Wycisz: {{voice}}", {
                      voice: track.label,
                    })}
                    className={cn(
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-all active:scale-95",
                      isMuted
                        ? "border-ethereal-crimson/30 bg-ethereal-crimson/10 text-ethereal-crimson"
                        : "border-ethereal-marble bg-ethereal-alabaster text-ethereal-graphite hover:text-ethereal-ink",
                    )}
                  >
                    {isMuted ? (
                      <VolumeX size={15} aria-hidden="true" />
                    ) : (
                      <Volume2 size={15} aria-hidden="true" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => ensureLoadedThen(() => engine.setSolo(track.id))}
                    aria-pressed={isSolo}
                    aria-label={t("materials.player.solo_for", "Solo: {{voice}}", {
                      voice: track.label,
                    })}
                    className={cn(
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-all active:scale-95",
                      isSolo
                        ? "border-ethereal-gold/40 bg-ethereal-gold/15 text-ethereal-gold"
                        : "border-ethereal-marble bg-ethereal-alabaster text-ethereal-graphite hover:text-ethereal-ink",
                    )}
                  >
                    <Headphones size={15} aria-hidden="true" />
                  </button>
                </div>

                {/* The take's own note — where it starts, what tempo it sits at.
                    It belongs to this strip: two takes of one line are told apart
                    by nothing else, and the labels above them are identical. */}
                {track.description && (
                  <Text
                    size="xs"
                    color="graphite"
                    className="mt-1.5 block pl-0.5 sm:pl-1"
                  >
                    {track.description}
                  </Text>
                )}
              </div>
            );
          })}
        </div>
      )}
    </GlassCard>
  );
};
