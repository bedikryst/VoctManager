/**
 * @file tempoFromMarking.test.ts
 * @description What a movement's tempo marking gives the score's upbeat.
 */

import { describe, expect, it } from "vitest";

import { MODERATE_BPM, tempoFromMarking } from "./tempoFromMarking";

describe("tempoFromMarking", () => {
  it("takes a metronome mark first", () => {
    expect(tempoFromMarking("Andante ♩ = 72")).toBe(72);
    expect(tempoFromMarking("MM 66")).toBe(66);
    expect(tempoFromMarking("q=60")).toBe(60);
    expect(tempoFromMarking("Allegro (= ca. 126)")).toBe(126);
    expect(tempoFromMarking("100 bpm")).toBe(100);
  });

  it("reads the first tempo word, whole words only", () => {
    expect(tempoFromMarking("Adagio")).toBe(70);
    expect(tempoFromMarking("Allegretto")).toBe(112);
    expect(tempoFromMarking("Allegro moderato")).toBe(132);
    expect(tempoFromMarking("Larghetto, dolce")).toBe(63);
    expect(tempoFromMarking("Bardzo wolno")).toBe(48);
    expect(tempoFromMarking("Żywo")).toBe(132);
  });

  it("falls back to a moderate tempo", () => {
    expect(tempoFromMarking("")).toBe(MODERATE_BPM);
    expect(tempoFromMarking(undefined)).toBe(MODERATE_BPM);
    expect(tempoFromMarking("Con dolcezza")).toBe(MODERATE_BPM);
    expect(tempoFromMarking("♩ = 7")).toBe(MODERATE_BPM);
  });
});
