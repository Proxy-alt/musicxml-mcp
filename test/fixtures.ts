import { makeDoc } from "./helpers.js";

/** A score touching nearly every feature of the input model. */
export function kitchenSink() {
  return makeDoc(
    [
      {
        instrument: "flute",
        measures: [
          {
            notes: [
              { pitch: "D5", dur: "8", grace: true },
              { pitch: "C#5", dur: "q", dir: [{ dynamics: "p" }, { wedge: "cresc" }], slur: "start", articulations: ["tenuto", { type: "strong-accent", value: "down" }], lyric: "Hel-" },
              { pitch: "E5", dur: "8", ornaments: [{ type: "trill", accidentalAbove: "sharp" }], trillLine: "start", lyric: "lo" },
              { pitch: "F#5", dur: "8", trillLine: "stop", slur: "stop", lyric: "world_" },
              { tuplet: { actual: 3, normal: 2, showType: "actual", bracket: true }, notes: ["G5/8", "A5/8", { pitch: "B5", dur: "8", fermata: "square" }] },
              { wedge: "stop" },
              { pitch: "C6", dur: "8", tremolo: 3, technical: ["double-tongue", { type: "harmonic", pitch: "touching" }] },
              "r/8",
            ],
          },
          {
            notes: [
              { pitch: ["A4", "C#5"], dur: "h+8", tie: false, articulations: ["accent"], dir: [{ dynamics: ["sf", "p"] }, { dynamics: "sfffz", placement: "above" }] },
              { tuplet: "5:4", notes: ["B4/32", "C#5/32", "D5/32", "E5/32", "F#5/32"] },
              { pitch: "G5", dur: "8", accidental: "cautionary", glissando: { type: "start", text: "gliss." } },
              { pitch: "D6", dur: "8", glissando: "stop", ornaments: ["inverted-mordent", { type: "turn", slash: true }] },
            ],
          },
          { notes: [{ rest: "measure", fermata: true }] },
          {
            notes: [
              { pitch: "C+5", dur: "q", notehead: { type: "diamond", filled: false } },
              { pitch: "Ed5", dur: "q", accidental: { type: "quarter-flat", parentheses: true } },
              { pitch: "B4", dur: "q", cue: true },
              { pitch: "A4", dur: "q", color: "#CC0000", stem: "down", velocity: 100 },
            ],
          },
        ],
      },
      {
        instrument: "clarinet",
        measures: [
          { notes: [{ pitch: "D4", dur: "h.", dir: { words: "dolce", italic: true } }, { pitch: "E4", dur: "q", slur: "start", tie: true }] },
          { notes: [{ pitch: "E4", dur: "q", tie: "stop" }, { pitch: "F#4", dur: "q" }, { pitch: "G4", dur: "h", slur: "stop", articulations: ["breath"] }] },
          { notes: ["R"] },
          { notes: [{ octaveShift: "8va" }, "C6/q", "D6/q", "E6/q", "F6/q", { octaveShift: "stop" }] },
        ],
      },
      {
        instrument: "piano",
        measures: [
          {
            voices: [
              { staff: 1, events: [{ pitch: ["C4", "E4", "G4"], dur: "q", arpeggiate: true, harmony: "Cmaj7" }, "D4,F4,A4/q", { pitch: ["E4", "G4", "B4"], dur: "h", arpeggiate: "none" }] },
              { staff: 1, events: ["G3/h", "s/h"] },
              { staff: 2, events: [{ pitch: "C3", dur: "q", dir: { pedal: "start" }, figuredBass: "6 4" }, "G2/q", { pitch: "C3", dur: "q", dir: { pedal: "change" } }, { pitch: "E3", dur: "q", staff: 1 }, { pedal: "stop" }] },
            ],
          },
          {
            voices: [
              { staff: 1, events: ["C5/16", "D5/16", "E5/16", "F5/16", "G5/8.", "A5/16", { clef: "bass", staff: 1 }, "C4/q", "B3/q"] },
              { staff: 2, events: [{ figuredBass: "7 #" }, "G2/w"] },
            ],
            chords: ["G7", "Am7b5/Eb"],
          },
          { clef: { "1": "treble" }, voices: [{ staff: 1, events: ["C5/w"] }] },
          { voices: [{ staff: 1, events: [{ pitch: "C5", dur: "w", ornaments: ["trill"], dir: { dashes: "start", words: "cresc." } }] }, { staff: 2, events: [{ harmony: { numeral: "V7", key: "D" } }, "C3/w", { dashes: "stop" }] }] },
        ],
      },
      {
        instrument: "drumset",
        measures: [
          { voices: [{ events: ["hihat/8", "hihat/8", "snare,hihat/8", "hihat/8", "hihat/8", "hihat/8", { perc: ["snare", "crash"], dur: "8", articulations: ["accent"] }, "open_hihat/8"] }, { events: ["kick/q", "r/q", "kick/q", "kick/q"] }] },
          { notes: [{ tuplet: "3", notes: ["tom1/8", "tom2/8", "tom3/8"] }, "snare/q", { perc: "crash", dur: "h", tie: "let-ring" }] },
        ],
      },
      {
        instrument: "guitar_tab",
        measures: [
          { notes: ["E2,B2,E3,G#3,B3,E4/q", { pitch: "A3", dur: "q", hammerOn: "start" }, { pitch: "B3", dur: "q", hammerOn: "stop" }, { pitch: "G3", dur: "q", technical: [{ type: "bend", alter: 1 }] }] },
          { notes: [{ pitch: "E4", dur: "h", slide: "start" }, { pitch: "G4", dur: "h", slide: "stop" }] },
        ],
      },
      {
        instrument: "violin",
        measures: [
          { notes: [{ pitch: "G3", dur: "q", technical: ["down-bow"], fingering: 0 }, { pitch: "D4", dur: "q", technical: ["up-bow", "open-string"] }, { words: "pizz." }, { pitch: "A4", dur: "q", technical: ["snap-pizzicato"] }, { words: "arco" }, { pitch: "E5", dur: "q", technical: [{ type: "fingering", text: "4" }] }] },
          { notes: [{ pitch: [{ pitch: "G3", fingering: 0 }, { pitch: "E4", fingering: 2 }], dur: "h", technical: ["up-bow"] }, { stringMute: "on" }, "B4/h"] },
          { notes: [{ principalVoice: "start", principalVoiceSymbol: "Hauptstimme" }, "A4/w", { principalVoice: "stop" }] },
          { notes: [{ tuplet: { actual: 2, normal: 1, bracket: false, showNumber: "none" }, notes: [{ pitch: "G4", dur: "h", tremolo: { type: "start", marks: 3 } }, { pitch: "B4", dur: "h", tremolo: { type: "stop", marks: 3 } }] }, "C5/h"] },
        ],
      },
      {
        instrument: "harp",
        measures: [{ notes: [{ harpPedals: ["D", "C", "B", "E", "F#", "G", "Ab"] }, "C4/w"] }],
      },
      {
        instrument: "soprano",
        measures: [
          { notes: [{ pitch: "E5", dur: "q", lyric: ["Glo-", "Sanc-"] }, { pitch: "F#5", dur: "q", lyric: ["ri-", "tus"] }, { pitch: "G5", dur: "h", lyric: ["a_", { text: "ah", verse: 2, italic: true }] }] },
          { notes: [{ pitch: "F#5", dur: "q" }, { pitch: "E5", dur: "q" }, { pitch: "D5", dur: "h", lyric: { hum: true } }] },
        ],
      },
    ],
    [
      { measure: 1, time: "4/4", key: "D", tempo: { bpm: 72, beat: "q", text: "Andante" }, rehearsal: "A", repeatStart: true },
      { measure: 2, ending: "1", repeatEnd: true, systemBreak: true },
      { measure: 3, ending: { number: "2", type: "start-discontinue" }, segno: true, time: "C", key: "Bb" },
      { measure: 4, jump: "D.S. al Coda", barline: "final", fermataBarline: true },
    ],
    {
      meta: { title: "Kitchen Sink", subtitle: "every notation", composer: "Test", lyricist: "Anon", arranger: "Bot", copyright: "© 2026" },
      groups: [{ parts: ["P1", "P2"], symbol: "bracket", name: "Winds" }, { parts: ["P6"], symbol: "line" }],
    },
  );
}
