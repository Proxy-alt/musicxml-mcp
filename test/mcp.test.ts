import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { xsdErrors } from "./helpers.js";

const home = mkdtempSync(join(tmpdir(), "mxmcp-"));
process.env.MUSICXML_MCP_HOME = home;

/** Engraving and rasterizing a preview takes seconds, and longer on a busy machine. */
const RENDER_TIMEOUT = 30_000;

let client: Client;

async function call(name: string, args: Record<string, unknown>) {
  const r = (await client.callTool({ name, arguments: args })) as { content: { type: string; text?: string; data?: string }[]; isError?: boolean };
  const text = r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
  return { ...r, text };
}

beforeAll(async () => {
  const { createServer } = await import("../src/server.js");
  const { ScoreStore } = await import("../src/model/store.js");
  const server = createServer(new ScoreStore(join(home, "scores")));
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(b);
});

describe("MCP server", () => {
  let id = "";

  it("lists tools and instructions", async () => {
    const tools = await client.listTools();
    const names = tools.tools.map((t) => t.name);
    for (const n of ["create_score", "write_measures", "set_structure", "render_preview", "export_score", "notation_reference"]) expect(names).toContain(n);
    expect(client.getInstructions()).toContain("write_measures");
  });

  it("creates a score", async () => {
    const r = await call("create_score", {
      meta: { title: "Little Waltz", composer: "Claude" },
      parts: [{ instrument: "clarinet" }, { instrument: "piano" }],
      time: "3/4",
      key: "F",
      tempo: { bpm: 132, beat: "q", text: "Tempo di valse" },
      pickup: true,
    });
    expect(r.isError).toBeFalsy();
    id = /Score "([^"]+)"/.exec(r.text)![1];
    expect(r.text).toContain("P1: Clarinet");
  });

  it("writes measures and reports problems", async () => {
    const ok = await call("write_measures", {
      scoreId: id,
      partId: "P1",
      measures: [
        { notes: [{ pitch: "C5", dur: "q", dir: { dynamics: "mp" } }] },
        { notes: [{ pitch: "F5", dur: "h", slur: "start" }, "E5/8", "D5/8"] },
        { notes: [{ pitch: "C5", dur: "q", slur: "stop" }, "A4/q", "F4/q"] },
        { notes: [{ pitch: "G4", dur: "h.", fermata: true }] },
      ],
    });
    expect(ok.isError).toBeFalsy();
    expect(ok.text).toContain("Wrote P1 m.1-4");

    const over = await call("write_measures", { scoreId: id, partId: "P1", start: 5, measures: [{ notes: ["C5/h", "C5/h"] }] });
    expect(over.text).toMatch(/overfull/);

    const bad = await call("write_measures", { scoreId: id, partId: "P1", start: 5, measures: [{ notes: [{ pitch: "H4", dur: "q" }] }] });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain("measures[5].notes[0].pitch");

    const typo = await call("write_measures", { scoreId: id, partId: "P1", start: 5, measures: [{ notes: [{ pitch: "C4", dur: "q", artic: ["staccato"] }] }] });
    expect(typo.isError).toBe(true);
    expect(typo.text).toMatch(/artic/);

    await call("write_measures", { scoreId: id, partId: "P1", start: 5, measures: [null] });
  });

  it("writes piano with two staves and chord symbols", async () => {
    const r = await call("write_measures", {
      scoreId: id,
      partId: "P2",
      measures: [
        { voices: [{ staff: 1, events: ["r/q"] }, { staff: 2, events: ["r/q"] }] },
        { voices: [{ staff: 1, events: ["r/q", "A4,C5,F5/q", "A4,C5,F5/q"] }, { staff: 2, events: ["F2/q", "r/q", "r/q"] }], chords: ["F"] },
        { voices: [{ staff: 1, events: ["r/q", "Bb4,C5,E5/q", "Bb4,C5,E5/q"] }, { staff: 2, events: ["C3/q", "r/q", "r/q"] }], chords: ["C7"] },
        { voices: [{ staff: 1, events: ["A4,C5,F5/h."] }, { staff: 2, events: ["F2,C3/h."] }], chords: ["F"] },
      ],
    });
    expect(r.isError).toBeFalsy();
    expect(r.text).not.toMatch(/ERROR/);
  });

  it("sets structure, validates and exports valid MusicXML", async () => {
    const s = await call("set_structure", { scoreId: id, measures: [{ measure: 2, repeatStart: true }, { measure: 5, repeatEnd: true, barline: "final" }] });
    expect(s.isError).toBeFalsy();
    const v = await call("validate_score", { scoreId: id });
    expect(v.text).toContain("No errors");

    const path = join(home, "waltz.musicxml");
    const e = await call("export_score", { scoreId: id, path });
    expect(e.isError).toBeFalsy();
    const xml = readFileSync(path, "utf8");
    expect(xsdErrors(xml)).toBeNull();
    expect(xml).toContain('<measure number="0" implicit="yes">');
    // Clarinet in Bb: concert F major -> written G major
    expect(xml).toMatch(/<part id="P1">[\s\S]*?<fifths>1<\/fifths>/);

    const mxl = await call("export_score", { scoreId: id, format: "mxl", path: join(home, "waltz.mxl") });
    expect(mxl.isError).toBeFalsy();
    expect(readFileSync(join(home, "waltz.mxl")).subarray(0, 2).toString()).toBe("PK");

    const midi = await call("export_score", { scoreId: id, format: "midi", path: join(home, "waltz.mid") });
    expect(midi.isError).toBeFalsy();
    expect(readFileSync(join(home, "waltz.mid")).subarray(0, 4).toString()).toBe("MThd");
  });

  it("renders a PNG preview", async () => {
    const r = await call("render_preview", { scoreId: id, measures: "1-3" });
    expect(r.isError).toBeFalsy();
    const img = r.content.find((c) => c.type === "image");
    expect(img?.data?.length).toBeGreaterThan(1000);
    expect(existsSync(join(home, "cache"))).toBe(true);
  }, RENDER_TIMEOUT);

  it("edits structure: insert, copy, delete", async () => {
    await call("insert_measures", { scoreId: id, before: 3, count: 2 });
    let j = await call("get_score", { scoreId: id, format: "json", measures: "1-7", partId: "P1" });
    const parsed = JSON.parse(j.text);
    expect(Object.keys(parsed.P1)).toEqual(["1", "2", "5", "6"]);
    expect(parsed.structure["7"].repeatEnd).toBe(true);

    await call("copy_measures", { scoreId: id, from: 5, to: 6, dest: 3 });
    await call("delete_measures", { scoreId: id, from: 5, to: 6 });
    j = await call("get_score", { scoreId: id, format: "json", partId: "P1" });
    expect(Object.keys(JSON.parse(j.text).P1)).toEqual(["1", "2", "3", "4"]);
    const v = await call("validate_score", { scoreId: id });
    expect(v.text).toContain("No errors");
  });

  it("delete_measures only carries forward time/key/tempo changed inside the deleted range", async () => {
    const r = await call("create_score", { parts: [{ instrument: "tuba" }], key: "Bb", tempo: 120, measures: 8 });
    const sid = /Score "([^"]+)"/.exec(r.text)![1];
    await call("set_structure", { scoreId: sid, measures: [{ measure: 7, rehearsal: "C" }] });
    // Round trip: insert then delete must not leave a redundant 4/4 + Bb restated at m.5.
    await call("insert_measures", { scoreId: sid, before: 5, count: 2 });
    await call("delete_measures", { scoreId: sid, from: 5, to: 6 });
    let s = JSON.parse((await call("get_score", { scoreId: sid, format: "json", measures: "1-8" })).text).structure;
    expect(s["5"]).toBeUndefined();
    expect(s["7"].rehearsal).toBe("C");
    let xml = (await call("export_score", { scoreId: sid, returnXml: true })).text;
    expect(xml.match(/<time>/g)).toHaveLength(1);
    expect(xml.match(/<key>/g)).toHaveLength(1);

    // A key/tempo change inside the deleted range still takes effect after it.
    await call("set_structure", { scoreId: sid, measures: [{ measure: 3, key: "Eb", tempo: 90 }] });
    await call("delete_measures", { scoreId: sid, from: 3, to: 4 });
    s = JSON.parse((await call("get_score", { scoreId: sid, format: "json", measures: "1-6" })).text).structure;
    expect(s["3"].key).toBe("Eb");
    expect(s["3"].tempo).toBe(90);
    // Deleting the opening measure keeps the opening time/key/tempo.
    await call("delete_measures", { scoreId: sid, from: 1, to: 1 });
    s = JSON.parse((await call("get_score", { scoreId: sid, format: "json", measures: "1" })).text).structure;
    expect(s["1"]).toMatchObject({ key: "Bb", tempo: 120 });
    xml = (await call("export_score", { scoreId: sid, returnXml: true })).text;
    expect(xsdErrors(xml.slice(xml.indexOf("<?xml")))).toBeNull();
  });

  it("names the actual range in out-of-range warnings", async () => {
    const r = await call("create_score", { parts: [{ instrument: "tuba" }, { instrument: "trombone", range: ["E2", "D5"] }] });
    const sid = /Score "([^"]+)"/.exec(r.text)![1];
    const w = await call("write_measures", { scoreId: sid, partId: "P1", measures: [{ notes: ["Bb0/w"] }] });
    expect(w.text).toContain("Bb0 is outside Tuba's range D1-F4 (concert, preset)");
    const w2 = await call("write_measures", { scoreId: sid, partId: "P2", measures: [{ notes: ["F5/w"] }] });
    expect(w2.text).toContain("range E2-D5 (concert)");
  });

  it("render_preview mentions ignored breaks and can honor them", async () => {
    const r = await call("create_score", { parts: [{ instrument: "trombone" }], measures: 4 });
    const sid = /Score "([^"]+)"/.exec(r.text)![1];
    await call("set_structure", { scoreId: sid, measures: [{ measure: 3, systemBreak: true }] });
    const auto = await call("render_preview", { scoreId: sid });
    expect(auto.text).toContain('breaks:"encoded"');
    const enc = await call("render_preview", { scoreId: sid, breaks: "encoded" });
    expect(enc.isError).toBeFalsy();
    expect(enc.text).not.toContain('breaks:"encoded"');
  }, RENDER_TIMEOUT);

  it("insert_measures before m.1 moves the opening time/key instead of copying them", async () => {
    const r = await call("create_score", { parts: [{ instrument: "tuba" }], key: "Bb", tempo: 100, measures: 3 });
    const sid = /Score "([^"]+)"/.exec(r.text)![1];
    await call("set_structure", { scoreId: sid, measures: [{ measure: 1, rehearsal: "A" }] });
    await call("insert_measures", { scoreId: sid, before: 1, count: 2 });
    const s = JSON.parse((await call("get_score", { scoreId: sid, format: "json", measures: "1-5" })).text).structure;
    expect(s["1"]).toMatchObject({ key: "Bb", tempo: 100 });
    expect(s["3"]).toEqual({ measure: 3, rehearsal: "A" });
  });

  it("validate_score shows the play order, length and extreme-range notes", async () => {
    const r = await call("create_score", { parts: [{ instrument: "bass_trombone" }], tempo: 120, measures: 4 });
    const sid = /Score "([^"]+)"/.exec(r.text)![1];
    await call("write_measures", { scoreId: sid, partId: "P1", measures: [{ notes: ["B1/w"] }, { notes: ["F3/w"] }, { notes: ["F3/w"] }, { notes: ["F3/w"] }] });
    await call("set_structure", { scoreId: sid, measures: [{ measure: 1, repeatStart: true }, { measure: 2, repeatEnd: true }] });
    const v = await call("validate_score", { scoreId: sid });
    expect(v.text).toContain("Play order: 1-2, 1-4 (6 measures, about 0:12 at the opening tempo)");
    expect(v.text).toMatch(/EXTREME RANGE P1 \(Bass Trombone, practical Bb1-Bb4\): B1 \(low\) m\.1/);
  });

  it("edit_measure changes single events without rewriting the measure", async () => {
    const r = await call("create_score", { parts: [{ instrument: "trombone" }] });
    const sid = /Score "([^"]+)"/.exec(r.text)![1];
    await call("write_measures", { scoreId: sid, partId: "P1", measures: [{ notes: ["C4/q", "D4/q", { tuplet: "3:2", notes: ["E4/8", "F4/8", "G4/8"] }, "A4/q"] }] });
    const e = await call("edit_measure", {
      scoreId: sid,
      partId: "P1",
      measure: 1,
      edits: [
        { event: 2, set: { dir: { dynamics: "f" }, articulations: ["accent"] } },
        { event: "3.2", set: { pitch: "F#4" } },
        { event: 4, replace: "Bb4/q" },
        { event: 1, insertAfter: [{ dynamics: "p" }] },
      ],
      fields: { chords: ["C", "F"] },
    });
    expect(e.isError).toBeFalsy();
    expect(e.text).toContain("No problems found");
    const m = JSON.parse((await call("get_score", { scoreId: sid, format: "json", measures: "1" })).text).P1["1"];
    expect(m.notes).toEqual([
      "C4/q",
      { dynamics: "p" },
      { pitch: "D4", dur: "q", dir: { dynamics: "f" }, articulations: ["accent"] },
      { tuplet: "3:2", notes: ["E4/8", { pitch: "F#4", dur: "8" }, "G4/8"] },
      "Bb4/q",
    ]);
    expect(m.chords).toEqual(["C", "F"]);
    const bad = await call("edit_measure", { scoreId: sid, partId: "P1", measure: 1, edits: [{ event: 9, remove: true }] });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain("event 9 doesn't exist (this list has 5 events)");
    const over = await call("edit_measure", { scoreId: sid, partId: "P1", measure: 1, edits: [{ event: 1, replace: "C4/h" }] });
    expect(over.text).toMatch(/overfull/);
  });

  it("serves the notation reference", async () => {
    const r = await call("notation_reference", { topic: "harmony" });
    expect(r.text).toContain("Roman numerals");
    const res = await client.readResource({ uri: "musicxml-mcp://reference/structure" });
    expect(JSON.stringify(res)).toContain("repeatStart");
  });
});
