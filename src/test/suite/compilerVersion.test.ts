import * as assert from 'assert';
import { isVersionAtLeast } from '../../com/Compiler';

suite('compiler version', () => {
	test('isVersionAtLeast', () => {
		for (const version of ['1.4.8', '1.4.9', '1.4.10', '1.5.0', '1.5', '2.0.0']) {
			assert.ok(isVersionAtLeast(version, '1.4.8'), version);
		}
		for (const version of ['1.4.7', '1.4', '1.3.10', '0.9.9', '']) {
			assert.ok(!isVersionAtLeast(version, '1.4.8'), version);
		}
	});
});
