/**
 * @file LogisticsTab.tsx
 * @description Stroje: the sizes the management orders concert attire by
 * (clothing, shoe, height). Catering and dietary fields were dropped on both
 * sides on purpose: allergy data is a GDPR art. 9 special category the ensemble
 * chose not to hold, and catering is coordinated outside the panel.
 * @module features/settings/components/LogisticsTab
 */

import { useTranslation } from "react-i18next";

import { Input } from "@ui/primitives/Input";
import { Select } from "@ui/primitives/Select";
import { useLogisticsSettings } from "../hooks/useLogisticsSettings";
import { SettingsSaveFooter } from "./SettingsSaveFooter";
import { SettingsLoading, SettingsSection } from "./SettingsSection";

/** Confection sizing — the labels are the international scale, not copy. */
const CLOTHING_SIZES = ["XS", "S", "M", "L", "XL", "XXL"].map((size) => ({
  value: size.toLowerCase(),
  label: size,
}));

export const LogisticsTab = () => {
  const { t } = useTranslation();
  const { formData, isFetching, isPending, isDirty, status, handleChange, handleSubmit } = useLogisticsSettings();

  if (isFetching) return <SettingsLoading />;

  return (
    <SettingsSection
      id="logistics"
      lede={t("settings.logistics.subtitle", "Rozmiary, według których zespół zamawia stroje koncertowe.")}
    >
      <form onSubmit={handleSubmit} className="space-y-10">
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          <Select
            label={t("settings.logistics.clothing_size", "Rozmiar ubrań")}
            value={formData.clothing_size}
            onValueChange={(value) => handleChange("clothing_size", value)}
            placeholder={t("common.actions.select", "Wybierz")}
            clearLabel={t("settings.logistics.clothing_size_clear", "Nie podaję")}
            options={CLOTHING_SIZES}
          />
          <Input
            label={t("settings.logistics.shoe_size", "Rozmiar buta (EU)")}
            placeholder={t("settings.logistics.shoe_size_placeholder", "Np. 42")}
            value={formData.shoe_size}
            onChange={(e) => handleChange("shoe_size", e.target.value)}
          />
          <Input
            type="number"
            label={t("settings.logistics.height", "Wzrost (cm)")}
            placeholder={t("settings.logistics.height_placeholder", "Np. 175")}
            value={formData.height_cm}
            onChange={(e) => handleChange("height_cm", e.target.value)}
          />
        </div>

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
