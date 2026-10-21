import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { metrics, growth, auditGrowth } from './quality-ratchet.mjs';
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
test('existing oversized behavior cannot grow and new oversized behavior fails', () => {
  const fn = n => `function work() {\n${'  perform();\n'.repeat(n)}}`;
  const baseline = metrics(fn(170));
  assert.equal(growth(baseline, metrics(fn(171))).length, 1);
  assert.equal(growth(baseline, metrics(fn(169))).length, 0);
  assert.equal(growth(metrics(''), metrics(fn(170))).length, 1);
  assert.equal(growth(metrics(''), metrics('interface Contract {\n' + ' field: string;\n'.repeat(900) + '}')).length, 0);
});
test('static debt ratchets independently of function size', () => {
  assert.ok(growth(metrics('const n = 1;'), metrics('const n: any = 1;')).some(line => line.includes('explicit-any')));
  assert.ok(growth(metrics(''), metrics('const n = value as unknown as Other;')).some(line => line.includes('double-assertion')));
  assert.equal(growth(metrics('const n: any = 1;'), metrics('const n = 1;')).length, 0);
});

test('moving debt is allowed but duplicating or growing it is rejected', () => {
  const original = metrics('function work() {\n' + 'perform();\n'.repeat(170) + '}');
  const before = new Map([['old.ts', original]]);
  assert.equal(auditGrowth(before, new Map([['new.ts', original]])).length, 0);
  assert.ok(auditGrowth(before, new Map([['old.ts', original], ['new.ts', original]])).length > 0);
  const larger = metrics('function work() {\n' + 'perform();\n'.repeat(171) + '}');
  assert.ok(auditGrowth(before, new Map([['new.ts', larger]])).length > 0);
});
