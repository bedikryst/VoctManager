/**
 * @file useLeadSheetData.ts
 * @description Brain for one evening in the hands of whoever runs it, a
 * manager or a stand-in: the summoned cast, the register, and the tally. The
 * server hands ONE evening over (the lead sheet answers both readers) and this
 * joins it to the register; every piece of arithmetic is imported from
 * `../lib/attendanceStats`, so the figures on the evening's page and in the
 * project's Frekwencja are the same numbers.
 * @module features/rehearsals/hooks
 */

import { useMemo } from "react";

import type { Artist, Attendance } from "@/shared/types";

import { useAttendanceRegister } from "../api/rehearsals.queries";
import { useLeadSheet } from "../api/leadSheet.queries";
import type { LeadSheetSeat } from "../types/leadSheet.dto";
import {
  buildAttendanceIndex,
  EMPTY_TALLY,
  tallyAttendance,
  type AttendanceTally,
} from "../lib/attendanceStats";

export const useLeadSheetData = (rehearsalId: string | undefined) => {
  const sheet = useLeadSheet(rehearsalId);
  const register = useAttendanceRegister();

  const cast = useMemo<LeadSheetSeat[]>(
    () => sheet.data?.cast ?? [],
    [sheet.data],
  );

  const artistMap = useMemo(() => {
    const map = new Map<string, Artist>();
    for (const seat of sheet.data?.cast ?? []) {
      map.set(String(seat.artist), seat.artist_detail);
    }
    return map;
  }, [sheet.data]);

  const attendanceMap = useMemo(() => {
    const rows: Attendance[] = register.data ?? [];
    return (
      buildAttendanceIndex(rows).get(String(rehearsalId)) ??
      new Map<string, Attendance>()
    );
  }, [register.data, rehearsalId]);

  const stats = useMemo<AttendanceTally>(
    () =>
      cast.length === 0
        ? EMPTY_TALLY
        : tallyAttendance(cast, (id) => attendanceMap.get(id)),
    [cast, attendanceMap],
  );

  return {
    // The sheet decides whether there is a page at all; the register only
    // decides whether the ticks are drawn yet, so a slow one must not hold the
    // choir's names back.
    isLoading: sheet.isLoading,
    isError: sheet.isError,
    leadSheet: sheet.data,
    cast,
    artistMap,
    attendanceMap,
    stats,
  };
};
