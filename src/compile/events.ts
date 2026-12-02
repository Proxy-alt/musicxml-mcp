import { z } from "zod";
import {
  ChordMember, GlobalMeasureSpec, MetaSpec, PartMeasureSpec, PartSpec, SettingsSpec, VoiceSpec, LyricObj,
  ClefEvent, DIRECTION_KEYS, DirectionSpec, FiguredBassEvent, HarmonyEvent, NoteSpec, RawEvent, SkipEvent, TupletEvent,
  type ClefSpec, type FiguredBassSpec, type HarmonySpec,
} from "../model/schema.js";
import { tryParsePitch } from "../music/pitch.js";
import { Frac } from "../music/fraction.js";
import type { TimeInfo } from "./ir.js";

export class InputError extends Error {}

type Issue = z.core.$ZodIssue;

let vocabulary: string[] | undefined;
function knownKeys(): string[] {
  vocabulary ??= [
    ...new Set(
      [NoteSpec, DirectionSpec, PartMeasureSpec, GlobalMeasureSpec, PartSpec, SettingsSpec, MetaSpec, VoiceSpec, ChordMember, LyricObj].flatMap((s) => Object.keys(s.shape)),
    ),
    "tuplet", "notes", "harmony", "figuredBass", "clef", "skip", "rawXml", "advance", "beat",
  ];
  return vocabulary;
}

function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

function suggest(key: string): string | undefined {
  const k = key.toLowerCase();
  const scored = knownKeys()
    .map((c) => ({ c, d: c.toLowerCase().startsWith(k) || k.startsWith(c.toLowerCase()) ? 1 : distance(k, c.toLowerCase()) }))
    .sort((a, b) => a.d - b.d);
  return scored[0] && scored[0].d <= Math.max(2, Math.floor(key.length / 3)) ? scored[0].c : undefined;
}

/** Flattens union errors to the branch that got furthest, so messages point at the real problem. */
function flattenIssues(issues: readonly Issue[], prefix: PropertyKey[] = []): { path: PropertyKey[]; message: string }[] {
  const out: { path: PropertyKey[]; message: string }[] = [];
  for (const i of issues) {
    const path = [...prefix, ...i.path];
    if (i.code === "invalid_union" && "errors" in i && i.errors.length) {
      const branches = i.errors.map((b) => flattenIssues(b, path));
      const depth = (b: { path: PropertyKey[] }[]) => Math.max(...b.map((x) => x.path.length));
      const typeOnly = (b: { message: string }[]) => b.every((x) => /^Invalid input: expected/.test(x.message));
      const best = [...branches].sort((a, b) => Number(typeOnly(a)) - Number(typeOnly(b)) || depth(b) - depth(a) || a.length - b.length)[0];
      if (typeOnly(best)) {
        const expected = [...new Set(branches.flat().map((x) => x.message.replace(/^Invalid input: expected /, "").replace(/, received .*/, "")))];
        out.push({ path, message: `expected ${expected.join(" or ")}` });
      } else out.push(...best);
    } else if (i.code === "unrecognized_keys") {
      for (const k of i.keys) {
        const hint = suggest(k);
        out.push({ path, message: `unknown field "${k}"${hint ? ` (did you mean "${hint}"?)` : ""}` });
      }
    } else out.push({ path, message: i.message });
  }
  return out;
}

export function formatZodError(err: z.ZodError, path: string): string {
  return flattenIssues(err.issues)
    .map((i) => {
      const p = [path, ...i.path.map((s) => (typeof s === "number" ? `[${s}]` : `.${String(s)}`))].join("");
      return `${p}: ${i.message}`;
    })
    .join("\n");
}

export function parseWith<T>(schema: z.ZodType<T>, value: unknown, path: string): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new InputError(formatZodError(r.error, path));
  return r.data;
}

export type ParsedEvent =
  | { kind: "note"; spec: NoteSpec }
  | { kind: "tuplet"; head: z.infer<typeof TupletEvent>["tuplet"]; notes: unknown[] }
  | { kind: "direction"; spec: DirectionSpec }
  | { kind: "harmony"; spec: HarmonySpec; offset?: string }
  | { kind: "figured-bass"; spec: FiguredBassSpec }
  | { kind: "clef"; clef: ClefSpec; staff?: number }
  | { kind: "skip"; dur: string; staff?: number }
  | { kind: "raw"; xml: string; advance?: string };

/**
 * Shorthand: "C4/q", "C#4,E4,G4/h.", "r/q", "R" (whole-measure rest), "s/q" (invisible skip),
 * "snare/8", "kick,hihat/8", "C4/q~" (tie to next), "C4/h+8" (tied durations).
 */
export function parseShorthand(s: string, path: string): ParsedEvent {
  const t = s.trim();
  if (t === "R" || /^R\/.+$/.test(t)) return { kind: "note", spec: { rest: "measure" } };
  const m = /^(.+?)\/([^/~]+?)(~)?$/.exec(t);
  if (!m) throw new InputError(`${path}: cannot parse shorthand "${s}". Use "<pitch(es)>/<dur>" e.g. "C4/q", "E4,G4/h.", "r/8", "R", "snare/16", "C4/q~".`);
  const [, left, dur, tie] = m;
  if (left === "r") return { kind: "note", spec: { rest: true, dur } };
  if (left === "s") return { kind: "skip", dur };
  const tokens = left.split(",").map((x) => x.trim());
  const pitched = tokens.map((x) => tryParsePitch(x) !== undefined);
  if (pitched.every(Boolean)) {
    return { kind: "note", spec: { pitch: tokens.length === 1 ? tokens[0] : tokens, dur, ...(tie ? { tie: true } : {}) } };
  }
  if (pitched.some(Boolean)) throw new InputError(`${path}: "${s}" mixes pitches and percussion names.`);
  return { kind: "note", spec: { perc: tokens.length === 1 ? tokens[0] : tokens, dur, ...(tie ? { tie: true } : {}) } };
}

const NOTE_KEYS = ["pitch", "perc", "unpitched", "rest"];

export function parseEvent(raw: unknown, path: string): ParsedEvent {
  if (typeof raw === "string") return parseShorthand(raw, path);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new InputError(`${path}: event must be a shorthand string or an object`);
  const o = raw as Record<string, unknown>;
  if ("tuplet" in o) {
    const t = parseWith(TupletEvent, o, path);
    return { kind: "tuplet", head: t.tuplet, notes: t.notes };
  }
  if (NOTE_KEYS.some((k) => k in o)) return { kind: "note", spec: parseWith(NoteSpec, o, path) };
  if ("skip" in o) {
    const s = parseWith(SkipEvent, o, path);
    return { kind: "skip", dur: s.skip, staff: s.staff };
  }
  if ("clef" in o) {
    const c = parseWith(ClefEvent, o, path);
    return { kind: "clef", clef: c.clef, staff: c.staff };
  }
  if ("harmony" in o) {
    const h = parseWith(HarmonyEvent, o, path);
    return { kind: "harmony", spec: h.harmony, offset: h.offset };
  }
  if ("figuredBass" in o) return { kind: "figured-bass", spec: parseWith(FiguredBassEvent, o, path).figuredBass };
  if (DIRECTION_KEYS.some((k) => k in o)) return { kind: "direction", spec: parseWith(DirectionSpec, o, path) };
  if ("rawXml" in o) {
    const r = parseWith(RawEvent, o, path);
    return { kind: "raw", xml: r.rawXml, advance: r.advance };
  }
  if ("dur" in o) throw new InputError(`${path}: a note needs "pitch", "perc", "unpitched" or "rest" (got keys: ${Object.keys(o).join(", ")})`);
  throw new InputError(
    `${path}: unrecognized event (keys: ${Object.keys(o).join(", ")}). Events are notes {pitch|perc|unpitched|rest, dur}, tuplets {tuplet, notes}, directions {dynamics|wedge|tempo|words|...}, {harmony}, {figuredBass}, {clef}, {skip}, {rawXml}.`,
  );
}

// ---------------------------------------------------------------- time signatures

export function parseTime(input: string | { beats: number | string; beatType: number; symbol?: string; hidden?: boolean }): TimeInfo {
  let beats: number[];
  let beatType: number;
  let symbol: string | undefined;
  let hidden: boolean | undefined;
  let senza = false;
  if (typeof input === "string") {
    const s = input.trim();
    if (s === "C" || s.toLowerCase() === "common") {
      beats = [4];
      beatType = 4;
      symbol = "common";
    } else if (s === "C|" || s.toLowerCase() === "cut" || s === "¢") {
      beats = [2];
      beatType = 2;
      symbol = "cut";
    } else if (/^(none|senza[- ]misura|free)$/i.test(s)) {
      beats = [4];
      beatType = 4;
      senza = true;
    } else {
      const m = /^(\d+(?:\+\d+)*)\/(\d+)$/.exec(s.replace(/\s+/g, ""));
      if (!m) throw new InputError(`Invalid time signature "${input}". Examples: "4/4", "3/4", "6/8", "C", "C|", "3+2/8", "none".`);
      beats = m[1].split("+").map(Number);
      beatType = Number(m[2]);
    }
  } else {
    beats = typeof input.beats === "number" ? [input.beats] : input.beats.split("+").map(Number);
    beatType = input.beatType;
    symbol = input.symbol;
    hidden = input.hidden;
  }
  if (![1, 2, 4, 8, 16, 32, 64].includes(beatType)) throw new InputError(`Time signature beat type must be a power of two, got ${beatType}`);
  const unit = new Frac(4, beatType);
  const total = beats.reduce((a, b) => a + b, 0);
  const length = unit.mul(new Frac(total));

  const groups: Frac[] = [];
  let acc = Frac.ZERO;
  if (beats.length > 1) {
    for (const b of beats) {
      acc = acc.add(unit.mul(new Frac(b)));
      groups.push(acc);
    }
  } else {
    const groupLen = beatType >= 8 && total % 3 === 0 ? unit.mul(new Frac(3)) : unit;
    while (acc.lt(length)) {
      acc = acc.add(groupLen);
      groups.push(acc.gt(length) ? length : acc);
    }
  }
  const display = senza ? "senza misura" : symbol === "common" ? "C" : symbol === "cut" ? "C|" : `${beats.join("+")}/${beatType}`;
  return { beats, beatType, length, symbol, hidden, senza, beamGroups: groups, beatUnit: unit, display };
}
