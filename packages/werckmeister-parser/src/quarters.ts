import { DocumentNode, EventNode, Span } from "./ast";
import { parseDocument } from "./parser";
import { overlaps } from "./transpose";

/**
 * Counts the quarters of the events in a range (e.g. a selection).
 *
 * Duration rules:
 * - an event without duration has the duration of its predecessor in the same voice,
 *   at the beginning of a voice the default is a quarter (`4`)
 * - groups: `(c c c)4` takes exactly one quarter, its events share it in the ratio of their
 *   durations (triplet); a group without duration takes the sum of its events
 * - `%` (repeated bar) takes one bar, `=N=` (multi measure rest) N bars; the bar length comes from
 *   the last `/signature: 3 4/` in the voice (3 quarters), default 4/4
 * - meta events, expressions, chord symbols, bar lines and vorschlag notes take no time
 * - phrases without duration are not counted, they are reported in `notCounted`
 */

function gcd(a: number, b: number): number {
    a = Math.abs(a);
    b = Math.abs(b);
    while (b) {
        [a, b] = [b, a % b];
    }
    return a || 1;
}

/** exact rational numbers, e.g. a triplet eighth is 1/3 quarter */
export class Fraction {
    readonly numerator: number;
    readonly denominator: number;

    constructor(numerator: number, denominator = 1) {
        const sign = denominator < 0 ? -1 : 1;
        const divisor = gcd(numerator, denominator);
        this.numerator = sign * numerator / divisor;
        this.denominator = sign * denominator / divisor;
    }

    add(other: Fraction): Fraction {
        return new Fraction(this.numerator * other.denominator + other.numerator * this.denominator, this.denominator * other.denominator);
    }

    multiply(other: Fraction): Fraction {
        return new Fraction(this.numerator * other.numerator, this.denominator * other.denominator);
    }

    divide(other: Fraction): Fraction {
        return new Fraction(this.numerator * other.denominator, this.denominator * other.numerator);
    }

    isZero(): boolean {
        return this.numerator === 0;
    }

    toNumber(): number {
        return this.numerator / this.denominator;
    }

    /** "3", "1/3", "2 1/2" */
    toString(): string {
        const whole = Math.trunc(this.numerator / this.denominator);
        const rest = this.numerator - whole * this.denominator;
        if (rest === 0) {
            return String(whole);
        }
        return whole === 0 ? `${rest}/${this.denominator}` : `${whole} ${Math.abs(rest)}/${this.denominator}`;
    }
}

const ZERO = new Fraction(0);
const QUARTER = new Fraction(1);
const FOUR_FOUR = new Fraction(4);

/** n-tuplets: n notes in the time of the next lower power of two (n5 -> 4/5, n7 -> 4/7, n9 -> 8/9) */
const TUPLET_FACTORS: Record<string, Fraction> = {
    t: new Fraction(2, 3),
    n5: new Fraction(4, 5),
    n7: new Fraction(4, 7),
    n9: new Fraction(8, 9),
};

/** "4" -> 1, "8." -> 3/4, "8t" -> 1/3; undefined if invalid */
export function durationToQuarters(duration: string): Fraction | undefined {
    const match = /^(\d+)(\.*)(t|n[579])?$/.exec(duration);
    if (!match) {
        return undefined;
    }
    let quarters = new Fraction(4, parseInt(match[1], 10));
    // each dot adds half of the previous value: 1 + 1/2 + 1/4 ...
    const dots = match[2].length;
    quarters = quarters.multiply(new Fraction(2 ** (dots + 1) - 1, 2 ** dots));
    if (match[3]) {
        quarters = quarters.multiply(TUPLET_FACTORS[match[3]]);
    }
    return quarters;
}

interface Leaf {
    event: EventNode;
    quarters: Fraction;
}

interface Context {
    /** the duration of the predecessor */
    current: Fraction;
    /** the length of a bar, from the last /signature/ */
    bar: Fraction;
    notCounted: EventNode[];
}

/** the duration of every leaf event (groups are resolved), in text order */
function leaves(events: EventNode[], context: Context): Leaf[] {
    const result: Leaf[] = [];
    const take = (event: EventNode, duration: { value: string } | undefined) => {
        const quarters = duration && durationToQuarters(duration.value);
        if (quarters) {
            context.current = quarters;
        }
        return quarters || context.current;
    };
    for (const event of events) {
        switch (event.kind) {
            case "note":
            case "degree":
            case "repeat": {
                const quarters = event.vorschlag ? ZERO : take(event, event.duration);
                result.push({ event, quarters });
                break;
            }
            case "rest":
                result.push({ event, quarters: take(event, event.duration) });
                break;
            case "group": {
                const inner = leaves(event.events, context);
                const groupQuarters = event.duration && durationToQuarters(event.duration.value);
                if (groupQuarters) {
                    const sum = inner.reduce((a, b) => a.add(b.quarters), ZERO);
                    const factor = sum.isZero() ? ZERO : groupQuarters.divide(sum);
                    result.push(...inner.map(x => ({ event: x.event, quarters: x.quarters.multiply(factor) })));
                    context.current = groupQuarters;
                } else {
                    result.push(...inner);
                }
                break;
            }
            case "phrase":
                if (event.duration && durationToQuarters(event.duration.value)) {
                    result.push({ event, quarters: take(event, event.duration) });
                } else {
                    context.notCounted.push(event);
                }
                break;
            case "repeatBar":
                result.push({ event, quarters: context.bar });
                break;
            case "multiMeasureRest":
                result.push({ event, quarters: context.bar.multiply(new Fraction(event.bars)) });
                break;
            case "meta":
                if (event.name === "signature") {
                    const [numerator, denominator] = event.args.map(x => parseInt(x.value, 10));
                    if (numerator > 0 && denominator > 0) {
                        context.bar = new Fraction(numerator * 4, denominator);
                    }
                }
                break;
            default:
                // meta events, expressions, chord symbols, bar lines, errors: no time
                break;
        }
    }
    return result;
}

export interface VoiceQuarters {
    /** the voice (or phrase definition) */
    span: Span;
    quarters: Fraction;
}

export interface QuarterCount {
    /** voices with selected events */
    voices: VoiceQuarters[];
    total: Fraction;
    /** selected events which can not be counted: phrases without duration */
    notCounted: EventNode[];
}

/** counts the quarters of the events overlapping `range` */
export function countQuarters(text: string, range: Span): QuarterCount {
    const root: DocumentNode = parseDocument(text).root;
    const sequences: { span: Span, events: EventNode[] }[] = [];
    for (const item of root.items) {
        if (item.kind === "phraseDef") {
            sequences.push({ span: item, events: item.events });
        } else if (item.kind === "track") {
            sequences.push(...item.voices.map(voice => ({ span: voice as Span, events: voice.events })));
        }
    }
    const voices: VoiceQuarters[] = [];
    const notCounted: EventNode[] = [];
    let total = ZERO;
    for (const sequence of sequences) {
        if (!overlaps(sequence.span, range)) {
            continue;
        }
        const context: Context = { current: QUARTER, bar: FOUR_FOUR, notCounted: [] };
        const selected = leaves(sequence.events, context).filter(x => overlaps(x.event, range));
        notCounted.push(...context.notCounted.filter(x => overlaps(x, range)));
        if (selected.length === 0) {
            continue;
        }
        const quarters = selected.reduce((a, b) => a.add(b.quarters), ZERO);
        voices.push({ span: sequence.span, quarters });
        total = total.add(quarters);
    }
    return { voices, total, notCounted };
}
