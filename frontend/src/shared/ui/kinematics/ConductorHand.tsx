/**
 * @file ConductorHand.tsx
 * @description The conductor's hand: one ink point that says what kind of wait the user is in.
 * `opening` is the upbeat held until the content comes, `work` the 4/4 pattern of a process
 * running on its own, `held` a fermata over a wait on something outside the app, `done` the cut-off
 * that ends a process the user watched (`onCutOff` says when the result may take its place).
 * Failure has no gesture. Its tempo is the wait tempo unless a score gives its own.
 * @module shared/ui/kinematics/ConductorHand
 */

import React, { useLayoutEffect, useMemo, useRef } from "react";
import { useReducedMotion } from "framer-motion";

import { cn } from "@/shared/lib/utils";
import { FERMATA } from "@/shared/ui/engraving/lelandGlyphs";

import {
  HAND_SLOTS,
  Hand,
  fermataTransform,
  openingTakeFor,
  restingTransform,
  type HandKind,
  type HandSize,
} from "./hand/conduct";
import { WAIT_BPM } from "./hand/handFrames";

export type { HandKind, HandSize };

export interface ConductorHandProps {
  kind: HandKind;
  /** Beats per minute of a score's upbeat (`tempoFromMarking`); every other wait leaves it out. */
  tempo?: number;
  size?: HandSize;
  /** `done` only: the cut-off, when the result takes the hand's place. */
  onCutOff?: () => void;
  className?: string;
}

export function ConductorHand({
  kind,
  tempo,
  size = "card",
  onCutOff,
  className,
}: ConductorHandProps): React.JSX.Element {
  const reduced = useReducedMotion() ?? false;
  const take = useMemo(() => openingTakeFor(tempo ?? WAIT_BPM), [tempo]);
  const stageRef = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLDivElement>(null);
  const dotRef = useRef<HTMLDivElement>(null);
  const arcRef = useRef<SVGSVGElement>(null);
  const handRef = useRef<Hand | null>(null);
  const kindRef = useRef(kind);
  const onCutOffRef = useRef(onCutOff);
  useLayoutEffect(() => {
    kindRef.current = kind;
    onCutOffRef.current = onCutOff;
  });

  // Declared first so that, on unmount, it runs while the hand still moves: React runs a
  // component's layout cleanups in order, before its nodes leave the document.
  useLayoutEffect(
    () => () => {
      handRef.current?.leave();
    },
    [],
  );

  useLayoutEffect(() => {
    const stage = stageRef.current;
    const mark = markRef.current;
    const dot = dotRef.current;
    const arc = arcRef.current;
    if (!stage || !mark || !dot || !arc) return undefined;
    const hand = new Hand({ stage, mark, dot, arc }, size, take, reduced, () => onCutOffRef.current?.());
    handRef.current = hand;
    hand.play(kindRef.current);
    return () => {
      hand.dispose();
      handRef.current = null;
    };
  }, [size, take, reduced]);

  useLayoutEffect(() => {
    handRef.current?.play(kind);
  }, [kind]);

  const { box, point } = HAND_SLOTS[size];
  return (
    <div
      ref={stageRef}
      className={cn("relative shrink-0", className)}
      style={{ width: box, height: box }}
      aria-hidden="true"
    >
      <svg
        ref={arcRef}
        className="absolute inset-0 overflow-visible text-ethereal-ink"
        width={box}
        height={box}
        style={{ opacity: 0 }}
      >
        <path d={FERMATA.arc} transform={fermataTransform(size, take.rest)} fill="currentColor" />
      </svg>
      <div ref={markRef} className="absolute inset-0">
        <div
          ref={dotRef}
          className="absolute left-0 top-0 rounded-full bg-ethereal-ink"
          style={{
            width: point,
            height: point,
            margin: -point / 2,
            transform: restingTransform(size, take, kind, reduced),
          }}
        />
      </div>
    </div>
  );
}
