/**
 * @file VoiceMixerPanel.tsx
 * @description The practice console for one piece: a slip lying on the page
 * (`shadow-folio`), since it is an instrument, as the pitch pipe is. Top to
 * bottom: the mode (`Cały chór · Tylko ja · Beze mnie`, a `SegmentedTabs`
 * whose full names, "Tylko mój głos" and "Bez mojego głosu", describe the
 * short ones, which fit a third of a phone's track), the transport, then
 * `Tempo` as a labelled switch on `PRACTICE_RATES` beside the A–B loop, then a
 * strip per voice with volume, mute and solo. "Hear the whole choir, lift your
 * own line": the core practice workflow choristers otherwise emulate with
 * several tabs.
 *
 * A mode that needs the reader's own line stays in place, disabled, when the
 * recordings have none, and the reason stands under the modes, since a phone
 * has no hover. Nothing on it is gold or a section's hue: a chosen key is ink
 * on its slip, a pressed mute or solo an ink tint, each volume a `fader`.
 *
 * Where the engine plays the take as decoded stems (iPhone, iPad) only the
 * three modes exist: the strips are left out, and the first play of a piece
 * shows the recordings loading under the modes.
 */
import React, { useId } from "react";
import { useTranslation } from "react-i18next";
import { Headphones, Volume2, VolumeX, X } from "lucide-react";

import { SegmentedTabs } from "@/shared/ui/composites/SegmentedTabs";
import { Text } from "@/shared/ui/primitives/typography";
import { cn } from "@/shared/lib/utils";
import { usePracticePlayer, buildPracticeSources, practiceTracksOf } from "./PracticePlayerProvider";
import { PRACTICE_RATES, holdsTake, type PracticePreset } from "./practicePlayerEngine";
import { PlayerTransport, formatPlayerTime } from "./PlayerTransport";
import { usePracticeModes } from "./usePracticeModes";
import type { MaterialsPiece } from "../types/materials.dto";

/** A pressed toggle on the console: ink tint, as every chosen value. */
const KEY_CLASS =
  "flex h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-chip border px-2.5 text-sm tabular-nums transition-colors focus-ring disabled:cursor-not-allowed disabled:opacity-40";
const KEY_REST = "border-hairline-strong text-ethereal-graphite enabled:hover:text-ethereal-ink";
const KEY_PRESSED = "border-ethereal-ink/30 bg-ethereal-ink/8 text-ethereal-ink";

interface VoiceMixerPanelProps {
  piece: MaterialsPiece;
  projectId: string;
}

export const VoiceMixerPanel = ({ piece, projectId }: VoiceMixerPanelProps): React.JSX.Element | null => {
  const { t, i18n } = useTranslation();
  const { engine, snapshot } = usePracticePlayer();
  const tempoLabelId = useId();
  const loopLabelId = useId();
  // Percent of tempo, as a conductor says it; the locale owns the spacing.
  const ratePercent = new Intl.NumberFormat(i18n.language, { style: "percent" });

  const isLoaded = holdsTake(snapshot, piece.id, "practice");
  const tracks = isLoaded ? snapshot.tracks : buildPracticeSources(piece, projectId).tracks;
  const hasMine = tracks.some((track) => track.isMine);
  const modes = usePracticeModes(hasMine);

  if (practiceTracksOf(piece).length === 0) return null;

  const ensureLoadedThen = (action?: () => void) => {
    if (!isLoaded) {
      const { source, tracks: sources } = buildPracticeSources(piece, projectId);
      engine.load(source, sources, { autoplay: true });
      return;
    }
    action?.();
  };

  // A mode loads the piece first, then applies: load() commits the tracks
  // synchronously, so applyPreset right after sees the populated mix.
  const handlePreset = (preset: PracticePreset) => {
    if (!isLoaded) {
      const { source, tracks: sources } = buildPracticeSources(piece, projectId);
      engine.load(source, sources, { autoplay: true });
    }
    engine.applyPreset(preset);
  };

  const activePreset = isLoaded ? snapshot.activePreset : null;
  const loopActive = snapshot.loop.a !== null && snapshot.loop.b !== null;
  const isLoading = isLoaded && snapshot.isLoading;
  const loadFailed = isLoaded && snapshot.loadFailed;
  const rates = PRACTICE_RATES.map((rate) => ({ id: String(rate), label: ratePercent.format(rate) }));
  const rateValue = PRACTICE_RATES.some((rate) => rate === snapshot.rate) ? String(snapshot.rate) : null;

  return (
    <div className="rounded-control bg-ethereal-alabaster px-4 py-4 shadow-folio sm:px-5 sm:py-4.5">
      <SegmentedTabs
        fill
        items={modes}
        value={activePreset}
        onChange={handlePreset}
        ariaLabel={t("materials.player.presets_label", "Tryb ćwiczeń")}
      />
      {!hasMine && (
        <Text as="p" size="xs" color="muted" className="mt-2">
          {t("materials.player.preset_needs_my_voice", "Brak Twojej partii w nagraniach tego utworu.")}
        </Text>
      )}

      {/* Stems path only: every recording downloads and decodes before the
          first note, which on mobile data takes a moment. */}
      {isLoading && (
        <div role="status" className="mt-3">
          <Text size="xs" color="muted">
            {t("materials.player.loading_recordings", "Wczytuję nagrania…")}
          </Text>
          <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-ethereal-ink/10">
            <div
              className="h-full w-full origin-left rounded-full bg-ethereal-ink transition-transform duration-300"
              style={{ transform: `scaleX(${snapshot.loadProgress})` }}
            />
          </div>
        </div>
      )}
      {loadFailed && (
        <Text role="alert" size="xs" color="crimson" className="mt-3 block">
          {t(
            "materials.player.loading_failed",
            "Nie udało się wczytać nagrań. Naciśnij przycisk odtwarzania, aby spróbować ponownie.",
          )}
        </Text>
      )}

      <div className="mt-4">
        <PlayerTransport
          isPlaying={isLoaded && snapshot.isPlaying}
          position={isLoaded ? snapshot.position : 0}
          duration={isLoaded ? snapshot.duration : 0}
          onToggle={() => ensureLoadedThen(() => engine.toggle())}
          onSeek={(seconds) => ensureLoadedThen(() => engine.seek(seconds))}
        />
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-4">
        <div className="flex min-w-0 grow basis-64 flex-col gap-1.5">
          <Text as="span" id={tempoLabelId} size="sm" color="graphite">
            {t("materials.player.tempo", "Tempo")}
          </Text>
          <SegmentedTabs
            fill
            items={rates}
            value={rateValue}
            onChange={(id) => ensureLoadedThen(() => engine.setRate(Number(id)))}
            ariaLabelledBy={tempoLabelId}
          />
        </div>

        <div role="group" aria-labelledby={loopLabelId} className="flex flex-col gap-1.5">
          <Text as="span" id={loopLabelId} size="sm" color="graphite">
            {t("materials.player.loop", "Pętla")}
          </Text>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!isLoaded}
              onClick={() => engine.setLoopPointA()}
              aria-pressed={snapshot.loop.a !== null}
              className={cn(KEY_CLASS, snapshot.loop.a !== null ? KEY_PRESSED : KEY_REST)}
            >
              A{snapshot.loop.a !== null && ` ${formatPlayerTime(snapshot.loop.a)}`}
            </button>
            <button
              type="button"
              disabled={!isLoaded || snapshot.loop.a === null}
              onClick={() => engine.setLoopPointB()}
              aria-pressed={snapshot.loop.b !== null}
              className={cn(KEY_CLASS, snapshot.loop.b !== null ? KEY_PRESSED : KEY_REST)}
            >
              B{snapshot.loop.b !== null && ` ${formatPlayerTime(snapshot.loop.b)}`}
            </button>
            {loopActive && (
              <button
                type="button"
                onClick={() => engine.clearLoop()}
                aria-label={t("materials.player.clear_loop", "Wyłącz pętlę")}
                className={cn(KEY_CLASS, KEY_REST)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── a strip per voice ─────────────────────────────────────── */}
      {!engine.presetsOnly && (
        <ul className="mt-4 flex flex-col divide-y divide-hairline border-t border-hairline">
          {tracks.map((track) => {
            const volume = isLoaded ? (snapshot.volumes[track.id] ?? 1) : 1;
            const isMuted = isLoaded ? Boolean(snapshot.muted[track.id]) : false;
            const isSolo = isLoaded && snapshot.soloTrackId === track.id;
            const isSilencedBySolo = isLoaded && snapshot.soloTrackId !== null && snapshot.soloTrackId !== track.id;

            return (
              <li key={track.id} className={cn("py-3 transition-opacity", (isMuted || isSilencedBySolo) && "opacity-55")}>
                <div className="flex items-center gap-2.5">
                  <div className="w-22 shrink-0 sm:w-28">
                    <Text as="span" size="sm" weight={track.isMine ? "semibold" : "medium"} truncate className="block">
                      {track.label}
                    </Text>
                    {track.isMine && (
                      <Text as="span" size="xs" color="muted" className="block">
                        {t("materials.player.your_voice_short", "Twój głos")}
                      </Text>
                    )}
                  </div>

                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={volume}
                    onChange={(event) =>
                      ensureLoadedThen(() => engine.setVolume(track.id, Number(event.target.value)))
                    }
                    aria-label={t("materials.player.volume_for", "Głośność: {{voice}}", { voice: track.label })}
                    className="fader min-w-0 flex-1"
                  />

                  <button
                    type="button"
                    onClick={() => ensureLoadedThen(() => engine.toggleMute(track.id))}
                    aria-pressed={isMuted}
                    aria-label={t("materials.player.mute_for", "Wycisz: {{voice}}", { voice: track.label })}
                    className={cn(KEY_CLASS, "px-0", isMuted ? KEY_PRESSED : KEY_REST)}
                  >
                    {isMuted ? <VolumeX size={15} aria-hidden="true" /> : <Volume2 size={15} aria-hidden="true" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => ensureLoadedThen(() => engine.setSolo(track.id))}
                    aria-pressed={isSolo}
                    aria-label={t("materials.player.solo_for", "Solo: {{voice}}", { voice: track.label })}
                    className={cn(KEY_CLASS, "px-0", isSolo ? KEY_PRESSED : KEY_REST)}
                  >
                    <Headphones size={15} aria-hidden="true" />
                  </button>
                </div>

                {/* The take's own note: where it starts, what tempo it sits at.
                    It belongs to this strip, since two takes of one line are
                    told apart by nothing else and their labels are identical. */}
                {track.description && (
                  <Text size="xs" color="graphite" className="mt-1.5 block">
                    {track.description}
                  </Text>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
