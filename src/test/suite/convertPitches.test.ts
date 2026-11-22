import * as assert from 'assert';
import * as path from 'path';
import * as vscode from 'vscode';
import { WMCommandConvertToAbsolute, WMCommandConvertToRelative } from '../../extension';

/**
 * Integration tests for "convert selection to absolute notes / relative degrees".
 * The conversion itself is tested in packages/werckmeister-parser/test/convert.test.ts.
 * `«` and `»` mark a selection.
 */
function parseMarked(marked: string): { text: string, selections: Array<[number, number]> } {
	const selections: Array<[number, number]> = [];
	let text = '';
	let start = -1;
	for (const c of marked) {
		if (c === '«') {
			start = text.length;
		} else if (c === '»') {
			selections.push([start, text.length]);
		} else {
			text += c;
		}
	}
	return { text, selections };
}

async function run(marked: string, execute: () => Thenable<unknown>): Promise<string> {
	const { text, selections } = parseMarked(marked);
	const document = await vscode.workspace.openTextDocument({ language: 'werckmeister', content: text });
	const editor = await vscode.window.showTextDocument(document);
	editor.selections = selections.map(([a, b]) => new vscode.Selection(document.positionAt(a), document.positionAt(b)));
	await execute();
	const result = document.getText();
	await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
	return result;
}

const absolute = (chord: string, marked: string) => run(marked, () => vscode.commands.executeCommand(WMCommandConvertToAbsolute, chord));
const relative = (chord: string, marked: string) => run(marked, () => vscode.commands.executeCommand(WMCommandConvertToRelative, chord));

const chordsFile = path.resolve(__dirname, '../../../packages/werckmeister-parser/test/fixtures/default.chords');

suite('Convert to absolute / relative', function () {
	this.timeout(10000);
	suiteSetup(async () => {
		await vscode.workspace.getConfiguration('werckmeister').update('chordsFile', chordsFile, vscode.ConfigurationTarget.Global);
	});

	suiteTeardown(async () => {
		await vscode.workspace.getConfiguration('werckmeister').update('chordsFile', undefined, vscode.ConfigurationTarget.Global);
	});

	test('degrees to notes', async () => {
		assert.strictEqual(await absolute('C7', '[{ «I III V VII» }]'), '[{ c e g bb }]');
		assert.strictEqual(await absolute('A', '[{ «I III V» }]'), "[{ a c#' e' }]");
	});

	test('notes to degrees', async () => {
		assert.strictEqual(await relative('C7', '[{ «c e g bb» }]'), '[{ I III V VII }]');
		assert.strictEqual(await relative('C', '[{ «c# d» }]'), '[{ I# !II }]');
	});

	test('only the selected events, multiple lines and voices', async () => {
		assert.strictEqual(
			await relative('D', '[\n{\n  d «f# a\n}\n{\n  d f#» a\n}\n]'),
			'[\n{\n  d III V\n}\n{\n  I III a\n}\n]');
	});

	test('tagged events, chords, durations', async () => {
		assert.strictEqual(await absolute('Eb', '[{ «"t"@I4. <I III V>2~» }]'), '[{ "t"@eb4. <eb g bb>2~ }]');
	});

	test('multiple selections', async () => {
		assert.strictEqual(await relative('C', '[{ «c» e «g» }]'), '[{ I e V }]');
	});

	test('chord from the selection list: the last used chord is offered first', async () => {
		await absolute('F-7', '[{ «I» }]'); // remember F-7
		const result = await run('[{ «I III V VII» }]', async () => {
			const command = vscode.commands.executeCommand(WMCommandConvertToAbsolute);
			await new Promise(resolve => setTimeout(resolve, 500)); // wait for the quick pick
			await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
			await command;
		});
		assert.strictEqual(result, '[{ f ab c\' eb\' }]');
	});

	test('chord selection list: the last item opens the chords file setting', async () => {
		let settingsOpened = false;
		const result = await run('[{ «I» }]', async () => {
			const command = vscode.commands.executeCommand(WMCommandConvertToAbsolute);
			await new Promise(resolve => setTimeout(resolve, 500)); // wait for the quick pick
			await vscode.commands.executeCommand('workbench.action.quickOpenSelectPrevious'); // from the first to the last item
			await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
			await command;
			await new Promise(resolve => setTimeout(resolve, 500)); // wait for the settings editor
			const tab = (vscode.window as any).tabGroups.activeTabGroup.activeTab;
			settingsOpened = !!tab && /settings/i.test(tab.label);
			await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
		});
		assert.strictEqual(result, '[{ I }]');
		assert.ok(settingsOpened, 'the settings editor is opened');
	});

	test('missing chords file: nothing changes', async () => {
		await vscode.workspace.getConfiguration('werckmeister').update('chordsFile', '/does/not/exist.chords', vscode.ConfigurationTarget.Global);
		try {
			const result = await run('[{ «I» }]', () => vscode.commands.executeCommand(WMCommandConvertToAbsolute, 'C'));
			assert.strictEqual(result, '[{ I }]');
		} finally {
			await vscode.workspace.getConfiguration('werckmeister').update('chordsFile', chordsFile, vscode.ConfigurationTarget.Global);
		}
	});
});
