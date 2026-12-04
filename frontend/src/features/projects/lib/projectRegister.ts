/**
 * @file projectRegister.ts
 * @description A project's attendance as the season's register reads it
 * (`SeasonRegisterTable`), built on the client from the project's caches: its
 * begun evenings as the columns, its cast (the declined left out) as the
 * singers, and each singer's mark per evening. A seat the evening called and
 * nobody entered is a dot (`status: null`); an evening that did not call the
 * seat is a rule (`null`), unless something was written for it anyway.
 *
 * A singer stands in their seat's section first, as the call reads it
 * (`eveningSectionOf`): a baritone seated T2 stands with the tenors. Players
 * and the unvoiced stand outside the four sections. Each evening's footing
 * is the evening page's own tally (`resolveInvited`, `tallyAttendance`).
 * @module features/projects/lib/projectRegister
 */

import type { SectionKey } from "@/features/artists/constants/voiceSections";
import { resolveInvited, tallyAttendance } from "@/features/rehearsals/lib/attendanceStats";
import { eveningSectionOf } from "@/features/rehearsals/lib/eveningCensus";
import type { EveningFooting } from "@/features/schedule/manager/SeasonRegisterTable";
import type { RegisterGrid } from "@/features/schedule/manager/seasonRegister";
import type { SeasonEvening, SeasonMark, SeasonSinger } from "@/features/schedule/types/managerCalendar.dto";
import type { Artist, Attendance, Participation, Rehearsal } from "@/shared/types";

/** What a mark's write needs: the singer's seat, and the record already written for it, if any. */
export interface RegisterEntry {
  readonly participation: string;
  readonly record: Attendance | undefined;
}

export interface ProjectRegister {
  readonly grid: RegisterGrid;
  readonly sectionOf: (singer: SeasonSinger) => SectionKey | null;
  readonly footing: (evening: SeasonEvening) => EveningFooting | null;
  readonly entryOf: (singer: SeasonSinger, evening: SeasonEvening) => RegisterEntry | null;
}

interface ProjectRegisterInput {
  readonly project: { readonly id: string; readonly title: string };
  readonly rehearsals: readonly Rehearsal[];
  /** The project's seats, the declined already left out. */
  readonly seats: readonly Participation[];
  readonly attendanceIndex: ReadonlyMap<string, ReadonlyMap<string, Attendance>>;
  readonly artists: ReadonlyMap<string, Artist>;
  readonly nowMs: number;
}

const markOf = (record: Attendance | undefined, called: boolean): SeasonMark | null => {
  if (!record) return called ? { status: null } : null;
  return {
    status: record.status,
    minutes_late: record.minutes_late ?? null,
    filled_in_bulk: record.filled_in_bulk ?? false,
    recorded_at: record.recorded_at ?? null,
  };
};

export const projectRegisterOf = ({
  project,
  rehearsals,
  seats,
  attendanceIndex,
  artists,
  nowMs,
}: ProjectRegisterInput): ProjectRegister => {
  const begun = rehearsals
    .filter((rehearsal) => String(rehearsal.project) === project.id && Date.parse(rehearsal.date_time) <= nowMs)
    .sort((left, right) => left.date_time.localeCompare(right.date_time));

  const calledBy = new Map(
    begun.map((rehearsal) => [String(rehearsal.id), new Set(resolveInvited(rehearsal, seats).map((seat) => String(seat.id)))]),
  );

  const evenings: SeasonEvening[] = begun.map((rehearsal) => ({
    id: String(rehearsal.id),
    project: project.id,
    date_time: rehearsal.date_time,
    timezone: rehearsal.timezone,
    focus: rehearsal.focus ?? "",
    is_mandatory: rehearsal.is_mandatory,
    called_sections: rehearsal.called_sections ?? "",
  }));

  const sections = new Map<string, SectionKey | null>();
  const singers: SeasonSinger[] = seats.flatMap((seat) => {
    const artist = artists.get(String(seat.artist));
    if (!artist) return [];
    const voiceType = artist.voice_type ?? seat.artist_voice_type ?? null;
    const section = eveningSectionOf(voiceType, seat.default_voice_line);
    sections.set(String(artist.id), section === "players" || section === "other" ? null : section);
    return [
      {
        artist: String(artist.id),
        first_name: artist.first_name,
        last_name: artist.last_name,
        voice_type: voiceType,
        marks: begun.map((rehearsal) =>
          markOf(
            attendanceIndex.get(String(rehearsal.id))?.get(String(seat.id)),
            calledBy.get(String(rehearsal.id))?.has(String(seat.id)) ?? false,
          ),
        ),
      },
    ];
  });

  const footings = new Map<string, EveningFooting>(
    begun.map((rehearsal) => {
      const tally = tallyAttendance(resolveInvited(rehearsal, seats), (participationId) =>
        attendanceIndex.get(String(rehearsal.id))?.get(participationId),
      );
      return [
        String(rehearsal.id),
        { attended: tally.present + tally.late, called: tally.total, gaps: tally.none, entered: tally.marked > 0 },
      ];
    }),
  );

  const seatOfArtist = new Map(seats.map((seat) => [String(seat.artist), String(seat.id)]));

  return {
    grid: { projects: [project], evenings, singers },
    sectionOf: (singer) => sections.get(singer.artist) ?? null,
    footing: (evening) => footings.get(evening.id) ?? null,
    entryOf: (singer, evening) => {
      const participation = seatOfArtist.get(singer.artist);
      if (!participation) return null;
      return { participation, record: attendanceIndex.get(evening.id)?.get(participation) };
    },
  };
};
