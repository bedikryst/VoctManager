/**
 * @file EtherealLoader.tsx
 * @description The panel's loading state: the conductor's hand over one line of text. `opening`
 * (the default) is anything the user opened; `work` a process that runs on its own. Without a
 * network either becomes `held`, the fermata: that wait resumes by itself. A score passes its tempo
 * (`tempoFromMarking`), so the upbeat gives the piece's tempo.
 * @module shared/ui/kinematics/EtherealLoader
 */

import React, { useState } from "react";
import { useTranslation } from "react-i18next";

import { useIsOnline } from "@/shared/lib/dom/useIsOnline";
import { cn } from "@/shared/lib/utils";
import { Eyebrow, Text } from "@/shared/ui/primitives/typography";

import { ConductorHand, type HandSize } from "./ConductorHand";

export interface EtherealLoaderProps {
  message?: string;
  description?: string;
  inverse?: boolean;
  /** An owned wait stays mounted through readiness. Removing its surface cancels the gesture. */
  state?: "opening" | "held" | "ready";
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
  description,
  inverse = false,
  state,
  className,
  fullHeight = true,
  kind = "opening",
  tempo,
  size,
}: EtherealLoaderProps): React.JSX.Element | null {
  const { t } = useTranslation();
  const isOnline = useIsOnline();
  const ready = state === "ready";
  const [settled, setSettled] = useState(ready);
  if (settled && !ready) setSettled(false);
  if (settled && ready) return null;
  const defaultMessage = t("shared.loader.authorizing", "Synchronizacja nut...");

  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-6",
        fullHeight ? "h-[70vh]" : "h-full py-12",
        className,
      )}
      aria-busy={!ready}
      aria-hidden={ready || undefined}
    >
      <ConductorHand
        kind={state ?? (isOnline ? kind : "held")}
        className={inverse ? "text-ink-on-inverse" : undefined}
        onCutOff={() => setSettled(true)}
        tempo={tempo}
        size={size ?? (fullHeight ? "screen" : "card")}
      />
      <Eyebrow size="overline-sm" color={inverse ? "ink-on-inverse-muted" : "graphite"} className={ready ? "invisible" : undefined}>
        {message || defaultMessage}
      </Eyebrow>
      {description && <Text size="sm" color={inverse ? "ink-on-inverse-muted" : "muted"} className="max-w-md text-center">{description}</Text>}
    </div>
  );
}
