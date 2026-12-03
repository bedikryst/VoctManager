/**
 * @file managerCalendar.queries.ts
 * @description A manager's two reads of Kalendarz: Terminy across the projects
 * in preparation (`GET rehearsals/calendar/`) and the season's register
 * (`GET rehearsals/season/?season=`). Both keys sit under `["rehearsals"]`, so
 * every write that reconciles the rehearsals domain (a roll call, a fill and
 * its undo, a move, a new or cancelled evening) brings both pages with it.
 * @module features/schedule/api/managerCalendar
 */

import { useQuery } from "@tanstack/react-query";

import api from "@/shared/api/api";
import { RECONCILING_REFETCH } from "@/shared/api/queryPolicy";
import { rehearsalKeys } from "@/features/rehearsals/api/rehearsals.queries";
import type { ManagerCalendar, SeasonRegister } from "../types/managerCalendar.dto";

export const managerCalendarKeys = {
  dates: [...rehearsalKeys.rehearsals.all, "calendar"] as const,
  season: (season: number | null) =>
    [...rehearsalKeys.rehearsals.all, "season", season ?? "current"] as const,
};

const fetchCalendar = async (): Promise<ManagerCalendar> => {
  const response = await api.get<ManagerCalendar>("/api/rehearsals/calendar/");
  return response.data;
};

const fetchSeason = async (season: number | null): Promise<SeasonRegister> => {
  const response = await api.get<SeasonRegister>(
    "/api/rehearsals/season/",
    season === null ? undefined : { params: { season } },
  );
  return response.data;
};

/** Terminy. Reconciles on every mount and focus: singers report absences and
 *  other hands take roll calls while the page is closed. */
export const useManagerCalendar = () =>
  useQuery({
    queryKey: managerCalendarKeys.dates,
    queryFn: fetchCalendar,
    staleTime: 60_000,
    ...RECONCILING_REFETCH,
  });

/** Frekwencja, for one season; `null` asks for the current one. */
export const useSeasonRegister = (season: number | null) =>
  useQuery({
    queryKey: managerCalendarKeys.season(season),
    queryFn: () => fetchSeason(season),
    staleTime: 60_000,
    ...RECONCILING_REFETCH,
  });
