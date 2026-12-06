import { Measure, ScoreNote, tolerance } from "./scoreModel";

/**
 * Divides the time of a voice into note values.
 * Nothing is quantized to a musical grid: every tuplet or binary value which matches the midi position is
 * written as it is, anything else is written with the nearest 256th (tied notes).
 */

/** units per quarter, divisible by a 256th of all supported tuplets */
export const unitsPerQuarter = 20160;
const unit256th = unitsPerQuarter / 64;

/** notes with the same start and end */
export interface Chord {
    notes: ScoreNote[];
    start: number;
    end: number;
}

export interface Tuplet {
    actual: number;
    normal: number;
}

/** a written note (chord) or rest */
export interface Segment {
    /** null: rest */
    chord: Chord | null;
    /** position in the measure and duration in units */
    start: number;
    duration: number;
    /** the written value in units: without the tuplet ratio and without the dot */
    value: number;
    dots: number;
    tuplet: Tuplet | null;
    /** segments with the same group belong to the same beat (beams) or tuplet */
    group: number;
    tupletStart?: boolean;
    tupletStop?: boolean;
}

/** a beat, or the part of a measure filled by one tuplet */
interface Cell {
    start: number;
    end: number;
    tuplet: Tuplet | null;
}

const tuplets: Tuplet[] = [
    { actual: 3, normal: 2 },
    { actual: 5, normal: 4 },
    { actual: 7, normal: 4 },
    { actual: 9, normal: 8 },
];

/** groups the notes to chords and distributes the overlapping ones to voices, the first is the highest */
export function createVoices(notes: ScoreNote[]): Chord[][] {
    const sorted = [...notes].sort((a, b) => a.start - b.start || b.pitch - a.pitch);
    const chords: Chord[] = [];
    for (const note of sorted) {
        let chord: Chord | undefined;
        for (let i = chords.length - 1; i >= 0 && note.start - chords[i].start <= tolerance; --i) {
            const isSameTime = Math.abs(chords[i].end - note.end) <= tolerance;
            if (isSameTime && !chords[i].notes.some(x => x.pitch === note.pitch)) {
                chord = chords[i];
                break;
            }
        }
        if (chord) {
            chord.notes.push(note);
        } else {
            chords.push({ notes: [note], start: note.start, end: note.end });
        }
    }
    const voices: Chord[][] = [];
    for (const chord of chords) {
        const voice = voices.find(x => x[x.length - 1].end <= chord.start + 2 * tolerance);
        if (voice) {
            voice.push(chord);
        } else {
            voices.push([chord]);
        }
    }
    return voices;
}

function fitsGrid(cuts: number[], origin: number, step: number): boolean {
    return cuts.every(cut => {
        const steps = (cut - origin) / step;
        return Math.abs(steps - Math.round(steps)) * step <= tolerance;
    });
}

const cutsInside = (cuts: number[], start: number, end: number) =>
    cuts.filter(cut => cut > start + tolerance && cut < end - tolerance);

/** the tuplet matching all cuts of the cell, undefined if there is none */
function findTuplet(cuts: number[], start: number, end: number): Tuplet | undefined {
    const length = end - start;
    return tuplets.find(({ actual }) => [1, 2, 4].some(x => fitsGrid(cuts, start, length / actual / x)));
}

function divideBeat(allCuts: number[], start: number, end: number): Cell[] {
    const cuts = cutsInside(allCuts, start, end);
    const length = end - start;
    const plain: Cell[] = [{ start, end, tuplet: null }];
    if (fitsGrid(cuts, start, 1 / 8)) {
        return plain;
    }
    const parts = length === 1.5 ? 3 : 2;
    const borders = Array.from({ length: parts + 1 }, (_, i) => start + i * length / parts);
    const isDivided = borders.slice(1, -1).every(x => cuts.some(cut => Math.abs(cut - x) <= tolerance));
    if (length >= 0.5 && (isDivided || parts === 3)) {
        const cells = borders.slice(1).map((partEnd, i): Cell | null => {
            const partCuts = cutsInside(cuts, borders[i], partEnd);
            if (fitsGrid(partCuts, borders[i], 1 / 16)) {
                return { start: borders[i], end: partEnd, tuplet: null };
            }
            const tuplet = findTuplet(partCuts, borders[i], partEnd);
            return tuplet ? { start: borders[i], end: partEnd, tuplet } : null;
        });
        if (cells.every((x): x is Cell => !!x)) {
            return cells.some(x => x.tuplet) ? cells : plain;
        }
    }
    // only binary lengths can be divided by a tuplet (not a dotted beat or the rest of a cut measure)
    const tuplet = Number.isInteger(Math.log2(length)) ? findTuplet(cuts, start, end) : undefined;
    return [{ start, end, tuplet: tuplet || null }];
}

/** start and end of every beat, x/8 measures with groups of three have dotted beats */
export function beatsOf(measure: Measure): [number, number][] {
    const isCompound = measure.beatType >= 8 && measure.beats % 3 === 0;
    const beatLength = isCompound ? 12 / measure.beatType : Math.min(1, 4 / measure.beatType * (measure.beatType >= 8 ? 2 : 1));
    const beats: [number, number][] = [];
    for (let start = 0; start < measure.length - tolerance; start += beatLength) {
        beats.push([start, Math.min(start + beatLength, measure.length)]);
    }
    return beats;
}

function divideMeasure(measure: Measure, cuts: number[]): Cell[] {
    const beats = beatsOf(measure);
    const cells: Cell[] = [];
    for (let i = 0; i < beats.length; ++i) {
        const [start, end] = beats[i];
        const next = beats[i + 1];
        // e.g. quarter triplets: a tuplet over two beats
        if (next && i % 2 === 0 && end - start === 1 && next[1] - next[0] === 1) {
            const pairCuts = cutsInside(cuts, start, next[1]);
            const isBinary = fitsGrid(pairCuts, start, 1 / 8);
            const isBeatCut = pairCuts.some(cut => Math.abs(cut - end) <= tolerance);
            const tuplet = !isBinary && !isBeatCut
                ? tuplets.find(({ actual }) => fitsGrid(pairCuts, start, 2 / actual))
                : undefined;
            if (tuplet) {
                cells.push({ start, end: next[1], tuplet });
                ++i;
                continue;
            }
        }
        cells.push(...divideBeat(cuts, start, end));
    }
    return cells;
}

const toUnits = (quarters: number) => Math.round(quarters * 64) * unit256th;

/** the nearest writable position in the cell, in units */
function snap(position: number, cells: Cell[]): number {
    const cell = cells.find(x => position < x.end) || cells[cells.length - 1];
    const step = cell.tuplet ? unit256th * cell.tuplet.normal / cell.tuplet.actual : unit256th;
    const start = toUnits(cell.start);
    const offset = Math.round((position - cell.start) * unitsPerQuarter / step) * step;
    return Math.min(toUnits(cell.end), start + Math.max(0, offset));
}

/** the largest note value (with at most one dot) which is not longer than the duration */
function largestValue(duration: number): { value: number, dots: number, duration: number } {
    let value = unit256th;
    while (value * 2 <= duration && value < 4 * unitsPerQuarter) {
        value *= 2;
    }
    const canHaveDot = value > unit256th && value * 1.5 <= duration;
    return { value, dots: canHaveDot ? 1 : 0, duration: canHaveDot ? value * 1.5 : value };
}

/** divides a duration into writable values, `borders` are the beats which should stay visible */
export function splitDuration(start: number, end: number, borders: number[], isRest: boolean): { value: number, dots: number, duration: number }[] {
    const result = [];
    while (start < end) {
        const duration = end - start;
        const largest = largestValue(duration);
        const nextBorder = borders.find(x => x > start);
        const crossesBeat = nextBorder !== undefined && nextBorder < end;
        const isOnBeat = borders.includes(start);
        const isSyncopation = largest.duration === duration && largest.dots === 0 && start % (duration / 2) === 0;
        // a rest over several beats begins at a multiple of its length
        const isAllowed = isRest ? isOnBeat && start % largest.duration === 0 : isOnBeat || isSyncopation;
        const part = crossesBeat && !isAllowed ? largestValue(nextBorder! - start) : largest;
        result.push(part);
        start += part.duration;
    }
    return result;
}

/** the notes and rests of one voice in the given measure, empty if the voice has no notes there */
export function layoutVoice(voice: Chord[], measure: Measure): Segment[] {
    const measureEnd = measure.start + measure.length;
    const chords = voice.filter(x => x.end > measure.start + tolerance && x.start < measureEnd - tolerance);
    if (chords.length === 0) {
        return [];
    }
    const cuts = chords.flatMap(x => [x.start - measure.start, x.end - measure.start]);
    const cells = divideMeasure(measure, cuts);
    const total = toUnits(measure.length);

    // the timeline of the voice without gaps
    const timeline: { chord: Chord | null, start: number, end: number }[] = [];
    let position = 0;
    for (const chord of chords) {
        const start = Math.max(position, snap(Math.max(0, chord.start - measure.start), cells));
        const end = chord.end >= measureEnd - tolerance ? total : snap(chord.end - measure.start, cells);
        if (end <= start) {
            continue;
        }
        if (start > position) {
            timeline.push({ chord: null, start: position, end: start });
        }
        timeline.push({ chord, start, end });
        position = end;
    }
    if (position < total) {
        timeline.push({ chord: null, start: position, end: total });
    }

    const segments: Segment[] = [];
    const borders = cells.map(x => toUnits(x.start));
    const groupOf = (x: number) => borders.filter(border => border <= x).length;
    const addSegments = (from: number, to: number, tuplet: Tuplet | null) => {
        const ratio = tuplet ? tuplet.actual / tuplet.normal : 1;
        const firstOfTuplet = segments.length;
        for (const { chord, start, end } of timeline) {
            let segmentStart = Math.max(start, from);
            const segmentEnd = Math.min(end, to);
            if (segmentStart >= segmentEnd) {
                continue;
            }
            const parts = tuplet
                ? splitDuration(Math.round((segmentStart - from) * ratio), Math.round((segmentEnd - from) * ratio), [], !chord)
                : splitDuration(segmentStart, segmentEnd, borders, !chord);
            for (const part of parts) {
                const duration = Math.round(part.duration / ratio);
                segments.push({ chord, start: segmentStart, duration, value: part.value, dots: part.dots, tuplet, group: groupOf(segmentStart) });
                segmentStart += duration;
            }
        }
        if (tuplet && segments.length > firstOfTuplet) {
            segments[firstOfTuplet].tupletStart = true;
            segments[segments.length - 1].tupletStop = true;
        }
    };
    for (let i = 0; i < cells.length;) {
        let last = i;
        while (!cells[i].tuplet && last + 1 < cells.length && !cells[last + 1].tuplet) {
            ++last;
        }
        addSegments(toUnits(cells[i].start), i === cells.length - 1 || last === cells.length - 1 ? total : toUnits(cells[last].end), cells[i].tuplet);
        i = last + 1;
    }
    return segments;
}
