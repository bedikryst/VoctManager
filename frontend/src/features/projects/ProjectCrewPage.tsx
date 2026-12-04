/**
 * @file ProjectCrewPage.tsx
 * @description Ekipa: who runs this concert from the technical side (`.ai/04`
 * § Inside the sheet). The crew is a list on the sheet, each row
 * Zespół → Ekipa's own (`CrewRow`) as a booking: the specialty's glyph in
 * graphite, the role on this concert (else the specialty) and the company,
 * `Wstępnie` until the booking is confirmed by hand, since crew have no
 * accounts to answer from. A row opens the collaborator's editor; its `⋯`
 * holds the booking's status, its role, the contact and the removal.
 *
 * Under the crew, `Z bazy współpracowników` lists the unbooked with `Dodaj`
 * while the base is small (eight or fewer), with `Nowy współpracownik` as its
 * act; a larger base is searched from the head's `Dodaj do ekipy`, gold only
 * while the crew is empty.
 * @module features/projects/ProjectCrewPage
 */

import React, { useState } from "react";
import { useOutletContext } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { CrewEditorPanel } from "@/features/crew/components/CrewEditorPanel";
import { CrewRow } from "@/features/crew/components/CrewRow";
import type { Collaborator } from "@/shared/types";
import { AutosaveStatus } from "@/shared/ui/composites/AutosaveStatus";
import { RecordList } from "@/shared/ui/composites/RecordList";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { Button } from "@/shared/ui/primitives/Button";
import { Text } from "@/shared/ui/primitives/typography";

import type { ProjectHubContext } from "./ProjectHubLayout";
import { AddToCrewDialog, CrewPoolRow } from "./components/AddToCrewDialog";
import { CrewRoleDialog } from "./components/CrewRoleDialog";
import { SectionHeadActions } from "./components/SectionHeadActions";
import { useCrewAssignments, type CrewMemberEntry } from "./editors/hooks/useCrewAssignments";

/** The base is listed under the crew up to this size; beyond it the head's dialog searches it. */
const POOL_LISTED_UP_TO = 8;

export default function ProjectCrewPage(): React.JSX.Element {
  const { t } = useTranslation();
  const { project } = useOutletContext<ProjectHubContext>();
  const { crew, pool, isBaseEmpty, isMutating, processingId, assign, remove, setRole, setConfirmed } =
    useCrewAssignments(String(project.id));

  const [isAdding, setAdding] = useState(false);
  const [roleOf, setRoleOf] = useState<CrewMemberEntry | null>(null);
  const [editor, setEditor] = useState<{ readonly person: Collaborator | null } | null>(null);

  const openEditor = (person: Collaborator | null): void => {
    setAdding(false);
    setEditor({ person });
  };

  return (
    <>
      <SectionHeadActions>
        <Button
          variant={crew.length === 0 ? "primary" : "outline"}
          casing="sentence"
          className="h-11 flex-1 md:h-10 md:flex-none md:py-0"
          onClick={() => setAdding(true)}
        >
          {t("projects.crew.add.title", "Dodaj do ekipy")}
        </Button>
      </SectionHeadActions>

      {crew.length > 0 ? (
        <RecordList label={t("projects.editor.tabs.crew", "Ekipa")}>
          {crew.map((entry) => (
            <CrewRow
              key={entry.assignmentId}
              person={entry.person}
              onOpen={openEditor}
              booking={{
                role: entry.role,
                confirmed: entry.status === "CON",
                isBusy: processingId === entry.assignmentId,
                onToggleConfirmed: () => void setConfirmed(entry.assignmentId, entry.status !== "CON"),
                onEditRole: () => setRoleOf(entry),
                onRemove: () => void remove(entry.assignmentId),
              }}
            />
          ))}
        </RecordList>
      ) : (
        <Text as="p" size="md" color="graphite" className="max-w-3xl">
          {t(
            "projects.crew.empty",
            "Nikt jeszcze nie obsługuje tego wydarzenia. Ekipa nie dostaje kont ani powiadomień: to notatka produkcyjna.",
          )}
        </Text>
      )}

      <section className="mt-10">
        <SectionLabel
          count={pool.length > 0 ? pool.length : undefined}
          action={
            <Button variant="ghost" size="sm" casing="sentence" onClick={() => openEditor(null)}>
              {t("projects.crew.add.new", "Nowy współpracownik")}
            </Button>
          }
        >
          {t("projects.crew.pool.title", "Z bazy współpracowników")}
        </SectionLabel>
        {pool.length === 0 ? (
          <Text as="p" size="sm" color="muted">
            {isBaseEmpty
              ? t("projects.crew.empty_base", "Baza współpracowników jest pusta")
              : t("projects.crew.empty_available", "Cała baza jest już w ekipie")}
          </Text>
        ) : pool.length <= POOL_LISTED_UP_TO ? (
          <RecordList label={t("projects.crew.pool.title", "Z bazy współpracowników")}>
            {pool.map((person) => (
              <CrewPoolRow
                key={person.id}
                person={person}
                isBusy={processingId === String(person.id)}
                onAdd={() => void assign(String(person.id))}
              />
            ))}
          </RecordList>
        ) : (
          <Text as="p" size="sm" color="muted">
            {t("projects.crew.pool.many", "Wyszukasz je przez „Dodaj do ekipy”.")}
          </Text>
        )}
      </section>

      {isAdding && (
        <AddToCrewDialog
          pool={pool}
          processingId={processingId}
          onAdd={(collaboratorId) => void assign(collaboratorId)}
          onNew={() => openEditor(null)}
          onClose={() => setAdding(false)}
        />
      )}

      {roleOf && (
        <CrewRoleDialog
          name={`${roleOf.person.first_name} ${roleOf.person.last_name}`.trim()}
          role={roleOf.role}
          onSave={(role) => setRole(roleOf.assignmentId, role)}
          onClose={() => setRoleOf(null)}
        />
      )}

      <CrewEditorPanel isOpen={editor !== null} onClose={() => setEditor(null)} person={editor?.person ?? null} />
      <AutosaveStatus isSaving={isMutating} />
    </>
  );
}
