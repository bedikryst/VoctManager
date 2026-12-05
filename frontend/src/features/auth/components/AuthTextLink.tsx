/**
 * @file AuthTextLink.tsx
 * @description A link inside the threshold's prose (the support address, the
 * terms and the privacy policy): the sentence's own type, underlined, turning
 * ink on hover. Gold is the screen's one primary action, so a link never takes
 * it. Renders an `<a>` with `href`, otherwise a `<button>` for a link that
 * opens something in place (the legal dialog).
 * @module features/auth/components/AuthTextLink
 */

import React from "react";
import { cn } from "@/shared/lib/utils";

const LINK_CLASS =
  "rounded-chip font-medium text-ethereal-ink underline decoration-ethereal-ink/30 underline-offset-4 transition-colors hover:decoration-ethereal-ink focus-ring";

type AuthTextLinkProps =
  | {
      readonly href: string;
      readonly onClick?: never;
      readonly className?: string;
      readonly children: React.ReactNode;
    }
  | {
      readonly href?: never;
      readonly onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
      readonly className?: string;
      readonly children: React.ReactNode;
    };

export const AuthTextLink = ({
  href,
  onClick,
  className,
  children,
}: AuthTextLinkProps): React.JSX.Element =>
  href !== undefined ? (
    <a href={href} className={cn(LINK_CLASS, className)}>
      {children}
    </a>
  ) : (
    <button type="button" onClick={onClick} className={cn(LINK_CLASS, className)}>
      {children}
    </button>
  );
