/**
 * @file CrewRoleDialog.tsx
 * @description `Rola…`, from a booking's `⋯` on Ekipa: what a collaborator
 * does on this concert ("Akustyk FOH"). It leads their byline in place of the
 * specialty; emptied, the specialty stands again.
 * @module features/projects/components/CrewRoleDialog
 */

import React, { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { SheetDialog } from "@/shared/ui/composites/SheetDialog";
import { Button } from "@/shared/ui/primitives/Button";
import { Input } from "@/shared/ui/primitives/Input";

interface CrewRoleDialogProps {
  readonly name: string;
  readonly role: string;
  readonly onSave: (role: string) => Promise<void>;
  readonly onClose: () => void;
}

export const CrewRoleDialog = ({ name, role, onSave, onClose }: CrewRoleDialogProps): React.JSX.Element => {
  const { t } = useTranslation();
  const formId = useId();
  const [value, setValue] = useState(role);
  const [isSaving, setIsSaving] = useState(false);

  const submit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const next = value.trim();
    if (next === role) {
      onClose();
      return;
    }
    setIsSaving(true);
    await onSave(next);
    setIsSaving(false);
    onClose();
  };

  return (
    <SheetDialog
      isOpen
      onClose={onClose}
      isBusy={isSaving}
      isDirty={value.trim() !== role}
      size="sm"
      title={t("projects.crew.role.title", "Rola na tym koncercie")}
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
      <form id={formId} onSubmit={(event) => void submit(event)}>
        <Input
          autoFocus
          value={value}
          maxLength={150}
          onChange={(event) => setValue(event.target.value)}
          placeholder={t("projects.crew.card.role_placeholder", "np. Akustyk FOH")}
          aria-label={t("projects.crew.card.role_aria", "Rola na tym koncercie: {{name}}", { name })}
        />
      </form>
    </SheetDialog>
  );
};
