import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { compileScore, formatWarnings, InputError } from "./compile/index.js";
import { parseShorthand, parseWith } from "./compile/events.js";
import { buildPartInfo, type ResolvedScore } from "./compile/resolve.js";
import { formatOrder, playOrder } from "./compile/jumps.js";
import { toMxl } from "./compile/mxl.js";
import type { Warning } from "./compile/ir.js";
import { reference, TOPIC_NAMES } from "./docs/reference.js";
import { getPreset, listPresets } from "./music/instruments.js";
import { formatPitch, parseKey } from "./music/pitch.js";
import {
  GlobalMeasureSpec, GroupSpec, KeySpec, MetaSpec, PartMeasureSpec, PartSpec, SettingsSpec, TempoSpec, TimeSpec,
  type PartMeasureSpec as PartMeasureT,
} from "./model/schema.js";
import { totalMeasures, type PartDoc, type ScoreDoc } from "./model/score.js";
import { homeDir, ScoreStore } from "./model/store.js";
import { renderMidi, renderScore } from "./render/verovio.js";

type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
type Result = { content: Content[]; isError?: boolean };

const text = (t: string): Result => ({ content: [{ type: "text", text: t }] });
const fail = (t: string): Result => ({ content: [{ type: "text", text: t }], isError: true });

function guard<A>(fn: (args: A) => Promise<Result> | Result) {
  return async (args: A): Promise<Result> => {
    try {
      return await fn(args);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return fail(e instanceof InputError ? `Invalid input:\n${msg}` : `Error: ${msg}`);
    }
  };
}

function parseRange(s: string | undefined, max: number): { from: number; to: number } {
  if (!s) return { from: 1, to: max };
  const m = /^\s*(\d+)\s*(?:-\s*(\d*)\s*)?$/.exec(s);
  if (!m) throw new InputError(`Invalid measure range "${s}". Use "5" or "1-8" or "9-".`);
  const from = Number(m[1]);
  const to = m[2] === undefined ? from : m[2] === "" ? max : Number(m[2]);
  if (from < 1 || to < from) throw new InputError(`Invalid measure range "${s}"`);
  return { from, to };
}

/** Compiles to make sure the document is valid; throws InputError on bad input. */
function check(doc: ScoreDoc) {
  compileScore(doc);
}

function warningsFor(doc: ScoreDoc, filter?: (w: Warning) => boolean): string {
  const { warnings } = compileScore(doc);
  const list = filter ? warnings.filter(filter) : warnings;
  return formatWarnings(list, 40);
}

function measureOf(w: Warning): number | undefined {
  const m = /m\.(\d+)/.exec(w.where);
  return m ? Number(m[1]) : undefined;
}

function describeKey(k: unknown): string {
  if (typeof k === "object" && k && "steps" in k) return `custom (${(k as { steps: string[] }).steps.join(" ")})`;
  const key = parseKey(k as string);
  if (key.mode === "none") return "none";
  const names: Record<number, [string, string]> = {
    [-7]: ["Cb", "ab"], [-6]: ["Gb", "eb"], [-5]: ["Db", "bb"], [-4]: ["Ab", "f"], [-3]: ["Eb", "c"], [-2]: ["Bb", "g"], [-1]: ["F", "d"],
    0: ["C", "a"], 1: ["G", "e"], 2: ["D", "b"], 3: ["A", "f#"], 4: ["E", "c#"], 5: ["B", "g#"], 6: ["F#", "d#"], 7: ["C#", "a#"],
  };
  const pair = names[key.fifths];
  if (key.mode === "minor") return `${pair[1]} minor`;
  if (key.mode === "major" || !key.mode) return `${pair[0]} major`;
  return `${key.fifths} fifths, ${key.mode}`;
}

function describeScore(doc: ScoreDoc): string {
  const n = totalMeasures(doc);
  const lines: string[] = [];
  lines.push(`Score "${doc.id}": ${doc.meta.title ?? "(untitled)"}${doc.meta.composer ? ` by ${doc.meta.composer}` : ""}`);
  lines.push(`Measures: ${n}   Concert-pitch input: ${doc.settings.concertPitch !== false ? "yes" : "no"}`);
  lines.push("Parts:");
  doc.parts.forEach((p, i) => {
    const info = buildPartInfo(p, i, 1);
    const clefs = info.clefs.map((c) => (c.sign === "G" ? (c.octaveChange ? "treble8vb" : "treble") : c.sign === "F" ? "bass" : c.sign === "C" ? `C${c.line}` : c.sign)).join(", ");
    const written = p.measures.map((m, k) => (m ? k + 1 : 0)).filter(Boolean);
    const extras: string[] = [];
    if (info.transpose) extras.push(`transposing (written->sounding ${info.transpose.chromatic} semitones${info.transpose.octave ? `, ${info.transpose.octave} octave(s)` : ""})`);
    if (info.percussion) extras.push(`drums: ${info.percussion.map((d) => d.key).join(" ")}`);
    if (info.tab) extras.push(`tuning ${info.tab.tuning.map(formatPitch).join(" ")}`);
    if (info.range) extras.push(`range ${p.range?.join("-") ?? (p.instrument ? "preset" : "")}`);
    lines.push(
      `  ${p.id}: ${info.name}${p.instrument ? ` [${p.instrument}]` : ""}; ${info.staves} staff${info.staves > 1 ? "s" : ""} (${clefs})${extras.length ? `; ${extras.join("; ")}` : ""}; written measures: ${compactRanges(written) || "none"}`,
    );
  });
  if (doc.groups.length) lines.push(`Groups: ${doc.groups.map((g) => `${g.symbol ?? "bracket"}(${g.parts.join(",")})`).join(" ")}`);
  const marks = Object.keys(doc.global)
    .map(Number)
    .sort((a, b) => a - b)
    .map((k) => {
      return `  m.${k}: ${Object.entries(doc.global[String(k)])
        .filter(([key]) => key !== "measure")
        .map(([key, v]) => `${key}=${key === "key" ? describeKey(v) : typeof v === "object" ? JSON.stringify(v) : v}`)
        .join(", ")}`;
    });
  if (marks.length) lines.push("Structure:", ...marks);
  return lines.join("\n");
}

/** Notes within 2 semitones of a wind/brass/voice preset's practical limits: a difficulty hint. */
function rangeExtremes(r: ResolvedScore): string[] {
  const out: string[] = [];
  for (const { info, measures } of r.parts) {
    if (!info.range) continue;
    const family = info.doc.instrument ? getPreset(info.doc.instrument).family : undefined;
    if (!info.doc.range && !["brass", "woodwind", "voice"].includes(family ?? "")) continue;
    const [lo, hi] = info.range;
    const found = new Map<string, Set<number>>();
    for (const m of measures)
      for (const v of m.voices)
        for (const it of v.items) {
          if (it.kind !== "note") continue;
          for (const h of it.heads) {
            const midi = h.soundingMidi;
            if (h.kind !== "pitch" || midi === undefined || !h.pitch || (midi > lo + 2 && midi < hi - 2) || midi < lo || midi > hi) continue;
            const label = `${formatPitch(h.concert ?? h.pitch)} (${midi <= lo + 2 ? "low" : "high"})`;
            if (!found.has(label)) found.set(label, new Set());
            found.get(label)!.add(m.index + 1);
          }
        }
    if (found.size) out.push(`EXTREME RANGE ${info.id} (${info.name}, practical ${info.doc.range?.join("-") ?? getPreset(info.doc.instrument!).range?.join("-")}): ${[...found].map(([l, ms]) => `${l} m.${compactRanges([...ms].sort((a, b) => a - b))}`).join("; ")}`);
  }
  return out;
}

function compactRanges(nums: number[]): string {
  const out: string[] = [];
  let start = -1;
  let prev = -1;
  for (const n of nums) {
    if (start < 0) start = prev = n;
    else if (n === prev + 1) prev = n;
    else {
      out.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = prev = n;
    }
  }
  if (start >= 0) out.push(start === prev ? `${start}` : `${start}-${prev}`);
  return out.join(", ");
}

interface EventEdit {
  set?: Record<string, unknown>;
  replace?: unknown;
  remove?: boolean;
  insertBefore?: unknown[];
  insertAfter?: unknown[];
}

function comparePaths(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? -1) - (b[i] ?? -1);
    if (d) return d;
  }
  return 0;
}

/** Expands a shorthand event ("C4/q~", "r/8", "s/q", "R") to its object form so fields can be merged in. */
function eventObject(ev: unknown, where: string): Record<string, unknown> {
  if (typeof ev !== "string") return { ...(ev as Record<string, unknown>) };
  const parsed = parseShorthand(ev, where);
  if (parsed.kind === "skip") return { skip: parsed.dur };
  if (parsed.kind === "note") return { ...(parsed.spec as Record<string, unknown>) };
  throw new InputError(`${where}: cannot expand "${ev}"`);
}

function applyEdit(list: unknown[], path: number[], e: EventEdit, where: string) {
  const [head, ...rest] = path;
  const i = head - 1;
  if (i < 0 || i >= list.length) throw new InputError(`${where}: event ${path.join(".")} doesn't exist (this list has ${list.length} events)`);
  if (rest.length) {
    const t = list[i] as { notes?: unknown[] } | string;
    if (typeof t !== "object" || !Array.isArray(t.notes)) throw new InputError(`${where}: event ${head} is not a tuplet`);
    return applyEdit(t.notes, rest, e, where);
  }
  if ([e.set, e.replace, e.remove].filter((x) => x !== undefined).length > 1) throw new InputError(`${where}: use only one of set, replace, remove`);
  if (e.set) {
    const o = eventObject(list[i], where);
    for (const [k, v] of Object.entries(e.set)) {
      if (v === null) delete o[k];
      else o[k] = v;
    }
    list[i] = o;
  }
  if (e.replace !== undefined) list[i] = e.replace;
  if (e.insertAfter) list.splice(i + 1, 0, ...e.insertAfter);
  if (e.remove) list.splice(i, 1);
  if (e.insertBefore) list.splice(i, 0, ...e.insertBefore);
}

function nextPartId(doc: ScoreDoc): string {
  let i = doc.parts.length + 1;
  while (doc.parts.some((p) => p.id === `P${i}`)) i++;
  return `P${i}`;
}

function findPart(doc: ScoreDoc, partId: string): PartDoc {
  const p = doc.parts.find((x) => x.id === partId || x.name === partId);
  if (!p) throw new InputError(`No part "${partId}". Parts: ${doc.parts.map((x) => `${x.id} (${x.name ?? x.instrument ?? ""})`).join(", ")}`);
  return p;
}

function newPart(doc: ScoreDoc, spec: z.infer<typeof PartSpec>, path: string): PartDoc {
  const parsed = parseWith(PartSpec, spec, path);
  const id = parsed.id ?? nextPartId(doc);
  if (doc.parts.some((p) => p.id === id)) throw new InputError(`${path}.id: part id "${id}" already exists`);
  const part: PartDoc = { ...parsed, id, measures: [] };
  buildPartInfo(part, doc.parts.length, 1);
  return part;
}

function resolveOutPath(p: string | undefined, id: string, ext: string): string {
  const out = p ? (isAbsolute(p) ? p : resolve(process.cwd(), p)) : join(homeDir(), "exports", `${id}.${ext}`);
  mkdirSync(dirname(out), { recursive: true });
  return out;
}

function subsetDoc(doc: ScoreDoc, parts?: string[]): ScoreDoc {
  if (!parts?.length) return doc;
  const keep = parts.map((id) => findPart(doc, id).id);
  return { ...doc, parts: doc.parts.filter((p) => keep.includes(p.id)), groups: doc.groups.filter((g) => g.parts.every((id) => keep.includes(id))) };
}

const scoreId = z.string().describe("Score id returned by create_score / list_scores");

const PREVIEW_CAVEATS =
  "Preview caveats (Verovio, not the exported MusicXML): empty staves are hidden; key changes may show the concert key on transposing/percussion staves; " +
  "some marks aren't drawn (dashes, harp pedals, bends, scoop/plop/doit/falloff); slash measures are drawn one slash per beat (rhythmic slashes as the first voice's rhythm) with chord symbols moved to their beat or note.";

export function registerTools(server: McpServer, store: ScoreStore) {
  server.registerTool(
    "create_score",
    {
      title: "Create score",
      description:
        "Create a new score with its parts (instruments) and opening time/key/tempo. Returns the score id and part ids. Instrument presets set clefs, staves, transposition, MIDI sound and range; call list_instruments to see them. Write pitches in concert pitch; transposing parts are written out automatically.",
      inputSchema: {
        meta: MetaSpec.optional().describe("title, subtitle, composer, lyricist, arranger, copyright, movementTitle, movementNumber, workNumber, opus, dedication"),
        parts: z.array(z.record(z.string(), z.any())).min(1).describe('Parts in score order, e.g. [{instrument:"flute"}, {instrument:"piano"}, {instrument:"violin", name:"Violin I"}]. Fields: id, instrument, name, abbreviation, staves, clefs, transpose, midiProgram, tabTuning, capo, percussion, range, hideName, showKeySignature.'),
        time: TimeSpec.optional().describe('Opening time signature (default "4/4"): "3/4", "6/8", "C", "C|", "5/8", "3+2/8"'),
        key: KeySpec.optional().describe('Opening concert key (default C major): "D", "Bb major", "f# minor", "E dorian", -3'),
        tempo: TempoSpec.optional().describe('Opening tempo: 120 or {bpm:96, beat:"q", text:"Allegretto"}'),
        pickup: z.boolean().optional().describe("Measure 1 is a pickup (anacrusis)"),
        measures: z.number().int().min(1).max(2000).optional().describe("Initial number of (empty) measures"),
        groups: z.array(GroupSpec).optional().describe('Brackets/braces: [{parts:["P1","P2"], symbol:"bracket", name:"Strings"}]'),
        settings: SettingsSpec.optional().describe("concertPitch (default true), autoBeam, autoAccidentals, autoStems, staffSize (mm), pageSize (letter|a4|tabloid|a3), landscape, musicFont, textFont"),
      },
    },
    guard(async (a) => {
      const now = new Date().toISOString();
      const doc: ScoreDoc = {
        id: store.newId(a.meta?.title),
        meta: a.meta ?? {},
        settings: a.settings ?? {},
        parts: [],
        global: {},
        groups: a.groups ?? [],
        measureCount: a.measures ?? 1,
        createdAt: now,
        updatedAt: now,
      };
      a.parts.forEach((p, i) => doc.parts.push(newPart(doc, p as z.infer<typeof PartSpec>, `parts[${i}]`)));
      const g1 = { measure: 1, time: a.time ?? "4/4", key: a.key ?? "C", ...(a.tempo !== undefined ? { tempo: a.tempo } : {}), ...(a.pickup ? { pickup: true } : {}) };
      doc.global["1"] = parseWith(GlobalMeasureSpec, g1, "score");
      check(doc);
      store.save(doc);
      return text(`${describeScore(doc)}\n\nNext: write_measures for each part (partId as above). Use set_structure for time/key changes, repeats and marks.`);
    }),
  );

  server.registerTool(
    "list_scores",
    { title: "List scores", description: "List saved scores (most recently edited first).", inputSchema: {} },
    guard(async () => {
      const docs = store.list();
      if (!docs.length) return text("No scores yet. Use create_score.");
      return text(docs.map((d) => `${d.id}: ${d.meta.title ?? "(untitled)"} — ${d.parts.map((p) => p.name ?? p.instrument).join(", ")} — ${totalMeasures(d)} measures — updated ${d.updatedAt}`).join("\n"));
    }),
  );

  server.registerTool(
    "get_score",
    {
      title: "Get score",
      description: "Show a score summary (parts, ids, clefs, structure), or return the stored JSON for a range of measures so you can review or edit them.",
      inputSchema: {
        scoreId,
        measures: z.string().optional().describe('Measure range for JSON output, e.g. "1-8"'),
        partId: z.string().optional().describe("Limit JSON output to one part"),
        format: z.enum(["summary", "json"]).optional().describe("summary (default) or json"),
      },
    },
    guard(async (a) => {
      const doc = store.get(a.scoreId);
      if ((a.format ?? "summary") === "summary" && !a.measures) return text(describeScore(doc));
      const n = totalMeasures(doc);
      const { from, to } = parseRange(a.measures, n);
      const parts = a.partId ? [findPart(doc, a.partId)] : doc.parts;
      const out: Record<string, unknown> = { structure: Object.fromEntries(Object.entries(doc.global).filter(([k]) => Number(k) >= from && Number(k) <= to)) };
      for (const p of parts) {
        const ms: Record<string, unknown> = {};
        for (let i = from; i <= Math.min(to, p.measures.length); i++) if (p.measures[i - 1]) ms[i] = p.measures[i - 1];
        out[p.id] = ms;
      }
      return text(JSON.stringify(out, null, 1));
    }),
  );

  server.registerTool(
    "update_score",
    {
      title: "Update score",
      description: "Change score metadata, settings, or part groups (brackets/braces).",
      inputSchema: {
        scoreId,
        meta: MetaSpec.optional().describe("Fields to merge into metadata"),
        settings: SettingsSpec.optional().describe("Fields to merge into settings"),
        groups: z.array(GroupSpec).optional().describe("Replaces all part groups"),
      },
    },
    guard(async (a) => {
      const doc = store.update(
        a.scoreId,
        (d) => {
          if (a.meta) d.meta = { ...d.meta, ...a.meta };
          if (a.settings) d.settings = { ...d.settings, ...a.settings };
          if (a.groups) d.groups = a.groups;
        },
        check,
      );
      return text(describeScore(doc));
    }),
  );

  server.registerTool(
    "add_part",
    {
      title: "Add part",
      description: "Add an instrument part to a score (at the end, or at a given 1-based position).",
      inputSchema: { scoreId, part: z.record(z.string(), z.any()).describe('e.g. {instrument:"cello"} or {name:"Solo Violin", instrument:"violin", id:"solo"}'), position: z.number().int().min(1).optional() },
    },
    guard(async (a) => {
      let id = "";
      const doc = store.update(
        a.scoreId,
        (d) => {
          const p = newPart(d, a.part as z.infer<typeof PartSpec>, "part");
          id = p.id;
          d.parts.splice(a.position ? a.position - 1 : d.parts.length, 0, p);
        },
        check,
      );
      return text(`Added part ${id}.\n\n${describeScore(doc)}`);
    }),
  );

  server.registerTool(
    "update_part",
    {
      title: "Update part",
      description: "Change a part's properties (name, instrument, clefs, transpose, MIDI program, tuning...). Its measures are kept. Set a field to null to remove it (transpose:null means concert pitch).",
      inputSchema: { scoreId, partId: z.string(), changes: z.record(z.string(), z.any()) },
    },
    guard(async (a) => {
      const doc = store.update(
        a.scoreId,
        (d) => {
          const p = findPart(d, a.partId);
          if ("id" in a.changes) throw new InputError("Part ids cannot be changed");
          const merged: Record<string, unknown> = { ...p, ...a.changes };
          for (const [k, v] of Object.entries(a.changes)) if (v === null && k !== "transpose") delete merged[k];
          const { measures, id, ...spec } = merged as unknown as PartDoc;
          parseWith(PartSpec, spec, "changes");
          Object.keys(p).forEach((k) => delete (p as unknown as Record<string, unknown>)[k]);
          Object.assign(p, { ...spec, id, measures });
        },
        check,
      );
      return text(describeScore(doc));
    }),
  );

  server.registerTool(
    "remove_part",
    { title: "Remove part", description: "Delete a part and all its music.", inputSchema: { scoreId, partId: z.string() } },
    guard(async (a) => {
      const doc = store.update(a.scoreId, (d) => {
        const p = findPart(d, a.partId);
        d.parts = d.parts.filter((x) => x !== p);
        d.groups = d.groups.map((g) => ({ ...g, parts: g.parts.filter((id) => id !== p.id) })).filter((g) => g.parts.length > 0);
        if (!d.parts.length) throw new InputError("A score needs at least one part");
      }, check);
      return text(describeScore(doc));
    }),
  );

  server.registerTool(
    "set_structure",
    {
      title: "Set score structure",
      description:
        "Set score-wide properties of measures, shared by every part: time and key signatures, tempo marks, rehearsal marks, system text, repeats, first/second endings, barlines, segno/coda/D.S./D.C./Fine, system and page breaks, pickup, multi-measure rests. Fields are merged into what the measure already has; use clear:[field,...] to remove fields. See notation_reference('structure').",
      inputSchema: {
        scoreId,
        measures: z.array(z.record(z.string(), z.any())).min(1).describe('e.g. [{measure:9, key:"Eb", rehearsal:"B", tempo:{bpm:72, text:"Meno mosso"}}, {measure:16, repeatEnd:true, ending:"1"}]'),
      },
    },
    guard(async (a) => {
      const doc = store.update(
        a.scoreId,
        (d) => {
          a.measures.forEach((raw, i) => {
            const spec = parseWith(GlobalMeasureSpec, raw, `measures[${i}]`);
            const key = String(spec.measure);
            const merged: Record<string, unknown> = { ...(d.global[key] ?? {}), ...spec };
            for (const f of spec.clear ?? []) delete merged[f];
            delete merged.clear;
            if (Object.keys(merged).length <= 1) delete d.global[key];
            else d.global[key] = merged as z.infer<typeof GlobalMeasureSpec>;
            d.measureCount = Math.max(d.measureCount, spec.measure);
          });
        },
        check,
      );
      return text(`Structure updated.\n\n${describeScore(doc)}`);
    }),
  );

  server.registerTool(
    "write_measures",
    {
      title: "Write measures",
      description:
        'Write (replace) consecutive measures of one part, starting at a 1-based measure position (default: right after the last written measure). Each measure is {notes:[...events]} for one voice, or {voices:[{staff, events}...]}. Events: shorthand "C4/q", "E4,G4/h", "r/8", "R", or objects {pitch, dur, ...}, {tuplet:"3:2", notes:[...]}, directions {dynamics:"p"}, {harmony:"G7"}, {clef:"bass"}. Returns problems found (overfull/underfull voices, dangling ties, out-of-range notes). See notation_reference for full syntax.',
      inputSchema: {
        scoreId,
        partId: z.string().describe('Part id, e.g. "P1"'),
        start: z.number().int().min(1).optional().describe("First measure position to write (1-based)"),
        measures: z.array(z.union([z.record(z.string(), z.any()), z.null()])).min(1).describe("Measure objects in order; null clears a measure; {restMeasures:n} inserts n empty measures"),
      },
    },
    guard(async (a) => {
      let from = 0;
      let to = 0;
      let partId = "";
      const doc = store.update(
        a.scoreId,
        (d) => {
          const p = findPart(d, a.partId);
          partId = p.id;
          const start = a.start ?? p.measures.length + 1;
          const expanded: (PartMeasureT | null)[] = [];
          a.measures.forEach((m, i) => {
            if (m === null) return expanded.push(null);
            const spec = parseWith(PartMeasureSpec, m, `measures[${i}]`) as PartMeasureT;
            if (spec.restMeasures) {
              const { restMeasures, ...restSpec } = spec;
              if (Object.keys(restSpec).length) throw new InputError(`measures[${i}]: restMeasures can't be combined with other fields`);
              for (let k = 0; k < restMeasures; k++) expanded.push(null);
            } else expanded.push(spec);
          });
          while (p.measures.length < start - 1) p.measures.push(null);
          p.measures.splice(start - 1, expanded.length, ...expanded);
          from = start;
          to = start + expanded.length - 1;
          d.measureCount = Math.max(d.measureCount, to);
        },
        check,
      );
      const issues = warningsFor(doc, (w) => w.where.includes(partId) && (measureOf(w) === undefined || (measureOf(w)! >= from && measureOf(w)! <= to)));
      return text(`Wrote ${partId} m.${from}${to > from ? `-${to}` : ""}. Score now has ${totalMeasures(doc)} measures.\n${issues}`);
    }),
  );

  server.registerTool(
    "edit_measure",
    {
      title: "Edit measure",
      description:
        'Change part of one written measure without resending it: set or remove fields on single events (add a dynamic or articulation, fix a pitch or duration), replace/insert/delete events, or merge measure-level fields (chords, directions, slashes, clef...). Events are numbered from 1 in the voice\'s event list as get_score json shows them; "3.2" is the 2nd note inside tuplet event 3. All edit positions refer to the numbering before this call. Example: edits:[{event:2, set:{dir:{dynamics:"f"}, articulations:["accent"]}}, {event:5, remove:true}].',
      inputSchema: {
        scoreId,
        partId: z.string().describe('Part id, e.g. "P1"'),
        measure: z.number().int().min(1).describe("Measure position (1-based)"),
        voice: z.number().int().min(1).optional().describe("Entry of the measure's voices list to edit (default 1); ignored for {notes} measures"),
        edits: z
          .array(
            z.strictObject({
              event: z.union([z.number().int().min(1), z.string().regex(/^\d+(\.\d+)*$/)]).describe('Event number (1-based), or "3.2" for a note inside a tuplet'),
              set: z.record(z.string(), z.any()).optional().describe("Fields merged into the event (shorthand strings are expanded to objects first); null removes a field"),
              replace: z.any().optional().describe("Replacement event (shorthand or object)"),
              remove: z.boolean().optional(),
              insertBefore: z.array(z.any()).optional(),
              insertAfter: z.array(z.any()).optional(),
            }),
          )
          .optional(),
        fields: z.record(z.string(), z.any()).optional().describe("Measure-level fields to merge (chords, directions, slashes, clef, key, ...); null removes one"),
      },
    },
    guard(async (a) => {
      let partId = "";
      let result: unknown;
      const doc = store.update(
        a.scoreId,
        (d) => {
          const p = findPart(d, a.partId);
          partId = p.id;
          const cur = p.measures[a.measure - 1];
          if (!cur) throw new InputError(`m.${a.measure} of ${p.id} is empty; write it with write_measures first`);
          const m = structuredClone(cur) as Record<string, unknown>;
          if (a.edits?.length) {
            let events: unknown[];
            if (Array.isArray(m.notes)) events = m.notes;
            else if (Array.isArray(m.voices)) {
              const voices = m.voices as { events: unknown[] }[];
              const v = voices[(a.voice ?? 1) - 1];
              if (!v) throw new InputError(`m.${a.measure} has ${voices.length} voice(s); there is no voice ${a.voice}`);
              events = v.events;
            } else throw new InputError(`m.${a.measure} has no events to edit`);
            const ordered = a.edits
              .map((e, k) => ({ e, k, path: String(e.event).split(".").map(Number) }))
              .sort((x, y) => comparePaths(y.path, x.path));
            for (const { e, k, path } of ordered) applyEdit(events, path, e, `edits[${k}]`);
          }
          for (const [key, v] of Object.entries(a.fields ?? {})) {
            if (v === null) delete m[key];
            else m[key] = v;
          }
          const spec = parseWith(PartMeasureSpec, m, `m.${a.measure}`) as PartMeasureT;
          p.measures[a.measure - 1] = spec;
          result = spec;
        },
        check,
      );
      const issues = warningsFor(doc, (w) => w.where.includes(partId) && measureOf(w) === a.measure);
      return text(`Edited ${partId} m.${a.measure}:\n${JSON.stringify(result)}\n${issues}`);
    }),
  );

  server.registerTool(
    "insert_measures",
    {
      title: "Insert measures",
      description: "Insert empty measures into every part (and shift structure marks) before a 1-based measure position.",
      inputSchema: { scoreId, before: z.number().int().min(1), count: z.number().int().min(1).max(500) },
    },
    guard(async (a) => {
      const doc = store.update(
        a.scoreId,
        (d) => {
          for (const p of d.parts) {
            while (p.measures.length < a.before - 1) p.measures.push(null);
            p.measures.splice(a.before - 1, 0, ...Array.from({ length: a.count }, () => null));
          }
          const g: ScoreDoc["global"] = {};
          for (const [k, v] of Object.entries(d.global)) {
            const n = Number(k) >= a.before ? Number(k) + a.count : Number(k);
            g[String(n)] = { ...v, measure: n };
          }
          if (a.before === 1) {
            const old = g[String(1 + a.count)];
            if (old) {
              const { time, key, pickup, tempo } = old;
              g["1"] = { measure: 1, ...(time !== undefined ? { time } : {}), ...(key !== undefined ? { key } : {}), ...(tempo !== undefined ? { tempo } : {}) };
              // Moved, not copied: leaving them would restate an unchanged time/key signature.
              delete old.time;
              delete old.key;
              delete old.tempo;
              if (pickup) delete old.pickup;
              if (Object.keys(old).length === 1) delete g[String(1 + a.count)];
            }
          }
          d.global = g;
          d.measureCount += a.count;
        },
        check,
      );
      return text(`Inserted ${a.count} measure(s) before m.${a.before}. Score now has ${totalMeasures(doc)} measures.`);
    }),
  );

  server.registerTool(
    "delete_measures",
    {
      title: "Delete measures",
      description: "Delete a range of measures from every part (structure marks shift; a time/key/tempo change inside the deleted range moves to the first measure after it).",
      inputSchema: { scoreId, from: z.number().int().min(1), to: z.number().int().min(1) },
    },
    guard(async (a) => {
      if (a.to < a.from) throw new InputError("to must be >= from");
      const doc = store.update(
        a.scoreId,
        (d) => {
          const count = a.to - a.from + 1;
          // Carry forward a time/key/tempo only if it was set inside the deleted range; restating one
          // that didn't change would print a redundant signature.
          let time: unknown;
          let key: unknown;
          let tempo: unknown;
          for (let i = a.from; i <= a.to; i++) {
            const g = d.global[String(i)];
            if (g?.time !== undefined) time = g.time;
            if (g?.key !== undefined) key = g.key;
            if (g?.tempo !== undefined) tempo = g.tempo;
          }
          for (const p of d.parts) p.measures.splice(a.from - 1, count);
          const g: ScoreDoc["global"] = {};
          for (const [k, v] of Object.entries(d.global)) {
            const n = Number(k);
            if (n >= a.from && n <= a.to) continue;
            const nn = n > a.to ? n - count : n;
            g[String(nn)] = { ...v, measure: nn };
          }
          const after = g[String(a.from)] ?? { measure: a.from };
          if (after.time === undefined && time !== undefined) after.time = time as z.infer<typeof TimeSpec>;
          if (after.key === undefined && key !== undefined) after.key = key as z.infer<typeof KeySpec>;
          if (after.tempo === undefined && tempo !== undefined) after.tempo = tempo as z.infer<typeof TempoSpec>;
          if (Object.keys(after).length > 1) g[String(a.from)] = after;
          d.global = g;
          d.measureCount = Math.max(1, d.measureCount - count);
        },
        check,
      );
      return text(`Deleted m.${a.from}-${a.to}. Score now has ${totalMeasures(doc)} measures.`);
    }),
  );

  server.registerTool(
    "copy_measures",
    {
      title: "Copy measures",
      description: "Copy the music of a measure range to another position (overwriting it), e.g. to repeat a passage or reuse an accompaniment pattern. Copies all parts unless partIds is given; optionally also copies structure marks.",
      inputSchema: {
        scoreId,
        from: z.number().int().min(1),
        to: z.number().int().min(1),
        dest: z.number().int().min(1).describe("Destination start position"),
        partIds: z.array(z.string()).optional(),
        toPartId: z.string().optional().describe("Copy a single source part into a different part"),
        includeStructure: z.boolean().optional(),
      },
    },
    guard(async (a) => {
      if (a.to < a.from) throw new InputError("to must be >= from");
      const doc = store.update(
        a.scoreId,
        (d) => {
          const count = a.to - a.from + 1;
          const sources = a.partIds ? a.partIds.map((id) => findPart(d, id)) : d.parts;
          if (a.toPartId && sources.length !== 1) throw new InputError("toPartId needs exactly one part in partIds");
          for (const src of sources) {
            const target = a.toPartId ? findPart(d, a.toPartId) : src;
            const chunk = Array.from({ length: count }, (_, k) => structuredClone(src.measures[a.from - 1 + k] ?? null));
            while (target.measures.length < a.dest - 1) target.measures.push(null);
            target.measures.splice(a.dest - 1, count, ...chunk);
          }
          if (a.includeStructure) {
            for (let k = 0; k < count; k++) {
              const g = d.global[String(a.from + k)];
              if (g) d.global[String(a.dest + k)] = { ...structuredClone(g), measure: a.dest + k };
            }
          }
          d.measureCount = Math.max(d.measureCount, a.dest + count - 1);
        },
        check,
      );
      return text(`Copied m.${a.from}-${a.to} to m.${a.dest}. Score now has ${totalMeasures(doc)} measures.\n${warningsFor(doc, (w) => (measureOf(w) ?? 0) >= a.dest && (measureOf(w) ?? 0) < a.dest + (a.to - a.from + 1))}`);
    }),
  );

  server.registerTool(
    "validate_score",
    {
      title: "Validate score",
      description: "Compile the score and report problems: overfull/underfull voices, ties with no matching note, unclosed slurs/hairpins/lines, notes outside an instrument's range, and input errors. Also shows the play order (repeats, endings, D.S./D.C., coda expanded) with the performed length, and notes in a wind or brass instrument's extreme range.",
      inputSchema: { scoreId },
    },
    guard(async (a) => {
      const doc = store.get(a.scoreId);
      const { warnings, resolved, xml } = compileScore(doc);
      let notes = 0;
      for (const p of resolved.parts) for (const m of p.measures) for (const v of m.voices) for (const it of v.items) if (it.kind === "note" && it.heads[0].kind !== "rest") notes += it.heads.length;
      const errs = warnings.filter((w) => w.level === "error").length;
      const form = playOrder(resolved.globals.map((g) => g.spec));
      const quarters = form.order.reduce((sum, i) => sum + resolved.globals[i].actualLength.toNumber(), 0);
      const t = doc.global["1"]?.tempo;
      const bpm = typeof t === "number" ? t : t?.bpm;
      const beatQ = typeof t === "object" && t.beat ? ({ w: 4, "h.": 3, h: 2, "q.": 1.5, q: 1, "8.": 0.75, "8": 0.5 } as Record<string, number>)[t.beat] ?? 1 : 1;
      const secs = bpm ? Math.round((quarters / (bpm * beatQ)) * 60) : undefined;
      const lines = [
        `${resolved.parts.length} parts, ${resolved.globals.length} measures, ${notes} notes, ${Math.round(xml.length / 1024)} KB MusicXML. ${errs ? `${errs} error(s).` : "No errors."}`,
        `Play order: ${formatOrder(form.order)} (${form.order.length} measures${secs ? `, about ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")} at the opening tempo` : ""})`,
        ...form.problems.map((p) => `FORM ${p}`),
        ...rangeExtremes(resolved),
        formatWarnings(warnings, 80),
      ];
      return text(lines.join("\n"));
    }),
  );

  server.registerTool(
    "export_score",
    {
      title: "Export score",
      description: "Write the score to a file: musicxml (uncompressed MusicXML 4.0), mxl (compressed MusicXML), midi, or json (this server's project format). Returns the file path; for musicxml it can also return the XML text.",
      inputSchema: {
        scoreId,
        format: z.enum(["musicxml", "mxl", "midi", "json"]).optional().describe("Default musicxml"),
        path: z.string().optional().describe("Output file path (default: ~/.musicxml-mcp/exports/<id>.<ext>)"),
        returnXml: z.boolean().optional().describe("Also return the MusicXML text (musicxml format only; truncated past 60k chars)"),
      },
    },
    guard(async (a) => {
      const doc = store.get(a.scoreId);
      const format = a.format ?? "musicxml";
      const ext = { musicxml: "musicxml", mxl: "mxl", midi: "mid", json: "json" }[format];
      const out = resolveOutPath(a.path, doc.id, ext);
      if (format === "json") {
        writeFileSync(out, JSON.stringify(doc, null, 1));
        return text(`Wrote ${out}`);
      }
      const { xml, warnings, resolved } = compileScore(doc);
      if (format === "musicxml") writeFileSync(out, xml);
      else if (format === "mxl") writeFileSync(out, toMxl(xml, `${doc.id}.musicxml`));
      else writeFileSync(out, await renderMidi(xml, resolved));
      const errs = warnings.filter((w) => w.level === "error");
      let msg = `Wrote ${out} (${format}).${errs.length ? `\nNote: ${errs.length} error(s) remain; run validate_score.` : ""}`;
      if (a.returnXml && format === "musicxml") msg += `\n\n${xml.length > 60000 ? `${xml.slice(0, 60000)}\n... (truncated)` : xml}`;
      return text(msg);
    }),
  );

  server.registerTool(
    "render_preview",
    {
      title: "Render preview",
      description: "Engrave the score (or a measure range / some parts) with Verovio and return PNG images, so you can check the notation visually. Also saves SVG files next to the exports.",
      inputSchema: {
        scoreId,
        measures: z.string().optional().describe('Measure range, e.g. "1-8"'),
        partIds: z.array(z.string()).optional().describe("Only render these parts"),
        page: z.number().int().min(1).optional().describe("First page to return (default 1)"),
        maxPages: z.number().int().min(1).max(6).optional().describe("Pages to return (default 1)"),
        width: z.number().int().min(400).max(3000).optional().describe("PNG width in pixels (default 1400)"),
        scale: z.number().int().min(15).max(100).optional().describe("Engraving zoom percent (default 40; larger = bigger notes, fewer measures per page)"),
        concert: z.boolean().optional().describe("Show transposing instruments at concert pitch (handy for checking harmony)"),
        breaks: z.enum(["auto", "encoded"]).optional().describe('System layout: "auto" (default) fits measures automatically and ignores systemBreak/pageBreak; "encoded" breaks systems only where set_structure put systemBreak'),
      },
    },
    guard(async (a) => {
      let doc = subsetDoc(store.get(a.scoreId), a.partIds);
      if (a.concert && doc.settings.concertPitch !== false) doc = { ...doc, parts: doc.parts.map((p) => ({ ...p, transpose: null })) };
      const { xml, warnings } = compileScore(doc);
      const r = await renderScore(xml, { measures: a.measures, page: a.page, maxPages: a.maxPages ?? 1, width: a.width, scale: a.scale, breaks: a.breaks });
      const dir = join(homeDir(), "exports");
      mkdirSync(dir, { recursive: true });
      const files = r.pages.map((p) => {
        const f = join(dir, `${doc.id}-p${p.page}.svg`);
        writeFileSync(f, p.svg);
        return f;
      });
      const log = r.log
        .split("\n")
        .filter((l) => l.trim() && !/^\[Message\]/.test(l))
        .slice(0, 10)
        .join("\n");
      const errs = warnings.filter((w) => w.level !== "info").length;
      const hasBreaks = Object.values(doc.global).some((g) => g.systemBreak || g.pageBreak);
      const content: Content[] = [
        {
          type: "text",
          text: `Pages ${r.pages.map((p) => p.page).join(", ")} of ${r.pageCount}${a.measures ? ` (measures ${a.measures})` : ""}${a.concert ? " (concert pitch)" : ""}. SVG: ${files.join(", ")}\n${PREVIEW_CAVEATS}${a.breaks === "encoded" || !hasBreaks ? "" : " Your system/page breaks are ignored by automatic layout (pass breaks:\"encoded\" to see them)."}${errs ? `\n${errs} validation warning(s); run validate_score.` : ""}${log ? `\nRenderer log:\n${log}` : ""}`,
        },
        ...r.pages.map((p) => ({ type: "image" as const, data: p.png.toString("base64"), mimeType: "image/png" })),
      ];
      return { content };
    }),
  );

  server.registerTool(
    "list_instruments",
    {
      title: "List instruments",
      description: "List instrument presets (key, clefs, transposition, range, MIDI program) and drum maps for percussion presets.",
      inputSchema: { family: z.string().optional().describe("Filter: keyboard, woodwind, brass, strings, plucked, percussion, voice, electronic") },
    },
    guard(async (a) => {
      const list = listPresets().filter((p) => !a.family || p.family === a.family);
      const lines = list.map((p) => {
        const bits = [`${p.key}: ${p.name} (${p.family}) clefs=${p.clefs.join("+")}`];
        if (p.transpose) bits.push(`transpose d${p.transpose.diatonic}/c${p.transpose.chromatic}${p.transpose.octave ? `/oct${p.transpose.octave}` : ""}`);
        if (p.range) bits.push(`range ${p.range.join("-")}`);
        if (p.program) bits.push(`GM ${p.program}`);
        if (p.tab) bits.push(`tuning ${p.tab.tuning.join(" ")}`);
        if (p.percussion) bits.push(`drums: ${p.percussion.map((d) => d.key).join(" ")}`);
        return bits.join("; ");
      });
      return text(lines.join("\n"));
    }),
  );

  server.registerTool(
    "notation_reference",
    {
      title: "Notation reference",
      description: `Full syntax reference for this server's music model. Topics: ${TOPIC_NAMES.join(", ")}, all.`,
      inputSchema: { topic: z.enum(["all", ...TOPIC_NAMES] as [string, ...string[]]).optional() },
    },
    guard(async (a) => text(reference(a.topic ?? "all"))),
  );

  server.registerTool(
    "delete_score",
    { title: "Delete score", description: "Permanently delete a saved score.", inputSchema: { scoreId } },
    guard(async (a) => {
      store.get(a.scoreId);
      store.delete(a.scoreId);
      return text(`Deleted ${a.scoreId}.`);
    }),
  );

  server.registerTool(
    "import_project",
    {
      title: "Import project",
      description: "Load a score from a JSON project file previously written by export_score(format:'json'). Returns the new score id.",
      inputSchema: { path: z.string() },
    },
    guard(async (a) => {
      const { readFileSync } = await import("node:fs");
      const doc = JSON.parse(readFileSync(a.path, "utf8")) as ScoreDoc;
      if (!doc.parts || !doc.global) throw new InputError("Not a musicxml-mcp project file");
      doc.id = store.newId(doc.meta?.title);
      check(doc);
      store.save(doc);
      return text(describeScore(doc));
    }),
  );

}
