/**
 * @file AuthShell.tsx
 * @description Shared chrome for the unauthenticated zone (sign-in, activation,
 * password reset): the back link and the language switcher over the desk the
 * body paints, native cursors restored (`admin-mode`), and the page's
 * composition centred. No light or vignette is laid over the desk: the threshold
 * is the same ground as every route behind it (`.ai/04` § The desk). The router
 * applies `PageTransition`, so this shell does not wrap it again.
 * @module features/auth/components/AuthShell
 */

import React, { useEffect } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Text } from "@/shared/ui/primitives/typography";
import { AuthLanguageSwitcher } from "@features/auth/components/AuthLanguageSwitcher";

interface AuthShellProps {
  readonly children: React.ReactNode;
  readonly backLabel: string;
  readonly backTo?: string;
}

export const AuthShell = ({
  children,
  backLabel,
  backTo = "/",
}: AuthShellProps): React.JSX.Element => {
  useEffect(() => {
    document.body.classList.add("admin-mode");
    return () => document.body.classList.remove("admin-mode");
  }, []);

  return (
    <div className="relative min-h-screen w-full">
      <header className="absolute inset-x-0 top-0 z-20 flex items-center justify-between px-6 py-6 sm:px-8 sm:py-8">
        <Link
          to={backTo}
          className="group flex items-center gap-2 rounded-chip text-ethereal-graphite transition-colors hover:text-ethereal-ink focus-ring"
        >
          <ArrowLeft
            className="h-4 w-4 transition-transform group-hover:-translate-x-0.5"
            aria-hidden="true"
          />
          <Text as="span" size="base" color="inherit">
            {backLabel}
          </Text>
        </Link>

        <AuthLanguageSwitcher />
      </header>

      <main className="relative z-10 flex min-h-screen w-full items-center justify-center px-5 py-24 sm:px-8">
        {children}
      </main>
    </div>
  );
};
