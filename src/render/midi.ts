/** Minimal Standard MIDI File reader/writer, enough to retime events after Verovio renders them. */

interface MidiEvent {
  tick: number;
  /** Raw bytes including the status byte (running status is expanded). */
  data: Buffer;
}

interface MidiFile {
  format: number;
  division: number;
  tracks: MidiEvent[][];
}

function readVlq(b: Buffer, i: number): [number, number] {
  let v = 0;
  for (;;) {
    const c = b[i++];
    v = (v << 7) | (c & 0x7f);
    if (c < 0x80) return [v, i];
  }
}

function writeVlq(n: number): number[] {
  const out = [n & 0x7f];
  while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80);
  return out;
}

export function parseMidi(buf: Buffer): MidiFile {
  if (buf.toString("latin1", 0, 4) !== "MThd") throw new Error("not a MIDI file");
  const format = buf.readUInt16BE(8);
  const count = buf.readUInt16BE(10);
  const division = buf.readUInt16BE(12);
  const tracks: MidiEvent[][] = [];
  let p = 8 + buf.readUInt32BE(4);
  for (let t = 0; t < count; t++) {
    const len = buf.readUInt32BE(p + 4);
    const b = buf.subarray(p + 8, p + 8 + len);
    p += 8 + len;
    const events: MidiEvent[] = [];
    let i = 0;
    let tick = 0;
    let status = 0;
    while (i < b.length) {
      let dt: number;
      [dt, i] = readVlq(b, i);
      tick += dt;
      const start = i;
      if (b[i] === 0xff) {
        const [l, k] = readVlq(b, i + 2);
        i = k + l;
        events.push({ tick, data: Buffer.from(b.subarray(start, i)) });
        continue;
      }
      if (b[i] === 0xf0 || b[i] === 0xf7) {
        const [l, k] = readVlq(b, i + 1);
        i = k + l;
        events.push({ tick, data: Buffer.from(b.subarray(start, i)) });
        continue;
      }
      if (b[i] & 0x80) status = b[i++];
      const n = (status & 0xf0) === 0xc0 || (status & 0xf0) === 0xd0 ? 1 : 2;
      events.push({ tick, data: Buffer.from([status, ...b.subarray(i, i + n)]) });
      i += n;
    }
    tracks.push(events);
  }
  return { format, division, tracks };
}

export function writeMidi(f: MidiFile): Buffer {
  const header = Buffer.alloc(14);
  header.write("MThd", 0, "latin1");
  header.writeUInt32BE(6, 4);
  header.writeUInt16BE(f.format, 8);
  header.writeUInt16BE(f.tracks.length, 10);
  header.writeUInt16BE(f.division, 12);
  const chunks = [header];
  for (const events of f.tracks) {
    const bytes: number[] = [];
    let last = 0;
    for (const e of events) {
      bytes.push(...writeVlq(e.tick - last), ...e.data);
      last = e.tick;
    }
    const head = Buffer.alloc(8);
    head.write("MTrk", 0, "latin1");
    head.writeUInt32BE(bytes.length, 4);
    chunks.push(head, Buffer.from(bytes));
  }
  return Buffer.concat(chunks);
}

export interface Swing {
  first: number;
  second: number;
  /** Swung note value: "eighth" (default) or "16th". */
  type?: string;
}

/**
 * Plays straight off-beats swung: every note on/off that falls on the second half of a beat (an off-beat
 * eighth, or 16th for 16th swing) moves to first/(first+second) of the beat, e.g. 2:1 → the last triplet
 * eighth. Other positions (downbeats, triplets, 16ths in eighth swing) are left alone.
 */
export function applySwing(buf: Buffer, swing: Swing): Buffer {
  const f = parseMidi(buf);
  for (const events of f.tracks) {
    for (const e of events) {
      const type = e.data[0] & 0xf0;
      if (type === 0x80 || type === 0x90) e.tick = swingTick(e.tick, f.division, swing);
    }
    // Stable sort keeps note-offs ahead of note-ons that landed on the same tick.
    events.sort((a, b) => a.tick - b.tick);
  }
  return writeMidi(f);
}

/** Where a straight tick lands once swung (see applySwing). */
export function swingTick(tick: number, division: number, swing: Swing): number {
  const beat = swing.type === "16th" ? division / 2 : division;
  const half = beat / 2;
  const target = Math.round((beat * swing.first) / (swing.first + swing.second));
  const tol = Math.max(1, Math.round(beat / 48));
  const pos = tick % beat;
  return Math.abs(pos - half) <= tol ? tick + target - pos : tick;
}

/** The first non-straight <swing> in the score, if any. */
export function swingOf(xml: string): Swing | undefined {
  const m = /<swing>([\s\S]*?)<\/swing>/.exec(xml);
  if (!m || /<straight\s*\/>/.test(m[1])) return undefined;
  const first = Number(/<first>(\d+)<\/first>/.exec(m[1])?.[1]);
  const second = Number(/<second>(\d+)<\/second>/.exec(m[1])?.[1]);
  if (!first || !second || first === second) return undefined;
  return { first, second, type: /<swing-type>([^<]+)<\/swing-type>/.exec(m[1])?.[1] };
}
