export interface ClefDef {
  sign: "G" | "F" | "C" | "percussion" | "TAB" | "jianpu" | "none";
  line?: number;
  octaveChange?: number;
}

const CLEFS: Record<string, ClefDef> = {
  treble: { sign: "G", line: 2 },
  g: { sign: "G", line: 2 },
  violin: { sign: "G", line: 2 },
  bass: { sign: "F", line: 4 },
  f: { sign: "F", line: 4 },
  alto: { sign: "C", line: 3 },
  c: { sign: "C", line: 3 },
  viola: { sign: "C", line: 3 },
  tenor: { sign: "C", line: 4 },
  soprano: { sign: "C", line: 1 },
  "mezzo-soprano": { sign: "C", line: 2 },
  mezzo: { sign: "C", line: 2 },
  baritone: { sign: "C", line: 5 },
  "baritone-c": { sign: "C", line: 5 },
  "baritone-f": { sign: "F", line: 3 },
  french: { sign: "G", line: 1 },
  subbass: { sign: "F", line: 5 },
  treble8vb: { sign: "G", line: 2, octaveChange: -1 },
  "treble-8": { sign: "G", line: 2, octaveChange: -1 },
  treble8va: { sign: "G", line: 2, octaveChange: 1 },
  "treble+8": { sign: "G", line: 2, octaveChange: 1 },
  treble15mb: { sign: "G", line: 2, octaveChange: -2 },
  treble15ma: { sign: "G", line: 2, octaveChange: 2 },
  bass8vb: { sign: "F", line: 4, octaveChange: -1 },
  "bass-8": { sign: "F", line: 4, octaveChange: -1 },
  bass8va: { sign: "F", line: 4, octaveChange: 1 },
  bass15mb: { sign: "F", line: 4, octaveChange: -2 },
  bass15ma: { sign: "F", line: 4, octaveChange: 2 },
  percussion: { sign: "percussion" },
  perc: { sign: "percussion" },
  tab: { sign: "TAB", line: 5 },
  jianpu: { sign: "jianpu" },
  none: { sign: "none" },
};

export const CLEF_NAMES = Object.keys(CLEFS);

export function parseClef(input: string | ClefDef): ClefDef {
  if (typeof input === "object") return input;
  const c = CLEFS[input.trim().toLowerCase().replace(/\s+/g, "")];
  if (!c) throw new Error(`Unknown clef "${input}". Known clefs: ${CLEF_NAMES.join(", ")} (or an object {sign, line, octaveChange}).`);
  return c;
}

export interface PercInstrument {
  key: string;
  name: string;
  /** Staff position where the note is drawn (percussion clef, 5-line staff: B4 = middle line). */
  display: string;
  notehead?: string;
  /** General MIDI percussion key (0-127, e.g. 38 = acoustic snare). */
  midi: number;
  aliases?: string[];
}

export interface InstrumentPreset {
  key: string;
  name: string;
  abbreviation: string;
  family: string;
  sound?: string;
  clefs: string[];
  transpose?: { diatonic: number; chromatic: number; octave?: number };
  /** General MIDI program, 1-128. */
  program?: number;
  /** Sounding range [lowest, highest]. */
  range?: [string, string];
  percussion?: PercInstrument[];
  tab?: { tuning: string[]; frets?: number };
  staffLines?: number;
  noKeySignature?: boolean;
}

const DRUMSET: PercInstrument[] = [
  { key: "kick", name: "Bass Drum", display: "F4", midi: 36, aliases: ["bass_drum", "bd", "kick_drum"] },
  { key: "kick2", name: "Acoustic Bass Drum", display: "E4", midi: 35 },
  { key: "snare", name: "Snare", display: "C5", midi: 38, aliases: ["sd", "snare_drum"] },
  { key: "electric_snare", name: "Electric Snare", display: "C5", midi: 40 },
  { key: "side_stick", name: "Side Stick", display: "C5", notehead: "x", midi: 37, aliases: ["cross_stick", "rimclick"] },
  { key: "ghost_snare", name: "Snare (ghost)", display: "C5", midi: 38, notehead: "normal" },
  { key: "hihat", name: "Closed Hi-Hat", display: "G5", notehead: "x", midi: 42, aliases: ["hh", "closed_hihat", "hi_hat"] },
  { key: "open_hihat", name: "Open Hi-Hat", display: "G5", notehead: "circle-x", midi: 46, aliases: ["ohh"] },
  { key: "pedal_hihat", name: "Pedal Hi-Hat", display: "D4", notehead: "x", midi: 44, aliases: ["hihat_foot", "foot_hihat"] },
  { key: "crash", name: "Crash Cymbal", display: "A5", notehead: "x", midi: 49, aliases: ["crash1"] },
  { key: "crash2", name: "Crash Cymbal 2", display: "B5", notehead: "x", midi: 57 },
  { key: "ride", name: "Ride Cymbal", display: "F5", notehead: "x", midi: 51, aliases: ["ride1"] },
  { key: "ride_bell", name: "Ride Bell", display: "F5", notehead: "diamond", midi: 53, aliases: ["bell"] },
  { key: "splash", name: "Splash Cymbal", display: "B5", notehead: "circle-x", midi: 55 },
  { key: "china", name: "China Cymbal", display: "C6", notehead: "x", midi: 52 },
  { key: "tom1", name: "High Tom", display: "E5", midi: 50, aliases: ["high_tom", "hi_tom"] },
  { key: "tom2", name: "Mid Tom", display: "D5", midi: 47, aliases: ["mid_tom", "low_mid_tom"] },
  { key: "tom3", name: "Floor Tom", display: "A4", midi: 43, aliases: ["floor_tom", "high_floor_tom"] },
  { key: "tom4", name: "Low Floor Tom", display: "G4", midi: 41, aliases: ["low_floor_tom"] },
  { key: "cowbell", name: "Cowbell", display: "E5", notehead: "triangle", midi: 56 },
  { key: "tambourine", name: "Tambourine", display: "B4", notehead: "x", midi: 54 },
  { key: "clap", name: "Hand Clap", display: "C5", notehead: "slash", midi: 39, aliases: ["handclap"] },
];

const AUX_PERCUSSION: PercInstrument[] = [
  { key: "triangle", name: "Triangle", display: "A5", notehead: "triangle", midi: 81, aliases: ["open_triangle"] },
  { key: "muted_triangle", name: "Muted Triangle", display: "A5", notehead: "x", midi: 80 },
  { key: "tambourine", name: "Tambourine", display: "G5", notehead: "x", midi: 54 },
  { key: "cowbell", name: "Cowbell", display: "F5", notehead: "triangle", midi: 56 },
  { key: "woodblock_high", name: "High Woodblock", display: "E5", notehead: "x", midi: 76, aliases: ["woodblock", "hi_woodblock"] },
  { key: "woodblock_low", name: "Low Woodblock", display: "D5", notehead: "x", midi: 77 },
  { key: "claves", name: "Claves", display: "C5", notehead: "x", midi: 75 },
  { key: "shaker", name: "Shaker", display: "B4", notehead: "x", midi: 70, aliases: ["maracas"] },
  { key: "cabasa", name: "Cabasa", display: "A4", notehead: "x", midi: 69 },
  { key: "guiro", name: "Guiro", display: "G4", notehead: "x", midi: 73, aliases: ["short_guiro"] },
  { key: "long_guiro", name: "Long Guiro", display: "G4", notehead: "slash", midi: 74 },
  { key: "bongo_high", name: "High Bongo", display: "F4", midi: 60, aliases: ["bongo_hi"] },
  { key: "bongo_low", name: "Low Bongo", display: "E4", midi: 61, aliases: ["bongo_lo"] },
  { key: "conga_mute", name: "Muted High Conga", display: "D4", notehead: "x", midi: 62 },
  { key: "conga_high", name: "Open High Conga", display: "D4", midi: 63, aliases: ["conga", "conga_hi"] },
  { key: "conga_low", name: "Low Conga", display: "C4", midi: 64, aliases: ["conga_lo", "tumba"] },
  { key: "timbale_high", name: "High Timbale", display: "B5", midi: 65 },
  { key: "timbale_low", name: "Low Timbale", display: "C6", midi: 66 },
  { key: "agogo_high", name: "High Agogo", display: "D6", notehead: "triangle", midi: 67 },
  { key: "agogo_low", name: "Low Agogo", display: "E6", notehead: "triangle", midi: 68 },
  { key: "vibraslap", name: "Vibraslap", display: "F6", notehead: "x", midi: 58 },
  { key: "whistle", name: "Whistle", display: "G6", notehead: "x", midi: 71 },
  { key: "suspended_cymbal", name: "Suspended Cymbal", display: "B5", notehead: "x", midi: 49, aliases: ["cymbal"] },
  { key: "crash_cymbals", name: "Crash Cymbals", display: "C6", notehead: "x", midi: 57, aliases: ["clash_cymbals", "piatti"] },
  { key: "gong", name: "Tam-tam", display: "A3", notehead: "diamond", midi: 52, aliases: ["tamtam", "tam_tam"] },
  { key: "snare", name: "Snare Drum", display: "C5", midi: 38 },
  { key: "bass_drum", name: "Bass Drum", display: "F4", midi: 35, aliases: ["kick"] },
  { key: "clap", name: "Hand Clap", display: "B3", notehead: "slash", midi: 39 },
];

const single = (p: PercInstrument): PercInstrument[] => [{ ...p, display: "B4" }];

const P = (x: Omit<InstrumentPreset, "key">) => x;

const PRESETS: Record<string, Omit<InstrumentPreset, "key">> = {
  // Keyboards
  piano: P({ name: "Piano", abbreviation: "Pno.", family: "keyboard", sound: "keyboard.piano", clefs: ["treble", "bass"], program: 1, range: ["A0", "C8"] }),
  electric_piano: P({ name: "Electric Piano", abbreviation: "E.Pno.", family: "keyboard", sound: "keyboard.piano.electric", clefs: ["treble", "bass"], program: 5, range: ["E1", "G7"] }),
  harpsichord: P({ name: "Harpsichord", abbreviation: "Hpscd.", family: "keyboard", sound: "keyboard.harpsichord", clefs: ["treble", "bass"], program: 7, range: ["F1", "F6"] }),
  organ: P({ name: "Organ", abbreviation: "Org.", family: "keyboard", sound: "keyboard.organ.pipe", clefs: ["treble", "bass", "bass"], program: 20, range: ["C1", "C7"] }),
  electric_organ: P({ name: "Electric Organ", abbreviation: "E.Org.", family: "keyboard", sound: "keyboard.organ", clefs: ["treble", "bass"], program: 17, range: ["C2", "C7"] }),
  celesta: P({ name: "Celesta", abbreviation: "Cel.", family: "keyboard", sound: "keyboard.celesta", clefs: ["treble", "bass"], transpose: { diatonic: 0, chromatic: 0, octave: 1 }, program: 9, range: ["C4", "C8"] }),
  accordion: P({ name: "Accordion", abbreviation: "Acc.", family: "keyboard", sound: "keyboard.accordion", clefs: ["treble", "bass"], program: 22, range: ["E1", "C7"] }),
  harp: P({ name: "Harp", abbreviation: "Hp.", family: "plucked", sound: "pluck.harp", clefs: ["treble", "bass"], program: 47, range: ["Cb1", "G#7"] }),
  // Woodwinds
  piccolo: P({ name: "Piccolo", abbreviation: "Picc.", family: "woodwind", sound: "wind.flutes.flute.piccolo", clefs: ["treble"], transpose: { diatonic: 0, chromatic: 0, octave: 1 }, program: 73, range: ["D5", "C8"] }),
  flute: P({ name: "Flute", abbreviation: "Fl.", family: "woodwind", sound: "wind.flutes.flute", clefs: ["treble"], program: 74, range: ["C4", "D7"] }),
  alto_flute: P({ name: "Alto Flute", abbreviation: "A.Fl.", family: "woodwind", sound: "wind.flutes.flute.alto", clefs: ["treble"], transpose: { diatonic: -3, chromatic: -5 }, program: 74, range: ["G3", "G6"] }),
  recorder: P({ name: "Recorder", abbreviation: "Rec.", family: "woodwind", sound: "wind.flutes.recorder.soprano", clefs: ["treble"], transpose: { diatonic: 0, chromatic: 0, octave: 1 }, program: 75, range: ["C5", "D7"] }),
  alto_recorder: P({ name: "Alto Recorder", abbreviation: "A.Rec.", family: "woodwind", sound: "wind.flutes.recorder.alto", clefs: ["treble"], program: 75, range: ["F4", "G6"] }),
  pan_flute: P({ name: "Pan Flute", abbreviation: "Pan Fl.", family: "woodwind", sound: "wind.flutes.panpipes", clefs: ["treble"], program: 76, range: ["C4", "C7"] }),
  oboe: P({ name: "Oboe", abbreviation: "Ob.", family: "woodwind", sound: "wind.reed.oboe", clefs: ["treble"], program: 69, range: ["Bb3", "A6"] }),
  english_horn: P({ name: "English Horn", abbreviation: "E.H.", family: "woodwind", sound: "wind.reed.english-horn", clefs: ["treble"], transpose: { diatonic: -4, chromatic: -7 }, program: 70, range: ["E3", "C6"] }),
  clarinet: P({ name: "Clarinet in B♭", abbreviation: "Cl.", family: "woodwind", sound: "wind.reed.clarinet.bflat", clefs: ["treble"], transpose: { diatonic: -1, chromatic: -2 }, program: 72, range: ["D3", "Bb6"] }),
  clarinet_a: P({ name: "Clarinet in A", abbreviation: "Cl.", family: "woodwind", sound: "wind.reed.clarinet.a", clefs: ["treble"], transpose: { diatonic: -2, chromatic: -3 }, program: 72, range: ["C#3", "A6"] }),
  clarinet_eb: P({ name: "Clarinet in E♭", abbreviation: "E♭ Cl.", family: "woodwind", sound: "wind.reed.clarinet.eflat", clefs: ["treble"], transpose: { diatonic: 2, chromatic: 3 }, program: 72, range: ["F3", "C7"] }),
  bass_clarinet: P({ name: "Bass Clarinet", abbreviation: "B.Cl.", family: "woodwind", sound: "wind.reed.clarinet.bass", clefs: ["treble"], transpose: { diatonic: -1, chromatic: -2, octave: -1 }, program: 72, range: ["Bb1", "G5"] }),
  bassoon: P({ name: "Bassoon", abbreviation: "Bsn.", family: "woodwind", sound: "wind.reed.bassoon", clefs: ["bass"], program: 71, range: ["Bb1", "E5"] }),
  contrabassoon: P({ name: "Contrabassoon", abbreviation: "Cbsn.", family: "woodwind", sound: "wind.reed.contrabassoon", clefs: ["bass"], transpose: { diatonic: 0, chromatic: 0, octave: -1 }, program: 71, range: ["Bb0", "G3"] }),
  soprano_sax: P({ name: "Soprano Saxophone", abbreviation: "S.Sax.", family: "woodwind", sound: "wind.reed.saxophone.soprano", clefs: ["treble"], transpose: { diatonic: -1, chromatic: -2 }, program: 65, range: ["Ab3", "E6"] }),
  alto_sax: P({ name: "Alto Saxophone", abbreviation: "A.Sax.", family: "woodwind", sound: "wind.reed.saxophone.alto", clefs: ["treble"], transpose: { diatonic: -5, chromatic: -9 }, program: 66, range: ["Db3", "A5"] }),
  tenor_sax: P({ name: "Tenor Saxophone", abbreviation: "T.Sax.", family: "woodwind", sound: "wind.reed.saxophone.tenor", clefs: ["treble"], transpose: { diatonic: -1, chromatic: -2, octave: -1 }, program: 67, range: ["Ab2", "E5"] }),
  baritone_sax: P({ name: "Baritone Saxophone", abbreviation: "Bar.Sax.", family: "woodwind", sound: "wind.reed.saxophone.baritone", clefs: ["treble"], transpose: { diatonic: -5, chromatic: -9, octave: -1 }, program: 68, range: ["C2", "A4"] }),
  harmonica: P({ name: "Harmonica", abbreviation: "Hmc.", family: "woodwind", sound: "wind.reed.harmonica", clefs: ["treble"], program: 23, range: ["C4", "C7"] }),
  // Brass
  horn: P({ name: "Horn in F", abbreviation: "Hn.", family: "brass", sound: "brass.french-horn", clefs: ["treble"], transpose: { diatonic: -4, chromatic: -7 }, program: 61, range: ["B1", "F5"] }),
  trumpet: P({ name: "Trumpet in B♭", abbreviation: "Tpt.", family: "brass", sound: "brass.trumpet.bflat", clefs: ["treble"], transpose: { diatonic: -1, chromatic: -2 }, program: 57, range: ["E3", "C6"] }),
  trumpet_c: P({ name: "Trumpet in C", abbreviation: "Tpt.", family: "brass", sound: "brass.trumpet.c", clefs: ["treble"], program: 57, range: ["F#3", "D6"] }),
  piccolo_trumpet: P({ name: "Piccolo Trumpet in B♭", abbreviation: "Picc.Tpt.", family: "brass", sound: "brass.trumpet.piccolo", clefs: ["treble"], transpose: { diatonic: 6, chromatic: 10 }, program: 57, range: ["E4", "C7"] }),
  cornet: P({ name: "Cornet in B♭", abbreviation: "Cor.", family: "brass", sound: "brass.cornet", clefs: ["treble"], transpose: { diatonic: -1, chromatic: -2 }, program: 57, range: ["E3", "C6"] }),
  flugelhorn: P({ name: "Flugelhorn", abbreviation: "Flghn.", family: "brass", sound: "brass.flugelhorn", clefs: ["treble"], transpose: { diatonic: -1, chromatic: -2 }, program: 57, range: ["E3", "C6"] }),
  trombone: P({ name: "Trombone", abbreviation: "Tbn.", family: "brass", sound: "brass.trombone.tenor", clefs: ["bass"], program: 58, range: ["E2", "F5"] }),
  bass_trombone: P({ name: "Bass Trombone", abbreviation: "B.Tbn.", family: "brass", sound: "brass.trombone.bass", clefs: ["bass"], program: 58, range: ["Bb1", "Bb4"] }),
  euphonium: P({ name: "Euphonium", abbreviation: "Euph.", family: "brass", sound: "brass.euphonium", clefs: ["bass"], program: 59, range: ["Bb1", "Bb4"] }),
  tuba: P({ name: "Tuba", abbreviation: "Tba.", family: "brass", sound: "brass.tuba", clefs: ["bass"], program: 59, range: ["D1", "F4"] }),
  // Pitched percussion
  timpani: P({ name: "Timpani", abbreviation: "Timp.", family: "percussion", sound: "drum.timpani", clefs: ["bass"], program: 48, range: ["D2", "C4"] }),
  xylophone: P({ name: "Xylophone", abbreviation: "Xyl.", family: "percussion", sound: "pitched-percussion.xylophone", clefs: ["treble"], transpose: { diatonic: 0, chromatic: 0, octave: 1 }, program: 14, range: ["F4", "C8"] }),
  marimba: P({ name: "Marimba", abbreviation: "Mar.", family: "percussion", sound: "pitched-percussion.marimba", clefs: ["treble", "bass"], program: 13, range: ["C2", "C7"] }),
  vibraphone: P({ name: "Vibraphone", abbreviation: "Vib.", family: "percussion", sound: "pitched-percussion.vibraphone", clefs: ["treble"], program: 12, range: ["F3", "F6"] }),
  glockenspiel: P({ name: "Glockenspiel", abbreviation: "Glk.", family: "percussion", sound: "pitched-percussion.glockenspiel", clefs: ["treble"], transpose: { diatonic: 0, chromatic: 0, octave: 2 }, program: 10, range: ["G5", "C8"] }),
  tubular_bells: P({ name: "Tubular Bells", abbreviation: "T.B.", family: "percussion", sound: "pitched-percussion.tubular-bells", clefs: ["treble"], program: 15, range: ["C4", "F5"] }),
  steel_drums: P({ name: "Steel Drums", abbreviation: "St.Dr.", family: "percussion", sound: "metal.steel-drums", clefs: ["treble"], program: 115, range: ["C4", "E6"] }),
  // Unpitched percussion
  drumset: P({ name: "Drum Set", abbreviation: "Dr.", family: "percussion", sound: "drum.group.set", clefs: ["percussion"], percussion: DRUMSET, noKeySignature: true }),
  percussion: P({ name: "Percussion", abbreviation: "Perc.", family: "percussion", sound: "drum.group", clefs: ["percussion"], percussion: AUX_PERCUSSION, noKeySignature: true }),
  snare_drum: P({ name: "Snare Drum", abbreviation: "S.D.", family: "percussion", sound: "drum.snare-drum", clefs: ["percussion"], percussion: single(DRUMSET[2]), noKeySignature: true, staffLines: 1 }),
  bass_drum: P({ name: "Bass Drum", abbreviation: "B.D.", family: "percussion", sound: "drum.bass-drum", clefs: ["percussion"], percussion: single({ ...DRUMSET[0], midi: 35 }), noKeySignature: true, staffLines: 1 }),
  cymbals: P({ name: "Crash Cymbals", abbreviation: "Cym.", family: "percussion", sound: "metal.cymbal.crash", clefs: ["percussion"], percussion: single({ ...DRUMSET[9], notehead: "x" }), noKeySignature: true, staffLines: 1 }),
  triangle: P({ name: "Triangle", abbreviation: "Tri.", family: "percussion", sound: "metal.triangle", clefs: ["percussion"], percussion: single({ ...AUX_PERCUSSION[0], notehead: "normal" }), noKeySignature: true, staffLines: 1 }),
  // Strings
  violin: P({ name: "Violin", abbreviation: "Vln.", family: "strings", sound: "strings.violin", clefs: ["treble"], program: 41, range: ["G3", "A7"] }),
  viola: P({ name: "Viola", abbreviation: "Vla.", family: "strings", sound: "strings.viola", clefs: ["alto"], program: 42, range: ["C3", "E6"] }),
  cello: P({ name: "Violoncello", abbreviation: "Vc.", family: "strings", sound: "strings.cello", clefs: ["bass"], program: 43, range: ["C2", "C6"] }),
  contrabass: P({ name: "Contrabass", abbreviation: "Cb.", family: "strings", sound: "strings.contrabass", clefs: ["bass"], transpose: { diatonic: 0, chromatic: 0, octave: -1 }, program: 44, range: ["E1", "G4"] }),
  string_ensemble: P({ name: "Strings", abbreviation: "Str.", family: "strings", sound: "strings.group", clefs: ["treble", "bass"], program: 49, range: ["C2", "C7"] }),
  // Plucked
  guitar: P({ name: "Guitar", abbreviation: "Gtr.", family: "plucked", sound: "pluck.guitar.acoustic", clefs: ["treble8vb"], program: 25, range: ["E2", "B5"], tab: { tuning: ["E2", "A2", "D3", "G3", "B3", "E4"], frets: 22 } }),
  classical_guitar: P({ name: "Classical Guitar", abbreviation: "Gtr.", family: "plucked", sound: "pluck.guitar.nylon-string", clefs: ["treble8vb"], program: 25, range: ["E2", "B5"], tab: { tuning: ["E2", "A2", "D3", "G3", "B3", "E4"], frets: 19 } }),
  electric_guitar: P({ name: "Electric Guitar", abbreviation: "E.Gtr.", family: "plucked", sound: "pluck.guitar.electric", clefs: ["treble8vb"], program: 28, range: ["E2", "E6"], tab: { tuning: ["E2", "A2", "D3", "G3", "B3", "E4"], frets: 24 } }),
  guitar_tab: P({ name: "Guitar", abbreviation: "Gtr.", family: "plucked", sound: "pluck.guitar.acoustic", clefs: ["tab"], program: 25, range: ["E2", "B5"], tab: { tuning: ["E2", "A2", "D3", "G3", "B3", "E4"], frets: 22 }, staffLines: 6, noKeySignature: true }),
  bass_guitar: P({ name: "Bass Guitar", abbreviation: "B.Gtr.", family: "plucked", sound: "pluck.bass.electric", clefs: ["bass"], transpose: { diatonic: 0, chromatic: 0, octave: -1 }, program: 34, range: ["E1", "G4"], tab: { tuning: ["E1", "A1", "D2", "G2"], frets: 24 } }),
  bass_tab: P({ name: "Bass Guitar", abbreviation: "B.Gtr.", family: "plucked", sound: "pluck.bass.electric", clefs: ["tab"], program: 34, range: ["E1", "G4"], tab: { tuning: ["E1", "A1", "D2", "G2"], frets: 24 }, staffLines: 4, noKeySignature: true }),
  acoustic_bass: P({ name: "Acoustic Bass", abbreviation: "A.B.", family: "plucked", sound: "pluck.bass.acoustic", clefs: ["bass"], transpose: { diatonic: 0, chromatic: 0, octave: -1 }, program: 33, range: ["E1", "G4"] }),
  ukulele: P({ name: "Ukulele", abbreviation: "Uke.", family: "plucked", sound: "pluck.ukulele", clefs: ["treble"], program: 25, range: ["C4", "A5"], tab: { tuning: ["G4", "C4", "E4", "A4"], frets: 15 } }),
  mandolin: P({ name: "Mandolin", abbreviation: "Mdn.", family: "plucked", sound: "pluck.mandolin", clefs: ["treble"], program: 26, range: ["G3", "E6"], tab: { tuning: ["G3", "D4", "A4", "E5"], frets: 17 } }),
  banjo: P({ name: "Banjo", abbreviation: "Bjo.", family: "plucked", sound: "pluck.banjo", clefs: ["treble8vb"], program: 106, range: ["C3", "D6"], tab: { tuning: ["G4", "D3", "G3", "B3", "D4"], frets: 22 } }),
  // Voices
  soprano: P({ name: "Soprano", abbreviation: "S.", family: "voice", sound: "voice.soprano", clefs: ["treble"], program: 53, range: ["C4", "C6"] }),
  mezzo_soprano: P({ name: "Mezzo-soprano", abbreviation: "Mz.", family: "voice", sound: "voice.mezzo-soprano", clefs: ["treble"], program: 53, range: ["A3", "A5"] }),
  alto: P({ name: "Alto", abbreviation: "A.", family: "voice", sound: "voice.alto", clefs: ["treble"], program: 53, range: ["F3", "F5"] }),
  tenor: P({ name: "Tenor", abbreviation: "T.", family: "voice", sound: "voice.tenor", clefs: ["treble8vb"], program: 53, range: ["C3", "C5"] }),
  baritone: P({ name: "Baritone", abbreviation: "Bar.", family: "voice", sound: "voice.baritone", clefs: ["bass"], program: 53, range: ["A2", "A4"] }),
  bass_voice: P({ name: "Bass", abbreviation: "B.", family: "voice", sound: "voice.bass", clefs: ["bass"], program: 53, range: ["E2", "E4"] }),
  voice: P({ name: "Voice", abbreviation: "Vo.", family: "voice", sound: "voice.vocals", clefs: ["treble"], program: 54, range: ["A3", "A5"] }),
  choir: P({ name: "Choir", abbreviation: "Ch.", family: "voice", sound: "voice.choir", clefs: ["treble", "bass"], program: 53, range: ["E2", "C6"] }),
  // Electronic
  synth_lead: P({ name: "Synth Lead", abbreviation: "Syn.", family: "electronic", sound: "synth.tone.square", clefs: ["treble"], program: 81, range: ["C2", "C8"] }),
  synth_pad: P({ name: "Synth Pad", abbreviation: "Pad", family: "electronic", sound: "synth.pad", clefs: ["treble", "bass"], program: 89, range: ["C1", "C8"] }),
  synth_bass: P({ name: "Synth Bass", abbreviation: "Syn.B.", family: "electronic", sound: "synth.bass", clefs: ["bass"], program: 39, range: ["C1", "C5"] }),
};

export function getPreset(key: string): InstrumentPreset {
  const k = key.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const aliases: Record<string, string> = {
    bb_clarinet: "clarinet", clarinet_bb: "clarinet", french_horn: "horn", horn_f: "horn", bb_trumpet: "trumpet",
    trumpet_bb: "trumpet", double_bass: "contrabass", upright_bass: "contrabass", string_bass: "contrabass", bass: "contrabass",
    violoncello: "cello", drums: "drumset", drum_kit: "drumset", kit: "drumset", acoustic_guitar: "guitar",
    cor_anglais: "english_horn", sax: "alto_sax", saxophone: "alto_sax", vibes: "vibraphone", glock: "glockenspiel",
    electric_bass: "bass_guitar", keys: "piano", grand_piano: "piano", timps: "timpani", vocals: "voice", mezzo: "mezzo_soprano",
    chimes: "tubular_bells", uke: "ukulele", strings: "string_ensemble",
  };
  const resolved = PRESETS[k] ? k : aliases[k];
  if (!resolved || !PRESETS[resolved]) throw new Error(`Unknown instrument "${key}". Call list_instruments to see presets, or define a custom part with name/clefs/transpose/midiProgram.`);
  return { key: resolved, ...PRESETS[resolved] };
}

export function listPresets(): InstrumentPreset[] {
  return Object.entries(PRESETS).map(([key, p]) => ({ key, ...p }));
}

export function findPercInstrument(map: PercInstrument[], name: string): PercInstrument | undefined {
  const k = name.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return map.find((p) => p.key === k || p.aliases?.includes(k) || p.name.toLowerCase() === name.trim().toLowerCase());
}
