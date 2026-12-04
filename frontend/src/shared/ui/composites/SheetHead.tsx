/**
 * @file SheetHead.tsx
 * @description The title a page opens under in a sheet laid as an index and
 * its page (`ShellSheet`): a project's section ("Próby", with "Przygotowanie"
 * above it where the index files it there), or a section of Biuro's Finanse
 * ("Do zapłaty" under "Finanse"). The title is Cormorant 500 at 56 px from
 * 1600 px, 48 px from 1024 px and 34 px on a phone; the word above it is quiet
 * sans at 13 px, never an overline in caps.
 *
 * The section's act stands in the head (`.ai/04` § Inside the sheet): at the
 * title's right from `md`. On a phone an act that fills the row (`flex-1`, the
 * gold) takes a row of its own under the title with `⋯` beside it; with no
 * such act, `⋯` stands on the title's row, so no row holds it alone. A head owned by a layout takes its acts from
 * the page under it through `actionsRef`, the node the page portals into; a
 * head owned by its page passes `actions`. An empty slot takes no room.
 * @module shared/ui/composites/SheetHead
 */

import React from "react";

import { Heading, Text } from "@/shared/ui/primitives/typography";

interface SheetHeadProps {
  readonly title: string;
  /** Where the index files the page, said above its title. */
  readonly over?: string;
  /** The section's acts, from a head its page owns. */
  readonly actions?: React.ReactNode;
  /** The acts' node, for a page that portals its acts into a layout's head. */
  readonly actionsRef?: (node: HTMLDivElement | null) => void;
}

export const SheetHead = ({ title, over, actions, actionsRef }: SheetHeadProps): React.JSX.Element => (
  <header className="mb-5.5 flex flex-wrap items-end justify-between gap-x-3 gap-y-4 md:flex-nowrap md:gap-8">
    <div className="min-w-0 flex-1">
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
    </div>
    {(actions !== undefined || actionsRef) && (
      <div
        ref={actionsRef}
        className="flex shrink-0 items-center gap-2 empty:hidden max-md:flex-wrap max-md:has-[>.flex-1]:basis-full md:pb-1"
      >
        {actions}
      </div>
    )}
  </header>
);
