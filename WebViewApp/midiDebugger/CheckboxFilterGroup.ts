export interface CheckboxItem {
    name: string;
    value: number;
    class_?: string;
}

/**
 * A group of checkboxes (one per track) to filter the events shown in the views.
 * A click anywhere in a field toggles it, dragging over other fields sets them to the same state.
 */
export class CheckboxFilterGroup {
    /** selection state by item value */
    selected: Record<number, boolean> = {};
    /** false until the checkboxes are created, all tracks are shown until then */
    initalized = false;
    /** called once after the last change (debounced), rendering the views is expensive for large files */
    onSelectionChanged: () => void = () => { };
    /** debounce time in ms */
    selectionChangedDelay = 300;
    private notifyTimer: ReturnType<typeof setTimeout> | undefined;

    /** everything is visible until the filter is initialized */
    isVisible(value: number): boolean {
        return !!this.selected[value] || !this.initalized;
    }

    createElement(checkboxItems: CheckboxItem[]): HTMLDivElement {
        this.initalized = true;
        const div = document.createElement("div");
        div.className = "chkbx-grp";
        const checkboxes: HTMLInputElement[] = [];
        /** the running drag: the state to set and the last visited field */
        let drag: { checked: boolean, index: number } | null = null;
        const setChecked = (index: number, checked: boolean) => {
            if (checkboxes[index].checked === checked) {
                return;
            }
            checkboxes[index].checked = checked;
            this.selected[checkboxItems[index].value] = checked;
            this.notifySelectionChanged();
        };
        checkboxItems.forEach((item, index) => {
            const value = item.value;
            const defaultSelected = true;
            this.selected[value] = defaultSelected;
            const grp = document.createElement("div");
            if (item.class_) {
                grp.classList.add(item.class_);
            }
            const label = document.createElement("label");
            label.innerText = item.name;
            const checkbox = document.createElement("input");
            checkbox.checked = defaultSelected;
            // keyboard only, the checkbox itself gets no mouse events (see styles)
            checkbox.onclick = () => {
                this.selected[value] = checkbox.checked;
                this.notifySelectionChanged();
            };
            grp.onmousedown = (ev) => {
                if (ev.button !== 0) {
                    return;
                }
                ev.preventDefault(); // no text selection while dragging
                drag = { checked: !checkbox.checked, index };
                setChecked(index, drag.checked);
                window.addEventListener("mouseup", () => { drag = null; }, { once: true });
            };
            grp.onmouseenter = (ev) => {
                if (!drag) {
                    return;
                }
                if (!(ev.buttons & 1)) { // released outside of the window
                    drag = null;
                    return;
                }
                // a fast mouse skips fields, so set everything in between too
                const [from, to] = [Math.min(drag.index, index), Math.max(drag.index, index)];
                for (let i = from; i <= to; ++i) {
                    setChecked(i, drag.checked);
                }
                drag.index = index;
            };
            checkbox.type = "checkbox";
            checkbox.name = String(value);
            grp.appendChild(checkbox);
            grp.appendChild(label);
            div.appendChild(grp);
            checkboxes.push(checkbox);
        });
        return div;
    }

    private notifySelectionChanged(): void {
        clearTimeout(this.notifyTimer);
        this.notifyTimer = setTimeout(() => this.onSelectionChanged(), this.selectionChangedDelay);
    }
}
