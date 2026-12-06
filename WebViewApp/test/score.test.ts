import { corpusFiles, fixture, fixtureFiles, resetModernDocument } from "./helpers";
import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import MIDIFile from "midifile";
import { CheckboxFilterGroup, DebugMidiFile, getTracks, ScoreView } from "../midiDebugger";
import { createScore, midiToScore } from "../midiDebugger/score/musicXml";
import { spellPitch } from "../midiDebugger/score/pitch";
import { createVoices, layoutVoice, unitsPerQuarter } from "../midiDebugger/score/rhythm";
import { isDrumsModeCue, parseClefCue, parseKeyCue } from "../midiDebugger/score/scoreCues";
import { createMeasures, createScoreModel, ScoreNote, ScoreTrack } from "../midiDebugger/score/scoreModel";
import { VerovioToolkit } from "../midiDebugger/score/verovio";

const verovio = require("verovio");
const toolkitReady = new Promise<VerovioToolkit>(resolve => {
    verovio.module.onRuntimeInitialized = () => resolve(new verovio.toolkit());
});

function readMidi(bytes: Uint8Array): DebugMidiFile {
    const midifile = new MIDIFile(new Uint8Array(bytes).buffer) as DebugMidiFile;
    midifile.trackNames = getTracks(midifile);
    return midifile;
}

/** notes from [pitch, start, end] */
const notes = (...values: [number, number, number][]): ScoreNote[] =>
    values.map(([pitch, start, end], i) => ({ id: `n1-${i}`, pitch, start, end }));

const track = (trackNotes: ScoreNote[], options: Partial<ScoreTrack> = {}): ScoreTrack =>
    ({ index: 1, name: "lead", notes: trackNotes, keys: [], isDrums: false, clef: null, ...options });

/** the first voice of the first measure, e.g. "1/4 1/8. r1/16", tuplets as "1/8:3" */
function rhythm(trackNotes: ScoreNote[], beats = 4, beatType = 4): string {
    const [measure] = createMeasures([{ position: 0, beats, beatType }], 1);
    return layoutVoice(createVoices(trackNotes)[0], measure)
        .map(x => `${x.chord ? "" : "r"}1/${4 * unitsPerQuarter / x.value}${".".repeat(x.dots)}${x.tuplet ? `:${x.tuplet.actual}` : ""}`)
        .join(" ");
}

describe("score", () => {
    it("key cues", () => {
        const keys: [string, number | null][] = [
            ["score: key-c", 0], ["score: key-c#", 7], ["score: key-cb", -7], ["score: key-c#-major", 7], ["score: key-c#-minor", 4],
            ["score: key-a-minor", 0], ["score:key-Bb", -2], ["score: key-g#-major", -4], ["score: key-fb-minor", 1],
            ["score: key-h", null], ["score: key-c-dorian", null], ["key: c", null], ["A", null],
        ];
        for (const [text, fifths] of keys) {
            assert.strictEqual(parseKeyCue(text), fifths, text);
        }
        assert.ok(isDrumsModeCue("score: drums-mode"));
        assert.ok(!isDrumsModeCue("drums"));
    });

    it("writes pitches depending on the key", () => {
        const names = (fifths: number) => [60, 61, 63, 66, 70, 71].map(pitch => {
            const { step, alter, octave } = spellPitch(pitch, fifths);
            return step + (alter < 0 ? "b".repeat(-alter) : "#".repeat(alter)) + octave;
        }).join(" ");
        assert.strictEqual(names(0), "C4 C#4 Eb4 F#4 Bb4 B4");
        assert.strictEqual(names(-4), "C4 Db4 Eb4 Gb4 Bb4 Cb5");
        assert.strictEqual(names(7), "B#3 C#4 D#4 F#4 A#4 B4");
        assert.strictEqual(names(-7), "C4 Db4 Eb4 Gb4 Bb4 Cb5");
    });

    it("rhythm", () => {
        assert.strictEqual(rhythm(notes([60, 0, 4])), "1/1");
        assert.strictEqual(rhythm(notes([60, 0, 1], [60, 1, 1.75], [60, 1.75, 2])), "1/4 1/8. 1/16 r1/2");
        assert.strictEqual(rhythm(notes([60, 0, 0.5], [60, 0.5, 1.5], [60, 1.5, 2], [60, 2, 4])), "1/8 1/4 1/8 1/2");
        assert.strictEqual(rhythm(notes([60, 0, 1.5], [60, 1.5, 3]), 6, 8), "1/4. 1/4.");
        // ticks are rounded by the compiler
        assert.strictEqual(rhythm(notes([60, 0, 0.3334], [60, 0.3334, 0.6666], [60, 0.6666, 1])), "1/8:3 1/8:3 1/8:3 r1/4 r1/2");
        assert.strictEqual(rhythm(notes([60, 0, 2 / 3], [60, 2 / 3, 4 / 3], [60, 4 / 3, 2], [60, 2, 4])), "1/4:3 1/4:3 1/4:3 1/2");
        assert.strictEqual(rhythm(notes([60, 0, 0.2], [60, 0.2, 0.4], [60, 0.4, 0.6], [60, 0.6, 0.8], [60, 0.8, 1], [60, 1, 4])),
            "1/16:5 1/16:5 1/16:5 1/16:5 1/16:5 1/2.");
        // not quantized: written with the nearest 256th
        assert.strictEqual(rhythm(notes([60, 0, 0.275])).split(" ").slice(0, 2).join(" "), "1/16 1/128");
    });

    it("time signature changes begin a new measure", () => {
        const measures = createMeasures([{ position: 0, beats: 3, beatType: 4 }, { position: 5, beats: 2, beatType: 4 }], 8);
        assert.deepStrictEqual(measures.map(x => [x.start, x.length, x.beats]), [[0, 3, 3], [3, 2, 3], [5, 2, 2], [7, 2, 2]]);
    });

    it("overlapping notes get their own voice", () => {
        const voices = createVoices(notes([72, 0, 1], [64, 0, 1], [48, 0, 2], [72, 1, 2]));
        assert.deepStrictEqual(voices.map(voice => voice.map(chord => chord.notes.map(x => x.pitch))), [[[72, 64], [72]], [[48]]]);
    });

    it("the key is valid for its track only, accidentals are written once per measure", () => {
        const melody: [number, number, number][] = [[61, 0, 1], [60, 1, 2], [60, 2, 3], [61, 3, 5]];
        const { musicXml: xml } = createScore({
            tracks: [track(notes(...melody), { keys: [{ position: 0, fifths: 2 }] }), track(notes(...melody), { index: 2 })],
            measures: createMeasures([], 5),
        });
        const parts = xml.split("<part id").slice(1);
        assert.deepStrictEqual(parts.map(x => /<fifths>(.*?)</.exec(x)![1]), ["2", "0"]);
        assert.deepStrictEqual(parts.map(x => (x.match(/<accidental>\w+/g) || []).map(a => a.slice(12))),
            [["natural", "sharp"], ["sharp", "natural", "sharp"]]);
        assert.ok(xml.includes(`<tied type="start"/>`) && xml.includes(`id="n1-3-part2"`));
    });

    it("clef by cue, otherwise by the pitches", () => {
        assert.deepStrictEqual(["score: f-clef", "score:G-clef", "score: c-clef", "score: drums-mode", "f-clef"].map(parseClefCue),
            ["F", "G", "C", null, null]);
        const clef = (pitch: number, options: Partial<ScoreTrack> = {}) => /<clef><sign>(\w+)/.exec(
            createScore({ tracks: [track(notes([pitch, 0, 1]), options)], measures: createMeasures([], 1) }).musicXml)![1];
        assert.deepStrictEqual([clef(72), clef(48), clef(72, { clef: "F" }), clef(48, { clef: "C" })], ["G", "F", "F", "C"]);
    });

    it("written notes have their position, tied parts too", () => {
        const { notes: written } = createScore({ tracks: [track(notes([60, 3, 6], [62, 6, 7]))], measures: createMeasures([], 7) });
        assert.deepStrictEqual(written, [
            { id: "n1-0", start: 3, end: 4 }, { id: "n1-0-part2", start: 4, end: 6 }, { id: "n1-1", start: 6, end: 7 },
        ]);
    });

    it("drums mode", () => {
        const { musicXml: xml } = createScore({ tracks: [track(notes([36, 0, 1], [42, 1, 2]), { isDrums: true })], measures: createMeasures([], 2) });
        assert.ok(xml.includes("<sign>percussion</sign>"));
        assert.ok(xml.includes("<notehead>x</notehead>"));
        assert.ok(!xml.includes("<pitch>") && !xml.includes("<key>"));
    });

    it("hidden tracks are left out", () => {
        const midifile = readMidi(fixture("ipanema.sheet.mid"));
        const all = createScoreModel(midifile).tracks;
        assert.ok(all.length > 1);
        assert.deepStrictEqual(createScoreModel(midifile, x => x === all[0].index).tracks.map(x => x.index), [all[0].index]);
        assert.strictEqual(midiToScore(midifile, () => false), null);
    });

    it("verovio renders every note with its id", async function () {
        this.timeout(120000);
        const toolkit = await toolkitReady;
        for (const file of [...fixtureFiles(), ...corpusFiles()]) {
            const midifile = readMidi(new Uint8Array(fs.readFileSync(file)));
            const score = midiToScore(midifile);
            if (!score) {
                continue;
            }
            assert.ok(toolkit.loadData(score.musicXml), path.basename(file));
            const ids = new Set<string>();
            for (let page = 1; page <= toolkit.getPageCount(); ++page) {
                for (const match of Array.from(toolkit.renderToSVG(page).matchAll(/id="(n\d+-\d+-\d+(?:-part\d+)?)"/g))) {
                    ids.add(match[1]);
                }
            }
            const missing = createScoreModel(midifile).tracks.flatMap(x => x.notes).filter(x => !ids.has(x.id));
            assert.deepStrictEqual(missing, [], path.basename(file));
            assert.deepStrictEqual(score.notes.filter(x => !ids.has(x.id)), [], path.basename(file));
        }
    });

    it("view", async () => {
        resetModernDocument();
        const view = new ScoreView(document.body, new CheckboxFilterGroup(), () => toolkitReady);
        const midifile = readMidi(fixture("368_cue_in_repeats.sheet.mid"));
        await view.renderAsync(midifile);
        assert.ok(document.querySelectorAll(".score-view svg g.note").length > 0);
        const score = midiToScore(midifile)!;
        const playing = () => Array.from(document.querySelectorAll(".playing")).map(x => x.id).sort();
        const soundingAt = (position: number) => score.notes.filter(x => x.start <= position && x.end > position).map(x => x.id).sort();
        const [first] = score.notes;
        const position = (first.start + first.end) / 2;
        view.setPosition(position, true);
        assert.ok(playing().includes(first.id));
        assert.deepStrictEqual(playing(), soundingAt(position));
        // the highlighting survives rendering
        await view.renderAsync(midifile);
        assert.deepStrictEqual(playing(), soundingAt(position));
        // a note between two positions
        const skipped = score.notes.find(x => x.start > position)!;
        view.setPosition(skipped.end + 0.01, false);
        assert.ok(playing().includes(skipped.id));
        view.setPosition(0, true);
        assert.deepStrictEqual(playing(), []);
        // cleared while verovio is loading
        const rendering = view.renderAsync(midifile);
        view.clear();
        await rendering;
        assert.strictEqual(document.body.innerHTML, "");
    });
});
