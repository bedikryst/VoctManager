/**
 * @file SectionLabel.tsx
 * @description The one block heading on a piece page: an italic Cormorant line
 * naming what sits under it, the voice the sheet's index uses for its own
 * groups. Every block on the page wears it (the rehearsals, the voices, the
 * mixer, the text, the pitch pipe, readiness), which is why the text block is
 * not allowed a header of a different shape: a block that names itself with a
 * button while its neighbours use a heading is two voices for one job. No
 * glyph beside it: the page's one gold mark is its primary action.
 * @module features/materials/components/SectionLabel
 */
import React from "react";

import { Heading } from "@/shared/ui/primitives/typography";

export const SectionLabel = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => (
  <Heading
    as="h2"
    size={null}
    weight="medium"
    color="graphite"
    className="mb-2.5 text-[21px] italic leading-none tracking-normal"
  >
    {children}
  </Heading>
);
