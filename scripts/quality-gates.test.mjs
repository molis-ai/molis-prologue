import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { growth } from './quality-ratchet.mjs';
import { publicApi } from './public-api.mjs';

test('same-name API parameter, result and optional field changes are detected', () => {
  const root = mkdtempSync(join(tmpdir(), 'api-gate-'));
  const initial = 'export interface Options { readonly title?: string }\nexport declare function start(options: Options): Promise<string>;';
  try {
    writeFileSync(join(root, 'index.d.ts'), initial);
    const before = publicApi(root, ['index.d.ts']);
    for (const changed of [initial.replace('title?:', 'title:'), initial.replace('Promise<string>', 'Promise<number>'), initial.replace('options: Options', 'options: number')]) {
      writeFileSync(join(root, 'index.d.ts'), changed);
      assert.notEqual(publicApi(root, ['index.d.ts']), before);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test('type-safety debt ratchets on explicit any, double assertion and suppressions', () => {
  assert.deepEqual(growth(new Map([['a.ts', 'const n = 1;']]), new Map([['a.ts', 'const n: any = 1;']])), ['explicit-any: 1 > 0']);
  assert.deepEqual(growth(new Map(), new Map([['a.ts', 'const n = value as unknown as Other;']])), ['double-assertion: 1 > 0']);
  assert.deepEqual(growth(new Map(), new Map([['a.ts', '// @ts-ignore\nconst n = 1;']])), ['type-suppression: 1 > 0']);
  assert.deepEqual(growth(new Map([['a.ts', 'const n: any = 1;']]), new Map([['a.ts', 'const n = 1;']])), []);
});
test('moving debt across changed files is allowed but duplicating it is rejected', () => {
  const source = 'const n: any = 1;';
  assert.deepEqual(growth(new Map([['old.ts', source]]), new Map([['new.ts', source]])), []);
  assert.equal(growth(new Map([['old.ts', source]]), new Map([['old.ts', source], ['new.ts', source]])).length, 1);
});
