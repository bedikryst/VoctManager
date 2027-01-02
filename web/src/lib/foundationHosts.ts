/**
 * @file foundationHosts.ts
 * @description The buildings that have hosted the cycle, as /fundacja's invitation lists them: each
 *  once, in the order of its first evening, with a photograph of a concert inside it where the
 *  corpus holds one. Spec: docs/specs/web-foundation-build-2026-12.md § 12.
 *
 *  THE BUILDING, NOT THE ROOM. Whoever invites is a parish or a house, so a room the venue names in
 *  brackets ("(dolny kościół)") is left to the evening's own line in the register.
 *
 *  A LITURGY WAS NOT HOSTED. A sung Mass stays out of this list, as it stays out of every count.
 *
 *  THE FRAME SHOWS THAT BUILDING. BUILDINGS names a frame under the evening it was taken on, and the
 *  gallery has to agree: a frame of another concert, of another evening or of a rehearsal stops the
 *  build, so a photograph can never stand beside the wrong name.
 * @module lib/foundationHosts
 */
import type { CollectionEntry } from "astro:content";
import type { ImageMetadata } from "astro";

import type { Locale } from "../i18n/config";
import { galleryFrame, registerCaption } from "./foundationFrames";
import type { FoundationRecord } from "./foundationRecord";
import { photo } from "./photos";
import { nbsp } from "./typo";

interface BuildingFrame {
  readonly img: string;
  /** The part of the frame its portrait crop keeps. */
  readonly position: string;
}

/** By the evening's ISO date: the frame of the building it was sung in. */
const BUILDINGS: Readonly<Record<string, BuildingFrame>> = {
  "2024-01-20": { img: "kd-wcielenie-5", position: "50% 40%" },
  "2024-06-01": { img: "kd-wolanie-5", position: "52% 50%" },
  "2024-09-08": { img: "kd-9-kart-9", position: "52% 50%" },
  "2024-09-17": { img: "kd-9-kart-8", position: "22% 50%" },
  "2025-02-22": { img: "kd-hymn-2", position: "50% 50%" },
  "2025-09-14": { img: "kd-aeternam-0", position: "50% 50%" },
  "2025-10-18": { img: "kd-aeternam-8", position: "50% 50%" },
  "2026-10-11": { img: "kd-stworzenie-40", position: "50% 40%" },
};

export interface HostView {
  /** The building; its town alone where the venue names no building. */
  readonly building: string;
  /** Where it stands, when the building is named. */
  readonly town?: string;
  readonly frame?: { readonly image: ImageMetadata; readonly position: string; readonly credit: string };
}

export function foundationHosts(
  concerts: readonly CollectionEntry<"concerts">[],
  record: FoundationRecord,
  lang: Locale,
): readonly HostView[] {
  const hosts = new Map<string, HostView>();
  for (const p of record.performances) {
    if (p.liturgy) continue;
    const place = p.place?.replace(/\s*\([^)]*\)$/, "");
    const key = [place, p.town].filter(Boolean).join(", ");
    if (hosts.has(key)) continue;

    const setting = BUILDINGS[p.date];
    let frame: HostView["frame"];
    if (setting) {
      const found = galleryFrame(concerts, setting.img, "concert", "fundacja");
      if (found.entry.id !== p.concertId || (found.frame.date ?? found.entry.data.date) !== p.date) {
        throw new Error(`[foundationHosts] "${setting.img}" was not taken on ${p.date}, the evening in "${key}".`);
      }
      frame = {
        image: photo(setting.img),
        position: setting.position,
        credit: registerCaption(found.frame, undefined, lang).credit,
      };
    }
    // A building keeps its Polish name in every locale, so it takes the Polish bindings in each.
    hosts.set(key, {
      building: nbsp(place ?? p.town),
      ...(place ? { town: nbsp(p.town) } : {}),
      ...(frame ? { frame } : {}),
    });
  }
  return [...hosts.values()];
}
