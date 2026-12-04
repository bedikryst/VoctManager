/**
 * @file scoreBookOpening.test.ts
 * @description What the score stand reads from a book's map.
 */
import { describe, expect, it } from "vitest";
import type { ScoreBookMap } from "../api/project.service";
import { bookPageOfPlace, boundItemPage, standHoldsItem } from "./scoreBookOpening";

const map: ScoreBookMap = {
  available: true,
  stamp: "build-1",
  items: [{ id: "a", order: 2, title: "A", composer: "", is_encore: false, first_page: 4, last_page: 6 }],
  pages: [{ page: 5, edition: "edition", src_page: 1, box: [0, 0, 1, 1] }],
};

describe("the score stand and the book", () => {
  it("opens a bound item and finds none for unbound or unavailable items", () => {
    expect(boundItemPage(map, 2)).toBe(4);
    expect(boundItemPage(map, 1)).toBeNull();
    expect(boundItemPage({ ...map, pages: [] }, 2)).toBeNull();
    expect(boundItemPage({ ...map, available: false }, 2)).toBeNull();
  });
  it("holds every item without a built book, and only the bound ones with it", () => {
    expect(standHoldsItem(map, 2)).toBe(true);
    expect(standHoldsItem(map, 1)).toBe(false);
    expect(standHoldsItem({ ...map, pages: [] }, 1)).toBe(true);
    expect(standHoldsItem({ ...map, available: false }, 1)).toBe(true);
  });
  it("counts a page inside the piece and keeps it within the piece", () => {
    const item = { first_page: 4, last_page: 6 };
    expect(bookPageOfPlace(item, 1)).toBe(4);
    expect(bookPageOfPlace(item, 3)).toBe(6);
    expect(bookPageOfPlace(item, 9)).toBe(6);
    expect(bookPageOfPlace(item, 0)).toBe(4);
  });
});
