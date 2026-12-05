/**
 * @file SettingsSection.tsx
 * @description The page every settings section opens as: its name under
 * `Ustawienia` (`SheetHead`, the name the index gives it), one muted sentence
 * on what the section holds, then its `FormSection`s on the sheet. Also the
 * section's loading state, and the line a form writes its outcome in: a
 * sentence in ink for a success, in crimson for a failure, never a box.
 * @module features/settings/components/SettingsSection
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { SheetHead } from "@/shared/ui/composites/SheetHead";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { Text } from "@/shared/ui/primitives/typography";
import { SETTINGS_SECTIONS, type SettingsSectionId } from "../constants/sections";

interface SettingsSectionProps {
  readonly id: SettingsSectionId;
  readonly lede?: string;
  /** The section's act beside its title, if it has one. */
  readonly actions?: React.ReactNode;
  readonly children: React.ReactNode;
}

export const SettingsSection = ({ id, lede, actions, children }: SettingsSectionProps): React.JSX.Element => {
  const { t } = useTranslation();
  const def = SETTINGS_SECTIONS.find((each) => each.id === id);
  return (
    <>
      <SheetHead
        over={t("settings.page.title", "Ustawienia")}
        title={def ? t(def.labelKey, def.labelFallback) : id}
        actions={actions}
      />
      {lede && (
        <Text color="muted" className="-mt-1.5 mb-9 max-w-2xl">
          {lede}
        </Text>
      )}
      <div className="space-y-10">{children}</div>
    </>
  );
};

export const SettingsLoading = (): React.JSX.Element => (
  <div className="flex min-h-80 items-center justify-center">
    <EtherealLoader fullHeight={false} />
  </div>
);

interface SettingsOutcomeProps {
  readonly tone: "done" | "failed";
  readonly children: React.ReactNode;
}

export const SettingsOutcome = ({ tone, children }: SettingsOutcomeProps): React.JSX.Element => (
  <Text
    as="p"
    size="sm"
    color={tone === "failed" ? "crimson" : "default"}
    role={tone === "failed" ? "alert" : "status"}
  >
    {children}
  </Text>
);
