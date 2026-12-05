/**
 * @file EditionUploadZone.tsx
 * @description Drag-and-drop multi-file upload zone for PDF scores, on the
 * Archive page's welcome state and in its upload drawer. Uploads carry no
 * piece: each becomes a new edition that the pipeline resolves into a piece.
 * The piece card adds an edition to its own piece through its own drop target.
 *
 * Server-side the ingestion Celery chain runs per upload. Once an upload
 * completes the row appears in the Archive list via the auto-polling pieces
 * query.
 *
 * The Latin pronunciation picked above the zone travels with every file
 * dropped after the pick. The analysis always writes German Latin, so any
 * other choice costs one extra recompute, and only for a Latin piece whose
 * guide this upload writes; the piece card's recompute covers the rest.
 *
 * Sending and each file's state live in `useEditionUploads`, which the piece
 * card's edition list shares with its own rows.
 * @module features/archive/components/EditionUploadZone
 */

import React, { useCallback, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Link } from "react-router-dom";
import {
  useDropzone,
  type FileRejection,
} from "react-dropzone";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  FileText,
  Sparkles,
  UploadCloud,
  X,
} from "lucide-react";

import { GlassCard } from "@/shared/ui/composites/GlassCard";
import { SectionHeader } from "@/shared/ui/composites/SectionHeader";
import { Button } from "@/shared/ui/primitives/Button";
import { Select } from "@/shared/ui/primitives/Select";
import { Caption, Heading, Text } from "@/shared/ui/primitives/typography";
import { cn } from "@/shared/lib/utils";
import { useHappenedHere } from "@/shared/lib/useHappenedHere";
import { ConductorHand } from "@/shared/ui/kinematics/ConductorHand";
import { INGESTION_STATUS, type LatinPronunciationCode } from "@/shared/types";

import { useLiveIngestion } from "../api/archive.queries";
import { formatIngestionCost } from "../constants/ingestionCost";
import {
  DEFAULT_LATIN_PRONUNCIATION,
  LATIN_SAMPLE_WORDS,
  getLatinPronunciationOptions,
  isLatinPronunciationCode,
} from "../constants/latinPronunciation";
import {
  isOverloadWait,
  liveAnalysisDetail,
  liveIngestionLabel,
} from "../constants/ingestionProgress";
import {
  SCORE_DROP_OPTIONS,
  formatFileSize,
  useEditionUploads,
  type PendingUpload,
} from "../hooks/useEditionUploads";

interface EditionUploadZoneProps {
  /** Compact variant for inside an existing card (no outer GlassCard / header). */
  readonly compact?: boolean;
}

export const EditionUploadZone = ({
  compact = false,
}: EditionUploadZoneProps): React.JSX.Element => {
  const { t } = useTranslation();
  const {
    uploads,
    add,
    reject,
    remove: removeRow,
    clearFinished,
    hasFinished,
    inFlightCount,
  } = useEditionUploads();
  const [latinSystem, setLatinSystem] = useState<LatinPronunciationCode>(
    DEFAULT_LATIN_PRONUNCIATION,
  );
  const latinOptions = getLatinPronunciationOptions(t);
  const latinSample = latinOptions.find((option) => option.value === latinSystem)?.sample;

  const onDrop = useCallback(
    (accepted: File[], rejections: FileRejection[]): void => {
      reject(rejections);
      add(accepted, latinSystem);
    },
    [add, reject, latinSystem],
  );

  const { getRootProps, getInputProps, isDragActive, isFocused } = useDropzone({
    ...SCORE_DROP_OPTIONS,
    onDrop,
  });

  const zoneTitle = isDragActive
    ? t("archive.upload.drop_active", "Upuść tutaj, by dodać do kolejki")
    : t("archive.upload.title", "Przeciągnij PDF-y partytur");

  const dropzone = (
    <>
      <div className="mb-4 space-y-1">
        <div className="flex flex-wrap items-end gap-x-3 gap-y-1">
          <div className="w-56">
            <Select
              size="sm"
              label={t("archive.upload.latin_system", "Wymowa łaciny")}
              value={latinSystem}
              onValueChange={(value) => {
                if (isLatinPronunciationCode(value)) setLatinSystem(value);
              }}
              options={latinOptions.map(({ value, label }) => ({ value, label }))}
            />
          </div>
          {latinSample ? (
            <Caption color="muted" className="pb-2">
              {`${LATIN_SAMPLE_WORDS} [${latinSample}]`}
            </Caption>
          ) : null}
        </div>
        <Caption color="muted" className="ml-1 block">
          {t(
            "archive.upload.latin_system_hint",
            "Dotyczy tylko utworów po łacinie. Wymowa inna niż niemiecka to jedno dodatkowe przeliczenie AI.",
          )}
        </Caption>
      </div>
      <div
        {...getRootProps({
          className: cn(
            "group/dropzone relative flex flex-col items-center justify-center gap-3 rounded-surface border-2 border-dashed px-6 py-12 text-center transition-all duration-300 cursor-pointer outline-none",
            isDragActive
              ? "border-ethereal-gold/70 bg-ethereal-gold/10 scale-[1.01]"
              : "border-hairline-strong hover:border-ethereal-gold/40 hover:bg-ethereal-parchment/30",
            isFocused &&
              "ring-2 ring-ethereal-gold/40 ring-offset-2 ring-offset-transparent",
            compact && "py-6",
          ),
          "aria-label": t(
            "archive.upload.dropzone_aria",
            "Strefa upuszczania PDF z partyturą",
          ),
        })}
      >
        <input {...getInputProps()} />
        <motion.div
          animate={{ y: isDragActive ? -4 : 0, scale: isDragActive ? 1.05 : 1 }}
          transition={{ type: "spring", stiffness: 320, damping: 22 }}
          className={cn(
            "flex h-14 w-14 items-center justify-center rounded-nested border transition-colors",
            isDragActive
              ? "border-ethereal-gold/60 bg-ethereal-gold/15 text-ethereal-gold"
              : "border-hairline-strong bg-ethereal-marble/70 text-ethereal-graphite group-hover/dropzone:text-ethereal-gold",
          )}
          aria-hidden="true"
        >
          <UploadCloud size={26} strokeWidth={1.6} />
        </motion.div>
        {compact ? (
          <Text weight="semibold" size="sm">
            {zoneTitle}
          </Text>
        ) : (
          <Heading as="h3" size="lg" weight="medium">
            {zoneTitle}
          </Heading>
        )}
        <Text color="muted" size="sm">
          {t(
            "archive.upload.subtitle",
            "lub kliknij, by wybrać. Obsługujemy wiele plików naraz · max 50 MB każdy",
          )}
        </Text>
      </div>

      <AnimatePresence initial={false}>
        {uploads.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            className="mt-6 flex flex-col gap-3"
          >
            <div className="flex items-baseline justify-between">
              <Caption color="muted">
                {inFlightCount > 0
                  ? t(
                      "archive.upload.in_flight",
                      "{{count}} w trakcie wysyłki",
                      { count: inFlightCount },
                    )
                  : t(
                      "archive.upload.done",
                      "Wszystkie wysyłki zakończone",
                    )}
              </Caption>
              {hasFinished && (
                <Button variant="ghost" size="sm" onClick={clearFinished}>
                  {t("archive.upload.clear_finished", "Wyczyść ukończone")}
                </Button>
              )}
            </div>
            <ul role="list" aria-live="polite" className="flex flex-col gap-2">
              {uploads.map((entry) => (
                <UploadRow
                  key={entry.localId}
                  entry={entry}
                  onRemove={removeRow}
                />
              ))}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );

  if (compact) return dropzone;

  return (
    <GlassCard variant="ethereal" padding="lg" isHoverable={false}>
      <SectionHeader
        title={t("archive.upload.section", "Upload partytur")}
      />
      {dropzone}
    </GlassCard>
  );
};

interface UploadRowProps {
  readonly entry: PendingUpload;
  readonly onRemove: (localId: string) => void;
}

type RowView =
  | "queued"
  | "uploading"
  | "upload_failed"
  | "ingesting"
  | "awaiting"
  | "ready"
  | "ingest_failed";

const UploadRow = ({ entry, onRemove }: UploadRowProps): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const { file, phase, progress, errorMessage, editionId } = entry;

  // Live ingestion over SSE the instant the PDF is accepted — the row shows the
  // real AI step (preparing → analyzing → resolving → … ), the running cost, and
  // the "service busy, retrying" state, all pushed from the server. The pieces
  // list won't surface this edition until it's resolved onto a Piece several
  // seconds in, so this is the only early signal.
  const live = useLiveIngestion(editionId ?? null);
  const ingStatus = live?.ingestion_status;
  const overloaded = isOverloadWait(live?.ingestion_progress);
  const liveCost = formatIngestionCost(live?.ingestion_cost_cents_lifetime, i18n.language);

  const view: RowView =
    phase === "queued" || phase === "held"
      ? "queued"
      : phase === "uploading"
        ? "uploading"
        : phase === "failed"
          ? "upload_failed"
          : ingStatus === INGESTION_STATUS.FAILED
            ? "ingest_failed"
            : ingStatus === INGESTION_STATUS.READY
              ? "ready"
              : ingStatus === INGESTION_STATUS.AWAITING
                ? "awaiting"
                : "ingesting"; // HTTP upload done, pipeline still running

  const isErr = view === "upload_failed" || view === "ingest_failed";
  const isWorking = view === "ingesting" || view === "uploading";
  // A run that finished while this row was watched gets the cut-off before its result; one found
  // finished on arrival shows the result at once.
  const finishedHere = useHappenedHere(view === "awaiting" || view === "ready");
  const [cutOff, setCutOff] = useState(false);
  const releasing = finishedHere && !cutOff;
  const toneView: RowView = releasing ? "ingesting" : view;

  const avatarTone = isErr
    ? "border-ethereal-crimson/50 bg-ethereal-crimson/10 text-ethereal-crimson"
    : toneView === "ready"
      ? "border-ethereal-sage/50 bg-ethereal-sage/15 text-ethereal-sage"
      : toneView === "awaiting"
        ? "border-ethereal-gold/50 bg-ethereal-gold/15 text-ethereal-gold"
        : overloaded
          ? "border-ethereal-gold/50 bg-ethereal-gold/10 text-ethereal-gold"
          : toneView === "ingesting"
            ? "border-ethereal-amethyst/40 bg-ethereal-amethyst/10 text-ethereal-amethyst"
            : "border-hairline-strong bg-ethereal-marble/80 text-ethereal-graphite";

  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98 }}
      transition={{ duration: 0.18 }}
      className="flex items-center gap-3 rounded-nested border border-hairline bg-ethereal-alabaster/70 px-4 py-3"
    >
      <span
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-control border",
          avatarTone,
        )}
        aria-hidden="true"
      >
        {isErr ? (
          <CircleAlert size={16} strokeWidth={2} />
        ) : isWorking || releasing ? (
          // One element through work and its ending, so the hand that cuts off is the one
          // that was beating.
          <ConductorHand
            kind={releasing ? "done" : overloaded ? "held" : "work"}
            size="inline"
            onCutOff={() => setCutOff(true)}
          />
        ) : view === "ready" ? (
          <CheckCircle2 size={16} strokeWidth={2} />
        ) : view === "awaiting" ? (
          <Sparkles size={16} strokeWidth={2} />
        ) : (
          <FileText size={16} strokeWidth={1.8} />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <Text size="sm" weight="semibold" truncate className="block">
          {file.name}
        </Text>
        <div className="mt-1 flex items-center gap-3">
          <Caption color="muted">{formatFileSize(file.size)}</Caption>
          {view === "uploading" && <Caption color="muted">{progress}%</Caption>}
          {view === "ingesting" && (
            <Caption color={overloaded ? "default" : "muted"}>
              {(!overloaded && liveAnalysisDetail(t, live?.live_preview)) ||
                liveIngestionLabel(
                  t,
                  ingStatus ?? INGESTION_STATUS.PENDING,
                  live?.ingestion_progress,
                )}
            </Caption>
          )}
          {view === "ingesting" && liveCost && (
            <Caption color="muted">{liveCost}</Caption>
          )}
          {view === "awaiting" && (
            <Caption color="muted">
              {t("archive.upload.row_awaiting_short", "AI zakończył pracę")}
            </Caption>
          )}
          {view === "ready" && (
            <Caption color="muted">
              {t("archive.upload.row_ready", "Zatwierdzone")}
            </Caption>
          )}
          {view === "upload_failed" && (
            <Caption color="crimson">
              {errorMessage ?? t("archive.upload.row_failed", "Błąd wysyłki")}
            </Caption>
          )}
          {view === "ingest_failed" && (
            <Caption color="crimson">
              {live?.ingestion_error ||
                t(
                  "archive.upload.row_ingest_failed",
                  "Przetwarzanie nie powiodło się",
                )}
            </Caption>
          )}
        </div>
        {(view === "uploading" || view === "queued") && (
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
            className="mt-2 h-1 w-full overflow-hidden rounded-full bg-hairline-strong"
          >
            <motion.div
              className="h-full bg-ethereal-gold/70"
              initial={false}
              animate={{ width: `${progress}%` }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            />
          </div>
        )}
      </div>
      {view === "awaiting" && live?.piece_id && (
        <Button
          asChild
          variant="outline"
          size="sm"
          rightIcon={<ArrowRight size={13} aria-hidden="true" />}
          className="shrink-0"
        >
          <Link to={`/panel/archive-management/${live.piece_id}`}>
            {t("archive.upload.row_review_cta", "Sprawdź i zatwierdź")}
          </Link>
        </Button>
      )}
      {(phase === "succeeded" || phase === "failed") && (
        <Button
          variant="icon"
          size="icon"
          onClick={() => onRemove(entry.localId)}
          aria-label={t(
            "archive.upload.row_remove_aria",
            "Usuń {{name}} z listy",
            { name: file.name },
          )}
          className="h-8 w-8"
        >
          <X size={14} aria-hidden="true" />
        </Button>
      )}
    </motion.li>
  );
};
