/**
 * @file conduct.test.tsx
 * @description Timing and ownership of the hand's opening and work endings.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

import { Hand, openingTakeFor } from "./conduct";
import { FRAME_STRIDE, WORK_TAKE } from "./handFrames";

function player(reduced = false) {
  const dot = document.createElement("div");
  const mark = document.createElement("div");
  const arc = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const finished = vi.fn();
  const hand = new Hand({ dot, mark, arc }, "inline", openingTakeFor(76), reduced, finished);
  const animate = vi.spyOn(dot, "animate");
  return { hand, animate, finished };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("the conductor's hand", () => {
  it("reads the written beat while keeping the nearest path and the full hold", () => {
    const nearest = openingTakeFor(112);
    const written = openingTakeFor(120);
    expect(written.ictus).toBeCloseTo(nearest.ictus * 112 / 120);
    expect(written.liftEnd).toBeCloseTo(nearest.liftEnd * 112 / 120);
    expect(written.holdEnd - written.liftEnd).toBeCloseTo(nearest.holdEnd - nearest.liftEnd);
    for (const part of ["cycle", "drop"] as const) {
      const geometry = (frames: readonly number[]) => frames.filter((_, i) => i % FRAME_STRIDE !== 0);
      expect(geometry(written[part])).toEqual(geometry(nearest[part]));
    }
  });

  it("plays arrival only in the ready surface and cancels it if that surface closes", () => {
    vi.useFakeTimers();
    const first = player();
    const second = player();
    first.hand.play("opening");
    second.hand.play("opening");
    vi.advanceTimersByTime(100);
    first.hand.play("ready");
    second.hand.dispose();
    expect(first.animate).toHaveBeenCalledTimes(2);
    expect(second.animate).toHaveBeenCalledTimes(1);
    first.hand.dispose();
    vi.runAllTimers();
    expect(first.finished).not.toHaveBeenCalled();
    expect(second.finished).not.toHaveBeenCalled();
  });

  it("replaces the work hand one hook after the next beat", () => {
    vi.useFakeTimers();
    const { hand, animate, finished } = player();
    hand.play("work");
    const offBeat = 0.2;
    animate.mock.results[1].value.currentTime = (WORK_TAKE.firstDownbeat + offBeat) * 1000;
    hand.play("done");
    const untilCut = (60 / WORK_TAKE.bpm - offBeat + WORK_TAKE.cutOff) * 1000;
    vi.advanceTimersByTime(Math.floor(untilCut) - 1);
    expect(finished).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2);
    expect(finished).toHaveBeenCalledOnce();
    hand.dispose();
  });

  it("settles a reduced-motion opening without a travelling point", () => {
    vi.useFakeTimers();
    const { hand, animate, finished } = player(true);
    hand.play("opening");
    hand.play("ready");
    vi.runAllTimers();
    expect(animate).not.toHaveBeenCalled();
    expect(finished).toHaveBeenCalledOnce();
    hand.dispose();
  });
});
