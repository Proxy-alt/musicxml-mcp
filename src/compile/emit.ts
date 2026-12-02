import { create, fragment } from "xmlbuilder2";
import type { XMLBuilder } from "xmlbuilder2/lib/interfaces.js";
import { XMLValidator } from "fast-xml-parser";
import { Frac } from "../music/fraction.js";
import { parseDuration } from "../music/duration.js";
import { parsePitch, type KeySig } from "../music/pitch.js";
import type { ClefDef } from "../music/instruments.js";
import type { DirectionSpec, SoundSpec, NoteSpec } from "../model/schema.js";
import { InputError } from "./events.js";
import type { DirectionItem, FiguredBassItem, GlobalIR, Head, HarmonyItem, Item, MeasureIR, NoteItem } from "./ir.js";
import type { PartInfo, ResolvedScore } from "./resolve.js";

type Attrs = Record<string, string | number | boolean | undefined | null>;

function attrs(a?: Attrs): Record<string, string> {
  const o: Record<string, string> = {};
  if (!a) return o;
  for (const [k, v] of Object.entries(a)) {
    if (v === undefined || v === null) continue;
    o[k] = typeof v === "boolean" ? (v ? "yes" : "no") : String(v);
  }
  return o;
}

function el(parent: XMLBuilder, name: string, a?: Attrs, text?: string | number): XMLBuilder {
  const e = parent.ele(name, attrs(a));
  if (text !== undefined) e.txt(String(text));
  return e;
}

function importRaw(parent: XMLBuilder, xml: string, where: string) {
  const v = XMLValidator.validate(`<r>${xml}</r>`);
  if (v !== true) throw new InputError(`${where}: rawXml is not well-formed XML: ${v.err.msg}`);
  parent.import(fragment(xml));
}

const round = (x: number) => Math.round(x * 100) / 100;

// ---------------------------------------------------------------- vocabularies

const ARTICULATIONS: Record<string, string> = {
  accent: "accent", ">": "accent",
  "strong-accent": "strong-accent", marcato: "strong-accent", "^": "strong-accent",
  staccato: "staccato", ".": "staccato",
  tenuto: "tenuto", "-": "tenuto",
  "detached-legato": "detached-legato", portato: "detached-legato", "tenuto-staccato": "detached-legato", loure: "detached-legato",
  staccatissimo: "staccatissimo", wedge: "staccatissimo",
  spiccato: "spiccato", scoop: "scoop", plop: "plop", doit: "doit", falloff: "falloff",
  "breath-mark": "breath-mark", breath: "breath-mark", caesura: "caesura",
  stress: "stress", unstress: "unstress", "soft-accent": "soft-accent", "other-articulation": "other-articulation",
};

const ORNAMENTS: Record<string, string> = {
  trill: "trill-mark", tr: "trill-mark", "trill-mark": "trill-mark",
  turn: "turn", "delayed-turn": "delayed-turn", "inverted-turn": "inverted-turn", "delayed-inverted-turn": "delayed-inverted-turn",
  "vertical-turn": "vertical-turn", "inverted-vertical-turn": "inverted-vertical-turn",
  shake: "shake", mordent: "mordent", "lower-mordent": "mordent",
  "inverted-mordent": "inverted-mordent", "upper-mordent": "inverted-mordent", prall: "inverted-mordent", pralltriller: "inverted-mordent",
  schleifer: "schleifer", haydn: "haydn", "other-ornament": "other-ornament",
};

const TECHNICAL_EMPTY = new Set([
  "up-bow", "down-bow", "open-string", "thumb-position", "double-tongue", "triple-tongue", "stopped", "snap-pizzicato",
  "heel", "toe", "fingernails", "brass-bend", "flip", "smear", "open", "half-muted", "golpe",
]);
const TECHNICAL_ALIASES: Record<string, string> = {
  upbow: "up-bow", downbow: "down-bow", "open string": "open-string", "snap-pizz": "snap-pizzicato", "bartok-pizzicato": "snap-pizzicato",
  "natural-harmonic": "harmonic", "artificial-harmonic": "harmonic", "muted": "stopped", "plus": "stopped",
};

const DYNAMICS = new Set([
  "p", "pp", "ppp", "pppp", "ppppp", "pppppp", "f", "ff", "fff", "ffff", "fffff", "ffffff", "mp", "mf", "sf", "sfp", "sfpp",
  "fp", "rf", "rfz", "sfz", "sffz", "fz", "n", "pf", "sfzp",
]);
/** <sound dynamics> percentages (100 = forte), also used for MIDI velocities. */
export const DYNAMIC_LEVEL: Record<string, number> = {
  pppppp: 5, ppppp: 8, pppp: 12, ppp: 20, pp: 36, p: 54, mp: 71, mf: 89, f: 106, ff: 124, fff: 141, ffff: 159, fffff: 176, ffffff: 194,
  sf: 106, sfz: 112, sffz: 124, fz: 112, fp: 106, sfp: 106, rf: 106, rfz: 106,
};

const BAR_STYLE: Record<string, string> = { double: "light-light", final: "light-heavy" };

// ---------------------------------------------------------------- emitter

interface Ctx {
  info: PartInfo;
  divisions: number;
  g: GlobalIR;
  where: string;
}

const dv = (ctx: Ctx, f: Frac) => f.toDivisions(ctx.divisions);

function textStyle(d: DirectionSpec, defaults: Attrs = {}): Attrs {
  return {
    ...defaults,
    "font-style": d.italic === undefined ? defaults["font-style"] : d.italic ? "italic" : "normal",
    "font-weight": d.bold === undefined ? defaults["font-weight"] : d.bold ? "bold" : "normal",
    "font-size": d.fontSize,
    "font-family": d.fontFamily,
    enclosure: d.enclosure ?? defaults.enclosure,
    justify: d.justify ?? defaults.justify,
    color: d.color,
  };
}

function soundAttrs(s: SoundSpec | undefined): Attrs {
  if (!s) return {};
  const pedal = (v: boolean | number | undefined) => (v === undefined ? undefined : typeof v === "number" ? v : v ? "yes" : "no");
  return {
    tempo: s.tempo !== undefined ? round(s.tempo) : undefined,
    dynamics: s.dynamics,
    dacapo: s.dacapo,
    segno: s.segno,
    dalsegno: s.dalsegno,
    coda: s.coda,
    tocoda: s.tocoda,
    fine: s.fine ? "yes" : undefined,
    "forward-repeat": s.forwardRepeat,
    "time-only": s.timeOnly,
    pizzicato: s.pizzicato,
    pan: s.pan,
    elevation: s.elevation,
    "damper-pedal": pedal(s.damperPedal),
    "soft-pedal": pedal(s.softPedal),
    "sostenuto-pedal": pedal(s.sostenutoPedal),
  };
}

interface DirGroup {
  types: ((dt: XMLBuilder) => void)[];
  placement?: string;
  sound: Attrs;
  soundSpec?: SoundSpec;
}

function jumpSound(text: string): Attrs {
  const t = text.toLowerCase().replace(/\s+/g, " ");
  const s: Attrs = {};
  if (/d\.? ?c\.?|da capo/.test(t)) s.dacapo = "yes";
  if (/d\.? ?s\.?|dal segno/.test(t)) s.dalsegno = "segno";
  if (/^fine$/.test(t.trim())) s.fine = "yes";
  if (/^to coda|^al coda$/.test(t.trim())) s.tocoda = "coda";
  return s;
}

function buildDirectionGroups(item: DirectionItem, ctx: Ctx): DirGroup[] {
  const d = item.spec;
  const groups: DirGroup[] = [];
  const add = (placement: string | undefined, sound: Attrs, ...types: ((dt: XMLBuilder) => void)[]) => groups.push({ types, placement: d.placement ?? placement, sound });

  if (d.rehearsal !== undefined) add("above", {}, (dt) => el(dt, "rehearsal", textStyle(d, { enclosure: "square", "font-weight": "bold" }), d.rehearsal));
  if (d.segno) add("above", { segno: "segno" }, (dt) => el(dt, "segno"));
  if (d.coda) add("above", { coda: "coda" }, (dt) => el(dt, "coda"));
  if (d.tempo !== undefined || d.metricModulation) {
    const types: ((dt: XMLBuilder) => void)[] = [];
    const sound: Attrs = {};
    const t = typeof d.tempo === "number" ? { bpm: d.tempo } : d.tempo;
    if (t?.text) types.push((dt) => el(dt, "words", textStyle(d, { "font-weight": "bold" }), t.text));
    if (t?.bpm) {
      const beat = parseDuration(t.beat ?? "q");
      sound.tempo = round(t.bpm * beat.quarters.toNumber());
      types.push((dt) => {
        const m = el(dt, "metronome", { parentheses: t.parentheses ?? false, "print-object": t.hideMetronome ? "no" : undefined });
        el(m, "beat-unit", {}, beat.type);
        for (let i = 0; i < beat.dots; i++) el(m, "beat-unit-dot");
        el(m, "per-minute", {}, t.bpm!);
      });
    }
    if (d.metricModulation) {
      const a = parseDuration(d.metricModulation.from);
      const b = parseDuration(d.metricModulation.to);
      types.push((dt) => {
        const m = el(dt, "metronome", { parentheses: d.metricModulation!.parentheses ?? false });
        el(m, "beat-unit", {}, a.type);
        for (let i = 0; i < a.dots; i++) el(m, "beat-unit-dot");
        el(m, "beat-unit", {}, b.type);
        for (let i = 0; i < b.dots; i++) el(m, "beat-unit-dot");
      });
    }
    if (types.length || sound.tempo) groups.push({ types, placement: t?.placement ?? d.placement ?? "above", sound });
  }
  if (d.dynamics !== undefined) {
    const list = Array.isArray(d.dynamics) ? d.dynamics : [d.dynamics];
    const level = list.length === 1 ? DYNAMIC_LEVEL[list[0]] : undefined;
    add("below", { dynamics: level }, (dt) => {
      const dyn = el(dt, "dynamics", { color: d.color });
      for (const x of list) {
        if (DYNAMICS.has(x)) el(dyn, x);
        else el(dyn, "other-dynamics", {}, x);
      }
    });
  }
  if (d.wedge) {
    const type = ["crescendo", "cresc", "<"].includes(d.wedge) ? "crescendo" : ["diminuendo", "dim", "decrescendo", "decresc", ">"].includes(d.wedge) ? "diminuendo" : d.wedge;
    add("below", {}, (dt) => el(dt, "wedge", { type, number: item.numbers.wedge, niente: d.niente || undefined, "line-type": d.lineType, color: d.color }));
  }
  if (d.words !== undefined) {
    const w = d.words.trim().toLowerCase();
    const sound: Attrs = w === "pizz." || w === "pizz" ? { pizzicato: "yes" } : w === "arco" ? { pizzicato: "no" } : {};
    add("above", sound, (dt) => el(dt, "words", textStyle(d), d.words));
  }
  if (d.jump) add("above", jumpSound(d.jump), (dt) => el(dt, "words", textStyle(d, { "font-style": "italic", "font-weight": "bold", justify: d.justify }), d.jump));
  if (d.pedal) {
    const style = d.pedalStyle ?? (d.pedal === "change" || d.pedal === "continue" ? "line" : "sign");
    const damper = d.pedal === "start" || d.pedal === "change" ? "yes" : d.pedal === "stop" ? "no" : undefined;
    add("below", d.pedal === "sostenuto" ? { "sostenuto-pedal": "yes" } : { "damper-pedal": damper }, (dt) =>
      el(dt, "pedal", { type: d.pedal, line: style === "line" || style === "both", sign: style === "sign" || style === "both" }),
    );
  }
  if (d.octaveShift) {
    const up = d.octaveShift.endsWith("vb") || d.octaveShift.endsWith("mb");
    const type = d.octaveShift === "stop" ? "stop" : up ? "up" : "down";
    add(up ? "below" : "above", {}, (dt) => el(dt, "octave-shift", { type, number: item.numbers["octave-shift"], size: item.octaveSize ?? 8 }));
  }
  if (d.dashes) add("above", {}, (dt) => el(dt, "dashes", { type: d.dashes, number: item.numbers.dashes }));
  if (d.bracket) add("above", {}, (dt) => el(dt, "bracket", { type: d.bracket, number: item.numbers.bracket, "line-end": d.lineEnd ?? (d.bracket === "continue" ? "none" : "down"), "line-type": d.lineType }));
  if (d.stringMute) add("above", {}, (dt) => el(dt, "string-mute", { type: d.stringMute }));
  if (d.damp) add("below", {}, (dt) => el(dt, "damp"));
  if (d.dampAll) add("below", {}, (dt) => el(dt, "damp-all"));
  if (d.eyeglasses) add("above", {}, (dt) => el(dt, "eyeglasses"));
  if (d.harpPedals) {
    add("below", {}, (dt) => {
      const hp = el(dt, "harp-pedals");
      d.harpPedals!.forEach((s, i) => {
        const p = parsePitch(`${s.replace(/[0-9]/g, "")}4`);
        const expected = ["D", "C", "B", "E", "F", "G", "A"][i];
        if (p.step !== expected) throw new InputError(`${ctx.where}: harpPedals must be in order D C B E F G A (item ${i + 1} is ${s})`);
        const pt = el(hp, "pedal-tuning");
        el(pt, "pedal-step", {}, p.step);
        el(pt, "pedal-alter", {}, p.alter);
      });
    });
  }
  if (d.principalVoice) add("above", {}, (dt) => el(dt, "principal-voice", { type: d.principalVoice, symbol: d.principalVoiceSymbol ?? "Hauptstimme" }));
  if (d.staffDivide) add(undefined, {}, (dt) => el(dt, "staff-divide", { type: d.staffDivide }));
  if (d.symbol) add("above", {}, (dt) => el(dt, "symbol", textStyle(d), d.symbol));
  if (d.image) {
    const ext = d.image.split(".").pop()?.toLowerCase();
    const type = ext === "png" ? "image/png" : ext === "gif" ? "image/gif" : ext === "svg" ? "image/svg+xml" : "image/jpeg";
    add("above", {}, (dt) => el(dt, "image", { source: d.image, type }));
  }
  if (d.percussionPictogram) {
    const pp = d.percussionPictogram;
    add("above", {}, (dt) => {
      const p = el(dt, "percussion");
      if (pp.type === "timpani") el(p, "timpani");
      else if (pp.type === "stick") {
        const [type, material] = pp.value.split(":");
        const s = el(p, "stick", { tip: pp.tip });
        el(s, "stick-type", {}, type);
        el(s, "stick-material", {}, material ?? "medium");
      } else if (pp.type === "beater") el(p, "beater", { tip: pp.tip }, pp.value);
      else el(p, pp.type, {}, pp.value);
    });
  }
  if (d.accordionRegistration) {
    const ar = d.accordionRegistration;
    add("above", {}, (dt) => {
      const a = el(dt, "accordion-registration");
      if (ar.high) el(a, "accordion-high");
      if (ar.middle) el(a, "accordion-middle", {}, ar.middle);
      if (ar.low) el(a, "accordion-low");
    });
  }
  if (d.scordatura) {
    add("above", {}, (dt) => {
      const s = el(dt, "scordatura");
      for (const acc of d.scordatura!) {
        const p = parsePitch(acc.pitch);
        const a = el(s, "accord", { string: acc.string });
        el(a, "tuning-step", {}, p.step);
        if (p.alter) el(a, "tuning-alter", {}, p.alter);
        el(a, "tuning-octave", {}, p.octave);
      }
    });
  }
  if (d.otherDirection) add("above", {}, (dt) => el(dt, "other-direction", {}, d.otherDirection));
  if (d.rawXml) add("above", {}, (dt) => importRaw(dt, d.rawXml!, ctx.where));

  if (d.sound) {
    if (groups.length) {
      groups[0].sound = { ...groups[0].sound, ...Object.fromEntries(Object.entries(soundAttrs(d.sound)).filter(([, v]) => v !== undefined)) };
      groups[0].soundSpec = d.sound;
    } else groups.push({ types: [], sound: soundAttrs(d.sound), soundSpec: d.sound });
  }
  return groups;
}

function emitSoundChildren(snd: XMLBuilder, spec: SoundSpec | undefined, ctx: Ctx) {
  if (!spec) return;
  if (spec.midiProgram !== undefined || spec.volume !== undefined || spec.midiChannel !== undefined) {
    const mi = el(snd, "midi-instrument", { id: ctx.info.instrumentId });
    if (spec.midiChannel !== undefined) el(mi, "midi-channel", {}, spec.midiChannel);
    if (spec.midiProgram !== undefined) el(mi, "midi-program", {}, spec.midiProgram);
    if (spec.volume !== undefined) el(mi, "volume", {}, spec.volume);
  }
  if (spec.swing) {
    const sw = el(snd, "swing");
    if (spec.swing === "straight") el(sw, "straight");
    else {
      el(sw, "first", {}, spec.swing.first);
      el(sw, "second", {}, spec.swing.second);
      if (spec.swing.swingType) el(sw, "swing-type", {}, spec.swing.swingType);
    }
  }
}

function hasSound(a: Attrs) {
  return Object.values(a).some((v) => v !== undefined);
}

function emitDirection(m: XMLBuilder, item: DirectionItem, ctx: Ctx) {
  for (const g of buildDirectionGroups(item, ctx)) {
    if (!g.types.length) {
      const snd = el(m, "sound", g.sound);
      emitSoundChildren(snd, g.soundSpec, ctx);
      continue;
    }
    const dir = el(m, "direction", { placement: g.placement, directive: item.spec.directive, system: item.spec.system });
    for (const t of g.types) t(el(dir, "direction-type"));
    const soundy = hasSound(g.sound) || !!g.soundSpec;
    if (item.offset) el(dir, "offset", { sound: soundy ? "yes" : undefined }, dv(ctx, item.offset));
    el(dir, "voice", {}, item.voice);
    if (ctx.info.staves > 1) el(dir, "staff", {}, item.staff);
    if (soundy) emitSoundChildren(el(dir, "sound", g.sound), g.soundSpec, ctx);
  }
}

function emitHarmony(m: XMLBuilder, item: HarmonyItem, ctx: Ctx) {
  const h = item.harmony;
  const hm = el(m, "harmony", { type: item.options.type, "print-frame": item.frame ? "yes" : undefined, "print-object": item.options.hidden ? "no" : undefined, placement: item.options.placement });
  if (h.numeral) {
    const n = el(hm, "numeral");
    el(n, "numeral-root", { text: h.numeral.text }, h.numeral.root);
    if (h.numeral.alter) el(n, "numeral-alter", {}, h.numeral.alter);
    if (item.options.key) {
      const k = el(n, "numeral-key");
      el(k, "numeral-fifths", {}, item.options.key.fifths);
      el(k, "numeral-mode", {}, item.options.key.mode === "minor" ? "minor" : "major");
    }
  } else if (h.root) {
    const r = el(hm, "root");
    el(r, "root-step", {}, h.root.step);
    if (h.root.alter) el(r, "root-alter", {}, h.root.alter);
  } else {
    el(hm, "function", {}, item.options.function ?? "");
  }
  const kindText = h.kindText ?? undefined;
  el(hm, "kind", { text: kindText, "parentheses-degrees": item.options.parentheses || undefined }, h.kind);
  if (h.inversion) el(hm, "inversion", {}, h.inversion);
  if (h.bass) {
    const b = el(hm, "bass");
    el(b, "bass-step", {}, h.bass.step);
    if (h.bass.alter) el(b, "bass-alter", {}, h.bass.alter);
  }
  for (const d of h.degrees) {
    const dg = el(hm, "degree", { "print-object": kindText !== undefined && kindText !== "" ? "no" : undefined });
    el(dg, "degree-value", {}, d.value);
    el(dg, "degree-alter", {}, d.alter);
    el(dg, "degree-type", {}, d.type);
  }
  if (item.frame) {
    const f = el(hm, "frame");
    el(f, "frame-strings", {}, item.frame.strings);
    el(f, "frame-frets", {}, item.frame.frets);
    if (item.frame.firstFret) el(f, "first-fret", {}, item.frame.firstFret);
    for (const n of item.frame.notes) {
      const fn = el(f, "frame-note");
      el(fn, "string", {}, n.string);
      el(fn, "fret", {}, n.fret);
      if (n.fingering) el(fn, "fingering", {}, n.fingering);
      if (n.barre) el(fn, "barre", { type: n.barre });
    }
  }
  if (item.offset) el(hm, "offset", {}, dv(ctx, item.offset));
  if (ctx.info.staves > 1) el(hm, "staff", {}, item.staff);
}

function emitFiguredBass(m: XMLBuilder, item: FiguredBassItem, ctx: Ctx) {
  const fb = el(m, "figured-bass", { parentheses: item.parentheses, placement: item.placement });
  for (const f of item.figures) {
    const fe = el(fb, "figure");
    if (f.prefix) el(fe, "prefix", {}, f.prefix);
    if (f.number) el(fe, "figure-number", {}, f.number);
    if (f.suffix) el(fe, "suffix", {}, f.suffix);
    if (f.extend) el(fe, "extend");
  }
  if (item.dur && !item.dur.isZero()) el(fb, "duration", {}, dv(ctx, item.dur));
}

function emitClef(parent: XMLBuilder, c: ClefDef, staff: number, info: PartInfo) {
  const ce = el(parent, "clef", { number: info.staves > 1 ? staff : undefined });
  el(ce, "sign", {}, c.sign);
  if (c.line !== undefined && c.sign !== "percussion" && c.sign !== "none" && c.sign !== "jianpu") el(ce, "line", {}, c.line);
  if (c.octaveChange) el(ce, "clef-octave-change", {}, c.octaveChange);
}

function emitKey(parent: XMLBuilder, k: KeySig) {
  const ke = el(parent, "key", { "print-object": k.hidden ? "no" : undefined });
  if (k.steps) {
    for (const s of k.steps) {
      el(ke, "key-step", {}, s.step);
      el(ke, "key-alter", {}, s.alter);
    }
    return;
  }
  el(ke, "fifths", {}, k.fifths);
  if (k.mode) el(ke, "mode", {}, k.mode);
}

// ---------------------------------------------------------------- notes

function articulationName(x: string, where: string): string {
  const n = ARTICULATIONS[x];
  if (!n) throw new InputError(`${where}: unknown articulation "${x}". Known: ${[...new Set(Object.values(ARTICULATIONS))].join(", ")} (aliases: marcato, portato, breath, >, ^, ., -)`);
  return n;
}

function emitArticulations(parent: XMLBuilder, list: NonNullable<NoteSpec["articulations"]>, where: string) {
  const a = el(parent, "articulations");
  for (const item of list) {
    const o = typeof item === "string" ? { type: item } : item;
    const name = articulationName(o.type, where);
    const at: Attrs = { placement: o.placement };
    if (name === "strong-accent") at.type = o.value === "down" ? "down" : "up";
    if (name === "other-articulation") at.smufl = o.smufl;
    const text = name === "breath-mark" || name === "caesura" ? o.value : name === "other-articulation" ? o.text ?? "" : undefined;
    el(a, name, at, text);
  }
}

function emitOrnaments(parent: XMLBuilder, it: NoteItem, where: string) {
  const list = it.spec.ornaments ?? [];
  if (!list.length && !it.wavy && it.spec.tremolo === undefined) return;
  const o = el(parent, "ornaments");
  for (const item of list) {
    const x = typeof item === "string" ? { type: item } : item;
    const name = ORNAMENTS[x.type];
    if (!name) throw new InputError(`${where}: unknown ornament "${x.type}". Known: ${[...new Set(Object.values(ORNAMENTS))].join(", ")} (aliases: trill, tr, prall, upper-mordent, lower-mordent)`);
    const at: Attrs = { placement: x.placement };
    if (name.includes("turn")) at.slash = x.slash;
    if (name === "mordent" || name === "inverted-mordent") {
      at.long = x.long;
      at.approach = x.approach;
      at.departure = x.departure;
    }
    if (name === "other-ornament") at.smufl = x.smufl;
    el(o, name, at, name === "other-ornament" ? x.text ?? "" : undefined);
    if (x.accidentalAbove) el(o, "accidental-mark", { placement: "above" }, x.accidentalAbove);
    if (x.accidentalBelow) el(o, "accidental-mark", { placement: "below" }, x.accidentalBelow);
  }
  if (it.wavy) el(o, "wavy-line", { type: it.wavy.type, number: it.wavy.number });
  const t = it.spec.tremolo;
  if (t !== undefined) {
    if (typeof t === "number") el(o, "tremolo", { type: "single" }, t);
    else el(o, "tremolo", { type: t.type }, t.marks ?? (t.type === "unmeasured" ? 0 : 3));
  }
}

function emitTechnical(parent: XMLBuilder, it: NoteItem, h: Head, first: boolean, where: string) {
  const list = [...(h.member?.technical ?? []), ...(first ? it.spec.technical ?? [] : [])];
  const fingering = h.member?.fingering ?? (first ? it.spec.fingering : undefined);
  const hasLines = first && (it.hammerOn || it.pullOff);
  if (!list.length && fingering === undefined && h.string === undefined && h.fret === undefined && !hasLines) return;
  const t = el(parent, "technical");
  if (fingering !== undefined) el(t, "fingering", {}, fingering);
  if (h.string !== undefined) el(t, "string", {}, h.string);
  if (h.fret !== undefined) el(t, "fret", {}, h.fret);
  if (first && it.hammerOn) el(t, "hammer-on", { type: it.hammerOn.type, number: it.hammerOn.number }, it.hammerOn.text ?? (it.hammerOn.type === "start" ? "H" : undefined));
  if (first && it.pullOff) el(t, "pull-off", { type: it.pullOff.type, number: it.pullOff.number }, it.pullOff.text ?? (it.pullOff.type === "start" ? "P" : undefined));
  for (const item of list) {
    const x = typeof item === "string" ? { type: item } : item;
    const raw = typeof item === "string" ? item : item.type;
    const name = TECHNICAL_ALIASES[raw] ?? raw;
    const place = { placement: x.placement };
    if (TECHNICAL_EMPTY.has(name)) el(t, name, place);
    else if (name === "harmonic") {
      const hm = el(t, "harmonic", place);
      el(hm, x.artificial || raw === "artificial-harmonic" ? "artificial" : "natural");
      if (x.pitch) el(hm, `${x.pitch}-pitch`);
    } else if (name === "fingering") el(t, "fingering", { ...place, substitution: x.substitution, alternate: x.alternate }, x.text ?? "");
    else if (name === "pluck" || name === "handbell") el(t, name, place, x.text ?? "");
    else if (name === "tap") el(t, "tap", { ...place, hand: x.hand }, x.text);
    else if (name === "bend") {
      const b = el(t, "bend");
      el(b, "bend-alter", {}, x.alter ?? 1);
      if (x.preBend) el(b, "pre-bend");
      else if (x.release) el(b, "release");
      if (x.withBar) el(b, "with-bar", {}, x.withBar);
    } else if (name === "hole") {
      const hl = el(t, "hole", place);
      if (x.text) el(hl, "hole-type", {}, x.text);
      el(hl, "hole-closed", { location: x.location }, x.closed ?? "yes");
    } else if (name === "arrow") {
      const a = el(t, "arrow", place);
      el(a, "arrow-direction", {}, x.direction ?? "up");
    } else if (name === "harmon-mute") {
      const hm = el(t, "harmon-mute", place);
      el(hm, "harmon-closed", { location: x.location }, x.closed ?? "yes");
    } else if (name === "other-technical") el(t, "other-technical", { ...place, smufl: x.smufl }, x.text ?? "");
    else if (name === "string" || name === "fret") el(t, name, place, x.text ?? "");
    else throw new InputError(`${where}: unknown technical mark "${raw}". Known: ${[...TECHNICAL_EMPTY, "harmonic", "fingering", "pluck", "tap", "bend", "hole", "arrow", "handbell", "harmon-mute", "other-technical", "string", "fret"].join(", ")}`);
  }
}

function fermataAttrs(f: NonNullable<NoteSpec["fermata"]>): { a: Attrs; text: string | undefined } {
  if (f === true) return { a: { type: "upright" }, text: undefined };
  if (typeof f === "string") return f === "inverted" ? { a: { type: "inverted" }, text: undefined } : { a: { type: "upright" }, text: f === "normal" ? undefined : f };
  if (f === false) return { a: {}, text: undefined };
  return { a: { type: f.inverted ? "inverted" : "upright" }, text: f.shape && f.shape !== "normal" ? f.shape : undefined };
}

function emitNotations(n: XMLBuilder, it: NoteItem, h: Head, hi: number, ctx: Ctx, extremes: { lo: number; hi: number }) {
  const first = hi === 0;
  const where = `${ctx.where} voice ${it.voice}`;
  const s = it.spec;
  const hasAny =
    h.tieStart || h.tieStop || h.letRing ||
    (first && (it.slurs.length || it.tuplets.length || it.glissando || it.slide || s.ornaments?.length || it.wavy || s.tremolo !== undefined || s.articulations?.length || (s.fermata !== undefined && s.fermata !== false) || s.rawNotations || it.hammerOn || it.pullOff || s.technical?.length || s.fingering !== undefined)) ||
    h.member?.technical?.length || h.member?.articulations?.length || h.member?.fingering !== undefined || h.string !== undefined || h.fret !== undefined ||
    (s.arpeggiate !== undefined && s.arpeggiate !== false);
  if (!hasAny) return;
  const no = el(n, "notations");
  if (h.tieStop && !h.letRing) el(no, "tied", { type: "stop" });
  if (h.tieStart) el(no, "tied", { type: "start" });
  if (h.letRing) el(no, "tied", { type: "let-ring" });
  if (first) {
    for (const sl of it.slurs) el(no, "slur", { type: sl.type, number: sl.number, placement: sl.placement, orientation: sl.orientation, "line-type": sl.lineType, color: sl.color });
    for (const t of [...it.tuplets].sort((a, b) => (a.type === "stop" ? 0 : 1) - (b.type === "stop" ? 0 : 1))) {
      const te = el(no, "tuplet", { type: t.type, number: t.number, bracket: t.bracket, "show-number": t.showNumber, "show-type": t.showType, placement: t.placement });
      if (t.showType && t.type === "start") {
        for (const [tag, count] of [["tuplet-actual", t.actual], ["tuplet-normal", t.normal]] as const) {
          const x = el(te, tag);
          el(x, "tuplet-number", {}, count);
          if (t.normalType) el(x, "tuplet-type", {}, t.normalType);
          for (let i = 0; i < (t.normalDots ?? 0); i++) el(x, "tuplet-dot");
        }
      }
    }
    if (it.glissando) el(no, "glissando", { type: it.glissando.type, number: it.glissando.number, "line-type": it.glissando.lineType ?? "wavy" }, it.glissando.text);
    if (it.slide) el(no, "slide", { type: it.slide.type, number: it.slide.number, "line-type": it.slide.lineType ?? "solid" }, it.slide.text);
    emitOrnaments(no, it, where);
  }
  emitTechnical(no, it, h, first, where);
  const arts = [...(h.member?.articulations ?? []), ...(first ? s.articulations ?? [] : [])];
  if (arts.length) emitArticulations(no, arts, where);
  if (first && s.fermata !== undefined && s.fermata !== false) {
    const f = fermataAttrs(s.fermata);
    el(no, "fermata", f.a, f.text);
  }
  if (s.arpeggiate !== undefined && s.arpeggiate !== false) {
    if (s.arpeggiate === "none") {
      const midi = h.soundingMidi ?? 0;
      if (midi === extremes.hi) el(no, "non-arpeggiate", { type: "top" });
      else if (midi === extremes.lo) el(no, "non-arpeggiate", { type: "bottom" });
    } else el(no, "arpeggiate", { direction: s.arpeggiate === true ? undefined : s.arpeggiate });
  }
  if (first && s.rawNotations) importRaw(no, s.rawNotations, where);
}

function emitNote(m: XMLBuilder, it: NoteItem, ctx: Ctx) {
  const s = it.spec;
  const midis = it.heads.map((h) => h.soundingMidi ?? 0);
  const extremes = { lo: Math.min(...midis), hi: Math.max(...midis) };
  it.heads.forEach((h, hi) => {
    const hidden = h.member?.hidden ?? s.hidden;
    const n = el(m, "note", {
      "print-object": hidden ? "no" : undefined,
      dynamics: s.velocity !== undefined ? round((s.velocity / 90) * 100) : undefined,
      color: h.member?.color ?? s.color,
      id: hi === 0 ? s.id : undefined,
    });
    if (it.grace) el(n, "grace", { slash: it.grace.slash ? "yes" : undefined });
    else if (it.cue) el(n, "cue");
    if (hi > 0) el(n, "chord");
    if (h.kind === "pitch") {
      const p = el(n, "pitch");
      el(p, "step", {}, h.pitch!.step);
      if (h.pitch!.alter) el(p, "alter", {}, h.pitch!.alter);
      el(p, "octave", {}, h.pitch!.octave);
    } else if (h.kind === "unpitched") {
      const u = el(n, "unpitched");
      el(u, "display-step", {}, h.display!.step);
      el(u, "display-octave", {}, h.display!.octave);
    } else {
      const r = el(n, "rest", { measure: h.measureRest ? "yes" : undefined });
      if (h.display) {
        el(r, "display-step", {}, h.display.step);
        el(r, "display-octave", {}, h.display.octave);
      }
    }
    if (!it.grace) el(n, "duration", {}, dv(ctx, it.dur));
    if (!it.cue) {
      if (h.tieStop && !h.letRing) el(n, "tie", { type: "stop" });
      if (h.tieStart) el(n, "tie", { type: "start" });
    }
    if (h.instrumentId) el(n, "instrument", { id: h.instrumentId });
    el(n, "voice", {}, it.voice);
    if (it.type && !h.measureRest) {
      const size = h.member?.size ?? s.size ?? (it.cue ? "cue" : undefined);
      el(n, "type", { size }, it.type);
      for (let i = 0; i < it.dots; i++) el(n, "dot");
    }
    if (h.accidental?.value) {
      const a = h.accidental;
      el(n, "accidental", { cautionary: a.cautionary || undefined, editorial: a.editorial || undefined, parentheses: a.parentheses, bracket: a.bracket, size: a.size, smufl: a.smufl }, a.value);
    }
    if (it.timeMod) {
      const tm = el(n, "time-modification");
      el(tm, "actual-notes", {}, it.timeMod.actual);
      el(tm, "normal-notes", {}, it.timeMod.normal);
      if (it.timeMod.normalType) {
        el(tm, "normal-type", {}, it.timeMod.normalType);
        for (let i = 0; i < (it.timeMod.normalDots ?? 0); i++) el(tm, "normal-dot");
      }
    }
    if (it.stem && h.kind !== "rest") el(n, "stem", {}, it.stem);
    if (h.notehead) el(n, "notehead", { filled: h.notehead.filled, parentheses: h.notehead.parentheses, smufl: h.notehead.smufl }, h.notehead.type);
    if (ctx.info.staves > 1) el(n, "staff", {}, it.staff);
    if (hi === 0 && it.beams) it.beams.forEach((b, i) => el(n, "beam", { number: i + 1 }, b));
    emitNotations(n, it, h, hi, ctx, extremes);
    if (hi === 0) {
      for (const l of it.lyrics) {
        const ly = el(n, "lyric", { number: l.verse, name: l.name, placement: l.placement, color: l.color });
        if (l.hum) el(ly, "humming");
        else if (l.laugh) el(ly, "laughing");
        else {
          l.syllables.forEach((syl, k) => {
            if (k > 0) el(ly, "elision");
            if (syl.syllabic) el(ly, "syllabic", {}, syl.syllabic);
            el(ly, "text", { "font-style": l.italic ? "italic" : undefined }, syl.text);
          });
          if (l.extend) el(ly, "extend", { type: l.extendType });
        }
      }
      for (const verse of it.lyricExtendStops) el(el(n, "lyric", { number: verse }), "extend", { type: "stop" });
    }
  });
}

// ---------------------------------------------------------------- measures

function emitAttributes(m: XMLBuilder, mir: MeasureIR, prev: MeasureIR | undefined, ctx: Ctx) {
  const { info, g } = ctx;
  const first = mir.index === 0;
  const clefs = [...mir.clefChanges.entries()].sort((a, b) => a[0] - b[0]);
  const staffLinesChanged = mir.staffLines !== undefined && mir.staffLines !== prev?.staffLines;
  const styles: ((a: XMLBuilder) => void)[] = [];
  if (g.spec?.multiRest) styles.push((a) => el(el(a, "measure-style"), "multiple-rest", {}, g.spec!.multiRest!));
  if (mir.slashes !== (prev?.slashes ?? false)) {
    if (prev?.slashes) styles.push((a) => el(el(a, "measure-style"), "slash", { type: "stop" }));
    const mode = mir.slashes;
    if (mode) styles.push((a) => el(el(a, "measure-style"), "slash", { type: "start", "use-stems": mode === "rhythm" ? "yes" : "no" }));
  }
  if (mir.measureRepeat && !prev?.measureRepeat) styles.push((a) => el(el(a, "measure-style"), "measure-repeat", { type: "start", slashes: 1 }, 1));
  if (!mir.measureRepeat && prev?.measureRepeat) styles.push((a) => el(el(a, "measure-style"), "measure-repeat", { type: "stop" }, ""));
  const needs = first || mir.keyChanged || g.timeChanged || clefs.length || staffLinesChanged || styles.length;
  if (!needs) return;
  const a = el(m, "attributes");
  if (first) el(a, "divisions", {}, ctx.divisions);
  if (first || mir.keyChanged) emitKey(a, mir.writtenKey);
  if (first || g.timeChanged) {
    const t = el(a, "time", { symbol: g.time.symbol, "print-object": g.time.hidden ? "no" : undefined });
    if (g.time.senza) el(t, "senza-misura");
    else {
      el(t, "beats", {}, g.time.beats.join("+"));
      el(t, "beat-type", {}, g.time.beatType);
    }
  }
  if (first && info.staves > 1) el(a, "staves", {}, info.staves);
  for (const [staff, c] of clefs) emitClef(a, c, staff, info);
  if (first || staffLinesChanged) {
    for (let s = 1; s <= info.staves; s++) {
      const clef = info.clefs[s - 1];
      const isTab = clef.sign === "TAB" && info.tab;
      const lines = mir.staffLines ?? (isTab ? info.tab!.tuning.length : info.staffLines);
      if (!isTab && lines === undefined) continue;
      const sd = el(a, "staff-details", { number: info.staves > 1 ? s : undefined, "show-frets": isTab ? "numbers" : undefined });
      if (lines !== undefined) el(sd, "staff-lines", {}, lines);
      if (isTab && first) {
        info.tab!.tuning.forEach((p, i) => {
          const st = el(sd, "staff-tuning", { line: i + 1 });
          el(st, "tuning-step", {}, p.step);
          if (p.alter) el(st, "tuning-alter", {}, p.alter);
          el(st, "tuning-octave", {}, p.octave);
        });
        if (info.tab!.capo) el(sd, "capo", {}, info.tab!.capo);
      }
    }
  }
  if (first && info.transpose) {
    const t = el(a, "transpose");
    el(t, "diatonic", {}, info.transpose.diatonic);
    el(t, "chromatic", {}, info.transpose.chromatic);
    if (info.transpose.octave) el(t, "octave-change", {}, info.transpose.octave);
    if (info.transpose.double) el(t, "double");
  }
  for (const s of styles) s(a);
}

function endingText(num: string) {
  return num
    .split(",")
    .map((s) => `${s.trim()}.`)
    .join(" ");
}

function emitBarlines(m: XMLBuilder, g: GlobalIR, isLast: boolean, where: "left" | "right") {
  const s = g.spec;
  const ending = s?.ending === undefined ? undefined : typeof s.ending === "string" ? { number: s.ending, type: "start-stop" as const, text: undefined } : s.ending;
  if (where === "left") {
    const endStart = ending && ending.type.startsWith("start");
    if (!s?.repeatStart && !endStart && !s?.leftBarline) return;
    const b = el(m, "barline", { location: "left" });
    const style = s?.leftBarline ? BAR_STYLE[s.leftBarline] ?? s.leftBarline : s?.repeatStart ? "heavy-light" : undefined;
    if (style) el(b, "bar-style", {}, style);
    if (endStart) el(b, "ending", { number: ending!.number, type: "start" }, ending!.text ?? endingText(ending!.number));
    if (s?.repeatStart) el(b, "repeat", { direction: "forward" });
    return;
  }
  const endStop = ending && (ending.type.endsWith("stop") || ending.type.endsWith("discontinue")) ? (ending.type.endsWith("stop") ? "stop" : "discontinue") : undefined;
  const style = s?.barline ? BAR_STYLE[s.barline] ?? s.barline : s?.repeatEnd ? "light-heavy" : isLast ? "light-heavy" : undefined;
  if (!style && !endStop && !s?.repeatEnd && !s?.fermataBarline) return;
  const b = el(m, "barline", { location: "right" });
  if (style) el(b, "bar-style", {}, style);
  if (s?.fermataBarline) el(b, "fermata", { type: "upright" });
  if (endStop) el(b, "ending", { number: ending!.number, type: endStop });
  if (s?.repeatEnd) el(b, "repeat", { direction: "backward", times: typeof s.repeatEnd === "number" ? s.repeatEnd : undefined });
}

function emitItem(m: XMLBuilder, it: Item, ctx: Ctx) {
  switch (it.kind) {
    case "note":
      emitNote(m, it, ctx);
      break;
    case "direction":
      emitDirection(m, it, ctx);
      break;
    case "harmony":
      emitHarmony(m, it, ctx);
      break;
    case "figured-bass":
      emitFiguredBass(m, it, ctx);
      break;
    case "clef":
      emitClef(el(m, "attributes"), it.clef, it.staff, ctx.info);
      break;
    case "skip": {
      const f = el(m, "forward");
      el(f, "duration", {}, dv(ctx, it.dur));
      el(f, "voice", {}, it.voice);
      if (ctx.info.staves > 1) el(f, "staff", {}, it.staff);
      break;
    }
    case "raw":
      importRaw(m, it.xml, ctx.where);
      break;
  }
}

// ---------------------------------------------------------------- score header

/** Default spacing in tenths (40 = one staff height). */
const LAYOUT = { systemDistance: 150, topSystemDistance: 100, staffDistance: 90 };

/** How far (tenths) the page-1 credits reach below the top margin: title 22pt, subtitle 14pt, etc. */
function creditDepth(meta: ResolvedScore["doc"]["meta"]): number {
  let d = 0;
  if (meta.title) d = Math.max(d, 45);
  if (meta.subtitle) d = Math.max(d, 90);
  if (meta.dedication) d = Math.max(d, 115);
  if (meta.composer || meta.lyricist) d = Math.max(d, 125);
  if (meta.arranger) d = Math.max(d, 150);
  return d;
}

const PAGE_SIZES: Record<string, [number, number]> = { letter: [215.9, 279.4], a4: [210, 297], tabloid: [279.4, 431.8], a3: [297, 420] };

function emitHeader(root: XMLBuilder, r: ResolvedScore) {
  const { meta, settings } = r.doc;
  if (meta.title || meta.workNumber || meta.opus) {
    const w = el(root, "work");
    if (meta.workNumber || meta.opus) el(w, "work-number", {}, meta.workNumber ?? meta.opus!);
    if (meta.title) el(w, "work-title", {}, meta.title);
  }
  if (meta.movementNumber) el(root, "movement-number", {}, meta.movementNumber);
  if (meta.movementTitle || meta.title) el(root, "movement-title", {}, meta.movementTitle ?? meta.title!);
  const id = el(root, "identification");
  if (meta.composer) el(id, "creator", { type: "composer" }, meta.composer);
  if (meta.lyricist) el(id, "creator", { type: "lyricist" }, meta.lyricist);
  if (meta.arranger) el(id, "creator", { type: "arranger" }, meta.arranger);
  if (meta.copyright) el(id, "rights", {}, meta.copyright);
  const enc = el(id, "encoding");
  el(enc, "software", {}, "musicxml-mcp");
  el(enc, "encoding-date", {}, new Date().toISOString().slice(0, 10));
  el(enc, "supports", { element: "accidental", type: "yes" });
  if (settings.autoBeam !== false) el(enc, "supports", { element: "beam", type: "yes" });
  // No <supports element="print" attribute="new-system"...>: that would claim every system break is
  // encoded, and Finale then lays out only the few breaks the user asked for (cramming whole sections
  // onto one system). Our breaks are hints; applications add their own in between.

  const staffMm = settings.staffSize ?? 7;
  const tenths = (mm: number) => round((mm * 40) / staffMm);
  let [pw, ph] = PAGE_SIZES[settings.pageSize ?? "letter"];
  if (settings.landscape) [pw, ph] = [ph, pw];
  const margin = 15;
  const defaults = el(root, "defaults");
  const sc = el(defaults, "scaling");
  el(sc, "millimeters", {}, staffMm);
  el(sc, "tenths", {}, 40);
  const pl = el(defaults, "page-layout");
  el(pl, "page-height", {}, tenths(ph));
  el(pl, "page-width", {}, tenths(pw));
  const pm = el(pl, "page-margins", { type: "both" });
  for (const side of ["left", "right", "top", "bottom"]) el(pm, `${side}-margin`, {}, tenths(margin));
  // Without these, importers fall back to tight defaults that don't leave room for chord symbols,
  // rehearsal marks, ledger lines and dynamics between staves and systems.
  const sl = el(defaults, "system-layout");
  el(sl, "system-distance", {}, LAYOUT.systemDistance);
  el(sl, "top-system-distance", {}, LAYOUT.topSystemDistance);
  el(el(defaults, "staff-layout"), "staff-distance", {}, LAYOUT.staffDistance);
  if (settings.musicFont) el(defaults, "music-font", { "font-family": settings.musicFont });
  if (settings.textFont) el(defaults, "word-font", { "font-family": settings.textFont });

  const W = tenths(pw);
  const H = tenths(ph);
  const M = tenths(margin);
  const credit = (type: string, text: string, a: Attrs) => {
    const c = el(root, "credit", { page: 1 });
    el(c, "credit-type", {}, type);
    el(c, "credit-words", a, text);
  };
  if (meta.title) credit("title", meta.title, { "default-x": round(W / 2), "default-y": round(H - M), justify: "center", valign: "top", "font-size": 22 });
  if (meta.subtitle) credit("subtitle", meta.subtitle, { "default-x": round(W / 2), "default-y": round(H - M - 60), justify: "center", valign: "top", "font-size": 14 });
  if (meta.dedication) credit("dedication", meta.dedication, { "default-x": round(W / 2), "default-y": round(H - M - 95), justify: "center", valign: "top", "font-size": 10, "font-style": "italic" });
  if (meta.composer) credit("composer", meta.composer, { "default-x": round(W - M), "default-y": round(H - M - 120), justify: "right", valign: "bottom", "font-size": 11 });
  if (meta.arranger) credit("arranger", `arr. ${meta.arranger}`, { "default-x": round(W - M), "default-y": round(H - M - 145), justify: "right", valign: "bottom", "font-size": 10 });
  if (meta.lyricist) credit("lyricist", meta.lyricist, { "default-x": M, "default-y": round(H - M - 120), justify: "left", valign: "bottom", "font-size": 10 });
  if (meta.copyright) credit("rights", meta.copyright, { "default-x": round(W / 2), "default-y": M, justify: "center", valign: "bottom", "font-size": 8 });
}

function emitPartList(root: XMLBuilder, r: ResolvedScore) {
  const pl = el(root, "part-list");
  const idx = new Map(r.parts.map((p, i) => [p.info.id, i]));
  const groups = r.doc.groups.map((g, gi) => {
    const ids = g.parts.map((id) => {
      const i = idx.get(id);
      if (i === undefined) throw new InputError(`groups[${gi}]: unknown part id "${id}"`);
      return i;
    });
    return { g, first: Math.min(...ids), last: Math.max(...ids), number: gi + 1 };
  });
  r.parts.forEach(({ info }, i) => {
    for (const grp of groups.filter((x) => x.first === i).sort((a, b) => b.last - a.last)) {
      const pg = el(pl, "part-group", { type: "start", number: grp.number });
      if (grp.g.name) el(pg, "group-name", {}, grp.g.name);
      if (grp.g.abbreviation) el(pg, "group-abbreviation", {}, grp.g.abbreviation);
      el(pg, "group-symbol", {}, grp.g.symbol ?? "bracket");
      el(pg, "group-barline", {}, grp.g.barline ?? "yes");
    }
    const sp = el(pl, "score-part", { id: info.id });
    el(sp, "part-name", { "print-object": info.hideName ? "no" : undefined }, info.name);
    if (info.abbreviation) el(sp, "part-abbreviation", { "print-object": info.hideName ? "no" : undefined }, info.abbreviation);
    if (info.percussion) {
      for (const p of info.percussion) {
        const si = el(sp, "score-instrument", { id: p.id });
        el(si, "instrument-name", {}, p.name);
      }
      for (const p of info.percussion) {
        const mi = el(sp, "midi-instrument", { id: p.id });
        el(mi, "midi-channel", {}, 10);
        el(mi, "midi-program", {}, 1);
        el(mi, "midi-unpitched", {}, p.midi + 1);
        if (info.volume !== undefined) el(mi, "volume", {}, info.volume);
        if (info.pan !== undefined) el(mi, "pan", {}, info.pan);
      }
    } else {
      const si = el(sp, "score-instrument", { id: info.instrumentId });
      el(si, "instrument-name", {}, info.name);
      if (info.sound) el(si, "instrument-sound", {}, info.sound);
      if (info.solo === "solo") el(si, "solo");
      else if (typeof info.solo === "number") el(si, "ensemble", {}, info.solo || "");
      const mi = el(sp, "midi-instrument", { id: info.instrumentId });
      el(mi, "midi-channel", {}, info.channel);
      if (info.program) el(mi, "midi-program", {}, info.program);
      if (info.volume !== undefined) el(mi, "volume", {}, info.volume);
      if (info.pan !== undefined) el(mi, "pan", {}, info.pan);
    }
    for (const grp of groups.filter((x) => x.last === i).sort((a, b) => a.first - b.first).reverse()) el(pl, "part-group", { type: "stop", number: grp.number });
  });
}

export function emitScore(r: ResolvedScore): string {
  const doc = create({ version: "1.0", encoding: "UTF-8", standalone: false }).dtd({
    pubID: "-//Recordare//DTD MusicXML 4.0 Partwise//EN",
    sysID: "http://www.musicxml.org/dtds/partwise.dtd",
  });
  const root = doc.ele("score-partwise", { version: "4.0" });
  emitHeader(root, r);
  emitPartList(root, r);
  const last = r.globals.length - 1;
  // Push the first system below the title block (plus room for tempo/rehearsal marks above it).
  const depth = creditDepth(r.doc.meta);
  const firstTop = depth ? depth + LAYOUT.topSystemDistance : undefined;
  r.parts.forEach(({ info, measures, divisions }, pi) => {
    const part = el(root, "part", { id: info.id });
    measures.forEach((mir, mi) => {
      const g = r.globals[mi];
      const ctx: Ctx = { info, divisions, g, where: `m.${mi + 1} (${info.id})` };
      const m = el(part, "measure", { number: g.number, implicit: g.implicit ? "yes" : undefined, width: g.spec?.width });
      const top = pi === 0 && mi === 0 ? firstTop : undefined;
      if (g.spec?.systemBreak || g.spec?.pageBreak || top) {
        const pr = el(m, "print", { "new-system": g.spec?.systemBreak ? "yes" : undefined, "new-page": g.spec?.pageBreak ? "yes" : undefined });
        if (top) el(el(pr, "system-layout"), "top-system-distance", {}, top);
      }
      emitBarlines(m, g, mi === last, "left");
      emitAttributes(m, mir, measures[mi - 1], ctx);
      if (mir.rawXml) importRaw(m, mir.rawXml, ctx.where);
      mir.voices.forEach((v, vi) => {
        if (vi > 0) {
          const back = mir.voices[vi - 1].end;
          if (back.gt(Frac.ZERO)) el(el(m, "backup"), "duration", {}, dv(ctx, back));
        }
        for (const it of v.items) emitItem(m, it, ctx);
      });
      emitBarlines(m, g, mi === last, "right");
    });
  });
  return doc.end({ prettyPrint: true });
}
