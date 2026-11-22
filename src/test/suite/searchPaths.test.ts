import * as assert from 'assert';
import { Environment, findDefaultChordsFile, findSheetcDirectory, werckmeisterSearchPaths } from '../../com/SearchPaths';

/** a fake file system: existing files and symlinks */
function environment(platform: NodeJS.Platform, env: { [key: string]: string }, files: string[], links: { [link: string]: string } = {}): Environment {
	return {
		platform,
		env,
		exists: file => files.includes(file) || file in links,
		realpath: file => links[file] || file,
	};
}

suite('werckmeister search paths', () => {
	test('sheetc from PATH, symlinks resolved (linux)', () => {
		const env = environment('linux', { PATH: '/usr/bin:/usr/local/bin' }, ['/opt/wm/bin/sheetc'], { '/usr/local/bin/sheetc': '/opt/wm/bin/sheetc' });
		assert.strictEqual(findSheetcDirectory(undefined, env), '/opt/wm/bin');
	});

	test('the configured binary directory has priority over PATH', () => {
		const env = environment('linux', { PATH: '/usr/local/bin' }, ['/usr/local/bin/sheetc', '/home/me/wm/sheetc']);
		assert.strictEqual(findSheetcDirectory('/home/me/wm', env), '/home/me/wm');
	});

	test('sheetc.exe from Path (windows)', () => {
		const env = environment('win32', { Path: 'C:\\Windows;C:\\Program Files\\Werckmeister\\bin' }, ['C:\\Program Files\\Werckmeister\\bin\\sheetc.exe']);
		assert.strictEqual(findSheetcDirectory(undefined, env), 'C:\\Program Files\\Werckmeister\\bin');
	});

	test('sheetc not found', () => {
		assert.strictEqual(findSheetcDirectory(undefined, environment('linux', { PATH: '/usr/bin' }, [])), undefined);
	});

	test('search paths like sheetc (linux)', () => {
		const env = environment('linux', { WM_SOUNDFONT_PATH: '/sf', WM_SEARCH_PATH: '/a;/b' }, []);
		assert.deepStrictEqual(werckmeisterSearchPaths('/opt/wm/bin', env),
			['/opt/wm/bin', '/opt/wm/share/werckmeister', '/usr/local/share/werckmeister', '/sf', '/a', '/b']);
	});

	test('search paths like sheetc (windows: no /usr/local/share)', () => {
		const env = environment('win32', {}, []);
		assert.deepStrictEqual(werckmeisterSearchPaths('C:\\wm\\bin', env), ['C:\\wm\\bin', 'C:\\wm\\share\\werckmeister']);
	});

	test('default.chords: first search path containing chords/default.chords', () => {
		const env = environment('linux', { PATH: '/usr/local/bin' },
			['/usr/local/bin/sheetc', '/usr/local/share/werckmeister/chords/default.chords']);
		assert.strictEqual(findDefaultChordsFile(undefined, env), '/usr/local/share/werckmeister/chords/default.chords');
	});

	test('default.chords next to sheetc (windows)', () => {
		const env = environment('win32', { Path: 'C:\\wm' }, ['C:\\wm\\sheetc.exe', 'C:\\wm\\chords\\default.chords']);
		assert.strictEqual(findDefaultChordsFile(undefined, env), 'C:\\wm\\chords\\default.chords');
	});

	test('default.chords via WM_SEARCH_PATH without sheetc', () => {
		const env = environment('linux', { WM_SEARCH_PATH: '/x;/y' }, ['/y/chords/default.chords']);
		assert.strictEqual(findDefaultChordsFile(undefined, env), '/y/chords/default.chords');
	});
});
