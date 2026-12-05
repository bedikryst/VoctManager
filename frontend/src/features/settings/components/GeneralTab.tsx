/**
 * @file GeneralTab.tsx
 * @description Profil: the member's name and phone, the sign-in e-mail (read
 * here, changed in Logowanie, where the password confirms it), the singer's own
 * vocal range (a section that exists only under its rollout flag), and how the
 * panel speaks to them: language, the pitch notation a manager reads vocal
 * ranges in, timezone, salutation. One form and one save; the voice and role
 * stand in the index's identity.
 * @module features/settings/components/GeneralTab
 */

import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { FormSection } from "@ui/composites/FormSection";
import { Input } from "@ui/primitives/Input";
import { Select } from "@ui/primitives/Select";
import { Text } from "@ui/primitives/typography";
import type { PitchNotationPreference } from "@/shared/lib/music/pitchNotation";
import { VocalRangeSettingsRow } from "@/features/vocal-range/components/VocalRangeSettingsRow";
import { settingsPath } from "../constants/sections";
import { useGeneralSettings } from "../hooks/useGeneralSettings";
import { SettingsSaveFooter } from "./SettingsSaveFooter";
import { SettingsLoading, SettingsSection } from "./SettingsSection";

/** Each language names itself — the one label set i18n must never touch. */
const LANGUAGE_OPTIONS = [
  { value: "pl", label: "Polski" },
  { value: "en", label: "English" },
  { value: "fr", label: "Français" },
];

/**
 * "Follow the language" is stored as "", which a select item may not carry
 * (Radix reserves it for "nothing selected"). It rides this value in the field
 * and turns back into "" on its way into the form.
 */
const FOLLOW_LANGUAGE = "language";

const TIMEZONES = [
  { value: "UTC", label: "UTC" },
  { value: "Europe/Warsaw", label: "Europe / Warsaw" },
  { value: "Europe/Berlin", label: "Europe / Berlin" },
  { value: "Europe/Paris", label: "Europe / Paris" },
  { value: "Europe/London", label: "Europe / London" },
  { value: "America/New_York", label: "America / New York" },
];

const HINT_CLASS = "mt-1.5";

export const GeneralTab = () => {
  const { t } = useTranslation();

  const salutationOptions = [
    { value: "N", label: t("common.salutation.neutral", "Neutralna") },
    { value: "F", label: t("common.salutation.feminine", "Kobieca") },
    { value: "M", label: t("common.salutation.masculine", "Męska") },
  ];
  // The Polish notation is the German one too (h, b, cis, a¹), so its label
  // names both: a German reader has no other way to find it.
  const notationOptions: readonly {
    value: string;
    label: string;
    stored: PitchNotationPreference;
  }[] = [
    {
      value: FOLLOW_LANGUAGE,
      stored: "",
      label: t("settings.general.pitch_notation.follow_language", "Według języka"),
    },
    {
      value: "polish",
      stored: "polish",
      label: t("settings.general.pitch_notation.polish", "Polski i niemiecki (a¹)"),
    },
    {
      value: "international",
      stored: "international",
      label: t("settings.general.pitch_notation.international", "Międzynarodowy (A4)"),
    },
    {
      value: "french",
      stored: "french",
      label: t("settings.general.pitch_notation.french", "Francuski (la3)"),
    },
  ];
  const {
    formData,
    user,
    isFetching,
    isPending,
    isDirty,
    status,
    handleChange,
    handleProfileChange,
    handleSubmit,
  } = useGeneralSettings();

  if (isFetching) return <SettingsLoading />;

  return (
    <SettingsSection
      id="profile"
      lede={t("settings.general.subtitle", "Jak się nazywasz, jak się z Tobą skontaktować i w jakim języku mówi do Ciebie panel.")}
    >
      <form onSubmit={handleSubmit} className="space-y-10">
        <FormSection heading={t("settings.general.contact_title", "Dane kontaktowe")}>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <Input
              label={t("settings.general.firstName", "Imię")}
              value={formData.first_name}
              onChange={(e) => handleChange("first_name", e.target.value)}
              autoComplete="given-name"
            />
            <Input
              label={t("settings.general.lastName", "Nazwisko")}
              value={formData.last_name}
              onChange={(e) => handleChange("last_name", e.target.value)}
              autoComplete="family-name"
            />
            <Input
              label={t("settings.general.phone", "Numer telefonu")}
              value={formData.profile.phone_number}
              onChange={(e) => handleProfileChange("phone_number", e.target.value)}
              autoComplete="tel"
            />
            <div>
              <Input
                label={t("settings.general.email_label", "Adres e-mail (login)")}
                value={user?.email ?? ""}
                readOnly
              />
              <Text as="p" size="sm" color="muted" className={HINT_CLASS}>
                <Link
                  to={settingsPath("security")}
                  className="rounded-chip text-ethereal-ink underline decoration-hairline-strong underline-offset-4 outline-none transition-colors hover:decoration-ethereal-ink focus-ring"
                >
                  {t("settings.general.email_cta", "Adres zmienisz w Logowaniu")}
                </Link>
              </Text>
            </div>
          </div>
        </FormSection>

        <VocalRangeSettingsRow />

        <FormSection heading={t("settings.general.preferencesTitle", "Język i zapis")}>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <Select
              label={t("settings.general.language", "Język interfejsu")}
              value={formData.profile.language}
              onValueChange={(value) => handleProfileChange("language", value)}
              options={LANGUAGE_OPTIONS}
            />

            {/* Managers only: they read every singer's range across the
                panel. A chorister sees their own range only on the singer's
                screen, which also names each note in all three notations. */}
            {user?.profile?.is_manager && (
              <div>
                <Select
                  label={t("settings.general.pitch_notation.label", "Zapis wysokości dźwięków")}
                  value={formData.profile.pitch_notation || FOLLOW_LANGUAGE}
                  onValueChange={(value) => {
                    const option = notationOptions.find((each) => each.value === value);
                    if (option) handleProfileChange("pitch_notation", option.stored);
                  }}
                  options={notationOptions}
                />
                <Text as="p" size="sm" color="muted" className={HINT_CLASS}>
                  {t("settings.general.pitch_notation.hint", "W tym zapisie zobaczysz skale głosu w całym panelu.")}
                </Text>
              </div>
            )}

            <Select
              label={t("settings.general.timezone", "Strefa czasowa")}
              value={formData.profile.timezone}
              onValueChange={(value) => handleProfileChange("timezone", value)}
              options={TIMEZONES}
            />

            <div>
              <Select
                label={t("common.salutation.label", "Forma zwrotu")}
                value={formData.profile.salutation}
                onValueChange={(value) => handleProfileChange("salutation", value)}
                options={salutationOptions}
              />
              <Text as="p" size="sm" color="muted" className={HINT_CLASS}>
                {t("common.salutation.settings_hint", "Używana tylko w powitaniach w e-mailach i powiadomieniach.")}
              </Text>
            </div>
          </div>
        </FormSection>

        <SettingsSaveFooter
          isDirty={isDirty}
          isPending={isPending}
          showSuccess={status.type === "success"}
          error={status.type === "error" ? status.message : undefined}
        />
      </form>
    </SettingsSection>
  );
};
