import { describe, expect, it } from "vitest";
import { parsePitch, parseKey, pitchToMidi, transposePitch, formatPitch, writtenInterval, keyAlterations } from "../src/music/pitch.js";
import { parseDuration, parseTiedDurations } from "../src/music/duration.js";
import { parseChordSymbol, parseRomanNumeral, parseFigures, parseFrameShape } from "../src/music/harmony.js";
import { parseTime } from "../src/compile/events.js";
import { compileScore } from "../src/compile/index.js";
import { makeDoc, midiNoteOns, xsdErrors } from "./helpers.js";

describe("pitch", () => {
  it("parses spellings and microtones", () => {
    expect(parsePitch("C4")).toEqual({ step: "C", alter: 0, octave: 4 });
    expect(parsePitch("F#5").alter).toBe(1);
    expect(parsePitch("Bbb3").alter).toBe(-2);
    expect(parsePitch("Gx4").alter).toBe(2);
    expect(parsePitch("C+4").alter).toBe(0.5);
    expect(parsePitch("Ebd4").step).toBe("E");
    expect(pitchToMidi(parsePitch("A4"))).toBe(69);
    expect(() => parsePitch("H4")).toThrow(/Invalid pitch/);
  });

  it("transposes with correct spelling", () => {
    expect(formatPitch(transposePitch(parsePitch("F#4"), 1, 2))).toBe("G#4");
    expect(formatPitch(transposePitch(parsePitch("Bb3"), 4, 7))).toBe("F4");
    expect(formatPitch(transposePitch(parsePitch("C4"), -5, -9))).toBe("Eb3");
  });

  it("parses keys", () => {
    expect(parseKey("Eb major").fifths).toBe(-3);
    expect(parseKey("f# minor").fifths).toBe(3);
    expect(parseKey("c#").fifths).toBe(4);
    expect(parseKey("D dorian").fifths).toBe(0);
    expect(keyAlterations({ fifths: 2 })).toMatchObject({ F: 1, C: 1, G: 0 });
  });

  it("respells transposed keys beyond 7 accidentals", () => {
    // Concert F# major (6 sharps) for Bb clarinet would be G# (8 sharps) -> Ab major
    expect(writtenInterval(6, 1, 2).fifths).toBe(-4);
    expect(writtenInterval(-2, 1, 2).fifths).toBe(0);
  });
});

describe("durations and time", () => {
  it("parses durations", () => {
    expect(parseDuration("q.").quarters.toNumber()).toBe(1.5);
    expect(parseDuration("8..").quarters.toNumber()).toBe(0.875);
    expect(parseTiedDurations("h+8").map((d) => d.type)).toEqual(["half", "eighth"]);
  });

  it("derives beam groups", () => {
    expect(parseTime("6/8").beamGroups.map((f) => f.toNumber())).toEqual([1.5, 3]);
    expect(parseTime("3+2/8").beamGroups.map((f) => f.toNumber())).toEqual([1.5, 2.5]);
    expect(parseTime("C|").beats).toEqual([2]);
  });
});

describe("harmony", () => {
  it("parses chord symbols", () => {
    expect(parseChordSymbol("Cmaj7")).toMatchObject({ kind: "major-seventh", root: { step: "C", alter: 0 } });
    expect(parseChordSymbol("F#m7b5")).toMatchObject({ kind: "half-diminished", root: { step: "F", alter: 1 } });
    const b = parseChordSymbol("Bb7(#9,b13)");
    expect(b.kind).toBe("dominant");
    expect(b.degrees).toEqual([
      { value: 9, alter: 1, type: "add" },
      { value: 13, alter: -1, type: "add" },
    ]);
    expect(parseChordSymbol("D/F#").bass).toEqual({ step: "F", alter: 1 });
    expect(parseChordSymbol("G7sus4").kind).toBe("suspended-fourth");
    expect(parseChordSymbol("C6/9").degrees[0].value).toBe(9);
    expect(parseChordSymbol("C7b5").degrees[0]).toEqual({ value: 5, alter: -1, type: "alter" });
    expect(parseChordSymbol("N.C.").kind).toBe("none");
  });

  it("parses roman numerals, figures and frames", () => {
    expect(parseRomanNumeral("V65")).toMatchObject({ kind: "dominant", inversion: 1, numeral: { root: 5 } });
    expect(parseRomanNumeral("viiø7").kind).toBe("half-diminished");
    expect(parseRomanNumeral("bVI").numeral).toMatchObject({ root: 6, alter: -1 });
    expect(parseFigures("#6 4 3")).toEqual([{ prefix: "sharp", number: "6" }, { number: "4" }, { number: "3" }]);
    expect(parseFrameShape("x32010").notes).toHaveLength(5);
    expect(parseFrameShape("x-10-12-12-11-x").firstFret).toBe(10);
  });
});

describe("compiler details", () => {
  const compile = (measures: unknown[], extra: Record<string, unknown> = {}, global: Record<string, unknown>[] = []) =>
    compileScore(makeDoc([{ instrument: "piano", measures: measures as never, ...extra }], global as never));

  it("beams dotted-eighth + sixteenth with a hook", () => {
    const { xml } = compile([{ notes: ["C5/8.", "D5/16", "E5/q", "F5/h"] }]);
    expect(xml).toContain('<beam number="2">backward hook</beam>');
  });

  it("repeats accidentals only when needed", () => {
    const { xml } = compile([{ notes: ["F#4/q", "F#4/q", "F4/q", "F#4/q"] }, { notes: ["F#4/w"] }]);
    const accs = [...xml.matchAll(/<accidental>(\w+)<\/accidental>/g)].map((m) => m[1]);
    expect(accs).toEqual(["sharp", "natural", "sharp", "sharp"]);
  });

  it("does not repeat an accidental on a tied note across the barline", () => {
    const { xml } = compile([{ notes: ["r/h.", "C#5/q~"] }, { notes: ["C#5/q", "C#5/q", "r/h"] }]);
    expect([...xml.matchAll(/<accidental>/g)]).toHaveLength(2);
  });

  it("splits h+8 into tied notes and scales tuplets", () => {
    const { xml, warnings } = compile([{ notes: ["C5/h+8", { tuplet: "3:2", notes: ["D5/16", "E5/16", "F5/16"] }, "G5/q"] }]);
    expect(warnings.filter((w) => w.level === "error")).toEqual([]);
    expect(xml).toContain('<tie type="start"/>');
    expect(xml).toContain("<actual-notes>3</actual-notes>");
    expect(xsdErrors(xml)).toBeNull();
  });

  it("positions measure-level directions and chords with offsets", () => {
    const { xml } = compile([{ notes: ["C5/w"], directions: [{ beat: 3, dynamics: "p" }], chords: [{ beat: 2.5, chord: "G7" }] }]);
    // divisions = 2: beat 3 = 2 quarters = 4 divisions; beat 2.5 = 1.5 quarters = 3 divisions
    expect(xml).toContain("<divisions>2</divisions>");
    expect(xml).toMatch(/<dynamics>\s*<p\/>\s*<\/dynamics>\s*<\/direction-type>\s*<offset sound="yes">4<\/offset>/);
    expect(xml).toMatch(/<kind text="7">dominant<\/kind>\s*<offset>3<\/offset>/);
  });

  it("handles pickup measures and measure rests", () => {
    const { xml, warnings } = compile([{ notes: ["G4/8", "A4/8"] }, { notes: ["R"] }], {}, [{ measure: 1, pickup: true, time: "3/4" }]);
    expect(warnings.filter((w) => w.level !== "info")).toEqual([]);
    expect(xml).toContain('<measure number="0" implicit="yes">');
    // staff 2 of the pickup gets a measure rest the length of the pickup (1 quarter = 2 divisions)
    expect(xml).toMatch(/<measure number="0"[\s\S]*?<rest measure="yes"\/>\s*<duration>2<\/duration>/);
  });

  it("reports ties to nowhere and overfull voices", () => {
    const { warnings } = compile([{ notes: ["C5/h~", "D5/h"] }, { notes: ["C5/w", "C5/q"] }]);
    expect(warnings.some((w) => /tie from C5/.test(w.message))).toBe(true);
    expect(warnings.some((w) => w.level === "error" && /overfull/.test(w.message))).toBe(true);
  });

  it("writes transposed notation for a horn in F", () => {
    const { xml } = compileScore(makeDoc([{ instrument: "horn", measures: [{ notes: ["C4/w"] }] }], [{ measure: 1, key: "Eb" } as never]));
    expect(xml).toMatch(/<fifths>-2<\/fifths>/);
    expect(xml).toMatch(/<step>G<\/step>\s*<octave>4<\/octave>/);
  });
});

describe("preview workarounds", () => {
  it("hides print-object=no chord degrees from Verovio but keeps them in the export", async () => {
    const { previewXml } = await import("../src/render/verovio.js");
    const { xml } = compileScore(makeDoc([{ instrument: "trombone", measures: [{ notes: ["B3/w"], chords: ["G7(#9)"] }] }]));
    expect(xml).toMatch(/<kind text="7\(#9\)">dominant<\/kind>\s*<degree print-object="no">/);
    const preview = previewXml(xml);
    expect(preview).not.toContain("<degree");
    expect(preview).toContain('<kind text="7(#9)">dominant</kind>');
    // Visible (structured) degrees stay.
    const structured = compileScore(
      makeDoc([{ instrument: "trombone", measures: [{ notes: [{ pitch: "B3", dur: "w", harmony: { root: "G", kind: "dominant", degrees: [{ value: 9, alter: 1, type: "add" }] } }] }] }]),
    ).xml;
    expect(previewXml(structured)).toContain("<degree>");
  });
});

describe("MIDI export", () => {
  it("plays unpitched drums on their General MIDI keys", async () => {
    const { renderMidi } = await import("../src/render/verovio.js");
    const { xml } = compileScore(
      makeDoc([{ instrument: "drumset", measures: [{ voices: [{ staff: 1, events: ["ride/q", "ride/8", "ride/8", "crash,snare/q", "tom1/q"] }, { staff: 1, events: ["kick/q", "pedal_hihat/q", "kick/q", "pedal_hihat/q"] }] }] }]),
    );
    const notes = midiNoteOns(await renderMidi(xml));
    expect(notes.every((n) => n.channel === 9)).toBe(true);
    const keys = new Set(notes.map((n) => n.key));
    // ride 51, crash 49, snare 38, kick 36, pedal hi-hat 44; nothing on key 0
    for (const k of [51, 49, 38, 36, 44]) expect(keys).toContain(k);
    expect(keys).not.toContain(0);
    expect(notes.filter((n) => n.key === 51).map((n) => n.tick)).toEqual([0, 120, 180]);
  });
});

describe("page layout", () => {
  it("leaves room for the title block and treats system breaks as hints", () => {
    const doc = makeDoc(
      [{ instrument: "trombone", measures: [{ notes: ["C4/w"] }, { notes: ["D4/w"] }] }, { instrument: "tuba", measures: [{ notes: ["C2/w"] }] }],
      [{ measure: 2, systemBreak: true }],
      { meta: { title: "T", subtitle: "S", composer: "C" } },
    );
    const { xml } = compileScore(doc);
    expect(xsdErrors(xml)).toBeNull();
    // Claiming all breaks are encoded makes Finale use only these few, cramming whole sections.
    expect(xml).not.toContain('attribute="new-system"');
    expect(xml).toMatch(/<system-layout>\s*<system-distance>150<\/system-distance>\s*<top-system-distance>100<\/top-system-distance>/);
    expect(xml).toMatch(/<staff-layout>\s*<staff-distance>90<\/staff-distance>/);
    // First system of page 1 clears title/subtitle/composer (125) plus room for marks above it (100).
    expect(xml).toMatch(/<part id="P1">\s*<measure number="1">\s*<print>\s*<system-layout>\s*<top-system-distance>225<\/top-system-distance>/);
    expect(xml).toMatch(/<part id="P2">\s*<measure number="1">\s*<attributes>/);
    expect(xml).toContain('<print new-system="yes"/>');
  });
});

describe("repeat-aware jumps", () => {
  const form = (global: object[], n: number) =>
    compileScore(makeDoc([{ instrument: "trombone", measures: Array.from({ length: n }, () => ({ notes: ["C4/w"] })) }], global as never)).xml;

  it("fires a To Coda inside a repeated section on the pass after the D.S.", () => {
    // Head m.2-6 repeated with endings (5 | 6), To Coda at m.4, D.S. at m.8, coda m.9.
    const xml = form(
      [
        { measure: 2, segno: true, repeatStart: true },
        { measure: 4, jump: "To Coda" },
        { measure: 5, ending: "1", repeatEnd: true },
        { measure: 6, ending: { number: "2", type: "start-discontinue" } },
        { measure: 8, jump: "D.S. al Coda" },
        { measure: 9, coda: true },
      ],
      9,
    );
    // m.4 is played twice (first time + repeat) before the D.S., so the coda jump is the 3rd time.
    expect(xml).toContain('<sound tocoda="coda" time-only="3"/>');
    expect(xml).toContain('<sound dalsegno="segno"/>');
    expect(xsdErrors(xml)).toBeNull();
  });

  it("MIDI plays that form through once: 1-5, 2-4, 6-8, D.S. 2-4, coda 9 = 15 bars", async () => {
    const { renderMidi } = await import("../src/render/verovio.js");
    const xml = form(
      [
        { measure: 2, segno: true, repeatStart: true },
        { measure: 4, jump: "To Coda" },
        { measure: 5, ending: "1", repeatEnd: true },
        { measure: 6, ending: { number: "2", type: "start-discontinue" } },
        { measure: 8, jump: "D.S. al Coda" },
        { measure: 9, coda: true },
      ],
      9,
    );
    const notes = midiNoteOns(await renderMidi(xml));
    // one whole note per bar; ticks per quarter from the first two onsets
    const bar = notes[1].tick - notes[0].tick;
    expect(notes).toHaveLength(15);
    expect(notes.at(-1)!.tick / bar).toBe(14);
  });

  it("warns about an ending that stops without starting", () => {
    const doc = makeDoc([{ instrument: "trombone", measures: [{ notes: ["C4/w"] }, { notes: ["C4/w"] }, { notes: ["C4/w"] }] }], [
      { measure: 1, repeatStart: true },
      { measure: 2, ending: "1", repeatEnd: true },
      { measure: 3, ending: { number: "2", type: "discontinue" } },
    ] as never);
    const { warnings } = compileScore(doc);
    expect(warnings.some((w) => w.where === "m.3" && /ending 2 discontinue has no start/.test(w.message))).toBe(true);
  });

  it("reports the play order and form problems", async () => {
    const { playOrder, formatOrder } = await import("../src/compile/jumps.js");
    const specs = [
      undefined,
      { measure: 2, segno: true, repeatStart: true },
      undefined,
      { measure: 4, jump: "To Coda" },
      { measure: 5, ending: "1", repeatEnd: true },
      { measure: 6, ending: { number: "2", type: "start-discontinue" } },
      undefined,
      { measure: 8, jump: "D.S. al Coda" },
      { measure: 9, coda: true },
    ] as never[];
    const f = playOrder(specs);
    expect(formatOrder(f.order)).toBe("1-5, 2-4, 6-8, 2-4, 9");
    expect(f.problems).toEqual([]);
    expect(playOrder([undefined, { measure: 2, jump: "D.S. al Coda" }] as never[]).problems[0]).toMatch(/no measure has a segno/);
    expect(playOrder([{ measure: 1, jump: "To Coda" }, { measure: 2, coda: true }] as never[]).problems[0]).toMatch(/never taken/);
  });

  it("keeps the defaults for a plain D.S. al Coda", () => {
    const xml = form([{ measure: 1, segno: true }, { measure: 2, jump: "To Coda" }, { measure: 3, jump: "D.S. al Coda" }, { measure: 4, coda: true }], 4);
    expect(xml).toContain('<sound tocoda="coda"/>');
    expect(xml).toContain('<sound dalsegno="segno"/>');
  });

  it("takes a repeat before a D.C. on the same measure", () => {
    const xml = form([{ measure: 1, repeatStart: true }, { measure: 2, jump: "Fine" }, { measure: 3, repeatEnd: true, jump: "D.C. al Fine" }], 3);
    expect(xml).toContain('<sound dacapo="yes" time-only="2"/>');
    expect(xml).toContain('<sound fine="yes" time-only="3"/>');
  });
});

describe("swing playback", () => {
  it("delays off-beat eighths to the swing ratio", async () => {
    const { renderMidi } = await import("../src/render/verovio.js");
    const doc = makeDoc([
      { instrument: "drumset", measures: [{ notes: [{ sound: { swing: { first: 2, second: 1, swingType: "eighth" } } }, "ride/q", "ride/8", "ride/8", "ride/q", "ride/8", "ride/8"] }] },
    ]);
    const notes = midiNoteOns(await renderMidi(compileScore(doc).xml));
    const q = notes[1].tick; // ticks per quarter (2nd ride hit is on beat 2)
    const r3 = (x: number) => Math.round(x * 1000) / 1000;
    expect(notes.map((n) => r3(n.tick / q))).toEqual([0, 1, 1.667, 2, 3, 3.667]);
  });

  it("leaves straight scores alone", async () => {
    const { renderMidi } = await import("../src/render/verovio.js");
    const notes = midiNoteOns(await renderMidi(compileScore(makeDoc([{ instrument: "trombone", measures: [{ notes: ["C4/8", "D4/8", "E4/h."] }] }])).xml));
    expect(notes[1].tick * 2).toBe(notes[2].tick);
  });
});

describe("MIDI expression", () => {
  const midiOf = async (doc: ReturnType<typeof makeDoc>) => {
    const { renderMidi } = await import("../src/render/verovio.js");
    const { xml, resolved } = compileScore(doc);
    return renderMidi(xml, resolved);
  };
  const velocities = async (doc: ReturnType<typeof makeDoc>) => midiNoteOns(await midiOf(doc)).map((n) => n.velocity);

  it("plays dynamics and accents as velocities", async () => {
    const doc = makeDoc([
      {
        instrument: "trombone",
        measures: [
          { notes: [{ pitch: "C4", dur: "q", dir: { dynamics: "p" } }, "D4/q", { pitch: "E4", dur: "q", articulations: ["accent"] }, { pitch: "F4", dur: "q", articulations: ["marcato"] }] },
          { notes: [{ pitch: "G4", dur: "h", dir: { dynamics: "ff" } }, { pitch: "A4", dur: "h", velocity: 30 }] },
        ],
      },
    ]);
    // p = 54% of forte (49); accent +14%, marcato +20%; ff = 124% (112); an explicit velocity wins
    expect(await velocities(doc)).toEqual([49, 49, 61, 67, 112, 30]);
  });

  it("starts at mf and ramps hairpins toward the next dynamic", async () => {
    const doc = makeDoc([
      {
        instrument: "trombone",
        measures: [
          { notes: ["C4/q", { pitch: "C4", dur: "q", dir: [{ dynamics: "p" }, { wedge: "cresc" }] }, "C4/q", "C4/q"] },
          { notes: ["C4/q", "C4/q", "C4/q", "C4/q", { wedge: "stop" }] },
          { notes: [{ pitch: "C4", dur: "w", dir: { dynamics: "f" } }] },
        ],
      },
    ]);
    const v = await velocities(doc);
    expect(v[0]).toBe(80); // no dynamic yet: mf
    expect(v[1]).toBe(49);
    for (let i = 2; i < 8; i++) expect(v[i]).toBeGreaterThan(v[i - 1]);
    expect(v[7]).toBeLessThan(95);
    expect(v[8]).toBe(95);
  });

  it("drops to piano after fp and colours only the attack of sfz", async () => {
    const doc = makeDoc([
      { instrument: "trombone", measures: [{ notes: [{ pitch: "C4", dur: "q", dir: { dynamics: "mf" } }, { pitch: "C4", dur: "q", dir: { dynamics: "fp" } }, "C4/q", { pitch: "C4", dur: "q", dir: { dynamics: "sfz" } }] }, { notes: ["C4/w"] }] },
    ]);
    expect(await velocities(doc)).toEqual([80, 95, 49, 101, 49]);
  });

  it("accents only the attack of a sustained note", async () => {
    const accent = (dur: string, tie = false) => ({ pitch: "C4", dur, articulations: ["accent"], ...(tie ? { tie: true } : {}) });
    const doc = makeDoc([
      {
        instrument: "trombone",
        measures: [
          { notes: [accent("8"), "r/8", accent("q"), accent("q."), "r/8"] },
          { notes: [accent("h"), "r/h"] },
          { notes: [accent("w")] },
          // an accented eighth tied into a dotted half sounds as long as a whole note
          { notes: [accent("8", true), "C4/h.", "r/8"] },
          { notes: ["r/h.", "r/8", accent("8", true)] },
          { notes: ["C4/w"] },
          { notes: ["C4/q", "r/h."] },
        ],
      },
    ]);
    // mf = 80; the full accent is +14% (93), half of it is left at a dotted quarter, a quarter of it from a half note on
    expect(await velocities(doc)).toEqual([93, 93, 88, 83, 83, 83, 83, 80]);
  });

  it("lands a sustained fp near piano and a sustained sfz near the level around it", async () => {
    const doc = makeDoc([
      {
        instrument: "trombone",
        measures: [
          { notes: [{ pitch: "C4", dur: "q", dir: { dynamics: "fp" } }, "C4/q", "r/h"] },
          { notes: [{ pitch: "C4", dur: "w", dir: { dynamics: "fp" } }] },
          { notes: [{ pitch: "C4", dur: "8", tie: true, dir: { dynamics: "fp" } }, "C4/h.", "r/8"] },
          { notes: [{ pitch: "C4", dur: "w", dir: { dynamics: "sfz" } }] },
        ],
      },
    ]);
    // f = 95, p = 49, sfz = 101: a long note keeps a quarter of the way from the settled level to the attack
    expect(await velocities(doc)).toEqual([95, 49, 60, 60, 62]);
  });

  it("follows the play order through repeats", async () => {
    const doc = makeDoc(
      [{ instrument: "trombone", measures: [{ notes: [{ pitch: "C4", dur: "w", dir: { dynamics: "p" } }] }, { notes: [{ pitch: "D4", dur: "w", dir: { dynamics: "f" } }] }] }],
      [{ measure: 1, repeatStart: true }, { measure: 2, repeatEnd: true }],
    );
    // the second time through, bar 1 is piano again even though bar 2 left the part at forte
    expect(await velocities(doc)).toEqual([49, 95, 49, 95]);
  });

  it("gives each part its own dynamics", async () => {
    const doc = makeDoc([
      { instrument: "trombone", measures: [{ notes: [{ pitch: "C4", dur: "w", dir: { dynamics: "pp" } }] }] },
      { instrument: "tuba", measures: [{ notes: [{ pitch: "C2", dur: "w", dir: { dynamics: "ff" } }] }] },
    ]);
    const notes = midiNoteOns(await midiOf(doc));
    expect(notes.find((n) => n.key === 60)!.velocity).toBe(32);
    expect(notes.find((n) => n.key === 36)!.velocity).toBe(112);
  });

  it("holds a fermata by slowing the tempo under it", async () => {
    const { parseMidi } = await import("../src/render/midi.js");
    const doc = makeDoc(
      [{ instrument: "trombone", measures: [{ notes: ["C4/h", { pitch: "D4", dur: "h", fermata: true }] }, { notes: ["E4/w"] }] }],
      [{ measure: 1, tempo: 120 }],
    );
    const f = parseMidi(await midiOf(doc));
    const tempos = f.tracks.flat().filter((e) => e.data[0] === 0xff && e.data[1] === 0x51).map((e) => ({ beat: e.tick / f.division, bpm: Math.round(60e6 / e.data.readUIntBE(3, 3)) }));
    // a half-note fermata lasts twice as long, then the tempo comes back
    expect(tempos).toEqual([{ beat: 0, bpm: 120 }, { beat: 2, bpm: 60 }, { beat: 4, bpm: 120 }]);
  });

  it("keeps the old flat velocity when no score is given", async () => {
    const { renderMidi } = await import("../src/render/verovio.js");
    const { xml } = compileScore(makeDoc([{ instrument: "trombone", measures: [{ notes: [{ pitch: "C4", dur: "w", dir: { dynamics: "pp" } }] }] }]));
    expect(midiNoteOns(await renderMidi(xml)).map((n) => n.velocity)).toEqual([90]);
  });
});

describe("preview-only rewrites", () => {
  it("draws slash measures as one slash per beat and keeps chord symbols", async () => {
    const { previewXml } = await import("../src/render/verovio.js");
    const { xml } = compileScore(
      makeDoc([{ instrument: "drumset", measures: [{ slashes: true, chords: ["Bb7", "Eb7"], notes: ["ride/q", "ride/8", "ride/8", "ride/q", "ride/8", "ride/8"] }, { notes: ["R"] }] }]),
    );
    const m1 = /<measure number="1"[\s\S]*?<\/measure>/.exec(previewXml(xml))![0];
    expect(m1.match(/<notehead>slash<\/notehead>/g)).toHaveLength(4);
    expect(m1).not.toContain("<notehead>x</notehead>");
    expect(m1.match(/<harmony>/g)).toHaveLength(2);
    // Eb7 (beat 3) sits in front of the third slash
    expect(m1.indexOf("<root-step>E</root-step>")).toBeGreaterThan(m1.split("<notehead>slash</notehead>")[0].length + m1.split("<notehead>slash</notehead>")[1].length);
  });

  it("moves an end-of-measure To Coda in front of the last note", async () => {
    const { previewXml } = await import("../src/render/verovio.js");
    const { xml } = compileScore(makeDoc([{ instrument: "trombone", measures: [{ notes: ["C4/h", "D4/h"] }, { notes: ["C4/w"] }] }], [{ measure: 1, jump: "To Coda" }, { measure: 2, coda: true }] as never));
    const m1 = /<measure number="1"[\s\S]*?<\/measure>/.exec(previewXml(xml))![0];
    expect(m1.indexOf("To Coda")).toBeLessThan(m1.indexOf("<step>D</step>"));
    expect(m1.indexOf("To Coda")).toBeGreaterThan(m1.indexOf("<step>C</step>"));
  });
});

describe("slash notation", () => {
  const time = ["ride/q", "ride/8", "ride/8", "ride/q", "ride/8", "ride/8"];
  const catchBar = { voices: [{ staff: 1, events: ["r/h", "r/8", { perc: "snare", dur: "8", articulations: ["accent"] }, { perc: "snare", dur: "q", articulations: ["accent"] }] }, { staff: 1, events: ["kick/q", "pedal_hihat/q", "kick/q", "pedal_hihat/q"] }] };

  it("writes rhythmic slashes with stems and restarts the section when the style changes", () => {
    const { xml } = compileScore(makeDoc([{ instrument: "drumset", measures: [{ slashes: true, notes: time }, { slashes: "rhythm", ...catchBar }, { notes: time }] }]));
    const m = (n: number) => new RegExp(`<measure number="${n}"[\\s\\S]*?</measure>`).exec(xml)![0];
    expect(m(1)).toContain('<slash type="start" use-stems="no"/>');
    expect(m(2).indexOf('<slash type="stop"/>')).toBeLessThan(m(2).indexOf('<slash type="start" use-stems="yes"/>'));
    expect(m(3)).toContain('<slash type="stop"/>');
    expect(xsdErrors(xml)).toBeNull();
  });

  it("previews rhythmic slashes as the first voice's rhythm", async () => {
    const { previewXml } = await import("../src/render/verovio.js");
    const { xml } = compileScore(makeDoc([{ instrument: "drumset", measures: [{ slashes: "rhythm", chords: ["Bb7"], ...catchBar }] }]));
    const m1 = /<measure number="1"[\s\S]*?<\/measure>/.exec(previewXml(xml))![0];
    // two stemmed slash heads (the catch) plus the two rests; the kick/hi-hat voice is gone
    expect(m1.match(/<notehead>slash<\/notehead>/g)).toHaveLength(2);
    expect(m1.match(/<stem>up<\/stem><notehead>slash/g)).toHaveLength(2);
    expect(m1.match(/<rest/g)).toHaveLength(2);
    expect(m1).not.toContain("<backup>");
    expect(m1).toContain("<root-step>B</root-step>");
  });

  it("warns when beat slashes would hide accents or fills", () => {
    const doc = makeDoc([{ instrument: "drumset", measures: [{ slashes: true, ...catchBar }, { slashes: "rhythm", ...catchBar }, { slashes: true, notes: time }] }]);
    const hidden = compileScore(doc).warnings.filter((w) => /slash notation/.test(w.message));
    expect(hidden).toHaveLength(1);
    expect(hidden[0].where).toMatch(/^m\.1 P1/);
  });
});

describe("instrument presets", () => {
  it("doesn't abbreviate the drum set as D.S. (it reads as dal segno)", () => {
    const { xml } = compileScore(makeDoc([{ instrument: "drumset", measures: [{ notes: ["R"] }] }]));
    expect(xml).toContain("<part-abbreviation>Dr.</part-abbreviation>");
  });
});
