/**
 * @file useProjectProgramme.ts
 * @description Program → Utwory's model and writes. A piece's place is what
 * it is: in a Mass or a wedding the moment of the rite it is sung at, a last
 * place for a piece with no moment yet, and in every programme the encores
 * after everything. The page stands in those places (`groups`), each in the
 * rite's order, and the stored order follows them: the server files every
 * write by place (`ProgrammeService`), so the book, the stand and the prints
 * read what the page shows.
 *
 * Every move writes the whole programme at once (`POST program-items/reorder/`)
 * and offers `Cofnij` in its toast, which restores the programme as it stood
 * before the run of moves the toast covers, moments and encores included. A
 * piece added at a moment lands at that moment's end.
 * @module features/projects/hooks/useProjectProgramme
 */

import { useCallback, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { arrayMove } from "@dnd-kit/sortable";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { getPiecePdfLinks, type PiecePdfLink } from "@/features/archive/constants/piecePdfs";
import { toastApiError } from "@/shared/api/errors";
import type { Piece, ProgramItem } from "@/shared/types";

import {
  projectKeys,
  useCreateProgramItem,
  useDeleteProgramItem,
  useSaveProgrammeOrder,
  useUpdateProgramItem,
} from "../api/project.queries";
import {
  useLiturgicalSlots,
  useProjectPiecesDictionary,
  useProjectProgram,
} from "../api/project.read.queries";
import type { LiturgicalSlotOption } from "../api/project.service";
import { isLiturgicalEventKind, type ProjectEventKind } from "../constants/projectDomain";
import { getComposerName } from "../lib/pieceLabels";
import type { ProgrammeOrderDTO } from "../types/project.dto";

/** A concert's pieces, which have no moment to stand in. */
export const MAIN_PLACE = "main";
/** A piece of an order of service with no moment yet: after the rite. */
export const UNPLACED_PLACE = "unplaced";
/** The encores, after everything in any programme. */
export const ENCORE_PLACE = "encore";

/** A slot code of the served vocabulary, or one of the three places above. */
export type ProgrammePlace = string;

export interface ProgrammeEntry {
  readonly id: string;
  readonly pieceId: string;
  readonly title: string;
  readonly composer: string | null;
  readonly voicing: string | null;
  readonly durationSeconds: number | null;
  /** The piece's number as the programme prints it; null for an encore, which prints `bis`. */
  readonly number: number | null;
  readonly place: ProgrammePlace;
  readonly item: ProgramItem;
  /** The editions it was published in, the one auto-selection binds first. */
  readonly editions: readonly PiecePdfLink[];
  /** The edition the programme sings from: the one pinned, else the auto-selection's. */
  readonly edition: PiecePdfLink | null;
}

export interface ProgrammeGroup {
  readonly key: ProgrammePlace;
  /** The moment's name, `Bez miejsca w liturgii` or `Na bis`; null for a concert's pieces. */
  readonly label: string | null;
  readonly entries: readonly ProgrammeEntry[];
}

type OrderRows = ProgrammeOrderDTO["order"];

export interface UseProjectProgrammeResult {
  readonly isLiturgical: boolean;
  readonly groups: readonly ProgrammeGroup[];
  readonly entries: readonly ProgrammeEntry[];
  readonly pieces: readonly Piece[];
  readonly totalSeconds: number;
  readonly untimedCount: number;
  /** The moments of this kind of event, in the rite's order (empty for a concert). */
  readonly moments: readonly LiturgicalSlotOption[];
  /** The kind's moments no piece stands at yet. */
  readonly emptyMoments: readonly LiturgicalSlotOption[];
  readonly placeLabel: (place: ProgrammePlace) => string;
  readonly moveWithin: (activeId: string, overId: string) => Promise<void>;
  readonly stepWithin: (entryId: string, delta: -1 | 1) => Promise<void>;
  /** Moves a piece to the end of another place: a moment, the encores, or back to the programme. */
  readonly moveTo: (entryId: string, place: ProgrammePlace) => Promise<void>;
  readonly add: (pieceId: string, place: ProgrammePlace) => Promise<void>;
  readonly remove: (entryId: string) => Promise<void>;
  readonly setEdition: (entry: ProgrammeEntry, editionId: string) => Promise<void>;
  /** The piece being added, for its row's busy state in the dialog. */
  readonly addingPieceId: string | null;
  readonly isSaving: boolean;
}

const slotOf = (place: ProgrammePlace): string =>
  place === MAIN_PLACE || place === UNPLACED_PLACE || place === ENCORE_PLACE ? "" : place;

export const useProjectProgramme = (
  projectId: string,
  eventKind: ProjectEventKind | undefined,
): UseProjectProgrammeResult => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const isLiturgical = isLiturgicalEventKind(eventKind);

  const { data: program } = useProjectProgram(projectId);
  const { data: pieces } = useProjectPiecesDictionary();
  const { data: vocabulary } = useLiturgicalSlots(isLiturgical);

  const createItem = useCreateProgramItem(projectId);
  const updateItem = useUpdateProgramItem(projectId);
  const deleteItem = useDeleteProgramItem(projectId);
  const saveOrder = useSaveProgrammeOrder(projectId);
  const [addingPieceId, setAddingPieceId] = useState<string | null>(null);

  // The vocabulary arrives in the rite's order, so its index is a moment's rank.
  const slotRank = useMemo(
    () => new Map((vocabulary?.slots ?? []).map((slot, index) => [slot.value, index])),
    [vocabulary],
  );
  const slotLabel = useMemo(
    () => new Map((vocabulary?.slots ?? []).map((slot) => [slot.value, slot.label])),
    [vocabulary],
  );

  const moments = useMemo<LiturgicalSlotOption[]>(() => {
    if (!isLiturgical || !vocabulary) return [];
    const ofKind = new Set(vocabulary.templates[eventKind ?? ""] ?? []);
    return vocabulary.slots.filter((slot) => ofKind.has(slot.value));
  }, [eventKind, isLiturgical, vocabulary]);

  const placeOf = useCallback(
    (item: ProgramItem): ProgrammePlace => {
      if (item.is_encore) return ENCORE_PLACE;
      if (!isLiturgical) return MAIN_PLACE;
      return item.liturgical_slot ? item.liturgical_slot : UNPLACED_PLACE;
    },
    [isLiturgical],
  );

  const rankOf = useCallback(
    (place: ProgrammePlace): number =>
      place === ENCORE_PLACE
        ? Number.MAX_SAFE_INTEGER
        : place === UNPLACED_PLACE
          ? Number.MAX_SAFE_INTEGER - 1
          : place === MAIN_PLACE
            ? 0
            : (slotRank.get(place) ?? Number.MAX_SAFE_INTEGER - 2),
    [slotRank],
  );

  const placeLabel = useCallback(
    (place: ProgrammePlace): string =>
      place === ENCORE_PLACE
        ? t("projects.program.groups.encore", "Na bis")
        : place === UNPLACED_PLACE
          ? t("projects.program.groups.unplaced", "Bez miejsca w liturgii")
          : (slotLabel.get(place) ?? place),
    [slotLabel, t],
  );

  const groups = useMemo<ProgrammeGroup[]>(() => {
    const pieceById = new Map(pieces.map((piece) => [String(piece.id), piece]));
    const byPlace = new Map<ProgrammePlace, ProgramItem[]>();
    for (const item of [...program].sort((a, b) => a.order - b.order)) {
      const place = placeOf(item);
      byPlace.set(place, [...(byPlace.get(place) ?? []), item]);
    }
    const places = [...byPlace.keys()].sort((a, b) => rankOf(a) - rankOf(b));

    let sung = 0;
    return places.map((place) => ({
      key: place,
      label: place === MAIN_PLACE ? null : placeLabel(place),
      entries: (byPlace.get(place) ?? []).map((item): ProgrammeEntry => {
        const pieceId = String(item.piece);
        const piece = pieceById.get(pieceId);
        const editions = piece ? getPiecePdfLinks(piece) : [];
        const pinned = item.score_edition ? editions.find((link) => link.id === item.score_edition) : undefined;
        if (!item.is_encore) sung += 1;
        return {
          id: String(item.id),
          pieceId,
          title: item.piece_title ?? piece?.title ?? "",
          composer: getComposerName(piece),
          voicing: piece?.voicing?.trim() || null,
          durationSeconds: piece?.estimated_duration || null,
          number: item.is_encore ? null : sung,
          place,
          item,
          editions,
          edition: pinned ?? editions[0] ?? null,
        };
      }),
    }));
  }, [program, pieces, placeOf, rankOf, placeLabel]);

  const entries = useMemo(() => groups.flatMap((group) => group.entries), [groups]);
  const usedPlaces = new Set(groups.map((group) => group.key));
  const emptyMoments = moments.filter((moment) => !usedPlaces.has(moment.value));
  const totalSeconds = entries.reduce((sum, entry) => sum + (entry.durationSeconds ?? 0), 0);
  const untimedCount = entries.filter((entry) => entry.durationSeconds === null).length;

  /** The programme as it stands, every row with its place, so an undo restores moments and encores too. */
  const rowsOf = (list: readonly ProgrammeEntry[]): OrderRows =>
    list.map((entry, index) => ({
      id: entry.id,
      order: index + 1,
      liturgical_slot: entry.item.liturgical_slot ?? "",
      is_encore: entry.item.is_encore,
    }));

  // The programme as it stood before the moves its toast still offers to
  // undo: a run of arrow presses is undone whole, not one step of it.
  const undoBase = useRef<OrderRows | null>(null);

  const write = async (rows: OrderRows, saved: string): Promise<void> => {
    const base = undoBase.current ?? rowsOf(entries);
    undoBase.current = base;
    try {
      await saveOrder.mutateAsync({ project: projectId, order: rows });
    } catch {
      // The mutation has already toasted and rolled the programme back.
      undoBase.current = null;
      return;
    }
    const forget = (): void => {
      undoBase.current = null;
    };
    toast.success(saved, {
      id: "programme-order",
      onDismiss: forget,
      onAutoClose: forget,
      action: {
        label: t("common.actions.undo", "Cofnij"),
        onClick: () => {
          forget();
          saveOrder.mutate({ project: projectId, order: base });
        },
      },
    });
  };

  const moveWithin = async (activeId: string, overId: string): Promise<void> => {
    const group = groups.find((candidate) => candidate.entries.some((entry) => entry.id === activeId));
    if (!group) return;
    const from = group.entries.findIndex((entry) => entry.id === activeId);
    const to = group.entries.findIndex((entry) => entry.id === overId);
    if (from === -1 || to === -1 || from === to) return;
    const moved = arrayMove([...group.entries], from, to);
    const list = groups.flatMap((candidate) => (candidate.key === group.key ? moved : candidate.entries));
    await write(
      list.map((entry, index) => ({ id: entry.id, order: index + 1 })),
      t("projects.program.order.saved", "Zapisano kolejność programu."),
    );
  };

  const stepWithin = async (entryId: string, delta: -1 | 1): Promise<void> => {
    const group = groups.find((candidate) => candidate.entries.some((entry) => entry.id === entryId));
    if (!group) return;
    const index = group.entries.findIndex((entry) => entry.id === entryId);
    const neighbour = group.entries[index + delta];
    if (!neighbour) return;
    await moveWithin(entryId, neighbour.id);
  };

  const moveTo = async (entryId: string, place: ProgrammePlace): Promise<void> => {
    const moving = entries.find((entry) => entry.id === entryId);
    if (!moving || moving.place === place) return;
    const kept = groups.map((group) => ({
      key: group.key,
      entries: group.entries.filter((entry) => entry.id !== entryId),
    }));
    const target = kept.find((group) => group.key === place);
    if (target) {
      target.entries.push(moving);
    } else {
      kept.push({ key: place, entries: [moving] });
    }
    const list = kept.sort((a, b) => rankOf(a.key) - rankOf(b.key)).flatMap((group) => group.entries);
    await write(
      list.map((entry, index) =>
        entry.id === entryId
          ? { id: entry.id, order: index + 1, liturgical_slot: slotOf(place), is_encore: place === ENCORE_PLACE }
          : { id: entry.id, order: index + 1 },
      ),
      t("projects.program.order.moved", "Przeniesiono: {{title}}.", { title: moving.title }),
    );
  };

  const add = async (pieceId: string, place: ProgrammePlace): Promise<void> => {
    if (entries.some((entry) => entry.pieceId === pieceId)) return;
    setAddingPieceId(pieceId);
    try {
      await createItem.mutateAsync({
        project: projectId,
        piece: pieceId,
        order: program.reduce((highest, item) => Math.max(highest, item.order), 0) + 1,
        is_encore: false,
        liturgical_slot: slotOf(place),
      });
    } catch {
      // The mutation has already toasted and rolled the programme back.
    } finally {
      setAddingPieceId(null);
    }
  };

  const remove = async (entryId: string): Promise<void> => {
    try {
      await deleteItem.mutateAsync(entryId);
    } catch {
      // The mutation has already toasted and rolled the programme back.
    }
  };

  /**
   * The edition reaches past the row: the seats the divisi offers and the
   * book's binding are resolved against it, so both read models are dropped.
   */
  const setEdition = async (entry: ProgrammeEntry, editionId: string): Promise<void> => {
    if (editionId === entry.edition?.id) return;
    try {
      await updateItem.mutateAsync({ id: entry.id, data: { score_edition: editionId || null } });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: projectKeys.pieceCastings.byProject(projectId) }),
        queryClient.invalidateQueries({ queryKey: projectKeys.scorePackage.byProject(projectId) }),
      ]);
    } catch (error) {
      toastApiError(error, t, {
        fallbackDescription: t("projects.program.toast.edition_error", "Nie udało się zmienić wydania."),
      });
    }
  };

  return {
    isLiturgical,
    groups,
    entries,
    pieces,
    totalSeconds,
    untimedCount,
    moments,
    emptyMoments,
    placeLabel,
    moveWithin,
    stepWithin,
    moveTo,
    add,
    remove,
    setEdition,
    addingPieceId,
    isSaving: saveOrder.isPending || createItem.isPending || deleteItem.isPending || updateItem.isPending,
  };
};
