import { fixture, resetModernDocument } from "./helpers";
import * as assert from "assert";
import { CheckboxFilterGroup, ScoreView } from "../midiDebugger";
import { VerovioToolkit } from "../midiDebugger/score/verovio";

const verovio = require("verovio");
const toolkitReady = new Promise<VerovioToolkit>(resolve => {
    verovio.module.onRuntimeInitialized = () => resolve(new verovio.toolkit());
});

describe("ScoreView", () => {
    /** written by `sheetc --mode=musicXml --nofile` */
    const musicXml = Buffer.from(fixture("368_cue_in_repeats.sheet.xml")).toString("utf8");
    let view: ScoreView;

    beforeEach(() => {
        resetModernDocument();
        view = new ScoreView(document.body, new CheckboxFilterGroup(), () => toolkitReady);
    });

    it("renders the musicxml of the compiler", async () => {
        await view.renderAsync(musicXml);
        assert.strictEqual(document.querySelectorAll(".score-view svg g.note").length, 11);
    });

    it("stays empty if it is cleared while verovio is loading", async () => {
        const rendering = view.renderAsync(musicXml);
        view.clear();
        await rendering;
        assert.strictEqual(document.body.innerHTML, "");
    });
});
