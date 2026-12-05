/**
 * @file SettingsSaveFooter.tsx
 * @description A settings form's foot: its outcome, then its one save. The
 * save is the page's gold only while there is something to save; at rest it is
 * an outline that does nothing, so the gold appears with the first change
 * (`.ai/04` § Inside the sheet, "Gold follows the state").
 * @module features/settings/components/SettingsSaveFooter
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/shared/ui/primitives/Button";
import { SettingsOutcome } from "./SettingsSection";

interface SettingsSaveFooterProps {
  readonly isDirty: boolean;
  readonly isPending: boolean;
  readonly showSuccess: boolean;
  /** The failure the last save met, said beside the button. */
  readonly error?: string;
}

export const SettingsSaveFooter = ({
  isDirty,
  isPending,
  showSuccess,
  error,
}: SettingsSaveFooterProps): React.JSX.Element => {
  const { t } = useTranslation();

  return (
    <div className="flex flex-wrap items-center justify-end gap-x-5 gap-y-3 border-t border-hairline pt-5">
      {error ? (
        <SettingsOutcome tone="failed">{error}</SettingsOutcome>
      ) : (
        showSuccess && !isDirty && <SettingsOutcome tone="done">{t("common.state.saved", "Zapisano")}</SettingsOutcome>
      )}
      <Button type="submit" variant={isDirty ? "primary" : "outline"} isLoading={isPending} disabled={!isDirty}>
        {t("common.actions.save", "Zapisz zmiany")}
      </Button>
    </div>
  );
};
