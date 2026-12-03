/**
 * @file CastSeatDialog.tsx
 * @description `Miejsce w składzie…`, from a cast row's `⋯`: the seat a
 * singer takes in this concert's line-up. It names the section they stand in
 * here and the line the divisi fill puts them on; without one, both are read
 * off their voice. The picker lists the line-up's whole vocabulary in score
 * order, each line with its index ("Alt 1").
 * @module features/projects/components/CastSeatDialog
 */

import React, { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import type { VoiceLine } from "@/shared/types";
import { SheetDialog } from "@/shared/ui/composites/SheetDialog";
import { Button } from "@/shared/ui/primitives/Button";
import { Select, type SelectOption } from "@/shared/ui/primitives/Select";
import { Text } from "@/shared/ui/primitives/typography";

interface CastSeatDialogProps {
  readonly name: string;
  readonly seat: VoiceLine | "";
  readonly options: readonly SelectOption[];
  readonly onSave: (seat: VoiceLine | "") => Promise<void>;
  readonly onClose: () => void;
}

export const CastSeatDialog = ({ name, seat, options, onSave, onClose }: CastSeatDialogProps): React.JSX.Element => {
  const { t } = useTranslation();
  const formId = useId();
  const [value, setValue] = useState<string>(seat);
  const [isSaving, setIsSaving] = useState(false);

  const submit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (value === seat) {
      onClose();
      return;
    }
    setIsSaving(true);
    await onSave(value as VoiceLine | "");
    setIsSaving(false);
    onClose();
  };

  return (
    <SheetDialog
      isOpen
      onClose={onClose}
      isBusy={isSaving}
      isDirty={value !== seat}
      size="sm"
      title={t("projects.cast.seat.title", "Miejsce w składzie")}
      description={name}
      footer={
        <>
          <Button type="button" variant="ghost" casing="sentence" onClick={onClose} disabled={isSaving}>
            {t("common.actions.cancel", "Anuluj")}
          </Button>
          <Button type="submit" form={formId} variant="primary" casing="sentence" isLoading={isSaving}>
            {t("common.actions.save", "Zapisz")}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={(event) => void submit(event)} className="flex flex-col gap-3">
        <Select
          options={options}
          value={value}
          onValueChange={setValue}
          placeholder={t("projects.cast.seat.clear", "Z typu głosu")}
          clearLabel={t("projects.cast.seat.clear", "Z typu głosu")}
          ariaLabel={t("projects.cast.seat.aria", "Miejsce w składzie: {{name}}", { name })}
        />
        <Text as="p" size="sm" color="muted">
          {t(
            "projects.cast.seat.hint",
            "Sekcja tej osoby w tym koncercie i linia, na którą trafi przy uzupełnianiu divisi. Bez miejsca obie wynikają z typu głosu.",
          )}
        </Text>
      </form>
    </SheetDialog>
  );
};
