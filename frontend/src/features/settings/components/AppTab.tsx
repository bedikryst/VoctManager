/**
 * @file AppTab.tsx
 * @description Aplikacja: everything scoped to this DEVICE rather than the
 * account. First the install, a deterministic, always-available home for it
 * beside the ambient nudge, which is best-effort by nature: it resolves every
 * platform case (installed, one-tap Chromium, the Apple routes to the home
 * screen, other browsers), the steps as a numbered list. Then the appearance
 * (light, dark, the system's), the app handed on by link, share sheet or QR,
 * and the colophon: the build this device runs, the dedication, the credit.
 * The install's one-tap act is the page's gold while it is on offer.
 * @module features/settings/components/AppTab
 */
import { lazy, Suspense, useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { FormSection } from "@ui/composites/FormSection";
import { SegmentedTabs } from "@ui/composites/SegmentedTabs";
import { Button } from "@ui/primitives/Button";
import { Input } from "@ui/primitives/Input";
import { Text } from "@ui/primitives/typography";
import type { AppleInstallGuide } from "@/shared/pwa/platform";
import { useInstallPrompt } from "@/shared/pwa/useInstallPrompt";
import { useTheme } from "@/shared/theme/useTheme";
import { SettingsSection } from "./SettingsSection";

const InstallQrCode = lazy(() =>
  import("./InstallQrCode").then((m) => ({ default: m.InstallQrCode })),
);

const COPIED_RESET_MS = 2000;

const Steps = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <ol className="list-decimal space-y-1.5 pl-5 marker:text-ethereal-graphite">{children}</ol>
);

const Step = ({ children }: { children: React.ReactNode }): React.JSX.Element => <Text as="li">{children}</Text>;

/**
 * The manual route to the home screen, told for the app the member is actually
 * holding. Since iOS 16.4 every real browser reaches it through the same share
 * sheet; what differs is where the Share button sits — the top toolbar on an
 * iPad, under "•••" in the compact layout iOS 26 made the iPhone default, in
 * the address bar in Chrome (where the entry also sits further down the sheet).
 * Only a WebView embedded in Messenger or Gmail has no route at all. Each
 * variant closes with a fallback, because the detection is user-agent sniffing
 * and iPadOS desktop mode can still make Chrome look like Safari.
 */
const AppleInstallSteps = ({
  guide,
}: {
  guide: AppleInstallGuide;
}): React.JSX.Element => {
  const { t } = useTranslation();

  if (guide === "in-app") {
    return (
      <div className="max-w-2xl space-y-3">
        <Text weight="medium">
          {t("settings.app.in_app.title", "Otwórz stronę w Safari")}
        </Text>
        <Text size="sm" color="muted">
          {t(
            "settings.app.in_app.desc",
            "Ta strona działa w okienku wbudowanym w inną aplikację (np. Messenger, Gmail). Taka przeglądarka nie potrafi dodać aplikacji do ekranu początkowego.",
          )}
        </Text>
        <Steps>
          <Step>
            {t(
              "settings.app.in_app.step_1",
              "Dotknij „•••” w rogu okna i wybierz „Otwórz w Safari”",
            )}
          </Step>
          <Step>
            {t(
              "settings.app.in_app.step_2",
              "W Safari dodaj aplikację do ekranu początkowego",
            )}
          </Step>
        </Steps>
      </div>
    );
  }

  if (guide === "other-browser") {
    return (
      <div className="max-w-2xl space-y-3">
        <Text weight="medium">
          {t("settings.app.apple_other.title", "Dodaj do ekranu początkowego")}
        </Text>
        <Steps>
          <Step>
            {t(
              "settings.app.apple_other.step_1",
              "Dotknij ikony Udostępnij w pasku adresu",
            )}
          </Step>
          <Step>
            {t(
              "settings.app.apple_other.step_2",
              "Wybierz „Do ekranu początkowego” — bywa niżej na liście, przewiń arkusz",
            )}
          </Step>
          <Step>
            {t(
              "settings.app.apple_other.step_3",
              "Potwierdź — ikona pojawi się na ekranie początkowym",
            )}
          </Step>
        </Steps>
        <Text as="p" size="sm" color="muted">
          {t(
            "settings.app.apple_other.hint",
            "Nie ma tej pozycji? Otwórz ten adres w Safari — tam dodawanie jest zawsze dostępne.",
          )}
        </Text>
      </div>
    );
  }

  return (
    <div className="max-w-2xl space-y-3">
      <Text weight="medium">
        {t("settings.app.ios.title", "Dodaj do ekranu początkowego")}
      </Text>
      <Steps>
        <Step>
          {/* An iPad keeps Share on the top toolbar; on iPhone the compact
              layout iOS 26 defaults to hides it under "•••" by the address
              bar. Pointing at the wrong edge is as good as no instruction. */}
          {guide === "safari-ipad"
            ? t(
                "settings.app.ios.step_1_tablet",
                "Dotknij ikony Udostępnij na górnym pasku, obok adresu",
              )
            : t(
                "settings.app.ios.step_1",
                "Dotknij ikony Udostępnij przy pasku adresu — w układzie kompaktowym kryje się pod „•••”",
              )}
        </Step>
        <Step>
          {t("settings.app.ios.step_2", "Wybierz „Do ekranu początkowego”")}
        </Step>
        <Step>
          {t(
            "settings.app.ios.step_3",
            "Potwierdź — ikona pojawi się na ekranie początkowym",
          )}
        </Step>
      </Steps>
      <Text as="p" size="sm" color="muted">
        {t(
          "settings.app.ios.hint",
          "Nie widzisz ikony Udostępnij? Rozwiń „•••” (Więcej) — albo w Ustawieniach → Aplikacje → Safari → Karty wybierz układ „Dół” lub „Góra”.",
        )}
      </Text>
    </div>
  );
};

export const AppTab = (): React.JSX.Element => {
  const { t } = useTranslation();
  const { canPrompt, isIOS, appleGuide, isInstalled, promptInstall } =
    useInstallPrompt();
  const { preference, setPreference } = useTheme();
  const [justCopied, setJustCopied] = useState(false);

  // No segment icons here, on purpose: "Jak w systemie" plus an icon overflows
  // the track on a 360px phone, and the control's fallback is a hidden
  // horizontal scroll — an invisible third state. The words carry it.
  const themeOptions = useMemo(
    () => [
      { id: "system" as const, label: t("settings.app.theme.system") },
      { id: "light" as const, label: t("settings.app.theme.light") },
      { id: "dark" as const, label: t("settings.app.theme.dark") },
    ],
    [t],
  );

  // start_url of the installable app (the manifest scope entry point). Sharing
  // root "/" would land on the public marketing site, not the app.
  const appUrl = useMemo(
    () =>
      typeof window !== "undefined"
        ? `${window.location.origin}/panel`
        : "/panel",
    [],
  );
  const canShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  const copyLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(appUrl);
      setJustCopied(true);
      window.setTimeout(() => setJustCopied(false), COPIED_RESET_MS);
      toast.success(t("settings.app.share.copied", "Skopiowano link"));
    } catch {
      toast.error(
        t("settings.app.share.copy_failed", "Nie udało się skopiować linku"),
      );
    }
  }, [appUrl, t]);

  const shareLink = useCallback(() => {
    void navigator
      .share({
        title: t("settings.app.share.share_title", "VoctManager"),
        text: t(
          "settings.app.share.share_text",
          "Panel chóru VoctEnsemble — harmonogram, nuty i obecności.",
        ),
        url: appUrl,
      })
      .catch(() => {
        /* user cancelled the share sheet — not an error */
      });
  }, [appUrl, t]);

  return (
    <SettingsSection
      id="app"
      lede={t(
        "settings.app.subtitle",
        "Zainstaluj VoctManager na tym urządzeniu: pełny ekran, ikona obok innych aplikacji i ćwiczenia bez internetu. Działa na telefonie, tablecie i komputerze.",
      )}
    >
      <FormSection heading={t("settings.app.install_title", "Na tym urządzeniu")}>
        {isInstalled ? (
          <div className="max-w-2xl space-y-1">
            <Text weight="medium">{t("settings.app.installed.title", "Aplikacja jest zainstalowana")}</Text>
            <Text color="muted">
              {t("settings.app.installed.desc", "Uruchamiasz VoctManager jako aplikację na tym urządzeniu.")}
            </Text>
          </div>
        ) : canPrompt ? (
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between md:gap-10">
            <div className="max-w-2xl space-y-1">
              <Text weight="medium">{t("settings.app.install_ready", "Gotowe do instalacji")}</Text>
              <Text color="muted">
                {t("settings.app.install_ready_desc", "Jedno dotknięcie dodaje VoctManager do tego urządzenia.")}
              </Text>
            </div>
            <Button variant="primary" onClick={() => void promptInstall()} className="shrink-0 self-start">
              {t("settings.app.install_action", "Zainstaluj aplikację")}
            </Button>
          </div>
        ) : isIOS && appleGuide !== null ? (
          <AppleInstallSteps guide={appleGuide} />
        ) : (
          <div className="max-w-2xl space-y-1">
            <Text weight="medium">{t("settings.app.other.title", "Instalacja w tej przeglądarce")}</Text>
            <Text color="muted">
              {t(
                "settings.app.other.desc",
                "Aby zainstalować aplikację, otwórz ten adres w Chrome lub Edge albo na telefonie. Link do wysłania znajdziesz niżej.",
              )}
            </Text>
          </div>
        )}
      </FormSection>

      {/* Here, not in Profil: Profil is account-scoped (language, timezone)
          and would imply the choice follows the member to every device, which
          is exactly what the sentence has to deny. */}
      <FormSection heading={t("settings.app.theme.title")}>
        <Text color="muted" className="mb-4 max-w-2xl">
          {t("settings.app.theme.subtitle")}
        </Text>
        <SegmentedTabs
          items={themeOptions}
          value={preference}
          onChange={setPreference}
          ariaLabel={t("settings.app.theme.title")}
        />
      </FormSection>

      <FormSection heading={t("settings.app.share.title", "Udostępnij aplikację")}>
        <Text color="muted" className="mb-5 max-w-2xl">
          {t(
            "settings.app.share.subtitle",
            "Wyślij link chórzystom albo pokaż kod QR na próbie: wystarczy zeskanować go telefonem.",
          )}
        </Text>
        <div className="grid gap-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
          <div className="min-w-0 space-y-3">
            <Input readOnly value={appUrl} aria-label={t("settings.app.share.title", "Udostępnij aplikację")} className="font-mono" />
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => void copyLink()}>
                {justCopied
                  ? t("settings.app.share.copied_short", "Skopiowano")
                  : t("settings.app.share.copy", "Kopiuj link")}
              </Button>
              {canShare && (
                <Button variant="outline" onClick={shareLink}>
                  {t("settings.app.share.share", "Udostępnij")}
                </Button>
              )}
            </div>
          </div>

          {/* The code is printed on white in both themes: a scanner reads dark
              modules on a light field, and paper is white anyway. */}
          <figure className="flex flex-col items-center gap-2 justify-self-center sm:justify-self-end">
            <div className="bg-white p-3 shadow-folio">
              <Suspense
                fallback={<div className="h-39 w-39" aria-hidden="true" />}
              >
                <InstallQrCode url={appUrl} size={156} />
              </Suspense>
            </div>
            <Text as="figcaption" size="sm" color="muted">
              {t("settings.app.share.qr_hint", "Zeskanuj telefonem")}
            </Text>
          </figure>
        </div>
      </FormSection>

      {/* The version is the same stamp every feedback report carries, so a
          member reading it out names exactly the build the triage queue sees —
          and a service worker still serving an old shell shows as an old stamp. */}
      <footer className="space-y-1 border-t border-hairline pt-5">
        <Text as="p" size="sm" color="muted">
          {t("settings.app.colophon.version", "VoctManager, wersja {{build}}", {
            build: __APP_BUILD__,
          })}
        </Text>
        {/* A dedication to the ensemble that uses the app, never an ownership
            line: who holds the code's rights is settled by agreement with its
            author, and the legal parties are named in the terms. */}
        <Text as="p" size="sm" color="muted">
          {t("settings.app.colophon.dedication", "Stworzone dla VoctEnsemble")}
        </Text>
        <Text as="p" size="sm" color="muted">
          {t("settings.app.colophon.credit", "Projekt i wykonanie: Krystian Bugalski")}
        </Text>
      </footer>
    </SettingsSection>
  );
};
