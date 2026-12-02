/**
 * Verovio's MIDI writer plays every note at velocity 90 and ignores dynamics, hairpins, accents and
 * fermatas. This module works out, from the resolved score and its play order, how each note should be
 * played, then rewrites Verovio's note-on velocities and adds tempo changes that hold fermatas.
 */
import type { ResolvedScore } from "../compile/resolve.js";
import type { DirectionItem, Head, NoteItem } from "../compile/ir.js";
import { DYNAMIC_LEVEL } from "../compile/emit.js";
import { playOrder } from "../compile/jumps.js";
import { parseMidi, swingTick, writeMidi, type Swing } from "./midi.js";

/** MusicXML dynamics percentages (100 = forte). Levels for marks the emitter can't give a single <sound> value. */
const LEVEL: Record<string, number> = { ...DYNAMIC_LEVEL, sfpp: 106, sfzp: 112, pf: 54, n: 5 };
/** Marks that sound on one attack and then fall back to a quieter level. */
const THEN: Record<string, string> = { fp: "p", sfp: "p", sfpp: "pp", sfzp: "p", pf: "f" };
/** Marks that only colour the attack they sit on. */
const ONE_SHOT = new Set(["sf", "sfz", "sffz", "fz", "rf", "rfz"]);
const DEFAULT_LEVEL = LEVEL.mf;
/** How far a hairpin moves when no dynamic mark follows it. */
const HAIRPIN_STEP = 18;
/** A dynamic this close after a hairpin's end is taken as its target (quarters). */
const HAIRPIN_REACH = 4;
const ACCENT_BOOST: Record<string, number> = { accent: 14, ">": 14, "strong-accent": 20, marcato: 20, "^": 20, sforzato: 20 };
/**
 * A velocity sets the loudness of the whole note, but an accent or fp only colours its attack. Notes up to
 * ATTACK_FULL quarters long get the whole attack level; it tapers to ATTACK_FLOOR of it at ATTACK_HELD and beyond.
 */
const ATTACK_FULL = 1;
const ATTACK_HELD = 2;
const ATTACK_FLOOR = 0.25;

/** How much of an attack-only level a note sounding for `len` quarters carries in its velocity. */
export const attackWeight = (len: number) =>
  1 - (1 - ATTACK_FLOOR) * Math.max(0, Math.min(1, (len - ATTACK_FULL) / (ATTACK_HELD - ATTACK_FULL)));

/** MusicXML dynamics percentage → MIDI velocity (100% = 90, per the MusicXML <sound dynamics> definition). */
export const velocityOf = (level: number) => Math.max(1, Math.min(127, Math.round(level * 0.9)));

interface Ramp {
  t0: number;
  t1: number;
  v0: number;
  v1: number;
}

/** A part's dynamic level over performed time (in quarters). */
class Curve {
  private steps: { t: number; v: number }[] = [{ t: -Infinity, v: DEFAULT_LEVEL }];
  private ramps: Ramp[] = [];

  set(t: number, v: number) {
    this.steps.push({ t, v });
  }

  ramp(r: Ramp) {
    this.ramps.push(r);
    this.set(r.t1, r.v1);
  }

  at(t: number): number {
    const r = this.ramps.find((x) => x.t0 <= t && t < x.t1);
    if (r) return r.v0 + ((r.v1 - r.v0) * (t - r.t0)) / (r.t1 - r.t0);
    let v = DEFAULT_LEVEL;
    for (const s of this.steps) if (s.t <= t) v = s.v;
    return v;
  }
}

interface PlayedNote {
  t: number;
  key: number;
  velocity: number;
}

export interface Fermata {
  /** Performed time in quarters. */
  start: number;
  end: number;
  /** How much longer the held span lasts. */
  factor: number;
}

export interface Performance {
  /** Note-ons by "channel:key" (0-based channel), sorted by time. */
  notes: Map<string, PlayedNote[]>;
  /** Dynamic curve per 0-based MIDI channel, for notes the score didn't account for (grace notes...). */
  curves: Map<number, Curve>;
  fermatas: Fermata[];
}

type DynEvent = { t: number; kind: "dyn"; level: number; after?: number; oneShot?: boolean } | { t: number; kind: "wedge"; type: string };

function dynamicEvents(d: DirectionItem, t: number): DynEvent[] {
  const out: DynEvent[] = [];
  const spec = d.spec;
  if (spec.dynamics !== undefined) {
    const marks = (Array.isArray(spec.dynamics) ? spec.dynamics : [spec.dynamics]).filter((m) => LEVEL[m] !== undefined);
    if (marks.length) {
      const first = marks[0];
      const last = marks.length > 1 ? marks[marks.length - 1] : THEN[first];
      if (marks.length === 1 && ONE_SHOT.has(first)) out.push({ t, kind: "dyn", level: LEVEL[first], oneShot: true });
      else out.push({ t, kind: "dyn", level: LEVEL[first], after: last ? LEVEL[last] : undefined });
    }
  }
  const pct = spec.sound?.dynamics;
  if (typeof pct === "number") out.push({ t, kind: "dyn", level: pct });
  if (spec.wedge && spec.wedge !== "continue") {
    const type = ["crescendo", "cresc", "<"].includes(spec.wedge) ? "cresc" : spec.wedge === "stop" ? "stop" : "dim";
    out.push({ t, kind: "wedge", type });
  }
  return out;
}

function buildCurve(events: DynEvent[]): { curve: Curve; attacks: Map<number, number> } {
  const curve = new Curve();
  const attacks = new Map<number, number>();
  let cur = DEFAULT_LEVEL;
  let open: { t: number; type: string; v0: number } | undefined;
  const dyns = events.filter((e) => e.kind === "dyn");
  const close = (t1: number, explicit?: number) => {
    if (!open) return;
    const up = open.type === "cresc";
    const next = explicit ?? dyns.find((e) => e.t >= t1 && e.t <= t1 + HAIRPIN_REACH)?.level;
    const target = next !== undefined && (up ? next > open.v0 : next < open.v0) ? next : open.v0 + (up ? HAIRPIN_STEP : -HAIRPIN_STEP);
    if (t1 > open.t) curve.ramp({ t0: open.t, t1, v0: open.v0, v1: target });
    cur = target;
    open = undefined;
  };
  for (const e of events) {
    if (e.kind === "wedge") {
      if (e.type === "stop") close(e.t);
      else {
        close(e.t);
        open = { t: e.t, type: e.type, v0: cur };
      }
      continue;
    }
    if (e.oneShot) {
      attacks.set(e.t, e.level);
      continue;
    }
    // A dynamic inside a hairpin ends it there.
    if (open && e.t > open.t) close(e.t, e.level);
    if (e.after !== undefined) attacks.set(e.t, e.level);
    cur = e.after ?? e.level;
    curve.set(e.t, cur);
    if (open) open.v0 = cur;
  }
  return { curve, attacks };
}

function articulationNames(note: NoteItem, member: unknown): string[] {
  const list = [...(note.spec.articulations ?? []), ...(((member as { articulations?: unknown[] } | undefined)?.articulations ?? []) as unknown[])];
  return list.map((a) => (typeof a === "string" ? a : (a as { type: string }).type));
}

/** How the score should sound, in performed time (quarters), following repeats and jumps. */
export function performance(resolved: ResolvedScore): Performance {
  const { order } = playOrder(resolved.globals.map((g) => g.spec));
  const notes = new Map<string, PlayedNote[]>();
  const curves = new Map<number, Curve>();
  const fermatas = new Map<number, number>();
  for (const part of resolved.parts) {
    const channel = part.info.channel - 1;
    const percKeys = new Map((part.info.percussion ?? []).map((p) => [p.id, p.midi]));
    const events: DynEvent[] = [];
    const played: { t: number; note: NoteItem }[] = [];
    let start = 0;
    for (const mi of order) {
      for (const v of part.measures[mi].voices)
        for (const it of v.items) {
          const t = start + it.onset.toNumber();
          if (it.kind === "direction") events.push(...dynamicEvents(it, t + (it.offset?.toNumber() ?? 0)));
          else if (it.kind === "note" && !it.grace && !it.cue) played.push({ t, note: it });
        }
      start += resolved.globals[mi].actualLength.toNumber();
    }
    events.sort((a, b) => a.t - b.t);
    const { curve, attacks } = buildCurve(events);
    if (!curves.has(channel)) curves.set(channel, curve);
    const keyOf = (h: Head) => (h.kind === "pitch" ? h.soundingMidi : h.instrumentId ? percKeys.get(h.instrumentId) : undefined);
    // Tied continuations by "key@time", so a note's sounding length can follow its tie chain.
    const slot = (key: number, t: number) => `${key}@${Math.round(t * 960)}`;
    const tiedOn = new Map<string, { dur: number; more: boolean }>();
    for (const { t, note } of played)
      for (const h of note.heads) {
        const key = h.tieStop ? keyOf(h) : undefined;
        if (key !== undefined) tiedOn.set(slot(key, t), { dur: note.dur.toNumber(), more: !!h.tieStart });
      }
    const soundingLength = (key: number, t: number, note: NoteItem, h: Head) => {
      let len = note.dur.toNumber();
      for (let more = !!h.tieStart; more; ) {
        const next = tiedOn.get(slot(key, t + len));
        if (!next || next.dur <= 0) break;
        len += next.dur;
        more = next.more;
      }
      return len;
    };
    for (const { t, note } of played) {
      if (note.spec.fermata && note.dur.toNumber() > 0) {
        const end = t + note.dur.toNumber();
        fermatas.set(t, Math.max(fermatas.get(t) ?? 0, end));
      }
      for (const h of note.heads) {
        if (h.kind === "rest" || h.tieStop) continue;
        const key = keyOf(h);
        if (key === undefined) continue;
        const given = (h.member as { velocity?: number } | undefined)?.velocity ?? note.spec.velocity;
        let velocity: number;
        if (given !== undefined) velocity = given;
        else {
          // A long note sits near the level it settles at; only a short one is all attack.
          const w = attackWeight(soundingLength(key, t, note, h));
          const settled = curve.at(t);
          const level = settled + ((attacks.get(t) ?? settled) - settled) * w;
          const boost = Math.max(0, ...articulationNames(note, h.member).map((a) => ACCENT_BOOST[a] ?? 0));
          velocity = velocityOf(level + boost * w);
        }
        const k = `${channel}:${key}`;
        if (!notes.has(k)) notes.set(k, []);
        notes.get(k)!.push({ t, key, velocity });
      }
    }
  }
  for (const list of notes.values()) list.sort((a, b) => a.t - b.t);
  const holds = [...fermatas.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([start, end]) => ({ start, end, factor: 1 + Math.min(1, 2 / (end - start)) }));
  return { notes, curves, fermatas: holds };
}

function findNote(list: PlayedNote[] | undefined, t: number, tol: number): PlayedNote | undefined {
  if (!list) return undefined;
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].t < t - tol) lo = mid + 1;
    else hi = mid;
  }
  return lo < list.length && Math.abs(list[lo].t - t) <= tol ? list[lo] : undefined;
}

const tempoEvent = (usPerQuarter: number) => Buffer.from([0xff, 0x51, 0x03, (usPerQuarter >> 16) & 0xff, (usPerQuarter >> 8) & 0xff, usPerQuarter & 0xff]);

/**
 * Sets note-on velocities from the performance and slows the tempo under each fermata. Works on
 * Verovio's straight (unswung) MIDI; pass the swing so fermata tempo changes land where swung notes will.
 */
export function applyExpression(buf: Buffer, perf: Performance, swing?: Swing): Buffer {
  const f = parseMidi(buf);
  const q = f.division;
  const tol = 1.5 / q;
  for (const events of f.tracks)
    for (const e of events) {
      if ((e.data[0] & 0xf0) !== 0x90 || e.data[2] === 0) continue;
      const channel = e.data[0] & 0x0f;
      const t = e.tick / q;
      const hit = findNote(perf.notes.get(`${channel}:${e.data[1]}`), t, tol);
      const v = hit?.velocity ?? (perf.curves.has(channel) ? velocityOf(perf.curves.get(channel)!.at(t)) : undefined);
      if (v !== undefined) e.data[2] = v;
    }

  if (perf.fermatas.length) {
    let ti = f.tracks.findIndex((events) => events.some((e) => e.data[0] === 0xff && e.data[1] === 0x51));
    if (ti < 0) ti = 0;
    const track = f.tracks[ti];
    const isTempo = (e: { data: Buffer }) => e.data[0] === 0xff && e.data[1] === 0x51;
    const us = (e: { data: Buffer }) => e.data.readUIntBE(3, 3);
    const tempoAt = (tick: number) => {
      let v = 500000;
      for (const e of track) if (isTempo(e) && e.tick <= tick) v = us(e);
      return v;
    };
    const place = (t: number) => (swing ? swingTick(Math.round(t * q), q, swing) : Math.round(t * q));
    for (const h of perf.fermatas) {
      const s = place(h.start);
      const end = place(h.end);
      if (end <= s) continue;
      const restore = tempoAt(end);
      const startTempo = tempoAt(s);
      for (const e of track) if (isTempo(e) && e.tick >= s && e.tick < end) e.data = tempoEvent(Math.min(0xffffff, Math.round(us(e) * h.factor)));
      if (!track.some((e) => isTempo(e) && e.tick === s)) track.push({ tick: s, data: tempoEvent(Math.min(0xffffff, Math.round(startTempo * h.factor))) });
      if (!track.some((e) => isTempo(e) && e.tick === end)) track.push({ tick: end, data: tempoEvent(restore) });
    }
    // End-of-track must stay last; a stable sort keeps same-tick events in order.
    const eot = track.findIndex((e) => e.data[0] === 0xff && e.data[1] === 0x2f);
    const last = eot >= 0 ? track.splice(eot, 1)[0] : undefined;
    track.sort((a, b) => a.tick - b.tick);
    if (last) track.push({ tick: Math.max(last.tick, track.at(-1)?.tick ?? 0), data: last.data });
  }
  return writeMidi(f);
}
