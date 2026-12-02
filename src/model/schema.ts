import { z } from "zod";

const Placement = z.enum(["above", "below"]);
const LineType = z.enum(["solid", "dashed", "dotted", "wavy"]);
const StartStop = z.enum(["start", "stop"]);
const StartStopContinue = z.enum(["start", "stop", "continue"]);
const Color = z.string().regex(/^#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/, "color must be #RRGGBB or #AARRGGBB");
const Dur = z.string().min(1);
const PitchStr = z.string().min(2);

export const ClefSpec = z.union([
  z.string(),
  z.strictObject({
    sign: z.enum(["G", "F", "C", "percussion", "TAB", "jianpu", "none"]),
    line: z.number().int().optional(),
    octaveChange: z.number().int().optional(),
  }),
]);
export type ClefSpec = z.infer<typeof ClefSpec>;

export const KeySpec = z.union([
  z.string(),
  z.number().int(),
  z.strictObject({ fifths: z.number().int().min(-7).max(7), mode: z.string().optional(), cancel: z.number().int().optional(), hidden: z.boolean().optional() }),
  z.strictObject({ steps: z.array(z.string()).min(1), hidden: z.boolean().optional() }),
]);
export type KeySpec = z.infer<typeof KeySpec>;

export const TimeSpec = z.union([
  z.string(),
  z.strictObject({
    beats: z.union([z.number().int().positive(), z.string()]),
    beatType: z.number().int().positive(),
    symbol: z.enum(["common", "cut", "single-number", "note", "dotted-note", "normal"]).optional(),
    hidden: z.boolean().optional(),
  }),
]);
export type TimeSpec = z.infer<typeof TimeSpec>;

const TempoObj = z.strictObject({
  bpm: z.number().positive().optional(),
  beat: Dur.optional(),
  text: z.string().optional(),
  parentheses: z.boolean().optional(),
  hideMetronome: z.boolean().optional(),
  placement: Placement.optional(),
});
export const TempoSpec = z.union([z.number().positive(), TempoObj]);
export type TempoSpec = z.infer<typeof TempoSpec>;

const TextStyle = {
  italic: z.boolean().optional(),
  bold: z.boolean().optional(),
  fontSize: z.number().positive().optional(),
  fontFamily: z.string().optional(),
  enclosure: z.enum(["rectangle", "square", "oval", "circle", "bracket", "inverted-bracket", "triangle", "diamond", "pentagon", "hexagon", "heptagon", "octagon", "nonagon", "decagon", "none"]).optional(),
  justify: z.enum(["left", "center", "right"]).optional(),
  color: Color.optional(),
};

export const SoundSpec = z.strictObject({
  tempo: z.number().positive().optional(),
  dynamics: z.number().min(0).optional(),
  dacapo: z.boolean().optional(),
  segno: z.string().optional(),
  dalsegno: z.string().optional(),
  coda: z.string().optional(),
  tocoda: z.string().optional(),
  fine: z.boolean().optional(),
  forwardRepeat: z.boolean().optional(),
  timeOnly: z.string().optional(),
  pizzicato: z.boolean().optional(),
  pan: z.number().min(-180).max(180).optional(),
  elevation: z.number().min(-180).max(180).optional(),
  damperPedal: z.union([z.boolean(), z.number().min(0).max(100)]).optional(),
  softPedal: z.union([z.boolean(), z.number().min(0).max(100)]).optional(),
  sostenutoPedal: z.union([z.boolean(), z.number().min(0).max(100)]).optional(),
  midiProgram: z.number().int().min(1).max(128).optional(),
  midiChannel: z.number().int().min(1).max(16).optional(),
  volume: z.number().min(0).max(100).optional(),
  swing: z.union([z.literal("straight"), z.strictObject({ first: z.number().int().positive(), second: z.number().int().positive(), swingType: z.enum(["eighth", "16th"]).optional() })]).optional(),
});
export type SoundSpec = z.infer<typeof SoundSpec>;

export const DirectionSpec = z.strictObject({
  dynamics: z.union([z.string(), z.array(z.string())]).optional(),
  wedge: z.enum(["crescendo", "cresc", "<", "diminuendo", "dim", "decrescendo", "decresc", ">", "stop", "continue"]).optional(),
  niente: z.boolean().optional(),
  tempo: TempoSpec.optional(),
  metricModulation: z.strictObject({ from: Dur, to: Dur, parentheses: z.boolean().optional() }).optional(),
  words: z.string().optional(),
  rehearsal: z.string().optional(),
  segno: z.boolean().optional(),
  coda: z.boolean().optional(),
  jump: z.string().optional(),
  pedal: z.enum(["start", "stop", "change", "continue", "sostenuto", "resume", "discontinue"]).optional(),
  pedalStyle: z.enum(["sign", "line", "both"]).optional(),
  octaveShift: z.enum(["8va", "8vb", "15ma", "15mb", "22ma", "22mb", "stop"]).optional(),
  dashes: StartStopContinue.optional(),
  bracket: StartStopContinue.optional(),
  lineEnd: z.enum(["up", "down", "both", "arrow", "none"]).optional(),
  lineType: LineType.optional(),
  stringMute: z.enum(["on", "off"]).optional(),
  damp: z.boolean().optional(),
  dampAll: z.boolean().optional(),
  eyeglasses: z.boolean().optional(),
  harpPedals: z.array(z.string()).length(7).optional(),
  principalVoice: z.enum(["start", "stop"]).optional(),
  principalVoiceSymbol: z.enum(["Hauptstimme", "Nebenstimme", "plain", "none"]).optional(),
  staffDivide: z.enum(["down", "up", "up-down"]).optional(),
  symbol: z.string().optional(),
  image: z.string().optional(),
  percussionPictogram: z.strictObject({
    type: z.enum(["glass", "metal", "wood", "pitched", "membrane", "effect", "timpani", "beater", "stick", "stick-location", "other-percussion"]),
    value: z.string(),
    tip: z.enum(["up", "down", "left", "right", "northwest", "northeast", "southeast", "southwest"]).optional(),
  }).optional(),
  accordionRegistration: z.strictObject({ high: z.boolean().optional(), middle: z.number().int().min(1).max(3).optional(), low: z.boolean().optional() }).optional(),
  scordatura: z.array(z.strictObject({ string: z.number().int().positive(), pitch: PitchStr })).optional(),
  otherDirection: z.string().optional(),
  sound: SoundSpec.optional(),
  placement: Placement.optional(),
  staff: z.number().int().positive().optional(),
  /** Shift from the current position, as a duration ("8", "q.") or negative duration ("-8"). */
  offset: z.string().optional(),
  directive: z.boolean().optional(),
  system: z.enum(["only-top", "also-top", "none"]).optional(),
  rawXml: z.string().optional(),
  ...TextStyle,
});
export type DirectionSpec = z.infer<typeof DirectionSpec>;
export const DIRECTION_KEYS = [
  "dynamics", "wedge", "tempo", "metricModulation", "words", "rehearsal", "segno", "coda", "jump", "pedal", "octaveShift",
  "dashes", "bracket", "stringMute", "damp", "dampAll", "eyeglasses", "harpPedals", "principalVoice", "staffDivide", "symbol",
  "image", "percussionPictogram", "accordionRegistration", "scordatura", "otherDirection", "sound",
] as const;

const FrameObj = z.strictObject({
  strings: z.number().int().positive(),
  frets: z.number().int().positive(),
  firstFret: z.number().int().positive().optional(),
  notes: z.array(z.strictObject({ string: z.number().int().positive(), fret: z.number().int().min(0), fingering: z.string().optional(), barre: StartStop.optional() })),
});

export const HarmonySpec = z.union([
  z.string(),
  z.strictObject({
    symbol: z.string().optional(),
    numeral: z.string().optional(),
    root: z.string().optional(),
    kind: z.string().optional(),
    kindText: z.string().optional(),
    bass: z.string().optional(),
    inversion: z.number().int().min(0).optional(),
    degrees: z.array(z.strictObject({ value: z.number().int().positive(), alter: z.number().optional(), type: z.enum(["add", "alter", "subtract"]) })).optional(),
    key: KeySpec.optional(),
    function: z.string().optional(),
    frame: z.union([z.string(), FrameObj]).optional(),
    fingers: z.string().optional(),
    type: z.enum(["explicit", "implied", "alternate"]).optional(),
    placement: Placement.optional(),
    parentheses: z.boolean().optional(),
    staff: z.number().int().positive().optional(),
    hidden: z.boolean().optional(),
  }),
]);
export type HarmonySpec = z.infer<typeof HarmonySpec>;

export const FiguredBassSpec = z.union([
  z.string(),
  z.strictObject({ figures: z.string(), parentheses: z.boolean().optional(), dur: Dur.optional(), placement: Placement.optional() }),
]);
export type FiguredBassSpec = z.infer<typeof FiguredBassSpec>;

export const LyricObj = z.strictObject({
  text: z.string().optional(),
  syllabic: z.enum(["single", "begin", "middle", "end"]).optional(),
  extend: z.boolean().optional(),
  verse: z.number().int().positive().optional(),
  name: z.string().optional(),
  placement: Placement.optional(),
  elision: z.array(z.string()).optional(),
  italic: z.boolean().optional(),
  color: Color.optional(),
  hum: z.boolean().optional(),
  laugh: z.boolean().optional(),
});
export const LyricSpec = z.union([z.string(), LyricObj, z.null()]);
export type LyricSpec = z.infer<typeof LyricSpec>;

const TieSpec = z.union([z.boolean(), z.enum(["start", "stop", "continue", "let-ring"])]);

const AccidentalSpec = z.union([
  z.string(),
  z.strictObject({
    type: z.string(),
    cautionary: z.boolean().optional(),
    editorial: z.boolean().optional(),
    parentheses: z.boolean().optional(),
    bracket: z.boolean().optional(),
    size: z.enum(["full", "cue", "grace-cue", "large"]).optional(),
    smufl: z.string().optional(),
  }),
]);

const NoteheadSpec = z.union([
  z.string(),
  z.strictObject({ type: z.string(), filled: z.boolean().optional(), parentheses: z.boolean().optional(), smufl: z.string().optional() }),
]);

const TechnicalItem = z.union([
  z.string(),
  z.strictObject({
    type: z.string(),
    text: z.string().optional(),
    placement: Placement.optional(),
    alter: z.number().optional(),
    release: z.boolean().optional(),
    preBend: z.boolean().optional(),
    withBar: z.string().optional(),
    natural: z.boolean().optional(),
    artificial: z.boolean().optional(),
    pitch: z.enum(["base", "touching", "sounding"]).optional(),
    closed: z.enum(["yes", "no", "half"]).optional(),
    location: z.enum(["right", "bottom", "left", "top"]).optional(),
    direction: z.string().optional(),
    substitution: z.boolean().optional(),
    alternate: z.boolean().optional(),
    hand: z.enum(["left", "right"]).optional(),
    smufl: z.string().optional(),
  }),
]);

const OrnamentItem = z.union([
  z.string(),
  z.strictObject({
    type: z.string(),
    placement: z.enum(["above", "below"]).optional(),
    accidentalAbove: z.string().optional(),
    accidentalBelow: z.string().optional(),
    long: z.boolean().optional(),
    approach: z.enum(["above", "below"]).optional(),
    departure: z.enum(["above", "below"]).optional(),
    slash: z.boolean().optional(),
    text: z.string().optional(),
    smufl: z.string().optional(),
  }),
]);

const ArticulationItem = z.union([
  z.string(),
  z.strictObject({ type: z.string(), placement: Placement.optional(), value: z.string().optional(), text: z.string().optional(), smufl: z.string().optional() }),
]);

const SlurItem = z.union([
  StartStopContinue,
  z.strictObject({
    type: StartStopContinue,
    number: z.number().int().min(1).max(16).optional(),
    placement: Placement.optional(),
    orientation: z.enum(["over", "under"]).optional(),
    lineType: LineType.optional(),
    color: Color.optional(),
  }),
]);

const LineSpec = z.union([
  StartStop,
  z.strictObject({ type: StartStop, text: z.string().optional(), lineType: LineType.optional(), number: z.number().int().min(1).max(16).optional() }),
]);

export const ChordMember = z.strictObject({
  pitch: PitchStr,
  tie: TieSpec.optional(),
  accidental: AccidentalSpec.optional(),
  notehead: NoteheadSpec.optional(),
  fingering: z.union([z.string(), z.number()]).optional(),
  string: z.number().int().positive().optional(),
  fret: z.number().int().min(0).optional(),
  technical: z.array(TechnicalItem).optional(),
  articulations: z.array(ArticulationItem).optional(),
  color: Color.optional(),
  hidden: z.boolean().optional(),
  size: z.enum(["full", "cue", "grace-cue", "large"]).optional(),
  instrument: z.string().optional(),
});
export type ChordMember = z.infer<typeof ChordMember>;

const PitchOrMember = z.union([PitchStr, ChordMember]);

export const NoteSpec = z.strictObject({
  pitch: z.union([PitchOrMember, z.array(PitchOrMember).min(1)]).optional(),
  perc: z.union([z.string(), z.array(z.string()).min(1)]).optional(),
  unpitched: z.union([PitchStr, z.array(PitchStr).min(1)]).optional(),
  rest: z.union([z.boolean(), z.literal("measure")]).optional(),
  restPosition: PitchStr.optional(),
  dur: Dur.optional(),
  tie: TieSpec.optional(),
  grace: z.union([z.boolean(), z.enum(["slash", "acciaccatura", "appoggiatura"])]).optional(),
  cue: z.boolean().optional(),
  staff: z.number().int().positive().optional(),
  stem: z.enum(["up", "down", "none", "double"]).optional(),
  notehead: NoteheadSpec.optional(),
  accidental: AccidentalSpec.optional(),
  beams: z.array(z.enum(["begin", "continue", "end", "forward hook", "backward hook"])).optional(),
  color: Color.optional(),
  size: z.enum(["full", "cue", "grace-cue", "large"]).optional(),
  hidden: z.boolean().optional(),
  velocity: z.number().min(0).max(127).optional(),
  articulations: z.array(ArticulationItem).optional(),
  ornaments: z.array(OrnamentItem).optional(),
  trillLine: z.enum(["start", "stop", "continue"]).optional(),
  tremolo: z.union([z.number().int().min(0).max(8), z.strictObject({ type: z.enum(["single", "start", "stop", "unmeasured"]), marks: z.number().int().min(0).max(8).optional() })]).optional(),
  technical: z.array(TechnicalItem).optional(),
  fingering: z.union([z.string(), z.number()]).optional(),
  string: z.number().int().positive().optional(),
  fret: z.number().int().min(0).optional(),
  hammerOn: LineSpec.optional(),
  pullOff: LineSpec.optional(),
  fermata: z.union([z.boolean(), z.string(), z.strictObject({ shape: z.string().optional(), inverted: z.boolean().optional() })]).optional(),
  arpeggiate: z.union([z.boolean(), z.enum(["up", "down", "none"])]).optional(),
  glissando: LineSpec.optional(),
  slide: LineSpec.optional(),
  slur: z.union([SlurItem, z.array(SlurItem)]).optional(),
  lyric: z.union([LyricSpec, z.array(LyricSpec)]).optional(),
  dir: z.union([DirectionSpec, z.array(DirectionSpec)]).optional(),
  harmony: HarmonySpec.optional(),
  figuredBass: FiguredBassSpec.optional(),
  instrument: z.string().optional(),
  rawNotations: z.string().optional(),
  id: z.string().optional(),
});
export type NoteSpec = z.infer<typeof NoteSpec>;

export const TupletHead = z.union([
  z.string(),
  z.number().int().positive(),
  z.strictObject({
    actual: z.number().int().positive(),
    normal: z.number().int().positive(),
    normalType: Dur.optional(),
    bracket: z.boolean().optional(),
    showNumber: z.enum(["actual", "both", "none"]).optional(),
    showType: z.enum(["actual", "both", "none"]).optional(),
    placement: Placement.optional(),
  }),
]);

/** Events are validated individually (see parseEvent) for precise error messages. */
export type EventSpec =
  | string
  | NoteSpec
  | { tuplet: z.infer<typeof TupletHead>; notes: EventSpec[] }
  | DirectionSpec
  | { harmony: HarmonySpec }
  | { figuredBass: FiguredBassSpec }
  | { clef: ClefSpec; staff?: number }
  | { skip: string; staff?: number }
  | { rawXml: string; advance?: string };

export const TupletEvent = z.strictObject({ tuplet: TupletHead, notes: z.array(z.unknown()).min(1) });
export const HarmonyEvent = z.strictObject({ harmony: HarmonySpec, beat: z.number().optional(), offset: z.string().optional() });
export const FiguredBassEvent = z.strictObject({ figuredBass: FiguredBassSpec });
export const ClefEvent = z.strictObject({ clef: ClefSpec, staff: z.number().int().positive().optional() });
export const SkipEvent = z.strictObject({ skip: Dur, staff: z.number().int().positive().optional() });
export const RawEvent = z.strictObject({ rawXml: z.string(), advance: Dur.optional() });

export const VoiceSpec = z.strictObject({
  voice: z.number().int().min(1).max(16).optional(),
  staff: z.number().int().positive().optional(),
  events: z.array(z.unknown()),
});

export const PartMeasureSpec = z.strictObject({
  notes: z.array(z.unknown()).optional(),
  voices: z.array(VoiceSpec).optional(),
  clef: z.union([ClefSpec, z.record(z.string(), ClefSpec)]).optional(),
  key: KeySpec.optional(),
  directions: z.array(z.record(z.string(), z.unknown())).optional(),
  chords: z.array(z.union([z.string(), z.strictObject({ beat: z.number().positive(), chord: HarmonySpec })])).optional(),
  slashes: z.union([z.boolean(), z.enum(["beat", "rhythm"])]).optional(),
  measureRepeat: z.boolean().optional(),
  staffLines: z.number().int().min(0).max(10).optional(),
  rawXml: z.string().optional(),
  restMeasures: z.number().int().positive().optional(),
});
export type PartMeasureSpec = z.infer<typeof PartMeasureSpec> & { voices?: { voice?: number; staff?: number; events: EventSpec[] }[] };

const EndingSpec = z.union([
  z.string(),
  z.strictObject({
    number: z.string(),
    type: z.enum(["start", "stop", "discontinue", "start-stop", "start-discontinue"]),
    text: z.string().optional(),
  }),
]);

export const BAR_STYLES = ["regular", "dotted", "dashed", "heavy", "light-light", "light-heavy", "heavy-light", "heavy-heavy", "tick", "short", "none", "double", "final"] as const;

export const GlobalMeasureSpec = z.strictObject({
  measure: z.number().int().positive(),
  time: TimeSpec.optional(),
  key: KeySpec.optional(),
  pickup: z.boolean().optional(),
  number: z.string().optional(),
  tempo: TempoSpec.optional(),
  rehearsal: z.string().optional(),
  words: z.string().optional(),
  segno: z.boolean().optional(),
  coda: z.boolean().optional(),
  jump: z.string().optional(),
  repeatStart: z.boolean().optional(),
  repeatEnd: z.union([z.boolean(), z.number().int().min(2)]).optional(),
  ending: EndingSpec.optional(),
  barline: z.enum(BAR_STYLES).optional(),
  leftBarline: z.enum(BAR_STYLES).optional(),
  fermataBarline: z.boolean().optional(),
  systemBreak: z.boolean().optional(),
  pageBreak: z.boolean().optional(),
  multiRest: z.number().int().min(2).optional(),
  width: z.number().positive().optional(),
  clear: z.array(z.string()).optional(),
});
export type GlobalMeasureSpec = z.infer<typeof GlobalMeasureSpec>;

const PercDef = z.strictObject({
  key: z.string(),
  name: z.string().optional(),
  display: PitchStr,
  notehead: z.string().optional(),
  midi: z.number().int().min(0).max(127),
});

export const PartSpec = z.strictObject({
  id: z.string().regex(/^[A-Za-z_][\w.-]*$/, "part id must be an XML ID (letters, digits, _ . -)").optional(),
  instrument: z.string().optional(),
  name: z.string().optional(),
  abbreviation: z.string().optional(),
  hideName: z.boolean().optional(),
  staves: z.number().int().min(1).max(8).optional(),
  clefs: z.array(ClefSpec).optional(),
  transpose: z.union([z.null(), z.strictObject({ diatonic: z.number().int(), chromatic: z.number(), octave: z.number().int().optional(), double: z.boolean().optional() })]).optional(),
  midiProgram: z.number().int().min(1).max(128).optional(),
  midiChannel: z.number().int().min(1).max(16).optional(),
  volume: z.number().min(0).max(100).optional(),
  pan: z.number().min(-180).max(180).optional(),
  tabTuning: z.array(PitchStr).optional(),
  capo: z.number().int().min(0).optional(),
  staffLines: z.number().int().min(0).max(10).optional(),
  percussion: z.array(PercDef).optional(),
  showKeySignature: z.boolean().optional(),
  range: z.tuple([PitchStr, PitchStr]).optional(),
  soloOrEnsemble: z.union([z.literal("solo"), z.number().int().min(0)]).optional(),
});
export type PartSpec = z.infer<typeof PartSpec>;

export const GroupSpec = z.strictObject({
  parts: z.array(z.string()).min(1),
  symbol: z.enum(["bracket", "brace", "line", "square", "none"]).optional(),
  name: z.string().optional(),
  abbreviation: z.string().optional(),
  barline: z.enum(["yes", "no", "Mensurstrich"]).optional(),
});
export type GroupSpec = z.infer<typeof GroupSpec>;

export const MetaSpec = z.strictObject({
  title: z.string().optional(),
  subtitle: z.string().optional(),
  composer: z.string().optional(),
  lyricist: z.string().optional(),
  arranger: z.string().optional(),
  copyright: z.string().optional(),
  movementTitle: z.string().optional(),
  movementNumber: z.string().optional(),
  workNumber: z.string().optional(),
  opus: z.string().optional(),
  dedication: z.string().optional(),
});
export type MetaSpec = z.infer<typeof MetaSpec>;

export const SettingsSpec = z.strictObject({
  concertPitch: z.boolean().optional(),
  autoBeam: z.boolean().optional(),
  autoAccidentals: z.boolean().optional(),
  autoStems: z.boolean().optional(),
  staffSize: z.number().positive().optional(),
  pageSize: z.enum(["letter", "a4", "tabloid", "a3"]).optional(),
  landscape: z.boolean().optional(),
  musicFont: z.string().optional(),
  textFont: z.string().optional(),
});
export type SettingsSpec = z.infer<typeof SettingsSpec>;
