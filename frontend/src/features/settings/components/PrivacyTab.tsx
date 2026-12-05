/**
 * @file PrivacyTab.tsx
 * @description Prywatność: what the account's data is used for and what the
 * member can do with it, one section each: the optional salutation (the GDPR
 * art. 13 note), the data export, the consent to embedded Spotify players
 * (revocable as easily as granted, art. 7(3)), and the account's deletion
 * (re-auth with the password, a soft delete on the backend). Each act is a
 * plain button beside its sentence; only the deletion is crimson, in its
 * button and its confirmation, never as a tinted box.
 * @module features/settings/components/PrivacyTab
 */

import { useState } from "react";
import { useTranslation } from "react-i18next";
import axios from "axios";

import { FormSection } from "@ui/composites/FormSection";
import { ConfirmModal } from "@ui/composites/ConfirmModal";
import { Button } from "@ui/primitives/Button";
import { Input } from "@ui/primitives/Input";
import { Text, Caption } from "@ui/primitives/typography";
import {
  setSpotifyConsent,
  useSpotifyConsent,
} from "@/shared/lib/consent/spotifyConsent";
import { useExportData, useDeleteAccount } from "../api/settings.queries";
import type { ApiErrorResponse } from "../types/settings.dto";
import { SettingsSection } from "./SettingsSection";

const ACT_ROW = "flex flex-col gap-4 md:flex-row md:items-start md:justify-between md:gap-10";

export const PrivacyTab = () => {
  const { t } = useTranslation();

  const { mutate: exportData, isPending: isExporting } = useExportData();
  const { mutate: deleteAccount, isPending: isDeleting } = useDeleteAccount();

  const spotifyConsent = useSpotifyConsent();

  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const handleExport = () => exportData();

  const handleDeleteConfirm = () => {
    setErrorCode(null);
    deleteAccount(
      { password: deletePassword },
      {
        onError: (error: unknown) => {
          if (axios.isAxiosError<ApiErrorResponse>(error)) {
            setErrorCode(error.response?.data?.error_code ?? "unknown_error");
          } else {
            setErrorCode("unknown_error");
          }
        },
      },
    );
  };

  const handleCloseModal = () => {
    setIsDeleteModalOpen(false);
    setDeletePassword("");
    setErrorCode(null);
  };

  return (
    <>
      <SettingsSection
        id="privacy"
        lede={t("settings.privacy.subtitle", "Do czego służą Twoje dane i co możesz z nimi zrobić.")}
      >
        {/* What we process: the transparency note for the optional
            form-of-address data (GDPR art. 13). Ordinary data, never
            special-category. */}
        <FormSection heading={t("settings.privacy.salutationTitle", "Forma zwrotu")}>
          <Text color="muted" className="max-w-2xl">
            {t(
              "settings.privacy.salutationDesc",
              "Przechowujemy opcjonalną formę zwrotu (kobieca, męska albo neutralna) wyłącznie po to, by poprawnie zwracać się do Ciebie w powitaniach w e-mailach i powiadomieniach. Nie udostępniamy jej nikomu, a zmienisz ją w każdej chwili w Profilu.",
            )}
          </Text>
        </FormSection>

        <FormSection heading={t("settings.privacy.exportTitle", "Eksport danych")}>
          <div className={ACT_ROW}>
            <Text color="muted" className="max-w-2xl">
              {t(
                "settings.privacy.exportDesc",
                "Pobierz kopię danych przypisanych do Twojego konta w maszynowo czytelnym formacie JSON. Eksport nie obejmuje rozliczeń (honorariów, umów i wypłat) — na Twoją prośbę przekaże je zarząd fundacji.",
              )}
            </Text>
            <Button variant="outline" onClick={handleExport} isLoading={isExporting} className="shrink-0 self-start">
              {t("settings.privacy.exportAction", "Pobierz dane")}
            </Button>
          </div>
        </FormSection>

        <FormSection heading={t("settings.privacy.spotifyTitle", "Odtwarzacze Spotify")}>
          <div className={ACT_ROW}>
            <Text color="muted" className="max-w-2xl">
              {spotifyConsent
                ? t(
                    "settings.privacy.spotifyDescOn",
                    "Odtwarzacze Spotify ładują się automatycznie dzięki Twojej zgodzie (łączą się z serwerami Spotify, pliki cookie i dane). Możesz cofnąć zgodę w każdej chwili.",
                  )
                : t(
                    "settings.privacy.spotifyDescOff",
                    "Wbudowane odtwarzacze Spotify są wyłączone. Zapytamy o zgodę dopiero, gdy otworzysz odtwarzacz przy projekcie.",
                  )}
            </Text>
            <Button
              variant="outline"
              onClick={() => setSpotifyConsent(!spotifyConsent)}
              className="shrink-0 self-start"
            >
              {spotifyConsent
                ? t("settings.privacy.spotifyRevoke", "Cofnij zgodę")
                : t("settings.privacy.spotifyGrant", "Zezwól")}
            </Button>
          </div>
        </FormSection>

        <FormSection heading={t("settings.privacy.deleteTitle", "Usunięcie konta")}>
          <div className={ACT_ROW}>
            <Text color="muted" className="max-w-2xl">
              {t(
                "settings.privacy.deleteDesc",
                "Trwale zablokuj dostęp do aplikacji. Historyczne dane z prób i koncertów zostaną zanonimizowane na potrzeby statystyki chóru.",
              )}
            </Text>
            <Button variant="destructive" onClick={() => setIsDeleteModalOpen(true)} className="shrink-0 self-start">
              {t("common.actions.deleteAccount", "Usuń konto")}
            </Button>
          </div>
        </FormSection>
      </SettingsSection>

      <ConfirmModal
        isOpen={isDeleteModalOpen}
        title={t(
          "settings.privacy.modalTitle",
          "Czy na pewno chcesz usunąć konto?",
        )}
        description={
          <div className="flex flex-col gap-4 text-left">
            <Text size="sm" color="muted">
              {t("settings.privacy.modalDescLine1Prefix", "Ta akcja jest")}{" "}
              <strong>
                {t("settings.privacy.modalDescLine1Highlight", "nieodwracalna")}
              </strong>
              .{" "}
              {t(
                "settings.privacy.modalDescLine1Suffix",
                "Stracisz dostęp do wszystkich materiałów chóru, nut i harmonogramów.",
              )}
            </Text>
            <Text size="sm" color="muted">
              {t(
                "settings.privacy.modalDescLine2",
                "Historia obecności zostanie zachowana z powodów audytowych, ale konto zostanie trwale zdezaktywowane.",
              )}
            </Text>

            <div className="border-t border-hairline-strong pt-4 space-y-1.5">
              <Input
                type="password"
                label={t(
                  "settings.privacy.confirmPasswordLabel",
                  "Potwierdź hasłem, aby usunąć konto",
                )}
                placeholder={t(
                  "settings.privacy.passwordPlaceholder",
                  "Obecne hasło",
                )}
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                hasError={errorCode === "invalid_current_password"}
                disabled={isDeleting}
              />
              {errorCode === "invalid_current_password" && (
                <Caption color="crimson" className="pl-1">
                  {t(
                    "settings.errors.invalid_current_password",
                    "Błędne hasło. Spróbuj ponownie.",
                  )}
                </Caption>
              )}
            </div>
          </div>
        }
        onConfirm={handleDeleteConfirm}
        onCancel={handleCloseModal}
        isLoading={isDeleting}
        isDestructive={true}
        confirmText={t("common.actions.confirmDelete", "Tak, usuń konto")}
      />
    </>
  );
};
