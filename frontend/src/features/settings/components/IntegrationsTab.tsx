/**
 * @file IntegrationsTab.tsx
 * @description Kalendarz: the member's live iCal feed. Sections: the
 * subscription (one-tap acts and the private address with copy), the iPhone's
 * route, a new address (the token reset), and for managers the whole season as
 * a second subscription (`SeasonCalendarSection`).
 *
 * On iPhone the address, not the button, is the route worth taking: `webcal://`
 * is by definition the cleartext scheme (it resolves to `http://`, and this host
 * answers port 80 with nothing but a 301), so iOS greets the tap with "the
 * connection is not secure" and then polls over that hop for as long as the
 * subscription lives — carrying the member's calendar token in the clear each
 * time. Pasting the https address into Calendar's own "add subscription" never
 * leaves TLS. The button stays for macOS, Outlook and Android, where the same
 * link is frictionless.
 * @module features/settings/components/IntegrationsTab
 */

import { useTranslation } from "react-i18next";

import { FormSection } from "@ui/composites/FormSection";
import { Button } from "@ui/primitives/Button";
import { Text } from "@ui/primitives/typography";
import { useSettingsData, useResetCalendarToken } from "../api/settings.queries";
import { CalendarSubscribeLinks } from "./CalendarSubscribeLinks";
import { SeasonCalendarSection } from "./SeasonCalendarSection";
import { SettingsLoading, SettingsSection } from "./SettingsSection";

export const IntegrationsTab = () => {
  const { t } = useTranslation();
  const { data: user, isLoading } = useSettingsData();
  const { mutate: resetToken, isPending: isResetting } = useResetCalendarToken();

  if (isLoading) return <SettingsLoading />;

  const backendUrl = import.meta.env.VITE_API_URL || window.location.origin;
  const calendarUrl = user?.profile?.calendar_token
    ? `${backendUrl}/api/calendar/${user.profile.calendar_token}/feed.ics`
    : "";
  const seasonCalendar = user?.profile?.season_calendar ?? null;

  return (
    <SettingsSection
      id="calendar"
      lede={t(
        "settings.integrations.subtitle",
        "Próby i koncerty w kalendarzu Twojego telefonu, aktualizowane same.",
      )}
    >
      <FormSection heading={t("settings.integrations.live_sync_title", "Subskrypcja")}>
        <Text color="muted" className="mb-5 max-w-2xl">
          {t(
            "settings.integrations.live_sync_desc",
            "Zasubskrybuj kalendarz chóru, a próby i koncerty będą aktualizować się automatycznie. To subskrypcja na żywo, nie jednorazowy plik.",
          )}
        </Text>
        <CalendarSubscribeLinks
          url={calendarUrl}
          urlLabel={t("settings.integrations.calendar_url_label", "Twój prywatny adres kalendarza")}
        />
      </FormSection>

      {calendarUrl && (
        <FormSection heading={t("settings.integrations.ios_title", "iPhone i iPad")}>
          <div className="max-w-2xl space-y-3">
            <Text color="muted">
              {t(
                "settings.integrations.ios_desc",
                "Na iPhonie użyj adresu zamiast przycisku: przycisk prowadzi przez połączenie nieszyfrowane, przed którym iPhone ostrzega. To ta sama subskrypcja na żywo.",
              )}
            </Text>
            <ol className="list-decimal space-y-1 pl-5 marker:text-ethereal-graphite">
              <Text as="li">{t("settings.integrations.ios_step_copy", "Skopiuj adres powyżej.")}</Text>
              <Text as="li">
                {t(
                  "settings.integrations.ios_step_path",
                  "Kalendarz → Kalendarze → Dodaj kalendarz → Dodaj kalendarz subskrypcji.",
                )}
              </Text>
              <Text as="li">{t("settings.integrations.ios_step_paste", "Wklej adres i zatwierdź subskrypcję.")}</Text>
            </ol>
            <Text size="sm" color="muted">
              {t(
                "settings.integrations.ios_legacy",
                "Starszy iPhone: Ustawienia → Kalendarz → Konta → Dodaj konto → Inne → Dodaj subskrybowany kalendarz.",
              )}
            </Text>
          </div>
        </FormSection>
      )}

      <FormSection heading={t("settings.integrations.reset_title", "Nowy adres")}>
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between md:gap-10">
          <Text color="muted" className="max-w-2xl">
            {t(
              "settings.integrations.reset_desc",
              "Jeśli podejrzewasz, że ktoś niepowołany zna adres Twojego kalendarza, wygeneruj nowy. Poprzedni od razu przestanie działać.",
            )}
          </Text>
          <Button variant="outline" onClick={() => resetToken()} isLoading={isResetting} className="shrink-0 self-start">
            {t("settings.integrations.reset_btn", "Wygeneruj nowy adres")}
          </Button>
        </div>
      </FormSection>

      {seasonCalendar && <SeasonCalendarSection season={seasonCalendar} baseUrl={backendUrl} />}
    </SettingsSection>
  );
};
