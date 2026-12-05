/**
 * @file ActivatePage.tsx
 * @description The invited member's first crossing into VoctManager, and the
 * first screen they ever see. Where the login is a quick "return", activation is
 * a welcome, so it earns a wider composition — but only while there is something
 * to activate.
 *
 * The composition follows the state instead of surviving it. A live invitation
 * is two columns on the desk: the greeting says who is being welcomed and names
 * the login they are about to secure, the sheet holds the single act. A dead
 * link and a finished activation are both the login's own shape
 * (`AuthThreshold`), because a greeting listing what waits inside has nothing
 * to say beside a door that is closed, or one already walked through. Business
 * logic stays fully in `useAccountActivation`.
 * @module pages/auth/ActivatePage
 */

import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Check, Copy, Volume2 } from "lucide-react";

import { useAccountActivation } from "@features/auth/hooks/useAccountActivation";
import { useWelcomeTone } from "@/shared/ui/instruments/useWelcomeTone";
import { Button } from "@/shared/ui/primitives/Button";
import { Checkbox } from "@/shared/ui/primitives/Checkbox";
import { PasswordInput } from "@/shared/ui/primitives/PasswordInput";
import { PasswordStrengthMeter } from "@/shared/ui/composites/PasswordStrengthMeter";
import { Heading } from "@/shared/ui/primitives/typography/Heading";
import { Text } from "@/shared/ui/primitives/typography/Text";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { AuthShell } from "@features/auth/components/AuthShell";
import { AuthSheet, AuthThreshold } from "@features/auth/components/AuthSheet";
import { AuthTextLink } from "@features/auth/components/AuthTextLink";
import { AuthAlert } from "@features/auth/components/AuthAlert";
import { AuthOutcome } from "@features/auth/components/AuthOutcome";
import { AuthCredential } from "@features/auth/components/AuthCredential";
import { ActivationGreeting } from "@features/auth/components/ActivationGreeting";
import { ActivationLinkClosed } from "@features/auth/components/ActivationLinkClosed";
import { LegalModal } from "@features/auth/components/LegalModals";
import { PasswordRequirements } from "@features/auth/components/PasswordRequirements";
import { cn } from "@/shared/lib/utils";

export default function ActivatePage(): React.JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [copied, setCopied] = useState<boolean>(false);
  const [legalModalState, setLegalModalState] = useState<{
    isOpen: boolean;
    type: "privacy" | "terms";
  }>({ isOpen: false, type: "terms" });

  const {
    password,
    setPassword,
    confirmPassword,
    setConfirmPassword,
    termsAccepted,
    setTermsAccepted,
    passwordError,
    confirmError,
    termsError,
    formError,
    activatedData,
    isSubmitting,
    inviteeName,
    inviteeEmail,
    linkStatus,
    handleSubmit,
  } = useAccountActivation();

  const { toggle: toggleWelcomeTone, isPlaying: tonePlaying } = useWelcomeTone();

  const handleOpenLegalModal = (
    type: "privacy" | "terms",
    e: React.MouseEvent,
  ) => {
    e.preventDefault();
    setLegalModalState({ isOpen: true, type });
  };

  const handleCopyLogin = async () => {
    if (!activatedData) return;
    try {
      await navigator.clipboard.writeText(activatedData.email);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* Clipboard unavailable — the login stays visible to copy by hand. */
    }
  };

  /**
   * Everything that is not an invitation in progress is told in the login's own
   * shape, so the last thing a member sees here and the first thing they see
   * next are the same object.
   */
  const renderSolitary = (body: React.ReactNode): React.JSX.Element => (
    <AuthThreshold tagline={t("auth.activate.subtitle")}>{body}</AuthThreshold>
  );

  // Until the signed link answers we do not know whose invitation this is, so
  // the page says nothing rather than greeting a stranger and then correcting
  // itself: the greeting's headline is the personal greeting.
  if (linkStatus === "checking") {
    return (
      <AuthShell backLabel={t("auth.activate.back_to_home")}>
        {renderSolitary(
          <EtherealLoader
            fullHeight={false}
            message={t("auth.activate.checking_link")}
          />,
        )}
      </AuthShell>
    );
  }

  if (linkStatus !== "ok") {
    return (
      <AuthShell backLabel={t("auth.activate.back_to_home")}>
        {renderSolitary(<ActivationLinkClosed status={linkStatus} />)}
      </AuthShell>
    );
  }

  if (activatedData) {
    return (
      <AuthShell backLabel={t("auth.activate.back_to_home")}>
        {renderSolitary(
          <AuthOutcome
            title={t("auth.activate.success.title")}
            description={t("auth.activate.success.desc")}
            actions={
              <Button
                type="button"
                variant="primary"
                size="lg"
                fullWidth
                onClick={() => navigate("/panel/login")}
              >
                {t("auth.activate.success.go_to_login")}
              </Button>
            }
          >
            {/* The kamerton — the honest A every rehearsal starts from, offered
                the moment the new member crosses in. Tap to ring, tap to
                silence. */}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={cn(
                "mx-auto mt-5",
                tonePlaying && "border-ethereal-ink/40 bg-ethereal-ink/5 text-ethereal-ink",
              )}
              onClick={toggleWelcomeTone}
              aria-pressed={tonePlaying}
              leftIcon={
                <Volume2
                  size={16}
                  strokeWidth={2}
                  className={cn("shrink-0", tonePlaying && "animate-pulse")}
                />
              }
            >
              {tonePlaying
                ? t("auth.activate.success.tone_playing")
                : t("auth.activate.success.tone_cta")}
            </Button>

            <AuthCredential
              className="mt-6"
              label={t("auth.activate.login_label")}
              email={activatedData.email}
              action={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleCopyLogin}
                  leftIcon={
                    copied ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )
                  }
                >
                  {copied
                    ? t("auth.activate.success.copied")
                    : t("auth.activate.success.copy_login")}
                </Button>
              }
            />
          </AuthOutcome>,
        )}
      </AuthShell>
    );
  }

  /* ── The invitation is live: the welcome and the one act, side by side ── */
  return (
    <AuthShell backLabel={t("auth.activate.back_to_home")}>
      <div className="w-full max-w-5xl">
        {/* The form column is pinned to the login sheet's own width so the two
            threshold screens are literally the same object; the greeting takes
            whatever is left. `minmax(0,…)` is what keeps that a ratio: a bare
            `fr` floors at min-content, so the widest thing the form ever renders
            would annex the greeting's share. */}
        <div className="grid w-full items-stretch gap-10 lg:grid-cols-[minmax(0,1fr)_26rem] lg:gap-16">
          <ActivationGreeting inviteeName={inviteeName} inviteeEmail={inviteeEmail} />

          <AuthSheet>
            {/* One heading, naming the act. The greeting already said who is being
                welcomed and why; an overline, a title and a lead paragraph all
                restating "set a password" is the same instruction on four
                voices, above a form that is two fields long. */}
            <Heading as="h2" size="2xl" color="default" className="mb-7">
              {t("auth.activate.form.title")}
            </Heading>

            <form className="space-y-5" onSubmit={handleSubmit} noValidate>
              <div className="space-y-1">
                <PasswordInput
                  id="new-password"
                  name="new-password"
                  label={t("auth.activate.form.new_password")}
                  autoComplete="new-password"
                  required
                  disabled={isSubmitting}
                  value={password}
                  onChange={setPassword}
                  placeholder={t("auth.activate.form.new_password_placeholder")}
                  error={
                    passwordError ? t(passwordError, passwordError) : undefined
                  }
                />
                <PasswordStrengthMeter password={password} />
              </div>

              <PasswordInput
                id="confirm-password"
                name="confirm-password"
                label={t("auth.activate.form.confirm_password")}
                autoComplete="new-password"
                required
                disabled={isSubmitting}
                value={confirmPassword}
                onChange={setConfirmPassword}
                placeholder={t(
                  "auth.activate.form.confirm_password_placeholder",
                )}
                error={confirmError ? t(confirmError) : undefined}
              />

              {/* The rule the form enforces, stated once and from first paint:
                  a live checklist, not a static "security standard" box. */}
              <PasswordRequirements
                password={password}
                confirmPassword={confirmPassword}
              />

              {/* Consent is a different kind of thing from a credential, so a
                  rule separates them. */}
              <div className="border-t border-hairline pt-5">
                <label
                  htmlFor="terms-accepted"
                  className="flex cursor-pointer items-start gap-3"
                >
                  <Checkbox
                    id="terms-accepted"
                    className="mt-0.5"
                    checked={termsAccepted}
                    onChange={(e) => setTermsAccepted(e.target.checked)}
                    disabled={isSubmitting}
                    aria-invalid={Boolean(termsError)}
                  />
                  <Text
                    size="base"
                    color="graphite"
                    className="select-none leading-6"
                  >
                    {t("auth.activate.form.terms_prefix")}
                    <AuthTextLink onClick={(e) => handleOpenLegalModal("terms", e)}>
                      {t("auth.activate.form.terms_link")}
                    </AuthTextLink>
                    {t("auth.activate.form.terms_and")}
                    <AuthTextLink onClick={(e) => handleOpenLegalModal("privacy", e)}>
                      {t("auth.activate.form.privacy_link")}
                    </AuthTextLink>
                  </Text>
                </label>
                {termsError && (
                  <Text
                    as="span"
                    role="alert"
                    size="base"
                    color="crimson"
                    className="mt-2 block font-medium"
                  >
                    {t(termsError)}
                  </Text>
                )}
              </div>

              <AuthAlert
                message={formError ? t(formError, formError) : null}
              />

              <Button
                type="submit"
                variant="primary"
                size="lg"
                fullWidth
                isLoading={isSubmitting}
              >
                {isSubmitting
                  ? t("auth.activate.form.activating_btn")
                  : t("auth.activate.form.activate_btn")}
              </Button>
            </form>
          </AuthSheet>
        </div>
      </div>

      <LegalModal
        isOpen={legalModalState.isOpen}
        onClose={() =>
          setLegalModalState({ ...legalModalState, isOpen: false })
        }
        type={legalModalState.type}
      />
    </AuthShell>
  );
}
