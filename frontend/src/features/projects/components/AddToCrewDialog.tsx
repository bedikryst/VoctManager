/**
 * @file AddToCrewDialog.tsx
 * @description `Dodaj do ekipy`: the collaborator base still unbooked on this
 * project, as a dialog over Ekipa, with a search by name, company or
 * specialty and `Dodaj` per row. `Nowy współpracownik` stands at its foot,
 * for a person the base does not hold yet. `CrewPoolRow` is also the row
 * Ekipa lists under its crew while the base is small; its facts fill the
 * base's columns (`CREW_COLUMNS`), which in the dialog's width all read in the
 * byline.
 * @module features/projects/components/AddToCrewDialog
 */

import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";

import { CREW_COLUMNS, crewFacts } from "@/features/crew/components/CrewRow";
import { getCrewSpecialtyOption } from "@/features/crew/constants/crewSpecialties";
import { foldDiacritics } from "@/shared/lib/text";
import type { Collaborator } from "@/shared/types";
import { RecordList, RecordRow } from "@/shared/ui/composites/RecordList";
import { SheetDialog } from "@/shared/ui/composites/SheetDialog";
import { useHappenedHere } from "@/shared/lib/useHappenedHere";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { Button } from "@/shared/ui/primitives/Button";
import { Input } from "@/shared/ui/primitives/Input";

export const CrewPoolRow = ({
  person,
  isBusy,
  onAdd,
}: {
  readonly person: Collaborator;
  readonly isBusy: boolean;
  readonly onAdd: () => void;
}): React.JSX.Element => {
  const { t } = useTranslation();
  const name = `${person.first_name} ${person.last_name}`.trim();
  const specialty = getCrewSpecialtyOption(t, person.specialty);
  const SpecialtyIcon = specialty.icon;

  return (
    <RecordRow
      title={name}
      voice="name"
      leading={
        <span className="flex size-9 items-center justify-center text-ethereal-graphite">
          <SpecialtyIcon size={18} strokeWidth={1.75} aria-hidden="true" />
        </span>
      }
      meta={crewFacts(t, person)}
      actions={
        <Button
          variant="outline"
          size="sm"
          isLoading={isBusy}
          onClick={onAdd}
          aria-label={t("projects.crew.card.add_aria", "Dodaj {{name}} do ekipy", { name })}
        >
          {t("projects.crew.add.one", "Dodaj")}
        </Button>
      }
    />
  );
};

interface AddToCrewDialogProps {
  readonly pool: readonly Collaborator[];
  readonly processingId: string | null;
  readonly onAdd: (collaboratorId: string) => void;
  readonly onNew: () => void;
  readonly onClose: () => void;
}

export const AddToCrewDialog = ({
  pool,
  processingId,
  onAdd,
  onNew,
  onClose,
}: AddToCrewDialogProps): React.JSX.Element => {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");

  const found = useMemo(() => {
    const needle = foldDiacritics(query.trim());
    if (!needle) return pool;
    return pool.filter((person) =>
      foldDiacritics(
        `${person.first_name} ${person.last_name} ${person.company_name ?? ""} ${getCrewSpecialtyOption(t, person.specialty).label}`,
      ).includes(needle),
    );
  }, [pool, query, t]);
  // Ruled when this viewer adds the last collaborator, not when the dialog opens on a full crew.
  const crewHere = useHappenedHere(pool.length === 0);

  return (
    <SheetDialog
      isOpen
      onClose={onClose}
      size="lg"
      title={t("projects.crew.add.title", "Dodaj do ekipy")}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onNew}>
            {t("projects.crew.add.new", "Nowy współpracownik")}
          </Button>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("projects.crew.add.done", "Gotowe")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Input
          type="search"
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          leftIcon={<Search size={16} aria-hidden="true" />}
          placeholder={t("projects.crew.search_placeholder", "Szukaj po nazwisku, firmie lub specjalizacji...")}
          aria-label={t("projects.crew.search_placeholder", "Szukaj po nazwisku, firmie lub specjalizacji...")}
        />
        {found.length > 0 ? (
          <RecordList label={t("projects.crew.add.title", "Dodaj do ekipy")} columns={CREW_COLUMNS}>
            {found.map((person) => (
              <CrewPoolRow
                key={person.id}
                person={person}
                isBusy={processingId === String(person.id)}
                onAdd={() => onAdd(String(person.id))}
              />
            ))}
          </RecordList>
        ) : (
          <StatePanel
            variant="inline"
            className="py-10"
            sign={query.trim() ? undefined : { kind: "final", ruled: crewHere }}
            icon={<Search size={24} aria-hidden="true" />}
            title={
              query.trim()
                ? t("projects.crew.empty_no_matches", "Brak wyników")
                : t("projects.crew.empty_available", "Cała baza jest już w ekipie")
            }
          />
        )}
      </div>
    </SheetDialog>
  );
};
