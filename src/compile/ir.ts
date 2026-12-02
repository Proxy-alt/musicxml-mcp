import type { Frac } from "../music/fraction.js";
import type { NoteType } from "../music/duration.js";
import type { Pitch, KeySig } from "../music/pitch.js";
import type { ClefDef } from "../music/instruments.js";
import type { ParsedHarmony, Figure, FrameSpec } from "../music/harmony.js";
import type { ChordMember, DirectionSpec, NoteSpec, GlobalMeasureSpec, LyricSpec } from "../model/schema.js";

export interface Head {
  kind: "pitch" | "unpitched" | "rest";
  /** Written pitch (after transposition) for pitched notes. */
  pitch?: Pitch;
  /** Pitch as written in the input (concert pitch unless settings.concertPitch=false). */
  concert?: Pitch;
  /** Sounding MIDI number for pitched notes. */
  soundingMidi?: number;
  /** Display position for unpitched notes and positioned rests. */
  display?: Pitch;
  measureRest?: boolean;
  member?: ChordMember;
  instrumentId?: string;
  notehead?: { type: string; filled?: boolean; parentheses?: boolean; smufl?: string };
  tieStart?: boolean;
  tieStop?: boolean;
  letRing?: boolean;
  tieExplicitStop?: boolean;
  /** Measure index of the note this tie comes from (set by tie resolution). */
  tieFromMeasure?: number;
  accidental?: { value: string; cautionary?: boolean; editorial?: boolean; parentheses?: boolean; bracket?: boolean; size?: string; smufl?: string };
  accidentalMode?: "auto" | "none" | "force" | "cautionary" | "editorial" | "explicit";
  string?: number;
  fret?: number;
}

export interface TupletMark {
  type: "start" | "stop";
  number: number;
  bracket?: boolean;
  showNumber?: string;
  showType?: string;
  placement?: string;
  actual: number;
  normal: number;
  normalType?: NoteType;
  normalDots?: number;
}

export interface SpanMark {
  type: string;
  number: number;
  placement?: string;
  orientation?: string;
  lineType?: string;
  color?: string;
  text?: string;
}

export interface ResolvedLyric {
  verse: number;
  name?: string;
  placement?: string;
  syllables: { text: string; syllabic?: string }[];
  extend?: boolean;
  extendType?: "start";
  hum?: boolean;
  laugh?: boolean;
  italic?: boolean;
  color?: string;
}

export interface NoteItem {
  kind: "note";
  onset: Frac;
  /** Sounding duration (0 for grace notes); null for measure rests until patched. */
  dur: Frac;
  measureRestPending?: boolean;
  type?: NoteType;
  dots: number;
  timeMod?: { actual: number; normal: number; normalType?: NoteType; normalDots?: number };
  tuplets: TupletMark[];
  heads: Head[];
  grace?: { slash: boolean };
  cue?: boolean;
  voice: number;
  staff: number;
  spec: NoteSpec;
  beams?: string[];
  stem?: string;
  slurs: SpanMark[];
  wavy?: SpanMark;
  glissando?: SpanMark;
  slide?: SpanMark;
  hammerOn?: SpanMark;
  pullOff?: SpanMark;
  lyrics: ResolvedLyric[];
  /** Verses whose melisma extender line ends on this note. */
  lyricExtendStops: number[];
  tupletIds: number[];
  /** Index of this note among the time-advancing notes of its voice (for tie matching). */
  seq?: number;
}

export interface DirectionItem {
  kind: "direction";
  onset: Frac;
  offset?: Frac;
  spec: DirectionSpec;
  voice: number;
  staff: number;
  /** Resolved span numbers (wedge/dashes/bracket/octave-shift). */
  numbers: Record<string, number>;
  octaveSize?: number;
}

export interface HarmonyItem {
  kind: "harmony";
  onset: Frac;
  offset?: Frac;
  harmony: ParsedHarmony;
  frame?: FrameSpec;
  options: { type?: string; placement?: string; parentheses?: boolean; hidden?: boolean; key?: KeySig; function?: string };
  staff: number;
}

export interface FiguredBassItem {
  kind: "figured-bass";
  onset: Frac;
  figures: Figure[];
  dur?: Frac;
  parentheses?: boolean;
  placement?: string;
}

export interface ClefItem {
  kind: "clef";
  onset: Frac;
  clef: ClefDef;
  staff: number;
}

export interface SkipItem {
  kind: "skip";
  onset: Frac;
  dur: Frac;
  voice: number;
  staff: number;
}

export interface RawItem {
  kind: "raw";
  onset: Frac;
  xml: string;
  advance: Frac;
}

export type Item = NoteItem | DirectionItem | HarmonyItem | FiguredBassItem | ClefItem | SkipItem | RawItem;

export interface VoiceIR {
  voice: number;
  staff: number;
  items: Item[];
  end: Frac;
}

export interface TimeInfo {
  beats: number[];
  beatType: number;
  length: Frac;
  symbol?: string;
  hidden?: boolean;
  senza?: boolean;
  /** Beam group boundaries (cumulative, in quarters). */
  beamGroups: Frac[];
  beatUnit: Frac;
  display: string;
}

export interface GlobalIR {
  index: number;
  number: string;
  implicit: boolean;
  time: TimeInfo;
  timeChanged: boolean;
  key: KeySig;
  keyChanged: boolean;
  spec: GlobalMeasureSpec | undefined;
  /** Actual length used for measure rests (pickup measures may be shorter). */
  actualLength: Frac;
}

export interface MeasureIR {
  index: number;
  voices: VoiceIR[];
  clefChanges: Map<number, ClefDef>;
  writtenKey: KeySig;
  keyChanged: boolean;
  staffLines?: number;
  /** Slash notation: "beat" = one slash per beat (notes hidden), "rhythm" = the notes' rhythm with slash heads. */
  slashes: false | "beat" | "rhythm";
  measureRepeat: boolean;
  rawXml?: string;
}

export interface Warning {
  level: "error" | "warning" | "info";
  where: string;
  message: string;
}

export type { LyricSpec };
