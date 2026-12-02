import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ScoreDoc, PartDoc } from "../src/model/score.js";
import type { GlobalMeasureSpec } from "../src/model/schema.js";

const SCHEMA = join(import.meta.dirname, "schema", "musicxml.xsd");

/** Validates MusicXML against the official 4.0 XSD using the system xmllint. Returns null when valid. */
export function xsdErrors(xml: string): string | null {
  const dir = mkdtempSync(join(tmpdir(), "mxl-"));
  const file = join(dir, "score.musicxml");
  // Strip the DOCTYPE so xmllint doesn't try to fetch the DTD over the network.
  writeFileSync(file, xml.replace(/<!DOCTYPE[^>]*>/, ""));
  try {
    execFileSync("xmllint", ["--noout", "--nonet", "--schema", SCHEMA, file], { stdio: "pipe" });
    return null;
  } catch (e) {
    return String((e as { stderr?: Buffer }).stderr ?? e);
  }
}

export function makeDoc(parts: Partial<PartDoc>[], global: GlobalMeasureSpec[] = [], extra: Partial<ScoreDoc> = {}): ScoreDoc {
  return {
    id: "test",
    meta: { title: "Test" },
    settings: {},
    parts: parts.map((p, i) => ({ id: `P${i + 1}`, measures: [], ...p }) as PartDoc),
    global: Object.fromEntries(global.map((g) => [String(g.measure), g])),
    groups: [],
    measureCount: 0,
    createdAt: "",
    updatedAt: "",
    ...extra,
  };
}

/** Note-on events ({tick, channel, key, velocity}) from a Standard MIDI File, across all tracks. */
export function midiNoteOns(midi: Buffer): { tick: number; channel: number; key: number; velocity: number }[] {
  const out: { tick: number; channel: number; key: number; velocity: number }[] = [];
  let i = 14;
  const vlq = (b: Buffer, j: number): [number, number] => {
    let v = 0;
    for (;;) {
      const c = b[j++];
      v = (v << 7) | (c & 0x7f);
      if (c < 0x80) return [v, j];
    }
  };
  while (i < midi.length) {
    const len = midi.readUInt32BE(i + 4);
    const b = midi.subarray(i + 8, i + 8 + len);
    i += 8 + len;
    let j = 0;
    let tick = 0;
    let status = 0;
    while (j < b.length) {
      let dt: number;
      [dt, j] = vlq(b, j);
      tick += dt;
      if (b[j] === 0xff) {
        const [l, k] = vlq(b, j + 2);
        j = k + l;
        continue;
      }
      if (b[j] === 0xf0 || b[j] === 0xf7) {
        const [l, k] = vlq(b, j + 1);
        j = k + l;
        continue;
      }
      if (b[j] & 0x80) status = b[j++];
      const type = status & 0xf0;
      if (type === 0x90 && b[j + 1] > 0) out.push({ tick, channel: status & 0x0f, key: b[j], velocity: b[j + 1] });
      j += type === 0xc0 || type === 0xd0 ? 1 : 2;
    }
  }
  return out;
}
