import { Frac } from "./fraction.js";

export type NoteType =
  | "1024th" | "512th" | "256th" | "128th" | "64th" | "32nd" | "16th"
  | "eighth" | "quarter" | "half" | "whole" | "breve" | "long" | "maxima";

interface TypeInfo {
  type: NoteType;
  quarters: Frac;
  beams: number;
}

const TYPES: TypeInfo[] = [
  { type: "maxima", quarters: new Frac(32), beams: 0 },
  { type: "long", quarters: new Frac(16), beams: 0 },
  { type: "breve", quarters: new Frac(8), beams: 0 },
  { type: "whole", quarters: new Frac(4), beams: 0 },
  { type: "half", quarters: new Frac(2), beams: 0 },
  { type: "quarter", quarters: new Frac(1), beams: 0 },
  { type: "eighth", quarters: new Frac(1, 2), beams: 1 },
  { type: "16th", quarters: new Frac(1, 4), beams: 2 },
  { type: "32nd", quarters: new Frac(1, 8), beams: 3 },
  { type: "64th", quarters: new Frac(1, 16), beams: 4 },
  { type: "128th", quarters: new Frac(1, 32), beams: 5 },
  { type: "256th", quarters: new Frac(1, 64), beams: 6 },
  { type: "512th", quarters: new Frac(1, 128), beams: 7 },
  { type: "1024th", quarters: new Frac(1, 256), beams: 8 },
];

const ALIASES: Record<string, NoteType> = {
  maxima: "maxima",
  long: "long", longa: "long",
  breve: "breve", "0": "breve", dw: "breve",
  w: "whole", "1": "whole", whole: "whole",
  h: "half", "2": "half", half: "half",
  q: "quarter", "4": "quarter", quarter: "quarter", crotchet: "quarter",
  e: "eighth", "8": "eighth", "8th": "eighth", eighth: "eighth", quaver: "eighth",
  s: "16th", "16": "16th", "16th": "16th", sixteenth: "16th",
  t: "32nd", "32": "32nd", "32nd": "32nd",
  "64": "64th", "64th": "64th",
  "128": "128th", "128th": "128th",
  "256": "256th", "256th": "256th",
  "512": "512th", "512th": "512th",
  "1024": "1024th", "1024th": "1024th",
};

export interface Duration {
  type: NoteType;
  dots: number;
  /** Length in quarter notes, before any tuplet scaling. */
  quarters: Frac;
}

export function typeInfo(type: NoteType): TypeInfo {
  return TYPES.find((t) => t.type === type)!;
}

export function dottedLength(type: NoteType, dots: number): Frac {
  const base = typeInfo(type).quarters;
  // base * (2 - 1/2^dots)
  return base.mul(new Frac(2 ** (dots + 1) - 1, 2 ** dots));
}

/** Parses a single duration token like "q", "8.", "h..", "16", "quarter". */
export function parseDuration(input: string): Duration {
  const m = /^([a-z0-9]+?)(\.*)$/i.exec(input.trim());
  const type = m ? ALIASES[m[1].toLowerCase()] : undefined;
  if (!m || !type)
    throw new Error(
      `Invalid duration "${input}". Use w, h, q, 8, 16, 32, 64, 128 (or breve, long, maxima, 256, 512, 1024), plus dots: "q.", "8..". Tie durations with "+", e.g. "h+8".`,
    );
  const dots = m[2].length;
  return { type, dots, quarters: dottedLength(type, dots) };
}

/** Parses "h+8" style tied durations into their parts. */
export function parseTiedDurations(input: string): Duration[] {
  return input.split("+").map((s) => parseDuration(s));
}

export function beamCount(type: NoteType): number {
  return typeInfo(type).beams;
}

/** Finds a single note type + dots whose length equals the given quarters, if any. */
export function durationForLength(q: Frac): Duration | undefined {
  for (const t of TYPES) {
    for (let dots = 0; dots <= 3; dots++) {
      if (dottedLength(t.type, dots).eq(q)) return { type: t.type, dots, quarters: q };
    }
  }
  return undefined;
}

/** Splits an arbitrary length into a list of standard (possibly dotted) durations, longest first. */
export function splitLength(q: Frac): Duration[] {
  const out: Duration[] = [];
  let rest = q;
  while (rest.gt(Frac.ZERO)) {
    const exact = durationForLength(rest);
    if (exact) {
      out.push(exact);
      break;
    }
    const t = TYPES.find((ti) => !ti.quarters.gt(rest));
    if (!t) throw new Error(`Cannot express length ${q} quarter notes with standard durations`);
    out.push({ type: t.type, dots: 0, quarters: t.quarters });
    rest = rest.sub(t.quarters);
  }
  return out;
}
