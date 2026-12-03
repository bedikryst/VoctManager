/**
 * @file CallDialog.tsx
 * @description `Kto jest wezwany…`, a coming evening's call changed after it
 * was created: from the evening's own `⋯` and from its row's `⋯` on Terminy
 * and in Kalendarz. The choice is `CallPicker`'s, as at creation, and the
 * dialog adds the one fact creation leaves at its default: whether the
 * evening is mandatory. One PATCH writes the four fields together.
 * @module features/projects/components/CallDialog
 */

import React, { Suspense, useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { SheetDialog } from "@/shared/ui/composites/SheetDialog";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { Button } from "@/shared/ui/primitives/Button";
import { Checkbox } from "@/shared/ui/primitives/Checkbox";
import { Text } from "@/shared/ui/primitives/typography";

import { useUpdateRehearsal } from "../api/project.rehearsal.mutations";
import { CallPicker, callFieldsOf, callValueOf, isCallEmpty, type CallValue } from "./CallPicker";

/** What the dialog reads of the evening: its call as stored. */
export interface CallableEvening {
  readonly id: string;
  readonly is_mandatory: boolean;
  readonly called_sections?: string;
  readonly calls_instrumentalists?: boolean;
  readonly invited_participations?: readonly string[];
}

interface CallDialogProps {
  readonly projectId: string;
  readonly evening: CallableEvening;
  /** What the evening is, for the dialog's description ("Próba 3 z 5, 2 grudnia"). */
  readonly description: string;
  readonly isOpen: boolean;
  readonly onClose: () => void;
}

export const CallDialog = ({ projectId, evening, description, isOpen, onClose }: CallDialogProps): React.JSX.Element => {
  const { t } = useTranslation();
  const formId = useId();
  const update = useUpdateRehearsal(projectId);
  const [draft, setDraft] = useState<{ readonly call: CallValue; readonly mandatory: boolean } | null>(null);
  const values = draft ?? { call: callValueOf(evening), mandatory: evening.is_mandatory };

  const close = (): void => {
    onClose();
    setDraft(null);
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (isCallEmpty(values.call) || update.isPending) return;
    if (draft === null) {
      close();
      return;
    }
    try {
      await update.mutateAsync({
        id: evening.id,
        data: { ...callFieldsOf(values.call), is_mandatory: values.mandatory },
      });
      close();
    } catch {
      // `useUpdateRehearsal` toasts the refusal itself; the dialog keeps the choice.
    }
  };

  return (
    <SheetDialog
      isOpen={isOpen}
      onClose={close}
      isBusy={update.isPending}
      size="md"
      title={t("projects.rehearsals.call.title", "Kto jest wezwany")}
      description={description}
      footer={
        <>
          <Button type="button" variant="ghost" casing="sentence" onClick={close} disabled={update.isPending}>
            {t("common.actions.cancel", "Anuluj")}
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            casing="sentence"
            isLoading={update.isPending}
            disabled={isCallEmpty(values.call)}
          >
            {t("common.actions.save", "Zapisz")}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
        <Suspense fallback={<EtherealLoader fullHeight={false} />}>
          <CallPicker
            projectId={projectId}
            value={values.call}
            onChange={(patch) => setDraft({ ...values, call: { ...values.call, ...patch } })}
          />
        </Suspense>
        <div className="border-t border-hairline pt-4">
          <label className="flex w-fit cursor-pointer items-center gap-2.5">
            <Checkbox
              checked={values.mandatory}
              onChange={(event) => setDraft({ ...values, mandatory: event.target.checked })}
            />
            <Text as="span" size="sm" weight="medium">
              {t("projects.rehearsals.call.mandatory", "Obecność obowiązkowa")}
            </Text>
          </label>
        </div>
      </form>
    </SheetDialog>
  );
};
