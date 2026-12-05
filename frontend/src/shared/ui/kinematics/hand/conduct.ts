/**
 * @file conduct.ts
 * @description Plays the conductor's hand: the model's keyframes (`handFrames.ts`) chained as the
 * waits of the panel ask, on one ink point, through the Web Animations API. Every motion is a
 * transform or an opacity, linear between dense keyframes, so the curves are the model's and the
 * compositor runs them.
 *
 * - opening: the upbeat, held at the top drifting up; after a long hold the hand lowers and
 *   prepares again. When the content arrives the hand outlives its loader for a moment: it falls
 *   on one over the arriving content and fades on the rebound. A loader that replaces it in the
 *   same commit (a route's chunk, then its data) takes the gesture over instead, so a chain of
 *   loaders reads as one upbeat, never as a downbeat and a new preparation.
 * - work: the preparation, then the 4/4 pattern looping through four slightly different bars.
 *   Every work hand on screen beats in time with the first, as a choir follows one conductor:
 *   one that starts while another is beating skips the preparation and comes in on its bar.
 * - held: the point stands still as the dot of a fermata.
 * - done: work's ending. The hand finishes the bar, settles, holds a beat and cuts off; the result
 *   takes its place at the cut-off.
 * @module shared/ui/kinematics/hand/conduct
 */

import { FERMATA } from "@/shared/ui/engraving/lelandGlyphs";

import {
  FRAME_STRIDE,
  OPENING_TAKES,
  WORK_TAKE,
  type Frames,
  type OpeningTake,
} from "./handFrames";

export type HandKind = "opening" | "work" | "held" | "done";
export type HandSize = "inline" | "card" | "screen";

/**
 * The slots the bench drew the hand in, and the point in each. One scale per slot for every
 * gesture and tempo, so a slower tempo is drawn bigger, as the model means it to be.
 */
export const HAND_SLOTS: Record<HandSize, { readonly box: number; readonly point: number }> = {
  inline: { box: 22, point: 3 },
  card: { box: 96, point: 5 },
  screen: { box: 260, point: 8 },
};

/** Seconds: the point appearing, fading when it leaves without a downbeat, the arc's going. */
const FADE_IN = 0.12;
const FADE_OUT = 0.25;
const ARC_OUT = 0.2;

/** A loader shown for less than about a frame was never seen, so it owes no downbeat. */
const SEEN_AFTER_MS = 20;

interface Placement {
  readonly px: number;
  readonly ox: number;
  readonly oy: number;
}

const placementOf = (size: HandSize): Placement => {
  const { box } = HAND_SLOTS[size];
  const px = box / 1.5;
  return { px, ox: box / 2 + 0.08 * px, oy: box - 0.2 * px };
};

/** The opening drawn at the nearest tempo of the table, by ratio, as tempo is heard. */
export const openingTakeFor = (bpm: number): OpeningTake => {
  let best = OPENING_TAKES[0];
  for (const take of OPENING_TAKES) {
    if (Math.abs(Math.log(take.bpm / bpm)) < Math.abs(Math.log(best.bpm / bpm))) best = take;
  }
  return best;
};

type Shift = (t: number) => readonly [number, number];

const pointTransform = (place: Placement, x: number, y: number, phi = 0, stretch = 1): string =>
  `translate(${(place.ox + x * place.px).toFixed(2)}px, ${(place.oy - y * place.px).toFixed(2)}px)` +
  ` rotate(${phi.toFixed(4)}rad) scale(${stretch.toFixed(4)}, ${(1 / stretch).toFixed(4)}) rotate(${(-phi).toFixed(4)}rad)`;

/**
 * Frames to keyframes: the point's place, and its stretch turned onto its principal axis. The
 * axis angle is unwrapped by half-turns, so no interpolation ever spins the point.
 */
function toKeyframes(frames: Frames, duration: number, place: Placement, shift?: Shift): Keyframe[] {
  const out: Keyframe[] = [];
  let phi = 0;
  let offset = 0;
  for (let i = 0; i < frames.length; i += FRAME_STRIDE) {
    const t = frames[i];
    const [dx, dy] = shift ? shift(t) : [0, 0];
    const p = frames[i + 3];
    const q = frames[i + 4];
    const r = Math.hypot(p, q);
    if (r > 0.005) {
      let a = -Math.atan2(q, p) / 2;
      while (a - phi > Math.PI / 2) a -= Math.PI;
      while (a - phi < -Math.PI / 2) a += Math.PI;
      phi = a;
    }
    offset = Math.max(offset, Math.min(1, t / duration));
    out.push({
      offset,
      transform: pointTransform(place, frames[i + 1] + dx, frames[i + 2] + dy, phi, Math.exp(r)),
    });
  }
  out[0].offset = 0;
  out[out.length - 1].offset = 1;
  return out;
}

/** The point's place at time t of a frame list, by the same straight runs the browser draws. */
function positionAt(frames: Frames, t: number): [number, number] {
  for (let i = FRAME_STRIDE; i < frames.length; i += FRAME_STRIDE) {
    if (frames[i] >= t) {
      const t0 = frames[i - FRAME_STRIDE];
      const u = frames[i] > t0 ? (t - t0) / (frames[i] - t0) : 1;
      return [
        frames[i - FRAME_STRIDE + 1] + (frames[i + 1] - frames[i - FRAME_STRIDE + 1]) * u,
        frames[i - FRAME_STRIDE + 2] + (frames[i + 2] - frames[i - FRAME_STRIDE + 2]) * u,
      ];
    }
  }
  return [frames[frames.length - FRAME_STRIDE + 1], frames[frames.length - FRAME_STRIDE + 2]];
}

const seconds = (animation: Animation | null): number => {
  const time = animation?.currentTime;
  return typeof time === "number" ? time / 1000 : 0;
};

const fade = (node: Element, from: number, to: number, duration: number, delay = 0): Animation =>
  node.animate([{ opacity: from }, { opacity: to }], {
    duration: duration * 1000,
    delay: delay * 1000,
    easing: "linear",
    fill: "both",
  });

/** Where an opening cycle stands: its share of the lift, the hold, or the lowering and rest. */
type CyclePhase = { readonly section: "lift" | "hold" | "lower"; readonly share: number };

const phaseOf = (take: OpeningTake, time: number): CyclePhase => {
  if (time < take.liftEnd) return { section: "lift", share: time / take.liftEnd };
  if (time < take.holdEnd) return { section: "hold", share: (time - take.liftEnd) / (take.holdEnd - take.liftEnd) };
  return { section: "lower", share: (time - take.holdEnd) / (take.cycleDuration - take.holdEnd) };
};

const timeOf = (take: OpeningTake, phase: CyclePhase): number => {
  if (phase.section === "lift") return phase.share * take.liftEnd;
  if (phase.section === "hold") return take.liftEnd + phase.share * (take.holdEnd - take.liftEnd);
  return take.holdEnd + phase.share * (take.cycleDuration - take.holdEnd);
};

/* ---------- The downbeat after the loader is gone ---------- */

interface Afterimage {
  readonly phase: CyclePhase;
  readonly cancel: () => void;
}

/** An opening that just ended and has not been taken over. Lives for one commit at most. */
let pendingAfterimage: Afterimage | null = null;

function makeDot(size: HandSize): HTMLDivElement {
  const d = HAND_SLOTS[size].point;
  const dot = document.createElement("div");
  dot.className = "absolute left-0 top-0 rounded-full bg-ethereal-ink";
  dot.style.width = `${d}px`;
  dot.style.height = `${d}px`;
  dot.style.margin = `${-d / 2}px`;
  return dot;
}

/**
 * The loader is gone and its content is arriving where it stood: the hand finishes the upbeat
 * there, falls on one and fades on the rebound. Lowered when the content came, it only fades. The
 * point is redrawn at the stage's place on screen, over everything, for under a second.
 */
function leaveDownbeat(stage: HTMLElement, size: HandSize, take: OpeningTake, time: number): void {
  const rect = stage.getBoundingClientRect();
  if (!stage.isConnected || rect.width === 0) return;
  const place = placementOf(size);
  const ghost = document.createElement("div");
  ghost.className = "pointer-events-none fixed z-toast";
  ghost.setAttribute("aria-hidden", "true");
  ghost.style.left = `${rect.left}px`;
  ghost.style.top = `${rect.top}px`;
  ghost.style.width = `${rect.width}px`;
  ghost.style.height = `${rect.height}px`;
  const dot = makeDot(size);
  ghost.append(dot);
  document.body.append(ghost);

  const phase = phaseOf(take, time);
  let total: number;
  if (phase.section === "lower") {
    const cycle = dot.animate(toKeyframes(take.cycle, take.cycleDuration, place), {
      duration: take.cycleDuration * 1000,
      easing: "linear",
      fill: "forwards",
    });
    cycle.currentTime = time * 1000;
    fade(ghost, 1, 0, FADE_OUT);
    total = FADE_OUT;
  } else {
    const toTop = phase.section === "lift" ? take.liftEnd - time : 0;
    if (phase.section === "lift") {
      const lift = dot.animate(toKeyframes(take.cycle, take.cycleDuration, place), {
        duration: take.cycleDuration * 1000,
        easing: "linear",
        fill: "forwards",
      });
      lift.currentTime = time * 1000;
    }
    // A hand that drifted up while it held falls from where it got to: the drift is carried into
    // the fall and runs out by the ictus, where the hand reverses anyway.
    const [hx, hy] = phase.section === "hold" ? positionAt(take.cycle, time) : take.apex;
    const dx = hx - take.apex[0];
    const dy = hy - take.apex[1];
    const shift: Shift = (t) => {
      const left = Math.max(0, 1 - t / take.ictus);
      return [dx * left, dy * left];
    };
    dot.animate(toKeyframes(take.drop, take.dropDuration, place, shift), {
      duration: take.dropDuration * 1000,
      delay: toTop * 1000,
      easing: "linear",
      fill: "forwards",
    });
    fade(ghost, 1, 0, take.reboundEnd - take.ictus, toTop + take.ictus);
    total = toTop + take.reboundEnd;
  }

  const removal = window.setTimeout(() => ghost.remove(), total * 1000 + 50);
  const afterimage: Afterimage = {
    phase,
    cancel: () => {
      window.clearTimeout(removal);
      ghost.remove();
    },
  };
  pendingAfterimage = afterimage;
  queueMicrotask(() => {
    if (pendingAfterimage === afterimage) pendingAfterimage = null;
  });
}

/** An opening that starts while another has just ended continues its gesture, unseen as a seam. */
function takeOverAfterimage(): CyclePhase | null {
  const afterimage = pendingAfterimage;
  if (!afterimage) return null;
  pendingAfterimage = null;
  afterimage.cancel();
  return afterimage.phase;
}

/* ---------- One beat for every work hand ---------- */

/** When the loop of the first work hand still on screen began, on the document's timeline. */
let workEpoch: number | null = null;
let workHands = 0;

const timelineNow = (): number => {
  const now = document.timeline.currentTime;
  return typeof now === "number" ? now : performance.now();
};

/* ---------- The hand ---------- */

export interface HandNodes {
  readonly stage: HTMLElement;
  /** Carries the point's opacity, so the point's own transform is the motion alone. */
  readonly mark: HTMLElement;
  readonly dot: HTMLElement;
  readonly arc: SVGSVGElement;
}

/** Where the fermata's arc goes so that its dot is the point at rest. */
export function fermataTransform(size: HandSize, rest: readonly [number, number]): string {
  const place = placementOf(size);
  const s = HAND_SLOTS[size].point / (2 * FERMATA.dotRadius);
  const x = place.ox + rest[0] * place.px - FERMATA.dotX * s;
  const y = place.oy - rest[1] * place.px - FERMATA.dotY * s;
  return `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${s.toFixed(4)})`;
}

/** The point's transform before any animation runs: at rest, or at the top when nothing moves. */
export function restingTransform(size: HandSize, take: OpeningTake, kind: HandKind, reduced: boolean): string {
  const place = placementOf(size);
  const at = reduced && kind !== "held" ? (kind === "opening" ? take.apex : WORK_TAKE.apex) : take.rest;
  return pointTransform(place, at[0], at[1]);
}

export class Hand {
  private kind: HandKind | null = null;
  private motion: Animation[] = [];
  /** The opening's cycle, or the work loop, whose time says where the gesture stands. */
  private clock: Animation | null = null;
  private cutOffTimer = 0;
  private beatsWithOthers = false;
  private readonly startedAt = performance.now();
  private readonly place: Placement;

  constructor(
    private readonly nodes: HandNodes,
    private readonly size: HandSize,
    private readonly take: OpeningTake,
    private readonly reduced: boolean,
    private readonly onCutOff: () => void,
  ) {
    this.place = placementOf(size);
  }

  play(kind: HandKind): void {
    if (kind === this.kind) return;
    const previous = this.kind;
    this.kind = kind;
    if (kind === "done") {
      this.end(previous);
      return;
    }
    this.stop();
    const { mark, dot, arc } = this.nodes;
    const fromHeld = previous === "held";
    if (kind === "held") {
      dot.style.transform = pointTransform(this.place, this.take.rest[0], this.take.rest[1]);
      this.motion.push(fade(mark, 0, 1, FADE_OUT), fade(arc, 0, 1, FADE_OUT));
      return;
    }
    // From the fermata the point is already where the preparation starts: only the arc goes.
    this.motion.push(fromHeld ? fade(arc, 1, 0, ARC_OUT) : fade(mark, 0, 1, FADE_IN));
    if (this.reduced) {
      dot.style.transform = restingTransform(this.size, this.take, kind, true);
      return;
    }
    if (kind === "opening") this.startOpening(previous === null ? takeOverAfterimage() : null);
    else this.startWork();
  }

  /** Unmounted: an opening that was seen falls on one where it stood. */
  leave(): void {
    window.clearTimeout(this.cutOffTimer);
    if (this.kind !== "opening" || this.reduced || !this.clock) return;
    if (performance.now() - this.startedAt < SEEN_AFTER_MS) return;
    const time = seconds(this.clock) % this.take.cycleDuration;
    leaveDownbeat(this.nodes.stage, this.size, this.take, time);
  }

  dispose(): void {
    window.clearTimeout(this.cutOffTimer);
    this.stop();
  }

  private stop(): void {
    for (const animation of this.motion) animation.cancel();
    this.motion = [];
    this.clock = null;
    if (this.beatsWithOthers) {
      this.beatsWithOthers = false;
      workHands -= 1;
      if (workHands === 0) workEpoch = null;
    }
  }

  private startOpening(from: CyclePhase | null): void {
    const { take } = this;
    const cycle = this.nodes.dot.animate(toKeyframes(take.cycle, take.cycleDuration, this.place), {
      duration: take.cycleDuration * 1000,
      iterations: Infinity,
      easing: "linear",
    });
    if (from) cycle.currentTime = timeOf(take, from) * 1000;
    this.motion.push(cycle);
    this.clock = cycle;
  }

  private startWork(): void {
    const { dot } = this.nodes;
    const loopFrames = toKeyframes(WORK_TAKE.loop, WORK_TAKE.loopDuration, this.place);
    this.beatsWithOthers = true;
    workHands += 1;
    if (workEpoch !== null) {
      // Others are beating: come in on their bar, where their loop stands now. The clock then
      // reads as if this hand had prepared with them.
      const loop = dot.animate(loopFrames, {
        duration: WORK_TAKE.loopDuration * 1000,
        delay: WORK_TAKE.introDuration * 1000,
        iterations: Infinity,
        easing: "linear",
      });
      loop.currentTime = WORK_TAKE.introDuration * 1000 + ((timelineNow() - workEpoch) % (WORK_TAKE.loopDuration * 1000));
      this.motion.push(loop);
      this.clock = loop;
      return;
    }
    workEpoch = timelineNow() + WORK_TAKE.introDuration * 1000;
    const intro = dot.animate(toKeyframes(WORK_TAKE.intro, WORK_TAKE.introDuration, this.place), {
      duration: WORK_TAKE.introDuration * 1000,
      easing: "linear",
      fill: "both",
    });
    // Created with the intro, so its time counts from the preparation: downbeats fall at
    // firstDownbeat + k * bar on it. Before its delay it fills nothing and the intro shows.
    const loop = dot.animate(loopFrames, {
      duration: WORK_TAKE.loopDuration * 1000,
      delay: WORK_TAKE.introDuration * 1000,
      iterations: Infinity,
      easing: "linear",
    });
    this.motion.push(intro, loop);
    this.clock = loop;
  }

  /** Done: the hand ends the bar it is in, then the release; the result comes at the cut-off. */
  private end(previous: HandKind | null): void {
    if (previous !== "work" || this.reduced || !this.clock) {
      this.stop();
      this.nodes.mark.style.opacity = "0";
      queueMicrotask(this.onCutOff);
      return;
    }
    const elapsed = seconds(this.clock);
    const bars = Math.max(0, Math.ceil((elapsed - WORK_TAKE.firstDownbeat) / WORK_TAKE.bar));
    const wait = WORK_TAKE.firstDownbeat + bars * WORK_TAKE.bar - elapsed;
    const ending = this.nodes.dot.animate(toKeyframes(WORK_TAKE.ending, WORK_TAKE.endingDuration, this.place), {
      duration: WORK_TAKE.endingDuration * 1000,
      delay: wait * 1000,
      easing: "linear",
      fill: "forwards",
    });
    this.motion.push(ending, fade(this.nodes.mark, 1, 0, 0.3, wait + WORK_TAKE.cutOff + 0.1));
    this.cutOffTimer = window.setTimeout(this.onCutOff, (wait + WORK_TAKE.cutOff) * 1000);
  }
}
