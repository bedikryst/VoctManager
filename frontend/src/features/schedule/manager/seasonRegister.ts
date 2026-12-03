/**
 * @file seasonRegister.ts
 * @description Frekwencja's arithmetic over the season's register: each
 * singer's tally and rate, the canon's four sections, and the season's own
 * figures for the sentence over the page.
 *
 * The rate is the panel's one definition (`.ai/04` § Inside the sheet):
 * evenings attended over evenings entered, an excused absence in the
 * denominator; a seat nobody entered is no data and counts in neither. A rate
 * reads as low (ink) only below `LOW_ATTENDANCE_RATE` and only from three
 * entered evenings, so one excuse does not read as a problem.
 * @module features/schedule/manager/seasonRegister
 */

import { getVoiceSection, type SectionKey } from "@/features/artists/constants/voiceSections";
import { LOW_ATTENDANCE_RATE, LOW_RATE_MIN_ENTERED } from "@/features/rehearsals/constants/attendanceMeta";
import type { SeasonRegister, SeasonSinger } from "../types/managerCalendar.dto";

/**
 * What the register's table and arithmetic read: its runs, evenings and
 * singers. The season's read carries more; a project's register is built from
 * the project's caches with these alone.
 */
export type RegisterGrid = Pick<SeasonRegister, "projects" | "evenings" | "singers">;

export interface SeasonTally {
  readonly present: number;
  readonly late: number;
  readonly absent: number;
  readonly excused: number;
  /** Called, and nobody entered them. */
  readonly gaps: number;
  readonly entered: number;
  /** 0–100, or null with nothing entered. */
  readonly rate: number | null;
  readonly low: boolean;
}

const EMPTY = { present: 0, late: 0, absent: 0, excused: 0, gaps: 0 };

const finish = (counts: typeof EMPTY): SeasonTally => {
  const entered = counts.present + counts.late + counts.absent + counts.excused;
  const rate = entered > 0 ? Math.round(((counts.present + counts.late) / entered) * 100) : null;
  return {
    ...counts,
    entered,
    rate,
    low: rate !== null && rate < LOW_ATTENDANCE_RATE && entered >= LOW_RATE_MIN_ENTERED,
  };
};

export const tallySinger = (singer: SeasonSinger): SeasonTally => {
  const counts = { ...EMPTY };
  for (const mark of singer.marks) {
    if (!mark) continue;
    if (mark.status === "PRESENT") counts.present += 1;
    else if (mark.status === "LATE") counts.late += 1;
    else if (mark.status === "ABSENT") counts.absent += 1;
    else if (mark.status === "EXCUSED") counts.excused += 1;
    else counts.gaps += 1;
  }
  return finish(counts);
};

const sumTallies = (tallies: readonly SeasonTally[]): SeasonTally =>
  finish(
    tallies.reduce(
      (sum, tally) => ({
        present: sum.present + tally.present,
        late: sum.late + tally.late,
        absent: sum.absent + tally.absent,
        excused: sum.excused + tally.excused,
        gaps: sum.gaps + tally.gaps,
      }),
      { ...EMPTY },
    ),
  );

export type SeasonOrder = "name" | "rate";

export interface SeasonMember {
  readonly singer: SeasonSinger;
  readonly tally: SeasonTally;
}

export interface SeasonSection {
  /** A canon section, or null for singers without one ("Poza sekcjami"). */
  readonly key: SectionKey | null;
  readonly members: readonly SeasonMember[];
  readonly tally: SeasonTally;
}

const SECTION_ORDER: readonly (SectionKey | null)[] = ["S", "A", "T", "B", null];

/**
 * The register's singers in the canon's sections. A singer's section is their
 * voice's by default; a project's register passes `sectionOf` so a declared
 * seat answers first, as the call does.
 */
export const seasonSections = (
  register: RegisterGrid,
  order: SeasonOrder,
  language: string,
  sectionOf: (singer: SeasonSinger) => SectionKey | null = (singer) => getVoiceSection(singer.voice_type),
): SeasonSection[] => {
  const byName = (left: SeasonMember, right: SeasonMember): number =>
    left.singer.last_name.localeCompare(right.singer.last_name, language) ||
    left.singer.first_name.localeCompare(right.singer.first_name, language);
  // The weakest first; nobody entered stands last, since no data is not a shortfall.
  const byRate = (left: SeasonMember, right: SeasonMember): number =>
    (left.tally.rate ?? Number.POSITIVE_INFINITY) - (right.tally.rate ?? Number.POSITIVE_INFINITY) ||
    byName(left, right);

  const members = register.singers.map((singer) => ({ singer, tally: tallySinger(singer) }));
  return SECTION_ORDER.flatMap((key) => {
    const inSection = members
      .filter((member) => sectionOf(member.singer) === key)
      .sort(order === "rate" ? byRate : byName);
    if (inSection.length === 0) return [];
    return [{ key, members: inSection, tally: sumTallies(inSection.map((member) => member.tally)) }];
  });
};

export interface SeasonFigures {
  readonly evenings: number;
  readonly firstEvening: string | null;
  readonly tally: SeasonTally;
  /** Singers whose rate reads as low. */
  readonly low: number;
  /** Evenings with at least one seat nobody entered. */
  readonly openRolls: number;
}

export const seasonFigures = (register: RegisterGrid, sections: readonly SeasonSection[]): SeasonFigures => {
  const members = sections.flatMap((section) => section.members);
  return {
    evenings: register.evenings.length,
    firstEvening: register.evenings.reduce<string | null>(
      (first, evening) => (first === null || evening.date_time < first ? evening.date_time : first),
      null,
    ),
    tally: sumTallies(members.map((member) => member.tally)),
    low: members.filter((member) => member.tally.low).length,
    openRolls: register.evenings.filter((_, index) =>
      register.singers.some((singer) => singer.marks[index]?.status === null),
    ).length,
  };
};
