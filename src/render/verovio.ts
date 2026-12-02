import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import createVerovioModule from "verovio/wasm";
import { VerovioToolkit } from "verovio/esm";
import { Resvg } from "@resvg/resvg-js";
// @ts-expect-error no type declarations
import wawoff2 from "wawoff2";
import { homeDir } from "../model/store.js";
import { applySwing, swingOf } from "./midi.js";
import { applyExpression, performance } from "./expression.js";
import type { ResolvedScore } from "../compile/resolve.js";

let toolkit: Promise<VerovioToolkit> | undefined;

function getToolkit(): Promise<VerovioToolkit> {
  toolkit ??= (async () => new VerovioToolkit(await createVerovioModule()))();
  return toolkit;
}

// Renders are serialized because the toolkit is stateful.
let queue: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

const FONT_FACE_RE = /@font-face\s*\{\s*font-family:\s*'([^']+)';\s*src:\s*url\(data:application\/font-woff2;charset=utf-8;base64,([^)]+)\)[^}]*\}/g;

/** Verovio embeds its SMuFL text font as WOFF2, which resvg can't read; cache a TTF copy on disk. */
async function extractFonts(svg: string): Promise<{ svg: string; fonts: string[] }> {
  const dir = join(homeDir(), "cache");
  const fonts: string[] = [];
  const matches = [...svg.matchAll(FONT_FACE_RE)];
  for (const m of matches) {
    const file = join(dir, `${m[1]}.ttf`);
    if (!existsSync(file)) {
      mkdirSync(dir, { recursive: true });
      const ttf: Uint8Array = await wawoff2.decompress(Buffer.from(m[2], "base64"));
      writeFileSync(file, ttf);
    }
    fonts.push(file);
  }
  return { svg: svg.replace(FONT_FACE_RE, ""), fonts };
}

/** Verovio omits the space between tempo text and the metronome glyph; add one for legibility. */
function spaceTempoGlyphs(svg: string): string {
  return svg.replace(/class="tempo"[\s\S]*?<\/text>/g, (block) =>
    block.replace(
      /(<tspan font-size="([\d.]+px)">[^<]*\S<\/tspan>(?:\s*<\/tspan>)*\s*<tspan[^>]*class="rend">\s*<tspan[^>]*class="text">\s*)(<tspan font-family="Leipzig")/,
      (_m, before: string, size: string, glyph: string) => `${before}<tspan font-size="${size}">\u00a0\u00a0</tspan>${glyph}`,
    ),
  );
}

/**
 * Works around Verovio import gaps so the preview matches what the MusicXML means. Only the
 * preview is affected; exports keep the full markup.
 * - Verovio ignores print-object="no" on <degree> and appends the alteration to the kind text,
 *   so "G7(#9)" (kind text + hidden #9 degree) would be drawn as "G7(#9)(♯9)".
 */
export function previewXml(xml: string): string {
  xml = xml.replace(/<degree\b[^>]*\bprint-object="no"[^>]*>[\s\S]*?<\/degree>/g, "");
  return drawSlashes(placeJumpsInOwnMeasure(xml));
}

/**
 * Verovio attaches a direction that follows the last note of a measure to the next barline and draws it
 * over the next measure, so To Coda / D.S. / D.C. / Fine appear one measure late. Move them in front of
 * the measure's last note (not a chord member) so they are drawn in their own measure.
 */
function placeJumpsInOwnMeasure(xml: string): string {
  return xml.replace(/<measure\b[\s\S]*?<\/measure>/g, (meas) => {
    const m = /<direction\b(?:(?!<\/direction>)[\s\S])*?<sound\b[^>]*\b(?:tocoda|dalsegno|dacapo|fine)=[\s\S]*?<\/direction>/.exec(meas);
    if (!m || !/^\s*(<backup>|<barline location="right"|<\/measure>)/.test(meas.slice(m.index + m[0].length))) return meas;
    let at = -1;
    for (const n of meas.slice(0, m.index).matchAll(/<note[\s>][\s\S]*?<\/note>/g)) if (!n[0].includes("<chord/>")) at = n.index!;
    if (at < 0) return meas;
    return meas.slice(0, at) + m[0] + meas.slice(at, m.index) + meas.slice(m.index + m[0].length);
  });
}

const TYPE_NAMES: Record<number, string> = { 1: "whole", 2: "half", 4: "quarter", 8: "eighth", 16: "16th" };
const ITEM = /<(note|backup|forward|direction|harmony|figured-bass|attributes|print|barline|sound)\b[^>]*\/>|<(note|backup|forward|direction|harmony|figured-bass|attributes|print|barline|sound)\b[\s\S]*?<\/\2>/g;

/**
 * Verovio doesn't import <measure-style><slash>, so slash sections show their playback notes. Replace
 * the notes of slashed measures with one slash per beat, keeping chord symbols and directions (moved to
 * the beat they fall in). Rhythmic slashes (use-stems="yes") keep the first voice's rhythm with slash
 * noteheads instead.
 */
function drawSlashes(xml: string): string {
  if (!xml.includes('<slash type="start"')) return xml;
  return xml.replace(/<part id="[^"]*">[\s\S]*?<\/part>/g, (part) => {
    let divisions = 1;
    let beats = 4;
    let beatType = 4;
    let clef = "G";
    let multiStaff = false;
    let mode: "" | "beat" | "rhythm" = "";
    return part.replace(/<measure\b[^>]*>[\s\S]*?<\/measure>/g, (meas) => {
      const d = /<divisions>(\d+)<\/divisions>/.exec(meas);
      if (d) divisions = Number(d[1]);
      const t = /<beats>(\d+)<\/beats>\s*<beat-type>(\d+)<\/beat-type>/.exec(meas);
      if (t) [beats, beatType] = [Number(t[1]), Number(t[2])];
      const c = /<clef\b[^>]*>\s*<sign>(\w+)<\/sign>(?:\s*<line>(\d)<\/line>)?/.exec(meas);
      if (c) clef = c[1] + (c[2] ?? "");
      if (/<staves>[2-9]<\/staves>/.test(meas)) multiStaff = true;
      for (const [, type, stems] of meas.matchAll(/<slash type="(start|stop)"(?:[^>]*\buse-stems="(yes|no)")?/g)) mode = type === "stop" ? "" : stems === "yes" ? "rhythm" : "beat";
      if (!mode || multiStaff) return meas;
      if (mode === "rhythm") return rhythmMeasure(meas, clef);
      return TYPE_NAMES[beatType] ? slashMeasure(meas, (divisions * 4) / beatType, beats, beatType, clef) : meas;
    });
  });
}

/** Where a slash notehead sits on the staff for the current clef (middle line). */
function slashPosition(clef: string): string {
  const pos = clef === "percussion" ? undefined : ({ F4: ["D", 3], C3: ["C", 4], C4: ["A", 3] } as Record<string, [string, number]>)[clef] ?? ["B", 4];
  return pos ? `<pitch><step>${pos[0]}</step><octave>${pos[1]}</octave></pitch>` : "<unpitched><display-step>B</display-step><display-octave>4</display-octave></unpitched>";
}

/**
 * Rhythmic slashes: the first voice's notes become stemmed slashes on the middle line (chord members,
 * grace notes and other voices are dropped); chord symbols and directions move in front of the note
 * they fall on.
 */
function rhythmMeasure(meas: string, clef: string): string {
  const open = /^<measure\b[^>]*>/.exec(meas)![0];
  const where = slashPosition(clef);
  const head: string[] = [];
  const tail: string[] = [];
  const notes: { t: number; xml: string; before: string[] }[] = [];
  const loose: { t: number; xml: string }[] = [];
  let voice: string | undefined;
  let t = 0;
  for (const [item, a, b] of meas.slice(open.length).matchAll(ITEM)) {
    const name = a ?? b;
    const dur = Number(/<duration>(\d+)<\/duration>/.exec(item)?.[1] ?? 0);
    if (name === "note") {
      const chord = item.includes("<chord/>");
      const grace = item.includes("<grace");
      const v = /<voice>([^<]+)<\/voice>/.exec(item)?.[1];
      voice ??= v;
      if (!chord && !grace && v === voice) {
        let n = item;
        if (!n.includes("<rest")) {
          n = n
            .replace(/<pitch>[\s\S]*?<\/pitch>|<unpitched>[\s\S]*?<\/unpitched>|<unpitched\/>/, where)
            .replace(/<accidental\b[^>]*>[\s\S]*?<\/accidental>/, "")
            .replace(/<stem\b[^>]*>[\s\S]*?<\/stem>/, "")
            .replace(/<notehead\b[^>]*>[\s\S]*?<\/notehead>/, "");
          const at = n.search(/<staff>|<beam\b|<notations>|<lyric\b|<\/note>/);
          n = n.slice(0, at) + "<stem>up</stem><notehead>slash</notehead>" + n.slice(at);
        }
        notes.push({ t, xml: n, before: [] });
      }
      if (!chord && !grace) t += dur;
    } else if (name === "backup") t -= dur;
    else if (name === "forward") t += dur;
    else if (name === "attributes" || name === "print" || (name === "barline" && !item.includes('location="right"'))) head.push(item);
    else if (name === "barline") tail.push(item);
    else {
      const offset = Number(/<offset[^>]*>(-?\d+)<\/offset>/.exec(item)?.[1] ?? 0);
      loose.push({ t: t + offset, xml: item.replace(/<offset[^>]*>-?\d+<\/offset>/, "") });
    }
  }
  const after: string[] = [];
  for (const it of loose) {
    let k = -1;
    for (let i = 0; i < notes.length; i++) if (notes[i].t <= it.t) k = i;
    if (k < 0 && notes.length) k = 0;
    if (k < 0) after.push(it.xml);
    else notes[k].before.push(it.xml);
  }
  return open + head.join("") + notes.map((n) => n.before.join("") + n.xml).join("") + after.join("") + tail.join("") + "</measure>";
}

function slashMeasure(meas: string, beatDiv: number, beats: number, beatType: number, clef: string): string {
  const open = /^<measure\b[^>]*>/.exec(meas)![0];
  const head: string[] = [];
  const tail: string[] = [];
  const timed: string[][] = Array.from({ length: beats }, () => []);
  let t = 0;
  for (const [item, a, b] of meas.slice(open.length).matchAll(ITEM)) {
    const name = a ?? b;
    const dur = Number(/<duration>(\d+)<\/duration>/.exec(item)?.[1] ?? 0);
    if (name === "note") {
      if (!item.includes("<chord/>") && !item.includes("<grace")) t += dur;
    } else if (name === "backup") t -= dur;
    else if (name === "forward") t += dur;
    else if (name === "attributes" || name === "print" || (name === "barline" && !item.includes('location="right"'))) head.push(item);
    else if (name === "barline") tail.push(item);
    else {
      const offset = Number(/<offset[^>]*>(-?\d+)<\/offset>/.exec(item)?.[1] ?? 0);
      const beat = Math.min(beats - 1, Math.max(0, Math.floor((t + offset) / beatDiv)));
      timed[beat].push(item.replace(/<offset[^>]*>-?\d+<\/offset>/, ""));
    }
  }
  const where = slashPosition(clef);
  const slash = `<note>${where}<duration>${beatDiv}</duration><voice>1</voice><type>${TYPE_NAMES[beatType]}</type><stem>none</stem><notehead>slash</notehead></note>`;
  return open + head.join("") + timed.map((items) => items.join("") + slash).join("") + tail.join("") + "</measure>";
}

const SHARP_SPELLING: [string, number][] = [["C", 0], ["C", 1], ["D", 0], ["D", 1], ["E", 0], ["F", 0], ["F", 1], ["G", 0], ["G", 1], ["A", 0], ["A", 1], ["B", 0]];

/**
 * Verovio's MIDI writer ignores <midi-unpitched> and plays every unpitched note as key 0. Rewrite
 * unpitched notes as pitched notes on their General MIDI drum key (the part is already on channel 10)
 * so the drums sound right. Only the MIDI export uses this.
 *
 * Verovio also applies D.S./D.C./To Coda/Fine by musical convention (a To Coda fires after the D.S.)
 * and misreads the spec's time-only on them, so strip time-only from jump sounds.
 */
export function midiXml(xml: string): string {
  xml = xml.replace(/<sound\b[^>]*>/g, (tag) => (/\b(tocoda|dalsegno|dacapo|fine)=/.test(tag) ? tag.replace(/\s+time-only="[^"]*"/, "") : tag));
  const keys = new Map<string, number>();
  for (const m of xml.matchAll(/<midi-instrument id="([^"]+)">([\s\S]*?)<\/midi-instrument>/g)) {
    const n = /<midi-unpitched>(\d+)<\/midi-unpitched>/.exec(m[2]);
    if (n) keys.set(m[1], Number(n[1]) - 1);
  }
  if (!keys.size) return xml;
  return xml.replace(/<note\b[^>]*>[\s\S]*?<\/note>/g, (note) => {
    const id = /<instrument id="([^"]+)"\/>/.exec(note)?.[1];
    const key = id === undefined ? undefined : keys.get(id);
    if (key === undefined) return note;
    const [step, alter] = SHARP_SPELLING[key % 12];
    const pitch = `<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ""}<octave>${Math.floor(key / 12) - 1}</octave></pitch>`;
    return note.replace(/<unpitched>[\s\S]*?<\/unpitched>|<unpitched\/>/, pitch);
  });
}

export interface RenderOptions {
  /** Measure range like "1-8" (1-based positions). */
  measures?: string;
  /** First page to return (1-based). */
  page?: number;
  maxPages?: number;
  /** Output PNG width in pixels. */
  width?: number;
  /** Verovio zoom percentage (default 40). */
  scale?: number;
  /** "auto" lays systems out automatically (ignoring systemBreak/pageBreak); "encoded" uses only the score's system breaks. */
  breaks?: "auto" | "encoded" | "none";
}

export interface RenderedPage {
  page: number;
  svg: string;
  png: Buffer;
}

export async function renderScore(xml: string, opts: RenderOptions = {}): Promise<{ pages: RenderedPage[]; pageCount: number; log: string }> {
  const tk = await getToolkit();
  return exclusive(async () => {
    tk.setOptions({
      pageWidth: 2100,
      pageHeight: 2970,
      pageMarginLeft: 60,
      pageMarginRight: 60,
      pageMarginTop: 60,
      pageMarginBottom: 60,
      scale: opts.scale ?? 40,
      adjustPageHeight: true,
      footer: "none",
      // Verovio's "line" mode = encoded system breaks, automatic page breaks.
      breaks: opts.breaks === "encoded" ? "line" : opts.breaks ?? "auto",
      mnumInterval: 1,
    });
    if (!tk.loadData(previewXml(xml))) throw new Error(`Verovio could not load the MusicXML: ${tk.getLog()}`);
    if (opts.measures) {
      tk.select({ measureRange: opts.measures.replace(/\s+/g, "") });
      tk.redoLayout();
    }
    const pageCount = tk.getPageCount();
    const first = Math.min(Math.max(opts.page ?? 1, 1), Math.max(pageCount, 1));
    const last = Math.min(pageCount, first + (opts.maxPages ?? 2) - 1);
    const pages: RenderedPage[] = [];
    for (let p = first; p <= last; p++) {
      const raw = spaceTempoGlyphs(tk.renderToSVG(p));
      const { svg, fonts } = await extractFonts(raw);
      const png = new Resvg(svg, {
        background: "white",
        fitTo: { mode: "width", value: opts.width ?? 1400 },
        font: { loadSystemFonts: true, fontFiles: fonts },
      })
        .render()
        .asPng();
      pages.push({ page: p, svg: raw, png });
    }
    const log = tk.getLog();
    if (opts.measures) tk.select({});
    return { pages, pageCount, log };
  });
}

/**
 * MIDI for the compiled score. With the resolved score, dynamics, hairpins, accents and fermatas are
 * played too (Verovio plays every note at one velocity and ignores fermatas).
 */
export async function renderMidi(xml: string, resolved?: ResolvedScore): Promise<Buffer> {
  const tk = await getToolkit();
  return exclusive(async () => {
    tk.setOptions({ breaks: "none" });
    if (!tk.loadData(midiXml(xml))) throw new Error(`Verovio could not load the MusicXML: ${tk.getLog()}`);
    let midi: Buffer = Buffer.from(tk.renderToMIDI(), "base64");
    // Verovio plays straight eighths; apply the score's swing ratio ourselves.
    const swing = swingOf(xml);
    if (resolved) midi = applyExpression(midi, performance(resolved), swing);
    return swing ? applySwing(midi, swing) : midi;
  });
}
