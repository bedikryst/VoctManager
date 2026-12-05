/**
 * @file sections.ts
 * @description The settings' sections: their ids, which double as the address
 * (`/panel/settings/:section`, so every section is deep-linkable), their names,
 * and the runs the index parts with a rule: the account (profile, sign-in),
 * what the account does day to day (notifications, the calendar feed, the
 * wardrobe sizes, this device), and its data. One name per section, said the
 * same in the index, the phone's tabs and the page's title.
 * @module features/settings/constants/sections
 */

export type SettingsSectionId =
  | "profile"
  | "security"
  | "notifications"
  | "calendar"
  | "logistics"
  | "app"
  | "privacy";

export interface SettingsSectionDef {
  readonly id: SettingsSectionId;
  readonly labelKey: string;
  readonly labelFallback: string;
}

const section = (id: SettingsSectionId, labelFallback: string): SettingsSectionDef => ({
  id,
  labelKey: `settings.sections.${id}.label`,
  labelFallback,
});

export const SETTINGS_RUNS: readonly (readonly SettingsSectionDef[])[] = [
  [section("profile", "Profil"), section("security", "Logowanie")],
  [
    section("notifications", "Powiadomienia"),
    section("calendar", "Kalendarz"),
    section("logistics", "Stroje"),
    section("app", "Aplikacja"),
  ],
  [section("privacy", "Prywatność")],
];

export const SETTINGS_SECTIONS: readonly SettingsSectionDef[] = SETTINGS_RUNS.flat();

export const SETTINGS_BASE = "/panel/settings";

export const settingsPath = (id: SettingsSectionId): string => `${SETTINGS_BASE}/${id}`;

export const isSettingsSection = (value: string | undefined): value is SettingsSectionId =>
  SETTINGS_SECTIONS.some((each) => each.id === value);
