import * as vscode from 'vscode';
import { countQuarters, Fraction } from 'werckmeister-parser';
import { ACommand } from "./ACommand";

/** decimal number with at most 3 decimal places: 2.5, 0.333, 3 */
function decimal(quarters: Fraction): string {
    return String(Math.round(quarters.toNumber() * 1000) / 1000);
}

/**
 * The message for the selection [start, end) of the text, e.g.
 * "3.5 quarters" or "6 quarters (voice at line 2: 2, voice at line 3: 4)" for several voices.
 */
export function quartersMessage(text: string, start: number, end: number): string {
    const result = countQuarters(text, { start, end });
    if (result.voices.length === 0 && result.notCounted.length === 0) {
        return 'No events selected.';
    }
    const lineOf = (offset: number) => text.substring(0, offset).split('\n').length;
    const plural = (quarters: string) => quarters === '1' ? 'quarter' : 'quarters';
    const total = decimal(result.total);
    let message = `${total} ${plural(total)}`;
    if (result.voices.length > 1) {
        message += ` (${result.voices.map(x => `voice at line ${lineOf(x.span.start)}: ${decimal(x.quarters)}`).join(', ')})`;
    }
    if (result.notCounted.length > 0) {
        const notCounted = result.notCounted.map(x => text.substring(x.start, x.end)).join(' ');
        message += `. Not counted (phrases without duration): ${notCounted}`;
    }
    return message;
}

/** shows the number of quarters of the selected events */
export class CountQuarters extends ACommand {
    async execute(...args: any[]): Promise<void> {
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
            return;
        }
        const document = editor.document;
        const selection = editor.selection;
        if (selection.isEmpty) {
            vscode.window.showErrorMessage('No text selected.');
            return;
        }
        vscode.window.showInformationMessage(quartersMessage(document.getText(), document.offsetAt(selection.start), document.offsetAt(selection.end)));
    }
}
