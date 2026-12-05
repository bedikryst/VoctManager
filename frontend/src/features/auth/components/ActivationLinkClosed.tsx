/**
 * @file ActivationLinkClosed.tsx
 * @description What the threshold says when the invitation link no longer opens
 * it. Two causes, one recovery ladder: the overwhelmingly likely reading of a
 * dead single-use link is that the account behind it already exists, so signing
 * in is the primary way forward and a new invitation is the quiet fallback.
 *
 * Deliberately not an alarm. Nothing here failed, nothing is lost, and the
 * member did nothing wrong; the way home is the shell's own back link rather
 * than a second slab competing with the one action that resolves this.
 * @module features/auth/components/ActivationLinkClosed
 */

import React from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { Button } from "@/shared/ui/primitives/Button";
import { Text } from "@/shared/ui/primitives/typography";
import { AuthOutcome } from "@features/auth/components/AuthOutcome";
import { AuthTextLink } from "@features/auth/components/AuthTextLink";

interface ActivationLinkClosedProps {
  /** `expired` also covers a link already spent — activating invalidates it. */
  readonly status: "expired" | "invalid";
}

export const ActivationLinkClosed = ({
  status,
}: ActivationLinkClosedProps): React.JSX.Element => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const isExpired = status === "expired";
  const supportEmail = t("auth.login.support_email");

  return (
    <AuthOutcome
      title={
        isExpired
          ? t("auth.activate.invalid.expired_title")
          : t("auth.activate.invalid.invalid_title")
      }
      description={
        isExpired
          ? t("auth.activate.invalid.expired_desc")
          : t("auth.activate.invalid.invalid_desc")
      }
      actions={
        <>
          <Button
            type="button"
            variant="primary"
            size="lg"
            fullWidth
            onClick={() => navigate("/panel/login")}
          >
            {t("auth.activate.invalid.cta_login")}
          </Button>

          <Text
            size="base"
            color="graphite"
            className="border-t border-hairline pt-5 leading-6"
          >
            {t("auth.activate.invalid.help_prefix")}{" "}
            <AuthTextLink href={`mailto:${supportEmail}`}>{supportEmail}</AuthTextLink>
          </Text>
        </>
      }
    />
  );
};
