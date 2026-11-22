import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import { applyEdits, nearestRootShift, parseChordDefs, parseDocument, resolveChord, toAbsolute, toRelative, transposeToChord } from "../src";

const { defs } = parseChordDefs(fs.readFileSync(path.resolve(__dirname, "../../test/fixtures/default.chords"), "utf8"));

/** `«` and `»` mark the selection, without markers: the whole text */
function convert(fn: typeof toAbsolute, chordSymbol: string, marked: string): string {
    const chord = resolveChord(chordSymbol, defs);
    assert.ok(chord, chordSymbol);
    const start = marked.indexOf("«");
    const doc = marked.replace("«", "").replace("»", "");
    const range = start < 0 ? undefined : { start, end: marked.indexOf("»") - 1 };
    return applyEdits(doc, fn(doc, chord!, { range }).edits);
}

const absolute = (chord: string, marked: string) => convert(toAbsolute, chord, marked);
const relative = (chord: string, marked: string) => convert(toRelative, chord, marked);

describe("to absolute / to relative", () => {
    describe("toAbsolute", () => {
        const cases: [string, string, string, string][] = [
            ["major triad", "C", "[{ I III V }]", "[{ c e g }]"],
            ["other root", "D", "[{ I III V }]", "[{ d f# a }]"],
            ["flat root", "Eb", "[{ I III V }]", "[{ eb g bb }]"],
            ["minor", "C-", "[{ I III V }]", "[{ c eb g }]"],
            ["the letter comes from the degree: C7 VII is bb (not a#)", "C7", "[{ VII }]", "[{ bb }]"],
            ["D7 VII", "D7", "[{ VII }]", "[{ c' }]"],
            ["sharp root", "C#", "[{ I III V }]", "[{ c# e# g# }]"],
            ["notes have only one accidental: a## is written as b", "D#7#5", "[{ V }]", "[{ b }]"],
            ["notes have only one accidental: cbb' is written as bb (flat root)", "Db07", "[{ VII }]", "[{ bb }]"],
            ["notes have only one accidental: e# stays e# (one accidental)", "C#", "[{ III }]", "[{ e# }]"],
            ["sounds like the compiler: A III is above the root", "A", "[{ I III V }]", "[{ a c#' e' }]"],
            ["negative semitones: C/7 VII=-2", "C/7", "[{ VII }]", "[{ bb, }]"],
            ["octave marks of the degree", "C", "[{ I' III,, V''' }]", "[{ c' e,, g''' }]"],
            ["degree accidentals", "C", "[{ I# IIIb V## VIIbb I### }]", "[{ c# eb a a d# }]"],
            ["adjunct degrees, forced or not", "C7", "[{ !II II !IV }]", "[{ d d f }]"],
            ["durations, ties, tags, chords, groups", "C",
                "[{ I4. \"t\"@III8~ <I III V>2 (I V)4 }]",
                "[{ c4. \"t\"@e8~ <c e g>2 (c g)4 }]"],
            ["only degrees in the selection", "C", "[{ I «III V» I }]", "[{ I e g I }]"],
            ["notes, aliases and other events are untouched", "C",
                "[{ c I \"bd\" x r \\p /cc: 7 100/ C7 }]",
                "[{ c c \"bd\" x r \\p /cc: 7 100/ C7 }]"],
        ];
        for (const [name, chord, src, expected] of cases) {
            it(`${name} (${chord})`, () => assert.strictEqual(absolute(chord, src), expected));
        }

        it("skips degrees beyond the octave limit", () => {
            const chord = resolveChord("B", defs)!;
            const src = "[{ V''''' I }]";
            const result = toAbsolute(src, chord);
            assert.strictEqual(applyEdits(src, result.edits), "[{ V''''' b }]");
            assert.deepStrictEqual(result.skipped.map(x => x.name), ["V"]);
        });
    });

    describe("toRelative", () => {
        const cases: [string, string, string, string][] = [
            ["major triad", "C", "[{ c e g }]", "[{ I III V }]"],
            ["other root", "D", "[{ d f# a }]", "[{ I III V }]"],
            ["C7 bb is VII", "C7", "[{ bb }]", "[{ VII }]"],
            ["not a chord tone: accidental", "C", "[{ c# eb }]", "[{ I# IIIb }]"],
            ["adjunct degrees are forced with !", "C", "[{ d f a b }]", "[{ !II !IV !VI !VII }]"],
            ["adjunct degree with accidental", "C7", "[{ db }]", "[{ !IIb }]"],
            ["sounds like the compiler: A c#' is III", "A", "[{ a c#' e' }]", "[{ I III V }]"],
            ["negative semitones: C/7 bb, is VII", "C/7", "[{ bb, }]", "[{ VII }]"],
            ["octaves", "C", "[{ c' e,, g''' }]", "[{ I' III,, V''' }]"],
            ["durations, ties, tags, chords, groups", "C",
                "[{ c4. \"t\"@e8~ <c e g>2 (c g)4 }]",
                "[{ I4. \"t\"@III8~ <I III V>2 (I V)4 }]"],
            ["only notes in the selection", "C", "[{ c «e g» c }]", "[{ c III V c }]"],
            ["degrees, aliases and other events are untouched", "C",
                "[{ I c \"bd\" x r \\p /cc: 7 100/ C7 }]",
                "[{ I I \"bd\" x r \\p /cc: 7 100/ C7 }]"],
        ];
        for (const [name, chord, src, expected] of cases) {
            it(`${name} (${chord})`, () => assert.strictEqual(relative(chord, src), expected));
        }
    });

    describe("round trip", () => {
        const notes = "c c# db d d# eb e f f# gb g g# ab a a# bb b c' e,, cb e# b#";
        for (const chord of ["C", "C7", "F#-7", "Bb/7", "Db07", "A13", "C/7", "E7#5#9"]) {
            it(`relative and back to absolute gives the same pitches (${chord})`, () => {
                const src = `[{ ${notes} }]`;
                const rel = relative(chord, src);
                assert.deepStrictEqual(parseDocument(rel).errors, []);
                const back = absolute(chord, rel);
                assert.deepStrictEqual(midiPitches(back), midiPitches(src), `${src}\n${rel}\n${back}`);
            });
        }
    });
});

describe("transpose to another chord", () => {
    /** `«` and `»` mark the selection, without markers: the whole text */
    function transpose(from: string, to: string, marked: string): string {
        const origin = resolveChord(from, defs)!;
        const destination = resolveChord(to, defs)!;
        assert.ok(origin && destination, `${from} ${to}`);
        const start = marked.indexOf("«");
        const doc = marked.replace("«", "").replace("»", "");
        const range = start < 0 ? undefined : { start, end: marked.indexOf("»") - 1 };
        return applyEdits(doc, transposeToChord(doc, origin, destination, { range }).edits);
    }

    describe("nearestRootShift", () => {
        const cases: [string, string, number][] = [
            ["C", "D", 2], ["C", "B", -1], ["C", "G", -5], ["C", "F", 5], ["C", "F#", 6], ["C", "Gb", 6],
            ["B", "C", 1], ["G", "C", 5], ["C#", "Db", 0], ["Eb", "A", 6], ["A", "Eb", 6],
        ];
        for (const [from, to, shift] of cases) {
            it(`${from} -> ${to}: ${shift}`, () => assert.strictEqual(nearestRootShift(resolveChord(from, defs)!, resolveChord(to, defs)!), shift));
        }
    });

    const cases: [string, string, string, string, string][] = [
        ["same chord type, other root", "C", "D", "[{ c e g c' }]", "[{ d f# a d' }]"],
        ["the nearest way down: C -> B", "C", "B", "[{ c e g }]", "[{ b, d# f# }]"],
        ["the nearest way down: C -> G", "C", "G", "[{ c e g }]", "[{ g, b, d }]"],
        ["tritone: up", "C", "F#", "[{ c }]", "[{ f# }]"],
        ["other chord type: C -> C-", "C", "C-", "[{ c e g }]", "[{ c eb g }]"],
        ["other chord type and root: C7 -> Fmaj7", "C7", "Fmaj7", "[{ c e g bb }]", "[{ f a c' e' }]"],
        ["flat root: spelled with flats", "C", "Eb", "[{ c e g }]", "[{ eb g bb }]"],
        ["non chord tones keep their distance", "C", "D", "[{ c# d f }]", "[{ d# e g }]"],
        ["octaves", "C", "D", "[{ c, e'' g,,, }]", "[{ d, f#'' a,,, }]"],
        ["durations, ties, tags, chords, groups", "C", "D",
            "[{ c4. \"t\"@e8~ <c e g>2 (c g)4 }]",
            "[{ d4. \"t\"@f#8~ <d f# a>2 (d a)4 }]"],
        ["only notes in the selection", "C", "D", "[{ c «e g» c }]", "[{ c f# a c }]"],
        ["degrees, aliases and other events are untouched", "C", "D",
            "[{ I c \"bd\" x r \\p /cc: 7 100/ C7 }]",
            "[{ I d \"bd\" x r \\p /cc: 7 100/ C7 }]"],
        ["notes beyond the octave limit are skipped", "C", "D", "[{ b''''' c }]", "[{ b''''' d }]"],
    ];
    for (const [name, from, to, src, expected] of cases) {
        it(`${name} (${from} -> ${to})`, () => assert.strictEqual(transpose(from, to, src), expected));
    }

    it("there and back again gives the same pitches", () => {
        const src = "[{ c c# d eb e f f# g ab a bb b c' e,, }]";
        for (const [from, to] of [["C", "D"], ["C", "B"], ["F#-7", "Bb-7"], ["C7", "A7"]]) {
            const there = transpose(from, to, src);
            assert.deepStrictEqual(parseDocument(there).errors, []);
            assert.deepStrictEqual(midiPitches(transpose(to, from, there)), midiPitches(src), `${from} -> ${to}: ${there}`);
        }
    });
});

/** sounding pitch of every note: semitones relative to c */
function midiPitches(src: string): number[] {
    const natural: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
    const result: number[] = [];
    const re = /([a-g])(#|b)?('*|,*)/g;
    const body = src.slice(src.indexOf("{") + 1, src.lastIndexOf("}"));
    for (const m of body.matchAll(re)) {
        const acc = { "#": 1, "b": -1 }[m[2] as string] || 0;
        const octave = m[3].startsWith("'") ? m[3].length : -m[3].length;
        result.push(natural[m[1]] + acc + 12 * octave);
    }
    return result;
}
