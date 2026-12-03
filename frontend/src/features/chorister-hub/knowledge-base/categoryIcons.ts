/**
 * @file categoryIcons.ts
 * @description The glyphs a Niezbędnik category may wear, keyed as the server
 * stores them (`DocumentIconKey`). A singer's card draws the category's glyph;
 * the manager picks it in the category's dialog.
 * @module features/chorister-hub/knowledge-base/categoryIcons
 */

import {
  BookOpen,
  Briefcase,
  FileText,
  GraduationCap,
  HeartPulse,
  Landmark,
  MapPin,
  Mic2,
  Music,
  Scale,
  ScrollText,
  Shield,
  Shirt,
  Users,
  type LucideIcon,
} from "lucide-react";

import type { DocumentIconKey } from "../types/chorister-hub.dto";

export const CATEGORY_ICONS: Readonly<Record<DocumentIconKey, LucideIcon>> = {
  BookOpen,
  Shirt,
  FileText,
  Shield,
  HeartPulse,
  Music,
  Users,
  Briefcase,
  MapPin,
  Landmark,
  GraduationCap,
  ScrollText,
  Scale,
  Mic2,
};

/** The picker's order, the record's own. */
export const CATEGORY_ICON_KEYS = Object.keys(CATEGORY_ICONS) as DocumentIconKey[];
