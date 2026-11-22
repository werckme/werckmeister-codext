import * as assert from 'assert';
import * as vscode from 'vscode';
import { WMCommandCountQuarters } from '../../extension';
import { quartersMessage } from '../../commands/CountQuarters';

/** `«` and `»` mark the selection */
function message(marked: string): string {
	const start = marked.indexOf('«');
	const end = marked.indexOf('»') - 1;
	return quartersMessage(marked.replace('«', '').replace('»', ''), start, end);
}

suite('Count quarters', () => {
	test('quarters of the selection', () => {
		assert.strictEqual(message('[{ c8 d «e f2» }]'), '2.5 quarters');
		assert.strictEqual(message('[{ «c» d }]'), '1 quarter');
		assert.strictEqual(message('[{ «(c c c)4 d8» }]'), '1.5 quarters');
		assert.strictEqual(message('[{ (c «c» c)4 }]'), '0.333 quarters');
		assert.strictEqual(message('[{ «(c c c)4 c» }]'), '2 quarters');
	});

	test('several voices', () => {
		assert.strictEqual(message('[\n{\n  c «d\n}\n{\n  e2» f\n}\n]'), '3 quarters (voice at line 2: 1, voice at line 5: 2)');
	});

	test('repeated bars and multi measure rests: bars of the signature', () => {
		assert.strictEqual(message('[{ /signature: 3 4/ c2. | «% | =2=» }]'), '9 quarters');
	});

	test('phrases without duration are mentioned as not counted', () => {
		assert.strictEqual(message('[{ «c >"p"» }]'), '1 quarter. Not counted (phrases without duration): >"p"');
	});

	test('no events', () => {
		assert.strictEqual(message('[{ c «/cc: 1 2/» }]'), 'No events selected.');
	});

	test('the command runs on the selection', async () => {
		const document = await vscode.workspace.openTextDocument({ language: 'werckmeister', content: '[{ c d }]' });
		const editor = await vscode.window.showTextDocument(document);
		editor.selection = new vscode.Selection(document.positionAt(3), document.positionAt(6));
		await vscode.commands.executeCommand(WMCommandCountQuarters);
		assert.strictEqual(document.getText(), '[{ c d }]'); // the text is not changed
		await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
	});
});
