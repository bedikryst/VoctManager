/**
 * @file SecurityTab.tsx
 * @description Logowanie: the password (visibility toggles, a live strength
 * read, a confirm-match check) and the sign-in e-mail (changed with the current
 * password), two forms in two sections. A form's submit is the page's gold
 * once all its fields are filled and the other form is untouched, so the gold
 * names the one act the reader is in the middle of. Field-level errors mirror
 * the backend's codes (invalid_current_password, email_in_use).
 * @module features/settings/components/SecurityTab
 */

import { useState } from "react";
import { useTranslation } from "react-i18next";
import axios from "axios";

import { FormSection } from "@ui/composites/FormSection";
import { Input } from "@ui/primitives/Input";
import { PasswordInput } from "@ui/primitives/PasswordInput";
import { PasswordStrengthMeter } from "@ui/composites/PasswordStrengthMeter";
import { Button } from "@ui/primitives/Button";
import { Text } from "@ui/primitives/typography";
import {
  useChangeEmail,
  useChangePassword,
  useSettingsData,
} from "../api/settings.queries";
import type { ApiErrorResponse } from "../types/settings.dto";
import { SettingsOutcome, SettingsSection } from "./SettingsSection";

export const SecurityTab = () => {
  const { t } = useTranslation();
  const { data: user } = useSettingsData();
  const { mutateAsync: changePassword, isPending: isChangingPassword } =
    useChangePassword();
  const { mutateAsync: changeEmail, isPending: isChangingEmail } =
    useChangeEmail();

  const [passwords, setPasswords] = useState({
    old_password: "",
    new_password: "",
    confirm_password: "",
  });
  const [passwordErrorCode, setPasswordErrorCode] = useState<string | null>(
    null,
  );
  const [mismatch, setMismatch] = useState(false);
  const [passwordSuccess, setPasswordSuccess] = useState(false);

  const [emailForm, setEmailForm] = useState({ new_email: "", password: "" });
  const [emailErrorCode, setEmailErrorCode] = useState<string | null>(null);
  const [emailSuccess, setEmailSuccess] = useState(false);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordErrorCode(null);
    setPasswordSuccess(false);

    if (passwords.new_password !== passwords.confirm_password) {
      setMismatch(true);
      return;
    }
    setMismatch(false);

    try {
      await changePassword({
        old_password: passwords.old_password,
        new_password: passwords.new_password,
      });
      setPasswordSuccess(true);
      setPasswords({ old_password: "", new_password: "", confirm_password: "" });
      setTimeout(() => setPasswordSuccess(false), 4000);
    } catch (error: unknown) {
      if (axios.isAxiosError<ApiErrorResponse>(error)) {
        setPasswordErrorCode(
          error.response?.data?.error_code ?? "unknown_error",
        );
      } else {
        setPasswordErrorCode("unknown_error");
      }
    }
  };

  const handleEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailErrorCode(null);
    setEmailSuccess(false);

    try {
      await changeEmail(emailForm);
      setEmailSuccess(true);
      setEmailForm({ new_email: "", password: "" });
      setTimeout(() => setEmailSuccess(false), 4000);
    } catch (error: unknown) {
      if (axios.isAxiosError<ApiErrorResponse>(error)) {
        setEmailErrorCode(error.response?.data?.error_code ?? "unknown_error");
      } else {
        setEmailErrorCode("unknown_error");
      }
    }
  };

  const confirmError = mismatch
    ? t(
        "settings.security.password_mismatch",
        "Hasła różnią się od siebie. Wpisz je ponownie.",
      )
    : undefined;

  const passwordFilled = Object.values(passwords).every((value) => value !== "");
  const emailFilled = emailForm.new_email !== "" && emailForm.password !== "";
  const passwordTouched = Object.values(passwords).some((value) => value !== "");
  const emailTouched = emailForm.new_email !== "" || emailForm.password !== "";

  return (
    <SettingsSection
      id="security"
      lede={t("settings.security.subtitle", "Hasło i adres e-mail, którymi logujesz się do panelu.")}
    >
      <FormSection heading={t("settings.security.password_section", "Hasło")}>
        <form
          onSubmit={handlePasswordChange}
          className="max-w-md space-y-5"
          aria-label={t("settings.security.password_section", "Hasło")}
        >
          <PasswordInput
            label={t("settings.security.oldPassword", "Obecne hasło")}
            value={passwords.old_password}
            onChange={(value) => setPasswords((prev) => ({ ...prev, old_password: value }))}
            autoComplete="current-password"
            disabled={isChangingPassword}
            error={
              passwordErrorCode === "invalid_current_password"
                ? t("settings.errors.invalid_current_password", "Błędne obecne hasło.")
                : undefined
            }
          />

          <div className="space-y-0.5">
            <PasswordInput
              label={t("settings.security.newPassword", "Nowe hasło")}
              value={passwords.new_password}
              onChange={(value) => {
                setPasswords((prev) => ({ ...prev, new_password: value }));
                setMismatch(false);
              }}
              autoComplete="new-password"
              disabled={isChangingPassword}
            />
            <PasswordStrengthMeter password={passwords.new_password} />
          </div>

          <PasswordInput
            label={t("settings.security.confirmPassword", "Powtórz nowe hasło")}
            value={passwords.confirm_password}
            onChange={(value) => {
              setPasswords((prev) => ({ ...prev, confirm_password: value }));
              setMismatch(false);
            }}
            autoComplete="new-password"
            disabled={isChangingPassword}
            error={confirmError}
          />

          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pt-1">
            <Button
              type="submit"
              isLoading={isChangingPassword}
              variant={passwordFilled && !emailTouched ? "primary" : "outline"}
            >
              {t("settings.security.updatePassword", "Zmień hasło")}
            </Button>
            {passwordSuccess && (
              <SettingsOutcome tone="done">
                {t("settings.security.success", "Hasło zostało zmienione.")}
              </SettingsOutcome>
            )}
            {passwordErrorCode && passwordErrorCode !== "invalid_current_password" && (
              <SettingsOutcome tone="failed">
                {t("settings.errors.unknown_error", "Wystąpił błąd. Spróbuj ponownie.")}
              </SettingsOutcome>
            )}
          </div>
        </form>
      </FormSection>

      <FormSection heading={t("settings.security.email_section", "Adres e-mail")}>
        <Text color="muted" className="mb-5 max-w-md">
          {t("settings.security.email_desc", {
            defaultValue: "Logujesz się adresem {{email}}. Zmianę potwierdzasz obecnym hasłem.",
            email: user?.email ?? "",
          })}
        </Text>

        <form
          onSubmit={handleEmailChange}
          className="max-w-md space-y-5"
          aria-label={t("settings.security.email_section", "Adres e-mail")}
        >
          <Input
            type="email"
            label={t("settings.security.new_email", "Nowy adres e-mail")}
            placeholder={t("settings.security.new_email_placeholder", "nowy@adres.pl")}
            value={emailForm.new_email}
            onChange={(e) => setEmailForm((prev) => ({ ...prev, new_email: e.target.value }))}
            error={
              emailErrorCode === "email_in_use"
                ? t("settings.errors.email_in_use", "Ten adres e-mail jest już zajęty.")
                : undefined
            }
            disabled={isChangingEmail}
            autoComplete="email"
            required
          />

          <PasswordInput
            label={t("settings.security.email_password", "Potwierdź obecnym hasłem")}
            value={emailForm.password}
            onChange={(value) => setEmailForm((prev) => ({ ...prev, password: value }))}
            autoComplete="current-password"
            disabled={isChangingEmail}
            error={
              emailErrorCode === "invalid_current_password"
                ? t("settings.errors.invalid_current_password", "Błędne obecne hasło.")
                : undefined
            }
          />

          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pt-1">
            <Button
              type="submit"
              isLoading={isChangingEmail}
              variant={emailFilled && !passwordTouched ? "primary" : "outline"}
            >
              {t("settings.security.update_email", "Zmień adres e-mail")}
            </Button>
            {emailSuccess && (
              <SettingsOutcome tone="done">
                {t(
                  "settings.security.email_success",
                  "Adres e-mail został zmieniony. Od teraz loguj się nowym adresem.",
                )}
              </SettingsOutcome>
            )}
            {emailErrorCode &&
              emailErrorCode !== "invalid_current_password" &&
              emailErrorCode !== "email_in_use" && (
                <SettingsOutcome tone="failed">
                  {t("settings.errors.unknown_error", "Wystąpił błąd. Spróbuj ponownie.")}
                </SettingsOutcome>
              )}
          </div>
        </form>
      </FormSection>
    </SettingsSection>
  );
};
