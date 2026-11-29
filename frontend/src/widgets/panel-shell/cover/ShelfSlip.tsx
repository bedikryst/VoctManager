/**
 * @file ShelfSlip.tsx
 * @description The phone's shelf: a slip of paper that drops from under the top
 * bar when the tab (or "Projekty") is tapped, so the tab that was tapped stays
 * in view. It holds the projects in preparation, the open one marked by a bar
 * of paper (never gold), then `Archiwum` and, for a manager, `Nowy projekt`;
 * below a rule, the rooms the bottom bar does not hold (a manager's Biuro),
 * the current one marked by the same bar, since nothing else on a phone
 * names the room the page belongs to.
 *
 * It occupies the sheet's and the bottom bar's grid area (the caller places
 * it), so it needs no measured offset to start under the top bar. The motion
 * is the accepted mock's: the scrim fades in 260 ms, the slip drops 340 ms on
 * the slip curve; closing, the scrim fades 200 ms and the slip rises 220 ms.
 *
 * It stays mounted so it can rise out of view, and it stays mounted on the
 * desk too, hidden. So it is a modal dialog only while it is down: every check
 * for an open overlay (`[` `]`, the piece card's review keys, the push offer)
 * reads `aria-modal` or `role="dialog"`, and a closed slip carrying them would
 * hold all of them off for good. While down it keeps Tab inside itself, as
 * `aria-modal` promises; while rising it is already inert.
 * @module widgets/panel-shell/cover/ShelfSlip
 */

import React, { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { ShellRoom } from "@/shared/config/navigation/dashboard.config";
import { useFocusTrap } from "@/shared/lib/dom/useFocusTrap";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/primitives/Button";
import { Heading, Text } from "@/shared/ui/primitives/typography";

export interface ShelfSlipProject {
  readonly id: string;
  readonly title: string;
  readonly when: string;
  /** The chip before the date (`Szkic`, `Po terminie`), or null. */
  readonly flagLabel: string | null;
  readonly to: string;
}

interface ShelfSlipProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly projects: readonly ShelfSlipProject[];
  readonly openId: string | null;
  readonly archiveTo: string;
  /** `Nowy projekt`'s address, for a manager; null hides it. */
  readonly newProjectTo: string | null;
  readonly rooms: readonly { readonly room: ShellRoom; readonly to: string; readonly isCurrent: boolean }[];
  readonly className?: string;
}

/** The bar of paper beside the open project or the current room. */
const PaperBar = (): React.JSX.Element => (
  <span aria-hidden="true" className="absolute bottom-2.5 left-0 top-2.5 w-1 rounded-sm bg-ethereal-ink/15" />
);

export const ShelfSlip = ({
  isOpen,
  onClose,
  projects,
  openId,
  archiveTo,
  newProjectTo,
  rooms,
  className,
}: ShelfSlipProps): React.JSX.Element => {
  const { t } = useTranslation();
  const slipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    slipRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);
  // After the focus above, so the trap finds focus already inside and keeps it.
  useFocusTrap(slipRef, isOpen);

  return (
    <div
      inert={!isOpen}
      className={cn(
        "relative z-nav-sheet overflow-hidden",
        isOpen ? "visible" : "invisible [transition:visibility_0s_linear_220ms]",
        className,
      )}
    >
      <div
        aria-hidden="true"
        onClick={onClose}
        // Black in both themes, as every scrim is (`ConfirmModal`).
        className={cn(
          "absolute inset-0 bg-black/40 ease-linear",
          isOpen ? "opacity-100 duration-260" : "opacity-0 duration-200",
          "transition-opacity",
        )}
      />
      <div
        ref={slipRef}
        role={isOpen ? "dialog" : undefined}
        aria-modal={isOpen ? true : undefined}
        aria-label={isOpen ? t("dashboard.shell.shelf.projects") : undefined}
        tabIndex={-1}
        className={cn(
          "absolute inset-x-0 top-0 max-h-full overflow-y-auto rounded-b-sheet bg-ethereal-marble px-4.5 pb-4 pt-3.5 text-ethereal-ink shadow-folio outline-none",
          "transition-transform",
          isOpen
            ? "[transform:translateY(0)] duration-340 ease-slip"
            : "[transform:translateY(-104%)] duration-220 ease-in",
        )}
      >
        <Text as="p" size="sm" color="muted" className="mb-1.5">
          {t("dashboard.shell.shelf.projects")}
        </Text>
        {projects.length === 0 ? (
          <Heading as="p" size={null} weight="normal" color="graphite" className="py-2 font-serif text-lg italic leading-snug text-balance">
            {t("dashboard.shell.shelf.empty")}
          </Heading>
        ) : (
          <ul>
            {projects.map((project) => (
              <li key={project.id}>
                <Link
                  to={project.to}
                  onClick={onClose}
                  aria-current={project.id === openId ? "page" : undefined}
                  className="relative block border-b border-hairline py-2.75 pl-3.5 outline-none focus-ring-inset"
                >
                  {project.id === openId && <PaperBar />}
                  <Heading as="span" size={null} weight="medium" className="block text-[23px] leading-[1.15] tracking-normal">
                    {project.title}
                  </Heading>
                  <Text as="span" size="sm" color="graphite">
                    {project.flagLabel ? `${project.flagLabel} · ${project.when}` : project.when}
                  </Text>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <div className="mb-3 mt-3.5 flex flex-wrap gap-2.5">
          <Button asChild variant="outline" size="sm" casing="sentence">
            <Link to={archiveTo} onClick={onClose}>
              {t("dashboard.shell.shelf.archive")}
            </Link>
          </Button>
          {newProjectTo && (
            <Button asChild variant="outline" size="sm" casing="sentence">
              <Link to={newProjectTo} onClick={onClose}>
                <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
                {t("dashboard.shell.shelf.new")}
              </Link>
            </Button>
          )}
        </div>
        {rooms.length > 0 && (
          <>
            <div aria-hidden="true" className="mb-1.5 mt-1 h-px bg-hairline-strong" />
            <ul>
              {rooms.map(({ room, to, isCurrent }) => (
                <li key={room.id}>
                  <Link
                    to={to}
                    onClick={onClose}
                    aria-current={isCurrent ? "page" : undefined}
                    className={cn(
                      "relative block py-2.75 pl-3.5 outline-none focus-ring-inset",
                      isCurrent ? "text-ethereal-ink" : "text-ethereal-graphite",
                    )}
                  >
                    {isCurrent && <PaperBar />}
                    <Text as="span" size="md" weight="medium" color="inherit">
                      {t(room.labelKey)}
                    </Text>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
};
