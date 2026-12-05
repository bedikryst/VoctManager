/**
 * @file useMicroCasting.ts
 * @description State controller for the Micro-Casting Kanban board.
 * Holds an in-memory draft (`localCastings`) decoupled from server state. All drag &
 * drop and note edits stay local until the user explicitly commits via `saveChanges`,
 * which sends the board for the selected piece as one declarative write.
 * The committed snapshot (`originalCastings`) is the diff baseline behind the pending
 * counts; switching pieces while dirty is gated through `requestSelectPiece` so the UI
 * can render a guard — including when only the piece's solo draft is dirty.
 * The board is choral only: legacy SOLO rows and declared SOLO counts stay off it,
 * and named solos live in `useSoloAssignments`, a separate draft and write.
 * @module features/projects/editors/hooks/useMicroCasting
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import type { DragEndEvent, DragStartEvent } from "@dnd-kit/core";
import { toast } from "sonner";

import type {
  Artist,
  Participation,
  ParticipationStatus,
  Piece,
  PieceCasting,
  ProgramItem,
  VoiceLine,
  VoiceLineOption,
  VoiceRequirement,
  VoiceType,
} from "@/shared/types";
import {
  useProjectArtistsDictionary,
  useProjectParticipations,
  useProjectPieceCastings,
  useProjectPiecesDictionary,
  useProjectProgram,
  useProjectVoiceLinesDictionary,
  useSavePieceCastingBoard,
  useSavePieceCastingBoards,
} from "../../api/project.queries";
import { isInstrumentalist } from "@/shared/lib/voiceTypes";
import { scopedRequirements } from "@/features/archive/constants/divisiScope";
import { byCastOrder } from "../../lib/castOrder";
import { DIVISI_PIECE_PARAM } from "../../lib/projectHubRoutes";
import { autoCastPiece, type AutoCastResult } from "../../lib/autoCast";
import {
  boardCastings,
  choralRequirements,
  declaredSoloCount,
  LEGACY_SOLO_LINE,
} from "../../lib/soloAssignments";
import type { PieceBoardDTO } from "../../types/project.dto";

/**
 * One castable person on this project. The board used to read the artist
 * dictionary directly and skip whatever it could not resolve, which let the
 * unassigned counter promise four people and the list show two — holes the
 * conductor was told about but could not see. A participation always yields a
 * member here, falling back to the name the participation itself carries.
 */
export interface CastMember {
  readonly participationId: string;
  readonly displayName: string;
  readonly voiceType: VoiceType | null;
  /** Localised voice type ("Sopran"); empty when the roster record is gone. */
  readonly voiceLabel: string;
  /** Their seat in this concert's line-up; `null` when none was recorded. */
  readonly seat: VoiceLine | null;
  /** Leads their voice section in this project. */
  readonly isSectionLeader: boolean;
  /**
   * Where the conductor arranged them inside their section, on the Cast tab.
   * The board shows no number for it — a voice line is read top to bottom, and
   * the position IS the statement — but every bucket sorts by it.
   */
  readonly sectionRank: number | null;
  readonly status: ParticipationStatus;
  /** No roster record behind this participation — identity is a fallback. */
  readonly isUnresolved: boolean;
}

/**
 * What filling the whole programme from the line-up would do, priced before it
 * is offered. `unresolved` counts PEOPLE, not seats: the same singer skipped on
 * eleven pieces is one line-up entry to fix, not eleven.
 */
export interface ProgramFillPlan {
  readonly boards: PieceBoardDTO[];
  readonly pieces: number;
  readonly seats: number;
  readonly unresolved: number;
}

/**
 * How far one piece is from being cast. `filled` counts covered SEATS, so
 * over-filling one line can never mask a hole in another, and a declined singer
 * never counts as cover.
 */
export interface PieceProgress {
  readonly required: number;
  readonly filled: number;
  readonly missing: number;
  readonly hasRequirements: boolean;
  /**
   * Every seat on the piece is a player's (and there is at least one): the
   * choir is not given this score. Mirrors the server's derived rule, read
   * from the draft board so it flips as the manager casts.
   */
  readonly isInstrumental: boolean;
}

export interface PendingCounts {
  creates: number;
  updates: number;
  deletes: number;
  total: number;
}

export interface UseMicroCastingResult {
  program: ProgramItem[];
  voiceLines: VoiceLineOption[];
  pieces: Piece[];
  selectedPieceId: string | null;
  /** The divisi the open piece is cast against, read through its bound edition. */
  selectedRequirements: VoiceRequirement[];
  /** Soloists the open piece's divisi declares; named positions answer it. */
  selectedSoloCount: number;
  localCastings: PieceCasting[];
  activeDragId: string | null;
  /** Everyone on the project, in the order the Cast tab arranged them. */
  members: CastMember[];
  memberMap: Map<string, CastMember>;
  pieceProgress: Record<string, PieceProgress>;
  /**
   * The board cannot be drawn from a half-loaded cache: a programme without its
   * piece dictionary reads as "this piece declares no voice requirements", which
   * is a different screen entirely.
   */
  isLoading: boolean;
  isDirty: boolean;
  isSaving: boolean;
  pendingCounts: PendingCounts;
  /** Seats the open piece would gain from the line-up, and who it cannot place. */
  pieceFill: AutoCastResult;
  programFill: ProgramFillPlan;
  /** Writes the line-up's seats into the open piece's DRAFT; nothing is saved. */
  fillPieceFromLineUp: () => AutoCastResult;
  /**
   * Casts every piece of the programme from the line-up. Spans pieces, so it
   * cannot ride the draft — it writes, in one transaction, and resolves with
   * what it did (null when the write failed; the mutation has already said so).
   */
  fillProgramFromLineUp: () => Promise<ProgramFillPlan | null>;
  pendingPieceSwitch: string | null;
  requestSelectPiece: (pieceId: string) => void;
  confirmPieceSwitch: () => void;
  cancelPieceSwitch: () => void;
  handleUpdateNote: (castingId: string, newNote: string) => void;
  handleTogglePitch: (castingId: string) => void;
  handleDragStart: (event: DragStartEvent) => void;
  handleDragEnd: (event: DragEndEvent) => void;
  saveChanges: () => Promise<void>;
  discardChanges: () => void;
}

const TEMP_PREFIX = "temp-";
const EMPTY_ARTISTS: Artist[] = [];
const EMPTY_PARTICIPATIONS: Participation[] = [];
const EMPTY_PIECE_CASTINGS: PieceCasting[] = [];
const EMPTY_PIECES: Piece[] = [];
const EMPTY_PROGRAM: ProgramItem[] = [];
const EMPTY_VOICE_LINES: VoiceLineOption[] = [];

const isTempId = (id: PieceCasting["id"]): boolean =>
  String(id).startsWith(TEMP_PREFIX);

const isCastingDifferent = (a: PieceCasting, b: PieceCasting): boolean =>
  a.voice_line !== b.voice_line ||
  (a.notes ?? "") !== (b.notes ?? "") ||
  Boolean(a.gives_pitch) !== Boolean(b.gives_pitch);

/** What the solo layer tells the board without the board owning it. */
export interface MicroCastingSoloLayer {
  /** The open piece's solo draft has unsaved changes. */
  readonly isDirty: boolean;
  readonly discard: () => void;
  /** Participations performing a named or legacy solo, per piece. */
  readonly performersByPiece: ReadonlyMap<string, ReadonlySet<string>>;
}

const NO_SOLO_PERFORMERS: ReadonlySet<string> = new Set();
const NO_FILL: AutoCastResult = { seats: [], skipped: [] };

export const useMicroCasting = (
  projectId: string,
  soloLayer: MicroCastingSoloLayer,
): UseMicroCastingResult => {
  const { t } = useTranslation();

  const artistsQuery = useProjectArtistsDictionary();
  const piecesQuery = useProjectPiecesDictionary();
  const participationsQuery = useProjectParticipations(projectId);
  const voiceLinesQuery = useProjectVoiceLinesDictionary();
  const programQuery = useProjectProgram(projectId);
  const pieceCastingsQuery = useProjectPieceCastings(projectId);
  const artists = artistsQuery.data ?? EMPTY_ARTISTS;
  const pieces = piecesQuery.data ?? EMPTY_PIECES;
  const participations = participationsQuery.data ?? EMPTY_PARTICIPATIONS;
  const allVoiceLines = voiceLinesQuery.data ?? EMPTY_VOICE_LINES;
  const program = programQuery.data ?? EMPTY_PROGRAM;
  const allPieceCastings = pieceCastingsQuery.data ?? EMPTY_PIECE_CASTINGS;
  // SOLO is a duty, not a line to drag anyone onto: the server refuses it as a
  // seat, so the free-mode board must not offer it either.
  const voiceLines = useMemo(
    () => allVoiceLines.filter((line) => line.value !== LEGACY_SOLO_LINE),
    [allVoiceLines],
  );
  const pieceCastings = useMemo(
    () => boardCastings(allPieceCastings),
    [allPieceCastings],
  );
  const legacySoloists = useMemo(() => {
    const byPiece = new Map<string, Set<string>>();
    allPieceCastings.forEach((casting) => {
      if (casting.voice_line !== LEGACY_SOLO_LINE) return;
      const pieceId = String(casting.piece);
      const set = byPiece.get(pieceId) ?? new Set<string>();
      set.add(String(casting.participation));
      byPiece.set(pieceId, set);
    });
    return byPiece;
  }, [allPieceCastings]);
  const { performersByPiece: soloPerformersByPiece } = soloLayer;

  const saveMutation = useSavePieceCastingBoard(projectId);
  const saveBoardsMutation = useSavePieceCastingBoards(projectId);
  const isSaving = saveMutation.isPending || saveBoardsMutation.isPending;
  const isLoading =
    piecesQuery.isLoading ||
    programQuery.isLoading ||
    participationsQuery.isLoading ||
    pieceCastingsQuery.isLoading;

  const [selectedPieceId, setSelectedPieceId] = useState<string | null>(null);
  const [originalCastings, setOriginalCastings] = useState<PieceCasting[]>([]);
  const [localCastings, setLocalCastings] = useState<PieceCasting[]>([]);
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [pendingPieceSwitch, setPendingPieceSwitch] = useState<string | null>(
    null,
  );

  const artistDictionary = useMemo(
    () => new Map(artists.map((artist) => [String(artist.id), artist])),
    [artists],
  );

  const projectParticipations = useMemo(
    () =>
      participations.filter(
        (participation) => String(participation.project) === String(projectId),
      ),
    [participations, projectId],
  );

  const members = useMemo<CastMember[]>(() => {
    const unknownName = t(
      "projects.micro_cast.artist.unknown",
      "Nieznany uczestnik",
    );

    return projectParticipations
      // A conductor's seat in the cast carries their fee, not a part: there is
      // nothing to place them on.
      .filter(
        (participation) =>
          artistDictionary.get(String(participation.artist))?.voice_type !==
          "DIR",
      )
      .map((participation) => {
        const artist = artistDictionary.get(String(participation.artist));
        const voiceType = artist?.voice_type ?? null;

        return {
          participationId: String(participation.id),
          displayName: artist
            ? `${artist.first_name} ${artist.last_name}`.trim()
            : participation.artist_name?.trim() || unknownName,
          voiceType,
          voiceLabel: voiceType
            ? t(
                `dashboard.layout.roles.${voiceType}`,
                artist?.voice_type_display ?? voiceType,
              )
            : (participation.artist_voice_type_display ?? ""),
          seat: participation.default_voice_line || null,
          isSectionLeader: participation.is_section_leader ?? false,
          sectionRank: participation.section_rank ?? null,
          status: participation.status,
          isUnresolved: !artist,
        };
      })
      .sort(byCastOrder);
  }, [artistDictionary, projectParticipations, t]);

  const memberMap = useMemo(
    () =>
      new Map(members.map((member) => [member.participationId, member])),
    [members],
  );

  // Opens on the piece the address names (`?utwor=`, Obsada's thin parts link
  // here), else on the programme's first.
  const [searchParams] = useSearchParams();
  const pieceInAddress = searchParams.get(DIVISI_PIECE_PARAM);
  useEffect(() => {
    if (program.length > 0 && !selectedPieceId) {
      const named = program.find((item) => String(item.piece) === pieceInAddress);
      setSelectedPieceId(String((named ?? program[0]).piece));
    }
  }, [program, selectedPieceId, pieceInAddress]);

  // Server-side castings filtered down to the selected piece.
  const serverCastingsForPiece = useMemo(() => {
    if (!selectedPieceId) return [];
    return pieceCastings.filter(
      (casting) =>
        String(casting.piece) === String(selectedPieceId) &&
        projectParticipations.some(
          (participation) =>
            String(participation.id) === String(casting.participation),
        ),
    );
  }, [pieceCastings, projectParticipations, selectedPieceId]);

  // Adopt server state as both baseline and draft whenever the piece changes.
  useEffect(() => {
    setOriginalCastings(serverCastingsForPiece);
    setLocalCastings(serverCastingsForPiece);
    // We re-baseline only on piece change. Server refetches while editing the
    // same piece must not clobber the user's draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPieceId]);

  // First load: when castings arrive after the piece was already selected,
  // only adopt them while the draft is still pristine.
  useEffect(() => {
    if (originalCastings.length === 0 && localCastings.length === 0) {
      if (serverCastingsForPiece.length > 0) {
        setOriginalCastings(serverCastingsForPiece);
        setLocalCastings(serverCastingsForPiece);
      }
    }
  }, [serverCastingsForPiece, originalCastings.length, localCastings.length]);

  const { isDirty, pendingCounts } = useMemo<{
    isDirty: boolean;
    pendingCounts: PendingCounts;
  }>(() => {
    const originalById = new Map(
      originalCastings.map((casting) => [String(casting.id), casting]),
    );
    const localIds = new Set(
      localCastings.map((casting) => String(casting.id)),
    );

    let creates = 0;
    let updates = 0;
    let deletes = 0;

    for (const casting of localCastings) {
      if (isTempId(casting.id)) {
        creates += 1;
        continue;
      }
      const original = originalById.get(String(casting.id));
      if (original && isCastingDifferent(original, casting)) {
        updates += 1;
      }
    }

    for (const casting of originalCastings) {
      if (!localIds.has(String(casting.id))) {
        deletes += 1;
      }
    }

    const total = creates + updates + deletes;
    return {
      isDirty: total > 0,
      pendingCounts: { creates, updates, deletes, total },
    };
  }, [localCastings, originalCastings]);

  // The server's reading of a board (`castings_are_instrumental`): at least one
  // seat, and every one a player's. A solo is a seat for this purpose — a
  // soprano singing over the organ keeps the score in the choir's hands.
  const readsInstrumental = useCallback(
    (pieceId: string, castings: readonly PieceCasting[]): boolean => {
      const performers = [
        ...castings.map((casting) => String(casting.participation)),
        ...(legacySoloists.get(pieceId) ?? NO_SOLO_PERFORMERS),
        ...(soloPerformersByPiece.get(pieceId) ?? NO_SOLO_PERFORMERS),
      ].filter((participationId) => memberMap.has(participationId));
      return (
        performers.length > 0 &&
        performers.every((participationId) =>
          isInstrumentalist(memberMap.get(participationId)?.voiceType ?? null),
        )
      );
    },
    [legacySoloists, soloPerformersByPiece, memberMap],
  );

  // Fulfilment of every piece in the programme, so the rail can say which ones
  // are still short before any of them is opened. The selected piece is scored
  // against the user's draft, so the rail moves while the board is being built.
  const pieceProgress = useMemo<Record<string, PieceProgress>>(() => {
    const progress: Record<string, PieceProgress> = {};

    program.forEach((item) => {
      const pieceId = String(item.piece);
      const piece = pieces.find(
        (candidate) => String(candidate.id) === pieceId,
      );
      // Scored against the arrangement this concert binds, so a piece with a
      // unison edition is not reported short by the three-part edition's lines.
      // A declared SOLO count is answered by named positions, not by seats.
      const requirements: VoiceRequirement[] = choralRequirements(
        scopedRequirements(piece, item.score_edition),
      );

      // The manager's casting feed is not filtered by the participation's
      // soft-delete, so a row left behind by a removed member still arrives.
      // Only seats that resolve to a current member count — the same slice
      // `serverCastingsForPiece` takes for the selected piece, and the
      // server's own `participation__is_deleted=False` — or a ghost row would
      // fill a line here and make an organ-only piece read as choir.
      const effectiveCastings =
        pieceId === String(selectedPieceId)
          ? localCastings
          : pieceCastings.filter(
              (casting) =>
                String(casting.piece) === pieceId &&
                memberMap.has(String(casting.participation)),
            );

      // Read from the drafts so the rail shows the piece turning instrumental
      // while the manager is still casting it.
      const isInstrumental = readsInstrumental(pieceId, effectiveCastings);

      if (requirements.length === 0) {
        progress[pieceId] = {
          required: 0,
          filled: 0,
          missing: 0,
          hasRequirements: false,
          isInstrumental,
        };
        return;
      }

      let required = 0;
      let filled = 0;
      let missing = 0;

      requirements.forEach((requirement) => {
        // A declined singer left on a line does not fill it — the seat is a hole the
        // conductor has to see, so it keeps counting towards the deficit.
        const assigned = effectiveCastings.filter(
          (casting) =>
            casting.voice_line === requirement.voice_line &&
            memberMap.get(String(casting.participation))?.status !== "DEC",
        ).length;

        required += requirement.quantity;
        filled += Math.min(assigned, requirement.quantity);
        if (assigned < requirement.quantity) {
          missing += requirement.quantity - assigned;
        }
      });

      progress[pieceId] = {
        required,
        filled,
        missing,
        hasRequirements: true,
        isInstrumental,
      };
    });

    return progress;
  }, [
    pieceCastings,
    pieces,
    program,
    selectedPieceId,
    localCastings,
    memberMap,
    readsInstrumental,
  ]);

  // The arrangement THIS concert binds — a piece published in unison and in
  // three parts would otherwise offer both sets of seats at once.
  const selectedItem = useMemo(
    () => program.find((item) => String(item.piece) === selectedPieceId),
    [program, selectedPieceId],
  );

  const selectedScopedRequirements = useMemo<VoiceRequirement[]>(
    () =>
      scopedRequirements(
        pieces.find((piece) => String(piece.id) === selectedPieceId),
        selectedItem?.score_edition,
      ),
    [pieces, selectedPieceId, selectedItem?.score_edition],
  );
  const selectedRequirements = useMemo(
    () => choralRequirements(selectedScopedRequirements),
    [selectedScopedRequirements],
  );
  const selectedSoloCount = declaredSoloCount(selectedScopedRequirements);

  // A piece that declares no lines is filled on the implicit choral ones, which
  // on an organ piece would hand the whole choir a score it does not sing. The
  // players are the board's statement there, so the fill leaves it alone; the
  // first singer placed by hand ends the reading and the fill comes back.
  const selectedIsInstrumental = Boolean(
    selectedPieceId && pieceProgress[selectedPieceId]?.isInstrumental,
  );
  const pieceFill = useMemo<AutoCastResult>(
    () =>
      selectedIsInstrumental && selectedRequirements.length === 0
        ? NO_FILL
        : autoCastPiece(
            members,
            selectedRequirements.map((requirement) => requirement.voice_line),
            new Set(localCastings.map((casting) => String(casting.participation))),
          ),
    [members, selectedRequirements, localCastings, selectedIsInstrumental],
  );

  /**
   * The same fill, priced across the whole programme. Every board carries the
   * seats it already had as well as the new ones — the write is declarative, so
   * a board sent short of them would empty what the conductor cast by hand.
   */
  const programFill = useMemo<ProgramFillPlan>(() => {
    const boards: PieceBoardDTO[] = [];
    const unresolved = new Set<string>();
    let seats = 0;

    for (const item of program) {
      const pieceId = String(item.piece);
      const lines = choralRequirements(
        scopedRequirements(
          pieces.find((piece) => String(piece.id) === pieceId),
          item.score_edition,
        ),
      ).map((requirement) => requirement.voice_line);

      // One seat per singer per piece: a legacy duplicate would otherwise ride
      // into a payload the server refuses whole, taking the programme with it.
      // Keeping the first row is what the server does with duplicates anyway.
      const existing: PieceCasting[] = [];
      const seen = new Set<string>();
      for (const casting of pieceCastings) {
        const participationId = String(casting.participation);
        if (String(casting.piece) !== pieceId) continue;
        if (!memberMap.has(participationId) || seen.has(participationId)) continue;
        seen.add(participationId);
        existing.push(casting);
      }
      if (lines.length === 0 && readsInstrumental(pieceId, existing)) continue;
      const result = autoCastPiece(
        members,
        lines,
        new Set(existing.map((casting) => String(casting.participation))),
      );
      result.skipped.forEach((participationId) =>
        unresolved.add(participationId),
      );

      if (result.seats.length === 0) continue;
      seats += result.seats.length;
      boards.push({
        piece: pieceId,
        castings: [
          ...existing.map((casting) => ({
            participation: String(casting.participation),
            voice_line: casting.voice_line,
            gives_pitch: casting.gives_pitch ?? false,
            notes: casting.notes ?? "",
          })),
          ...result.seats.map((seat) => ({
            participation: seat.participationId,
            voice_line: seat.voiceLine,
            gives_pitch: false,
            notes: "",
          })),
        ],
      });
    }

    return { boards, pieces: boards.length, seats, unresolved: unresolved.size };
  }, [program, pieces, pieceCastings, members, memberMap, readsInstrumental]);

  const fillPieceFromLineUp = useCallback((): AutoCastResult => {
    if (!selectedPieceId || pieceFill.seats.length === 0) return pieceFill;

    setLocalCastings((previous) => [
      ...previous,
      ...pieceFill.seats.map((seat) => ({
        id: `${TEMP_PREFIX}${Date.now()}-${seat.participationId}`,
        participation: seat.participationId,
        piece: selectedPieceId,
        voice_line: seat.voiceLine,
        gives_pitch: false,
      })),
    ]);
    return pieceFill;
  }, [pieceFill, selectedPieceId]);

  const fillProgramFromLineUp =
    useCallback(async (): Promise<ProgramFillPlan | null> => {
      if (programFill.boards.length === 0 || isSaving) return null;

      try {
        const saved = await saveBoardsMutation.mutateAsync({
          project: projectId,
          boards: programFill.boards,
        });

        // The open piece is one of the written ones as often as not, and its
        // draft is now a claim about a board that has moved. Re-baseline it on
        // what was persisted rather than leaving the two to disagree.
        const touchedSelected = programFill.boards.some(
          (board) => board.piece === String(selectedPieceId),
        );
        if (touchedSelected) {
          const board = saved.filter(
            (casting) => String(casting.piece) === String(selectedPieceId),
          );
          setOriginalCastings(board);
          setLocalCastings(board);
        }
        return programFill;
      } catch {
        // The mutation already toasted the reason; nothing local changed.
        return null;
      }
    }, [isSaving, programFill, projectId, saveBoardsMutation, selectedPieceId]);

  const handleUpdateNote = useCallback(
    (castingId: string, newNote: string): void => {
      setLocalCastings((previous) =>
        previous.map((casting) =>
          String(casting.id) === castingId
            ? { ...casting, notes: newNote }
            : casting,
        ),
      );
    },
    [],
  );

  // Who sounds the starting pitch for this piece. The flag is read by the call
  // sheet, the score package and the singer's own piece page; until now it could
  // only be set in the Django admin, which is why it was always false.
  const handleTogglePitch = useCallback((castingId: string): void => {
    setLocalCastings((previous) =>
      previous.map((casting) =>
        String(casting.id) === castingId
          ? { ...casting, gives_pitch: !casting.gives_pitch }
          : casting,
      ),
    );
  }, []);

  const handleDragStart = useCallback((event: DragStartEvent): void => {
    setActiveDragId(String(event.active.id));
  }, []);

  const handleDragEnd = useCallback(
    (event: DragEndEvent): void => {
      setActiveDragId(null);

      const { active, over } = event;
      if (!over || !selectedPieceId || isSaving) return;

      const participationId = String(active.id);
      const draggedParticipation = projectParticipations.find(
        (participation) => String(participation.id) === participationId,
      );
      // Casting states an intention, not consent: a singer who has not answered yet
      // (every singer, on an unpublished project) can still be placed on a voice
      // line. Only a decline is refused — that seat is known to be empty.
      if (draggedParticipation && draggedParticipation.status === "DEC") {
        return;
      }

      const targetVoiceLineId = String(over.id);

      setLocalCastings((previous) => {
        const existing = previous.find(
          (casting) => String(casting.participation) === participationId,
        );

        if (targetVoiceLineId === "UNASSIGNED") {
          if (!existing) return previous;
          return previous.filter(
            (casting) => String(casting.participation) !== participationId,
          );
        }

        const targetVoiceLine =
          targetVoiceLineId as PieceCasting["voice_line"];

        if (existing && existing.voice_line === targetVoiceLine) {
          return previous;
        }

        if (existing) {
          return previous.map((casting) =>
            String(casting.participation) === participationId
              ? { ...casting, voice_line: targetVoiceLine }
              : casting,
          );
        }

        const optimistic: PieceCasting = {
          id: `${TEMP_PREFIX}${Date.now()}-${participationId}`,
          participation: participationId,
          piece: selectedPieceId,
          voice_line: targetVoiceLine,
          gives_pitch: false,
        };
        return [...previous, optimistic];
      });
    },
    [isSaving, projectParticipations, selectedPieceId],
  );

  const discardChanges = useCallback((): void => {
    setLocalCastings(originalCastings);
  }, [originalCastings]);

  const saveChanges = useCallback(async (): Promise<void> => {
    if (!isDirty || isSaving || !selectedPieceId) return;

    try {
      // The whole board goes up, not the diff: the server reconciles it in one
      // transaction, so a save can no longer half-succeed — and each affected
      // singer hears about it once instead of once per drag.
      const board = await saveMutation.mutateAsync({
        project: projectId,
        piece: selectedPieceId,
        castings: localCastings.map((casting) => ({
          participation: String(casting.participation),
          voice_line: casting.voice_line,
          gives_pitch: casting.gives_pitch ?? false,
          notes: casting.notes ?? "",
        })),
      });

      // What came back is what was persisted — real ids in place of the local
      // draft's temporary ones. It is the only honest baseline.
      setOriginalCastings(board);
      setLocalCastings(board);

      toast.success(
        t("projects.micro_cast.toast.save_success", "Casting zapisany"),
        {
          description: t(
            "projects.micro_cast.toast.save_success_desc",
            "Wszystkie zmiany zostały zsynchronizowane.",
          ),
        },
      );
    } catch {
      // The mutation already toasted the reason. The draft stays dirty so the
      // user can review and retry rather than lose the board they built.
    }
  }, [
    isDirty,
    isSaving,
    localCastings,
    projectId,
    saveMutation,
    selectedPieceId,
    t,
  ]);

  const { isDirty: isSoloDirty, discard: discardSolos } = soloLayer;

  const requestSelectPiece = useCallback(
    (pieceId: string): void => {
      if (pieceId === selectedPieceId) return;
      if (isDirty || isSoloDirty) {
        setPendingPieceSwitch(pieceId);
        return;
      }
      setSelectedPieceId(pieceId);
    },
    [isDirty, isSoloDirty, selectedPieceId],
  );

  const confirmPieceSwitch = useCallback((): void => {
    if (!pendingPieceSwitch) return;
    setLocalCastings(originalCastings);
    discardSolos();
    setSelectedPieceId(pendingPieceSwitch);
    setPendingPieceSwitch(null);
  }, [discardSolos, originalCastings, pendingPieceSwitch]);

  const cancelPieceSwitch = useCallback((): void => {
    setPendingPieceSwitch(null);
  }, []);

  return {
    program,
    voiceLines,
    pieces,
    selectedPieceId,
    selectedRequirements,
    selectedSoloCount,
    localCastings,
    activeDragId,
    members,
    memberMap,
    pieceProgress,
    isLoading,
    isDirty,
    isSaving,
    pendingCounts,
    pieceFill,
    programFill,
    fillPieceFromLineUp,
    fillProgramFromLineUp,
    pendingPieceSwitch,
    requestSelectPiece,
    confirmPieceSwitch,
    cancelPieceSwitch,
    handleUpdateNote,
    handleTogglePitch,
    handleDragStart,
    handleDragEnd,
    saveChanges,
    discardChanges,
  };
};
