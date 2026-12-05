/**
 * @file SeasonCalendarSection.tsx
 * @description The manager's whole-season subscription, the last section of
 * Kalendarz. A second calendar rather than a widening of the first: on the
 * phone it is a layer of its own, with its own colour and checkbox, so hiding
 * it is instant, and the personal address keeps carrying only the member's own
 * dates. The server decides both who is offered it (`season_calendar` is null
 * for everyone else) and what it carries: the published dates the personal
 * feed does not already hold. A switch beside the sentence turns it on; the
 * address and its notes appear only while it is on.
 * @module features/settings/components/SeasonCalendarSection
 */

import { useTranslation } from "react-i18next";

import { FormSection } from "@ui/composites/FormSection";
import { Button } from "@ui/primitives/Button";
import { Switch } from "@ui/primitives/Switch";
import { Text } from "@ui/primitives/typography";
import type { SeasonCalendar } from "@/shared/auth/auth.types";
import { useResetSeasonCalendarToken, useSetSeasonCalendar } from "../api/settings.queries";
import { CalendarSubscribeLinks } from "./CalendarSubscribeLinks";

interface SeasonCalendarSectionProps {
  season: SeasonCalendar;
  /** The origin every feed address is built on. */
  baseUrl: string;
}

const ROW = "flex flex-col gap-4 md:flex-row md:items-start md:justify-between md:gap-10";

export const SeasonCalendarSection = ({ season, baseUrl }: SeasonCalendarSectionProps) => {
  const { t } = useTranslation();
  const { mutate: setEnabled } = useSetSeasonCalendar();
  const { mutate: resetToken, isPending: isResetting } = useResetSeasonCalendarToken();

  // The first switch-on mints the token, so for that one round trip the switch
  // already reads on while there is no address to show yet.
  const seasonUrl = season.token ? `${baseUrl}/api/calendar/${season.token}/season.ics` : "";

  return (
    <FormSection heading={t("settings.integrations.season.title")}>
      <div className="flex items-start justify-between gap-6">
        <Text color="muted" className="max-w-2xl">
          {t("settings.integrations.season.desc")}
        </Text>
        <Switch
          state={season.enabled ? "on" : "off"}
          onToggle={() => setEnabled(!season.enabled)}
          ariaLabel={t("settings.integrations.season.toggle_label")}
          className="mt-0.5"
        />
      </div>

      {season.enabled && seasonUrl && (
        <div className="mt-6 max-w-2xl space-y-5">
          <Text color="muted">{t("settings.integrations.season.scope_note")}</Text>
          <CalendarSubscribeLinks url={seasonUrl} urlLabel={t("settings.integrations.season.url_label")} />
          <Text size="sm" color="muted">
            {t("settings.integrations.season.ios_note")}
          </Text>
          <Text size="sm" color="muted">
            {t("settings.integrations.season.off_note")}
          </Text>
          <div className={ROW}>
            <Text size="sm" color="muted">
              {t("settings.integrations.season.reset_desc")}
            </Text>
            <Button
              variant="outline"
              onClick={() => resetToken()}
              isLoading={isResetting}
              className="shrink-0 self-start"
            >
              {t("settings.integrations.reset_btn", "Wygeneruj nowy adres")}
            </Button>
          </div>
        </div>
      )}
    </FormSection>
  );
};
