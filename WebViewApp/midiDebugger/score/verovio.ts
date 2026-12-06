/** the part of the verovio toolkit (https://book.verovio.org/toolkit-reference) used by the score view */
export interface VerovioToolkit {
    setOptions(options: Record<string, unknown>): void;
    loadData(data: string): boolean | number;
    getPageCount(): number;
    renderToSVG(page: number): string;
    /** 0 if the element does not exist */
    getPageWithElement(id: string): number;
}

interface VerovioGlobal {
    toolkit: new () => VerovioToolkit;
    module: { onRuntimeInitialized?: () => void };
}

declare global {
    interface Window {
        /** url of the verovio script, set by inspector.html */
        wmVerovioSrc?: string;
        verovio?: VerovioGlobal;
    }
}

let toolkit: Promise<VerovioToolkit> | null = null;

/** verovio is a separate (large) script, it is loaded when the score view is used for the first time */
export function loadVerovio(): Promise<VerovioToolkit> {
    if (!toolkit) {
        toolkit = new Promise<VerovioToolkit>((resolve, reject) => {
            const script = document.createElement("script");
            script.src = window.wmVerovioSrc || "";
            script.onerror = () => reject(new Error("could not load verovio"));
            script.onload = () => {
                const verovio = window.verovio!;
                // the wasm module is compiled asynchronously after the script was executed
                verovio.module.onRuntimeInitialized = () => resolve(new verovio.toolkit());
            };
            document.head.appendChild(script);
        });
        toolkit.catch(() => { toolkit = null; }); // try again next time
    }
    return toolkit;
}
