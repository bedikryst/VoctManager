/**
 * @file audience.ts
 * @description Who sees what in Niezbędnik, as the server decides it
 * (`documents/services.py`): a manager sees everything; anyone else sees a
 * category only when it lists `ARTIST` (everyone signed in), and inside it a
 * document with no roles of its own or with `ARTIST`. So a category is for
 * everyone or for the management alone, and a document can only be narrower
 * than its category, never wider. `CREW` reaches no one the server filters
 * for, so it is not offered and reads as the management's.
 * @module features/chorister-hub/knowledge-base/audience
 */

import type { DocumentCategoryDTO, DocumentFileDTO, DocumentRole } from "../types/chorister-hub.dto";

export type Audience = "everyone" | "management";

export const categoryAudience = (category: Pick<DocumentCategoryDTO, "allowed_roles">): Audience =>
  category.allowed_roles.includes("ARTIST") ? "everyone" : "management";

/** The roles a category is saved with. */
export const categoryRoles = (audience: Audience): DocumentRole[] =>
  audience === "everyone" ? ["ARTIST"] : ["MANAGER"];

/**
 * True when the document is hidden from singers who see its category: the
 * one case its own roles change anything, so the one case a row says so.
 */
export const isNarrowerThanCategory = (
  document: Pick<DocumentFileDTO, "allowed_roles">,
  category: Pick<DocumentCategoryDTO, "allowed_roles">,
): boolean =>
  categoryAudience(category) === "everyone" &&
  document.allowed_roles.length > 0 &&
  !document.allowed_roles.includes("ARTIST");
