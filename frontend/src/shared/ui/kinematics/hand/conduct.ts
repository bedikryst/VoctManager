/**
 * @file conduct.ts
 * @description Plays the conductor's hand: the model's keyframes (`handFrames.ts`) chained as the
 * waits of the panel ask, on one ink point, through the Web Animations API. Every motion is a
 * transform or an opacity, linear between dense keyframes, so the curves are the model's and the
 * compositor runs them.
 *
 * - opening: the upbeat, held at the top drifting up; after a long hold the hand lowers and
 *   prepares again. On explicit readiness it falls on one inside its own surface.
 * - work: the preparation, then the 4/4 pattern looping through four slightly different bars.
 *   Every work hand on screen beats in time with the first, as a choir follows one conductor:
 *   one that starts while another is beating skips the preparation and comes in on its bar.
 * - held: the point stands still as the dot of a fermata.
 * - done: work's ending. The hand releases on the next beat and the result
 *   takes its place at the cut-off.
 * @module shared/ui/kinematics/hand/conduct
 */

import { FERMATA } from "@/shared/ui/engraving/lelandGlyphs";

import {
  FRAME_STRIDE,
  OPENING_TAKES,
  WAIT_BPM,
  WORK_TAKE,
  type Frames,
  type OpeningTake,
} from "./handFrames";

export type HandKind = "opening" | "ready" | "work" | "held" | "done";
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
  if (!Number.isFinite(bpm) || bpm <= 0) bpm = WAIT_BPM;
  let best = OPENING_TAKES[0];
  for (const take of OPENING_TAKES) {
    if (Math.abs(Math.log(take.bpm / bpm)) < Math.abs(Math.log(best.bpm / bpm))) best = take;
  }
  if (best.bpm === bpm) return best;

  // Keep the take's geometry. Only time spent moving follows the written beat.
  const scale = best.bpm / bpm;
  const hold = best.holdEnd - best.liftEnd;
  const cycleTime = (t: number) => {
    if (t <= best.liftEnd) return t * scale;
    if (t <= best.holdEnd) return best.liftEnd * scale + t - best.liftEnd;
    return (t - hold) * scale + hold;
  };
  return {
    ...best, bpm,
    cycle: best.cycle.map((v, i) => i % FRAME_STRIDE === 0 ? cycleTime(v) : v),
    cycleDuration: cycleTime(best.cycleDuration),
    liftEnd: cycleTime(best.liftEnd),
    holdEnd: cycleTime(best.holdEnd),
    drop: best.drop.map((v, i) => i % FRAME_STRIDE === 0 ? v * scale : v),
    dropDuration: best.dropDuration * scale,
    ictus: best.ictus * scale,
    reboundEnd: best.reboundEnd * scale,
  };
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

/* ---------- One beat for every work hand ---------- */

/** When the loop of the first work hand still on screen began, on the document's timeline. */
let workEpoch: number | null = null;
let workHands = 0;

const timelineNow = (): number => {
  const now = document.timeline?.currentTime;
  return typeof now === "number" ? now : performance.now();
};

/* ---------- The hand ---------- */

export interface HandNodes {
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
  private startedAt = 0;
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
    if (kind === "ready") {
      this.arrive(previous);
      return;
    }
    if (kind === "done") {
      this.end(previous);
      return;
    }
    this.stop();
    const { mark, dot, arc } = this.nodes;
    mark.style.opacity = "1";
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
    if (kind === "opening") this.startOpening();
    else this.startWork();
  }

  private arrive(previous: HandKind | null): void {
    const { take, nodes } = this;
    if (previous !== "opening" || this.reduced || !this.clock || performance.now() - this.startedAt < SEEN_AFTER_MS) {
      this.finishImmediately();
      return;
    }
    const time = seconds(this.clock) % take.cycleDuration;
    if (time >= take.holdEnd) {
      this.motion.push(fade(nodes.mark, 1, 0, FADE_OUT));
      this.cutOffTimer = window.setTimeout(this.onCutOff, FADE_OUT * 1000);
      return;
    }

    const toTop = Math.max(0, take.liftEnd - time);
    const [x, y] = time >= take.liftEnd ? positionAt(take.cycle, time) : take.apex;
    const shift: Shift = (t) => {
      const remaining = Math.max(0, 1 - t / take.ictus);
      return [(x - take.apex[0]) * remaining, (y - take.apex[1]) * remaining];
    };
    this.motion.push(nodes.dot.animate(toKeyframes(take.drop, take.dropDuration, this.place, shift), {
      duration: take.dropDuration * 1000, delay: toTop * 1000, easing: "linear", fill: "forwards",
    }), fade(nodes.mark, 1, 0, take.reboundEnd - take.ictus, toTop + take.ictus));
    this.cutOffTimer = window.setTimeout(this.onCutOff, (toTop + take.reboundEnd) * 1000);
  }

  private finishImmediately(): void {
    this.stop();
    this.nodes.mark.style.opacity = "0";
    this.nodes.arc.style.opacity = "0";
    this.cutOffTimer = window.setTimeout(this.onCutOff, 0);
  }

  dispose(): void {
    window.clearTimeout(this.cutOffTimer);
    this.stop();
  }

  private stop(): void {
    window.clearTimeout(this.cutOffTimer);
    for (const animation of this.motion) animation.cancel();
    this.motion = [];
    this.clock = null;
    if (this.beatsWithOthers) {
      this.beatsWithOthers = false;
      workHands -= 1;
      if (workHands === 0) workEpoch = null;
    }
  }

  private startOpening(): void {
    const { take } = this;
    const cycle = this.nodes.dot.animate(toKeyframes(take.cycle, take.cycleDuration, this.place), {
      duration: take.cycleDuration * 1000,
      iterations: Infinity,
      easing: "linear",
    });
    this.startedAt = performance.now();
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

  /** The chosen hook starts at the next ictus, wherever that beat lies in the figure. */
  private end(previous: HandKind | null): void {
    if (previous !== "work" || this.reduced || !this.clock) {
      this.finishImmediately();
      return;
    }
    const elapsed = seconds(this.clock);
    const beat = 60 / WORK_TAKE.bpm;
    const beats = Math.max(0, Math.ceil((elapsed - WORK_TAKE.firstDownbeat) / beat));
    const next = WORK_TAKE.firstDownbeat + beats * beat;
    const wait = next - elapsed;
    const [x, y] = positionAt(WORK_TAKE.loop, (next - WORK_TAKE.firstDownbeat) % WORK_TAKE.loopDuration);
    const shift: Shift = () => [x - WORK_TAKE.ending[1], y - WORK_TAKE.ending[2]];
    const ending = this.nodes.dot.animate(toKeyframes(WORK_TAKE.ending, WORK_TAKE.endingDuration, this.place, shift), {
      duration: WORK_TAKE.endingDuration * 1000,
      delay: wait * 1000,
      easing: "linear",
      fill: "forwards",
    });
    this.motion.push(ending);
    this.cutOffTimer = window.setTimeout(this.onCutOff, (wait + WORK_TAKE.cutOff) * 1000);
  }
}
