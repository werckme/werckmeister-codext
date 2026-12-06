import { modernWindow, resetModernDocument, tick } from "./helpers";
import * as assert from "assert";
import { CheckboxFilterGroup } from "../midiDebugger/CheckboxFilterGroup";

describe("CheckboxFilterGroup", () => {
    let group: CheckboxFilterGroup;
    let fields: HTMLElement[];
    let changes: number;

    beforeEach(() => {
        resetModernDocument();
        changes = 0;
        group = new CheckboxFilterGroup();
        group.selectionChangedDelay = 0;
        group.onSelectionChanged = () => { ++changes; };
        const element = group.createElement([0, 1, 2, 3, 4].map(value => ({ name: `t${value}`, value })));
        document.body.appendChild(element);
        fields = Array.from(element.children) as HTMLElement[];
    });

    const fire = (target: EventTarget, type: string, init: MouseEventInit = {}) =>
        target.dispatchEvent(new modernWindow.MouseEvent(type, { bubbles: type !== "mouseenter", cancelable: true, ...init }) as any);
    const press = (idx: number, button = 0) => fire(fields[idx], "mousedown", { button, buttons: 1 });
    const enter = (idx: number, buttons = 1) => fire(fields[idx], "mouseenter", { buttons });
    const release = () => fire(document.body, "mouseup");

    function assertSelected(expected: boolean[]): void {
        assert.deepStrictEqual(fields.map((_, idx) => group.selected[idx]), expected);
        assert.deepStrictEqual(fields.map(f => f.querySelector("input")!.checked), expected);
    }

    it("toggles by a click into the field", async () => {
        press(1);
        release();
        assertSelected([true, false, true, true, true]);
        await tick();
        assert.strictEqual(changes, 1);
        press(1);
        release();
        assertSelected([true, true, true, true, true]);
    });

    it("ignores other mouse buttons", () => {
        press(1, 2);
        assertSelected([true, true, true, true, true]);
    });

    it("still toggles by the checkbox itself (keyboard)", async () => {
        fields[2].querySelector("input")!.click();
        assertSelected([true, true, false, true, true]);
        await tick();
        assert.strictEqual(changes, 1);
    });

    it("sets all dragged fields to the state of the first one, including skipped fields", async () => {
        press(2);
        release();
        await tick();
        changes = 0;
        press(0);
        enter(3);
        enter(2);
        release();
        assertSelected([false, false, false, false, true]);
        await tick();
        assert.strictEqual(changes, 1);
    });

    it("notifies once after the last change (debounced)", async () => {
        const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
        group.selectionChangedDelay = 100;
        for (const idx of [0, 1, 2]) {
            press(idx);
            release();
            await wait(40);
        }
        assertSelected([false, false, false, true, true]);
        assert.strictEqual(changes, 0);
        await wait(150);
        assert.strictEqual(changes, 1);
    });

    it("stops dragging when the button is released", () => {
        press(0);
        release();
        enter(1);
        assertSelected([false, true, true, true, true]);
        press(4);
        enter(3, 0);
        enter(2);
        assertSelected([false, true, true, true, false]);
    });
});
