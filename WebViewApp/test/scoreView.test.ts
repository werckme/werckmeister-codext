import { fixture, resetModernDocument } from "./helpers";
import * as assert from "assert";
import { CheckboxFilterGroup, ScoreView } from "../midiDebugger";
import { removeHiddenParts } from "../midiDebugger/score/parts";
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

    it("removes the parts of hidden tracks", () => {
        const names = ["piano", "bass", "piano", "Track 4"];
        const xml = `<score-partwise><part-list>${names.map((x, i) => `<score-part id="P${i + 1}"><part-name>${x}</part-name></score-part>`).join("")}</part-list>`
            + `${names.map((_x, i) => `<part id="P${i + 1}"><measure number="1"/></part>`).join("")}</score-partwise>`;
        const tracks = ["master track", "unknown", "piano", "bass", "piano"];
        const visibleParts = (...hidden: number[]) => {
            const result = removeHiddenParts(xml, tracks, x => !hidden.includes(x));
            const ids = (tag: string) => Array.from(result.matchAll(new RegExp(`<${tag} id="(.*?)"`, "g"))).map(x => x[1]).join(" ");
            assert.strictEqual(ids("part"), ids("score-part"));
            return ids("part");
        };
        assert.strictEqual(visibleParts(), "P1 P2 P3 P4");
        assert.strictEqual(visibleParts(0, 3), "P1 P3 P4");
        assert.strictEqual(visibleParts(4), "P1 P2 P4");
        assert.strictEqual(visibleParts(2), "P2 P3 P4");
    });

    it("renders a filtered score, shows a message if all tracks are hidden", async () => {
        await view.renderAsync(removeHiddenParts(musicXml, ["other", "vibra"], x => x !== 0));
        assert.strictEqual(document.querySelectorAll(".score-view svg g.note").length, 11);
        await view.renderAsync(removeHiddenParts(musicXml, ["other", "vibra"], () => false));
        assert.strictEqual(document.querySelector(".score-view")!.textContent, "All tracks are hidden.");
    });

    it("stays empty if it is cleared while verovio is loading", async () => {
        const rendering = view.renderAsync(musicXml);
        view.clear();
        await rendering;
        assert.strictEqual(document.body.innerHTML, "");
    });
});
