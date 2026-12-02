import type { Step } from "./pitch.js";

export const HARMONY_KINDS = [
  "major", "minor", "augmented", "diminished", "dominant", "major-seventh", "minor-seventh",
  "diminished-seventh", "augmented-seventh", "half-diminished", "major-minor", "major-sixth", "minor-sixth",
  "dominant-ninth", "major-ninth", "minor-ninth", "dominant-11th", "major-11th", "minor-11th", "dominant-13th",
  "major-13th", "minor-13th", "suspended-second", "suspended-fourth", "Neapolitan", "Italian", "French",
  "German", "pedal", "power", "Tristan", "other", "none",
] as const;
export type HarmonyKind = (typeof HARMONY_KINDS)[number];

export interface Degree {
  value: number;
  alter: number;
  type: "add" | "alter" | "subtract";
  text?: string;
}

export interface ParsedHarmony {
  root?: { step: Step; alter: number };
  numeral?: { root: number; alter: number; text: string };
  kind: HarmonyKind;
  kindText?: string;
  bass?: { step: Step; alter: number };
  inversion?: number;
  degrees: Degree[];
}

// Degrees present in each kind (used to decide "alter" vs "add").
const KIND_DEGREES: Partial<Record<HarmonyKind, number[]>> = {
  major: [1, 3, 5],
  minor: [1, 3, 5],
  augmented: [1, 3, 5],
  diminished: [1, 3, 5],
  dominant: [1, 3, 5, 7],
  "major-seventh": [1, 3, 5, 7],
  "minor-seventh": [1, 3, 5, 7],
  "diminished-seventh": [1, 3, 5, 7],
  "augmented-seventh": [1, 3, 5, 7],
  "half-diminished": [1, 3, 5, 7],
  "major-minor": [1, 3, 5, 7],
  "major-sixth": [1, 3, 5, 6],
  "minor-sixth": [1, 3, 5, 6],
  "dominant-ninth": [1, 3, 5, 7, 9],
  "major-ninth": [1, 3, 5, 7, 9],
  "minor-ninth": [1, 3, 5, 7, 9],
  "dominant-11th": [1, 3, 5, 7, 9, 11],
  "major-11th": [1, 3, 5, 7, 9, 11],
  "minor-11th": [1, 3, 5, 7, 9, 11],
  "dominant-13th": [1, 3, 5, 7, 9, 11, 13],
  "major-13th": [1, 3, 5, 7, 9, 11, 13],
  "minor-13th": [1, 3, 5, 7, 9, 11, 13],
  "suspended-second": [1, 2, 5],
  "suspended-fourth": [1, 4, 5],
  power: [1, 5],
};

// Longest-match table of chord-quality spellings -> kind (+ implied added degrees).
const QUALITIES: [string, HarmonyKind, Degree[]?][] = [
  ["m(maj7)", "major-minor"], ["m(ma7)", "major-minor"], ["mMaj7", "major-minor"], ["mmaj7", "major-minor"], ["mM7", "major-minor"],
  ["min(maj7)", "major-minor"], ["-(maj7)", "major-minor"], ["-Δ7", "major-minor"], ["mΔ7", "major-minor"], ["m(M7)", "major-minor"],
  ["m7b5", "half-diminished"], ["m7(b5)", "half-diminished"], ["min7b5", "half-diminished"], ["-7b5", "half-diminished"], ["ø7", "half-diminished"], ["ø", "half-diminished"],
  ["maj13", "major-13th"], ["ma13", "major-13th"], ["M13", "major-13th"], ["Δ13", "major-13th"],
  ["maj11", "major-11th"], ["ma11", "major-11th"], ["M11", "major-11th"], ["Δ11", "major-11th"],
  ["maj9", "major-ninth"], ["ma9", "major-ninth"], ["M9", "major-ninth"], ["Δ9", "major-ninth"],
  ["maj7", "major-seventh"], ["ma7", "major-seventh"], ["M7", "major-seventh"], ["Δ7", "major-seventh"], ["Δ", "major-seventh"], ["maj", "major"],
  ["min13", "minor-13th"], ["m13", "minor-13th"], ["-13", "minor-13th"],
  ["min11", "minor-11th"], ["m11", "minor-11th"], ["-11", "minor-11th"],
  ["min9", "minor-ninth"], ["m9", "minor-ninth"], ["-9", "minor-ninth"],
  ["min7", "minor-seventh"], ["m7", "minor-seventh"], ["-7", "minor-seventh"],
  ["m6/9", "minor-sixth", [{ value: 9, alter: 0, type: "add" }]], ["m69", "minor-sixth", [{ value: 9, alter: 0, type: "add" }]],
  ["min6", "minor-sixth"], ["m6", "minor-sixth"], ["-6", "minor-sixth"],
  ["min", "minor"], ["m", "minor"], ["-", "minor"],
  ["dim7", "diminished-seventh"], ["o7", "diminished-seventh"], ["°7", "diminished-seventh"],
  ["dim", "diminished"], ["o", "diminished"], ["°", "diminished"],
  ["aug7", "augmented-seventh"], ["+7", "augmented-seventh"], ["7#5", "augmented-seventh"], ["7+5", "augmented-seventh"], ["7(#5)", "augmented-seventh"],
  ["aug", "augmented"], ["+", "augmented"],
  ["13sus4", "suspended-fourth", [{ value: 7, alter: 0, type: "add" }, { value: 9, alter: 0, type: "add" }, { value: 13, alter: 0, type: "add" }]],
  ["9sus4", "suspended-fourth", [{ value: 7, alter: 0, type: "add" }, { value: 9, alter: 0, type: "add" }]],
  ["9sus", "suspended-fourth", [{ value: 7, alter: 0, type: "add" }, { value: 9, alter: 0, type: "add" }]],
  ["7sus4", "suspended-fourth", [{ value: 7, alter: 0, type: "add" }]], ["7sus", "suspended-fourth", [{ value: 7, alter: 0, type: "add" }]],
  ["7sus2", "suspended-second", [{ value: 7, alter: 0, type: "add" }]],
  ["sus4", "suspended-fourth"], ["sus2", "suspended-second"], ["sus", "suspended-fourth"],
  ["6/9", "major-sixth", [{ value: 9, alter: 0, type: "add" }]], ["69", "major-sixth", [{ value: 9, alter: 0, type: "add" }]],
  ["7alt", "dominant", [{ value: 5, alter: 1, type: "alter" }, { value: 9, alter: -1, type: "add" }]],
  ["13", "dominant-13th"], ["11", "dominant-11th"], ["9", "dominant-ninth"], ["7", "dominant"], ["6", "major-sixth"], ["5", "power"],
  ["alt", "dominant", [{ value: 5, alter: 1, type: "alter" }, { value: 9, alter: -1, type: "add" }]],
];

function parseAccidental(s: string): number {
  if (s === "#" || s === "♯") return 1;
  if (s === "b" || s === "♭") return -1;
  if (s === "##" || s === "x") return 2;
  if (s === "bb") return -2;
  return 0;
}

function parseRootLike(s: string): { step: Step; alter: number } | undefined {
  const m = /^([A-G])(##|bb|#|b|♯|♭|x)?$/.exec(s);
  if (!m) return undefined;
  return { step: m[1] as Step, alter: parseAccidental(m[2] ?? "") };
}

/**
 * Parses a chord symbol such as "Cmaj7", "F#m7b5", "Bb7(#9,b13)", "D/F#", "G7sus4", "Am(add9)", "C6/9", "N.C.".
 */
export function parseChordSymbol(symbol: string): ParsedHarmony {
  const s = symbol.trim();
  if (/^(N\.?C\.?|none)$/i.test(s)) return { kind: "none", kindText: "N.C.", degrees: [] };
  const m = /^([A-G](?:##|bb|#|b|♯|♭)?)(.*?)(?:\/([A-G](?:##|bb|#|b|♯|♭)?))?$/.exec(s);
  if (!m) throw new Error(`Cannot parse chord symbol "${symbol}". Examples: "C", "Am7", "F#m7b5", "Bb13(#11)", "Gsus4", "D/F#", "Cmaj9", "E7alt", "N.C.".`);
  const root = parseRootLike(m[1].replace("♯", "#").replace("♭", "b"))!;
  let rest = m[2];
  const bass = m[3] ? parseRootLike(m[3].replace("♯", "#").replace("♭", "b")) : undefined;
  const qualityText = rest;

  let kind: HarmonyKind = "major";
  const degrees: Degree[] = [];
  for (const [spelling, k, implied] of QUALITIES) {
    if (rest.startsWith(spelling)) {
      // Avoid treating "m" in "maj" etc. as minor: table is ordered so longer matches come first.
      kind = k;
      if (implied) degrees.push(...implied.map((d) => ({ ...d })));
      rest = rest.slice(spelling.length);
      break;
    }
  }

  // Remaining alterations/extensions: b9, #11, add9, no3, omit5, (b9,#11), sus4 after extension, etc.
  const present = new Set(KIND_DEGREES[kind] ?? []);
  const tokenRe = /(add|no|omit|sus)?\s*(##|bb|#|b|♯|♭|\+|-)?(\d{1,2})/gy;
  const cleaned = rest.replace(/[(),\s]/g, "");
  let pos = 0;
  while (pos < cleaned.length) {
    tokenRe.lastIndex = pos;
    const t = tokenRe.exec(cleaned);
    if (!t) throw new Error(`Cannot parse "${cleaned.slice(pos)}" in chord symbol "${symbol}". Supported alterations: b5 #5 b9 #9 #11 b13 add9 add11 no3 no5 sus4.`);
    pos = tokenRe.lastIndex;
    const op = t[1];
    const accStr = t[2] ?? "";
    const alter = accStr === "+" ? 1 : accStr === "-" ? -1 : parseAccidental(accStr);
    const value = Number(t[3]);
    if (op === "no" || op === "omit") {
      degrees.push({ value, alter: 0, type: "subtract" });
    } else if (op === "sus") {
      if (kind === "dominant" && value === 4) {
        kind = "suspended-fourth";
        degrees.push({ value: 7, alter: 0, type: "add" });
      } else {
        degrees.push({ value: 3, alter: 0, type: "subtract" }, { value, alter: 0, type: "add" });
      }
    } else if (op === "add" || !present.has(value)) {
      degrees.push({ value, alter, type: "add" });
    } else {
      degrees.push({ value, alter, type: "alter" });
    }
  }

  return { root, kind, kindText: qualityText, bass, degrees };
}

const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7 };

/**
 * Parses a Roman numeral such as "V7", "ii65", "bVII", "viio7", "IV64", "It+6", "N6", "Ger+6", "Fr+6".
 */
export function parseRomanNumeral(input: string): ParsedHarmony {
  const s = input.trim();
  const special: Record<string, HarmonyKind> = { It: "Italian", Fr: "French", Ger: "German", N: "Neapolitan" };
  const sp = /^(It|Fr|Ger|N)(\+?6)?$/.exec(s);
  if (sp) return { kind: special[sp[1]], kindText: s, degrees: [], numeral: sp[1] === "N" ? { root: 2, alter: -1, text: s } : { root: 4, alter: 1, text: s } };

  const m = /^(#|b|♯|♭)?(VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)(o|°|ø|\+)?(maj7|M7|7|65|6\/5|43|4\/3|42|4\/2|2|64|6\/4|6)?$/.exec(s);
  if (!m) throw new Error(`Cannot parse Roman numeral "${input}". Examples: "I", "ii6", "V7", "V65", "viio7", "viiø7", "bVI", "IV64", "N6", "Ger+6".`);
  const alter = m[1] ? parseAccidental(m[1].replace("♯", "#").replace("♭", "b")) : 0;
  const numeral = m[2];
  const upper = numeral === numeral.toUpperCase();
  const qual = m[3];
  const fig = (m[4] ?? "").replace("/", "");
  const seventh = ["7", "65", "43", "42", "2", "maj7", "M7"].includes(fig);
  let kind: HarmonyKind;
  if (qual === "o" || qual === "°") kind = seventh ? "diminished-seventh" : "diminished";
  else if (qual === "ø") kind = "half-diminished";
  else if (qual === "+") kind = seventh ? "augmented-seventh" : "augmented";
  else if (fig === "maj7" || fig === "M7") kind = upper ? "major-seventh" : "major-minor";
  else if (seventh) kind = upper ? "dominant" : "minor-seventh";
  else kind = upper ? "major" : "minor";
  const inversion = { "": 0, "7": 0, "6": 1, "65": 1, "64": 2, "43": 2, "42": 3, "2": 3, maj7: 0, M7: 0 }[fig] ?? 0;
  return {
    numeral: { root: ROMAN[numeral.toLowerCase()], alter, text: s },
    kind,
    kindText: "",
    inversion: inversion || undefined,
    degrees: [],
  };
}

// ---------------------------------------------------------------- figured bass

export interface Figure {
  prefix?: string;
  number?: string;
  suffix?: string;
  extend?: boolean;
}

const FIG_ACC: Record<string, string> = {
  "#": "sharp", "♯": "sharp", b: "flat", "♭": "flat", n: "natural", "♮": "natural", "##": "double-sharp", x: "double-sharp",
  bb: "flat-flat", "+": "plus", "/": "slash", "\\": "backslash",
};

/** Parses figured bass like "6 4", "7 #", "b7", "#6 4 3", "6_" (extension line). Figures are listed top to bottom. */
export function parseFigures(input: string): Figure[] {
  return input
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((tok) => {
      const m = /^(##|bb|#|b|n|x|♯|♭|♮|\+)?(\d*)(##|bb|#|b|n|\+|\/|\\)?(_)?$/.exec(tok);
      if (!m || (!m[1] && !m[2] && !m[3] && !m[4])) throw new Error(`Invalid figure "${tok}" in "${input}". Examples: "6", "#", "b7", "6+", "4_".`);
      const f: Figure = {};
      if (m[1]) f.prefix = FIG_ACC[m[1]];
      if (m[2]) f.number = m[2];
      if (m[3]) f.suffix = FIG_ACC[m[3]];
      if (m[4]) f.extend = true;
      return f;
    });
}

// ---------------------------------------------------------------- fretboard diagrams

export interface FrameSpec {
  strings: number;
  frets: number;
  firstFret?: number;
  notes: { string: number; fret: number; fingering?: string; barre?: "start" | "stop" }[];
}

/** Parses "x32010" (low string first; x = muted, 0 = open) into a frame. Frets >9 may be separated by "-": "x-10-12-12-11-x". */
export function parseFrameShape(shape: string, fingers?: string): FrameSpec {
  const tokens = shape.includes("-") ? shape.split("-") : shape.split("");
  const strings = tokens.length;
  const notes: FrameSpec["notes"] = [];
  const fingerTokens = fingers ? (shape.includes("-") ? fingers.split("-") : fingers.split("")) : [];
  tokens.forEach((t, i) => {
    if (/^[xX]$/.test(t)) return;
    const fret = Number(t);
    if (!Number.isInteger(fret)) throw new Error(`Invalid fret "${t}" in frame "${shape}"`);
    const fg = fingerTokens[i];
    notes.push({ string: strings - i, fret, fingering: fg && /^([1-4]|T)$/.test(fg) ? fg : undefined });
  });
  const fretted = notes.map((n) => n.fret).filter((f) => f > 0);
  const maxFret = fretted.length ? Math.max(...fretted) : 0;
  const minFret = fretted.length ? Math.min(...fretted) : 0;
  const firstFret = maxFret > 5 ? minFret : undefined;
  return { strings, frets: Math.max(4, firstFret ? maxFret - minFret + 1 : maxFret), firstFret, notes };
}
