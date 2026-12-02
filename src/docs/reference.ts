export const QUICKSTART = `MusicXML MCP: compose fully-notated scores with a compact JSON music model. The server handles MusicXML details (divisions, backup/forward, beaming, accidentals, ties, transposition, voice/staff numbering) and exports valid MusicXML 4.0.

Workflow:
1. create_score: parts (instrument presets, e.g. "violin", "piano", "clarinet", "drumset", "guitar_tab"), time, key, tempo.
2. set_structure: time/key changes, tempo, rehearsal marks, repeats, endings, D.S./Coda, breaks. These apply to all parts.
3. write_measures: one part at a time, several measures per call.
4. validate_score (also shows the play order through repeats/D.S./coda), then render_preview to look at the engraving. Fix anything wrong and export_score.
   To change a few notes or marks later, use edit_measure instead of rewriting the whole measure.

Measures are addressed by 1-based position; a pickup is position 1 but is displayed as "0".
Pitches: "C4" is middle C; "F#5", "Bb3", "Ebb4", "Gx4" (double sharp). Write them in CONCERT pitch; transposing instruments are written out automatically.
Durations: w h q 8 16 32 64 (also breve, 128), dots "q." "8..", and tied sums like "h+8".
Shorthand events: "C4/q", "E4,G4,C5/h." (chord), "r/8" (rest), "R" (whole-measure rest), "s/q" (invisible space), "snare/16" (drum), "C4/q~" (tie into the next note).
Full note object: {pitch, dur, tie, slur:"start"|"stop", articulations:["staccato","accent"], ornaments:["trill"], technical:["up-bow"], fermata:true, dir:{dynamics:"p"}, lyric:"Hel-", harmony:"Cmaj7", grace:true, ...}
Tuplets: {tuplet:"3:2", notes:[...]}. Directions are events too: {dynamics:"mf"}, {wedge:"cresc"}...{wedge:"stop"}, {tempo:{bpm:90,text:"Adagio"}}, {words:"dolce"}, {pedal:"start"}, {octaveShift:"8va"}.
Voices: a measure is {notes:[...]} for one voice, or {voices:[{staff:1, events:[...]},{staff:1, events:[...]},{staff:2, events:[...]}]} for several.
Anything the model doesn't cover can be written as raw MusicXML with rawXml.
Call notation_reference(topic) for the full syntax: events, tuplets, voices, notations, directions, structure, harmony, lyrics, percussion, tab, instruments, raw, examples.`;

const TOPICS: Record<string, string> = {
  events: `# Notes, rests, chords, durations

PITCH: step + accidental + octave. Middle C = C4. Accidentals: # b ## (or x) bb, n (natural), + (quarter-sharp), #+ (three-quarter-sharp), d (quarter-flat), bd (three-quarter-flat). Unicode ♯ ♭ also accepted.
Pitches are CONCERT pitch unless settings.concertPitch=false.

DURATION: w h q 8 16 32 64 128 256 512 1024, breve, long, maxima (names like "quarter", "eighth" also work).
Dots: "q." "h.." . Tied sum: "h+8" or "q.+16" become separate notes tied together automatically.

SHORTHAND STRINGS
  "C4/q"          quarter C4
  "C4,E4,G4/h."   chord
  "r/8"           eighth rest
  "R"             whole-measure rest (centered, fills the measure; works in any meter or pickup)
  "s/q"           invisible space (MusicXML <forward>)
  "C4/q~"         tie into the next note of the same voice (matching pitch)
  "snare/16", "kick,hihat/8"   percussion instruments from the part's drum map

NOTE OBJECT (every field optional except pitch|perc|unpitched|rest and dur):
  pitch: "C4" | ["C4","E4","G4"] | [{pitch:"C4", fingering:1, tie:true, accidental:"cautionary", notehead:"diamond", string:3, fret:5, articulations:[...], technical:[...], color:"#FF0000", hidden:true}]
  perc: "snare" | ["kick","hihat"];  unpitched: "E4" (a staff position, with optional instrument)
  rest: true | "measure";  restPosition: "B4" (vertical position of the rest)
  dur: "q"
  tie: true|"start" (auto-stopped on the next same pitch) | "stop" | "continue" | "let-ring"
  grace: true|"slash"|"acciaccatura" (slashed) | "appoggiatura" (unslashed); dur gives the displayed value (default "8")
  cue: true;  size: "cue"|"large"|"grace-cue"|"full"
  staff: 2 (cross-staff note);  stem: "up"|"down"|"none"|"double"
  notehead: "x"|"diamond"|"slash"|"triangle"|"square"|"circle-x"|"cross"|"normal"|"cluster"|"do"|"re"|"mi"... or {type, filled, parentheses}
  accidental: "sharp" | "natural" | ...any MusicXML accidental ("quarter-sharp","sori","koron","slash-flat",...) | "none" (hide) | "cautionary" (courtesy in parentheses) | "editorial" | "show" (force display) | {type, parentheses, bracket, size}
  beams: ["begin","begin"] (manual, per level) | [] (never beam this note)
  color: "#RRGGBB"; hidden: true (print-object="no"); velocity: 0-127 (playback)
  id: "..." (XML id attribute)
  + notations (see topic "notations"), lyric ("lyrics"), dir (directions placed at this note), harmony (chord symbol at this note), figuredBass.

Accidentals are computed automatically from the key signature and earlier notes in the measure (per staff, per octave). Ties across barlines don't repeat the accidental.
Beams are automatic by beat (compound meters by dotted quarter; "3+2/8" by addends). Rests break beams.
With 2+ voices on a staff, voice 1 stems go up and the others down unless you set stem.`,

  tuplets: `# Tuplets and grace notes

{tuplet:"3:2", notes:["C5/8","D5/8","E5/8"]}      triplet eighths (3 in the time of 2)
{tuplet:"3", notes:[...]}  shorthand; default normal: 2->3, 3->2, 4->3, 5->4, 6->4, 7->4, 9->8 ...
{tuplet:{actual:5, normal:4, bracket:true, showNumber:"actual"|"both"|"none", showType:"actual"|"both"|"none", placement:"above", normalType:"16"}, notes:[...]}
Nesting is allowed: {tuplet:"3:2", notes:[{tuplet:"5:4", notes:[...]}, "C5/8"]}
Notes inside use their written (unscaled) values; durations are scaled automatically.

Two-note (fingered) tremolo: {tuplet:{actual:2, normal:1, bracket:false, showNumber:"none"}, notes:[{pitch:"C4",dur:"h",tremolo:{type:"start",marks:3}}, {pitch:"E4",dur:"h",tremolo:{type:"stop",marks:3}}]}  (occupies a half note)

Grace notes: {pitch:"D5", dur:"8", grace:true} placed right before the main note. grace:"appoggiatura" for no slash. Consecutive grace notes are beamed together.`,

  voices: `# Voices, staves, and measure layout

A part measure (write_measures item):
  {notes:[...events]}                                  single voice on staff 1
  {voices:[{staff:1, events:[...]}, {staff:1, events:[...]}, {staff:2, events:[...]}]}
  {voices:[{voice:3, staff:1, events:[...]}]}          explicit voice number
Default voice numbers: staff 1 -> 1,2,3,4; staff 2 -> 5,6,7,8 (in order of appearance).
Keep voice order consistent from measure to measure; ties and slurs connect within a voice.
Staves with no voices get a whole-measure rest automatically. Measures you never write are whole-measure rests.
Voices may be shorter than the measure (validate_score reports "underfull"). Use "s/q" (skip) to leave invisible gaps.

Other measure fields:
  clef: "bass" | {"2":"treble"}   clef change at the start of the measure (per staff)
  mid-measure clef change: the event {clef:"treble", staff:2} inside a voice
  key: "D"  (part-only key override, concert)
  directions: [{beat:3, dynamics:"p"}, {beat:1, words:"sul pont.", staff:1}]  directions positioned by beat (1-based, in the time signature's beat unit; 2.5 = the "and" of 2)
  chords: ["C","Am","F","G"] spread evenly over the beats, or [{beat:1, chord:"Cmaj7"}, {beat:3.5, chord:"D7/F#"}]
  slashes: true | "beat" (one slash per beat; the written notes are hidden and only play back) | "rhythm" (rhythmic slashes: the first voice's rhythm with slash noteheads, for kicks and catches)
     Consecutive slash measures form one section. Write the notes for playback, or no notes for silent "comp" slashes; add chords to show the changes.
     Beat slashes hide accents and fills, so write catches in "rhythm" measures or turn slashes off there.
  measureRepeat: true (measure-repeat sign; still write the notes for playback)
  staffLines: 1..10;  rawXml: "<...>" inserted at the start of the measure
  restMeasures: 8   expands into 8 empty (whole-rest) measures
Chord symbols, directions, and figured bass can also go inline as events: {harmony:"G7"}, {dynamics:"f"}, {figuredBass:"6 4"}.`,

  notations: `# Articulations, ornaments, technique, and other note marks

articulations: ["accent" (>), "strong-accent"/"marcato" (^), "staccato" (.), "tenuto" (-), "detached-legato"/"portato", "staccatissimo", "spiccato", "stress", "unstress", "soft-accent", "scoop", "plop", "doit", "falloff", "breath-mark"/"breath", "caesura", "other-articulation"]
  object form: {type:"strong-accent", placement:"below", value:"down"}, {type:"breath-mark", value:"tick"}, {type:"caesura", value:"thick"}
ornaments: ["trill"/"tr", "turn", "inverted-turn", "delayed-turn", "delayed-inverted-turn", "vertical-turn", "inverted-vertical-turn", "mordent" (lower), "inverted-mordent"/"prall" (upper), "shake", "schleifer", "haydn", "other-ornament"]
  object form: {type:"trill", accidentalAbove:"sharp"}, {type:"mordent", long:true}, {type:"turn", slash:true}
trillLine: "start" ... "stop"   (wavy trill extension line across notes)
tremolo: 3 (single-note tremolo slashes) | {type:"start"|"stop"|"single"|"unmeasured", marks:3}
technical: ["up-bow", "down-bow", "open-string", "thumb-position", "stopped" (+), "snap-pizzicato", "double-tongue", "triple-tongue", "heel", "toe", "fingernails", "brass-bend", "flip", "smear", "open", "half-muted", "golpe", "harmonic" (natural), "artificial-harmonic"]
  object form: {type:"harmonic", artificial:true, pitch:"touching"}, {type:"bend", alter:1, release:true}, {type:"pluck", text:"p"}, {type:"fingering", text:"1-2", substitution:true}, {type:"hole", closed:"half"}, {type:"harmon-mute", closed:"yes"}, {type:"tap", hand:"left"}, {type:"other-technical", text:"..."}
fingering: 3 | "1";  string: 2;  fret: 5  (per chord note via the pitch-object form)
hammerOn / pullOff: "start" | "stop" | {type, text}
fermata: true | "angled" | "square" | "double-angled" | "double-square" | "double-dot" | "half-curve" | "curlew" | "inverted" | {shape, inverted:true}
arpeggiate: true | "up" | "down" | "none" (non-arpeggiate bracket)
glissando / slide: "start" | "stop" | {type:"start", text:"gliss.", lineType:"wavy"}
slur: "start" | "stop" | "continue" | ["stop","start"] | {type:"start", placement:"below", lineType:"dashed"}  (numbers are handled for you; nested slurs close last-opened first)
rawNotations: "<other-notation type=\\"single\\">...</other-notation>" inserted inside <notations>`,

  directions: `# Directions (dynamics, hairpins, tempo, text, pedals, lines)

Put a direction object in a voice as an event (it applies at that point), attach it to a note with dir:{...} or dir:[...], or position it by beat with measure.directions:[{beat, ...}].
  dynamics: "ppp".."fff", "mp","mf","sf","sfz","sffz","sfp","sfpp","fp","fz","rf","rfz","pf","n", or any other text (other-dynamics); an array for combinations: ["sf","p"]
  wedge: "cresc"|"<"|"crescendo" ... "stop";  "dim"|">"|"diminuendo"|"decresc" ... "stop"; niente:true; lineType
  tempo: 120 | {bpm:120, beat:"q.", text:"Allegro", parentheses:true, hideMetronome:true}
  metricModulation: {from:"q", to:"q."}
  words: "dolce" (+ italic, bold, fontSize, fontFamily, enclosure, justify, color). "pizz." and "arco" also set playback.
  rehearsal: "A" (boxed);  segno:true;  coda:true
  jump: "D.C. al Fine" | "D.S. al Coda" | "Fine" | "To Coda" | ... (text + playback semantics)
  pedal: "start"|"stop"|"change"|"sostenuto"|"continue"|"resume"|"discontinue"; pedalStyle: "sign" (Ped./*) | "line" | "both"
  octaveShift: "8va"|"8vb"|"15ma"|"15mb"|"22ma"|"22mb" ... "stop"   (write the real pitches; the line only changes display)
  dashes: "start"|"stop" (e.g. after words:"cresc.");  bracket: "start"|"stop" (lineEnd: "up"|"down"|"both"|"arrow"|"none")
  stringMute: "on"|"off";  damp / dampAll / eyeglasses: true
  harpPedals: ["D","C","B","E","F#","G","Ab"]  (order D C B E F G A)
  principalVoice: "start"|"stop" (principalVoiceSymbol: "Hauptstimme"|"Nebenstimme")
  staffDivide: "down"|"up"|"up-down";  symbol: "<SMuFL glyph name>";  image: "file.png"
  percussionPictogram: {type:"stick", value:"timpani:soft"} | {type:"metal", value:"triangle"} | {type:"beater", value:"hammer"} ...
  accordionRegistration: {high:true, middle:2, low:true};  scordatura: [{string:4, pitch:"F2"}];  otherDirection: "..."
  sound: {tempo, dynamics, pizzicato, damperPedal, midiProgram, volume, pan, swing:{first:2, second:1, swingType:"eighth"}, ...} playback-only
     score-wide playback (e.g. swing; the MIDI export plays it swung) goes as an event at the start of the top part: {sound:{swing:{first:2, second:1, swingType:"eighth"}}}; back to straight eighths: {sound:{swing:"straight"}}
Common fields: placement:"above"|"below", staff:2, offset:"8" (shift by a duration; "-16" shifts earlier), system:"only-top"|"also-top", directive:true
rawXml: raw content for a <direction-type>.
Default placements: dynamics, hairpins, and pedals below; text, tempo, and rehearsal marks above.`,

  structure: `# Score-wide structure (set_structure)

set_structure({scoreId, measures:[{measure:1, ...}, {measure:9, ...}]})  merges into existing settings; clear:["tempo"] removes fields.
  time: "4/4" | "3/4" | "6/8" | "C" (common) | "C|" (cut) | "3+2/8" | "none" (senza misura) | {beats:3, beatType:4, symbol:"single-number", hidden:true}
  key: "C" | "Eb major" | "F# minor" | "c#" (lowercase = minor) | "D dorian" | 2 (fifths) | "none" | {steps:["F#","Bb"]} (non-traditional)
     Keys are concert keys; transposing parts get their written key automatically.
  pickup: true (anacrusis / incomplete measure; its length comes from the notes)
  number: "12a" (override the displayed measure number)
  tempo: 120 | {bpm, beat, text}   rehearsal: "A"   words: "Tutti"   segno / coda: true
  jump: "D.S. al Coda" | "D.C. al Fine" | "Fine" | "To Coda"   (placed at the end of the measure; playback takes the To Coda/Fine only after the D.S./D.C., even inside repeats)
  repeatStart: true   repeatEnd: true | 3 (times)
  ending: "1" (one-measure volta) | {number:"1", type:"start"} ... {number:"1", type:"stop"} | {number:"2", type:"discontinue"} | "start-stop" | "start-discontinue"; number may be "1, 2"
  barline (right side): "double" | "final" | "dashed" | "dotted" | "heavy" | "heavy-heavy" | "light-light" | "light-heavy" | "heavy-light" | "tick" | "short" | "none" | "regular"
  leftBarline: same values;  fermataBarline: true
  systemBreak: true | pageBreak: true   (start a new system/page at this measure)
  multiRest: 8  (show this measure and the next 7 empty measures as one multi-measure rest)
  width: 300 (measure width in tenths)
Other structural tools: insert_measures, delete_measures, copy_measures.`,

  harmony: `# Chord symbols, Roman numerals, figured bass, fretboard diagrams

Chord symbols (harmony: "..." on a note, {harmony:"..."} as an event, or measure.chords):
  "C", "Cm", "C7", "Cmaj7", "CΔ7", "Cm7", "C-7", "Cm7b5", "Cø7", "Cdim", "Cdim7", "Co7", "Caug", "C+", "C+7", "Csus4", "Csus2", "C7sus4",
  "C6", "Cm6", "C6/9", "C9", "Cmaj9", "Cm9", "C11", "C13", "Cmaj13", "Cm(maj7)", "C5", "C7alt", "C7b9", "C7(#9,b13)", "Cmaj7#11",
  "C(add9)", "Cadd2", "C7no3", "D/F#" (slash bass), "N.C."
Structured: {root:"C", kind:"dominant-ninth", bass:"E", degrees:[{value:11, alter:1, type:"add"}], kindText:"9(#11)"}
  kinds: major minor augmented diminished dominant major-seventh minor-seventh diminished-seventh augmented-seventh half-diminished major-minor major-sixth minor-sixth dominant-ninth major-ninth minor-ninth dominant-11th major-11th minor-11th dominant-13th major-13th minor-13th suspended-second suspended-fourth Neapolitan Italian French German pedal power Tristan other none
Roman numerals: {numeral:"V7"}, {numeral:"ii65", key:"C"}, {numeral:"viio7"}, {numeral:"bVI"}, {numeral:"N6"}, {numeral:"Ger+6"}
Options: type:"explicit"|"implied"|"alternate", placement:"above"|"below", hidden:true, staff:2
Guitar chord diagram: {symbol:"G", frame:"320003", fingers:"21---3"}  (low string first; x = muted; use "-" separators for frets above 9: "x-10-12-12-11-x")
  or frame:{strings:6, frets:4, firstFret:5, notes:[{string:6, fret:5, fingering:"1", barre:"start"}, ...]}
Figured bass (goes on the bass note): figuredBass:"6 4" | "7 #" | "b7" | "#6 4 3" | "6_" (extension line) | {figures:"6 5", parentheses:true, dur:"h"}
  prefixes/suffixes: # b n (natural) ## bb + / \\`,

  lyrics: `# Lyrics

lyric: "Hel-" "lo" "world"   a trailing hyphen continues the word (syllabic begin/middle/end is automatic)
lyric: "love_"               a trailing underscore adds an extender line (melisma); leave the held notes without lyrics
lyric: ["verse 1 text", "verse 2 text"]   multiple verses (null skips a verse)
lyric: {text:"ah", verse:2, syllabic:"single", extend:true, placement:"above", italic:true, elision:["e"], name:"chorus"}
lyric: {hum:true} or {laugh:true}
Elision: "a‿e" (U+203F) joins syllables under one note.`,

  percussion: `# Percussion

Presets: drumset (5-line), percussion (auxiliary: triangle, tambourine, woodblocks, congas...), snare_drum, bass_drum, cymbals, triangle (1-line).
Drum set keys: kick kick2 snare electric_snare side_stick ghost_snare hihat open_hihat pedal_hihat crash crash2 ride ride_bell splash china tom1 tom2 tom3 tom4 cowbell tambourine clap (aliases: bd, sd, hh, high_tom, floor_tom...)
Write them as "snare/8", "kick,hihat/8", or {perc:["kick","crash"], dur:"q", articulations:["accent"]}.
Typical drum groove: two voices, e.g. voices:[{events:["hihat/8","hihat/8","snare,hihat/8","hihat/8",...]}, {events:["kick/q","r/q","kick/q","r/q"]}] (stems split automatically).
Jazz swing: voices:[{events:["ride/q","ride/8","ride/8","ride/q","ride/8","ride/8"]}, {events:["kick/q","pedal_hihat/q","kick/q","pedal_hihat/q"]}] (ride on 1, 2&, 3, 4&; foot hi-hat on 2 and 4), plus a swing sound (see "directions").
Fills: tuplets work as usual, e.g. {tuplet:"3", notes:["snare/8","tom1/8","tom3/8"]}. Comping sections: measure fields slashes:true + chords (see "voices"); for ensemble catches use slashes:"rhythm" with the catch rhythm in the first voice.
Custom map on a part: percussion:[{key:"bongo", name:"Bongo", display:"E5", notehead:"x", midi:60}] (display = staff position; midi = General MIDI drum key).
Pictograms and sticking: see "directions" (percussionPictogram) and technical/articulations.`,

  tab: `# Guitar/bass tablature and fretted notation

Presets: guitar_tab (6-string TAB staff), bass_tab (4-string). Standard notation presets (guitar, electric_guitar, bass_guitar, ukulele, mandolin, banjo) carry a tuning too.
On TAB staves the string and fret are chosen automatically (lowest fret) unless you set string/fret: {pitch:"A3", dur:"q", string:4, fret:7}.
Custom tuning: part.tabTuning:["D2","A2","D3","G3","B3","E4"] (lowest string first); capo: 2.
Technique: hammerOn/pullOff:"start"/"stop", slide, {type:"bend", alter:1} (alter in semitones), harmonic, "let-ring" ties, palm muting as words:"P.M." with dashes.
Notation + TAB: create two parts (e.g. "guitar" and "guitar_tab"), write the same music to both, and group them: groups:[{parts:["P1","P2"], symbol:"bracket"}].`,

  instruments: `# Instruments, transposition, parts

create_score parts: [{instrument:"violin"}, {instrument:"clarinet", name:"Clarinet 1"}, {instrument:"piano"}, {name:"Theremin", clefs:["treble"], midiProgram:41, range:["C4","C7"]}]
Part fields: id, instrument, name, abbreviation, hideName, staves, clefs (per staff), transpose ({diatonic, chromatic, octave} written->sounding, or null for concert),
  midiProgram (1-128), midiChannel, volume, pan, tabTuning, capo, staffLines, percussion (custom drum map), showKeySignature, range [low, high] (concert), soloOrEnsemble.
Transposing presets (clarinet, trumpet, horn, alto_sax, tenor_sax, english_horn, piccolo, contrabass, guitar...) turn your concert pitches into written pitch and key.
Clefs: treble bass alto tenor soprano mezzo-soprano baritone french subbass treble8vb treble8va bass8vb bass8va percussion tab none (or {sign, line, octaveChange}).
Groups (brackets/braces): update_score groups:[{parts:["P1","P2","P3"], symbol:"bracket", name:"Woodwinds", barline:"yes"|"no"|"Mensurstrich"}]
Range warnings come from each preset's practical range. list_instruments shows all presets.`,

  raw: `# Raw MusicXML escape hatch

Anything MusicXML supports can be written as raw XML, which is checked for well-formedness and inserted verbatim:
  event {rawXml:"<print new-system=\\"yes\\"/>"}      in the voice stream; add advance:"q" if the fragment contains notes/forward that move time
  direction {rawXml:"<words>...</words>"}          content of a <direction-type>
  note {rawNotations:"<other-notation type=\\"single\\">x</other-notation>"}   inside <notations>
  measure {rawXml:"..."}                            at the start of the measure (after attributes)
Element order matters in MusicXML; export_score validates only well-formedness, so check raw fragments against the MusicXML 4.0 spec.`,

  examples: `# Examples

create_score({meta:{title:"Etude", composer:"Anon."}, parts:[{instrument:"flute"},{instrument:"piano"}], time:"3/4", key:"D", tempo:{bpm:88, text:"Andante"}})

write_measures({scoreId, partId:"P1", start:1, measures:[
  {notes:[{pitch:"F#5", dur:"q", dir:{dynamics:"p"}, slur:"start"}, "E5/8", "D5/8", {pitch:"C#5", dur:"q", slur:"stop"}]},
  {notes:[{tuplet:"3:2", notes:["B4/8","C#5/8","D5/8"]}, {pitch:"E5", dur:"h", fermata:true, articulations:["tenuto"]}]}
]})

write_measures({scoreId, partId:"P2", start:1, measures:[
  {voices:[{staff:1, events:["D4,F#4,A4/h."]}, {staff:2, events:[{pitch:"D3", dur:"q", dir:{pedal:"start"}}, "A3/q", "F#3/q"]}]},
  {voices:[{staff:1, events:[{pitch:["C#4","E4","A4"], dur:"h.", arpeggiate:true}]}, {staff:2, events:["A2/h.", {pedal:"stop"}]}]}
]})

set_structure({scoreId, measures:[{measure:1, repeatStart:true}, {measure:8, repeatEnd:true, ending:"1"}, {measure:9, ending:{number:"2", type:"start-stop"}, barline:"final"}]})`,
};

export const TOPIC_NAMES = Object.keys(TOPICS);

export function reference(topic?: string): string {
  if (!topic || topic === "all") return [QUICKSTART, ...Object.values(TOPICS)].join("\n\n");
  const t = TOPICS[topic];
  if (!t) return `Unknown topic "${topic}". Topics: ${TOPIC_NAMES.join(", ")}, all.`;
  return t;
}
