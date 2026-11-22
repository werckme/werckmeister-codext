/**
 * Chord definitions (*.chords files, e.g. werckmeister's default.chords):
 *
 *     X7:   I=0  (II=2)  III=4  (IV=5)  V=7  (VI=9)  VII=10
 *
 * `X` is the placeholder for the root, a degree in parentheses is an adjunct degree
 * (only rendered if forced with `!`), the value is the number of semitones above the root.
 */

export interface DegreeDef {
    /** 1 (I) .. 7 (VII) */
    degree: number;
    /** semitones relative to the root, may be negative */
    semitones: number;
    /** written in parentheses: only rendered if forced (`!II`) */
    adjunct: boolean;
}

export interface ChordDef {
    /** e.g. "X7", "X-7b5" */
    name: string;
    degrees: DegreeDef[];
}

export interface ChordDefError {
    /** 1 based */
    line: number;
    message: string;
}

export interface ChordDefParseResult {
    defs: ChordDef[];
    errors: ChordDefError[];
}

/** a chord definition applied to a root, e.g. "C#7" */
export interface Chord {
    symbol: string;
    /** one of CHORD_ROOTS */
    root: string;
    def: ChordDef;
}

/** the roots offered for every chord definition, sharps and flats */
export const CHORD_ROOTS = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"];

export const ROMAN_DEGREES = ["I", "II", "III", "IV", "V", "VI", "VII"];

const DEGREE_DEF = /^(\()?\s*(VII|VI|V|IV|III|II|I)(?:#{1,3}|b{1,3})?\s*=\s*(-?\d+)\s*(\))?$/;
const CHORD_NAME = /^X[a-zA-Z0-9/+#~*!?-]*$/;

export function parseChordDefs(text: string): ChordDefParseResult {
    const defs: ChordDef[] = [];
    const errors: ChordDefError[] = [];
    text.split(/\r?\n/).forEach((rawLine, index) => {
        const line = rawLine.replace(/--.*$/, "").trim();
        if (!line) {
            return;
        }
        const error = (message: string) => errors.push({ line: index + 1, message });
        const colon = line.indexOf(":");
        if (colon < 0) {
            return error(`missing ':' in "${line}"`);
        }
        const name = line.substring(0, colon).trim();
        if (!CHORD_NAME.test(name)) {
            return error(`invalid chord name "${name}", it has to start with X`);
        }
        // "(II=2)" or "( II = 2 )" -> one token per degree
        const tokens = line.substring(colon + 1).match(/\([^)]*\)|[^\s()]+\s*=\s*-?\d+|\S+/g) || [];
        const degrees: DegreeDef[] = [];
        for (const token of tokens) {
            const match = DEGREE_DEF.exec(token);
            if (!match || !!match[1] !== !!match[4]) {
                return error(`invalid degree definition "${token}" in chord "${name}"`);
            }
            degrees.push({ degree: ROMAN_DEGREES.indexOf(match[2]) + 1, semitones: parseInt(match[3], 10), adjunct: !!match[1] });
        }
        if (degrees.length === 0) {
            return error(`chord "${name}" has no degrees`);
        }
        defs.push({ name, degrees });
    });
    return { defs, errors };
}

/** every root of CHORD_ROOTS with every chord definition: C, C7, ..., C#, C#7, ... */
export function allChords(defs: ChordDef[]): Chord[] {
    const result: Chord[] = [];
    for (const root of CHORD_ROOTS) {
        for (const def of defs) {
            result.push({ symbol: root + def.name.substring(1), root, def });
        }
    }
    return result;
}

/** e.g. "Eb-7" -> root "Eb", definition "X-7" */
export function resolveChord(symbol: string, defs: ChordDef[]): Chord | undefined {
    const match = /^([A-G][#b]?)(.*)$/.exec(symbol);
    if (!match) {
        return undefined;
    }
    // "Cb" could also be "C" with chord name "b...": prefer the longer root if it exists
    for (const [root, rest] of [[match[1], match[2]], [match[1][0], match[1].substring(1) + match[2]]]) {
        const def = defs.find(x => x.name === "X" + rest);
        if (def && CHORD_ROOTS.includes(root)) {
            return { symbol, root, def };
        }
    }
    return undefined;
}
