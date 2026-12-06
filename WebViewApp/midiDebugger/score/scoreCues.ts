/** instructions for the score view, written as cue events: `/cue: "score: key-c#-minor"/`, `/cue: "score: f-clef"/`, `/cue: "score: drums-mode"/` */

const keyRegex = /^\s*score\s*:\s*key-([a-g])(#|b)?(?:-(major|minor))?\s*$/i;
const clefRegex = /^\s*score\s*:\s*([gfc])-clef\s*$/i;
const drumsModeRegex = /^\s*score\s*:\s*drums-mode\s*$/i;

/** position of the major keys in the circle of fifths */
const fifthsByStep: Record<string, number> = { f: -1, c: 0, g: 1, d: 2, a: 3, e: 4, b: 5 };

/**
 * Number of sharps (positive) or flats (negative) of a key cue, null if it is another cue.
 * Major is the default. Keys with more than 7 accidentals are replaced by their enharmonic equivalent.
 */
export function parseKeyCue(text: string): number | null {
    const match = keyRegex.exec(text);
    if (!match) {
        return null;
    }
    const [, step, accidental, mode] = match;
    let fifths = fifthsByStep[step.toLowerCase()];
    if (accidental) {
        fifths += accidental === "#" ? 7 : -7;
    }
    if (mode && mode.toLowerCase() === "minor") {
        fifths -= 3;
    }
    if (fifths > 7) {
        return fifths - 12;
    }
    return fifths < -7 ? fifths + 12 : fifths;
}

export type Clef = "G" | "F" | "C";

/** null if it is another cue */
export function parseClefCue(text: string): Clef | null {
    const match = clefRegex.exec(text);
    return match ? match[1].toUpperCase() as Clef : null;
}

export function isDrumsModeCue(text: string): boolean {
    return drumsModeRegex.test(text);
}
