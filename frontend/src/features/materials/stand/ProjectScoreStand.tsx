/**
 * @file ProjectScoreStand.tsx
 * @description A project's score stand: the place where the programme is read
 * and written on, at its own address (`projectScorePath`, `nuty`), laid over
 * the project's first page by both project layouts. Back closes it, a reload
 * reopens it where it was, and with no piece in its address it opens where the
 * reader last stopped on this device (`standResume`).
 *
 * It walks the programme, always. A book the app built is read whole, with the
 * pencil in it (`ProjectScoreBook`). Without one the stand holds one edition at
 * a time, each piece's main edition in programme order, with the same
 * `Program` tab, the same `2 · Tytuł` in its bar and the pencil following the
 * piece; a hand-uploaded book is one more entry of that programme and opens as
 * a file, without the pencil. Either way `[` `]` turn the pieces, and the
 * arrows, PageUp and Space turn the pages.
 *
 * Whoever writes for others on the project (a manager, the podium, a leader
 * under a grant) finds it ready to write: the tools out, the last one in hand,
 * the layer as they left it on this project, and `Powiadom chór` for whoever
 * may tell the choir. Its top band carries the programme's offline download.
 * @module features/materials/stand/ProjectScoreStand
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { useAuth } from "@/app/providers/AuthProvider";
import { isManager } from "@/shared/auth/rbac";
import { RECONCILING_REFETCH } from "@/shared/api/queryPolicy";
import { pieceTurnOfKey } from "@/shared/lib/navigation/pageTurn";
import type { PdfContentsEntry } from "@/shared/ui/composites/PdfViewer";
import { ScoreStandModal, scoreStandAccessFor } from "@/features/annotations";
import { getPiecePdfLinks, type PiecePdfLink } from "@/features/archive/constants/piecePdfs";
import { ProjectScoreBook, type BookPlace } from "@/features/projects/components/ProjectScoreBook";
import { projectKeys } from "@/features/projects/api/project.query-keys";
import { ProjectService } from "@/features/projects/api/project.service";
import { isClosedProjectStatus } from "@/features/projects/constants/projectDomain";
import { isMappedBook } from "@/features/projects/lib/scoreBookOpening";

import { useMaterialsData } from "../hooks/useMaterialsData";
import { MaterialsService } from "../api/materials.service";
import { RehearsalSection } from "../player/RehearsalSection";
import { OfflineDownloadControl } from "../components/OfflineDownloadControl";
import { STAND_PAGE_PARAM, STAND_PIECE_PARAM } from "../lib/materialsViews";
import type { MaterialsProgramItem } from "../types/materials.dto";
import { readStandPlace, writeStandPlace } from "./standResume";

/**
 * The hand-uploaded book, as the address names it among the pieces. A piece id
 * is a UUID, so the word never meets one.
 */
const BOOK_FILE = "ksiazka";

const scoreOf = (item: MaterialsProgramItem): PiecePdfLink | null =>
  getPiecePdfLinks({ editions: item.piece.editions })[0] ?? null;

const pdfFileName = (label: string): string => (label.toLowerCase().endsWith(".pdf") ? label : `${label}.pdf`);

/** Where the stand stands, as its address says it. */
interface StandAddress {
  readonly pieceId: string | null;
  readonly page: number;
}

interface ProjectScoreStandProps {
  readonly projectId: string;
  /** The address is the stand's; closed, it keeps its last place for the exit. */
  readonly isOpen: boolean;
  /** Where closing leads when the stand is where the visit began. */
  readonly firstPagePath: string;
}

export const ProjectScoreStand = ({
  projectId,
  isOpen,
  firstPagePath,
}: ProjectScoreStandProps): React.JSX.Element | null => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const manager = isManager(user);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { isLoading, filteredGroups } = useMaterialsData("", !!user);
  const group = filteredGroups.find((candidate) => candidate.project.id === projectId) ?? null;
  const hasBook = Boolean(group?.project.has_score_pdf);

  const map = useQuery({
    queryKey: projectKeys.scorePackage.map(projectId),
    queryFn: () => ProjectService.getScoreMap(projectId),
    enabled: hasBook && isOpen,
    ...RECONCILING_REFETCH,
  });
  // Unreadable or parked for the network, the map leaves the stand on the
  // editions, which the offline download holds as well.
  const mapSettled = !hasBook || map.data !== undefined || map.isError || map.fetchStatus === "paused";
  const mapped = map.data !== undefined && isMappedBook(map.data);
  const stamp = map.data?.stamp ?? "";

  // The address while open; once closed, the last one, so the stand leaves
  // showing what it showed rather than turning to the first piece on its way out.
  const requested: StandAddress = {
    pieceId: params.get(STAND_PIECE_PARAM),
    page: Math.max(1, Math.trunc(Number(params.get(STAND_PAGE_PARAM))) || 1),
  };
  const [held, setHeld] = useState<StandAddress | null>(null);
  if (isOpen && (!held || held.pieceId !== requested.pieceId || held.page !== requested.page)) setHeld(requested);
  const address = isOpen ? requested : held;
  // The viewer reports the same page more than once (a resize, a fit): the
  // address is written only when the place moves.
  const addressRef = useRef(address);
  useEffect(() => {
    addressRef.current = address;
  });

  const programme = useMemo(
    () => (group ? [...group.program].sort((a, b) => a.order - b.order) : []),
    [group],
  );
  const scored = useMemo(() => programme.filter((item) => scoreOf(item) !== null), [programme]);

  /** The place on the stand, written to the address (replacing it) and kept on the device. */
  const goTo = useCallback(
    (pieceId: string, page: number) => {
      const current = addressRef.current;
      if (current?.pieceId === pieceId && current.page === page) return;
      if (pieceId !== BOOK_FILE) writeStandPlace(projectId, { pieceId, page });
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          next.set(STAND_PIECE_PARAM, pieceId);
          if (page > 1) next.set(STAND_PAGE_PARAM, String(page));
          else next.delete(STAND_PAGE_PARAM);
          return next;
        },
        { replace: true, preventScrollReset: true },
      );
    },
    [projectId, setParams],
  );

  // An address with no piece opens where the reader last stopped here, or at
  // the first piece that has a score.
  useEffect(() => {
    if (!isOpen || !group || requested.pieceId) return;
    const stored = readStandPlace(projectId);
    const known = stored && programme.some((item) => item.piece.id === stored.pieceId) ? stored : null;
    const pieceId = known?.pieceId ?? scored[0]?.piece.id ?? programme[0]?.piece.id;
    if (pieceId) goTo(pieceId, known?.page ?? 1);
  }, [goTo, group, isOpen, programme, projectId, requested.pieceId, scored]);

  const close = useCallback(() => {
    const index = (window.history.state as { readonly idx?: number } | null)?.idx ?? 0;
    if (index > 0) navigate(-1);
    else navigate(firstPagePath, { replace: true });
  }, [firstPagePath, navigate]);

  const isBookFile = !mapped && hasBook && address?.pieceId === BOOK_FILE;
  const current =
    programme.find((item) => item.piece.id === address?.pieceId && scoreOf(item) !== null) ?? scored[0] ?? null;
  const score = current ? scoreOf(current) : null;

  const openPiece = useCallback((pieceId: string) => goTo(pieceId, 1), [goTo]);
  const claimKey = useCallback(
    (event: KeyboardEvent): boolean => {
      const turn = pieceTurnOfKey(event);
      if (turn === null) return false;
      const at = isBookFile ? -1 : scored.findIndex((item) => item.piece.id === current?.piece.id);
      const target = turn === 1 ? scored[at + 1] : at > 0 ? scored[at - 1] : undefined;
      if (target) openPiece(target.piece.id);
      return true;
    },
    [current, isBookFile, openPiece, scored],
  );

  const contents = useMemo<PdfContentsEntry[]>(() => {
    const entries = programme.map((item): PdfContentsEntry => {
      const hasScore = scoreOf(item) !== null;
      return {
        key: item.piece.id,
        // An encore is numbered `bis`, as the programme's index numbers it; the
        // programme files encores last, so the main pieces count 1..n.
        number: item.is_encore ? t("projects.index.encore", "bis") : String(item.order),
        title: item.piece.title,
        detail: item.piece.composer?.full_name || undefined,
        page: null,
        open: hasScore ? () => openPiece(item.piece.id) : undefined,
        current: !isBookFile && item.piece.id === current?.piece.id,
        note: hasScore ? undefined : t("score_stand.no_score", "bez nut"),
      };
    });
    if (!hasBook || mapped) return entries;
    return [
      ...entries,
      {
        key: BOOK_FILE,
        title: t("score_book.title", "Książka nutowa"),
        detail: t("score_stand.book_file", "wgrany plik, bez adnotacji"),
        page: null,
        open: () => openPiece(BOOK_FILE),
        current: isBookFile,
      },
    ];
  }, [current, hasBook, isBookFile, mapped, openPiece, programme, t]);

  if (!isOpen && !held) return null;
  if (isLoading || !mapSettled) return null;
  if (!group || isClosedProjectStatus(group.project.status) || (scored.length === 0 && !mapped && !hasBook)) {
    return isOpen ? <Navigate to={firstPagePath} replace /> : null;
  }

  // "Powiadom chór" is the conductor's: a manager, or the podium of this one
  // project. A closed project never reaches here.
  const canNotifyChoir = manager || group.isConducting;
  const headSlot = <OfflineDownloadControl group={group} surface="band" />;
  const pitchesOf = (item: MaterialsProgramItem): React.ReactNode => (
    <RehearsalSection piece={item.piece} projectId={projectId} canEditPitches={manager} />
  );

  if (mapped) {
    // The book is one stand over the whole programme, so a leader's layer is
    // armed only when every piece in it is theirs to write there: a pill the
    // server would refuse on half the pages reads as the app losing marks.
    const access = scoreStandAccessFor({
      isManager: manager,
      mayMarkForChoir: programme.length > 0 && programme.every((item) => item.piece.may_mark_for_choir),
      mayMarkWithConductor:
        programme.length > 0 && programme.every((item) => item.piece.may_mark_with_conductor === true),
    });
    const openingItem = programme.find((item) => item.piece.id === address?.pieceId);
    const opening: BookPlace | null = openingItem ? { order: openingItem.order, page: address?.page ?? 1 } : null;
    return (
      <ProjectScoreBook
        projectId={projectId}
        projectTitle={group.project.title}
        isOpen={isOpen}
        {...access}
        canNotifyChoir={canNotifyChoir}
        pieceSection={(order) => {
          const item = programme.find((entry) => entry.order === order);
          return item ? pitchesOf(item) : null;
        }}
        opening={opening}
        onPlace={({ order, page }) => {
          const item = programme.find((entry) => entry.order === order);
          if (item && isOpen) goTo(item.piece.id, page);
        }}
        openReady={access.mode !== "personal"}
        layerScope={projectId}
        headSlot={headSlot}
        onClose={close}
      />
    );
  }

  const access = scoreStandAccessFor({
    isManager: manager,
    mayMarkForChoir: !isBookFile && Boolean(current?.piece.may_mark_for_choir),
    mayMarkWithConductor: !isBookFile && current?.piece.may_mark_with_conductor === true,
  });
  const fileTitle = t("score_book.title", "Książka nutowa");

  return (
    <ScoreStandModal
      isOpen={isOpen}
      editionId={isBookFile ? null : (score?.id ?? null)}
      docKey={isBookFile ? `score-book-file-${projectId}-${stamp}` : score?.id}
      fetchBlob={
        isBookFile
          ? () => ProjectService.fetchScorePdfBlob(projectId, [], stamp)
          : score
            ? () => MaterialsService.fetchScoreEditionBlob(score.id)
            : null
      }
      initialPage={address?.page ?? 1}
      title={isBookFile ? fileTitle : (current?.piece.title ?? fileTitle)}
      subtitle={isBookFile ? group.project.title : score?.label}
      fileName={
        isBookFile
          ? `Score_${group.project.title.replace(/\s+/g, "_")}.pdf`
          : score
            ? pdfFileName(score.label)
            : undefined
      }
      canExport={isBookFile ? true : (score?.canExport ?? true)}
      preferredFit={!isBookFile && score?.wholePage ? "page" : undefined}
      {...access}
      notifyProjectId={canNotifyChoir ? projectId : null}
      openReady={access.mode !== "personal"}
      layerScope={projectId}
      contents={contents}
      contentsTitle={t("score_book.programme", "Program koncertu")}
      mainTabLabel={t("score_book.programme_tab", "Program")}
      describePage={() => (isBookFile || !current ? null : `${current.order} · ${current.piece.title}`)}
      claimKey={claimKey}
      onPageChange={(page) => {
        if (isOpen) goTo(isBookFile ? BOOK_FILE : (current?.piece.id ?? BOOK_FILE), page);
      }}
      headSlot={headSlot}
      sheetSection={!isBookFile && current ? pitchesOf(current) : undefined}
      onClose={close}
    />
  );
};
