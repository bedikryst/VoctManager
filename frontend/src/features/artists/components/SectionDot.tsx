/**
 * @file SectionDot.tsx
 * @description A voice section's dot, 8 px in the section's colour: the mark
 * before a roster tab and before a roster group's name, two of the few places
 * a section's colour is spent (`.ai/04_design_system.md` § Voices).
 * @module features/artists/components/SectionDot
 */

import React from "react";

import { cn } from "@/shared/lib/utils";
import { ACCENT_FILL, type EtherealAccent } from "@/shared/ui/primitives/accents";

export const SectionDot = ({ accent }: { readonly accent: EtherealAccent }): React.JSX.Element => (
  <span aria-hidden="true" className={cn("block size-2 shrink-0 rounded-full", ACCENT_FILL[accent])} />
);
