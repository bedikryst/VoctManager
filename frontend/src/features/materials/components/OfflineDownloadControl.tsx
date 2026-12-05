/**
 * @file OfflineDownloadControl.tsx
 * @description Per-concert "download for offline practice" affordance. Pulls the
 * concert book, every voice track, every score and their markings down so the
 * chorister can rehearse on the train with no signal — the reliable counterpart
 * to passive streaming. In the songbook it is the project section's one act,
 * in words at its head's right: the download, its progress, then what is
 * stored with the way to remove it. On the score stand's top band it is one
 * icon (`surface="band"`).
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
import { Check, CloudDownload, Loader2, TriangleAlert } from "lucide-react";

import { Text } from "@/shared/ui/primitives/typography";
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
   * `page` for the songbook's project section; `band` for the score stand's top
   * band, one icon on the dark band that names its state in its label, so a
   * tablet takes the programme down before an evening without signal.
   */
  surface?: "page" | "band";
}

/** A word that acts, underlined, at reading size; 44 px tall under a finger. */
const WORD_ACT =
  "inline-flex min-h-11 items-center rounded-control text-sm text-ethereal-graphite underline decoration-ethereal-graphite/40 underline-offset-4 transition-colors hover:text-ethereal-ink hover:decoration-ethereal-ink focus-ring fine-pointer:min-h-0";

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

  // Inside a preview the states below would report the MANAGER's own offline
  // store for this concert, keyed by project alone ("Dostępne offline" on a
  // screen that is supposed to be the singer's). So the act shows in its
  // resting words and does nothing: the singer has it, this device is not the
  // one that gets to fill up with their materials.
  if (isPreview) {
    return (
      <Text as="span" size="base" color="graphite" inert className={INERT_SURFACE}>
        {t("offline.download.action", "Pobierz na offline")}
      </Text>
    );
  }

  if (isDownloading) {
    const total = progress?.total ?? 0;
    const done = progress?.done ?? 0;
    return (
      <Text as="span" size="base" color="graphite" aria-live="polite" className="inline-flex items-center gap-1.5 tabular-nums">
        <Loader2 size={14} className="animate-spin" aria-hidden="true" />
        {total > 0
          ? t("offline.download.progress", "Pobieranie {{done}}/{{total}}", { done, total })
          : t("offline.download.starting", "Pobieranie…")}
      </Text>
    );
  }

  if (isReady || isPartial) {
    return (
      <span className="inline-flex flex-wrap items-center gap-x-4">
        <Text
          as="span"
          size="base"
          color={isPartial ? "default" : "graphite"}
          weight={isPartial ? "medium" : undefined}
          className="inline-flex items-center gap-1.5"
        >
          {!isPartial && <Check size={14} aria-hidden="true" />}
          {isPartial
            ? t("offline.download.partial_badge", "Częściowo offline")
            : t("offline.download.ready_badge", "Dostępne offline")}
        </Text>
        {isPartial && (
          <button type="button" onClick={() => void handleDownload()} className={WORD_ACT}>
            {t("offline.download.retry", "Pobierz ponownie")}
          </button>
        )}
        <button
          type="button"
          onClick={() => void handleEvict()}
          aria-label={t("offline.download.remove", "Usuń materiały offline")}
          className={WORD_ACT}
        >
          {t("offline.download.remove_short", "Usuń")}
        </button>
      </span>
    );
  }

  return (
    <button type="button" onClick={() => void handleDownload()} className={WORD_ACT}>
      {t("offline.download.action", "Pobierz na offline")}
    </button>
  );
};
