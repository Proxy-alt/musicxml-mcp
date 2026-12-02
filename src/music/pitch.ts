export type Step = "C" | "D" | "E" | "F" | "G" | "A" | "B";
export const STEPS: Step[] = ["C", "D", "E", "F", "G", "A", "B"];
const STEP_SEMITONES = [0, 2, 4, 5, 7, 9, 11];

export interface Pitch {
  step: Step;
  alter: number;
  octave: number;
}

const ACCIDENTAL_SUFFIX: Record<string, number> = {
  "": 0,
  n: 0,
  "♮": 0,
  "#": 1,
  "♯": 1,
  s: 1,
  "##": 2,
  x: 2,
  "𝄪": 2,
  "###": 3,
  "#x": 3,
  b: -1,
  "♭": -1,
  bb: -2,
  "𝄫": -2,
  bbb: -3,
  "+": 0.5,
  "#+": 1.5,
  d: -0.5,
  bd: -1.5,
};

const PITCH_RE = /^([A-Ga-g])(###|#x|##|#\+|#|x|bbb|bb|bd|b|d|n|s|\+|♯|♭|♮|𝄪|𝄫)?(-?\d)$/u;

export function tryParsePitch(input: string): Pitch | undefined {
  const m = PITCH_RE.exec(input.trim());
  if (!m) return undefined;
  const alter = ACCIDENTAL_SUFFIX[m[2] ?? ""];
  if (alter === undefined) return undefined;
  return { step: m[1].toUpperCase() as Step, alter, octave: Number(m[3]) };
}

export function parsePitch(input: string): Pitch {
  const p = tryParsePitch(input);
  if (!p)
    throw new Error(
      `Invalid pitch "${input}". Use step + accidental + octave, e.g. "C4", "F#5", "Bb3", "Ebb2", "Gx4", "C+4" (quarter-sharp), "Ed4" (quarter-flat). Middle C is C4.`,
    );
  return p;
}

export function formatPitch(p: Pitch): string {
  const acc: Record<string, string> = { "0": "", "1": "#", "2": "##", "3": "###", "-1": "b", "-2": "bb", "-3": "bbb", "0.5": "+", "1.5": "#+", "-0.5": "d", "-1.5": "bd" };
  return `${p.step}${acc[String(p.alter)] ?? `(${p.alter})`}${p.octave}`;
}

/** MIDI note number (C4 = 60); fractional for microtones. */
export function pitchToMidi(p: Pitch): number {
  return (p.octave + 1) * 12 + STEP_SEMITONES[STEPS.indexOf(p.step)] + p.alter;
}

export function stepIndex(step: Step): number {
  return STEPS.indexOf(step);
}

/** Diatonic position counting from C0 (used for staff-position comparisons). */
export function diatonicNumber(p: Pitch): number {
  return p.octave * 7 + stepIndex(p.step);
}

/** Transposes by a diatonic step count and chromatic semitone count, preserving spelling logic. */
export function transposePitch(p: Pitch, diatonic: number, chromatic: number): Pitch {
  const dn = diatonicNumber(p) + diatonic;
  const octave = Math.floor(dn / 7);
  const step = STEPS[((dn % 7) + 7) % 7];
  const target = pitchToMidi(p) + chromatic;
  const natural = pitchToMidi({ step, alter: 0, octave });
  return { step, alter: target - natural, octave };
}

const ACCIDENTAL_NAMES: Record<string, string> = {
  "0": "natural",
  "1": "sharp",
  "-1": "flat",
  "2": "double-sharp",
  "-2": "flat-flat",
  "3": "triple-sharp",
  "-3": "triple-flat",
  "0.5": "quarter-sharp",
  "-0.5": "quarter-flat",
  "1.5": "three-quarters-sharp",
  "-1.5": "three-quarters-flat",
};

export function accidentalForAlter(alter: number): string | undefined {
  return ACCIDENTAL_NAMES[String(alter)];
}

export const ACCIDENTAL_VALUES = [
  "sharp", "natural", "flat", "double-sharp", "sharp-sharp", "flat-flat", "natural-sharp", "natural-flat",
  "quarter-flat", "quarter-sharp", "three-quarters-flat", "three-quarters-sharp", "sharp-down", "sharp-up",
  "natural-down", "natural-up", "flat-down", "flat-up", "double-sharp-down", "double-sharp-up", "flat-flat-down",
  "flat-flat-up", "arrow-down", "arrow-up", "triple-sharp", "triple-flat", "slash-quarter-sharp", "slash-sharp",
  "slash-flat", "double-slash-flat", "sharp-1", "sharp-2", "sharp-3", "sharp-5", "flat-1", "flat-2", "flat-3",
  "flat-4", "sori", "koron", "other",
] as const;

// ---------------------------------------------------------------- keys

const STEP_FIFTHS: Record<Step, number> = { F: -1, C: 0, G: 1, D: 2, A: 3, E: 4, B: 5 };

export function fifthsOf(step: Step, alter: number): number {
  return STEP_FIFTHS[step] + 7 * alter;
}

export const MODE_OFFSETS: Record<string, number> = {
  major: 0,
  ionian: 0,
  dorian: -2,
  phrygian: -4,
  lydian: 1,
  mixolydian: -1,
  minor: -3,
  aeolian: -3,
  locrian: -5,
};

export interface KeySig {
  fifths: number;
  mode?: string;
  /** Non-traditional key signature: explicit altered steps. */
  steps?: { step: Step; alter: number }[];
  /** Hide the key signature (e.g. percussion). */
  hidden?: boolean;
}

/** Major tonic implied by a fifths value, e.g. -3 -> Eb. */
export function majorTonicOfFifths(fifths: number): { step: Step; alter: number } {
  const order: Step[] = ["F", "C", "G", "D", "A", "E", "B"];
  const idx = fifths + 1;
  const step = order[((idx % 7) + 7) % 7];
  const alter = Math.floor(idx / 7);
  return { step, alter };
}

export function parseKey(input: string | number | { fifths: number; mode?: string }): KeySig {
  if (typeof input === "number") {
    if (!Number.isInteger(input) || Math.abs(input) > 7) throw new Error(`Key fifths must be an integer in -7..7, got ${input}`);
    return { fifths: input, mode: "major" };
  }
  if (typeof input === "object") return { fifths: input.fifths, mode: input.mode };
  const s = input.trim();
  if (/^(none|atonal|open|no key)$/i.test(s)) return { fifths: 0, mode: "none" };
  const m = /^([A-Ga-g])(#|♯|b|♭|s)?\s*(-|\s)?\s*(major|minor|maj|min|m|dorian|phrygian|lydian|mixolydian|aeolian|ionian|locrian)?$/.exec(s);
  if (!m) throw new Error(`Invalid key "${input}". Examples: "C", "Eb major", "F# minor", "c#" (lowercase = minor), "Am", "D dorian", 2 (fifths), "none".`);
  const letter = m[1];
  const acc = m[2] === "#" || m[2] === "♯" || m[2] === "s" ? 1 : m[2] === "b" || m[2] === "♭" ? -1 : 0;
  let mode = m[4]?.toLowerCase();
  if (mode === "maj") mode = "major";
  if (mode === "min" || mode === "m") mode = "minor";
  if (!mode) mode = letter === letter.toLowerCase() ? "minor" : "major";
  const fifths = fifthsOf(letter.toUpperCase() as Step, acc) + MODE_OFFSETS[mode];
  if (Math.abs(fifths) > 7)
    throw new Error(`Key "${input}" would need ${Math.abs(fifths)} ${fifths > 0 ? "sharps" : "flats"}; use its enharmonic equivalent.`);
  return { fifths, mode };
}

/** Map step -> alteration implied by a key signature. */
export function keyAlterations(key: KeySig): Record<Step, number> {
  const map: Record<Step, number> = { C: 0, D: 0, E: 0, F: 0, G: 0, A: 0, B: 0 };
  if (key.steps) {
    for (const s of key.steps) map[s.step] = s.alter;
    return map;
  }
  const sharps: Step[] = ["F", "C", "G", "D", "A", "E", "B"];
  if (key.fifths > 0) for (let i = 0; i < key.fifths; i++) map[sharps[i]] = 1;
  if (key.fifths < 0) for (let i = 0; i < -key.fifths; i++) map[sharps[6 - i]] = -1;
  return map;
}

/**
 * Chooses the concert->written transposition interval for a key: the nominal interval,
 * or an enharmonic variant if the nominal one would need more than 7 sharps/flats.
 */
export function writtenInterval(concertFifths: number, diatonic: number, chromatic: number): { diatonic: number; chromatic: number; fifths: number } {
  const tonic = majorTonicOfFifths(concertFifths);
  const candidates = [diatonic, diatonic - 1, diatonic + 1].map((d) => {
    const t = transposePitch({ ...tonic, octave: 4 }, d, chromatic);
    return { diatonic: d, chromatic, fifths: fifthsOf(t.step, t.alter) };
  });
  const nominal = candidates[0];
  if (Math.abs(nominal.fifths) <= 7 && Number.isInteger(nominal.fifths)) return nominal;
  const alt = candidates.slice(1).filter((c) => Math.abs(c.fifths) <= 7).sort((a, b) => Math.abs(a.fifths) - Math.abs(b.fifths))[0];
  return alt ?? nominal;
}
