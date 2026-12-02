import { describe, expect, it } from "vitest";
import { compileScore } from "../src/compile/index.js";
import { xsdErrors } from "./helpers.js";
import { kitchenSink } from "./fixtures.js";

describe("kitchen sink", () => {
  it("compiles to schema-valid MusicXML 4.0", () => {
    const { xml, warnings } = compileScore(kitchenSink());
    const errors = warnings.filter((w) => w.level === "error");
    expect(errors).toEqual([]);
    expect(xsdErrors(xml)).toBeNull();
  });

  it("encodes key features", () => {
    const { xml } = compileScore(kitchenSink());
    for (const snippet of [
      "<grace slash=\"yes\"/>",
      "<trill-mark/>",
      "<accidental-mark placement=\"above\">sharp</accidental-mark>",
      "<wavy-line type=\"start\" number=\"1\"/>",
      "<tuplet-actual>",
      "<fermata type=\"upright\">square</fermata>",
      "<tremolo type=\"single\">3</tremolo>",
      "<touching-pitch/>",
      "<other-dynamics>",
      "<glissando type=\"start\" number=\"1\" line-type=\"wavy\">gliss.</glissando>",
      "<inverted-mordent/>",
      "<accidental cautionary=\"yes\">",
      "quarter-sharp",
      "<rest measure=\"yes\"/>",
      "<octave-shift type=\"down\" number=\"1\" size=\"8\"/>",
      "<arpeggiate/>",
      "<non-arpeggiate type=\"top\"/>",
      "<kind text=\"maj7\">major-seventh</kind>",
      "<figure-number>6</figure-number>",
      "<pedal type=\"change\"",
      "<numeral-root text=\"V7\">5</numeral-root>",
      "<unpitched>",
      "<instrument id=\"P4-I39\"/>",
      "<tied type=\"let-ring\"/>",
      "<staff-tuning line=\"1\">",
      "<hammer-on type=\"start\" number=\"1\">H</hammer-on>",
      "<bend-alter>1</bend-alter>",
      "<down-bow/>",
      "<snap-pizzicato/>",
      "pizzicato=\"yes\"",
      "<string-mute type=\"on\"/>",
      "<principal-voice type=\"start\" symbol=\"Hauptstimme\"/>",
      "<tremolo type=\"start\">3</tremolo>",
      "<pedal-step>F</pedal-step>",
      "<syllabic>begin</syllabic>",
      "<extend type=\"start\"/>",
      "<extend type=\"stop\"/>",
      "<humming/>",
      "<repeat direction=\"forward\"/>",
      "<ending number=\"1\" type=\"start\">1.</ending>",
      "<ending number=\"2\" type=\"discontinue\"/>",
      "<segno/>",
      "dalsegno=\"segno\"",
      "<print new-system=\"yes\"/>",
      "<group-name>Winds</group-name>",
      "<midi-unpitched>",
      "<time symbol=\"common\">",
    ]) {
      expect(xml, snippet).toContain(snippet);
    }
  });
});
