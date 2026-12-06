import _ from "lodash";
import { CheckboxFilterGroup } from "../CheckboxFilterGroup";
import { midiToMusicXml } from "../score/musicXml";
import { loadVerovio, VerovioToolkit } from "../score/verovio";
import { AView, DebugMidiFile } from "./AView";

/** size of the notation in percent */
const scale = 40;
/** in pixel */
const pageHeight = 800;
const minPageWidth = 400;

/**
 * Shows the notes as score, engraved by verovio. The ids of the svg notes contain
 * the track and event indices (see `ScoreNote`).
 */
export class ScoreView extends AView {
    private container: HTMLElement | null = null;
    private pageObserver: IntersectionObserver | null = null;
    private resizeObserver: ResizeObserver | null = null;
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
        const musicXml = midiToMusicXml(midifile, trackIndex => this.isTrackVisible(trackIndex));
        if (!musicXml) {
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
        if (!toolkit.loadData(musicXml)) {
            throw new Error("verovio could not read the score");
        }
        this.renderPages(container, toolkit);
        this.endRender();
    }

    /** a page is rendered when it comes close to the visible area */
    private renderPages(container: HTMLElement, toolkit: VerovioToolkit): void {
        this.pageObserver?.disconnect();
        container.innerHTML = "";
        const pages = _.range(1, toolkit.getPageCount() + 1).map(pageNumber => {
            const page = document.createElement("div");
            page.className = "score-page";
            page.style.minHeight = `${pageHeight}px`;
            page.dataset.page = String(pageNumber);
            container.appendChild(page);
            return page;
        });
        const renderPage = (page: HTMLElement) => {
            page.innerHTML = toolkit.renderToSVG(Number(page.dataset.page));
            page.style.minHeight = "";
        };
        if (typeof IntersectionObserver === "undefined") {
            pages.forEach(renderPage);
            return;
        }
        const observer = new IntersectionObserver(entries => {
            for (const entry of entries.filter(x => x.isIntersecting)) {
                observer.unobserve(entry.target);
                renderPage(entry.target as HTMLElement);
            }
        }, { rootMargin: `${pageHeight}px` });
        pages.forEach(page => observer.observe(page));
        this.pageObserver = observer;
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
