import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import { CHORD_ROOTS, ChordDef, allChords, parseChordDefs, resolveChord } from "../src";

const defaultChords = fs.readFileSync(path.resolve(__dirname, "../../test/fixtures/default.chords"), "utf8");

/** "X7: I=0 (II=2) ..." in a compact notation for the assertions */
function brief(def: ChordDef): string {
    const roman = ["", "I", "II", "III", "IV", "V", "VI", "VII"];
    return `${def.name}: ` + def.degrees
        .map(d => d.adjunct ? `(${roman[d.degree]}=${d.semitones})` : `${roman[d.degree]}=${d.semitones}`)
        .join(" ");
}

describe("chord definitions", () => {
    describe("parseChordDefs", () => {
        it("parses name, degrees, semitones and adjunct degrees", () => {
            const { defs, errors } = parseChordDefs("X7:  I=0  (II=2)  III=4  (IV=5)  V=7  (VI=9)  VII=10");
            assert.deepStrictEqual(errors, []);
            assert.deepStrictEqual(defs.map(brief), ["X7: I=0 (II=2) III=4 (IV=5) V=7 (VI=9) VII=10"]);
        });

        it("negative semitones", () => {
            const { defs } = parseChordDefs("X/7: I=0 III=4 V=7 VII=-2");
            assert.deepStrictEqual(defs.map(brief), ["X/7: I=0 III=4 V=7 VII=-2"]);
        });

        it("ignores comments, separator lines and empty lines", () => {
            const src = [
                "-------------------------------",
                "-- a comment",
                "",
                "X:   I=0 III=4 V=7 -- major",
                "Xmin:\tI=0 III=3 V=7",
            ].join("\n");
            const { defs, errors } = parseChordDefs(src);
            assert.deepStrictEqual(errors, []);
            assert.deepStrictEqual(defs.map(brief), ["X: I=0 III=4 V=7", "Xmin: I=0 III=3 V=7"]);
        });

        it("reports invalid lines with their line number", () => {
            const { defs, errors } = parseChordDefs("X: I=0 V=7\nY7: I=0\nX9: I=0 IIX=2");
            assert.deepStrictEqual(defs.map(x => x.name), ["X"]);
            assert.deepStrictEqual(errors.map(x => x.line), [2, 3]);
        });

        it("the default.chords of werckmeister", () => {
            const { defs, errors } = parseChordDefs(defaultChords);
            assert.deepStrictEqual(errors, []);
            assert.ok(defs.length > 50);
            const byName = new Map(defs.map(x => [x.name, x]));
            assert.strictEqual(brief(byName.get("X")!), "X: I=0 (II=2) III=4 (IV=5) V=7 (VI=9) (VII=11)");
            assert.strictEqual(brief(byName.get("X-7b5/b5")!), "X-7b5/b5: I=0 (II=2) III=3 (IV=5) V=-6 (VI=9) VII=10");
            assert.strictEqual(brief(byName.get("X7")!), "X7: I=0 (II=2) III=4 (IV=5) V=7 (VI=9) VII=10");
        });
    });

    describe("chords", () => {
        it("17 roots (sharps and flats)", () => {
            assert.deepStrictEqual(CHORD_ROOTS,
                ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"]);
        });

        it("allChords: every root with every definition", () => {
            const { defs } = parseChordDefs("X: I=0 III=4 V=7\nX7: I=0 III=4 V=7 VII=10");
            const chords = allChords(defs);
            assert.strictEqual(chords.length, 17 * 2);
            assert.deepStrictEqual(chords.slice(0, 4).map(x => x.symbol), ["C", "C7", "C#", "C#7"]);
            assert.deepStrictEqual(chords.slice(-2).map(x => x.symbol), ["B", "B7"]);
        });

        it("resolveChord", () => {
            const { defs } = parseChordDefs(defaultChords);
            const chord = resolveChord("Eb-7", defs)!;
            assert.strictEqual(chord.root, "Eb");
            assert.strictEqual(chord.def.name, "X-7");
            assert.strictEqual(resolveChord("C", defs)!.def.name, "X");
            assert.strictEqual(resolveChord("Cunknown", defs), undefined);
            assert.strictEqual(resolveChord("H7", defs), undefined);
        });
    });
});
