import _ from "lodash";
import { CheckboxFilterGroup } from "../CheckboxFilterGroup";
import { loadVerovio, VerovioToolkit } from "../score/verovio";
import { AView } from "./AView";

/** size of the notation in percent */
const scale = 40;
/** in pixel */
const pageHeight = 800;
const minPageWidth = 400;

/**
 * Shows the MusicXML of the werckmeister compiler, engraved by verovio.
 */
export class ScoreView extends AView<string> {
    private container: HTMLElement | null = null;
    private pageObserver: IntersectionObserver | null = null;
    private resizeObserver: ResizeObserver | null = null;
    private toolkit: VerovioToolkit | null = null;
    private pages: HTMLElement[] = [];
    private musicXml = "";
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

    update(musicXml: string): void {
        this.clear();
        this.render(musicXml);
    }

    render(musicXml: string): void {
        this.renderAsync(musicXml).catch(ex => {
            console.error(ex);
            this.showMessage("The score could not be rendered.");
        });
    }

    async renderAsync(musicXml: string): Promise<void> {
        const renderId = ++this.renderId;
        this.beginRender();
        if (!this.container) {
            this.container = document.createElement("div");
            this.container.className = "score-view";
            this.element.appendChild(this.container);
            this.renderOnResize(this.container);
        }
        const container = this.container;
        this.musicXml = musicXml;
        if (!musicXml.includes("<score-part ")) {
            this.showMessage("All tracks are hidden.");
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
        this.toolkit = toolkit;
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
    }

    private resetScore(): void {
        this.toolkit = null;
        this.pages = [];
    }

    /** the line breaks depend on the width */
    private renderOnResize(container: HTMLElement): void {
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
            this.render(this.musicXml);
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
