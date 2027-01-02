/**
 * @file caniteTuba.ts
 * @description Jacobus Gallus, "Canite tuba in Sion" (Opus musicum I, Prague 1586), for five voices:
 *  the first thirteen breves and the last sixteen in all five, as /fundacja's opening and the
 *  foundation's foot draw them, and between them one voice alone, where the page takes the motet up
 *  again after the foundation's act (components/foundation/MensuralScore). The ensemble sang it on
 *  20 January 2024.
 *
 *  THE NOTATION. One word a note: its pitch, a colon, its length in semiminims (a minim is 2, a
 *  semibreve 4, a breve 8); `-` is a rest. The signature flattens every B, and no passage has
 *  any other accidental, so a B here is always the flat one. Voices stand in the print's clefs,
 *  which keep every note on its staff or right beside it.
 *
 *  A LAST NOTE HELD UNDER THE OTHERS is one long, as the partbooks of the time wrote it.
 * @module data/notation/caniteTuba
 */

export interface Voice {
  readonly name: string;
  readonly clef: {
    readonly sign: "C" | "F";
    /** Counted from the lowest line. */ readonly line: number;
  };
  readonly notes: string;
}

const CANTUS = { name: "Cantus", clef: { sign: "C", line: 3 } } as const;
const ALTUS = { name: "Altus", clef: { sign: "C", line: 4 } } as const;
const TENOR = { name: "Tenor", clef: { sign: "C", line: 4 } } as const;
const QUINTA = { name: "Quinta vagans", clef: { sign: "F", line: 3 } } as const;
const BASSUS = { name: "Bassus", clef: { sign: "F", line: 4 } } as const;

/** Breves 1 to 13: the voices enter one after another with one motif. */
export const CANITE_TUBA_OPENING: readonly Voice[] = [
  {
    ...CANTUS,
    notes: `-:32 F4:6 E4:2 D4:2 B3:1 C4:1 D4:1 B3:1 C4:2 D4:2 F4:2 D4:4 E4:4 -:2 C4:2 C4:2 A3:2 F4:4
      F4:4 -:4 -:4 C4:4 C4:2 C4:2 D4:4 C4:2 C4:4 C4:2`,
  },
  {
    ...ALTUS,
    notes: `C4:6 B3:2 A3:2 F3:1 G3:1 A3:1 F3:1 G3:2 F3:2 A3:1 B3:1 C4:1 A3:1 D4:2 F4:4 -:4 -:2 D4:4 C4:2
      B3:2 D4:3 E4:1 F4:1 E4:1 D4:1 C4:1 C4:4 B3:2 C4:4 C4:4 A3:4 -:2 A3:2 A3:2 F3:2 C4:4 A3:4 -:2 A3:2
      G3:2 A3:2 B3:4 A3:4 G3:2 F3:2`,
  },
  {
    ...TENOR,
    notes: `-:8 C4:6 B3:2 A3:2 F3:1 G3:1 A3:1 F3:1 G3:2 F3:2 A3:1 B3:1 C4:1 D4:1 C4:2 D4:2 D4:1 C4:1
      A3:1 B3:1 G3:1 F3:1 G3:4 -:2 C4:1 B3:1 A3:1 G3:1 F3:3 D3:1 F3:2 G3:4 A3:2 A3:2 A3:2 F3:2 C4:2 F3:2
      -:2 A3:2 A3:2 F3:2 C4:4 A3:4 -:16`,
  },
  {
    ...QUINTA,
    notes: `-:16 C4:6 B3:2 A3:2 F3:1 G3:1 A3:1 F3:1 G3:2 F3:4 -:2 G3:1 A3:1 B3:1 G3:1 B3:1 A3:1 G3:2 F3:2
      A3:3 G3:1 F3:4 -:8 F3:4 F3:2 D3:2 A3:4 F3:4 -:4 F3:4 E3:2 F3:2 B2:4 F3:4 E3:2 D3:2`,
  },
  {
    ...BASSUS,
    notes: `-:24 F3:6 E3:2 D3:2 B2:1 C3:1 D3:1 B2:1 C3:2 G2:2 G3:1 A3:1 B3:1 G3:1 A3:1 G3:1 F3:1 E3:1
      D3:1 C3:1 D3:4 C3:4 F3:4 -:4 -:2 F3:2 F3:2 D3:2 A3:4 F3:4 -:4 -:16`,
  },
];

/** The voice that enters first, alone: for a window too low for five staves. */
export const CANITE_TUBA_FIRST_VOICE: readonly Voice[] = CANITE_TUBA_OPENING.filter(
  (voice) => voice.name === ALTUS.name,
);

/** Breves 11 to 27 of the highest voice, from its "Annuntiate populis" to the end of a
 *  phrase: where the opening's window, on most screens, has cut the motet off. */
export const CANITE_TUBA_ONWARD: readonly Voice[] = [
  {
    ...CANTUS,
    notes: `-:4 C4:4 C4:2 C4:2 D4:4 C4:2 C4:4 C4:2 C4:2 E4:2 D4:2 E4:2 F4:2 D4:2 C4:2 B3:2 C4:2 E4:2 F4:6 F4:2
      F4:4 -:4 -:2 C4:4 D4:2 C4:4 F4:2 F4:2 F4:2 E4:2 F4:6 C4:2 D4:2 F4:4 E4:2 F4:6 C4:2 F4:2 F4:2 E4:4 D4:4
      D4:2 C4:2 D4:2 D4:2 D4:2 E4:2 F4:4 -:4`,
  },
];

/** Breves 43 to 58: the end, the cantus and the tenor holding one note under the other three. */
export const CANITE_TUBA_ENDING: readonly Voice[] = [
  {
    ...CANTUS,
    notes: `C4:2 D4:2 C4:4 F4:2 F4:2 F4:2 E4:2 F4:6 C4:2 D4:2 F4:4 E4:2 F4:2 F4:4 E4:2 F4:4 F4:2 C4:2
      C4:2 D4:2 C4:4 A3:2 B3:2 C4:3 B3:1 A3:1 G3:1 F3:1 G3:1 A3:1 B3:1 C4:1 D4:1 E4:1 C4:1 F4:4 E4:2 F4:48`,
  },
  {
    ...ALTUS,
    notes: `A3:4 C4:2 C4:2 C4:2 D4:2 C4:4 A3:2 F3:2 A3:2 G3:2 F3:4 -:2 C4:4 B3:2 C4:4 A3:4 -:2 C3:2
      F3:2 A3:2 G3:4 F3:2 D3:2 G3:2 C3:2 C4:1 B3:1 A3:1 G3:1 F3:4 -:8 -:2 D4:4 C4:2 D4:4 C4:4 -:2 D4:2
      D4:2 C4:2 D4:4 C4:4 D4:4 D4:2 D4:2 C4:8`,
  },
  {
    ...TENOR,
    notes: `-:2 A3:4 G3:2 A3:4 C4:2 C4:2 C4:2 D4:2 C4:4 A3:2 A3:2 G3:3 G3:1 F3:4 -:2 C4:4 D4:2 C4:4
      A3:2 F3:2 F3:2 E3:2 F3:4 G3:4 A3:1 B3:1 C4:1 B3:1 A3:1 G3:1 F3:2 E3:2 D3:2 G3:4 F3:48`,
  },
  {
    ...QUINTA,
    notes: `F3:4 C3:4 -:2 A3:2 A3:2 G3:2 A3:4 F3:2 G3:2 A3:1 B3:1 C4:1 D4:1 A3:3 B3:1 A3:2 G3:1 F3:1
      G3:3 G3:1 F3:2 A3:4 G3:2 A3:4 C4:4 -:2 F3:2 F3:2 E3:2 F3:4 F3:2 A3:2 C4:2 A3:2 C4:4 -:8 -:2 B3:4
      A3:2 B3:4 F3:4 -:2 B3:2 B3:2 A3:2 B3:2 F3:2 B3:1 B3:2 B3:1 A3:16`,
  },
  {
    ...BASSUS,
    notes: `-:2 F3:4 E3:2 F3:4 C3:4 -:2 F3:2 F3:2 E3:2 F3:4 C3:4 D3:4 C3:3 C3:1 F2:2 F3:4 E3:2 F3:4 C3:2
      C3:2 D3:2 D3:2 C3:4 F2:4 F2:4 C3:2 D3:2 C3:4 -:2 B2:4 A2:2 B2:4 F2:4 B2:4 B2:2 A2:2 B2:4 F2:4 B2:4
      B2:2 B2:2 F2:16`,
  },
];
