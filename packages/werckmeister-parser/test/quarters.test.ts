import * as assert from "assert";
import { countQuarters, durationToQuarters, Fraction } from "../src";

/** `«` and `»` mark the selection */
function count(marked: string): string {
    const start = marked.indexOf("«");
    const doc = marked.replace("«", "").replace("»", "");
    const range = { start, end: marked.indexOf("»") - 1 };
    return countQuarters(doc, range).total.toString();
}

describe("count quarters", () => {
    describe("Fraction", () => {
        it("reduces and adds", () => {
            assert.strictEqual(new Fraction(2, 4).toString(), "1/2");
            assert.strictEqual(new Fraction(1, 3).add(new Fraction(1, 3)).add(new Fraction(1, 3)).toString(), "1");
            assert.strictEqual(new Fraction(7, 2).toString(), "3 1/2");
            assert.strictEqual(new Fraction(0, 5).toString(), "0");
        });
    });

    describe("durationToQuarters", () => {
        const cases: [string, string][] = [
            ["1", "4"], ["2", "2"], ["4", "1"], ["8", "1/2"], ["16", "1/4"], ["32", "1/8"], ["64", "1/16"], ["128", "1/32"],
            ["4.", "1 1/2"], ["4..", "1 3/4"], ["4...", "1 7/8"], ["2.", "3"],
            ["8t", "1/3"], ["4t", "2/3"],
        ];
        for (const [duration, quarters] of cases) {
            it(`${duration} = ${quarters}`, () => assert.strictEqual(durationToQuarters(duration)!.toString(), quarters));
        }
    });

    const cases: [string, string, string][] = [
        ["notes with durations", "[{ «c4 d8 e8 f2» }]", "4"],
        ["default at the beginning of a voice: 1/4", "[{ «c d e» }]", "3"],
        ["without duration: the value of the predecessor", "[{ «c8 d e f2 g» }]", "5 1/2"],
        ["the predecessor may be before the selection", "[{ c8 d «e f» }]", "1"],
        ["... also across bar lines and lines", "[{ c2 d |\n e8 | «f g» }]", "1"],
        ["... but not across voices", "[{ c8 } { «c d» }]", "2"],
        ["rests, chords, ties, degrees, repeats", "[{ «r8 <c e g> c~ c I &» }]", "3"],
        ["dotted", "[{ «c4. d8 e4.. f16» }]", "4"],
        ["triplet group: (c c c)4", "[{ «(c c c)4» }]", "1"],
        ["one note of a triplet group", "[{ (c «c» c)4 }]", "1/3"],
        ["group with different inner durations", "[{ (c8 «c» c4)4 }]", "1/4"],
        ["group without duration: the sum of its events", "[{ «(c8 d e)» }]", "1 1/2"],
        ["nested groups", "[{ «((c c c)4 d)2» }]", "2"],
        ["after a group the group duration is the predecessor", "[{ (c c c)8 «d e» }]", "1"],
        ["inside a group the predecessor is the event before the group", "[{ c8 «(d e f)» }]", "1 1/2"],
        ["meta events, expressions, chord symbols, bar lines take no time", "[{ «\\p c /cc: 7 100/ !ff d | C7» }]", "2"],
        ["vorschlag takes no time", "[{ «c8-> d4» }]", "1"],
        ["tagged events", "[{ «\"t\"@c2 \"t\"@(c c c)4» }]", "3"],
        ["phrase definition", "p = c8 «d e»;\n[{ c }]", "1"],
        ["% repeats a bar: 4/4 by default", "[{ c d e f | «%» }]", "4"],
        ["=N= multi measure rest: 4/4 by default", "[{ «=3=» }]", "12"],
        ["signature 3 4", "[{ /signature: 3 4/ c d e | «% =2=» }]", "9"],
        ["signature 6 8", "[{ /signature: 6 8/ «%» }]", "3"],
        ["signature 7 16", "[{ /signature: 7 16/ «%» }]", "1 3/4"],
        ["the last signature before the event counts", "[{ /signature: 3 4/ % /signature: 5 4/ «%» }]", "5"],
        ["signature is per voice", "[{ /signature: 3 4/ } { «%» }]", "4"],
        ["notes, % and =N= together: c2 d = 4, % = 3, =2= = 6", "[{ /signature: 3 4/ «c2 d | % | =2=» }]", "13"],
    ];
    for (const [name, src, expected] of cases) {
        it(name, () => assert.strictEqual(count(src), expected));
    }

    it("several voices: per voice and in total", () => {
        const doc = "[\n{ c d }\n{ e2 f }\n]";
        const result = countQuarters(doc, { start: 0, end: doc.length });
        assert.deepStrictEqual(result.voices.map(x => x.quarters.toString()), ["2", "4"]);
        assert.strictEqual(result.total.toString(), "6");
    });

    it("phrases without duration are not counted, they are reported", () => {
        const doc = "[{ c >\"p\" d >\"p\"2 }]";
        const result = countQuarters(doc, { start: 0, end: doc.length });
        assert.strictEqual(result.total.toString(), "4");
        assert.deepStrictEqual(result.notCounted.map(x => doc.substring(x.start, x.end)), [">\"p\""]);
    });
});
