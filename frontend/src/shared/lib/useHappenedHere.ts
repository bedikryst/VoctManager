/**
 * @file useHappenedHere.ts
 * @description Whether a state came about while this view watched, rather than being found on
 * arrival. A sign that is drawn says "you just did this" (the final barline ruled when the viewer
 * empties a queue, the cut-off of a process they watched finish), so it plays only for a change
 * seen here; arriving later, the viewer finds the state already there.
 * @module shared/lib/useHappenedHere
 */

import { useState } from "react";

export function useHappenedHere(isNow: boolean): boolean {
  const [wasOtherwise, setWasOtherwise] = useState(!isNow);
  if (!isNow && !wasOtherwise) setWasOtherwise(true);
  return isNow && wasOtherwise;
}
