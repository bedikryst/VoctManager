/**
 * @file ListPage.tsx
 * @description A list page as the desk lays it out: the title band
 * (`PageHeader size="compact"`) stands on the desk, and the list is a square
 * sheet of alabaster under it with `shadow-paper` (`ListSheet`), its tabs at
 * the sheet's head, then the toolbar and the rows. Every list page takes the
 * shell's whole content width (to the shell's own cap), so the title stands
 * in one place on every list and a wide screen shows more of the list, not
 * more empty desk; on a phone the sheet stands 8 px from the screen's edges
 * with 16 px of its own margin. The sheet runs to the window's foot however
 * short the list, because a sheet that stopped under three rows would read
 * as a card.
 *
 * A page that lays something else on the desk beside its list (the locations'
 * map) composes the column (`LIST_PAGE_COLUMN`) and the sheet itself, and so
 * does a record whose header is more than a title band: the project hub
 * stands its header on the desk and lays its sections on the sheet, under the
 * hub's tab row.
 *
 * The caller's `PageTransition` takes `className="flex flex-col"` so the sheet
 * can grow to the window's height.
 * @module shared/ui/composites/ListPage
 */

import React, { type ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

/** The list page's column: the shell's content width, the same for every list. */
export const LIST_PAGE_COLUMN = "flex w-full flex-1 flex-col";

export interface ListSheetProps {
  readonly children: ReactNode;
  /**
   * `false` for a sheet whose content sets its own margins: a narrow one
   * beside a map, whose list scrolls inside it under a fixed head.
   */
  readonly padded?: boolean;
  readonly className?: string;
}

/** The list's sheet of paper: tabs at its head, then the toolbar and the rows. */
export function ListSheet({ children, padded = true, className }: ListSheetProps): React.JSX.Element {
  return (
    <div
      className={cn(
        "-mx-2 flex flex-col bg-ethereal-alabaster shadow-paper md:mx-0",
        padded && "gap-5 px-4 pt-1.5 pb-8 md:px-12 md:pt-5 md:pb-12",
        className,
      )}
    >
      {children}
    </div>
  );
}

export interface ListPageProps {
  /** The title band: `PageHeader size="compact"`. */
  readonly header: ReactNode;
  /** The sheet's content, top to bottom: tabs, fold lines, toolbar, rows. */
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
