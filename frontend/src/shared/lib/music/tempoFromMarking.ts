/**
 * @file tempoFromMarking.ts
 * @description Reads a movement's free-text tempo marking as beats per minute, for the hand that
 * opens a score at the piece's tempo. A metronome mark wins ("♩ = 72", "MM 72", "q=60", "72 bpm");
 * then the first tempo word, Italian or the panel's own languages. Qualifiers ("molto", "ma non
 * troppo") move a tempo less than the gap between two of the hand's tempi, so they are not read.
 * Anything else is the moderate fallback.
 * @module shared/lib/music/tempoFromMarking
 */

/** A score whose marking says nothing readable. */
export const MODERATE_BPM = 90;

const SLOWEST = 30;
const FASTEST = 240;

/**
 * Usual tempo words and the middle of their usual range. Each is matched as a whole word, and the
 * earliest in the marking wins: "Allegro moderato" is an allegro.
 */
const TEMPO_WORDS: ReadonlyArray<readonly [string, number]> = [
  ["prestissimo", 200],
  ["larghissimo", 40],
  ["larghetto", 63],
  ["adagietto", 74],
  ["andantino", 88],
  ["allegretto", 112],
  ["moderato", 108],
  ["andante", 84],
  ["allegro", 132],
  ["adagio", 70],
  ["vivace", 152],
  ["presto", 176],
  ["grave", 40],
  ["largo", 50],
  ["lento", 54],
  ["vivo", 152],
  ["bardzo wolno", 48],
  ["umiarkowanie", 104],
  ["spokojnie", 66],
  ["szybko", 144],
  ["wolno", 60],
  ["żywo", 132],
  ["moderate", 104],
  ["slowly", 60],
  ["slow", 60],
  ["fast", 144],
  ["lively", 132],
  ["langsam", 60],
  ["mäßig", 104],
  ["massig", 104],
  ["schnell", 144],
  ["lebhaft", 132],
  ["modéré", 104],
  ["lent", 56],
  ["vif", 144],
];

const METRONOME = [
  /(?:♩|♪|\u{1D15E}|\u{1D15F}|\u{1D157}\u{1D165}|\u{1D158}\u{1D165}|\b[qhe]\b|\bmm\b|\bm\.\s*m\.)\s*\.?\s*=?\s*(?:ca\.?|c\.|~)?\s*(\d{2,3})/iu,
  /=\s*(?:ca\.?|c\.|~)?\s*(\d{2,3})\b/iu,
  /\b(\d{2,3})\s*bpm\b/iu,
];

const plausible = (bpm: number): boolean => bpm >= SLOWEST && bpm <= FASTEST;

export function tempoFromMarking(marking: string | null | undefined): number {
  const text = (marking ?? "").trim().toLowerCase();
  if (!text) return MODERATE_BPM;
  for (const pattern of METRONOME) {
    const match = pattern.exec(text);
    const bpm = match ? Number(match[1]) : NaN;
    if (plausible(bpm)) return bpm;
  }
  let first: { at: number; bpm: number } | null = null;
  for (const [word, bpm] of TEMPO_WORDS) {
    const at = text.search(new RegExp(`(?<![\\p{L}])${word}(?![\\p{L}])`, "u"));
    if (at >= 0 && (first === null || at < first.at)) first = { at, bpm };
  }
  return first?.bpm ?? MODERATE_BPM;
}
