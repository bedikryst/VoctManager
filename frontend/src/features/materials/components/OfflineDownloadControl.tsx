/**
 * @file OfflineDownloadControl.tsx
 * @description Per-concert "download for offline practice" affordance. Pulls the
 * concert book, every voice track, every score and their markings down so the
 * chorister can rehearse on the train with no signal — the reliable counterpart
 * to passive streaming. Lives in the Songbook project header, and as one icon
 * in the score stand's top band (`surface="band"`).
 *
 * Deliberately ONE control, not "concert" and "concert + book": the book is what
 * a singer reads from at the rehearsal this is meant for, so a download without
 * it is the half-download this feature exists to prevent. Next to hundreds of
 * megabytes of voice recordings, the binder's PDF is a rounding error — the
 * choice it would offer is not a real one.
 */
import React, { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Check, CloudDownload, Loader2, RotateCw, Trash2, TriangleAlert } from "lucide-react";

import { Eyebrow, Text } from "@/shared/ui/primitives/typography";
import { bandButton, bandIconButton } from "@/shared/ui/composites/PdfViewer";
import { cn } from "@/shared/lib/utils";
import { useArtistPreview } from "@/app/providers/ArtistPreviewProvider";
import { INERT_SURFACE } from "@/shared/ui/primitives/inertSurface";
import { useOfflineStore } from "@/shared/offline/useOfflineStore";
import {
  isServiceWorkerSupported,
  removeProjectFromOffline,
} from "@/shared/offline/offlineClient";
import { downloadGroupWithMarks } from "../lib/offlinePrep";
import type { MaterialsDashboardGroup } from "../types/materials.dto";

interface OfflineDownloadControlProps {
  group: MaterialsDashboardGroup;
  /**
   * `page` for the songbook's project header; `band` for the score stand's top
   * band, one icon on the dark band that names its state in its label, so a
   * tablet takes the programme down before an evening without signal.
   */
  surface?: "page" | "band";
}

/** The stand's band: one icon, its state in its name; the count while it fills. */
const BandOfflineControl = ({
  isDownloading,
  progressLabel,
  isReady,
  isPartial,
  onDownload,
}: {
  readonly isDownloading: boolean;
  readonly progressLabel: string | null;
  readonly isReady: boolean;
  readonly isPartial: boolean;
  readonly onDownload: () => void;
}): React.JSX.Element => {
  const { t } = useTranslation();
  if (isDownloading) {
    return (
      <span className={cn(bandButton, "gap-1.5 px-3")} aria-live="polite">
        <Loader2 size={16} className="animate-spin" aria-hidden="true" />
        {progressLabel && (
          <Text as="span" size="sm" color="inherit" className="tabular-nums">
            {progressLabel}
          </Text>
        )}
      </span>
    );
  }
  if (isReady) {
    const label = t("offline.download.ready_badge", "Dostępne offline");
    return (
      <span role="img" aria-label={label} title={label} className={bandIconButton}>
        <Check size={18} aria-hidden="true" />
      </span>
    );
  }
  const label = isPartial
    ? t("offline.download.retry", "Pobierz ponownie")
    : t("offline.download.action", "Pobierz na offline");
  return (
    <button type="button" onClick={onDownload} aria-label={label} title={label} className={bandIconButton}>
      {isPartial ? <TriangleAlert size={18} aria-hidden="true" /> : <CloudDownload size={18} aria-hidden="true" />}
    </button>
  );
};

export const OfflineDownloadControl = ({
  group,
  surface = "page",
}: OfflineDownloadControlProps): React.JSX.Element | null => {
  const { t } = useTranslation();
  const { isPreview } = useArtistPreview();
  const queryClient = useQueryClient();
  const projectId = group.project.id;
  const manifest = useOfflineStore((state) => state.manifests[projectId]);
  const progress = useOfflineStore((state) => state.progress[projectId]);
  const clearProgress = useOfflineStore((state) => state.clearProgress);

  const isDownloading = progress?.status === "downloading";
  const isReady = !!manifest && manifest.failed === 0;
  const isPartial = !!manifest && manifest.failed > 0;

  const handleDownload = useCallback(async () => {
    try {
      const outcome = await downloadGroupWithMarks(group, queryClient);
      if (outcome.cached === 0) {
        toast.error(
          t("offline.download.empty", "Brak materiałów do pobrania na offline."),
        );
        return;
      }
      if (outcome.failed > 0) {
        toast.warning(
          t("offline.download.partial", "Pobrano część materiałów — sprawdź połączenie."),
        );
      } else {
        toast.success(
          t("offline.download.ready", "Materiały dostępne offline."),
        );
      }
    } catch {
      clearProgress(projectId);
      toast.error(
        t("offline.download.unavailable", "Tryb offline jest niedostępny na tym urządzeniu."),
      );
    }
  }, [group, projectId, clearProgress, queryClient, t]);

  const handleEvict = useCallback(async () => {
    await removeProjectFromOffline(projectId);
    toast.success(t("offline.download.removed", "Usunięto materiały offline."));
  }, [projectId, t]);

  // Offline storage needs a service worker — hide the control where unsupported.
  if (!isServiceWorkerSupported()) return null;

  if (surface === "band") {
    if (isPreview) return null;
    const total = progress?.total ?? 0;
    return (
      <BandOfflineControl
        isDownloading={isDownloading}
        progressLabel={total > 0 ? `${progress?.done ?? 0}/${total}` : null}
        isReady={isReady}
        isPartial={isPartial}
        onDownload={() => void handleDownload()}
      />
    );
  }

  // Inside a preview the three states below would report the MANAGER's own
  // offline store for this concert, keyed by project alone — "Dostępne offline"
  // on a screen that is supposed to be the singer's. So the affordance shows in
  // its resting shape and does nothing: the singer has it, this device is not
  // the one that gets to fill up with their materials.
  if (isPreview) {
    return (
      <span
        inert
        className={cn(
          "inline-flex items-center gap-1.5 rounded-lg border border-ethereal-marble bg-ethereal-alabaster px-2.5 py-1.5 text-ethereal-graphite shadow-glass-solid",
          INERT_SURFACE,
        )}
      >
        <CloudDownload size={13} className="text-ethereal-gold" aria-hidden="true" />
        <Eyebrow color="inherit">
          {t("offline.download.action", "Pobierz na offline")}
        </Eyebrow>
      </span>
    );
  }

  if (isDownloading) {
    const total = progress?.total ?? 0;
    const done = progress?.done ?? 0;
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-lg border border-ethereal-gold/40 bg-ethereal-gold/10 px-2.5 py-1.5 text-ethereal-gold"
        aria-live="polite"
      >
        <Loader2 size={13} className="animate-spin" aria-hidden="true" />
        <Eyebrow color="inherit" className="tabular-nums">
          {total > 0
            ? t("offline.download.progress", "Pobieranie {{done}}/{{total}}", { done, total })
            : t("offline.download.starting", "Pobieranie…")}
        </Eyebrow>
      </span>
    );
  }

  if (isReady || isPartial) {
    return (
      <div className="inline-flex items-center gap-1">
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5",
            isPartial
              ? "border-ethereal-incense/40 bg-ethereal-incense/10 text-ethereal-incense"
              : "border-ethereal-sage/40 bg-ethereal-sage/10 text-ethereal-sage",
          )}
        >
          {isPartial ? (
            <TriangleAlert size={13} aria-hidden="true" />
          ) : (
            <Check size={13} aria-hidden="true" />
          )}
          <Eyebrow color="inherit">
            {isPartial
              ? t("offline.download.partial_badge", "Częściowo offline")
              : t("offline.download.ready_badge", "Dostępne offline")}
          </Eyebrow>
        </span>
        {isPartial && (
          <button
            type="button"
            onClick={handleDownload}
            aria-label={t("offline.download.retry", "Pobierz ponownie")}
            className="rounded-lg border border-ethereal-marble bg-ethereal-alabaster p-1.5 text-ethereal-graphite shadow-glass-solid transition-all hover:text-ethereal-ink active:scale-95"
          >
            <RotateCw size={13} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          onClick={handleEvict}
          aria-label={t("offline.download.remove", "Usuń materiały offline")}
          className="rounded-lg border border-ethereal-marble bg-ethereal-alabaster p-1.5 text-ethereal-graphite shadow-glass-solid transition-all hover:text-ethereal-ink active:scale-95"
        >
          <Trash2 size={13} aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={handleDownload}
      className="inline-flex items-center gap-1.5 rounded-lg border border-ethereal-marble bg-ethereal-alabaster px-2.5 py-1.5 text-ethereal-graphite shadow-glass-solid transition-all hover:border-ethereal-gold/40 hover:text-ethereal-ink active:scale-95"
    >
      <CloudDownload size={13} className="text-ethereal-gold" aria-hidden="true" />
      <Eyebrow color="inherit">
        {t("offline.download.action", "Pobierz na offline")}
      </Eyebrow>
    </button>
  );
};
