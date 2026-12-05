/**
 * @file EtherealLoader.tsx
 * @description The panel's loading state: the conductor's hand over one line of text. `opening`
 * (the default) is anything the user opened; `work` a process that runs on its own. Without a
 * network either becomes `held`, the fermata: that wait resumes by itself. A score passes its tempo
 * (`tempoFromMarking`), so the upbeat gives the piece's tempo.
 * @module shared/ui/kinematics/EtherealLoader
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { useIsOnline } from "@/shared/lib/dom/useIsOnline";
import { cn } from "@/shared/lib/utils";
import { Eyebrow } from "@/shared/ui/primitives/typography";

import { ConductorHand, type HandSize } from "./ConductorHand";

export interface EtherealLoaderProps {
  message?: string;
  className?: string;
  /** The whole work area waits (a route, a page): the tall box and the hand at full size. */
  fullHeight?: boolean;
  kind?: "opening" | "work";
  /** Beats per minute; a score's alone. */
  tempo?: number;
  /** Defaults to the empty-screen hand when `fullHeight`, the card hand otherwise. */
  size?: HandSize;
}

export function EtherealLoader({
  message,
  className,
  fullHeight = true,
  kind = "opening",
  tempo,
  size,
}: EtherealLoaderProps): React.JSX.Element {
  const { t } = useTranslation();
  const isOnline = useIsOnline();
  const defaultMessage = t("shared.loader.authorizing", "Synchronizacja nut...");

  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-6",
        fullHeight ? "h-[70vh]" : "h-full py-12",
        className,
      )}
      aria-busy="true"
    >
      <ConductorHand
        kind={isOnline ? kind : "held"}
        tempo={tempo}
        size={size ?? (fullHeight ? "screen" : "card")}
      />
      <Eyebrow size="overline-sm" color="graphite">
        {message || defaultMessage}
      </Eyebrow>
    </div>
  );
}
