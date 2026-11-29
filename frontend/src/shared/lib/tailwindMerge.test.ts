/**
 * @file tailwindMerge.test.ts
 * @description The ledger's promise, asserted on `cn()` output: a project
 * token survives beside a colour, and resolves against its stock counterpart.
 * @module shared/lib/tailwindMerge.test
 */

import { describe, expect, it } from "vitest";

import { cn } from "./utils";

describe("etherealTwMerge", () => {
  it("keeps the sheet's sizes beside a colour", () => {
    expect(cn("text-meta text-folder-quiet")).toBe("text-meta text-folder-quiet");
    expect(cn("text-display-sm text-ethereal-ink lg:text-display-md")).toBe(
      "text-display-sm text-ethereal-ink lg:text-display-md",
    );
    expect(cn("text-tab text-folder-ink")).toBe("text-tab text-folder-ink");
  });

  it("resolves a sheet size against a stock one", () => {
    expect(cn("text-sm text-meta")).toBe("text-meta");
    expect(cn("text-display-xl text-4xl")).toBe("text-4xl");
  });

  it("keeps the folder colour apart from background-size", () => {
    expect(cn("bg-folder bg-cover")).toBe("bg-folder bg-cover");
    expect(cn("bg-ethereal-marble bg-folder")).toBe("bg-folder");
  });

  it("resolves the cover's corners against stock radii", () => {
    expect(cn("rounded-xl rounded-sheet")).toBe("rounded-sheet");
    expect(cn("rounded-t-lg rounded-t-tab")).toBe("rounded-t-tab");
  });
});
