import { NoteEvent, Pitch } from "./ast";
import { Chord, ROMAN_DEGREES } from "./chords";
import { parseDocument, parseFragment } from "./parser";
import { MAX_OCTAVE, MIN_OCTAVE, TextEdit, TransposeOptions, TransposeResult, overlaps } from "./transpose";
import { eventsInRange } from "./walk";

/**
 * Conversion between relative (degrees: I, III, V) and absolute (notes: c, e, g) pitches
 * for a given chord. The result sounds like the compiler renders it: the absolute pitch is
 * root + semitones of the degree (from the chord definition) + accidentals + octave.
 *
 * Spelling: the letter of a note comes from the degree (C7: VII -> b, 10 semitones -> bb),
 * accidentals of the note (# or b) or of the degree (#..###, b..bbb) make up the difference.
 * Notes can only have one accidental: if two would be needed, the enharmonic equivalent is written
 * (D#7#5: V -> b instead of a##), preferring flats for flat roots.
 */

const LETTERS = ["c", "d", "e", "f", "g", "a", "b"];
const NATURAL_SEMITONES = [0, 2, 4, 5, 7, 9, 11];
const MAX_NOTE_ACCIDENTALS = 1;
const MAX_DEGREE_ACCIDENTALS = 3;

export type ConvertOptions = TransposeOptions;
export type ConvertResult = TransposeResult;

interface SpelledPitch {
    /** index in LETTERS */
    letter: number;
    /** semitones relative to c (octave 0) */
    semitones: number;
}

function accidentalValue(accidentals: string): number {
    return accidentals.startsWith("#") ? accidentals.length : -accidentals.length;
}

function accidentalText(value: number): string {
    return value >= 0 ? "#".repeat(value) : "b".repeat(-value);
}

function octaveMarks(octave: number): string {
    return octave >= 0 ? "'".repeat(octave) : ",".repeat(-octave);
}

/** "C#" -> letter c, 1 semitone */
function rootOf(chord: Chord): SpelledPitch {
    const letter = LETTERS.indexOf(chord.root[0].toLowerCase());
    return { letter, semitones: NATURAL_SEMITONES[letter] + accidentalValue(chord.root.substring(1)) };
}

/**
 * Writes `semitones` with the given letter. Returns undefined if the octave limit is exceeded.
 * If more accidentals than allowed would be needed, the nearest letter is used instead.
 */
function spell(letter: number, semitones: number, maxAccidentals: number, preferFlats: boolean): { letter: number; accidentals: number; octave: number } | undefined {
    let octave = Math.round((semitones - NATURAL_SEMITONES[letter]) / 12);
    let accidentals = semitones - NATURAL_SEMITONES[letter] - 12 * octave;
    if (Math.abs(accidentals) > maxAccidentals) {
        // enharmonic fallback: the nearest letter
        const pitchClass = ((semitones % 12) + 12) % 12;
        const candidates = LETTERS.map((_, l) => l)
            .map(l => ({ l, diff: ((pitchClass - NATURAL_SEMITONES[l] + 18) % 12) - 6 }))
            .filter(x => Math.abs(x.diff) <= 1)
            .sort((a, b) => Math.abs(a.diff) - Math.abs(b.diff) || (preferFlats ? a.diff - b.diff : b.diff - a.diff));
        letter = candidates[0].l;
        octave = Math.round((semitones - NATURAL_SEMITONES[letter]) / 12);
        accidentals = semitones - NATURAL_SEMITONES[letter] - 12 * octave;
    }
    if (octave < MIN_OCTAVE || octave > MAX_OCTAVE) {
        return undefined;
    }
    return { letter, accidentals, octave };
}

function convert(text: string, options: ConvertOptions, kind: "degree" | "pitch", convertPitch: (pitch: Pitch) => string | undefined): ConvertResult {
    const range = options.range || { start: 0, end: text.length };
    const root = options.fragment ? parseFragment(text).root : parseDocument(text).root;
    const edits: TextEdit[] = [];
    const skipped: Pitch[] = [];
    for (const event of eventsInRange(root, range)) {
        if (event.kind !== "note" && event.kind !== "degree") {
            continue;
        }
        for (const pitch of (event as NoteEvent).pitches) {
            if (pitch.kind !== kind || !overlaps(pitch, range)) {
                continue;
            }
            const newText = convertPitch(pitch);
            if (newText === undefined) {
                skipped.push(pitch);
                continue;
            }
            edits.push({ start: pitch.start, end: pitch.octaveSpan.end, newText });
        }
    }
    return { edits, skipped };
}

/** degrees -> notes, e.g. with C7: I III V VII -> c e g bb */
export function toAbsolute(text: string, chord: Chord, options: ConvertOptions = {}): ConvertResult {
    const root = rootOf(chord);
    const preferFlats = chord.root.includes("b");
    return convert(text, options, "degree", pitch => {
        const match = /^(VII|VI|V|IV|III|II|I)(#*|b*)$/.exec(pitch.name);
        const degree = match ? ROMAN_DEGREES.indexOf(match[1]) + 1 : 0;
        const def = chord.def.degrees.find(x => x.degree === degree);
        if (!match || !def) {
            return undefined;
        }
        const semitones = root.semitones + def.semitones + accidentalValue(match[2]) + 12 * pitch.octave;
        const spelled = spell((root.letter + degree - 1) % 7, semitones, MAX_NOTE_ACCIDENTALS, preferFlats);
        if (!spelled) {
            return undefined;
        }
        return LETTERS[spelled.letter] + accidentalText(spelled.accidentals) + octaveMarks(spelled.octave);
    });
}

/**
 * notes -> degrees, e.g. with C7: c e g bb -> I III V VII.
 * Notes which are not a chord tone get accidentals (c# -> I#), adjunct degrees are forced (d -> !II).
 */
export function toRelative(text: string, chord: Chord, options: ConvertOptions = {}): ConvertResult {
    const root = rootOf(chord);
    return convert(text, options, "pitch", pitch => {
        const match = /^([a-g])(#*|b*)$/.exec(pitch.name);
        if (!match) {
            return undefined;
        }
        const letter = LETTERS.indexOf(match[1]);
        const semitones = NATURAL_SEMITONES[letter] + accidentalValue(match[2]) + 12 * pitch.octave;
        const degree = ((letter - root.letter + 7) % 7) + 1;
        const def = chord.def.degrees.find(x => x.degree === degree);
        if (!def) {
            return undefined;
        }
        const diff = semitones - root.semitones - def.semitones;
        const octave = Math.round(diff / 12);
        const accidentals = diff - 12 * octave;
        if (Math.abs(accidentals) > MAX_DEGREE_ACCIDENTALS || octave < MIN_OCTAVE || octave > MAX_OCTAVE) {
            return undefined;
        }
        return (def.adjunct ? "!" : "") + ROMAN_DEGREES[degree - 1] + accidentalText(accidentals) + octaveMarks(octave);
    });
}
