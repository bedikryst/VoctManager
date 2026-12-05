/**
 * @file MicroCastingTab.tsx
 * @description The divisi board: the programme as a worklist on the left, the
 * people still to place under it, and the voice lines of the open piece on the
 * right. Drag and drop edits a local draft; mutations only fire on an explicit
 * save through the shared `EditorActionBar`, and switching pieces while the
 * draft is dirty is gated behind a confirmation.
 * The pool stays pinned beside the board rather than under it, so a long piece
 * can be scrolled while the people to place remain a short drag away. Each
 * part is a section of the sheet under its `SectionLabel`, with no card, and
 * each voice line a column of rows under its own head.
 * A piece only players are cast on, declaring no lines, opens on the players'
 * lines and the players alone; the choir's lines open behind one word.
 * Both the pool and every voice line read in the order the Cast tab arranged
 * each section — the board shows the choir as it stands, not as it was dragged.
 * Named solos sit under the board as a second layer with its own draft; one
 * action bar saves whichever of the two changed, each through its own write.
 * @module features/projects/editors/tabs/MicroCastingTab
 */

import React, { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  closestCenter,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import {
  ListChecks,
  PlayCircleIcon,
  Search,
  Users,
  Wand2,
} from "lucide-react";
import { toast } from "sonner";

import type { PieceCasting, Project } from "@/shared/types";

import { useMicroCasting, type CastMember } from "../hooks/useMicroCasting";
import { useSoloAssignments } from "../hooks/useSoloAssignments";
import { PROJECT_STATUS } from "../../constants/projectDomain";
import { byCastOrder } from "../../lib/castOrder";
import { soloCoverage } from "../../lib/soloAssignments";
import { sectionOf } from "../../lib/voiceFamilies";
import { projectHubPath } from "../../lib/projectHubRoutes";
import {
  VOICE_FAMILY_ORDER,
  voiceFamilyOf,
  voiceFamilyRank,
  type VoiceFamilyId,
} from "@/shared/lib/voiceFamilies";
import { foldDiacritics } from "@/shared/lib/text";
import { isInstrumentalist } from "@/shared/lib/voiceTypes";
import { getPrimaryReferenceRecording } from "@/features/archive/constants/referenceRecordings";
import { CastMemberChip } from "./components/CastMemberChip";
import { DivisiBucket } from "./components/DivisiBucket";
import { DroppableBucket } from "./components/DroppableBucket";
import {
  ProgramCastingRail,
  type ProgramCastingRailItem,
} from "./components/ProgramCastingRail";
import { SoloAssignmentsEditor } from "./components/SoloAssignmentsEditor";
import { ConfirmModal } from "@/shared/ui/composites/ConfirmModal";
import { EditorActionBar } from "@/shared/ui/composites/EditorActionBar";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { Badge } from "@/shared/ui/primitives/Badge";
import { Button } from "@/shared/ui/primitives/Button";
import { Input } from "@/shared/ui/primitives/Input";
import { Heading, Text } from "@/shared/ui/primitives/typography";
import {
  StaggeredBentoContainer,
  StaggeredBentoItem,
} from "@/shared/ui/kinematics/StaggeredBentoGrid";

interface MicroCastingTabProps {
  readonly project: Project;
  readonly onDirtyStateChange?: (isDirty: boolean) => void;
}

interface PoolGroup {
  readonly key: string;
  readonly label: string;
  readonly members: CastMember[];
}

/** Below this the pool is one glance and a search field is just another control. */
const POOL_SEARCH_THRESHOLD = 6;

/**
 * Lines stand side by side as columns of the sheet, divided by space alone:
 * each carries its own head over a rule, so a gutter is all that parts them.
 */
const LINE_GRID =
  "grid grid-cols-1 items-stretch gap-x-8 gap-y-8 sm:grid-cols-2 2xl:grid-cols-3";

/** The lines a player is seated on; every other line is sung. */
const PLAYER_LINES: ReadonlySet<string> = new Set(["ACC"]);

export const MicroCastingTab = ({
  project,
  onDirtyStateChange,
}: MicroCastingTabProps): React.JSX.Element => {
  const { t } = useTranslation();
  const projectId = String(project.id);

  // Before publication nobody has been asked anything, so an answer state on
  // every chip would state the default forty times over.
  const isDraft = project.status === PROJECT_STATUS.DRAFT;
  const showAnswerState = !isDraft;

  const solos = useSoloAssignments(projectId);

  const {
    program,
    voiceLines,
    pieces,
    selectedPieceId,
    selectedRequirements: requirements,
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
  } = useMicroCasting(projectId, solos);

  const [poolQuery, setPoolQuery] = useState<string>("");
  const [isProgramFillOpen, setIsProgramFillOpen] = useState(false);
  // The piece whose choir lines the manager asked to see although its seats
  // are all players'; switching pieces closes them again.
  const [choirShownFor, setChoirShownFor] = useState<string | null>(null);

  const hasChanges = isDirty || solos.isDirty;
  const isBusy = isSaving || solos.isSaving;

  useEffect(() => {
    onDirtyStateChange?.(hasChanges);
  }, [hasChanges, onDirtyStateChange]);

  const soloRows = selectedPieceId ? solos.rowsFor(selectedPieceId) : [];
  const legacySolos = selectedPieceId ? solos.legacyFor(selectedPieceId) : [];
  const statusOf = (participationId: string) =>
    memberMap.get(participationId)?.status;
  const selectedSoloCoverage = soloCoverage(
    soloRows,
    legacySolos.length,
    statusOf,
  );

  const voiceLineLabels = useMemo(
    () =>
      new Map(
        voiceLines.map((line) => [String(line.value), line.label || String(line.value)]),
      ),
    [voiceLines],
  );
  const choralLineOf = (participationId: string): string | null => {
    const seat = localCastings.find(
      (casting) => String(casting.participation) === participationId,
    );
    if (!seat) return null;
    return voiceLineLabels.get(seat.voice_line) ?? seat.voice_line;
  };

  // The two layers save independently: a failed solo write leaves the board's
  // save standing, and each keeps its own draft for a retry.
  const handleSave = async (): Promise<void> => {
    if (solos.isDirty && solos.hasBlankLabel) {
      await solos.save();
      return;
    }
    if (isDirty) await saveChanges();
    if (solos.isDirty) await solos.save();
  };

  const handleDiscard = (): void => {
    discardChanges();
    solos.discard();
  };

  // Split mouse and touch into separate sensors so each gets the activation
  // constraint its input model needs. A single PointerSensor cannot both let a
  // finger scroll the list AND pick up a card — on touch the browser claims the
  // gesture as a scroll before dnd-kit ever activates.
  // - Mouse: drag after an 8px move (small enough that note-button clicks still register).
  // - Touch: press-and-hold ~180ms to lift; a quick swipe (>8px before the delay)
  //   stays a scroll. Once the drag is live, dnd-kit preventDefaults touchmove,
  //   so the page no longer scrolls underneath the card being dragged.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 180, tolerance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const selectedPiece = pieces.find((p) => String(p.id) === selectedPieceId);
  const referenceUrl = selectedPiece
    ? getPrimaryReferenceRecording(selectedPiece)
    : null;
  const progress = selectedPieceId ? pieceProgress[selectedPieceId] : undefined;

  // A piece only players are cast on, with no lines of its own declared, is
  // the organ's: the board offers the players' lines and the players, and the
  // choir's lines stay closed behind one word. Declared lines are the piece's
  // own statement and are always offered.
  const isInstrumentalBoard =
    requirements.length === 0 && Boolean(progress?.isInstrumental);
  const choirClosed =
    isInstrumentalBoard && choirShownFor !== selectedPieceId;

  const handleFillPiece = (): void => {
    const result = fillPieceFromLineUp();
    notePlacement(result.seats.map(seat => seat.participationId));
    toast.success(
      t("projects.micro_cast.toast.fill_piece", "Obsadzono ze składu", {
        count: result.seats.length,
      }),
      {
        description:
          result.skipped.length > 0
            ? t(
                "projects.micro_cast.toast.fill_skipped",
                "Bez jednoznacznej linii: {{count}} — ustaw ich miejsce w składzie na zakładce Obsada.",
                { count: result.skipped.length },
              )
            : undefined,
      },
    );
  };

  const handleFillProgram = async (): Promise<void> => {
    const plan = await fillProgramFromLineUp();
    setIsProgramFillOpen(false);
    if (!plan) return;
    const board = plan.boards.find(board => board.piece === selectedPieceId);
    if (board) notePlacement(board.castings.map(seat => seat.participation));

    toast.success(
      t("projects.micro_cast.toast.fill_program", "Program obsadzony", {
        count: plan.pieces,
      }),
      {
        description: t(
          "projects.micro_cast.toast.fill_program_desc",
          "Nowe miejsca: {{seats}}.",
          { seats: plan.seats },
        ),
      },
    );
  };

  // Priced before it is offered, and stated as a ledger rather than a sentence:
  // two counts that both need Polish agreement read worse than they count.
  const programFillDescription = [
    t(
      "projects.micro_cast.program_fill.summary",
      "Nowe miejsca: {{seats}} · Utwory: {{pieces}}. Wyliczone ze składu wydarzenia; miejsca już obsadzone zostają bez zmian.",
      { seats: programFill.seats, pieces: programFill.pieces },
    ),
    programFill.unresolved > 0
      ? t(
          "projects.micro_cast.program_fill.unresolved",
          "Bez jednoznacznej linii: {{count}} — te osoby zostaną pominięte.",
          { count: programFill.unresolved },
        )
      : "",
    !isDraft
      ? t(
          "projects.micro_cast.program_fill.announced",
          "Projekt nie jest już szkicem — obsada trafi do kolejki ogłoszeń.",
        )
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  // A piece's gaps on the rail are its empty choral seats plus its open solo
  // positions: a filled solo never covers a missing seat, nor the reverse.
  const { rowsFor: soloRowsFor, legacyFor: legacySolosFor } = solos;
  const railItems = useMemo<ProgramCastingRailItem[]>(
    () =>
      [...program]
        .sort((a, b) => a.order - b.order)
        .map((item, index) => {
          const pieceId = String(item.piece);
          const piece = pieces.find((p) => String(p.id) === pieceId);
          const choral = pieceProgress[pieceId] ?? {
            required: 0,
            filled: 0,
            missing: 0,
            hasRequirements: false,
            isInstrumental: false,
          };
          const solo = soloCoverage(
            soloRowsFor(pieceId),
            legacySolosFor(pieceId).length,
            (participationId) => memberMap.get(participationId)?.status,
          );
          return {
            pieceId,
            position: index + 1,
            title: item.piece_title || piece?.title || "",
            progress: {
              ...choral,
              required: choral.required + solo.total,
              filled: choral.filled + solo.filled,
              missing: choral.missing + (solo.total - solo.filled),
              hasRequirements: choral.hasRequirements || solo.total > 0,
            },
          };
        }),
    [program, pieces, pieceProgress, soloRowsFor, legacySolosFor, memberMap],
  );

  // Keep divisi lines of the same family adjacent (S1, S2, A1, A2, …) instead of
  // letting the raw requirement order scatter them across the grid.
  const sortedRequirements = useMemo(
    () =>
      [...requirements].sort((left, right) => {
        const rankDelta =
          voiceFamilyRank(left.voice_line) - voiceFamilyRank(right.voice_line);
        if (rankDelta !== 0) return rankDelta;
        return left.voice_line.localeCompare(right.voice_line, undefined, {
          numeric: true,
        });
      }),
    [requirements],
  );

  const assignedIds = useMemo(
    () =>
      new Set(localCastings.map((casting) => String(casting.participation))),
    [localCastings],
  );

  // A dedicated soloist needs no choral seat, so they are not "still to place":
  // they wait at the foot of the pool, still draggable onto a line if the
  // conductor wants them in the choir as well.
  const soloistIds = useMemo(
    () =>
      new Set(
        selectedPieceId
          ? (solos.performersByPiece.get(selectedPieceId) ?? [])
          : [],
      ),
    [selectedPieceId, solos.performersByPiece],
  );

  // The pool offers only who may still sing: the declined leave it, while a
  // declined singer already on a line stays there as the hole to fill. While
  // the choir's lines are closed, the singers are not missing from the piece,
  // so only the players are left to place.
  const unassignedMembers = useMemo(
    () =>
      members.filter(
        (member) =>
          member.status !== "DEC" &&
          !assignedIds.has(member.participationId) &&
          !soloistIds.has(member.participationId) &&
          (!choirClosed || isInstrumentalist(member.voiceType)),
      ),
    [members, assignedIds, soloistIds, choirClosed],
  );

  const soloOnlyMembers = useMemo(
    () =>
      members.filter(
        (member) =>
          !assignedIds.has(member.participationId) &&
          soloistIds.has(member.participationId),
      ),
    [members, assignedIds, soloistIds],
  );

  const [placement, setPlacement] = useState<string | null>(null);
  const [ruledFor, setRuledFor] = useState<string | null>(null);
  const poolEmpty = unassignedMembers.length === 0 && soloOnlyMembers.length === 0;
  const showsFinal = poolEmpty && !poolQuery.trim() && !isLoading;

  // Only an assignment covering everyone still in this pool can sign its next commit.
  const notePlacement = (ids: readonly string[]): void => {
    const seated = new Set(ids);
    if (!poolEmpty && !poolQuery.trim() &&
        [...unassignedMembers, ...soloOnlyMembers].every(member => seated.has(member.participationId))) {
      setPlacement(selectedPieceId);
    }
  };
  useLayoutEffect(() => {
    if (placement !== null) setPlacement(null);
    if (showsFinal && placement !== null && placement === selectedPieceId) setRuledFor(placement);
    else if (ruledFor !== null && (!showsFinal || ruledFor !== selectedPieceId)) setRuledFor(null);
  }, [placement, ruledFor, selectedPieceId, showsFinal]);
  const poolGroups = useMemo<PoolGroup[]>(() => {
    const needle = foldDiacritics(poolQuery.trim());
    const matches = (member: CastMember): boolean =>
      !needle || foldDiacritics(member.displayName).includes(needle);
    const visible = unassignedMembers.filter(matches);

    const unknownVoice = t(
      "projects.micro_cast.voices.unknown",
      "Głos nieokreślony",
    );

    // `members` already arrives in the order the Cast tab arranged it — section
    // first — so a sequential walk over the SAME key is the whole grouping. The
    // key has to be the section that order sorts by: a baritone arranged among
    // the basses would split a voice-type walk into Bas / Baryton / Bas. The
    // chip still names each singer's own voice.
    const groups = visible.reduce<PoolGroup[]>((grouped, member) => {
      const section = sectionOf(member.voiceType, member.seat);
      const key = section ?? "UNKNOWN";
      const last = grouped[grouped.length - 1];
      if (last && last.key === key) {
        last.members.push(member);
        return grouped;
      }
      grouped.push({
        key,
        label: section
          ? t(`dashboard.layout.roles.${section}`, section)
          : unknownVoice,
        members: [member],
      });
      return grouped;
    }, []);

    const soloOnly = soloOnlyMembers.filter(matches);
    if (soloOnly.length > 0) {
      groups.push({
        key: "SOLO_ONLY",
        label: t("projects.micro_cast.solos.pool_group", "Tylko solówka"),
        members: soloOnly,
      });
    }
    return groups;
  }, [unassignedMembers, soloOnlyMembers, poolQuery, t]);

  const freeModeGroups = useMemo(
    () =>
      VOICE_FAMILY_ORDER.map((family) => ({
        family,
        lines: voiceLines.filter(
          (line) => voiceFamilyOf(String(line.value)) === family,
        ),
      })).filter((group) => group.lines.length > 0),
    [voiceLines],
  );

  // The players' line, and any line a seat already stands on, so closing the
  // choir never hides someone who is cast.
  const instrumentalLines = useMemo(
    () =>
      voiceLines.filter(
        (line) =>
          PLAYER_LINES.has(String(line.value)) ||
          localCastings.some((casting) => casting.voice_line === line.value),
      ),
    [voiceLines, localCastings],
  );

  const familyLabels: Record<VoiceFamilyId, string> = {
    S: t("projects.micro_cast.voices.sopranos", "Soprany"),
    MS: t("projects.micro_cast.voices.mezzos", "Mezzosoprany"),
    A: t("projects.micro_cast.voices.altos", "Alty"),
    CT: t("projects.micro_cast.voices.countertenors", "Kontratenory"),
    T: t("projects.micro_cast.voices.tenors", "Tenory"),
    BAR: t("projects.micro_cast.voices.baritones", "Barytony"),
    B: t("projects.micro_cast.voices.basses", "Basy"),
    V: t("projects.micro_cast.voices.untyped", "Głosy nieokreślone"),
    ROLE: t("projects.micro_cast.voices.special", "Linie specjalne"),
  };

  /**
   * One voice line's seats, read top to bottom in the order the Cast tab
   * arranged the section — the same order the singers see in their songbook and
   * on the printed sheet. Without it a line listed people in the order they were
   * dragged onto it, which is the order of the conductor's afternoon rather than
   * anything about the choir.
   *
   * A seat whose member is missing keeps its place: `DivisiBucket` drops those
   * rows, and sorting them to the end here would only move a hole around.
   */
  const castingsFor = (voiceLine: string): PieceCasting[] =>
    localCastings
      .filter((casting) => casting.voice_line === voiceLine)
      .sort((left, right) => {
        const leftMember = memberMap.get(String(left.participation));
        const rightMember = memberMap.get(String(right.participation));
        if (!leftMember || !rightMember) return 0;
        return byCastOrder(leftMember, rightMember);
      });

  const pendingMetrics: React.ReactNode[] = [];
  if (pendingCounts.creates > 0) {
    pendingMetrics.push(
      <Badge key="creates" variant="success">
        +{pendingCounts.creates}
      </Badge>,
    );
  }
  if (pendingCounts.updates > 0) {
    pendingMetrics.push(
      <Badge key="updates" variant="ink">
        ~{pendingCounts.updates}
      </Badge>,
    );
  }
  if (pendingCounts.deletes > 0) {
    pendingMetrics.push(
      <Badge key="deletes" variant="danger">
        −{pendingCounts.deletes}
      </Badge>,
    );
  }
  if (solos.isDirty) {
    pendingMetrics.push(
      <Badge key="solos" variant="ink">
        {t("projects.micro_cast.solos.title", "Solówki")}
      </Badge>,
    );
  }

  if (isLoading) {
    return (
      <div className="flex min-h-105 items-center justify-center">
        <EtherealLoader fullHeight={false} />
      </div>
    );
  }

  if (program.length === 0) {
    return (
      <StatePanel
        variant="inline"
        className="py-10"
        sign={{ kind: "stave" }}
        title={t("projects.micro_cast.empty.pieces", "Program jest pusty")}
        description={t(
          "projects.micro_cast.empty.pieces_desc",
          "Divisi rozdziela głosy w konkretnym utworze, więc najpierw ułóż program.",
        )}
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to={projectHubPath(projectId, "program")}>
              {t("projects.micro_cast.empty.pieces_action", "Otwórz program")}
            </Link>
          </Button>
        }
      />
    );
  }

  const composer = selectedPiece?.composer;
  const composerLabel = composer
    ? `${composer.first_name ?? ""} ${composer.last_name}`.trim()
    : "";

  return (
    <div className="flex w-full flex-col pb-2">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragEnd={(event) => {
          if (!isSaving && event.over && event.over.id !== "UNASSIGNED") notePlacement([String(event.active.id)]);
          handleDragEnd(event);
        }}
      >
        <StaggeredBentoContainer className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          {/* ── Programme + the people still to place ─────────────────────── */}
          <StaggeredBentoItem className="col-span-1 flex flex-col gap-6 lg:sticky lg:top-6 lg:col-span-4 xl:col-span-3">
            <ProgramCastingRail
              items={railItems}
              selectedPieceId={selectedPieceId}
              onSelect={requestSelectPiece}
            />

            <section>
              <SectionLabel count={unassignedMembers.length}>
                {t("projects.micro_cast.sections.unassigned", "Nieprzypisani")}
              </SectionLabel>
              {unassignedMembers.length > POOL_SEARCH_THRESHOLD && (
                <Input
                  type="text"
                  className="mb-2"
                  value={poolQuery}
                  onChange={(event) => setPoolQuery(event.target.value)}
                  leftIcon={<Search size={16} aria-hidden="true" />}
                  placeholder={t("projects.micro_cast.search.placeholder", "Szukaj osoby...")}
                  aria-label={t("projects.micro_cast.search.placeholder", "Szukaj osoby...")}
                />
              )}
              <div className="max-h-[42dvh] overflow-y-auto border-y border-hairline">
              <DroppableBucket
                id="UNASSIGNED"
                title={t(
                  "projects.micro_cast.sections.unassigned",
                  "Nieprzypisani",
                )}
                className="min-h-full"
              >
                {poolGroups.map((group) => (
                  <section key={group.key}>
                    <div className="sticky top-0 z-10 border-b border-hairline bg-ethereal-marble px-1 py-1.5">
                      <Text as="span" size="sm" weight="semibold" color="graphite">
                        {group.label}
                      </Text>
                    </div>
                    <div className="flex flex-col divide-y divide-hairline">
                      {group.members.map((member) => (
                        <CastMemberChip
                          key={member.participationId}
                          member={member}
                          showAnswerState={showAnswerState}
                        />
                      ))}
                    </div>
                  </section>
                ))}

                {poolGroups.length === 0 && (
                  <StatePanel
                    variant="inline"
                    className="px-5 py-8"
                    sign={poolQuery.trim() ? undefined : { kind: "final", ruled: ruledFor !== null && ruledFor === selectedPieceId }}
                    icon={<Users size={22} aria-hidden="true" />}
                    title={
                      poolQuery.trim()
                        ? t(
                            "projects.micro_cast.empty.no_matches",
                            "Brak wyników",
                          )
                        : t(
                            "projects.micro_cast.empty.unassigned",
                            "Wszyscy są przypisani",
                          )
                    }
                  />
                )}
              </DroppableBucket>
              </div>
            </section>
          </StaggeredBentoItem>

          {/* ── The open piece ────────────────────────────────────────────── */}
          <StaggeredBentoItem className="col-span-1 lg:col-span-8 xl:col-span-9">
            <section>
              <SectionLabel
                count={
                  progress?.hasRequirements
                    ? t("projects.micro_cast.board.cast_count", "obsadzone {{filled}} z {{required}}", {
                        filled: progress.filled,
                        required: progress.required,
                      })
                    : isInstrumentalBoard
                      ? t("projects.micro_cast.board.instrumental", "instrumentalny")
                      : t("projects.micro_cast.board.free_mode", "tryb dowolny")
                }
              >
                {t("projects.micro_cast.board.title", "Obsada utworu")}
              </SectionLabel>
              {selectedPiece && (
                  <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-hairline pb-4">
                    <div className="min-w-0">
                      <Heading as="h3" size="work">
                        {selectedPiece.title}
                      </Heading>
                      {composerLabel && (
                        <Text as="p" size="sm" color="muted" className="mt-1">
                          {composerLabel}
                        </Text>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {/* An instrumental board has nobody the line-up would
                          seat: the fill would only hand the choir its lines. */}
                      {!isInstrumentalBoard && (
                        <Button
                          variant="outline"
                          size="sm"
                          leftIcon={<Wand2 size={12} aria-hidden="true" />}
                          onClick={handleFillPiece}
                          disabled={pieceFill.seats.length === 0 || isSaving}
                          title={t(
                            "projects.micro_cast.buttons.fill_piece_hint",
                            "Sadza każdego wolnego śpiewaka na jego linii ze składu wydarzenia. Pomija tych, dla których wybór nie jest jednoznaczny.",
                          )}
                        >
                          {t(
                            "projects.micro_cast.buttons.fill_piece",
                            "Uzupełnij ten utwór",
                          )}
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        leftIcon={<ListChecks size={12} aria-hidden="true" />}
                        onClick={() => setIsProgramFillOpen(true)}
                        disabled={programFill.seats === 0 || isDirty || isSaving}
                        title={
                          isDirty
                            ? t(
                                "projects.micro_cast.buttons.fill_program_dirty",
                                "Najpierw zapisz lub odrzuć zmiany w tym utworze.",
                              )
                            : t(
                                "projects.micro_cast.buttons.fill_program_hint",
                                "Ta sama reguła zastosowana do każdego utworu w programie.",
                              )
                        }
                      >
                        {t(
                          "projects.micro_cast.buttons.fill_program",
                          "Uzupełnij program",
                        )}
                      </Button>
                      {referenceUrl && (
                        <Button
                          asChild
                          variant="outline"
                          size="sm"
                          leftIcon={
                            <PlayCircleIcon size={12} aria-hidden="true" />
                          }
                        >
                          <a
                            href={referenceUrl.url}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {t(
                              "projects.micro_cast.buttons.play_reference",
                              "Odtwórz: {{platform}}",
                              { platform: referenceUrl.label },
                            )}
                          </a>
                        </Button>
                      )}
                    </div>
                  </div>
              )}
              {requirements.length === 0 ? (
                <div className="flex flex-col gap-8">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <Text as="p" size="sm" color="muted" className="min-w-0 flex-1">
                      {isInstrumentalBoard
                        ? t(
                            "projects.micro_cast.board.instrumental_hint",
                            "Grają tylko instrumentaliści, więc chór nie dostaje tych nut.",
                          )
                        : t(
                            "projects.micro_cast.board.free_mode_hint",
                            "Ten utwór nie ma zapisanych wymagań głosowych: przypisz śpiewaków do dowolnych linii.",
                          )}
                    </Text>
                    {isInstrumentalBoard && selectedPieceId ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-expanded={!choirClosed}
                        onClick={() =>
                          setChoirShownFor(choirClosed ? selectedPieceId : null)
                        }
                      >
                        {choirClosed
                          ? t("projects.micro_cast.board.show_choir", "Pokaż partie chóru")
                          : t("projects.micro_cast.board.hide_choir", "Ukryj partie chóru")}
                      </Button>
                    ) : (
                      selectedPieceId && (
                        <Button asChild variant="ghost" size="sm">
                          <Link
                            to={`/panel/archive-management/${selectedPieceId}`}
                          >
                            {t(
                              "projects.micro_cast.board.define_requirements",
                              "Uzupełnij wymagania",
                            )}
                          </Link>
                        </Button>
                      )
                    )}
                  </div>

                  {choirClosed && (
                    <div className={LINE_GRID}>
                      {instrumentalLines.map((line) => (
                        <DivisiBucket
                          key={String(line.value)}
                          voiceLine={String(line.value)}
                          title={line.label || String(line.value)}
                          requirement={null}
                          castings={castingsFor(String(line.value))}
                          memberMap={memberMap}
                          showAnswerState={showAnswerState}
                          onUpdateNote={handleUpdateNote}
                          onTogglePitch={handleTogglePitch}
                        />
                      ))}
                    </div>
                  )}

                  {!choirClosed && freeModeGroups.map((group) => (
                    <section key={group.family} className="flex flex-col gap-3">
                      <Text as="h4" size="sm" color="muted">
                        {familyLabels[group.family]}
                      </Text>
                      <div className={LINE_GRID}>
                        {group.lines.map((line) => (
                          <DivisiBucket
                            key={String(line.value)}
                            voiceLine={String(line.value)}
                            title={line.label || String(line.value)}
                            requirement={null}
                            castings={castingsFor(String(line.value))}
                            memberMap={memberMap}
                            showAnswerState={showAnswerState}
                            onUpdateNote={handleUpdateNote}
                            onTogglePitch={handleTogglePitch}
                          />
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              ) : (
                <div className={LINE_GRID}>
                  {sortedRequirements.map((requirement) => (
                    <DivisiBucket
                      key={requirement.voice_line}
                      voiceLine={requirement.voice_line}
                      title={
                        requirement.voice_line_display || requirement.voice_line
                      }
                      requirement={requirement.quantity}
                      castings={castingsFor(requirement.voice_line)}
                      memberMap={memberMap}
                      showAnswerState={showAnswerState}
                      onUpdateNote={handleUpdateNote}
                      onTogglePitch={handleTogglePitch}
                    />
                  ))}
                </div>
              )}

              {selectedPieceId && (
                <div className="mt-8">
                  <SoloAssignmentsEditor
                    rows={soloRows}
                    legacy={legacySolos}
                    members={members}
                    memberMap={memberMap}
                    coverage={selectedSoloCoverage}
                    declaredCount={selectedSoloCount}
                    choralLineOf={choralLineOf}
                    disabled={isBusy}
                    canConvert={!solos.isDirty}
                    showLabelErrors={solos.showLabelErrors}
                    onAdd={() => solos.addRow(selectedPieceId)}
                    onUpdate={(key, patch) =>
                      solos.updateRow(selectedPieceId, key, patch)
                    }
                    onMove={(key, delta) =>
                      solos.moveRow(selectedPieceId, key, delta)
                    }
                    onRemove={(key) => solos.removeRow(selectedPieceId, key)}
                    onConvert={(castingId, label) =>
                      solos.convertLegacy(selectedPieceId, castingId, label)
                    }
                  />
                </div>
              )}
            </section>
          </StaggeredBentoItem>
        </StaggeredBentoContainer>

        {createPortal(
          <DragOverlay
            dropAnimation={{
              duration: 200,
              easing: "cubic-bezier(0.18, 0.67, 0.38, 1)",
            }}
          >
            {(() => {
              if (!activeDragId) return null;
              const dragged = memberMap.get(activeDragId);
              if (!dragged) return null;

              return (
                <CastMemberChip
                  member={dragged}
                  isOverlay
                  casting={localCastings.find(
                    (casting) => String(casting.participation) === activeDragId,
                  )}
                />
              );
            })()}
          </DragOverlay>,
          document.body,
        )}
      </DndContext>

      <EditorActionBar
        isOpen={hasChanges}
        description={t(
          "projects.micro_cast.action_bar.description",
          "Casting utworu: {{piece}}",
          { piece: selectedPiece?.title ?? "" },
        )}
        metrics={pendingMetrics.length > 0 ? <>{pendingMetrics}</> : undefined}
        onCancel={handleDiscard}
        onConfirm={() => void handleSave()}
        cancelText={t("common.actions.discard", "Odrzuć")}
        confirmText={t("projects.micro_cast.action_bar.save", "Zapisz casting")}
        isLoading={isBusy}
      />

      <ConfirmModal
        isOpen={isProgramFillOpen}
        title={t(
          "projects.micro_cast.program_fill.title",
          "Uzupełnić obsadę całego programu?",
        )}
        description={programFillDescription}
        confirmText={t("projects.micro_cast.program_fill.confirm", "Uzupełnij")}
        cancelText={t("common.actions.cancel", "Anuluj")}
        onConfirm={() => void handleFillProgram()}
        onCancel={() => setIsProgramFillOpen(false)}
        isLoading={isSaving}
        isDestructive={false}
      />

      <ConfirmModal
        isOpen={pendingPieceSwitch !== null}
        title={t(
          "projects.micro_cast.piece_switch.title",
          "Niezapisane zmiany castingu",
        )}
        description={t(
          "projects.micro_cast.piece_switch.description",
          "Przełączenie utworu odrzuci wszystkie niezapisane przypisania w tej sekcji. Czy chcesz kontynuować?",
        )}
        confirmText={t(
          "projects.micro_cast.piece_switch.discard",
          "Odrzuć i przełącz",
        )}
        cancelText={t("common.actions.cancel", "Anuluj")}
        onConfirm={confirmPieceSwitch}
        onCancel={cancelPieceSwitch}
        isDestructive
      />
    </div>
  );
};
