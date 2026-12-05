/**
 * @file ProjectProgramPage.tsx
 * @description Program → Utwory: the programme as it will be read (`.ai/04`
 * § Inside the sheet; spec `panel-redesign-closing-2026-12.md` § 5c, P1–P8).
 * One sentence states its size and length. In a Mass or a wedding the pieces
 * stand in the rite's moments, a `RecordGroup` per moment used, in the rite's
 * order, then the pieces with no moment yet, then the encores, flowing into
 * columns once two fit (`RecordRuns`), read down each; a concert is one list
 * with its encores after it, and a flat list never flows. The order and the moment cannot
 * disagree, so a drag sorts within its place and another place is the row's
 * act. Under the groups one line names the kind's moments the choir does not
 * sing at yet, each a way into `Dodaj utwór` on that moment.
 *
 * The head's one act is `Dodaj utwór` (`AddToProgramDialog`), gold while the
 * programme is empty; its moment lives in the address (`?miejsce=`). Ordering
 * follows the canon (`.ai/04` § Lists, "Ordering"), as Obsada's: grips at rest
 * with a mouse, arrows on a focused grip, `Ustal kolejność` under a finger,
 * every drop saved at once with `Cofnij` in its toast. While the score book
 * no longer holds the programme as it stands, one line at the list's foot
 * says so and leads to Książka nutowa.
 * @module features/projects/ProjectProgramPage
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
} from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";

import { NewPieceDialog } from "@/features/archive/components/NewPieceDialog";
import { formatEditionLabel } from "@/features/archive/constants/piecePdfs";
import { useIsFinePointer } from "@/shared/lib/dom/useMediaQuery";
import { AutosaveStatus } from "@/shared/ui/composites/AutosaveStatus";
import { BulkBar } from "@/shared/ui/composites/BulkBar";
import { RECORD_DRAG_MODIFIERS, RECORD_GRIP_ATTRIBUTE } from "@/shared/ui/composites/RecordArrange";
import { RecordGroup, RecordList, RecordRuns, type RecordColumn } from "@/shared/ui/composites/RecordList";
import { Button } from "@/shared/ui/primitives/Button";
import { Text } from "@/shared/ui/primitives/typography";

import type { ProjectHubContext } from "./ProjectHubLayout";
import { useScorePackageState } from "./api/project.score-package";
import { AddToProgramDialog } from "./components/AddToProgramDialog";
import { ProgramChoiceDialog } from "./components/ProgramChoiceDialog";
import {
  FixedProgramRow,
  PROGRAM_COLUMNS,
  PROGRAM_UNPLACED_COLUMNS,
  ProgramRow,
  SortableProgramRow,
  type ProgramRowActs,
} from "./components/ProgramRow";
import { SectionHeadActions } from "./components/SectionHeadActions";
import {
  ENCORE_PLACE,
  MAIN_PLACE,
  UNPLACED_PLACE,
  useProjectProgramme,
  type ProgrammeEntry,
  type ProgrammeGroup,
} from "./hooks/useProjectProgramme";
import { projectHubPath } from "./lib/projectHubRoutes";

/** The moment `Dodaj utwór` opens on, as the address spells it (`?miejsce=communion`). */
const MOMENT_SEARCH_PARAM = "miejsce";

type Choice = { readonly kind: "place" | "edition"; readonly entry: ProgrammeEntry };

/** A link-looking button, for a way in that sits inside a sentence. */
const INLINE_ACT =
  "rounded-chip text-ethereal-ink underline decoration-hairline-strong underline-offset-4 focus-ring";

export default function ProjectProgramPage(): React.JSX.Element {
  const { t } = useTranslation();
  const { project } = useOutletContext<ProjectHubContext>();
  const projectId = String(project.id);
  const programme = useProjectProgramme(projectId, project.event_kind);
  const { isLiturgical, groups, entries } = programme;
  const { data: book } = useScorePackageState(projectId);

  const [searchParams, setSearchParams] = useSearchParams();
  const askedMoment = searchParams.get(MOMENT_SEARCH_PARAM) ?? "";
  const momentToAdd = programme.moments.some((moment) => moment.value === askedMoment) ? askedMoment : "";
  const [addingAll, setAddingAll] = useState(false);
  const isAdding = momentToAdd !== "" || addingAll;
  const [newPiece, setNewPiece] = useState<{ readonly title: string; readonly moment: string } | null>(null);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [isOrdering, setOrdering] = useState(false);
  const isFinePointer = useIsFinePointer();
  // The keyboard moves a row with its grip's arrows, so dnd-kit's keyboard
  // drag is not registered.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const inOrderingMode = isOrdering && !isFinePointer;
  const arrangeScope: "grip" | "mode" | null = inOrderingMode ? "mode" : isFinePointer ? "grip" : null;
  const canOrder = groups.some((group) => group.entries.length > 1);
  const showOrderingEntry = !isFinePointer && !inOrderingMode && canOrder;

  const clearMomentParam = (): void => {
    if (!searchParams.has(MOMENT_SEARCH_PARAM)) return;
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete(MOMENT_SEARCH_PARAM);
        return next;
      },
      { replace: true },
    );
  };

  const openAdding = (moment: string): void => {
    if (moment) {
      setAddingAll(false);
      setSearchParams(new URLSearchParams({ [MOMENT_SEARCH_PARAM]: moment }));
      return;
    }
    setAddingAll(true);
  };

  const changeMoment = (moment: string): void => {
    if (moment) {
      setAddingAll(false);
      setSearchParams(new URLSearchParams({ [MOMENT_SEARCH_PARAM]: moment }), { replace: true });
      return;
    }
    setAddingAll(true);
    clearMomentParam();
  };

  const closeAdding = (): void => {
    setAddingAll(false);
    clearMomentParam();
  };

  const placeToAdd = (moment: string): string => moment || (isLiturgical ? UNPLACED_PLACE : MAIN_PLACE);

  // An arrow's move re-renders the row it moved, which can drop the grip's
  // focus; it goes back to that grip for as long as the step is fresh.
  const stepFocus = useRef<string | null>(null);
  useEffect(() => {
    const entryId = stepFocus.current;
    if (!entryId) return;
    const grip = document.querySelector<HTMLElement>(`[${RECORD_GRIP_ATTRIBUTE}="${entryId}"]`);
    if (grip && document.activeElement !== grip) grip.focus();
  }, [groups]);

  const step = (entryId: string, delta: -1 | 1): void => {
    stepFocus.current = entryId;
    window.setTimeout(() => {
      if (stepFocus.current === entryId) stepFocus.current = null;
    }, 1500);
    void programme.stepWithin(entryId, delta);
  };

  const onDragEnd = (event: DragEndEvent): void => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    void programme.moveWithin(String(active.id), String(over.id));
  };

  const screenReaderInstructions = {
    draggable: t(
      "projects.program.order.keyboard",
      "Strzałki w górę i w dół przesuwają ten utwór w obrębie jego miejsca. Tę kolejność czytają książka nutowa, pulpit i wydruki.",
    ),
  };

  const sentence = useMemo((): string => {
    if (entries.length === 0) return t("projects.program.sentence.empty", "Program nie ma jeszcze utworów.");
    const minutes = programme.totalSeconds > 0 ? Math.max(1, Math.round(programme.totalSeconds / 60)) : 0;
    const parts = [
      t("projects.program.sentence.pieces", { count: entries.length, defaultValue: "{{count}} utworów" }),
      minutes > 0
        ? t("projects.program.sentence.minutes", { count: minutes, defaultValue: "około {{count}} minut muzyki" })
        : null,
      programme.untimedCount > 0
        ? t("projects.program.sentence.untimed", {
            count: programme.untimedCount,
            defaultValue: "{{count}} bez podanego czasu",
          })
        : null,
    ].filter(Boolean);
    return `${parts.join(", ")}.`;
  }, [entries.length, programme.totalSeconds, programme.untimedCount, t]);

  const actsFor = (entry: ProgrammeEntry): ProgramRowActs => ({
    onPlace: isLiturgical ? () => setChoice({ kind: "place", entry }) : undefined,
    onEncore: () =>
      void programme.moveTo(
        entry.id,
        entry.place === ENCORE_PLACE ? (isLiturgical ? UNPLACED_PLACE : MAIN_PLACE) : ENCORE_PLACE,
      ),
    onEdition: () => setChoice({ kind: "edition", entry }),
    onSetEdition: (editionId) => void programme.setEdition(entry, editionId),
    onRemove: () => void programme.remove(entry.id),
  });

  const rowsOf = (group: ProgrammeGroup): React.ReactNode => {
    const unplaced = group.key === UNPLACED_PLACE;
    const rowProps = (entry: ProgrammeEntry) => ({
      projectId,
      entry,
      unplaced,
      acts: actsFor(entry),
    });
    if (!arrangeScope) {
      return group.entries.map((entry) => <ProgramRow key={entry.id} {...rowProps(entry)} />);
    }
    if (group.entries.length < 2) {
      return group.entries.map((entry) => (
        <FixedProgramRow key={entry.id} scope={arrangeScope} {...rowProps(entry)} />
      ));
    }
    return (
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={RECORD_DRAG_MODIFIERS}
        onDragEnd={onDragEnd}
        accessibility={{ container: document.body, screenReaderInstructions }}
      >
        <SortableContext items={group.entries.map((entry) => entry.id)} strategy={verticalListSortingStrategy}>
          {group.entries.map((entry) => (
            <SortableProgramRow
              key={entry.id}
              scope={arrangeScope}
              onStep={(delta) => step(entry.id, delta)}
              {...rowProps(entry)}
            />
          ))}
        </SortableContext>
      </DndContext>
    );
  };

  const columnsOf = (group: ProgrammeGroup): readonly RecordColumn[] =>
    group.key === UNPLACED_PLACE ? PROGRAM_UNPLACED_COLUMNS : PROGRAM_COLUMNS;

  const isBuilding = book?.status === "QUED" || book?.status === "BLDG";
  const bookIsBehind = Boolean(book && book.has_pdf && !book.is_manual_upload && book.is_stale && !isBuilding);
  const inProgramme = useMemo(() => new Set(entries.map((entry) => entry.pieceId)), [entries]);

  return (
    <>
      {!inOrderingMode && (
        <SectionHeadActions>
          <Button
            variant={entries.length === 0 ? "primary" : "outline"}
            className="h-11 flex-1 md:h-10 md:flex-none md:py-0"
            onClick={() => openAdding("")}
          >
            {t("projects.program.add.title", "Dodaj utwór")}
          </Button>
        </SectionHeadActions>
      )}

      <Text as="p" size="md" color="graphite" className="max-w-3xl">
        {sentence}
      </Text>

      {showOrderingEntry && (
        <div className="mt-3 flex justify-end">
          <Button variant="outline" size="touch" onClick={() => setOrdering(true)}>
            {t("projects.program.order.start", "Ustal kolejność")}
          </Button>
        </div>
      )}

      <div className="mt-3">
        {groups.every((group) => group.label !== null) ? (
          <RecordRuns>
            {groups.map((group) => (
              <RecordGroup
                key={group.key}
                label={group.label ?? ""}
                columns={columnsOf(group)}
                reserveActions={arrangeScope !== "mode"}
              >
                {rowsOf(group)}
              </RecordGroup>
            ))}
          </RecordRuns>
        ) : groups.map((group) =>
          group.label === null ? (
            <RecordList
              key={group.key}
              label={t("projects.program.groups.main", "Program")}
              columns={columnsOf(group)}
              className="mt-4"
            >
              {rowsOf(group)}
            </RecordList>
          ) : (
            <RecordGroup
              key={group.key}
              label={group.label}
              columns={columnsOf(group)}
              reserveActions={arrangeScope !== "mode"}
            >
              {rowsOf(group)}
            </RecordGroup>
          ),
        )}
      </div>

      {isLiturgical && programme.emptyMoments.length > 0 && !inOrderingMode && (
        <Text as="p" size="base" color="graphite" className="mt-6 max-w-3xl">
          {t("projects.program.empty_moments.lead", "Bez śpiewu chóru:")}{" "}
          {programme.emptyMoments.map((moment, index) => (
            <React.Fragment key={moment.value}>
              {index > 0 && ", "}
              <button type="button" className={INLINE_ACT} onClick={() => openAdding(moment.value)}>
                {moment.label}
              </button>
            </React.Fragment>
          ))}
          .
        </Text>
      )}

      {bookIsBehind && book && (
        <Text as="p" size="base" color="graphite" className="mt-4 max-w-3xl">
          {book.build_version > 0
            ? t("projects.program.book.stale", "Książka nutowa (wersja {{version}}) nie ma tych zmian.", {
                version: book.build_version,
              })
            : t("projects.program.book.stale_unversioned", "Książka nutowa nie ma tych zmian.")}{" "}
          <Link to={projectHubPath(projectId, "score")} className={INLINE_ACT}>
            {t("projects.program.book.rebuild", "Złóż ją ponownie")}
          </Link>
          .
        </Text>
      )}

      <AnimatePresence>
        {inOrderingMode && (
          <BulkBar
            label={t("projects.program.order.bar_aria", "Kolejność programu")}
            status={
              <Text as="span" size="sm" color="graphite">
                {isLiturgical
                  ? t(
                      "projects.program.order.hint_liturgy",
                      "Przeciągnij uchwyt w obrębie momentu. Tę kolejność czytają książka nutowa, pulpit i wydruki.",
                    )
                  : t(
                      "projects.program.order.hint",
                      "Przeciągnij uchwyt. Tę kolejność czytają książka nutowa, pulpit i wydruki.",
                    )}
              </Text>
            }
            actions={
              <Button variant="primary" onClick={() => setOrdering(false)}>
                {t("projects.program.order.done", "Gotowe")}
              </Button>
            }
          />
        )}
      </AnimatePresence>

      {isAdding && (
        <AddToProgramDialog
          pieces={programme.pieces}
          inProgramme={inProgramme}
          moments={programme.moments}
          moment={momentToAdd}
          onMomentChange={changeMoment}
          addingPieceId={programme.addingPieceId}
          onAdd={(pieceId) => void programme.add(pieceId, placeToAdd(momentToAdd))}
          onNewPiece={(title) => {
            setNewPiece({ title, moment: momentToAdd });
            closeAdding();
          }}
          onClose={closeAdding}
        />
      )}

      {newPiece && (
        <NewPieceDialog
          initialTitle={newPiece.title}
          onCreated={(piece) => void programme.add(String(piece.id), placeToAdd(newPiece.moment))}
          onClose={() => setNewPiece(null)}
        />
      )}

      {choice?.kind === "place" && (
        <ProgramChoiceDialog
          title={t("projects.program.place.title", "Miejsce w liturgii")}
          pieceTitle={choice.entry.title}
          value={choice.entry.item.liturgical_slot ?? ""}
          options={programme.moments.map((moment) => ({ value: moment.value, label: moment.label }))}
          placeholder={t("projects.program.row.choose_place", "Wybierz miejsce")}
          hint={t(
            "projects.program.place.hint",
            "Utwór stanie na końcu wybranego momentu: tam znajdą go książka nutowa, pulpit i wydruki.",
          )}
          onSave={(moment) => programme.moveTo(choice.entry.id, moment)}
          onClose={() => setChoice(null)}
        />
      )}

      {choice?.kind === "edition" && (
        <ProgramChoiceDialog
          title={t("projects.program.edition.title", "Wydanie")}
          pieceTitle={choice.entry.title}
          value={choice.entry.edition?.id ?? ""}
          options={choice.entry.editions.map((link) => ({ value: link.id, label: formatEditionLabel(link) }))}
          placeholder={t("projects.program.edition.title", "Wydanie")}
          hint={t(
            "projects.program.edition.hint",
            "Z tego wydania śpiewa chór: z niego składa się książka nutowa, a divisi i ścieżki do ćwiczeń idą za nim.",
          )}
          onSave={(editionId) => programme.setEdition(choice.entry, editionId)}
          onClose={() => setChoice(null)}
        />
      )}

      <AutosaveStatus isSaving={programme.isSaving} />
    </>
  );
}
