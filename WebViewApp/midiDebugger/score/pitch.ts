export interface WrittenPitch {
    step: string;
    alter: number;
    octave: number;
}

/** the natural notes ordered by fifths */
const stepsByFifths = ["F", "C", "G", "D", "A", "E", "B"];
const semitones: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** how a pitch is written in the given key: e.g. c#, f#, g#, bb, eb in c major */
export function spellPitch(pitch: number, fifths: number): WrittenPitch {
    // the 12 neighbours of the key in the line of fifths, c is 0
    const lowest = fifths - 3;
    const position = lowest + ((((pitch * 7 - lowest) % 12) + 12) % 12);
    const index = position + 1; // f is 0
    const step = stepsByFifths[((index % 7) + 7) % 7];
    const alter = Math.floor(index / 7);
    return { step, alter, octave: (pitch - alter - semitones[step]) / 12 - 1 };
}

/** the alteration of a step by the key signature */
export function alterOfKey(step: string, fifths: number): number {
    const index = stepsByFifths.indexOf(step);
    if (fifths > 0) {
        return index < fifths ? 1 : 0;
    }
    return 6 - index < -fifths ? -1 : 0;
}

export interface DrumNote {
    step: string;
    octave: number;
    notehead?: "x" | "circle-x" | "triangle";
}

/** staff positions of the general midi drums */
const drumNotes: Record<number, DrumNote> = {
    35: { step: "E", octave: 4 }, // acoustic bass drum
    36: { step: "F", octave: 4 }, // bass drum
    37: { step: "C", octave: 5, notehead: "x" }, // side stick
    38: { step: "C", octave: 5 }, // snare
    39: { step: "C", octave: 5, notehead: "x" }, // hand clap
    40: { step: "C", octave: 5 }, // electric snare
    41: { step: "G", octave: 4 }, // low floor tom
    42: { step: "G", octave: 5, notehead: "x" }, // closed hi-hat
    43: { step: "A", octave: 4 }, // high floor tom
    44: { step: "D", octave: 4, notehead: "x" }, // pedal hi-hat
    45: { step: "B", octave: 4 }, // low tom
    46: { step: "G", octave: 5, notehead: "circle-x" }, // open hi-hat
    47: { step: "D", octave: 5 }, // low-mid tom
    48: { step: "E", octave: 5 }, // hi-mid tom
    49: { step: "A", octave: 5, notehead: "x" }, // crash 1
    50: { step: "F", octave: 5 }, // high tom
    51: { step: "F", octave: 5, notehead: "x" }, // ride 1
    52: { step: "B", octave: 5, notehead: "x" }, // chinese cymbal
    53: { step: "F", octave: 5, notehead: "triangle" }, // ride bell
    54: { step: "E", octave: 5, notehead: "triangle" }, // tambourine
    55: { step: "B", octave: 5, notehead: "x" }, // splash
    56: { step: "E", octave: 5, notehead: "triangle" }, // cowbell
    57: { step: "A", octave: 5, notehead: "x" }, // crash 2
    59: { step: "F", octave: 5, notehead: "x" }, // ride 2
};

/** other percussion is written on the middle line */
export function drumNoteOf(pitch: number): DrumNote {
    return drumNotes[pitch] || { step: "B", octave: 4, notehead: "x" };
}
