/**
 * @file AuthOutcome.tsx
 * @description The end of a threshold journey stated once: a headline, one
 * sentence, and whatever the member does next. Four screens reach this shape
 * (password reset sent, password reset done, activation done, activation link
 * closed). The headline says which outcome it is, so nothing above it repeats
 * that in an overline or a tinted medallion.
 *
 * There is no alarm. A closed invitation is not a failure of anything (it is
 * almost always an account that already exists), and crimson is spent on the
 * one thing that is genuinely wrong: a failure with no field to blame is
 * `AuthAlert`, a banner, not an outcome.
 * @module features/auth/components/AuthOutcome
 */

import React from "react";
import { Heading, Text } from "@/shared/ui/primitives/typography";

interface AuthOutcomeProps {
  readonly title: string;
  /** `h2` where the screen already has a headline above it. */
  readonly headingAs?: "h1" | "h2";
  readonly description?: string;
  /** Anything the outcome hands over: a credential to copy, a tuning fork. */
  readonly children?: React.ReactNode;
  /**
   * Where the member goes next. A stack, not a row: the second way forward is
   * almost never the equal of the first. Pass one `fullWidth` button and let a
   * quieter alternative follow it as a line of type.
   */
  readonly actions?: React.ReactNode;
}

export const AuthOutcome = ({
  title,
  headingAs = "h1",
  description,
  children,
  actions,
}: AuthOutcomeProps): React.JSX.Element => (
  <div className="flex flex-col text-center">
    <Heading as={headingAs} size="2xl" color="default">
      {title}
    </Heading>
    {description && (
      <Text size="base" color="graphite" className="mx-auto mt-3 max-w-sm leading-6">
        {description}
      </Text>
    )}

    {children}

    {actions && <div className="mt-7 flex flex-col gap-4">{actions}</div>}
  </div>
);
