import _ from "lodash";
import { DebugMidiFile } from "../views/AView";
import { alterOfKey, drumNoteOf, spellPitch, WrittenPitch } from "./pitch";
import { Chord, createVoices, layoutVoice, Segment, unitsPerQuarter } from "./rhythm";
import { Clef } from "./scoreCues";
import { createScoreModel, Measure, ScoreModel, ScoreNote, ScoreTrack, tolerance } from "./scoreModel";

/** a note as written in the score, notes divided by ties have one for every part */
export interface WrittenNote {
    /** the id in the musicxml and the svg */
    id: string;
    /** in quarters */
    start: number;
    end: number;
}

export interface Score {
    musicXml: string;
    /** ordered by start */
    notes: WrittenNote[];
}

const typeNames: [number, string][] = [
    [4, "whole"], [2, "half"], [1, "quarter"], [1 / 2, "eighth"], [1 / 4, "16th"],
    [1 / 8, "32nd"], [1 / 16, "64th"], [1 / 32, "128th"], [1 / 64, "256th"],
];
const typeByValue = new Map(typeNames.map(([quarters, name]) => [quarters * unitsPerQuarter, name]));

const accidentalNames: Record<number, string> = {
    [-2]: "flat-flat", [-1]: "flat", 0: "natural", 1: "sharp", 2: "double-sharp",
};

const middleC = 60;

/** the staff line of the clef: treble, bass and alto */
const clefLines: Record<Clef, number> = { G: 2, F: 4, C: 3 };

/** the notes of a chord may be written in several tied parts, also over the bar line */
class Ties {
    private total = new Map<Chord, number>();
    private written = new Map<Chord, number>();

    constructor(segments: Segment[]) {
        for (const { chord } of segments) {
            if (chord) {
                this.total.set(chord, (this.total.get(chord) || 0) + 1);
            }
        }
    }

    /** has to be called once per segment, in order */
    next(chord: Chord): { part: number, start: boolean, stop: boolean } {
        const part = (this.written.get(chord) || 0) + 1;
        this.written.set(chord, part);
        return { part, start: part < this.total.get(chord)!, stop: part > 1 };
    }
}

type Beam = "begin" | "continue" | "end";

/** connects neighboured eighths and shorter notes of a beat */
function beamsOf(segments: Segment[]): Map<Segment, Beam> {
    const beams = new Map<Segment, Beam>();
    let run: Segment[] = [];
    const endRun = () => {
        if (run.length > 1) {
            run.forEach((x, i) => beams.set(x, i === 0 ? "begin" : i === run.length - 1 ? "end" : "continue"));
        }
        run = [];
    };
    for (const segment of segments) {
        const canHaveBeam = !!segment.chord && segment.value < unitsPerQuarter;
        if (!canHaveBeam || (run.length > 0 && run[0].group !== segment.group)) {
            endRun();
        }
        if (canHaveBeam) {
            run.push(segment);
        }
    }
    endRun();
    return beams;
}

/** the key signature at the begin of the measure, a key cue inside of a measure is valid from the next one */
function keyAt(track: ScoreTrack, measure: Measure): number {
    const key = _.findLast(track.keys, x => x.position <= measure.start + tolerance);
    return key ? key.fifths : 0;
}

function clefOf(track: ScoreTrack): string {
    if (track.isDrums) {
        return "<clef><sign>percussion</sign></clef>";
    }
    const clef = track.clef || (_.meanBy(track.notes, x => x.pitch) < middleC ? "F" : "G");
    return `<clef><sign>${clef}</sign><line>${clefLines[clef]}</line></clef>`;
}

function attributesOf(track: ScoreTrack, measure: Measure, previous: Measure | undefined): string {
    const parts: string[] = [];
    if (!previous) {
        parts.push(`<divisions>${unitsPerQuarter}</divisions>`);
    }
    const fifths = keyAt(track, measure);
    if (!track.isDrums && (!previous || keyAt(track, previous) !== fifths)) {
        parts.push(`<key><fifths>${fifths}</fifths></key>`);
    }
    if (!previous || previous.beats !== measure.beats || previous.beatType !== measure.beatType) {
        parts.push(`<time><beats>${measure.beats}</beats><beat-type>${measure.beatType}</beat-type></time>`);
    }
    if (!previous) {
        parts.push(clefOf(track));
    }
    return parts.length > 0 ? `<attributes>${parts.join("")}</attributes>` : "";
}

/** the accidentals to print: differences to the key signature and to the notes before in the same measure */
function accidentalsOf(voices: Segment[][], measureStart: number, fifths: number): Map<Segment, Map<ScoreNote, string>> {
    const result = new Map<Segment, Map<ScoreNote, string>>();
    const current = new Map<string, number>();
    const seen = new Set<Chord>();
    for (const segment of _.sortBy(voices.flat(), x => x.start)) {
        if (!segment.chord) {
            continue;
        }
        const isTied = seen.has(segment.chord) || (segment.start === 0 && segment.chord.start < measureStart - tolerance);
        seen.add(segment.chord);
        if (isTied) {
            continue;
        }
        const accidentals = new Map<ScoreNote, string>();
        for (const note of segment.chord.notes) {
            const { step, alter, octave } = spellPitch(note.pitch, fifths);
            const key = step + octave;
            if (alter !== (current.get(key) ?? alterOfKey(step, fifths))) {
                accidentals.set(note, accidentalNames[alter]);
            }
            current.set(key, alter);
        }
        result.set(segment, accidentals);
    }
    return result;
}

const pitchXml = ({ step, alter, octave }: WrittenPitch) =>
    `<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ""}<octave>${octave}</octave></pitch>`;

/** adds the written notes to `writtenNotes` */
function measureXml(track: ScoreTrack, measure: Measure, voices: Segment[][], ties: Ties, writtenNotes: WrittenNote[]): string {
    const length = Math.round(measure.length * 64) * unitsPerQuarter / 64;
    const usedVoices = voices.filter(x => x.length > 0);
    if (usedVoices.length === 0) {
        return `<note><rest measure="yes"/><duration>${length}</duration><voice>1</voice></note>`;
    }
    const xml: string[] = [];
    const fifths = keyAt(track, measure);
    const accidentals = track.isDrums ? new Map() : accidentalsOf(voices, measure.start, fifths);
    usedVoices.forEach((segments, voiceIndex) => {
        if (voiceIndex > 0) {
            xml.push(`<backup><duration>${length}</duration></backup>`);
        }
        const beams = beamsOf(segments);
        for (const segment of segments) {
            const { chord, tuplet } = segment;
            const timing = `<duration>${segment.duration}</duration>`;
            const type = `<voice>${voiceIndex + 1}</voice><type>${typeByValue.get(segment.value)}</type>${"<dot/>".repeat(segment.dots)}`;
            const timeModification = tuplet
                ? `<time-modification><actual-notes>${tuplet.actual}</actual-notes><normal-notes>${tuplet.normal}</normal-notes></time-modification>`
                : "";
            const tupletNotation = (segment.tupletStart ? `<tuplet type="start" number="1"/>` : "")
                + (segment.tupletStop ? `<tuplet type="stop" number="1"/>` : "");
            if (!chord) {
                // only the first voice shows its rests
                const visibility = voiceIndex > 0 ? ` print-object="no"` : "";
                xml.push(`<note${visibility}><rest/>${timing}${type}${timeModification}`
                    + `${tupletNotation ? `<notations>${tupletNotation}</notations>` : ""}</note>`);
                continue;
            }
            const tie = ties.next(chord);
            const beam = beams.get(segment);
            const start = measure.start + segment.start / unitsPerQuarter;
            const end = start + segment.duration / unitsPerQuarter;
            chord.notes.forEach((note, noteIndex) => {
                const id = `${note.id}${tie.part > 1 ? `-part${tie.part}` : ""}`;
                writtenNotes.push({ id, start, end });
                const drum = track.isDrums ? drumNoteOf(note.pitch) : null;
                const accidental = accidentals.get(segment)?.get(note);
                const notations = (tie.stop ? `<tied type="stop"/>` : "") + (tie.start ? `<tied type="start"/>` : "")
                    + (noteIndex === 0 ? tupletNotation : "");
                xml.push([
                    `<note id="${id}">`,
                    noteIndex > 0 ? "<chord/>" : "",
                    drum
                        ? `<unpitched><display-step>${drum.step}</display-step><display-octave>${drum.octave}</display-octave></unpitched>`
                        : pitchXml(spellPitch(note.pitch, fifths)),
                    timing,
                    tie.stop ? `<tie type="stop"/>` : "",
                    tie.start ? `<tie type="start"/>` : "",
                    type,
                    accidental ? `<accidental>${accidental}</accidental>` : "",
                    timeModification,
                    drum && drum.notehead ? `<notehead>${drum.notehead}</notehead>` : "",
                    noteIndex === 0 && beam ? `<beam number="1">${beam}</beam>` : "",
                    notations ? `<notations>${notations}</notations>` : "",
                    "</note>",
                ].join(""));
            });
        }
    });
    return xml.join("");
}

function partXml(track: ScoreTrack, measures: Measure[], writtenNotes: WrittenNote[]): string {
    const voices = createVoices(track.notes);
    const layout = measures.map(measure => voices.map(voice => layoutVoice(voice, measure)));
    const ties = new Ties(layout.flat(2));
    const xml = measures.map((measure, i) => `<measure number="${i + 1}">`
        + attributesOf(track, measure, measures[i - 1])
        + measureXml(track, measure, layout[i], ties, writtenNotes)
        + "</measure>");
    return `<part id="P${track.index}">\n${xml.join("\n")}\n</part>`;
}

export function createScore({ tracks, measures }: ScoreModel): Score {
    const notes: WrittenNote[] = [];
    const parts = tracks.map(x => `<score-part id="P${x.index}"><part-name>${_.escape(x.name)}</part-name></score-part>`);
    const musicXml = `<?xml version="1.0" encoding="UTF-8"?>\n<score-partwise version="4.0">\n<part-list>${parts.join("")}</part-list>\n`
        + `${tracks.map(x => partXml(x, measures, notes)).join("\n")}\n</score-partwise>`;
    return { musicXml, notes: _.sortBy(notes, x => x.start) };
}

/** null if there are no notes to show */
export function midiToScore(midifile: DebugMidiFile, isTrackVisible?: (trackIndex: number) => boolean): Score | null {
    const model = createScoreModel(midifile, isTrackVisible);
    return model.tracks.length > 0 ? createScore(model) : null;
}
