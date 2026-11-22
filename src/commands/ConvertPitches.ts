import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { Chord, ChordDef, ConvertResult, TextEdit, allChords, parseChordDefs, resolveChord, toAbsolute, toRelative, ROMAN_DEGREES } from 'werckmeister-parser';
import { ACommand } from "./ACommand";

const SettingChordsFile = 'chordsFile';
const LastChordKey = 'werckmeister.convertPitches.lastChord';

/** where werckmeister installs its default.chords if the setting is empty */
function defaultChordsFileCandidates(): string[] {
    const settings = vscode.workspace.getConfiguration('werckmeister');
    const binaryDirectory: string | null = settings.get('werckmeisterBinaryDirectory') || null;
    const candidates: string[] = [];
    if (binaryDirectory) {
        candidates.push(path.join(binaryDirectory, '..', 'share', 'werckmeister', 'chords', 'default.chords'));
        candidates.push(path.join(binaryDirectory, 'chords', 'default.chords'));
    }
    candidates.push('/usr/local/share/werckmeister/chords/default.chords');
    candidates.push('/usr/share/werckmeister/chords/default.chords');
    return candidates;
}

/** the chords file from the settings or the default one, undefined if not found */
export function findChordsFile(): string | undefined {
    const configured: string = vscode.workspace.getConfiguration('werckmeister').get(SettingChordsFile) || '';
    if (configured) {
        return fs.existsSync(configured) ? configured : undefined;
    }
    return defaultChordsFileCandidates().find(x => fs.existsSync(x));
}

async function loadChordDefs(): Promise<ChordDef[] | undefined> {
    const file = findChordsFile();
    if (!file) {
        const openSettings = 'Open Settings';
        // not awaited: the command is finished, the message stays until the user closes it
        vscode.window.showErrorMessage(
            `No chord definitions found. Please set the path to a .chords file (e.g. werckmeister's default.chords) in the setting "werckmeister.${SettingChordsFile}".`,
            openSettings).then(answer => {
                if (answer === openSettings) {
                    vscode.commands.executeCommand('workbench.action.openSettings', `werckmeister.${SettingChordsFile}`);
                }
            });
        return undefined;
    }
    const { defs, errors } = parseChordDefs(fs.readFileSync(file, 'utf8'));
    if (errors.length > 0) {
        vscode.window.showWarningMessage(`${file}: ${errors.length} invalid line(s), e.g. line ${errors[0].line}: ${errors[0].message}`);
    }
    return defs;
}

function describe(def: ChordDef): string {
    return def.degrees
        .map(x => `${ROMAN_DEGREES[x.degree - 1]}=${x.semitones}`)
        .map((x, i) => def.degrees[i].adjunct ? `(${x})` : x)
        .join(' ');
}

interface ChordItem extends vscode.QuickPickItem {
    chord: Chord;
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
        const defs = await loadChordDefs();
        if (!defs) {
            return;
        }
        const chord = typeof chordSymbol === 'string' ? resolveChord(chordSymbol, defs) : await this.pickChord(defs);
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

    private async pickChord(defs: ChordDef[]): Promise<Chord | undefined> {
        const items: ChordItem[] = allChords(defs).map(chord => ({ label: chord.symbol, description: describe(chord.def), chord }));
        const lastChord = this.context.globalState.get<string>(LastChordKey);
        const lastIndex = items.findIndex(x => x.label === lastChord);
        if (lastIndex >= 0) {
            const [last] = items.splice(lastIndex, 1);
            items.unshift({ ...last, detail: 'last used' });
        }
        const picked = await vscode.window.showQuickPick(items, { placeHolder: this.placeHolder, matchOnDescription: false });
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
