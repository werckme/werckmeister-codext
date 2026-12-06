import * as MidiEvents from "midievents";
import { eventDataToString, isCue, isNoteOff, isNoteOn, trackIndexOf } from "../midiHelper";
import { DebugMidiFile } from "../views/AView";
import { Clef, isDrumsModeCue, parseClefCue, parseKeyCue } from "./scoreCues";

/** all positions and durations are in quarters */

export interface ScoreNote {
    /** `n<track>-<note on index>-<note off index>`, the indices count the events of the track */
    id: string;
    pitch: number;
    start: number;
    end: number;
}

export interface KeyChange {
    position: number;
    fifths: number;
}

export interface ScoreTrack {
    index: number;
    name: string;
    notes: ScoreNote[];
    keys: KeyChange[];
    isDrums: boolean;
    /** null: depends on the pitches */
    clef: Clef | null;
}

export interface Measure {
    start: number;
    length: number;
    beats: number;
    beatType: number;
}

export interface ScoreModel {
    tracks: ScoreTrack[];
    measures: Measure[];
}

/** differences below are caused by the resolution of the midi file (1/3 of 5000 ticks ...) */
export const tolerance = 0.001;

/** a 256th, the shortest note which can be written */
export const shortestNote = 1 / 64;

type TimeSignature = { position: number; beats: number; beatType: number };

/** measures from the time signatures (default 4/4), a signature change always begins a new measure */
export function createMeasures(signatures: TimeSignature[], end: number): Measure[] {
    const measures: Measure[] = [];
    let start = 0;
    let { beats, beatType } = { beats: 4, beatType: 4 };
    let next = 0;
    do {
        while (next < signatures.length && signatures[next].position <= start + tolerance) {
            ({ beats, beatType } = signatures[next++]);
        }
        let length = beats * 4 / beatType;
        if (next < signatures.length && signatures[next].position < start + length - tolerance) {
            length = signatures[next].position - start;
        }
        measures.push({ start, length, beats, beatType });
        start += length;
    } while (start < end - tolerance);
    return measures;
}

/** reads notes, time signatures and the score cues, tracks without (visible) notes are left out */
export function createScoreModel(midifile: DebugMidiFile, isTrackVisible: (trackIndex: number) => boolean = () => true): ScoreModel {
    const ppq = midifile.header.getTicksPerBeat();
    const tracks: ScoreTrack[] = [];
    const eventCounts: number[] = [];
    const signatures: TimeSignature[] = [];
    const openNotes = new Map<string, { note: ScoreNote, track: ScoreTrack }[]>();
    let ticks = 0;
    const close = (note: ScoreNote, track: ScoreTrack, end: number, offIndex: number) => {
        note.end = Math.max(end, note.start + shortestNote);
        note.id += `-${offIndex}`;
        track.notes.push(note);
    };
    for (const event of midifile.getEvents()) {
        ticks += event.delta;
        const position = ticks / ppq;
        const index = trackIndexOf(event);
        const eventIndex = eventCounts[index] = (eventCounts[index] ?? -1) + 1;
        const track = tracks[index] = tracks[index]
            || { index, name: midifile.trackNames[index], notes: [], keys: [], isDrums: false, clef: null };
        if (event.type === MidiEvents.EVENT_META && event.subtype === MidiEvents.EVENT_META_TIME_SIGNATURE) {
            signatures.push({ position, beats: event.param1!, beatType: 2 ** event.param2! });
            continue;
        }
        if (isCue(event)) {
            const text = eventDataToString(event);
            const fifths = parseKeyCue(text);
            if (fifths !== null) {
                track.keys.push({ position, fifths });
            }
            track.clef = track.clef || parseClefCue(text);
            track.isDrums = track.isDrums || isDrumsModeCue(text);
            continue;
        }
        const noteKey = `${index}/${event.channel}/${event.param1}`;
        if (isNoteOn(event) && event.param2! > 0) {
            const note: ScoreNote = { id: `n${index}-${eventIndex}`, pitch: event.param1!, start: position, end: position };
            openNotes.set(noteKey, [...(openNotes.get(noteKey) || []), { note, track }]);
        } else if (isNoteOn(event) || isNoteOff(event)) {
            const open = openNotes.get(noteKey)?.shift();
            if (open) {
                close(open.note, open.track, position, eventIndex);
            }
        }
    }
    for (const { note, track } of Array.from(openNotes.values()).flat()) {
        close(note, track, ticks / ppq, eventCounts[track.index]);
    }
    const visibleTracks = tracks.filter(track => track && track.notes.length > 0 && isTrackVisible(track.index));
    const end = visibleTracks.flatMap(track => track.notes).reduce((max, note) => Math.max(max, note.end), 0);
    return { tracks: visibleTracks, measures: createMeasures(signatures, end) };
}
