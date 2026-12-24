import test from 'node:test';
import { existsSync, writeFileSync } from 'node:fs';
const first = !existsSync('/tmp/flaky-demo-mark');
writeFileSync('/tmp/flaky-demo-mark', '');
test('fails in the first process only', () => { if (first) throw new Error('demo'); });
