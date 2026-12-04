/**
 * @file ListPage.tsx
 * @description A list page inside the shell's sheet: the title band
 * (`PageHeader size="compact"`), then the list's column (`ListSheet`), its
 * tabs at its head, then the toolbar and the rows. The shell's sheet is the
 * paper, so the list draws none of its own: no fill, no shadow and no inset,
 * and its tabs, search field and rows start on the title's edge. An alabaster
 * sheet with a cast inside the marble one would be paper on paper
 * (`.ai/04` § Inside the sheet). Every list page takes the shell's whole
 * content width (to the shell's own cap), so the title stands in one place on
 * every list and a wide screen shows more of the list, not more empty margin.
 *
 * A page that lays something else beside its list (the locations' map)
 * composes the column (`LIST_PAGE_COLUMN`) and its own rail.
 *
 * The caller's `PageTransition` takes `className="flex flex-col"` so the
 * column can grow to the sheet's height.
 * @module shared/ui/composites/ListPage
 */

import React, { type ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

/** The list page's column: the shell's content width, the same for every list. */
export const LIST_PAGE_COLUMN = "flex w-full flex-1 flex-col";

export interface ListSheetProps {
  readonly children: ReactNode;
  readonly className?: string;
}

/**
 * The list under its title: tabs at its head, then the toolbar and the rows,
 * laid straight on the shell's sheet. The foot's margin keeps the last row
 * clear of the phone's floating feedback button.
 */
export function ListSheet({ children, className }: ListSheetProps): React.JSX.Element {
  return <div className={cn("flex flex-col gap-5 pb-8 md:pb-12", className)}>{children}</div>;
}

export interface ListPageProps {
  /** The title band: `PageHeader size="compact"`. */
  readonly header: ReactNode;
  /** The column's content, top to bottom: tabs, fold lines, toolbar, rows. */
  readonly children: ReactNode;
}

export function ListPage({ header, children }: ListPageProps): React.JSX.Element {
  return (
    <div className={LIST_PAGE_COLUMN}>
      {header}
      <ListSheet className="flex-1">{children}</ListSheet>
    </div>
  );
}
