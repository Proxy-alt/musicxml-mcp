import { z } from "zod";
import { Frac, lcm } from "../music/fraction.js";
import { beamCount, parseDuration, parseTiedDurations, type NoteType } from "../music/duration.js";
import {
  accidentalForAlter, ACCIDENTAL_VALUES, formatPitch, keyAlterations, parseKey, parsePitch, pitchToMidi, transposePitch,
  writtenInterval, type KeySig, type Pitch, type Step,
} from "../music/pitch.js";
import { findPercInstrument, getPreset, parseClef, type ClefDef, type InstrumentPreset, type PercInstrument } from "../music/instruments.js";
import { parseChordSymbol, parseFigures, parseFrameShape, parseRomanNumeral, type ParsedHarmony } from "../music/harmony.js";
import { DirectionSpec, type ChordMember, type GlobalMeasureSpec, type HarmonySpec, type KeySpec, type NoteSpec, type PartMeasureSpec } from "../model/schema.js";
import type { PartDoc, ScoreDoc } from "../model/score.js";
import { totalMeasures } from "../model/score.js";
import { InputError, parseEvent, parseTime, parseWith } from "./events.js";
import { endingProblems, jumpTimeOnly } from "./jumps.js";
import type {
  DirectionItem, GlobalIR, HarmonyItem, Head, Item, MeasureIR, NoteItem, ResolvedLyric, SpanMark, TimeInfo, TupletMark, VoiceIR, Warning,
} from "./ir.js";

// ---------------------------------------------------------------- part info

export interface PartInfo {
  doc: PartDoc;
  index: number;
  id: string;
  name: string;
  abbreviation?: string;
  hideName: boolean;
  staves: number;
  clefs: ClefDef[];
  transpose?: { diatonic: number; chromatic: number; octave: number; double?: boolean };
  program?: number;
  channel: number;
  volume?: number;
  pan?: number;
  sound?: string;
  percussion?: (PercInstrument & { id: string })[];
  tab?: { tuning: Pitch[]; frets: number; capo: number };
  staffLines?: number;
  range?: [number, number];
  hideKey: boolean;
  instrumentId: string;
  solo?: "solo" | number;
}

export function buildPartInfo(part: PartDoc, index: number, channel: number): PartInfo {
  let preset: InstrumentPreset | undefined;
  if (part.instrument) preset = getPreset(part.instrument);
  const clefSpecs = part.clefs ?? preset?.clefs ?? Array.from({ length: part.staves ?? 1 }, () => "treble");
  const staves = part.staves ?? clefSpecs.length;
  const clefs = Array.from({ length: staves }, (_, i) => parseClef(clefSpecs[i] ?? clefSpecs[clefSpecs.length - 1]));
  const t = part.transpose === null ? undefined : part.transpose ?? preset?.transpose;
  const percDefs = part.percussion ?? preset?.percussion;
  const isPerc = !!percDefs || clefs.some((c) => c.sign === "percussion");
  const tabTuning = part.tabTuning ?? preset?.tab?.tuning;
  const range = part.range ?? preset?.range;
  return {
    doc: part,
    index,
    id: part.id,
    name: part.name ?? preset?.name ?? `Part ${index + 1}`,
    abbreviation: part.abbreviation ?? preset?.abbreviation,
    hideName: !!part.hideName,
    staves,
    clefs,
    transpose: t && (t.diatonic || t.chromatic || t.octave) ? { diatonic: t.diatonic, chromatic: t.chromatic, octave: t.octave ?? 0, double: "double" in t ? (t.double as boolean | undefined) : undefined } : undefined,
    program: part.midiProgram ?? preset?.program,
    channel: part.midiChannel ?? (isPerc ? 10 : channel),
    volume: part.volume,
    pan: part.pan,
    sound: preset?.sound,
    percussion: percDefs?.map((p) => ({ ...p, name: p.name ?? p.key, id: `${part.id}-I${p.midi + 1}` })),
    tab: tabTuning ? { tuning: tabTuning.map(parsePitch), frets: preset?.tab?.frets ?? 24, capo: part.capo ?? 0 } : undefined,
    staffLines: part.staffLines ?? preset?.staffLines,
    range: range ? [pitchToMidi(parsePitch(range[0])), pitchToMidi(parsePitch(range[1]))] : undefined,
    hideKey: part.showKeySignature === false || (part.showKeySignature !== true && (!!preset?.noKeySignature || isPerc || clefs.every((c) => c.sign === "TAB"))),
    instrumentId: `${part.id}-I1`,
    solo: part.soloOrEnsemble,
  };
}

function uniquePercIds(info: PartInfo) {
  if (!info.percussion) return;
  const seen = new Map<string, number>();
  for (const p of info.percussion) {
    const n = seen.get(p.id) ?? 0;
    seen.set(p.id, n + 1);
    if (n > 0) p.id = `${p.id}-${n + 1}`;
  }
}

// ---------------------------------------------------------------- globals

function keyFromSpec(k: KeySpec): KeySig {
  if (typeof k === "object" && "steps" in k) {
    return {
      fifths: 0,
      hidden: k.hidden,
      steps: k.steps.map((s) => {
        const p = parsePitch(`${s}4`);
        return { step: p.step, alter: p.alter };
      }),
    };
  }
  const base = parseKey(k as string | number | { fifths: number; mode?: string });
  if (typeof k === "object" && "hidden" in k) base.hidden = k.hidden;
  return base;
}

export function resolveGlobals(doc: ScoreDoc, n: number): GlobalIR[] {
  const out: GlobalIR[] = [];
  let time: TimeInfo = parseTime("4/4");
  let key: KeySig = { fifths: 0, mode: "major" };
  let counter = 1;
  for (let i = 0; i < n; i++) {
    const spec = doc.global[String(i + 1)];
    let timeChanged = i === 0;
    let keyChanged = i === 0;
    if (spec?.time !== undefined) {
      time = parseTime(spec.time);
      timeChanged = true;
    }
    if (spec?.key !== undefined) {
      key = keyFromSpec(spec.key);
      keyChanged = true;
    }
    const implicit = !!spec?.pickup;
    let number: string;
    if (spec?.number) number = spec.number;
    else if (implicit && i === 0) number = "0";
    else if (implicit) number = String(Math.max(counter - 1, 0));
    else number = String(counter);
    if (!implicit) counter++;
    out.push({ index: i, number, implicit, time, timeChanged, key, keyChanged, spec, actualLength: time.length });
  }
  return out;
}

// ---------------------------------------------------------------- helpers

const PLACEHOLDER = new Frac(0);

function isAdvancing(it: Item): it is NoteItem | Extract<Item, { kind: "skip" }> | Extract<Item, { kind: "raw" }> {
  return it.kind === "note" || it.kind === "skip" || it.kind === "raw";
}

function itemDur(it: Item): Frac {
  if (it.kind === "note" || it.kind === "skip") return it.dur;
  if (it.kind === "raw") return it.advance;
  return Frac.ZERO;
}

function parseSignedDur(s: string): Frac {
  const neg = s.trim().startsWith("-");
  const body = neg ? s.trim().slice(1) : s.trim();
  if (/^-?\d+(\.\d+)?$/.test(s.trim()) && !/^(1|2|4|8|16|32|64|128|256|512|1024)$/.test(body)) {
    throw new InputError(`offset "${s}" must be a duration like "8", "q.", "-16"`);
  }
  const total = parseTiedDurations(body).reduce((a, d) => a.add(d.quarters), Frac.ZERO);
  return neg ? new Frac(-total.n, total.d) : total;
}

export function beatToOffset(beat: number, time: TimeInfo): Frac {
  return Frac.fromNumber(beat - 1).mul(time.beatUnit);
}

function beatLabel(onset: Frac, time: TimeInfo): string {
  const b = onset.div(time.beatUnit).toNumber() + 1;
  return Number.isInteger(b) ? `beat ${b}` : `beat ${Math.round(b * 1000) / 1000}`;
}

function defaultNormal(actual: number): number {
  if (actual === 2) return 3;
  if (actual === 4) return 3;
  let p = 1;
  while (p * 2 < actual) p *= 2;
  return p;
}

function parseTupletHead(h: unknown, path: string): TupletMark & { normalType?: NoteType } {
  if (typeof h === "number") return { type: "start", number: 1, actual: h, normal: defaultNormal(h) };
  if (typeof h === "string") {
    const m = /^(\d+)(?::(\d+))?$/.exec(h.trim());
    if (!m) throw new InputError(`${path}.tuplet: use "3:2", "5:4", "3", or {actual, normal}`);
    const actual = Number(m[1]);
    return { type: "start", number: 1, actual, normal: m[2] ? Number(m[2]) : defaultNormal(actual) };
  }
  const o = h as { actual: number; normal: number; normalType?: string; bracket?: boolean; showNumber?: string; showType?: string; placement?: string };
  const nt = o.normalType ? parseDuration(o.normalType) : undefined;
  return {
    type: "start",
    number: 1,
    actual: o.actual,
    normal: o.normal,
    normalType: nt?.type,
    normalDots: nt?.dots,
    bracket: o.bracket,
    showNumber: o.showNumber,
    showType: o.showType,
    placement: o.placement,
  };
}

export function parseHarmonySpec(spec: HarmonySpec, path: string): { harmony: ParsedHarmony; frame?: HarmonyItem["frame"]; options: HarmonyItem["options"] } {
  try {
    if (typeof spec === "string") return { harmony: parseChordSymbol(spec), options: {} };
    let h: ParsedHarmony;
    if (spec.symbol) h = parseChordSymbol(spec.symbol);
    else if (spec.numeral) h = parseRomanNumeral(spec.numeral);
    else if (spec.root || spec.kind) {
      const root = spec.root ? parsePitch(`${spec.root}4`) : undefined;
      h = { root: root ? { step: root.step, alter: root.alter } : undefined, kind: (spec.kind ?? "major") as ParsedHarmony["kind"], degrees: [] };
    } else if (spec.function) {
      h = { kind: (spec.kind ?? "none") as ParsedHarmony["kind"], degrees: [] };
    } else throw new Error(`harmony object needs "symbol", "numeral", "root" or "function"`);
    if (spec.kind) h.kind = spec.kind as ParsedHarmony["kind"];
    if (spec.kindText !== undefined) h.kindText = spec.kindText;
    if (spec.bass) {
      const b = parsePitch(`${spec.bass}4`);
      h.bass = { step: b.step, alter: b.alter };
    }
    if (spec.inversion !== undefined) h.inversion = spec.inversion;
    if (spec.degrees) h.degrees = spec.degrees.map((d) => ({ value: d.value, alter: d.alter ?? 0, type: d.type }));
    const frame = spec.frame ? (typeof spec.frame === "string" ? parseFrameShape(spec.frame, spec.fingers) : spec.frame) : undefined;
    return {
      harmony: h,
      frame,
      options: {
        type: spec.type,
        placement: spec.placement,
        parentheses: spec.parentheses,
        hidden: spec.hidden,
        key: spec.key !== undefined ? keyFromSpec(spec.key) : undefined,
        function: spec.function,
      },
    };
  } catch (e) {
    throw new InputError(`${path}: ${(e as Error).message}`);
  }
}

// ---------------------------------------------------------------- compile context

export interface ResolvedScore {
  doc: ScoreDoc;
  globals: GlobalIR[];
  parts: { info: PartInfo; measures: MeasureIR[]; divisions: number }[];
  warnings: Warning[];
}

interface VoiceCtx {
  info: PartInfo;
  voice: number;
  staff: number;
  g: GlobalIR;
  interval?: { diatonic: number; chromatic: number };
  concertPitch: boolean;
  path: string;
  where: string;
  warnings: Warning[];
}

let tupletCounter = 0;

function stripForPiece(spec: NoteSpec, first: boolean, last: boolean): NoteSpec {
  if (first && last) return spec;
  const slurs = spec.slur === undefined ? [] : Array.isArray(spec.slur) ? spec.slur : [spec.slur];
  const slurType = (s: (typeof slurs)[number]) => (typeof s === "string" ? s : s.type);
  const lineType = (l: NoteSpec["glissando"]) => (l === undefined ? undefined : typeof l === "string" ? l : l.type);
  const out: NoteSpec = { pitch: spec.pitch, perc: spec.perc, unpitched: spec.unpitched, rest: spec.rest, restPosition: spec.restPosition, staff: spec.staff, stem: spec.stem, notehead: spec.notehead, color: spec.color, size: spec.size, hidden: spec.hidden, cue: spec.cue, instrument: spec.instrument, velocity: spec.velocity };
  if (first) {
    Object.assign(out, { accidental: spec.accidental, articulations: spec.articulations, ornaments: spec.ornaments, technical: spec.technical, fingering: spec.fingering, string: spec.string, fret: spec.fret, tremolo: spec.tremolo, arpeggiate: spec.arpeggiate, lyric: spec.lyric, beams: spec.beams, rawNotations: spec.rawNotations });
    const starts = slurs.filter((s) => slurType(s) === "start");
    if (starts.length) out.slur = starts;
    if (lineType(spec.glissando) === "start") out.glissando = spec.glissando;
    if (lineType(spec.slide) === "start") out.slide = spec.slide;
    if (lineType(spec.hammerOn) === "start") out.hammerOn = spec.hammerOn;
    if (lineType(spec.pullOff) === "start") out.pullOff = spec.pullOff;
    if (spec.trillLine === "start") out.trillLine = "start";
  }
  if (last) {
    Object.assign(out, { fermata: spec.fermata, tie: spec.tie });
    const ends = slurs.filter((s) => slurType(s) !== "start");
    if (ends.length) out.slur = ends;
    if (lineType(spec.glissando) === "stop") out.glissando = spec.glissando;
    if (lineType(spec.slide) === "stop") out.slide = spec.slide;
    if (lineType(spec.hammerOn) === "stop") out.hammerOn = spec.hammerOn;
    if (lineType(spec.pullOff) === "stop") out.pullOff = spec.pullOff;
    if (spec.trillLine === "stop") out.trillLine = "stop";
  }
  return out;
}

function tieFlags(t: NoteSpec["tie"], h: Head) {
  if (t === undefined || t === false) return;
  if (t === true || t === "start") h.tieStart = true;
  else if (t === "stop") {
    h.tieStop = true;
    h.tieExplicitStop = true;
  } else if (t === "continue") {
    h.tieStart = true;
    h.tieStop = true;
    h.tieExplicitStop = true;
  } else if (t === "let-ring") h.letRing = true;
}

function accidentalFlags(a: NoteSpec["accidental"], h: Head, path: string) {
  if (a === undefined) return;
  const type = typeof a === "string" ? a : a.type;
  const extra: { cautionary?: boolean; editorial?: boolean; parentheses?: boolean; bracket?: boolean; size?: string; smufl?: string } = typeof a === "string" ? {} : a;
  const modes: Record<string, Head["accidentalMode"]> = { none: "none", hide: "none", cautionary: "cautionary", courtesy: "cautionary", editorial: "editorial", show: "force", force: "force", auto: "auto" };
  if (modes[type]) {
    h.accidentalMode = modes[type];
    if (typeof a === "object") h.accidental = { value: "", cautionary: a.cautionary, editorial: a.editorial, parentheses: a.parentheses, bracket: a.bracket, size: a.size, smufl: a.smufl };
    return;
  }
  if (!(ACCIDENTAL_VALUES as readonly string[]).includes(type)) {
    throw new InputError(`${path}.accidental: "${type}" is not a MusicXML accidental. Use one of: ${ACCIDENTAL_VALUES.join(", ")}; or "none", "cautionary", "editorial", "show".`);
  }
  h.accidentalMode = "explicit";
  h.accidental = { value: type, cautionary: extra.cautionary, editorial: extra.editorial, parentheses: extra.parentheses, bracket: extra.bracket, size: extra.size, smufl: extra.smufl };
}

function noteheadOf(n: NoteSpec["notehead"]): Head["notehead"] {
  if (n === undefined) return undefined;
  return typeof n === "string" ? { type: n } : n;
}

function buildHeads(spec: NoteSpec, vc: VoiceCtx, path: string): Head[] {
  const kinds = ["pitch", "perc", "unpitched", "rest"].filter((k) => (spec as Record<string, unknown>)[k] !== undefined && (spec as Record<string, unknown>)[k] !== false);
  if (kinds.length > 1) throw new InputError(`${path}: a note can have only one of pitch/perc/unpitched/rest (got ${kinds.join(", ")})`);
  if (spec.rest) {
    const h: Head = { kind: "rest", measureRest: spec.rest === "measure" };
    if (spec.restPosition) h.display = parsePitch(spec.restPosition);
    return [h];
  }
  if (spec.pitch !== undefined) {
    const members: ChordMember[] = (Array.isArray(spec.pitch) ? spec.pitch : [spec.pitch]).map((m) => (typeof m === "string" ? { pitch: m } : m));
    const single = members.length === 1;
    return members.map((m, i) => {
      const p = parsePitchAt(m.pitch, `${path}.pitch${single ? "" : `[${i}]`}`);
      let written = p;
      let sounding = pitchToMidi(p);
      const t = vc.info.transpose;
      if (t) {
        if (vc.concertPitch && vc.interval) written = transposePitch(p, vc.interval.diatonic - 7 * t.octave, vc.interval.chromatic - 12 * t.octave);
        if (!vc.concertPitch) sounding = pitchToMidi(transposePitch(p, t.diatonic + 7 * t.octave, t.chromatic + 12 * t.octave));
      }
      const h: Head = { kind: "pitch", pitch: written, concert: p, soundingMidi: sounding, member: m, notehead: noteheadOf(m.notehead ?? spec.notehead) };
      tieFlags(m.tie ?? spec.tie, h);
      accidentalFlags(m.accidental ?? (single ? spec.accidental : undefined), h, path);
      h.string = m.string ?? (single ? spec.string : undefined);
      h.fret = m.fret ?? (single ? spec.fret : undefined);
      return h;
    });
  }
  if (spec.perc !== undefined) {
    const names = Array.isArray(spec.perc) ? spec.perc : [spec.perc];
    const map = vc.info.percussion;
    if (!map) throw new InputError(`${path}.perc: part "${vc.info.id}" has no percussion map. Use a percussion instrument (drumset, percussion, snare_drum, ...) or define part.percussion.`);
    return names.map((n) => {
      const def = findPercInstrument(map, n);
      if (!def) throw new InputError(`${path}.perc: "${n}" not in ${vc.info.id}'s percussion map. Available: ${map.map((p) => p.key).join(", ")}`);
      const h: Head = { kind: "unpitched", display: parsePitch(def.display), instrumentId: (def as PercInstrument & { id: string }).id, notehead: noteheadOf(spec.notehead) ?? (def.notehead ? { type: def.notehead } : undefined) };
      tieFlags(spec.tie, h);
      return h;
    });
  }
  if (spec.unpitched !== undefined) {
    const list = Array.isArray(spec.unpitched) ? spec.unpitched : [spec.unpitched];
    let instrumentId: string | undefined;
    if (spec.instrument && vc.info.percussion) {
      const def = findPercInstrument(vc.info.percussion, spec.instrument);
      if (!def) throw new InputError(`${path}.instrument: "${spec.instrument}" not in percussion map`);
      instrumentId = (def as PercInstrument & { id: string }).id;
    }
    return list.map((d, i) => {
      const h: Head = { kind: "unpitched", display: parsePitchAt(d, `${path}.unpitched[${i}]`), instrumentId, notehead: noteheadOf(spec.notehead) };
      tieFlags(spec.tie, h);
      return h;
    });
  }
  throw new InputError(`${path}: note needs pitch, perc, unpitched or rest`);
}

function parsePitchAt(s: string, path: string): Pitch {
  try {
    return parsePitch(s);
  } catch (e) {
    throw new InputError(`${path}: ${(e as Error).message}`);
  }
}

function durAt(s: string, path: string) {
  try {
    return parseTiedDurations(s);
  } catch (e) {
    throw new InputError(`${path}.dur: ${(e as Error).message}`);
  }
}

function expandVoice(events: unknown[], vc: VoiceCtx): { items: Item[]; end: Frac } {
  const items: Item[] = [];
  let cursor = Frac.ZERO;

  const pushDirection = (spec: DirectionSpec, at: Frac) => {
    items.push({ kind: "direction", onset: at, offset: spec.offset ? parseSignedDur(spec.offset) : undefined, spec, voice: vc.voice, staff: spec.staff ?? vc.staff, numbers: {} });
  };

  const pushNote = (spec: NoteSpec, scale: Frac, stack: (TupletMark & { id: number })[], path: string) => {
    for (const d of spec.dir === undefined ? [] : Array.isArray(spec.dir) ? spec.dir : [spec.dir]) pushDirection(d, cursor);
    if (spec.harmony !== undefined) {
      const h = parseHarmonySpec(spec.harmony, `${path}.harmony`);
      items.push({ kind: "harmony", onset: cursor, ...h, staff: spec.staff ?? vc.staff });
    }
    const heads = buildHeads(spec, vc, path);
    const staff = spec.staff ?? vc.staff;
    if (spec.staff && spec.staff > vc.info.staves) throw new InputError(`${path}.staff: part ${vc.info.id} has ${vc.info.staves} staff/staves`);
    const timeMod = stack.length
      ? {
          actual: stack.reduce((a, t) => a * t.actual, 1),
          normal: stack.reduce((a, t) => a * t.normal, 1),
          normalType: stack.length === 1 ? stack[0].normalType : undefined,
          normalDots: stack.length === 1 ? stack[0].normalDots : undefined,
        }
      : undefined;
    const base = { kind: "note" as const, tuplets: [], slurs: [], lyrics: [], lyricExtendStops: [], voice: vc.voice, staff, tupletIds: stack.map((t) => t.id) };

    if (spec.rest === "measure") {
      if (stack.length) throw new InputError(`${path}: whole-measure rest cannot be inside a tuplet`);
      items.push({ ...base, onset: cursor, dur: PLACEHOLDER, measureRestPending: true, dots: 0, heads, spec });
      cursor = cursor.add(vc.g.time.length);
      return;
    }
    if (spec.grace) {
      const d = durAt(spec.dur ?? "8", path);
      if (d.length > 1) throw new InputError(`${path}.dur: grace notes take a single duration`);
      const slash = spec.grace === true || spec.grace === "slash" || spec.grace === "acciaccatura";
      items.push({ ...base, onset: cursor, dur: Frac.ZERO, type: d[0].type, dots: d[0].dots, heads, grace: { slash }, spec });
      return;
    }
    if (!spec.dur) throw new InputError(`${path}: missing "dur" (e.g. "q", "8.", "h+8")`);
    const pieces = durAt(spec.dur, path);
    pieces.forEach((d, k) => {
      const first = k === 0;
      const last = k === pieces.length - 1;
      const pieceSpec = stripForPiece(spec, first, last);
      const pieceHeads: Head[] = heads.map((h) => {
        const c: Head = { ...h };
        if (!first) {
          delete c.accidentalMode;
          delete c.accidental;
          if (c.tieExplicitStop) {
            c.tieStop = false;
            c.tieExplicitStop = false;
          }
        }
        if (!last) {
          c.tieStart = c.kind !== "rest";
          c.letRing = false;
        }
        if (!first && c.kind !== "rest") c.tieStop = false;
        return c;
      });
      const dur = d.quarters.mul(scale);
      items.push({ ...base, tuplets: [], slurs: [], lyrics: [], lyricExtendStops: [], onset: cursor, dur, type: d.type, dots: d.dots, timeMod, heads: pieceHeads, cue: spec.cue, spec: pieceSpec });
      cursor = cursor.add(dur);
    });
    if (spec.figuredBass !== undefined) {
      const fb = spec.figuredBass;
      const figs = typeof fb === "string" ? fb : fb.figures;
      const noteStart = items.length - pieces.length;
      const onset = (items[noteStart] as NoteItem).onset;
      const total = pieces.reduce((a, d) => a.add(d.quarters.mul(scale)), Frac.ZERO);
      items.splice(noteStart, 0, {
        kind: "figured-bass",
        onset,
        figures: figuresAt(figs, `${path}.figuredBass`),
        dur: typeof fb === "object" && fb.dur ? durAt(fb.dur, `${path}.figuredBass`).reduce((a, d) => a.add(d.quarters), Frac.ZERO) : total,
        parentheses: typeof fb === "object" ? fb.parentheses : undefined,
        placement: typeof fb === "object" ? fb.placement : undefined,
      });
    }
  };

  const walk = (list: unknown[], scale: Frac, stack: (TupletMark & { id: number })[], path: string) => {
    list.forEach((raw, i) => {
      const p = `${path}[${i}]`;
      const ev = parseEvent(raw, p);
      switch (ev.kind) {
        case "note":
          pushNote(ev.spec, scale, stack, p);
          break;
        case "tuplet": {
          const head = parseTupletHead(ev.head, p);
          const id = ++tupletCounter;
          const mark = { ...head, id, number: stack.length + 1 };
          const start = items.length;
          walk(ev.notes, scale.mul(new Frac(head.normal, head.actual)), [...stack, mark], `${p}.notes`);
          const notes = items.slice(start).filter((it): it is NoteItem => it.kind === "note" && !it.grace);
          if (!notes.length) throw new InputError(`${p}: tuplet contains no notes`);
          const common = { number: mark.number, bracket: head.bracket, showNumber: head.showNumber, showType: head.showType, placement: head.placement, actual: head.actual, normal: head.normal, normalType: head.normalType ?? notes[0].type, normalDots: head.normalType ? head.normalDots : notes[0].dots };
          notes[0].tuplets.push({ type: "start", ...common });
          notes[notes.length - 1].tuplets.push({ type: "stop", ...common });
          break;
        }
        case "direction":
          pushDirection(ev.spec, cursor);
          break;
        case "harmony": {
          const h = parseHarmonySpec(ev.spec, `${p}.harmony`);
          items.push({ kind: "harmony", onset: cursor, offset: ev.offset ? parseSignedDur(ev.offset) : undefined, ...h, staff: (typeof ev.spec === "object" && ev.spec.staff) || vc.staff });
          break;
        }
        case "figured-bass": {
          const fb = ev.spec;
          items.push({
            kind: "figured-bass",
            onset: cursor,
            figures: figuresAt(typeof fb === "string" ? fb : fb.figures, `${p}.figuredBass`),
            dur: typeof fb === "object" && fb.dur ? durAt(fb.dur, p).reduce((a, d) => a.add(d.quarters), Frac.ZERO).mul(scale) : undefined,
            parentheses: typeof fb === "object" ? fb.parentheses : undefined,
            placement: typeof fb === "object" ? fb.placement : undefined,
          });
          break;
        }
        case "clef": {
          let clef: ClefDef;
          try {
            clef = parseClef(ev.clef);
          } catch (e) {
            throw new InputError(`${p}.clef: ${(e as Error).message}`);
          }
          items.push({ kind: "clef", onset: cursor, clef, staff: ev.staff ?? vc.staff });
          break;
        }
        case "skip": {
          const dur = durAt(ev.dur, p).reduce((a, d) => a.add(d.quarters), Frac.ZERO).mul(scale);
          items.push({ kind: "skip", onset: cursor, dur, voice: vc.voice, staff: ev.staff ?? vc.staff });
          cursor = cursor.add(dur);
          break;
        }
        case "raw": {
          const adv = ev.advance ? durAt(ev.advance, p).reduce((a, d) => a.add(d.quarters), Frac.ZERO).mul(scale) : Frac.ZERO;
          items.push({ kind: "raw", onset: cursor, xml: ev.xml, advance: adv });
          cursor = cursor.add(adv);
          break;
        }
      }
    });
  };

  walk(events, new Frac(1), [], vc.path);
  return { items, end: cursor };
}

function figuresAt(s: string, path: string) {
  try {
    return parseFigures(s);
  } catch (e) {
    throw new InputError(`${path}: ${(e as Error).message}`);
  }
}

/** Inserts a non-advancing item into a voice stream at time t, using an offset when t falls inside a note. */
function insertAt(voice: VoiceIR, item: DirectionItem | HarmonyItem, t: Frac) {
  let idx = voice.items.length;
  let pos = voice.end;
  for (let i = 0; i < voice.items.length; i++) {
    const it = voice.items[i];
    if (!isAdvancing(it)) continue;
    const end = it.onset.add(it.kind === "note" && it.measureRestPending ? voice.end : itemDur(it));
    if (!it.onset.lt(t) || t.lt(end)) {
      idx = i;
      pos = it.onset;
      break;
    }
  }
  const off = t.sub(pos);
  item.onset = t;
  const extra = item.offset ?? Frac.ZERO;
  const total = off.add(extra);
  item.offset = total.isZero() ? undefined : total;
  voice.items.splice(idx, 0, item);
}

// ---------------------------------------------------------------- per-part resolution

function resolvePart(doc: ScoreDoc, info: PartInfo, globals: GlobalIR[], warnings: Warning[]): MeasureIR[] {
  const jumpTimes = info.index === 0 ? jumpTimeOnly(globals.map((g) => g.spec)) : new Map<number, string>();
  if (info.index === 0) for (const p of endingProblems(globals.map((g) => g.spec))) warnings.push({ level: "warning", where: `m.${p.measure}`, message: p.message });
  const concertPitch = doc.settings.concertPitch !== false;
  const out: MeasureIR[] = [];
  let partKeyOverride: KeySig | undefined;
  const currentClefs = [...info.clefs];

  for (let mi = 0; mi < globals.length; mi++) {
    const g = globals[mi];
    const spec: PartMeasureSpec = info.doc.measures[mi] ?? {};
    const mpath = `parts[${info.id}].measures[${mi + 1}]`;
    const where = `m.${mi + 1} (${info.id})`;

    if (g.keyChanged && mi > 0) partKeyOverride = undefined;
    if (spec.key !== undefined) partKeyOverride = keyFromSpec(spec.key);
    const concertKey = partKeyOverride ?? g.key;
    let interval: { diatonic: number; chromatic: number } | undefined;
    let writtenKey: KeySig = concertKey;
    if (info.transpose && !concertKey.steps) {
      const t = info.transpose;
      const wi = writtenInterval(concertKey.fifths, -t.diatonic, -t.chromatic);
      interval = { diatonic: wi.diatonic, chromatic: wi.chromatic };
      writtenKey = { ...concertKey, fifths: t.diatonic || t.chromatic ? wi.fifths : concertKey.fifths };
    } else if (info.transpose) {
      interval = { diatonic: -info.transpose.diatonic, chromatic: -info.transpose.chromatic };
    }
    if (info.hideKey) writtenKey = { fifths: 0, mode: concertKey.mode === "none" ? "none" : undefined, hidden: true };
    const prevKey = out[mi - 1]?.writtenKey;
    // A mode change with the same signature (e minor -> G major) is not re-printed.
    const keyChanged = mi === 0 || !prevKey || prevKey.fifths !== writtenKey.fifths || JSON.stringify(prevKey.steps) !== JSON.stringify(writtenKey.steps) || prevKey.hidden !== writtenKey.hidden;

    // Clefs at measure start
    const clefChanges = new Map<number, ClefDef>();
    if (mi === 0) info.clefs.forEach((c, i) => clefChanges.set(i + 1, c));
    if (spec.clef !== undefined) {
      const entries: [number, unknown][] =
        typeof spec.clef === "object" && !("sign" in spec.clef) ? Object.entries(spec.clef).map(([k, v]) => [Number(k), v]) : [[1, spec.clef]];
      for (const [s, c] of entries) {
        if (!Number.isInteger(s) || s < 1 || s > info.staves) throw new InputError(`${mpath}.clef: invalid staff ${s}`);
        let def: ClefDef;
        try {
          def = parseClef(c as string);
        } catch (e) {
          throw new InputError(`${mpath}.clef: ${(e as Error).message}`);
        }
        if (mi === 0 || JSON.stringify(currentClefs[s - 1]) !== JSON.stringify(def)) clefChanges.set(s, def);
        currentClefs[s - 1] = def;
      }
    }

    // Voices
    const voiceSpecs: { voice?: number; staff: number; events: unknown[]; path: string }[] = [];
    if (spec.notes) voiceSpecs.push({ staff: 1, events: spec.notes, path: `${mpath}.notes` });
    (spec.voices ?? []).forEach((v, i) => voiceSpecs.push({ voice: v.voice, staff: v.staff ?? 1, events: v.events, path: `${mpath}.voices[${i}].events` }));
    const used = new Set<number>();
    const perStaffCount = new Map<number, number>();
    for (const v of voiceSpecs) if (v.voice) used.add(v.voice);
    const voices: VoiceIR[] = [];
    for (const v of voiceSpecs) {
      if (v.staff > info.staves) throw new InputError(`${v.path}: staff ${v.staff} does not exist (part ${info.id} has ${info.staves})`);
      let num = v.voice;
      if (!num) {
        const k = perStaffCount.get(v.staff) ?? 0;
        num = (v.staff - 1) * 4 + k + 1;
        while (used.has(num)) num++;
        perStaffCount.set(v.staff, k + 1);
        used.add(num);
      } else if (voices.some((x) => x.voice === num)) throw new InputError(`${v.path}: voice ${num} used twice in this measure`);
      const { items, end } = expandVoice(v.events, { info, voice: num, staff: v.staff, g, interval, concertPitch, path: v.path, where, warnings });
      voices.push({ voice: num, staff: v.staff, items, end });
    }
    for (let s = 1; s <= info.staves; s++) {
      if (!voices.some((v) => v.staff === s && v.items.some((it) => it.kind === "note" || it.kind === "skip"))) {
        let num = (s - 1) * 4 + 1;
        while (voices.some((v) => v.voice === num)) num++;
        const existing = voices.find((v) => v.staff === s);
        const rest: NoteItem = { kind: "note", onset: Frac.ZERO, dur: PLACEHOLDER, measureRestPending: true, dots: 0, tuplets: [], slurs: [], lyrics: [], lyricExtendStops: [], heads: [{ kind: "rest", measureRest: true }], voice: existing?.voice ?? num, staff: s, spec: { rest: "measure" }, tupletIds: [] };
        if (existing) {
          existing.items.push(rest);
          existing.end = g.time.length;
        } else voices.push({ voice: num, staff: s, items: [rest], end: g.time.length });
      }
    }
    voices.sort((a, b) => a.staff - b.staff || a.voice - b.voice);
    const midClefs = voices.flatMap((v) => v.items.filter((it) => it.kind === "clef")).sort((a, b) => a.onset.cmp(b.onset));
    for (const c of midClefs) if (c.kind === "clef") currentClefs[c.staff - 1] = c.clef;
    for (const v of voices) {
      const mr = v.items.filter((it) => it.kind === "note" && it.measureRestPending);
      if (mr.length && v.items.some((it) => (it.kind === "note" && !it.measureRestPending) || it.kind === "skip")) {
        throw new InputError(`${mpath}: voice ${v.voice} mixes a whole-measure rest ("R") with other notes`);
      }
    }

    const firstVoiceOn = (staff: number) => voices.find((v) => v.staff === staff) ?? voices[0];

    // Measure-level positioned directions and chords
    (spec.directions ?? []).forEach((d, i) => {
      const p = `${mpath}.directions[${i}]`;
      const withBeat = parseWith(DirectionSpec.extend({ beat: z.number().positive().optional() }), d, p);
      const { beat, ...dir } = withBeat;
      const t = beat ? beatToOffset(beat, g.time) : Frac.ZERO;
      const voice = firstVoiceOn(dir.staff ?? 1);
      insertAt(voice, { kind: "direction", onset: t, offset: dir.offset ? parseSignedDur(dir.offset) : undefined, spec: dir, voice: voice.voice, staff: dir.staff ?? voice.staff, numbers: {} }, t);
    });
    if (spec.chords?.length) {
      const totalBeats = g.time.beats.reduce((a, b) => a + b, 0);
      const plain = spec.chords.filter((c) => typeof c === "string");
      if (plain.length && plain.length !== spec.chords.length) throw new InputError(`${mpath}.chords: use either all strings or all {beat, chord} objects`);
      if (plain.length && totalBeats % plain.length !== 0) {
        throw new InputError(`${mpath}.chords: ${plain.length} chords can't be spread evenly over ${totalBeats} beats; use [{beat, chord}] objects`);
      }
      spec.chords.forEach((c, i) => {
        const p = `${mpath}.chords[${i}]`;
        const beat = typeof c === "string" ? 1 + i * (totalBeats / spec.chords!.length) : c.beat;
        const h = parseHarmonySpec(typeof c === "string" ? c : c.chord, p);
        const t = beatToOffset(beat, g.time);
        const staff = typeof c === "object" && typeof c.chord === "object" && c.chord.staff ? c.chord.staff : 1;
        insertAt(firstVoiceOn(staff), { kind: "harmony", onset: t, ...h, staff }, t);
      });
    }

    // Score-wide marks go in the top part
    if (info.index === 0 && g.spec) {
      const gs = g.spec;
      const v = firstVoiceOn(1);
      const at0: DirectionSpec[] = [];
      if (gs.rehearsal) at0.push({ rehearsal: gs.rehearsal });
      if (gs.segno) at0.push({ segno: true });
      if (gs.coda) at0.push({ coda: true });
      if (gs.tempo !== undefined) at0.push({ tempo: gs.tempo });
      if (gs.words) at0.push({ words: gs.words, placement: "above" });
      for (const d of at0) insertAt(v, { kind: "direction", onset: Frac.ZERO, spec: d, voice: v.voice, staff: 1, numbers: {} }, Frac.ZERO);
      if (gs.jump) {
        const d: DirectionItem = { kind: "direction", onset: v.end, spec: { jump: gs.jump, placement: "above", justify: "right", ...(jumpTimes.has(mi) ? { sound: { timeOnly: jumpTimes.get(mi) } } : {}) }, voice: v.voice, staff: 1, numbers: {} };
        v.items.push(d);
      }
    }

    out.push({ index: mi, voices, clefChanges, writtenKey, keyChanged, staffLines: spec.staffLines, slashes: spec.slashes === "rhythm" ? "rhythm" : spec.slashes ? "beat" : false, measureRepeat: !!spec.measureRepeat, rawXml: spec.rawXml });
  }
  return out;
}

// ---------------------------------------------------------------- post passes

function* noteItems(m: MeasureIR): Generator<NoteItem> {
  for (const v of m.voices) for (const it of v.items) if (it.kind === "note") yield it;
}

function locate(info: PartInfo, g: GlobalIR, it: { onset: Frac; voice?: number }) {
  return `m.${g.index + 1} ${info.id}${it.voice ? ` voice ${it.voice}` : ""} ${beatLabel(it.onset, g.time)}`;
}

function headLabel(h: Head): string {
  if (h.kind === "pitch" && h.pitch) return formatPitch(h.concert ?? h.pitch);
  if (h.kind === "unpitched" && h.display) return `unpitched ${formatPitch(h.display)}`;
  return "rest";
}

function resolveTies(info: PartInfo, measures: MeasureIR[], globals: GlobalIR[], warnings: Warning[]) {
  const byVoice = new Map<number, { item: NoteItem; mi: number }[]>();
  for (const m of measures)
    for (const it of noteItems(m)) {
      if (it.grace) continue;
      const list = byVoice.get(it.voice) ?? [];
      list.push({ item: it, mi: m.index });
      byVoice.set(it.voice, list);
    }
  const matched = new Set<Head>();
  for (const list of byVoice.values()) {
    list.forEach(({ item, mi }, i) => {
      for (const h of item.heads) {
        if (!h.tieStart) continue;
        const next = list[i + 1];
        const match = next?.item.heads.find(
          (n) =>
            !matched.has(n) &&
            (!n.tieStop || n.tieExplicitStop) &&
            n.kind === h.kind &&
            (h.kind === "pitch" ? n.soundingMidi === h.soundingMidi : h.kind === "unpitched" ? n.display && h.display && formatPitch(n.display) === formatPitch(h.display) && n.instrumentId === h.instrumentId : false),
        );
        if (match) {
          matched.add(match);
          match.tieStop = true;
          match.tieFromMeasure = mi;
        } else {
          h.tieStart = false;
          warnings.push({ level: "warning", where: locate(info, globals[mi], item), message: `tie from ${headLabel(h)} has no matching note right after it in the same voice; tie removed` });
        }
      }
    });
  }
}

function slurList(spec: NoteSpec) {
  const raw = spec.slur === undefined ? [] : Array.isArray(spec.slur) ? spec.slur : [spec.slur];
  return raw.map((s) => (typeof s === "string" ? { type: s } : s)) as { type: string; number?: number; placement?: string; orientation?: string; lineType?: string; color?: string }[];
}

function lineOf(l: NoteSpec["glissando"]) {
  if (l === undefined) return undefined;
  return typeof l === "string" ? { type: l } : l;
}

function resolveSpanners(info: PartInfo, measures: MeasureIR[], globals: GlobalIR[], warnings: Warning[]) {
  const slurOpen = new Map<number, SpanMark[]>();
  const usedSlur = new Set<number>();
  const perVoiceLines = new Map<string, SpanMark[]>();
  const dirOpen = new Map<string, { number: number; size?: number; staff: number }[]>();
  const dirUsed = new Map<string, Set<number>>();
  const alloc = (used: Set<number>, exclude: Set<number> = new Set()) => {
    for (let n = 1; n <= 16; n++) if (!used.has(n) && !exclude.has(n)) return n;
    return 1;
  };

  for (const m of measures) {
    const g = globals[m.index];
    for (const v of m.voices) {
      for (const it of v.items) {
        if (it.kind === "note") {
          const open = slurOpen.get(it.voice) ?? [];
          const freed = new Set<number>();
          const slurs = slurList(it.spec);
          for (const s of slurs.filter((x) => x.type !== "start")) {
            let mark: SpanMark | undefined;
            if (s.number) {
              const i = open.findIndex((o) => o.number === s.number);
              mark = i >= 0 ? open.splice(i, 1)[0] : undefined;
            } else mark = open.pop();
            if (!mark) {
              warnings.push({ level: "warning", where: locate(info, g, it), message: `slur ${s.type} without an open slur in this voice; ignored` });
              continue;
            }
            if (s.type === "continue") {
              open.push(mark);
              it.slurs.push({ ...mark, type: "continue" });
            } else {
              usedSlur.delete(mark.number);
              freed.add(mark.number);
              it.slurs.push({ type: "stop", number: mark.number });
            }
          }
          for (const s of slurs.filter((x) => x.type === "start")) {
            const number = s.number ?? alloc(usedSlur, freed);
            usedSlur.add(number);
            const mark: SpanMark = { type: "start", number, placement: s.placement, orientation: s.orientation, lineType: s.lineType, color: s.color };
            open.push(mark);
            it.slurs.push(mark);
          }
          slurOpen.set(it.voice, open);

          const lines: [keyof NoteItem & ("glissando" | "slide" | "hammerOn" | "pullOff"), ReturnType<typeof lineOf>][] = [
            ["glissando", lineOf(it.spec.glissando)],
            ["slide", lineOf(it.spec.slide)],
            ["hammerOn", lineOf(it.spec.hammerOn)],
            ["pullOff", lineOf(it.spec.pullOff)],
          ];
          for (const [k, l] of lines) {
            if (!l) continue;
            const key = `${k}:${it.voice}`;
            const stack = perVoiceLines.get(key) ?? [];
            if (l.type === "start") {
              const number = l.number ?? alloc(new Set(stack.map((s) => s.number)));
              const mark = { type: "start", number, text: l.text, lineType: l.lineType };
              stack.push(mark);
              it[k] = mark;
            } else {
              const mark = stack.shift();
              if (!mark) warnings.push({ level: "warning", where: locate(info, g, it), message: `${k} stop without a start in this voice` });
              it[k] = { type: "stop", number: mark?.number ?? 1, text: l.text, lineType: mark?.lineType };
            }
            perVoiceLines.set(key, stack);
          }
          if (it.spec.trillLine) {
            const key = `wavy:${it.voice}`;
            const stack = perVoiceLines.get(key) ?? [];
            if (it.spec.trillLine === "start") {
              const mark = { type: "start", number: alloc(new Set(stack.map((s) => s.number))) };
              stack.push(mark);
              it.wavy = mark;
            } else {
              const mark = it.spec.trillLine === "stop" ? stack.shift() : stack[0];
              if (!mark) warnings.push({ level: "warning", where: locate(info, g, it), message: `trillLine ${it.spec.trillLine} without a start` });
              it.wavy = { type: it.spec.trillLine, number: mark?.number ?? 1 };
            }
            perVoiceLines.set(key, stack);
          }
        } else if (it.kind === "direction") {
          const d = it.spec;
          const handle = (kind: string, value: string | undefined, size?: number) => {
            if (!value) return;
            const key = `${kind}`;
            const open = dirOpen.get(key) ?? [];
            const used = dirUsed.get(key) ?? new Set<number>();
            if (value === "stop" || value === "continue") {
              const idx = open.findIndex((o) => o.staff === it.staff);
              const entry = idx >= 0 ? open[idx] : open[0];
              if (!entry) {
                warnings.push({ level: "warning", where: locate(info, g, it), message: `${kind} ${value} without a matching start` });
                it.numbers[kind] = 1;
                return;
              }
              it.numbers[kind] = entry.number;
              if (kind === "octave-shift") it.octaveSize = entry.size;
              if (value === "stop") {
                open.splice(open.indexOf(entry), 1);
                used.delete(entry.number);
              }
            } else {
              const number = alloc(used);
              used.add(number);
              open.push({ number, size, staff: it.staff });
              it.numbers[kind] = number;
              if (kind === "octave-shift") it.octaveSize = size;
            }
            dirOpen.set(key, open);
            dirUsed.set(key, used);
          };
          if (d.wedge) handle("wedge", ["crescendo", "cresc", "<", "diminuendo", "dim", "decrescendo", "decresc", ">"].includes(d.wedge) ? "start" : d.wedge);
          if (d.dashes) handle("dashes", d.dashes);
          if (d.bracket) handle("bracket", d.bracket);
          if (d.octaveShift) handle("octave-shift", d.octaveShift === "stop" ? "stop" : "start", Number(d.octaveShift.replace(/\D/g, "")));
        }
      }
    }
  }
  for (const [voice, open] of slurOpen) if (open.length) warnings.push({ level: "warning", where: `${info.id} voice ${voice}`, message: `${open.length} slur(s) never stopped` });
  for (const [kind, open] of dirOpen) if (open.length) warnings.push({ level: "warning", where: info.id, message: `${open.length} ${kind} line(s) never stopped` });
}

function resolveLyrics(info: PartInfo, measures: MeasureIR[], globals: GlobalIR[], warnings: Warning[]) {
  const inWord = new Map<string, boolean>();
  const melisma = new Map<string, { voice: number; verse: number; start: NoteItem; last: NoteItem }>();
  const close = (key: string) => {
    const m = melisma.get(key)!;
    if (m.last !== m.start) {
      m.start.lyrics.find((l) => l.verse === m.verse)!.extendType = "start";
      m.last.lyricExtendStops.push(m.verse);
    }
    melisma.delete(key);
  };
  for (const m of measures) {
    for (const it of noteItems(m)) {
      if (it.grace) continue;
      const list = it.spec.lyric === undefined ? [] : Array.isArray(it.spec.lyric) ? it.spec.lyric : [it.spec.lyric];
      const isRest = it.heads[0].kind === "rest";
      for (const [key, mel] of melisma) {
        if (mel.voice !== it.voice) continue;
        const hasLyric = list.some((l, i) => l !== null && (typeof l === "string" ? i + 1 : l.verse ?? i + 1) === mel.verse && !(typeof l === "string" && l === "_"));
        if (isRest || hasLyric) close(key);
        else mel.last = it;
      }
      if (!list.length) continue;
      if (isRest) {
        warnings.push({ level: "warning", where: locate(info, globals[m.index], it), message: "lyric on a rest ignored" });
        continue;
      }
      list.forEach((l, i) => {
        if (l === null) return;
        const obj = typeof l === "string" ? { text: l } : l;
        const verse = obj.verse ?? i + 1;
        const key = `${it.voice}:${verse}`;
        let text = obj.text ?? "";
        const lyr: ResolvedLyric = { verse, name: obj.name, placement: obj.placement, syllables: [], italic: obj.italic, color: obj.color, hum: obj.hum, laugh: obj.laugh };
        if (obj.hum || obj.laugh) {
          it.lyrics.push(lyr);
          return;
        }
        if (text === "_" || text === "") return;
        let extend = obj.extend ?? false;
        if (text.endsWith("_") && text.length > 1) {
          extend = true;
          text = text.slice(0, -1);
        }
        let cont = false;
        if (text.endsWith("-") && text.length > 1) {
          cont = true;
          text = text.slice(0, -1);
        }
        const was = inWord.get(key) ?? false;
        const syllabic = obj.syllabic ?? (was ? (cont ? "middle" : "end") : cont ? "begin" : "single");
        inWord.set(key, obj.syllabic ? obj.syllabic === "begin" || obj.syllabic === "middle" : cont);
        const parts = obj.elision ? [text, ...obj.elision] : text.split("‿");
        lyr.syllables = parts.map((t, k) => ({ text: t, syllabic: k === 0 ? syllabic : "single" }));
        lyr.extend = extend;
        it.lyrics.push(lyr);
        if (extend) melisma.set(key, { voice: it.voice, verse, start: it, last: it });
      });
    }
  }
  for (const key of [...melisma.keys()]) close(key);
}

function resolveAccidentals(info: PartInfo, measures: MeasureIR[], globals: GlobalIR[], auto: boolean, warnings: Warning[]) {
  for (const m of measures) {
    const byStaff = new Map<number, { it: NoteItem; h: Head; order: number }[]>();
    let order = 0;
    for (const it of noteItems(m)) {
      for (const h of it.heads) {
        if (h.kind !== "pitch") continue;
        const list = byStaff.get(it.staff) ?? [];
        list.push({ it, h, order: order++ });
        byStaff.set(it.staff, list);
      }
    }
    const keyMap = keyAlterations(m.writtenKey);
    for (const [staff, list] of byStaff) {
      const clef = info.clefs[staff - 1];
      if (clef?.sign === "TAB") continue;
      list.sort((a, b) => a.it.onset.cmp(b.it.onset) || (a.it.grace ? -1 : 0) - (b.it.grace ? -1 : 0) || a.order - b.order);
      const state = new Map<string, number>();
      const firstOnset = list.length ? list[0].it.onset : Frac.ZERO;
      for (const { it, h } of list) {
        const p = h.pitch!;
        const k = `${p.step}${p.octave}`;
        const current = state.has(k) ? state.get(k)! : keyMap[p.step as Step];
        const mode = h.accidentalMode ?? "auto";
        const name = accidentalForAlter(p.alter);
        const flags = h.accidental ?? { value: "" };
        const tieFrom = h.tieFromMeasure;
        const tiedFromPrev = h.tieStop && (tieFrom !== undefined ? tieFrom < m.index : it.onset.eq(firstOnset));
        if (mode === "none") {
          h.accidental = undefined;
          state.set(k, p.alter);
        } else if (mode === "explicit") {
          state.set(k, p.alter);
        } else if (h.tieStop && mode === "auto") {
          h.accidental = undefined;
          if (!tiedFromPrev) state.set(k, p.alter);
        } else if (mode === "cautionary" || mode === "editorial" || mode === "force" || (auto && p.alter !== current)) {
          if (!name) {
            warnings.push({ level: "warning", where: locate(info, globals[m.index], it), message: `no accidental symbol for alter ${p.alter}; set "accidental" explicitly` });
            continue;
          }
          h.accidental = { ...flags, value: name, cautionary: mode === "cautionary" || flags.cautionary, editorial: mode === "editorial" || flags.editorial };
          state.set(k, p.alter);
        } else {
          h.accidental = undefined;
          state.set(k, p.alter);
        }
      }
    }
  }
}

function sameTuplets(a: NoteItem, b: NoteItem) {
  return a.tupletIds.length === b.tupletIds.length && a.tupletIds.every((x, i) => x === b.tupletIds[i]);
}

function assignBeams(group: NoteItem[]) {
  if (group.length < 2) return;
  const counts = group.map((n) => beamCount(n.type!));
  const maxLevel = Math.max(...counts);
  group.forEach((n) => (n.beams = []));
  for (let level = 1; level <= maxLevel; level++) {
    group.forEach((n, i) => {
      if (counts[i] < level) return;
      const prev = i > 0 && counts[i - 1] >= level;
      const next = i < group.length - 1 && counts[i + 1] >= level;
      let v: string;
      if (level === 1) v = i === 0 ? "begin" : i === group.length - 1 ? "end" : "continue";
      else if (prev && next) v = "continue";
      else if (next) v = "begin";
      else if (prev) v = "end";
      else v = i === 0 ? "forward hook" : i === group.length - 1 ? "backward hook" : counts[i - 1] >= counts[i + 1] ? "backward hook" : "forward hook";
      n.beams!.push(v);
    });
  }
}

function resolveBeams(measures: MeasureIR[], globals: GlobalIR[], auto: boolean) {
  for (const m of measures) {
    const time = globals[m.index].time;
    const groupOf = (t: Frac) => {
      const i = time.beamGroups.findIndex((b) => t.lt(b));
      return i < 0 ? time.beamGroups.length : i;
    };
    for (const v of m.voices) {
      const notes = v.items.filter((it): it is NoteItem => it.kind === "note");
      for (const n of notes) if (n.spec.beams && n.spec.beams.length) n.beams = n.spec.beams;
      if (!auto) continue;
      const beamable = (n: NoteItem) => !!n.type && beamCount(n.type) >= 1 && n.heads[0].kind !== "rest" && !(n.spec.beams && n.spec.beams.length === 0) && !n.measureRestPending;
      const flush = (g: NoteItem[]) => {
        if (g.length >= 2 && g.every((n) => !(n.spec.beams && n.spec.beams.length))) assignBeams(g);
      };
      // grace runs
      let run: NoteItem[] = [];
      for (const n of notes) {
        if (n.grace && beamable(n)) run.push(n);
        else {
          flush(run);
          run = [];
        }
      }
      flush(run);
      // regular notes
      let group: NoteItem[] = [];
      for (const n of notes) {
        if (n.grace) continue;
        if (!beamable(n)) {
          flush(group);
          group = [];
          continue;
        }
        const prev = group[group.length - 1];
        if (prev && (groupOf(n.onset) !== groupOf(prev.onset) || !sameTuplets(prev, n) || !!prev.cue !== !!n.cue)) {
          flush(group);
          group = [];
        }
        group.push(n);
      }
      flush(group);
    }
  }
}

function resolveStems(measures: MeasureIR[], auto: boolean) {
  for (const m of measures) {
    const byStaff = new Map<number, VoiceIR[]>();
    for (const v of m.voices) {
      if (!v.items.some((it) => it.kind === "note" && it.heads[0].kind !== "rest")) continue;
      const list = byStaff.get(v.staff) ?? [];
      list.push(v);
      byStaff.set(v.staff, list);
    }
    for (const v of m.voices) {
      const siblings = byStaff.get(v.staff) ?? [];
      const multi = auto && siblings.length >= 2;
      const dir = multi ? (siblings[0] === v ? "up" : "down") : undefined;
      for (const it of v.items) {
        if (it.kind !== "note" || it.heads[0].kind === "rest") continue;
        it.stem = it.spec.stem ?? (it.type && !["whole", "breve", "long", "maxima"].includes(it.type) ? dir : undefined);
      }
    }
  }
}

function resolveTab(info: PartInfo, measures: MeasureIR[], globals: GlobalIR[], warnings: Warning[]) {
  if (!info.tab) return;
  const tabStaves = new Set(info.clefs.map((c, i) => (c.sign === "TAB" ? i + 1 : 0)).filter(Boolean));
  if (!tabStaves.size) return;
  const open = info.tab.tuning.map((p) => pitchToMidi(p) + info.tab!.capo);
  const nStrings = open.length;
  for (const m of measures) {
    for (const it of noteItems(m)) {
      if (!tabStaves.has(it.staff)) continue;
      const heads = it.heads.filter((h) => h.kind === "pitch");
      const used = new Set(heads.filter((h) => h.string).map((h) => h.string!));
      for (const h of [...heads].sort((a, b) => b.soundingMidi! - a.soundingMidi!)) {
        if (h.string && h.fret !== undefined) continue;
        if (h.string) {
          h.fret = h.soundingMidi! - open[nStrings - h.string];
          continue;
        }
        let best: { s: number; fret: number } | undefined;
        for (let s = 1; s <= nStrings; s++) {
          if (used.has(s)) continue;
          const fret = h.soundingMidi! - open[nStrings - s];
          if (fret < 0 || fret > info.tab.frets) continue;
          if (!best || fret < best.fret) best = { s, fret };
        }
        if (!best) {
          warnings.push({ level: "warning", where: locate(info, globals[m.index], it), message: `cannot place ${headLabel(h)} on any free string` });
          continue;
        }
        used.add(best.s);
        h.string = best.s;
        h.fret = best.fret;
      }
    }
  }
}

function checkMeasures(info: PartInfo, measures: MeasureIR[], globals: GlobalIR[], warnings: Warning[]) {
  for (const m of measures) {
    const g = globals[m.index];
    if (g.time.senza) continue;
    for (const v of m.voices) {
      const end = v.end;
      const len = g.actualLength;
      if (end.gt(len)) {
        warnings.push({ level: "error", where: `m.${m.index + 1} ${info.id} voice ${v.voice}`, message: `voice is overfull: ${end} quarter notes in a ${g.time.display} measure (${len} quarters${g.implicit ? ", pickup" : ""})` });
      } else if (end.lt(len) && !g.implicit && v.items.some((it) => it.kind === "note")) {
        warnings.push({ level: v === m.voices[0] ? "warning" : "info", where: `m.${m.index + 1} ${info.id} voice ${v.voice}`, message: `voice is underfull: ${end} of ${len} quarter notes filled` });
      }
    }
  }
  // One slash per beat hides the written notes, so accents and fills written there never reach the player.
  for (const m of measures) {
    if (m.slashes !== "beat") continue;
    const hidden = [...noteItems(m)].find((it) => it.heads.some((h) => h.kind !== "rest") && (it.spec.articulations?.length || it.timeMod || it.grace));
    if (hidden)
      warnings.push({
        level: "warning",
        where: locate(info, globals[m.index], hidden),
        message: `slash notation (one slash per beat) hides the written ${hidden.timeMod ? "tuplets" : hidden.grace ? "grace notes" : "accents"} here; use slashes:"rhythm" to show the rhythm, or turn slashes off for this measure`,
      });
  }
  if (info.range) {
    const [lo, hi] = info.range;
    const custom = info.doc.range;
    const span = (custom ?? (info.doc.instrument ? getPreset(info.doc.instrument)?.range : undefined))?.join("-");
    const label = `${span ?? "range"} (concert${custom ? "" : ", preset"})`;
    for (const m of measures)
      for (const it of noteItems(m))
        for (const h of it.heads)
          if (h.kind === "pitch" && (h.soundingMidi! < lo || h.soundingMidi! > hi))
            warnings.push({ level: "warning", where: locate(info, globals[m.index], it), message: `${headLabel(h)} is outside ${info.name}'s range ${label}` });
  }
}

function computeDivisions(measures: MeasureIR[], globals: GlobalIR[]): number {
  let d = 1;
  const add = (f?: Frac) => {
    if (f) d = lcm(d, f.d);
  };
  for (const m of measures) {
    add(globals[m.index].actualLength);
    for (const v of m.voices) {
      add(v.end);
      for (const it of v.items) {
        add(it.onset);
        if (it.kind === "note" || it.kind === "skip") add(it.dur);
        if ((it.kind === "direction" || it.kind === "harmony") && it.offset) add(it.offset);
        if (it.kind === "figured-bass") add(it.dur);
        if (it.kind === "raw") add(it.advance);
      }
    }
  }
  return d;
}

// ---------------------------------------------------------------- entry point

export function resolveScore(doc: ScoreDoc): ResolvedScore {
  tupletCounter = 0;
  const warnings: Warning[] = [];
  const n = totalMeasures(doc);
  const globals = resolveGlobals(doc, n);
  let channel = 1;
  const infos = doc.parts.map((p, i) => {
    const info = buildPartInfo(p, i, channel);
    uniquePercIds(info);
    if (info.channel !== 10) {
      channel++;
      if (channel === 10) channel++;
      if (channel > 16) channel = 1;
    }
    return info;
  });
  const partMeasures = infos.map((info) => resolvePart(doc, info, globals, warnings));

  // Pickup lengths and measure-rest durations
  for (const g of globals) {
    if (!g.implicit) continue;
    let max = Frac.ZERO;
    for (const pm of partMeasures)
      for (const v of pm[g.index].voices) if (!v.items.some((it) => it.kind === "note" && it.measureRestPending) && v.end.gt(max)) max = v.end;
    g.actualLength = max.isZero() ? g.time.length : max;
  }
  for (const pm of partMeasures)
    for (const m of pm)
      for (const v of m.voices)
        for (const it of v.items)
          if (it.kind === "note" && it.measureRestPending) {
            it.dur = globals[m.index].actualLength;
            v.end = it.dur;
          }

  const autoBeam = doc.settings.autoBeam !== false;
  const autoAcc = doc.settings.autoAccidentals !== false;
  const autoStems = doc.settings.autoStems !== false;
  const parts = infos.map((info, i) => {
    const measures = partMeasures[i];
    resolveTies(info, measures, globals, warnings);
    resolveSpanners(info, measures, globals, warnings);
    resolveLyrics(info, measures, globals, warnings);
    resolveAccidentals(info, measures, globals, autoAcc, warnings);
    resolveBeams(measures, globals, autoBeam);
    resolveStems(measures, autoStems);
    resolveTab(info, measures, globals, warnings);
    checkMeasures(info, measures, globals, warnings);
    return { info, measures, divisions: computeDivisions(measures, globals) };
  });
  return { doc, globals, parts, warnings };
}
