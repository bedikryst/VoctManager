/**
 * @file ProjectCastPage.tsx
 * @description Obsada → Osoby: who sings this project (`.ai/04` § Inside the
 * sheet). The face is the choir system: a row per canon section with a bar of
 * the confirmed and, once the project is published, the unanswered after them
 * in the section's paler hue, the confirmed count large; an empty section with
 * candidates in the roster offers its dashed `Dodaj sopran` in its row, which
 * opens the add dialog on that section through the address (`?sekcja=`).
 * Under the system one line names the programme's parts with fewer than two
 * voices, each piece a link to Divisi at it (`thinPartsOf`). One
 * sentence over it states the cast: its size in a draft, since answers come
 * after publication, and who confirmed and who has not answered once it is
 * published. On a trip a line says who travels and who joins at the venue.
 *
 * Under the system the members the app cannot reach fold into one line (`Bez
 * e-maila` and `Bez aktywacji` alike: someone has to tell them in person),
 * then the quick filters, each only while it has rows to list: the unanswered
 * and the declined. At rest the list is the cast without the declined, by
 * section, each row opening the member's dossier (`ArtistDossierHost`).
 *
 * The head's one act is `Dodaj do obsady` (`AddToCastDialog`), gold only while
 * the cast or a section the roster could fill is empty.
 *
 * The order is the conductor's, and the divisi, the songbook, the call sheet
 * and the DTP export read it, so it is never hidden in a menu (`.ai/04`
 * § Lists, "Ordering"). With a mouse a grip stands before every row of the
 * cast at rest: the drag is by the grip alone, so the row still opens the
 * dossier, and a focused grip moves its row with the arrows. Under a finger a
 * grip column would take the avatar's place and its drag would fight the
 * scroll, so the list's head carries the word `Ustal kolejność`, which opens
 * the ordering mode: grips on the rows and a bar with `Gotowe`, the gold while
 * it lasts. Either way a drop saves at once and its toast offers `Cofnij`. A
 * drag sorts within its run (the cast order's: the unseated mezzos are a run
 * at the altos' head), so a drop never lands in another run.
 * @module features/projects/ProjectCastPage
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useOutletContext, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AnimatePresence } from "framer-motion";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Modifier,
} from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { MailX } from "lucide-react";

import { ArtistDossierHost, useArtistOverlays } from "@/features/artists/components/ArtistDossierHost";
import { SectionDot } from "@/features/artists/components/SectionDot";
import { PitchAxisNames } from "@/features/artists/components/Tessitura";
import { usePitchNotation } from "@/features/artists/hooks/usePitchNotation";
import { sectionPresentationOf, type SectionKey } from "@/features/artists/constants/voiceSections";
import {
  SECTION_SEARCH_PARAM,
  sectionFromParams,
  sectionSearchParams,
} from "@/features/artists/lib/rosterScope";
import { useIsFinePointer } from "@/shared/lib/dom/useMediaQuery";
import { cn } from "@/shared/lib/utils";
import { AutosaveStatus } from "@/shared/ui/composites/AutosaveStatus";
import { BulkBar } from "@/shared/ui/composites/BulkBar";
import { ChoirSystem, type ChoirSystemRow } from "@/shared/ui/composites/ChoirSystem";
import { FilterToggle } from "@/shared/ui/composites/FilterTokens";
import { FoldLine } from "@/shared/ui/composites/FoldLine";
import { RecordGroup, RecordList } from "@/shared/ui/composites/RecordList";
import { ACCENT_FILL, ACCENT_PALE, type EtherealAccent } from "@/shared/ui/primitives/accents";
import { Button } from "@/shared/ui/primitives/Button";
import { Caption, Text } from "@/shared/ui/primitives/typography";

import type { ProjectHubContext } from "./ProjectHubLayout";
import {
  useProjectParticipations,
  useProjectPieceCastings,
  useProjectPiecesDictionary,
  useProjectProgram,
} from "./api/project.read.queries";
import { AddToCastDialog } from "./components/AddToCastDialog";
import {
  CAST_COLUMNS,
  CAST_COLUMNS_UNSEATED,
  CAST_GRIP_ATTRIBUTE,
  CastRow,
  FixedCastRow,
  SortableCastRow,
  type CastRowActs,
} from "./components/CastRow";
import { CastSeatDialog } from "./components/CastSeatDialog";
import { SectionHeadActions } from "./components/SectionHeadActions";
import { PROJECT_STATUS } from "./constants/projectDomain";
import {
  useProjectCast,
  type CastEntry,
  type CastGroupKey,
  type CastSystemSection,
} from "./hooks/useProjectCast";
import { matchesCastStatusFilter, type CastStatusFilter } from "./lib/castStanding";
import { hasTravellersPoint } from "./lib/dayTimeline";
import { projectDivisiPath } from "./lib/projectHubRoutes";
import { thinPartsOf, type ThinPiece } from "./lib/thinParts";

/** A drag stays upright and inside its section's list, its rows' column. */
const withinColumn: Modifier = ({ transform, draggingNodeRect, containerNodeRect }) => {
  if (!draggingNodeRect || !containerNodeRect) return { ...transform, x: 0 };
  const top = containerNodeRect.top - draggingNodeRect.top;
  const bottom = containerNodeRect.bottom - draggingNodeRect.bottom;
  return { ...transform, x: 0, y: Math.min(Math.max(transform.y, top), bottom) };
};

const DRAG_MODIFIERS = [withinColumn];

/** An empty section's act, named by one voice of it. */
const ADD_TO_SECTION: Readonly<Record<SectionKey, string>> = {
  S: "Dodaj sopran",
  A: "Dodaj alt",
  T: "Dodaj tenor",
  B: "Dodaj bas",
};

/** The section's bar: the confirmed in its hue, the unanswered after them paler, to the largest section's scale. */
const CastBar = ({
  section,
  largest,
  accent,
}: {
  readonly section: CastSystemSection;
  readonly largest: number;
  readonly accent: EtherealAccent;
}): React.JSX.Element => {
  const { main, awaiting } = section.figures;
  const share = (count: number): string => `${(count / largest) * 100}%`;
  return (
    <span aria-hidden="true" className="flex h-2 w-full md:w-80">
      {main > 0 && (
        <span
          className={cn("h-2 rounded-l-full", ACCENT_FILL[accent], awaiting === 0 && "rounded-r-full")}
          style={{ width: share(main) }}
        />
      )}
      {awaiting > 0 && (
        <span
          className={cn("h-2 rounded-r-full", ACCENT_PALE[accent], main === 0 && "rounded-l-full")}
          style={{ width: share(awaiting) }}
        />
      )}
    </span>
  );
};

/**
 * Under the system, one line naming each part of the programme with fewer than
 * two voices (A11). Pieces short in the same way share one clause ("Sopran,
 * 1 osoba: Locus iste, Ave verum corpus"), so a section thin across the whole
 * programme reads once; each piece is a link to Divisi at it.
 */
const ThinPartsLine = ({
  projectId,
  pieces,
}: {
  readonly projectId: string;
  readonly pieces: readonly ThinPiece[];
}): React.JSX.Element => {
  const { t } = useTranslation();
  const clauses = new Map<string, { readonly part: ThinPiece["parts"][number]; readonly pieces: ThinPiece[] }>();
  for (const piece of pieces) {
    for (const part of piece.parts) {
      const key = `${part.name}\u0000${part.voices}`;
      const clause = clauses.get(key) ?? { part, pieces: [] };
      clause.pieces.push(piece);
      clauses.set(key, clause);
    }
  }
  const partWords = (part: ThinPiece["parts"][number]): string =>
    part.voices === 0
      ? t("projects.cast.thin.empty", { name: part.name, defaultValue: "{{name}}, nikt" })
      : t("projects.cast.thin.part", { name: part.name, count: part.voices, defaultValue: "{{name}}, {{count}} osoba" });
  return (
    <Text as="p" size="base" color="graphite" className="mb-7 max-w-3xl">
      {t("projects.cast.thin.lead", "Za mało głosów.")}{" "}
      {[...clauses.entries()].map(([key, clause], index) => (
        <React.Fragment key={key}>
          {index > 0 && "; "}
          {partWords(clause.part)}:{" "}
          {clause.pieces.map((piece, pieceIndex) => (
            <React.Fragment key={piece.pieceId}>
              {pieceIndex > 0 && ", "}
              <Link
                to={projectDivisiPath(projectId, piece.pieceId)}
                className="rounded-chip text-ethereal-ink underline decoration-hairline-strong underline-offset-4 focus-ring"
              >
                {piece.title}
              </Link>
            </React.Fragment>
          ))}
        </React.Fragment>
      ))}
      .
    </Text>
  );
};

export default function ProjectCastPage(): React.JSX.Element {
  const { t } = useTranslation();
  const notation = usePitchNotation();
  const { project } = useOutletContext<ProjectHubContext>();
  const projectId = String(project.id);
  const showAnswerState = project.status !== PROJECT_STATUS.DRAFT;
  // A trip is a plan with a point only the travelling party is due at; until
  // there is one, "joins on site" has nothing to skip and is not offered.
  const isTrip = hasTravellersPoint(project.day_plan);

  const cast = useProjectCast(projectId, showAnswerState);
  const overlays = useArtistOverlays();
  const { data: program } = useProjectProgram(projectId);
  const { data: pieces } = useProjectPiecesDictionary();
  const { data: castings } = useProjectPieceCastings(projectId);
  const { data: participations } = useProjectParticipations(projectId);
  const thinPieces = useMemo(
    () =>
      thinPartsOf({
        program,
        pieces,
        castings,
        participations: participations.filter((seat) => String(seat.project) === projectId),
        countConfirmedOnly: showAnswerState,
      }),
    [program, pieces, castings, participations, projectId, showAnswerState],
  );
  const [chosenFilter, setChosenFilter] = useState<CastStatusFilter>("ENGAGED");
  const [isOrdering, setOrdering] = useState(false);
  // The add dialog opened on one section lives in the address (`?sekcja=alty`),
  // so a link from elsewhere opens it there and back closes it.
  const [searchParams, setSearchParams] = useSearchParams();
  const sectionToAdd = sectionFromParams(searchParams);
  const [addingAll, setAddingAll] = useState(false);
  const addingTo: { readonly group: CastGroupKey | null } | null = sectionToAdd
    ? { group: sectionToAdd }
    : addingAll
      ? { group: null }
      : null;
  const setAddingTo = (target: { readonly group: CastGroupKey | null } | null): void => {
    if (target?.group && target.group !== "outside") {
      setSearchParams(sectionSearchParams(target.group));
      return;
    }
    if (target) {
      setAddingAll(true);
      return;
    }
    setAddingAll(false);
    if (sectionToAdd) {
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          next.delete(SECTION_SEARCH_PARAM);
          return next;
        },
        { replace: true },
      );
    }
  };
  const [seatOf, setSeatOf] = useState<CastEntry | null>(null);
  const [isReachOpen, setReachOpen] = useState(false);
  const isFinePointer = useIsFinePointer();
  // The keyboard moves a row with its grip's arrows, so dnd-kit's keyboard
  // drag (pick up, move, drop) is not registered.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const { tally, system, groups } = cast;
  const engagedCount = tally.confirmed + tally.awaiting;
  const awaitingCount = showAnswerState ? tally.awaiting : 0;
  // The mode is the touch way in; a mouse orders at rest.
  const inOrderingMode = isOrdering && !isFinePointer;
  // A chip whose rows are gone switches itself off, and ordering lists the cast at rest.
  const filter: CastStatusFilter =
    inOrderingMode ||
    (chosenFilter === "AWAITING" && awaitingCount === 0) ||
    (chosenFilter === "DECLINED" && tally.declined === 0)
      ? "ENGAGED"
      : chosenFilter;
  // A narrowed list is a view of part of a run, so the grips stand only over the whole cast.
  const arrangeScope: "grip" | "mode" | null = inOrderingMode
    ? "mode"
    : isFinePointer && filter === "ENGAGED"
      ? "grip"
      : null;

  // An arrow's move re-renders the row it moved, which can drop the grip's
  // focus; it goes back to that grip for as long as the step is fresh.
  const stepFocus = useRef<string | null>(null);
  useEffect(() => {
    const participationId = stepFocus.current;
    if (!participationId) return;
    const grip = document.querySelector<HTMLElement>(`[${CAST_GRIP_ATTRIBUTE}="${participationId}"]`);
    if (grip && document.activeElement !== grip) grip.focus();
  }, [groups]);
  const columns = groups.some((group) => group.runs.some((run) => run.entries.some((entry) => entry.seat !== "")))
    ? CAST_COLUMNS
    : CAST_COLUMNS_UNSEATED;
  const canOrder = groups.some((group) =>
    group.runs.some((run) => run.entries.filter((entry) => entry.status !== "DEC").length > 1),
  );
  // Under a finger the mode's way in is a word at the list's head, and only
  // while some run has two people to put in order.
  const showOrderingEntry = !isFinePointer && !inOrderingMode && canOrder;

  const sectionName = (key: CastGroupKey): string =>
    key === "outside"
      ? t("artists.groups.outside", "Poza sekcjami")
      : t(sectionPresentationOf(key).labelKey, sectionPresentationOf(key).defaultLabel);

  const sentence = ((): string => {
    if (engagedCount === 0) return t("projects.cast.sentence.empty", "Obsada jest pusta.");
    if (!showAnswerState) {
      return t("projects.cast.sentence.draft", { count: engagedCount, defaultValue: "W obsadzie jest {{count}} osób." });
    }
    const confirmed =
      tally.confirmed > 0
        ? t("projects.cast.sentence.confirmed", { count: tally.confirmed, defaultValue: "{{count}} osób potwierdziło udział" })
        : t("projects.cast.sentence.none_confirmed", "Nikt jeszcze nie potwierdził udziału");
    const awaiting =
      tally.awaiting > 0
        ? t("projects.cast.sentence.awaiting", { count: tally.awaiting, defaultValue: "{{count}} czeka na odpowiedź" })
        : null;
    return `${[confirmed, awaiting].filter(Boolean).join(", ")}.`;
  })();

  // Gold only while adding is what the page asks for (A3): the cast is empty,
  // or a section the roster could fill stands empty.
  const castIsShort =
    engagedCount === 0 || system.some((section) => section.engagedCount === 0 && section.poolCount > 0);

  const largest = Math.max(1, ...system.map((section) => section.engagedCount));
  const systemRows: ChoirSystemRow[] = system.map((section) => {
    const presentation = sectionPresentationOf(section.key);
    const name = t(presentation.labelKey, presentation.defaultLabel);
    if (section.engagedCount > 0) {
      return {
        key: section.key,
        name,
        measure: <CastBar section={section} largest={largest} accent={presentation.accent} />,
        figure: String(section.figures.main),
        of:
          section.figures.awaiting > 0
            ? t("projects.cast.system.awaiting", {
                count: section.figures.awaiting,
                defaultValue: "i {{count}} czeka",
              })
            : undefined,
      };
    }
    return section.poolCount > 0
      ? {
          key: section.key,
          name,
          figure: "0",
          action: (
            <Button
              variant="outline"
              size="sm"
              casing="sentence"
              className="border-dashed border-hairline-strong"
              onClick={() => setAddingTo({ group: section.key })}
            >
              {t(`projects.cast.system.add_${section.key}`, ADD_TO_SECTION[section.key])}
            </Button>
          ),
        }
      : {
          key: section.key,
          name,
          figure: "0",
          note: t("projects.cast.system.none_in_roster", "nikogo z tej sekcji w zespole"),
          noteOnPhone: true,
        };
  });

  const actsFor = (entry: CastEntry): CastRowActs => {
    const { artist } = entry;
    return {
      onOpen: artist ? () => overlays.openDossier(artist) : undefined,
      onSeat: () => setSeatOf(entry),
      onToggleLeader: () => void cast.setSectionLeader(entry.participationId, !entry.isSectionLeader),
      onToggleOnSite: isTrip ? () => void cast.setJoinsOnSite(entry.participationId, !entry.joinsOnSite) : undefined,
      onReinvite: () => void cast.addToCast(entry.artistId),
      onRemove: () => void cast.removeFromCast(entry.artistId, entry.participationId),
    };
  };

  const rowProps = (entry: CastEntry) => ({
    entry,
    showAnswerState,
    seatLabel: cast.seatLabelOf(entry.seat),
    isBusy: cast.processingId === entry.artistId,
    acts: actsFor(entry),
  });

  const onDragEnd = (event: DragEndEvent): void => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    void cast.moveInRun(String(active.id), String(over.id));
  };

  const screenReaderInstructions = {
    draggable: t(
      "projects.cast.order.keyboard",
      "Strzałki w górę i w dół przesuwają tę osobę w obrębie sekcji. Tę kolejność czytają divisi, śpiewnik i wydruki.",
    ),
  };

  const stepWithin = (entries: readonly CastEntry[], entry: CastEntry, delta: -1 | 1): void => {
    const neighbour = entries[entries.findIndex((candidate) => candidate === entry) + delta];
    if (!neighbour) return;
    stepFocus.current = entry.participationId;
    window.setTimeout(() => {
      if (stepFocus.current === entry.participationId) stepFocus.current = null;
    }, 1500);
    void cast.moveInRun(entry.participationId, neighbour.participationId);
  };

  const listed = groups
    .map((group) => ({
      key: group.key,
      runs: group.runs.map((run) => ({
        key: run.key,
        entries: run.entries.filter((entry) => matchesCastStatusFilter(entry.status, filter)),
      })),
    }))
    .map((group) => ({ ...group, size: group.runs.reduce((sum, run) => sum + run.entries.length, 0) }))
    .filter((group) => group.size > 0);

  const filterChips = [
    awaitingCount > 0 && (
      <FilterToggle
        key="awaiting"
        label={t("projects.cast.filter.awaiting", { count: awaitingCount, defaultValue: "{{count}} czeka" })}
        pressed={filter === "AWAITING"}
        onToggle={() => setChosenFilter(filter === "AWAITING" ? "ENGAGED" : "AWAITING")}
      />
    ),
    tally.declined > 0 && (
      <FilterToggle
        key="declined"
        label={t("projects.cast.filter.declined", { count: tally.declined, defaultValue: "{{count}} odmów" })}
        pressed={filter === "DECLINED"}
        onToggle={() => setChosenFilter(filter === "DECLINED" ? "ENGAGED" : "DECLINED")}
      />
    ),
  ].filter(Boolean);

  return (
    <>
      {!inOrderingMode && (
        <SectionHeadActions>
          <Button
            variant={castIsShort ? "primary" : "outline"}
            casing="sentence"
            className="h-11 flex-1 md:h-10 md:flex-none md:py-0"
            onClick={() => setAddingTo({ group: null })}
          >
            {t("projects.cast.add.title", "Dodaj do obsady")}
          </Button>
        </SectionHeadActions>
      )}

      <Text as="p" size="md" color="graphite" className="max-w-3xl">
        {sentence}
      </Text>
      {isTrip && engagedCount > 0 && (
        <Caption as="p" color="muted" className="mt-1">
          {t("projects.cast.on_site.counts", "Jedzie: {{travelling}}, dołącza na miejscu: {{onSite}}", {
            travelling: cast.travellingCount,
            onSite: cast.onSiteCount,
          })}
        </Caption>
      )}

      <ChoirSystem rows={systemRows} className={cn("mt-5", thinPieces.length > 0 ? "mb-3" : "mb-7")} />
      {thinPieces.length > 0 && <ThinPartsLine projectId={projectId} pieces={thinPieces} />}

      {cast.outOfReach.length > 0 && !inOrderingMode && (
        <FoldLine
          label={t("projects.cast.reach.label", "Poza aplikacją")}
          summary={t("projects.cast.reach.summary", {
            count: cast.outOfReach.length,
            defaultValue:
              "{{count}} osób z obsady jest poza aplikacją i nie zobaczy zmian ani informacji. Przekaż je osobiście.",
          })}
          icon={<MailX size={16} className="text-ethereal-ink" />}
          open={isReachOpen}
          onToggle={() => setReachOpen((open) => !open)}
        >
          <RecordList label={t("projects.cast.reach.label", "Poza aplikacją")} columns={columns} className="mb-4">
            {cast.outOfReach.map((entry) => (
              <CastRow key={entry.participationId} {...rowProps(entry)} />
            ))}
          </RecordList>
        </FoldLine>
      )}

      {!inOrderingMode && (filterChips.length > 0 || showOrderingEntry) && (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {filterChips}
          {showOrderingEntry && (
            <Button
              variant="outline"
              size="touch"
              casing="sentence"
              className="ml-auto"
              onClick={() => setOrdering(true)}
            >
              {t("projects.cast.order.start", "Ustal kolejność")}
            </Button>
          )}
        </div>
      )}

      {listed.map((group, index) => {
        const accent = group.key === "outside" ? null : sectionPresentationOf(group.key).accent;
        return (
          <RecordGroup
            key={group.key}
            label={sectionName(group.key)}
            mark={accent ? <SectionDot accent={accent} /> : undefined}
            size={group.size}
            columns={columns}
            reserveActions={arrangeScope !== "mode"}
            headMeta={[
              accent ? <PitchAxisNames key="axis" notation={notation} /> : null,
              index === 0 ? (
                <Caption key="range" color="muted">
                  {t("projects.cast.columns.range", "Skala")}
                </Caption>
              ) : null,
              index === 0 && columns === CAST_COLUMNS ? (
                <Caption key="seat" color="muted">
                  {t("projects.cast.columns.seat", "Linia")}
                </Caption>
              ) : null,
            ]}
          >
            {arrangeScope
              ? group.runs.map((run) =>
                  run.entries.length < 2 ? (
                    <React.Fragment key={run.key}>
                      {run.entries.map((entry) => (
                        <FixedCastRow key={entry.participationId} scope={arrangeScope} {...rowProps(entry)} />
                      ))}
                    </React.Fragment>
                  ) : (
                    <DndContext
                      key={run.key}
                      sensors={sensors}
                      collisionDetection={closestCenter}
                      modifiers={DRAG_MODIFIERS}
                      onDragEnd={onDragEnd}
                      accessibility={{ container: document.body, screenReaderInstructions }}
                    >
                      <SortableContext
                        items={run.entries.map((entry) => entry.participationId)}
                        strategy={verticalListSortingStrategy}
                      >
                        {run.entries.map((entry) => (
                          <SortableCastRow
                            key={entry.participationId}
                            scope={arrangeScope}
                            onStep={(delta) => stepWithin(run.entries, entry, delta)}
                            {...rowProps(entry)}
                          />
                        ))}
                      </SortableContext>
                    </DndContext>
                  ),
                )
              : group.runs.flatMap((run) =>
                  run.entries.map((entry) => <CastRow key={entry.participationId} {...rowProps(entry)} />),
                )}
          </RecordGroup>
        );
      })}

      <AnimatePresence>
        {inOrderingMode && (
          <BulkBar
            label={t("projects.cast.order.bar_aria", "Kolejność obsady")}
            status={
              <Text as="span" size="sm" color="graphite">
                {t("projects.cast.order.hint", "Przeciągnij uchwyt w obrębie sekcji. Tę kolejność czytają divisi, śpiewnik i wydruki.")}
              </Text>
            }
            actions={
              <Button variant="primary" casing="sentence" onClick={() => setOrdering(false)}>
                {t("projects.cast.order.done", "Gotowe")}
              </Button>
            }
          />
        )}
      </AnimatePresence>

      {addingTo && (
        <AddToCastDialog
          pool={cast.pool}
          initialGroup={addingTo.group}
          processingId={cast.processingId}
          onAdd={(artistId) => void cast.addToCast(artistId)}
          onClose={() => setAddingTo(null)}
        />
      )}

      {seatOf && (
        <CastSeatDialog
          name={seatOf.displayName}
          seat={seatOf.seat}
          options={cast.seatOptions}
          onSave={(seat) => cast.setSeat(seatOf.participationId, seat)}
          onClose={() => setSeatOf(null)}
        />
      )}

      <ArtistDossierHost overlays={overlays} />
      <AutosaveStatus isSaving={cast.isSaving} />
    </>
  );
}
