import * as vscode from 'vscode';
import * as fs from 'fs';
import { Chord, ChordDef, ConvertResult, TextEdit, allChords, parseChordDefs, resolveChord, toAbsolute, toRelative, ROMAN_DEGREES } from 'werckmeister-parser';
import { ACommand } from "./ACommand";
import { findDefaultChordsFile } from "../com/SearchPaths";

const SettingChordsFile = 'chordsFile';
const LastChordKey = 'werckmeister.convertPitches.lastChord';

/**
 * The chords file from the settings. If the setting is empty: chords/default.chords in the
 * search paths of sheetc (relative to the sheetc executable, /usr/local/share/werckmeister, ...).
 * Undefined if not found.
 */
export function findChordsFile(): string | undefined {
    const settings = vscode.workspace.getConfiguration('werckmeister');
    const configured: string = settings.get(SettingChordsFile) || '';
    if (configured) {
        return fs.existsSync(configured) ? configured : undefined;
    }
    return findDefaultChordsFile(settings.get<string>('werckmeisterBinaryDirectory') || undefined);
}

function openChordsFileSetting(): void {
    vscode.commands.executeCommand('workbench.action.openSettings', `werckmeister.${SettingChordsFile}`);
}

async function loadChordDefs(): Promise<{ defs: ChordDef[], file: string } | undefined> {
    const file = findChordsFile();
    if (!file) {
        const openSettings = 'Open Settings';
        // not awaited: the command is finished, the message stays until the user closes it
        vscode.window.showErrorMessage(
            `No chord definitions found. Please set the path to a .chords file (e.g. werckmeister's default.chords) in the setting "werckmeister.${SettingChordsFile}".`,
            openSettings).then(answer => {
                if (answer === openSettings) {
                    openChordsFileSetting();
                }
            });
        return undefined;
    }
    const { defs, errors } = parseChordDefs(fs.readFileSync(file, 'utf8'));
    if (errors.length > 0) {
        vscode.window.showWarningMessage(`${file}: ${errors.length} invalid line(s), e.g. line ${errors[0].line}: ${errors[0].message}`);
    }
    return { defs, file };
}

function describe(def: ChordDef): string {
    return def.degrees
        .map(x => `${ROMAN_DEGREES[x.degree - 1]}=${x.semitones}`)
        .map((x, i) => def.degrees[i].adjunct ? `(${x})` : x)
        .join(' ');
}

interface ChordItem extends vscode.QuickPickItem {
    /** undefined: the item which opens the settings */
    chord?: Chord;
}

/**
 * Converts the notes or degrees of all selections for a chord, which is chosen from a
 * filterable list of all chords (every root with every definition of the chords file).
 * The chord symbol can also be passed as argument (e.g. for key bindings): "C7".
 */
abstract class AConvertPitches extends ACommand {
    protected abstract convert(text: string, chord: Chord, range: { start: number, end: number }): ConvertResult;
    protected abstract placeHolder: string;

    /** args[0][0]: optional chord symbol, see excuteCommand in extension.ts */
    async execute(...args: any[]): Promise<void> {
        const chordSymbol: string | undefined = args[0] && args[0][0];
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
            return;
        }
        const chordDefs = await loadChordDefs();
        if (!chordDefs) {
            return;
        }
        const chord = typeof chordSymbol === 'string' ? resolveChord(chordSymbol, chordDefs.defs) : await this.pickChord(chordDefs.defs, chordDefs.file);
        if (!chord) {
            if (typeof chordSymbol === 'string') {
                vscode.window.showErrorMessage(`Unknown chord: ${chordSymbol}`);
            }
            return;
        }
        this.context.globalState.update(LastChordKey, chord.symbol);
        const document = editor.document;
        const text = document.getText();
        const edits = new Map<number, TextEdit>();
        for (const selection of editor.selections) {
            const range = { start: document.offsetAt(selection.start), end: document.offsetAt(selection.end) };
            for (const edit of this.convert(text, chord, range).edits) {
                edits.set(edit.start, edit); // overlapping selections: convert each pitch only once
            }
        }
        if (edits.size === 0) {
            return;
        }
        await editor.edit(builder => {
            edits.forEach(edit => {
                builder.replace(new vscode.Range(document.positionAt(edit.start), document.positionAt(edit.end)), edit.newText);
            });
        });
    }

    /**
     * A filterable list of all chords. The title tells that the chords come from a .chords file
     * whose path is a setting, the last item (always shown) opens that setting.
     */
    private async pickChord(defs: ChordDef[], file: string): Promise<Chord | undefined> {
        const items: ChordItem[] = allChords(defs).map(chord => ({ label: chord.symbol, description: describe(chord.def), chord }));
        const lastChord = this.context.globalState.get<string>(LastChordKey);
        const lastIndex = items.findIndex(x => x.label === lastChord);
        if (lastIndex >= 0) {
            const [last] = items.splice(lastIndex, 1);
            items.unshift({ ...last, detail: 'last used' });
        }
        const settingsItem: ChordItem = {
            label: `$(gear) Change the path of the .chords file in the settings ("werckmeister.${SettingChordsFile}")`,
            description: `current: ${file}`,
            alwaysShow: true,
        };
        items.push(settingsItem);
        const quickPick = vscode.window.createQuickPick<ChordItem>();
        quickPick.title = `The chords are defined in a .chords file, its path can be changed in the settings ("werckmeister.${SettingChordsFile}")`;
        quickPick.placeholder = this.placeHolder;
        quickPick.matchOnDescription = false;
        quickPick.items = items;
        const picked = await new Promise<ChordItem | undefined>(resolve => {
            quickPick.onDidAccept(() => {
                resolve(quickPick.selectedItems[0]);
                quickPick.hide();
            });
            quickPick.onDidHide(() => resolve(undefined));
            quickPick.show();
        });
        quickPick.dispose();
        if (picked === settingsItem) {
            openChordsFileSetting();
            return undefined;
        }
        return picked ? picked.chord : undefined;
    }
}

export class ConvertToAbsolute extends AConvertPitches {
    protected placeHolder = 'Chord of the selected degrees (e.g. C7, Eb-7), the degrees become notes';
    protected convert(text: string, chord: Chord, range: { start: number, end: number }): ConvertResult {
        return toAbsolute(text, chord, { range });
    }
}

export class ConvertToRelative extends AConvertPitches {
    protected placeHolder = 'Chord of the selected notes (e.g. C7, Eb-7), the notes become degrees';
    protected convert(text: string, chord: Chord, range: { start: number, end: number }): ConvertResult {
        return toRelative(text, chord, { range });
    }
}
