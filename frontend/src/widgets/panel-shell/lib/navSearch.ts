/**
 * @file navSearch.ts
 * @description The fold every palette row's keywords and the typed query go
 * through, so a place, a project and a piece match by one contract.
 * @module widgets/panel-shell/lib
 */

import { foldDiacritics } from "@/shared/lib/text";

/**
 * Queries are typed, so they arrive with the whitespace a paste or a trailing
 * space leaves behind; the fold itself is the shared one.
 */
export const foldSearchText = (value: string): string =>
  foldDiacritics(value).trim();
