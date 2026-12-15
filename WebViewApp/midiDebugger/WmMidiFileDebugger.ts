import _ from "lodash";
import MIDIFile from "midifile";
import { CheckboxFilterGroup, CheckboxItem } from "./CheckboxFilterGroup";
import { getTracks } from "./midiHelper";
import { injectStyles } from "./styles";
import { AView, DebugMidiFile } from "./views/AView";
import { ListView } from "./views/ListView";
import { PianoRollView } from "./views/PianoRollView";
import { ScoreView } from "./views/ScoreView";

declare global {
    interface Window {
        /** the last created debugger, for debugging in the dev tools */
        wmDbg?: WmMidiFileDebugger;
    }
}

/**
 * Shows the events of a midi file in a piano roll, a list or a score view,
 * with a track filter (checkbox per track) and a search (list view only).
 */
export class WmMidiFileDebugger {
    trackFilter = new CheckboxFilterGroup();
    trackFilterElement: HTMLElement | null = null;
    filterItems: CheckboxItem[] | null = null;
    filterParent: HTMLElement | null = null;
    onFilterUpdated: () => void = () => { };
    midifile: DebugMidiFile | null = null;
    /** the data of the score view, all other views show the midi file */
    musicXml: string | null = null;
    views: AView[] = [];

    constructor() {
        injectStyles(document);
        window.wmDbg = this;
    }

    setMidiFile(arrayBuffer: ArrayBuffer): void {
        const midifile = new MIDIFile(arrayBuffer) as DebugMidiFile;
        midifile.trackNames = getTracks(midifile);
        this.midifile = midifile;
    }

    setMusicXml(musicXml: string): void {
        this.musicXml = musicXml;
    }

    addListView(element: HTMLElement): void {
        this.views.push(new ListView(element, this.trackFilter));
    }

    addPianoRollView(element: HTMLElement): void {
        this.views.push(new PianoRollView(element, this.trackFilter));
    }

    addScoreView(element: HTMLElement): void {
        this.views.push(new ScoreView(element, this.trackFilter));
    }

    clearViews(): void {
        for (const view of this.views) {
            view.clear();
        }
        this.views = [];
    }

    addFilter(element: HTMLElement): void {
        this.filterParent = element;
    }

    /** views without data stay empty */
    update(): void {
        for (const view of this.views) {
            const data = this.dataOf(view);
            if (data) {
                view.update(data);
            }
        }
        this.updateFilter();
    }

    renderViews(): void {
        for (const view of this.views) {
            const data = this.dataOf(view);
            if (data) {
                view.render(data);
            }
        }
    }

    private dataOf(view: AView): DebugMidiFile | string | null {
        return view instanceof ScoreView ? this.musicXml : this.midifile;
    }

    /** (re)creates the track checkboxes, the selection is kept as long as the tracks are the same */
    updateFilter(): void {
        if (!this.filterParent) {
            return;
        }
        const element = this.filterParent;
        element.innerHTML = "";
        // the tracks of the score can not be filtered yet
        if (!this.midifile || this.views.some(view => view instanceof ScoreView)) {
            return;
        }
        const filterItems: CheckboxItem[] = this.midifile.trackNames
            .map((name, idx) => ({ name: `${name}(${idx})`, value: idx, class_: `wm-dbg-track-${idx}` }));
        if (!this.trackFilterElement || !_.isEqual(filterItems, this.filterItems)) {
            this.filterItems = filterItems;
            this.trackFilterElement = this.trackFilter.createElement(this.filterItems);
        }
        this.trackFilter.onSelectionChanged = () => {
            this.renderViews();
            this.onFilterUpdated();
        };
        element.appendChild(this.trackFilterElement);
    }

    search(term: string): void {
        for (const view of this.views) {
            view.search(term);
        }
    }

    clearSearch(): void {
        for (const view of this.views) {
            view.clearSearch();
        }
    }
}
