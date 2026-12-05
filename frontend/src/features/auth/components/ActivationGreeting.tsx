/**
 * @file ActivationGreeting.tsx
 * @description The welcome half of the activation threshold, laid on the desk
 * beside the form's sheet: the wordmark, who is being welcomed, one sentence
 * about what waits inside, and the login they are about to secure. Type on the
 * ground, no plate of its own, so the sheet beside it stays the one surface on
 * the screen.
 *
 * It renders only while there is something to activate. A greeting promising
 * what waits inside, beside a sheet that has just refused entry (or one
 * confirming the act is already done), is the screen arguing with itself.
 * @module features/auth/components/ActivationGreeting
 */

import React from "react";
import { useTranslation } from "react-i18next";
import { Heading, Text } from "@/shared/ui/primitives/typography";
import { AuthBrand } from "@features/auth/components/AuthBrand";
import { AuthCredential } from "@features/auth/components/AuthCredential";

interface ActivationGreetingProps {
  /** The invitee's given name, already resolved to the vocative in Polish. */
  readonly inviteeName: string | null;
  readonly inviteeEmail: string | null;
}

export const ActivationGreeting = ({
  inviteeName,
  inviteeEmail,
}: ActivationGreetingProps): React.JSX.Element => {
  const { t } = useTranslation();

  return (
    <div className="flex h-full flex-col justify-between gap-10 lg:py-10">
      <div>
        <AuthBrand align="left" size="lg" className="mb-10" />

        {/* The name drops to its own line, so a long vocative never lands in
            whatever gutter the column leaves. `tight`, not `none`: Polish
            diacritics ride high enough to touch the line below at 1. */}
        <Heading as="h1" size="5xl" color="default" className="leading-tight">
          {inviteeName ? (
            <>
              {t("auth.activate.greeting_word")},
              <span className="block">{inviteeName}</span>
            </>
          ) : (
            t("auth.activate.title")
          )}
        </Heading>

        <Text size="md" color="graphite" className="mt-6 max-w-md leading-7">
          {t("auth.activate.description")}
        </Text>
      </div>

      {inviteeEmail && (
        <AuthCredential
          className="max-w-md"
          label={t("auth.activate.login_label")}
          email={inviteeEmail}
          hint={t("auth.activate.login_hint")}
        />
      )}
    </div>
  );
};
