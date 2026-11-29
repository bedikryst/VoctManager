/**
 * @file useTodayStart.ts
 * @description Midnight today, the one clock every "past its day" on a
 * project screen reads (`isProjectOverdue`): the list's chip and quick filter,
 * the hub's chip and its gold "Zakończ projekt". Quantised to the day, so a
 * project crosses over at midnight and nothing re-renders on every tick.
 * @module features/projects/hooks/useTodayStart
 */

import { useMemo } from "react";

import { useNow } from "@/shared/lib/dom/useNow";

export const useTodayStart = (): Date => {
  const now = useNow(60_000);
  const todayStartMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return useMemo(() => new Date(todayStartMs), [todayStartMs]);
};
