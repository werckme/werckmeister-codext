import _ from "lodash";
import { CheckboxFilterGroup } from "../CheckboxFilterGroup";
import { midiToScore, WrittenNote } from "../score/musicXml";
import { loadVerovio, VerovioToolkit } from "../score/verovio";
import { AView, DebugMidiFile } from "./AView";

/** size of the notation in percent */
const scale = 40;
/** in pixel */
const pageHeight = 800;
const minPageWidth = 400;
/** the top of the window is covered by the transport */
const topOffset = 130;
const playingClass = "playing";
/** a larger step (in quarters) between two positions is a jump */
const maxPositionStep = 2;

/**
 * Shows the notes as score, engraved by verovio. The ids of the svg notes contain
 * the track and event indices (see `ScoreNote`).
 */
export class ScoreView extends AView {
    private container: HTMLElement | null = null;
    private pageObserver: IntersectionObserver | null = null;
    private resizeObserver: ResizeObserver | null = null;
    private toolkit: VerovioToolkit | null = null;
    private pages: HTMLElement[] = [];
    private notes: WrittenNote[] = [];
    private position = 0;
    private playingNotes: WrittenNote[] = [];
    /** incremented by every rendering, to ignore outdated ones */
    private renderId = 0;

    constructor(element: HTMLElement, trackFilter: CheckboxFilterGroup,
        private getToolkit: () => Promise<VerovioToolkit> = loadVerovio) {
        super(element, trackFilter);
    }

    clear(): void {
        ++this.renderId;
        this.pageObserver?.disconnect();
        this.resizeObserver?.disconnect();
        this.container = null;
        this.resetScore();
        super.clear();
    }

    update(midifile: DebugMidiFile): void {
        this.clear();
        this.render(midifile);
    }

    render(midifile: DebugMidiFile): void {
        this.renderAsync(midifile).catch(ex => {
            console.error(ex);
            this.showMessage("The score could not be rendered.");
        });
    }

    async renderAsync(midifile: DebugMidiFile): Promise<void> {
        const renderId = ++this.renderId;
        this.beginRender();
        if (!this.container) {
            this.container = document.createElement("div");
            this.container.className = "score-view";
            this.element.appendChild(this.container);
            this.renderOnResize(this.container, midifile);
        }
        const container = this.container;
        const score = midiToScore(midifile, trackIndex => this.isTrackVisible(trackIndex));
        if (!score) {
            this.showMessage("No notes to show.");
            return;
        }
        const toolkit = await this.getToolkit();
        if (renderId !== this.renderId) {
            return;
        }
        toolkit.setOptions({
            scale,
            // verovio scales the page too
            pageWidth: Math.round(Math.max(container.clientWidth, minPageWidth) * 100 / scale),
            pageHeight: pageHeight * 100 / scale,
            adjustPageHeight: true,
            breaks: "auto",
            header: "none",
            footer: "none",
        });
        if (!toolkit.loadData(score.musicXml)) {
            throw new Error("verovio could not read the score");
        }
        this.toolkit = toolkit;
        this.notes = score.notes;
        this.playingNotes = this.findPlayingNotes(this.position, this.position);
        this.renderPages(container, toolkit);
        this.endRender();
    }

    /** a page is rendered when it comes close to the visible area */
    private renderPages(container: HTMLElement, toolkit: VerovioToolkit): void {
        this.pageObserver?.disconnect();
        container.innerHTML = "";
        this.pages = _.range(1, toolkit.getPageCount() + 1).map(pageNumber => {
            const page = document.createElement("div");
            page.className = "score-page";
            page.style.minHeight = `${pageHeight}px`;
            page.dataset.page = String(pageNumber);
            container.appendChild(page);
            return page;
        });
        if (typeof IntersectionObserver === "undefined") {
            this.pages.forEach(page => this.renderPage(page));
            return;
        }
        const observer = new IntersectionObserver(entries => {
            for (const entry of entries.filter(x => x.isIntersecting)) {
                observer.unobserve(entry.target);
                this.renderPage(entry.target as HTMLElement);
            }
        }, { rootMargin: `${pageHeight}px` });
        this.pages.forEach(page => observer.observe(page));
        this.pageObserver = observer;
    }

    private renderPage(page: HTMLElement): void {
        if (!this.toolkit || page.firstChild) {
            return;
        }
        page.innerHTML = this.toolkit.renderToSVG(Number(page.dataset.page));
        page.style.minHeight = "";
        this.highlightPlayingNotes();
    }

    /** highlights the playing notes, it is called whenever the player sends its position */
    setPosition(position: number, follow: boolean): void {
        if (position === this.position) {
            return;
        }
        const step = position - this.position;
        // short notes between two positions are shown too
        const from = step > 0 && step <= maxPositionStep ? this.position : position;
        this.position = position;
        this.playingNotes = this.findPlayingNotes(from, position);
        this.highlightPlayingNotes();
        if (follow && position > 0) {
            this.scrollToPosition();
        }
    }

    /** the notes sounding at the position and those which began after `from` */
    private findPlayingNotes(from: number, position: number): WrittenNote[] {
        if (position <= 0) {
            return [];
        }
        return this.notes.filter(x => x.start <= position && (x.end > position || x.start > from));
    }

    private findNoteElement(note: WrittenNote): Element | null {
        return this.container && this.container.querySelector(`[id="${note.id}"]`);
    }

    private highlightPlayingNotes(): void {
        const elements = new Set(this.playingNotes.map(x => this.findNoteElement(x)));
        for (const element of Array.from(this.container?.querySelectorAll(`.${playingClass}`) || [])) {
            if (!elements.has(element)) {
                element.classList.remove(playingClass);
            }
        }
        elements.forEach(x => x?.classList.add(playingClass));
    }

    /** scrolls to the current system if it is not visible */
    private scrollToPosition(): void {
        const note = _.findLast(this.notes, x => x.start <= this.position);
        if (!note || !this.toolkit) {
            return;
        }
        const page = this.pages[this.toolkit.getPageWithElement(note.id) - 1];
        if (!page) {
            return;
        }
        this.renderPage(page);
        const system = this.findNoteElement(note)?.closest("g.system");
        if (!system) {
            return;
        }
        const scrollView = document.documentElement;
        const { top, bottom } = system.getBoundingClientRect();
        const isVisible = top >= topOffset - 1 && bottom <= scrollView.clientHeight;
        if (!isVisible) {
            scrollView.scrollTop += top - topOffset;
        }
    }

    private resetScore(): void {
        this.toolkit = null;
        this.pages = [];
        this.notes = [];
        this.playingNotes = [];
    }

    /** the line breaks depend on the width */
    private renderOnResize(container: HTMLElement, midifile: DebugMidiFile): void {
        if (typeof ResizeObserver === "undefined") {
            return;
        }
        let width = container.clientWidth;
        const onResize = _.debounce(() => {
            // the width is 0 while the inspector is hidden
            if (container !== this.container || !container.clientWidth || container.clientWidth === width) {
                return;
            }
            width = container.clientWidth;
            this.render(midifile);
        }, 300);
        this.resizeObserver = new ResizeObserver(onResize);
        this.resizeObserver.observe(container);
    }

    private showMessage(text: string): void {
        this.pageObserver?.disconnect();
        this.resetScore();
        if (this.container) {
            this.container.textContent = text;
        }
    }

    /** not supported by the score */
    search(_term: string): void {
    }

    clearSearch(): void {
    }

    protected updateEventLabelImpl(): void {
    }

    protected getEventLabelImpl(): string {
        return "";
    }
}
