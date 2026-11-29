/**
 * @file SheetHead.tsx
 * @description The title a page opens under in a sheet laid as an index and
 * its page (`ShellSheet`): a project's section ("Próby", with "Przygotowanie"
 * above it where the index files it there), or a section of Biuro's Finanse
 * ("Do zapłaty" under "Finanse"). The title is Cormorant 500 at 56 px from
 * 1600 px, 48 px from 1024 px and 34 px on a phone; the word above it is quiet
 * sans at 13 px, never an overline in caps.
 * @module shared/ui/composites/SheetHead
 */

import React from "react";

import { Heading, Text } from "@/shared/ui/primitives/typography";

interface SheetHeadProps {
  readonly title: string;
  /** Where the index files the page, said above its title. */
  readonly over?: string;
}

export const SheetHead = ({ title, over }: SheetHeadProps): React.JSX.Element => (
  <header className="mb-5.5">
    {over && (
      <Text as="p" size={null} weight="medium" color="muted" className="mb-3.5 text-meta leading-none">
        {over}
      </Text>
    )}
    <Heading
      as="h1"
      size={null}
      weight="medium"
      className="text-display-sm leading-[1.02] lining-nums lg:text-display-md cover-wide:text-display-lg"
    >
      {title}
    </Heading>
  </header>
);
