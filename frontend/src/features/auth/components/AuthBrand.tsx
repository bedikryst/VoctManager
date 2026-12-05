/**
 * @file AuthBrand.tsx
 * @description The VoctManager wordmark over the threshold screens, with an
 * optional line under it in sentence case. The wordmark is the app's mark, so
 * its italic `Manager` keeps the identity's gold; nothing around it does.
 * @module features/auth/components/AuthBrand
 */

import React from "react";
import { cn } from "@/shared/lib/utils";
import { Heading, Text } from "@/shared/ui/primitives/typography";

interface AuthBrandProps {
  /** Optional supporting line rendered beneath the wordmark. */
  readonly tagline?: string;
  readonly align?: "center" | "left";
  readonly size?: "lg" | "xl";
  readonly className?: string;
}

export const AuthBrand = ({
  tagline,
  align = "center",
  size = "xl",
  className,
}: AuthBrandProps): React.JSX.Element => (
  <div
    className={cn(
      "inline-flex flex-col",
      align === "center" ? "items-center text-center" : "items-start text-left",
      className,
    )}
  >
    <Heading
      as="span"
      size={size === "xl" ? "huge" : "5xl"}
      weight="medium"
      className="leading-none text-ethereal-ink"
    >
      Voct
      <span className="italic text-ethereal-gold">Manager</span>
    </Heading>

    {tagline && (
      <Text as="p" size="base" color="graphite" className="mt-3">
        {tagline}
      </Text>
    )}
  </div>
);
