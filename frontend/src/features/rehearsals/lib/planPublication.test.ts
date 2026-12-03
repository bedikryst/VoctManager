/**
 * @file planPublication.test.ts
 * @description When an evening's plan counts as changed since the choir was
 * sent it, against the stamps the plan read carries.
 * @module features/rehearsals/lib/planPublication.test
 */

import { describe, expect, it } from "vitest";

import { isChangedSinceSend } from "./planPublication";

describe("isChangedSinceSend", () => {
  it("is false for a plan never sent", () => {
    expect(isChangedSinceSend(null, "2026-10-08T10:00:00Z")).toBe(false);
  });

  it("compares the rows' last change with the send", () => {
    expect(isChangedSinceSend("2026-10-08T12:00:00Z", "2026-10-08T10:00:00Z")).toBe(false);
    expect(isChangedSinceSend("2026-10-08T12:00:00Z", "2026-10-08T13:00:00Z")).toBe(true);
  });
});
