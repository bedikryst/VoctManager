/**
 * @file AuthCredential.tsx
 * @description The one fact a new member has to keep: the address their account
 * is bound to. It is stated twice on the way in, beside the activation form
 * while the password is being chosen and on the sheet that confirms the account
 * exists, and both must read as the same object, so the shape lives here. A
 * hairline over it, a label in sentence case, the address in ink: a property
 * of the account, not a box inside the sheet.
 * @module features/auth/components/AuthCredential
 */

import React from "react";
import { cn } from "@/shared/lib/utils";
import { Text } from "@/shared/ui/primitives/typography";

interface AuthCredentialProps {
  readonly label: string;
  readonly email: string;
  /** One quiet sentence under the address: what it is for. */
  readonly hint?: string;
  /** Anything acting on the address, e.g. copy-to-clipboard. */
  readonly action?: React.ReactNode;
  readonly className?: string;
}

export const AuthCredential = ({
  label,
  email,
  hint,
  action,
  className,
}: AuthCredentialProps): React.JSX.Element => (
  <div className={cn("border-t border-hairline pt-5 text-left", className)}>
    <Text as="p" size="base" color="graphite">
      {label}
    </Text>

    <div className="mt-1 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <Text size="md" weight="medium" color="default" className="min-w-0 truncate">
        {email}
      </Text>
      {action && <div className="shrink-0">{action}</div>}
    </div>

    {hint && (
      <Text size="base" color="graphite" className="mt-2 leading-6">
        {hint}
      </Text>
    )}
  </div>
);
