/**
 * @file PanelToaster.tsx
 * @description The panel's one toast surface: sonner, unstyled, each toast a
 * square slip of the sheet's alabaster with paper's cast, laid under the
 * cover's bar at the top of the sheet (on a phone, under its top bar), so it
 * never lies on the cover's own words. A toast says what just happened in one
 * sentence of ink; the only hue is crimson, on an error's glyph. Its act
 * (`Cofnij`) is an underlined ink word at the slip's right, never a filled
 * button. No close button: a toast leaves by itself or under a swipe, and one
 * that must stay until it is answered (an urgent message from the board) draws
 * its own. A `toast.custom` slip gets the same surface and lays out only its
 * content.
 * @module shared/ui/composites/PanelToaster
 */
import React from "react";
import { Toaster } from "sonner";
import { AlertCircle, AlertTriangle, Check, Info } from "lucide-react";

/** The cover's bar is 72 px on the desk; the slip stands 12 px into the sheet. */
const DESK_OFFSET = { top: 84 } as const;
/** The phone's top bar is 60 px and its sheet stands 8 px from the edges. */
const PHONE_OFFSET = { top: 68, left: 16, right: 16 } as const;

const ACT =
  "ml-auto shrink-0 self-center rounded-chip text-sm font-medium underline decoration-hairline-strong underline-offset-4 transition-colors hover:decoration-ethereal-ink focus-ring";

const ICONS = {
  success: <Check size={16} strokeWidth={2} className="text-ethereal-ink" aria-hidden="true" />,
  info: <Info size={16} strokeWidth={2} className="text-ethereal-graphite" aria-hidden="true" />,
  warning: <AlertTriangle size={16} strokeWidth={2} className="text-ethereal-ink" aria-hidden="true" />,
  error: <AlertCircle size={16} strokeWidth={2} className="text-ethereal-crimson" aria-hidden="true" />,
};

interface PanelToasterProps {
  /** The resolved theme: sonner draws its loader from it. */
  readonly theme: "light" | "dark";
}

export const PanelToaster = ({ theme }: PanelToasterProps): React.JSX.Element => (
  <Toaster
    position="top-center"
    theme={theme}
    offset={DESK_OFFSET}
    mobileOffset={PHONE_OFFSET}
    duration={4000}
    icons={ICONS}
    toastOptions={{
      unstyled: true,
      classNames: {
        toast:
          "flex w-full items-start gap-3 bg-ethereal-alabaster px-4 py-3 text-ethereal-ink shadow-paper",
        icon: "mt-0.5 flex size-4 shrink-0 items-center justify-center",
        content: "flex min-w-0 flex-1 flex-col gap-0.5",
        title: "text-sm font-medium leading-snug",
        // sonner colours a description itself on its dark skin, by an attribute
        // selector a class cannot outrank.
        description: "text-xs leading-snug !text-ethereal-graphite",
        actionButton: `${ACT} text-ethereal-ink`,
        cancelButton: `${ACT} text-ethereal-graphite`,
      },
    }}
  />
);
