/**
 * @file eveningCensus.ts
 * @description Who an evening has, by the canon's four sections (`.ai/04`:
 * mezzosopranos and the countertenor count with the altos, baritones with the
 * basses), with the players and anyone without a voice as sections of their
 * own. A declared seat answers first, as the call does: a baritone seated T2
 * stands with the tenors.
 *
 * Each summoned seat is one mark in the page's "Kto przyjdzie" system: coming,
 * coming but not yet confirmed in the project, or away (an absence reported by
 * the singer or excused by a manager; a late arrival still comes). The figures
 * are `PlanAttendanceStrip`'s: expected over called. The roll call groups its
 * rows by the same sections, so the system and the list under it agree.
 * @module features/rehearsals/lib/eveningCensus
 */

import { getVoiceSection, type SectionKey } from "@/features/artists/constants/voiceSections";
import { sectionLettersOfVoiceLine } from "@/features/projects/lib/voiceFamilies";
import { isInstrumentalist } from "@/shared/lib/voiceTypes";
import type { Attendance, ParticipationStatus, VoiceType } from "@/shared/types";

export type EveningSectionKey = SectionKey | "players" | "other";

export const EVENING_SECTION_ORDER: readonly EveningSectionKey[] = ["S", "A", "T", "B", "players", "other"];

export const CHOIR_SECTIONS: readonly SectionKey[] = ["S", "A", "T", "B"];

export const eveningSectionOf = (
  voiceType: VoiceType | null | undefined,
  voiceLine: string | null | undefined,
): EveningSectionKey => {
  if (isInstrumentalist(voiceType)) return "players";
  const seated = sectionLettersOfVoiceLine(voiceLine ?? null);
  if (seated === "S" || seated === "A" || seated === "T" || seated === "B") return seated;
  return getVoiceSection(voiceType) ?? "other";
};

export type SeatMarkState = "coming" | "unconfirmed" | "away";

export interface CensusSeat {
  readonly id: string;
  readonly name: string;
  readonly status: ParticipationStatus;
  readonly voiceType: VoiceType | null | undefined;
  readonly voiceLine: string | null | undefined;
}

export interface SeatMark {
  readonly id: string;
  readonly name: string;
  readonly state: SeatMarkState;
}

export interface SectionCensus {
  readonly key: EveningSectionKey;
  /** Coming first, then the unconfirmed, then the away: the bar reads left to right. */
  readonly marks: readonly SeatMark[];
  readonly expected: number;
  readonly called: number;
}

const STATE_ORDER: Readonly<Record<SeatMarkState, number>> = { coming: 0, unconfirmed: 1, away: 2 };

const markOf = (seat: CensusSeat, record: Attendance | undefined): SeatMarkState => {
  if (record?.status === "ABSENT" || record?.status === "EXCUSED") return "away";
  return seat.status === "INV" ? "unconfirmed" : "coming";
};

/**
 * The sections the system shows: every section the call reaches, an empty one
 * included (a tutti with no tenors says so), and beyond them only sections
 * somebody summoned stands in.
 */
export const eveningCensusOf = (
  seats: readonly CensusSeat[],
  attendanceOf: (participationId: string) => Attendance | undefined,
  calledSections: readonly SectionKey[],
): SectionCensus[] => {
  const bySection = new Map<EveningSectionKey, SeatMark[]>();
  for (const seat of seats) {
    const key = eveningSectionOf(seat.voiceType, seat.voiceLine);
    const marks = bySection.get(key) ?? [];
    marks.push({ id: seat.id, name: seat.name, state: markOf(seat, attendanceOf(seat.id)) });
    bySection.set(key, marks);
  }
  return EVENING_SECTION_ORDER.flatMap((key) => {
    const marks = bySection.get(key) ?? [];
    const isCalled = (CHOIR_SECTIONS as readonly string[]).includes(key) && calledSections.includes(key as SectionKey);
    if (marks.length === 0 && !isCalled) return [];
    const ordered = [...marks].sort((left, right) => STATE_ORDER[left.state] - STATE_ORDER[right.state]);
    return [
      {
        key,
        marks: ordered,
        expected: ordered.filter((mark) => mark.state !== "away").length,
        called: ordered.length,
      },
    ];
  });
};

/** Everybody the evening expects, over everybody it summoned. */
export const censusTotals = (
  census: readonly SectionCensus[],
): { readonly expected: number; readonly called: number } =>
  census.reduce(
    (sum, section) => ({ expected: sum.expected + section.expected, called: sum.called + section.called }),
    { expected: 0, called: 0 },
  );
