/**
 * @file PageHeader.tsx
 * @description A page's title with its actions. `compact` is the title band a
 * list page stands on the desk above its sheet (`ListPage`); `dashboard` and
 * `standard` head the pages that are not lists yet.
 */

import React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/shared/lib/utils";
import { Eyebrow, Heading, Emphasis } from "@/shared/ui/primitives/typography";

const pageHeaderVariants = cva(
  "flex w-full flex-col gap-6 md:flex-row md:items-end md:justify-between",
  {
    variants: {
      size: {
        dashboard: "mb-8 px-5 md:px-0",
        standard: "mb-6 px-0",
        // The title band on the desk above a sheet (`ListPage`): the page's
        // title in the serif at 46 px (34 px on a phone) and its actions,
        // bottom-aligned, then the sheet. At every width the title and its
        // actions share one row; below `md` the actions are icons
        // (`ToolbarButton`) and the eyebrow steps aside.
        compact:
          "mb-3 flex-row items-center justify-between gap-3 px-0.5 pt-1 md:mb-5.5 md:items-end md:gap-6 md:pt-2.5",
      },
    },
    defaultVariants: {
      size: "standard",
    },
  },
);

export interface PageHeaderProps
  extends
    Omit<React.HTMLAttributes<HTMLElement>, "title">,
    VariantProps<typeof pageHeaderVariants> {
  roleText?: string;
  title: string;
  titleHighlight?: string;
  rightContent?: React.ReactNode;
}

export function PageHeader({
  roleText,
  title,
  titleHighlight,
  rightContent,
  size,
  className,
  ...props
}: PageHeaderProps): React.JSX.Element {
  const isDashboard = size === "dashboard";
  const isCompact = size === "compact";

  return (
    <header className={cn(pageHeaderVariants({ size }), className)} {...props}>
      <div className="min-w-0 max-w-3xl">
        {roleText && (
          <div
            className={cn(
              "mb-4 flex items-center",
              // The overline is an approach to a page. A compact
              // header has no approach — and on a phone the nav dock's active
              // tab is already saying which section this is.
              isCompact && "hidden md:flex",
            )}
          >
            <Eyebrow color="muted">{roleText}</Eyebrow>
          </div>
        )}

        <Heading
          as="h1"
          size={isDashboard ? "huge" : isCompact ? "page" : "3xl"}
          weight="medium"
          className={cn(isCompact && "truncate")}
        >
          {title} {titleHighlight && <Emphasis>{titleHighlight}</Emphasis>}
        </Heading>
      </div>

      {rightContent && (
        <div
          className={cn(
            "flex w-full items-center md:w-auto md:shrink-0 md:pb-1",
            // Sharing the title's row, the action takes only what it needs —
            // full width would push the title out of the header entirely.
            isCompact && "w-auto shrink-0",
          )}
        >
          {rightContent}
        </div>
      )}
    </header>
  );
}
