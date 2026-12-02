/**
 * Drives the built server over stdio like an LLM client would, composing a short string quartet.
 * Run: npm run build && npx tsx examples/demo.ts
 */
import { writeFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const client = new Client({ name: "demo", version: "1.0.0" });
await client.connect(new StdioClientTransport({ command: "node", args: ["dist/index.js"], env: { ...process.env } as Record<string, string> }));

async function call(name: string, args: Record<string, unknown>) {
  const r = (await client.callTool({ name, arguments: args })) as { content: { type: string; text?: string; data?: string }[]; isError?: boolean };
  for (const c of r.content) if (c.type === "text") console.log(`[${name}]`, c.text);
  if (r.isError) throw new Error(`${name} failed`);
  return r;
}

const created = await call("create_score", {
  meta: { title: "Nocturne for Strings", composer: "Claude" },
  parts: [{ instrument: "violin", name: "Violin I" }, { instrument: "violin", name: "Violin II" }, { instrument: "viola" }, { instrument: "cello" }],
  groups: [{ parts: ["P1", "P2", "P3", "P4"], symbol: "bracket" }],
  time: "3/4",
  key: "e minor",
  tempo: { bpm: 60, text: "Lento espressivo" },
});
const scoreId = /Score "([^"]+)"/.exec(created.content[0].text!)![1];

await call("set_structure", {
  scoreId,
  measures: [
    { measure: 5, rehearsal: "A" },
    { measure: 7, key: "G" },
    { measure: 8, barline: "final", fermataBarline: true },
  ],
});

await call("write_measures", {
  scoreId,
  partId: "P1",
  measures: [
    { notes: [{ pitch: "B4", dur: "h", dir: { dynamics: "p" }, slur: "start" }, "C5/8", "B4/8"] },
    { notes: ["A4/q", "G4/q", { pitch: "F#4", dur: "q", slur: "stop" }] },
    { notes: [{ pitch: "G4", dur: "q.", slur: "start", dir: { wedge: "cresc" } }, "A4/8", "B4/8", "C5/8"] },
    { notes: [{ pitch: "D5", dur: "h.", slur: "stop", tie: true, dir: { wedge: "stop" } }] },
    { notes: [{ pitch: "D5", dur: "8" }, { pitch: "E5", dur: "8", dir: { dynamics: "mf" }, slur: "start" }, { tuplet: "3:2", notes: ["F#5/8", "G5/8", "A5/8"] }, { pitch: "G5", dur: "q", slur: "stop", articulations: ["tenuto"] }] },
    { notes: [{ pitch: "F#5", dur: "q", ornaments: ["turn"] }, "E5/8", "D#5/8", { pitch: "E5", dur: "q", dir: { wedge: "dim" } }] },
    { notes: [{ pitch: "D5", dur: "h", slur: "start" }, { pitch: "B4", dur: "q", slur: "stop", dir: { wedge: "stop" } }] },
    { notes: [{ pitch: "G4", dur: "h.", fermata: true, dir: { dynamics: "pp" } }] },
  ],
});

await call("write_measures", {
  scoreId,
  partId: "P2",
  measures: [
    { notes: [{ pitch: "G4", dur: "h.", dir: { dynamics: "p" } }] },
    { notes: ["E4/h", "D#4/q"] },
    { notes: ["E4/h.~"] },
    { notes: ["E4/q", "F#4/h"] },
    { notes: [{ pitch: "G4", dur: "q", dir: { dynamics: "mf" } }, "B4/q", "C5/q"] },
    { notes: ["A4/h", "G4/q"] },
    { notes: ["F#4/h", "D4/q"] },
    { notes: [{ pitch: "D4", dur: "h.", fermata: true, dir: { dynamics: "pp" } }] },
  ],
});

await call("write_measures", {
  scoreId,
  partId: "P3",
  measures: [
    { notes: [{ pitch: "E4", dur: "h.", dir: [{ dynamics: "p" }, { words: "con sord.", italic: true }] }] },
    { notes: ["C4/h", "B3/q"] },
    { notes: ["B3/h", "A3/q"] },
    { notes: ["B3/h."] },
    { notes: [{ pitch: "E4", dur: "q", dir: { dynamics: "mf" } }, "D4/q", "E4/q"] },
    { notes: ["C4/h", "B3/q"] },
    { notes: ["A3/h", "C4/q"] },
    { notes: [{ pitch: "B3", dur: "h.", fermata: true, dir: { dynamics: "pp" } }] },
  ],
});

await call("write_measures", {
  scoreId,
  partId: "P4",
  measures: [
    { notes: [{ pitch: "E2", dur: "h.", dir: [{ dynamics: "p" }, { words: "pizz." }] }] },
    { notes: ["A2/h", "B2/q"] },
    { notes: [{ words: "arco" }, { pitch: "E3", dur: "h.", slur: "start" }] },
    { notes: [{ pitch: "B2", dur: "h.", slur: "stop" }] },
    { notes: [{ pitch: "C3", dur: "h.", dir: { dynamics: "mf" } }] },
    { notes: ["A2/h", "B2/q"] },
    { notes: ["D3/h.", ] },
    { notes: [{ pitch: "G2", dur: "h.", fermata: true, dir: { dynamics: "pp" } }] },
  ],
});

await call("validate_score", { scoreId });
await call("export_score", { scoreId, path: "examples/out/nocturne.musicxml" });
const preview = await call("render_preview", { scoreId, width: 1400 });
const img = preview.content.find((c) => c.type === "image");
if (img?.data) writeFileSync("examples/out/nocturne.png", Buffer.from(img.data, "base64"));
await client.close();
