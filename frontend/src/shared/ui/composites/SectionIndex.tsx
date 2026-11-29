/**
 * @file SectionIndex.tsx
 * @description The in-page index of a long document: one row of links to its
 * sections, meant to stick to the top of the document's scroller. It scrolls
 * sideways when the row is wider than its column, keeping the current section
 * in view, and lights that section with a marker that slides under it
 * (transform only). A section may carry a count of outstanding work. An edge
 * with links beyond it fades and carries a chevron (`ScrollRowEdges`), so the
 * sections out of sight are signalled even when the row happens to end between
 * two labels. The row's end can hold an action that stays reachable once the
 * page's header has scrolled away.
 *
 * The caller says which section is current (`useScrollSpy`) and scrolls to a
 * chosen one; the index only renders and reports the choice.
 * @module shared/ui/composites/SectionIndex
 */

import React, { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/shared/lib/utils";
import { Text } from "@/shared/ui/primitives/typography";
import { EdgeChevron, edgeMaskClass, useScrollRowEdges } from "./ScrollRowEdges";

export interface SectionIndexItem {
  readonly id: string;
  readonly label: string;
  /** Work outstanding in the section; omitted or 0 shows nothing. */
  readonly count?: number;
  /** What the count means, read out in place of the bare number. */
  readonly countLabel?: string;
}

interface SectionIndexProps {
  readonly items: readonly SectionIndexItem[];
  readonly activeId: string | null;
  readonly onSelect: (id: string) => void;
  readonly ariaLabel: string;
  /** Held at the row's right end, outside the part that scrolls sideways. */
  readonly trailing?: ReactNode;
  readonly className?: string;
  /** Sizes the links, as when the row has to line up with a neighbouring band. */
  readonly linkClassName?: string;
}

interface MarkerBox {
  readonly left: number;
  readonly width: number;
}

export const SectionIndex = ({
  items,
  activeId,
  onSelect,
  ariaLabel,
  trailing,
  className,
  linkClassName,
}: SectionIndexProps): React.JSX.Element => {
  const rowRef = useRef<HTMLDivElement>(null);
  const linkRefs = useRef(new Map<string, HTMLAnchorElement>());
  const [marker, setMarker] = useState<MarkerBox | null>(null);
  // What the links' boxes depend on. A caller rebuilds `items` on every render,
  // and re-placing on each would scroll back a row the reader moved by hand.
  const itemsKey = items.map((item) => `${item.id}\u0000${item.label}\u0000${item.count ?? 0}`).join("\u0001");

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return undefined;
    const place = (): void => {
      const link = activeId ? linkRefs.current.get(activeId) : undefined;
      if (!link) {
        setMarker(null);
        return;
      }
      const next = { left: link.offsetLeft, width: link.offsetWidth };
      setMarker((prev) => (prev?.left === next.left && prev.width === next.width ? prev : next));
      // Sideways only: scrollIntoView would also move the page under the index.
      const start = link.offsetLeft;
      const end = start + link.offsetWidth;
      if (start < row.scrollLeft) row.scrollTo({ left: start });
      else if (end > row.scrollLeft + row.clientWidth) row.scrollTo({ left: end - row.clientWidth });
    };
    place();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    observer?.observe(row);
    return () => observer?.disconnect();
  }, [activeId, itemsKey]);

  // Declared after the placement, so the edges are measured once the row has
  // scrolled the current link into view.
  const { hidden, scrollPage } = useScrollRowEdges(rowRef, `${activeId ?? ""}\u0002${itemsKey}`);

  return (
    <nav aria-label={ariaLabel} className={cn("flex min-w-0 items-center gap-3", className)}>
      {/* Pulled out by the links' padding, so the first label starts on the
          column's edge like the text under it. */}
      <div className="relative -ml-2 min-w-0 flex-1">
        {hidden.start && <EdgeChevron side="start" onPress={() => scrollPage(-1)} />}
        {hidden.end && <EdgeChevron side="end" onPress={() => scrollPage(1)} />}
        <div
          ref={rowRef}
          className={cn("no-scrollbar relative overflow-x-auto", edgeMaskClass(hidden))}
        >
          <div className="flex w-max items-stretch gap-1">
            {items.map((item) => {
              const isActive = item.id === activeId;
              return (
                <a
                  key={item.id}
                  ref={(node) => {
                    if (node) linkRefs.current.set(item.id, node);
                    else linkRefs.current.delete(item.id);
                  }}
                  href={`#${item.id}`}
                  aria-current={isActive ? "location" : undefined}
                  onClick={(event) => {
                    event.preventDefault();
                    onSelect(item.id);
                  }}
                  className={cn(
                    "flex min-h-11 shrink-0 items-center gap-1.5 rounded-control px-2 transition-colors duration-200",
                    "focus-ring-inset",
                    isActive
                      ? "text-ethereal-ink"
                      : "text-ethereal-graphite hover:text-ethereal-ink",
                    linkClassName,
                  )}
                >
                  <Text as="span" size="base" weight="medium" color="inherit" className="whitespace-nowrap">
                    {item.label}
                  </Text>
                  {item.count ? (
                    <>
                      <Text as="span" size="sm" weight="semibold" color="amethyst" className="tabular-nums" aria-hidden="true">
                        {item.count}
                      </Text>
                      {item.countLabel && <Text as="span" className="sr-only">{item.countLabel}</Text>}
                    </>
                  ) : null}
                </a>
              );
            })}
          </div>
          {/* One pixel wide, stretched to the link: the slide and the resize
              are both a transform, so the compositor runs them. */}
          <span
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute bottom-0 left-0 h-0.5 w-px origin-left rounded-full bg-ethereal-ink transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none",
              marker ? "opacity-100" : "opacity-0",
            )}
            style={marker ? { transform: `translateX(${marker.left}px) scaleX(${marker.width})` } : undefined}
          />
        </div>
      </div>
      {trailing}
    </nav>
  );
};
