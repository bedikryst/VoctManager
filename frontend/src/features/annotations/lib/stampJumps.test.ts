/**
 * @file stampJumps.test.ts
 * @description Where a D.S., D.C. or To Coda leads. The failures this guards
 * would send a singer to the wrong bar mid-concert: a D.S. pairing with a
 * Segno on another edition, a stored target losing to a guessed one, or a
 * choir D.S. taking a singer's private Segno as its pair.
 * @module features/annotations/lib/stampJumps.test
 */

import { describe, expect, it } from "vitest";

import { resolveStampJump } from "./stampJumps";
import type { ScoreAnnotation, StampMark, StampPayload } from "../types/annotations.dto";

const stamp = (
  id: string,
  payload: StampPayload,
  over: Partial<ScoreAnnotation> = {},
): StampMark =>
  ({
    id,
    edition: "edition-1",
    page_number: 3,
    annotation_type: "ST",
    payload,
    color: "#1F2933",
    layer_name: "shared",
    created_by: "user-1",
    created_at: "2026-12-15T10:00:00Z",
    updated_at: "2026-12-15T10:00:00Z",
    ...over,
  }) as StampMark;

const ds = stamp("ds", { x: 0.8, y: 0.9, symbol: "ds" });

describe("resolveStampJump", () => {
  it("leads nowhere from a symbol that is not an instruction to go", () => {
    expect(resolveStampJump(stamp("f", { x: 0.5, y: 0.5, symbol: "fermata" }), [])).toBeNull();
  });

  it("takes D.C. to the top of the first page", () => {
    const dc = stamp("dc", { x: 0.8, y: 0.9, symbol: "dc" });
    expect(resolveStampJump(dc, [dc])).toEqual({ kind: "target", page: 1, y: 0, source: "start" });
  });

  it("pairs D.S. with the one Segno on the edition", () => {
    const segno = stamp("s", { x: 0.1, y: 0.4, symbol: "segno" }, { page_number: 1 });
    expect(resolveStampJump(ds, [ds, segno])).toEqual({
      kind: "target",
      page: 1,
      y: 0.4,
      source: "segno",
    });
  });

  it("ignores a Segno on another edition", () => {
    const elsewhere = stamp("s", { x: 0.1, y: 0.4, symbol: "segno" }, { edition: "edition-2" });
    expect(resolveStampJump(ds, [ds, elsewhere])).toEqual({ kind: "missing", sign: "segno" });
  });

  it("prefers the Segno on the stamp's own layer when there are two", () => {
    const choir = stamp("s1", { x: 0.1, y: 0.2, symbol: "segno" }, { page_number: 2 });
    const mine = stamp("s2", { x: 0.1, y: 0.6, symbol: "segno" }, { layer_name: "personal" });
    expect(resolveStampJump(ds, [ds, choir, mine])).toMatchObject({ page: 2, y: 0.2 });
  });

  it("asks for a target when the layer does not settle two signs", () => {
    const a = stamp("s1", { x: 0.1, y: 0.2, symbol: "segno" });
    const b = stamp("s2", { x: 0.1, y: 0.6, symbol: "segno" });
    expect(resolveStampJump(ds, [ds, a, b])).toEqual({ kind: "ambiguous", sign: "segno", count: 2 });
  });

  it("follows a stored target over the sign on the page", () => {
    const aimed = stamp("tc", { x: 0.7, y: 0.5, symbol: "to_coda", target_page: 4, target_y: 0.3 });
    const coda = stamp("c", { x: 0.1, y: 0.8, symbol: "coda" });
    expect(resolveStampJump(aimed, [aimed, coda])).toEqual({
      kind: "target",
      page: 4,
      y: 0.3,
      source: "set",
    });
  });
});
