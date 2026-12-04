/**
 * @file ProgramChoiceDialog.tsx
 * @description One choice about one piece of the programme, from its row's
 * `⋯` or its dashed `Wybierz miejsce`: the moment of the rite it is sung at
 * (`Miejsce w liturgii…`), or the edition the programme sings from
 * (`Wydanie…`, for the widths where the edition's column is dropped). The
 * piece's title names what is being decided; a line under the picker says what
 * the choice changes.
 * @module features/projects/components/ProgramChoiceDialog
 */

import React, { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { SheetDialog } from "@/shared/ui/composites/SheetDialog";
import { Button } from "@/shared/ui/primitives/Button";
import { Select, type SelectOption } from "@/shared/ui/primitives/Select";
import { Text } from "@/shared/ui/primitives/typography";

interface ProgramChoiceDialogProps {
  readonly title: string;
  /** The piece the choice is about. */
  readonly pieceTitle: string;
  readonly value: string;
  readonly options: readonly SelectOption[];
  readonly placeholder: string;
  readonly hint: string;
  readonly onSave: (value: string) => Promise<void>;
  readonly onClose: () => void;
}

export const ProgramChoiceDialog = ({
  title,
  pieceTitle,
  value: initial,
  options,
  placeholder,
  hint,
  onSave,
  onClose,
}: ProgramChoiceDialogProps): React.JSX.Element => {
  const { t } = useTranslation();
  const formId = useId();
  const [value, setValue] = useState(initial);
  const [isSaving, setIsSaving] = useState(false);

  const submit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (value === initial || value === "") {
      onClose();
      return;
    }
    setIsSaving(true);
    await onSave(value);
    setIsSaving(false);
    onClose();
  };

  return (
    <SheetDialog
      isOpen
      onClose={onClose}
      isBusy={isSaving}
      isDirty={value !== initial}
      size="sm"
      title={title}
      description={pieceTitle}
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
          placeholder={placeholder}
          ariaLabel={`${title}: ${pieceTitle}`}
          autoFocus
        />
        <Text as="p" size="sm" color="muted">
          {hint}
        </Text>
      </form>
    </SheetDialog>
  );
};
