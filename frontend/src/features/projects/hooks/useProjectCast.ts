/**
 * @file useProjectCast.ts
 * @description Obsada's reading of the cast and its writes.
 * The cast is derived from the PARTICIPATIONS, not from the roster dictionary:
 * a participation whose artist record has since been archived still belongs to
 * this project, and resolving the list through the dictionary would drop
 * those rows while every figure kept counting them.
 *
 * The cast stands in the canon's four sections (`.ai/04` § Inside the sheet):
 * mezzos and the countertenor with the altos, baritones with the basses, read
 * through `getVoiceSection` of the section the cast order seats them in
 * (`sectionOf`, so a declared seat answers first). Inside a section the cast
 * order runs in RUNS, one per `sectionOf` value: the unseated mezzos are a
 * run of their own at the head of the altos, as `backend/roster/cast_order.py`
 * ranks them, and an arrangement sorts within its run. The players, the
 * conductor and anyone without a voice stand outside the sections.
 *
 * The pool is the other half: active roster members without a participation.
 * Each cast row also says whether the app can reach that member at all, read
 * from the manager-only account fields of the roster dictionary, never from
 * the project payload, which choristers see too. Every count reads the
 * invitation through `castStanding`, so no two figures disagree.
 * @module features/projects/hooks/useProjectCast
 */

import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { arrayMove } from "@dnd-kit/sortable";
import { toast } from "sonner";

import { toastApiError } from "@/shared/api/errors";
import type { Artist, Participation, ParticipationStatus, VoiceLine, VoiceType } from "@/shared/types";
import type { SelectOption } from "@/shared/ui/primitives/Select";
import {
  getVoiceSection,
  sectionPresentationOf,
  VOICE_SECTIONS,
  type SectionKey,
} from "@/features/artists/constants/voiceSections";
import { outOfReachReason, type OutOfReachReason } from "@/features/artists/lib/accountState";

import {
  useCreateParticipation,
  useDeleteParticipation,
  useProjectArtistsDictionary,
  useProjectParticipations,
  useProjectVoiceLinesDictionary,
  useSaveCastOrder,
  useUpdateParticipation,
} from "../api/project.queries";
import { LINE_UP_SEATS } from "../lib/autoCast";
import { byCastOrder } from "../lib/castOrder";
import {
  castStandingOf,
  standingFigures,
  tallyStanding,
  type StandingFigures,
  type StandingTally,
} from "../lib/castStanding";
import { sectionOf, voiceTypeRank } from "../lib/voiceFamilies";
import type { CastOrderDTO, ParticipationUpdateDTO } from "../types/project.dto";

/** The section a row stands under: one of the canon's four, or outside them. */
export type CastGroupKey = SectionKey | "outside";

/** What a row says about a person, wherever the record came from. */
interface PersonFacts {
  readonly displayName: string;
  readonly voiceType: VoiceType | null;
  /** Localised voice type ("Mezzosopran"); empty when the roster record is gone. */
  readonly voiceLabel: string;
  /** What a player plays ("Organy"); null for everyone who sings. */
  readonly instrument: string | null;
  readonly group: CastGroupKey;
}

export interface PoolEntry extends PersonFacts {
  readonly artist: Artist;
}

export interface CastEntry extends PersonFacts {
  readonly participationId: string;
  readonly artistId: string;
  /** The roster record behind the seat; null when it is gone (the name is then a fallback). */
  readonly artist: Artist | null;
  readonly status: ParticipationStatus;
  /** The run the cast order seats them in (`sectionOf`), named by its voice type; "?" without a voice. */
  readonly run: string;
  /** Their seat in this concert's line-up; `""` = none, read by the divisi fill as "from their voice type". */
  readonly seat: VoiceLine | "";
  readonly isSectionLeader: boolean;
  /** Where the conductor put them in their run; `null` until the run is arranged. */
  readonly sectionRank: number | null;
  /** Comes straight to the venue instead of travelling with the group. */
  readonly joinsOnSite: boolean;
  /** Why nothing the app sends reaches them; null when it does, or when it is unknown. */
  readonly outOfReach: OutOfReachReason | null;
}

/** One run of the cast order, whole: what an arrangement renumbers. */
export interface CastRun {
  readonly key: string;
  readonly entries: readonly CastEntry[];
}

export interface CastGroup {
  readonly key: CastGroupKey;
  readonly runs: readonly CastRun[];
}

/**
 * One section of the choir system. `figures` never counts a decline. `poolCount`
 * makes a zero actionable rather than a verdict: nobody cast and candidates in
 * the roster is a hole; nobody cast and nobody available is an ensemble
 * without that voice.
 */
export interface CastSystemSection {
  readonly key: SectionKey;
  readonly figures: StandingFigures;
  /** Seats not declined, confirmed or not: what the bar's length counts. */
  readonly engagedCount: number;
  readonly poolCount: number;
}

export interface UseProjectCastResult {
  /** The whole cast in its order, by section and run. */
  readonly groups: readonly CastGroup[];
  readonly tally: StandingTally;
  readonly system: readonly CastSystemSection[];
  /** Active roster members not in the cast, in score order. */
  readonly pool: readonly PoolEntry[];
  /** Cast members the app cannot reach, declines excluded: they are not singing. */
  readonly outOfReach: readonly CastEntry[];
  /** A trip's two groups, declines excluded. */
  readonly travellingCount: number;
  readonly onSiteCount: number;
  /** The line-up's vocabulary, in score order, for the seat picker. */
  readonly seatOptions: readonly SelectOption[];
  /** A seat's name ("Alt 1"), as the voice lines dictionary gives it. */
  readonly seatLabelOf: (seat: VoiceLine | "") => string | null;
  readonly setSeat: (participationId: string, seat: VoiceLine | "") => Promise<void>;
  /** Not exclusive per section: two marks read as what was recorded, never a dead end mid-edit. */
  readonly setSectionLeader: (participationId: string, isSectionLeader: boolean) => Promise<void>;
  readonly setJoinsOnSite: (participationId: string, joinsOnSite: boolean) => Promise<void>;
  /**
   * Moves one singer within their run and writes the whole run at once, then
   * offers `Cofnij` in a toast, which restores the run as it stood before the
   * moves that toast covers. Both ids belong to one run, since a drag sorts
   * within its run and an arrow steps to a neighbour in it.
   */
  readonly moveInRun: (activeParticipationId: string, overParticipationId: string) => Promise<void>;
  /** Asks a member: a new seat, or a declined one asked again. */
  readonly addToCast: (artistId: string) => Promise<void>;
  readonly removeFromCast: (artistId: string, participationId: string) => Promise<void>;
  /** The member a write is in flight for. */
  readonly processingId: string | null;
  /** Any write is in flight: what the autosave pill reports. */
  readonly isSaving: boolean;
}

const EMPTY_ARTISTS: Artist[] = [];
const EMPTY_PARTICIPATIONS: Participation[] = [];

const groupOf = (run: VoiceType | null): CastGroupKey => getVoiceSection(run) ?? "outside";

/** Score order (the voice inside its section, the mezzos above the altos), then surname. */
const byVoiceThenName = (left: PoolEntry, right: PoolEntry): number => {
  const voiceDelta = voiceTypeRank(left.voiceType) - voiceTypeRank(right.voiceType);
  if (voiceDelta !== 0) return voiceDelta;
  return left.displayName.localeCompare(right.displayName, "pl");
};

/**
 * @param answersShown - The project is published, so an invitation is a
 *   question awaiting an answer rather than a name on a draft.
 */
export const useProjectCast = (projectId: string, answersShown: boolean): UseProjectCastResult => {
  const { t } = useTranslation();

  // The rows carry each singer's range proposal, and those arrive daily, so
  // opening the page refetches the roster behind the cached paint.
  const artistsQuery = useProjectArtistsDictionary(true, { reconcile: true });
  const participationsQuery = useProjectParticipations(projectId);
  const voiceLinesQuery = useProjectVoiceLinesDictionary();
  const artists = artistsQuery.data ?? EMPTY_ARTISTS;
  const participations = participationsQuery.data ?? EMPTY_PARTICIPATIONS;

  const createParticipation = useCreateParticipation(projectId);
  const updateParticipation = useUpdateParticipation(projectId);
  const deleteParticipation = useDeleteParticipation(projectId);
  const saveCastOrder = useSaveCastOrder(projectId);

  const [processingId, setProcessingId] = useState<string | null>(null);

  const artistById = useMemo(() => new Map(artists.map((artist) => [String(artist.id), artist])), [artists]);

  const cast = useMemo<CastEntry[]>(() => {
    const unknownName = t("projects.cast.card.unknown", "Nieznany uczestnik");
    return participations
      .map((participation) => {
        const artist = artistById.get(String(participation.artist)) ?? null;
        const voiceType = artist?.voice_type ?? null;
        const run = sectionOf(voiceType, participation.default_voice_line || null);
        return {
          participationId: String(participation.id),
          artistId: String(participation.artist),
          artist,
          displayName: artist
            ? `${artist.first_name} ${artist.last_name}`.trim()
            : participation.artist_name?.trim() || unknownName,
          voiceType,
          voiceLabel: voiceType
            ? t(`dashboard.layout.roles.${voiceType}`, artist?.voice_type_display ?? voiceType)
            : (participation.artist_voice_type_display ?? ""),
          instrument: artist?.instrument || null,
          group: groupOf(run),
          run: run ?? "?",
          status: participation.status,
          seat: participation.default_voice_line ?? "",
          isSectionLeader: participation.is_section_leader ?? false,
          sectionRank: participation.section_rank ?? null,
          joinsOnSite: participation.joins_on_site === true,
          outOfReach: artist ? outOfReachReason(artist) : null,
        };
      })
      .sort(byCastOrder);
  }, [artistById, participations, t]);

  // `byCastOrder` sorts by run first, so a walk over the sorted cast meets
  // each run once and each section's runs together.
  const groups = useMemo<CastGroup[]>(() => {
    const built: { key: CastGroupKey; runs: { key: string; entries: CastEntry[] }[] }[] = [];
    for (const entry of cast) {
      let group = built.find((candidate) => candidate.key === entry.group);
      if (!group) {
        group = { key: entry.group, runs: [] };
        built.push(group);
      }
      const run = group.runs.find((candidate) => candidate.key === entry.run);
      if (run) run.entries.push(entry);
      else group.runs.push({ key: entry.run, entries: [entry] });
    }
    return built;
  }, [cast]);

  const assignedIds = useMemo(() => new Set(cast.map((entry) => entry.artistId)), [cast]);

  const pool = useMemo<PoolEntry[]>(
    () =>
      artists
        .filter((artist) => artist.is_active !== false && !assignedIds.has(String(artist.id)))
        .map((artist) => ({
          artist,
          displayName: `${artist.first_name} ${artist.last_name}`.trim(),
          voiceType: artist.voice_type,
          voiceLabel: t(`dashboard.layout.roles.${artist.voice_type}`, artist.voice_type_display ?? artist.voice_type),
          instrument: artist.instrument || null,
          group: groupOf(sectionOf(artist.voice_type, null)),
        }))
        .sort(byVoiceThenName),
    [artists, assignedIds, t],
  );

  const system = useMemo<CastSystemSection[]>(
    () =>
      VOICE_SECTIONS.map(({ key }) => {
        const tally = tallyStanding(cast.filter((entry) => entry.group === key));
        return {
          key,
          figures: standingFigures(tally, answersShown),
          engagedCount: tally.confirmed + tally.awaiting,
          poolCount: pool.filter((entry) => entry.group === key).length,
        };
      }),
    [cast, pool, answersShown],
  );

  const seatLabels = useMemo(
    () => new Map(voiceLinesQuery.data.map((line) => [String(line.value), line.label])),
    [voiceLinesQuery.data],
  );

  /**
   * The picker names the vocabulary a seat is chosen FROM, so its entries keep
   * their index ("Sopran 1") even when the concert sings one line of that
   * family. Collapsing belongs where a part is read, not where it is picked.
   */
  const seatOptions = useMemo<SelectOption[]>(
    () =>
      LINE_UP_SEATS.flatMap((code) => {
        const label = seatLabels.get(code);
        return label ? [{ value: code, label }] : [];
      }),
    [seatLabels],
  );

  const toastWriteError = (error: unknown): void => {
    toastApiError(error, t, {
      fallbackDescription: t("common.errors.database_error", "Wystąpił problem z połączeniem z bazą danych."),
    });
  };

  const patchSeat = async (participationId: string, data: ParticipationUpdateDTO): Promise<void> => {
    try {
      await updateParticipation.mutateAsync({ id: participationId, data });
    } catch (error) {
      toastWriteError(error);
    }
  };

  // The order a run had before the moves its toast still offers to undo: a
  // run of arrow presses is undone whole, not one step of it.
  const undoBase = useRef<{ readonly runKey: string; readonly order: CastOrderDTO["order"] } | null>(null);

  const moveInRun = async (activeParticipationId: string, overParticipationId: string): Promise<void> => {
    const group = groups.find((candidate) =>
      candidate.runs.some((run) => run.entries.some((entry) => entry.participationId === activeParticipationId)),
    );
    const run = group?.runs.find((candidate) =>
      candidate.entries.some((entry) => entry.participationId === activeParticipationId),
    );
    if (!group || !run) return;
    const from = run.entries.findIndex((entry) => entry.participationId === activeParticipationId);
    const to = run.entries.findIndex((entry) => entry.participationId === overParticipationId);
    if (from === -1 || to === -1 || from === to) return;

    // The whole run goes up, densely renumbered from the top: a run described
    // by a mix of old and new numbers would say nothing about which is which.
    const ranked = (entries: readonly CastEntry[]): CastOrderDTO["order"] =>
      entries.map((entry, index) => ({ participation: entry.participationId, section_rank: index }));
    const runKey = `${group.key}:${run.key}`;
    const base = undoBase.current?.runKey === runKey ? undoBase.current.order : ranked(run.entries);
    undoBase.current = { runKey, order: base };
    try {
      await saveCastOrder.mutateAsync({ project: projectId, order: ranked(arrayMove([...run.entries], from, to)) });
    } catch {
      // The mutation has already toasted and rolled the run back.
      undoBase.current = null;
      return;
    }
    const forget = (): void => {
      if (undoBase.current?.runKey === runKey) undoBase.current = null;
    };
    toast.success(
      t("projects.cast.order.saved", "Zapisano kolejność: {{section}}.", {
        section:
          group.key === "outside"
            ? t("artists.groups.outside", "Poza sekcjami")
            : t(sectionPresentationOf(group.key).labelKey, sectionPresentationOf(group.key).defaultLabel),
      }),
      {
        id: "cast-order",
        onDismiss: forget,
        onAutoClose: forget,
        action: {
          label: t("common.actions.undo", "Cofnij"),
          onClick: () => {
            forget();
            saveCastOrder.mutate({ project: projectId, order: base });
          },
        },
      },
    );
  };

  const addToCast = async (artistId: string): Promise<void> => {
    setProcessingId(artistId);
    try {
      const declined = participations.find(
        (participation) => String(participation.artist) === artistId && participation.status === "DEC",
      );
      if (declined) {
        // Asking again does not answer for them: confirming on their behalf
        // would also skip them at publication, which asks only the unanswered.
        await updateParticipation.mutateAsync({ id: String(declined.id), data: { status: "INV" } });
      } else {
        await createParticipation.mutateAsync({ artist: artistId, project: projectId, status: "INV" });
      }
    } catch (error) {
      toastWriteError(error);
    } finally {
      setProcessingId(null);
    }
  };

  const removeFromCast = async (artistId: string, participationId: string): Promise<void> => {
    setProcessingId(artistId);
    try {
      await deleteParticipation.mutateAsync(participationId);
    } catch (error) {
      toastWriteError(error);
    } finally {
      setProcessingId(null);
    }
  };

  const engaged = cast.filter((entry) => castStandingOf(entry.status) !== "declined");
  const onSiteCount = engaged.filter((entry) => entry.joinsOnSite).length;

  return {
    groups,
    tally: tallyStanding(cast),
    system,
    pool,
    outOfReach: engaged.filter((entry) => entry.outOfReach !== null),
    travellingCount: engaged.length - onSiteCount,
    onSiteCount,
    seatOptions,
    seatLabelOf: (seat) => (seat ? (seatLabels.get(seat) ?? seat) : null),
    setSeat: (participationId, seat) => patchSeat(participationId, { default_voice_line: seat }),
    setSectionLeader: (participationId, isSectionLeader) =>
      patchSeat(participationId, { is_section_leader: isSectionLeader }),
    setJoinsOnSite: (participationId, joinsOnSite) => patchSeat(participationId, { joins_on_site: joinsOnSite }),
    moveInRun,
    addToCast,
    removeFromCast,
    processingId,
    isSaving:
      processingId !== null ||
      updateParticipation.isPending ||
      saveCastOrder.isPending ||
      createParticipation.isPending,
  };
};
