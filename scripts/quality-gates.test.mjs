import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { growth } from './quality-ratchet.mjs';
import { publicApi } from './public-api.mjs';
import { checkDocLinks } from './check-doc-links.mjs';
import { pruneSdkOutput } from './prune-sdk-output.mjs';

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
test('checkDocLinks skips deleted files and validates markdown #anchor fragments', () => {
  const root = mkdtempSync(join(tmpdir(), 'doc-links-gate-'));
  try {
    const a = join(root, 'a.md');
    const b = join(root, 'b.md');
    const deleted = join(root, 'deleted.md');
    writeFileSync(a, '# 1. 标题（示例）\n\n## Repeat\n\n## Repeat\n\nSee [ok](b.md#target-section) and [same](#repeat-1) and [cjk](#1-标题示例).\n');
    writeFileSync(b, '## Target Section\n\nSee [bad](a.md#no-such-anchor) and [bad-self](#missing).\n');
    const { checked, broken } = checkDocLinks([a, b, deleted]);
    assert.equal(checked, 2);
    assert.equal(broken.length, 2);
    assert.ok(broken[0].includes('a.md#no-such-anchor'));
    assert.ok(broken[1].includes('#missing'));
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test('pruneSdkOutput removes orphan .d.ts / .js files and empty directories while keeping live outputs', () => {
  const root = mkdtempSync(join(tmpdir(), 'prune-gate-'));
  try {
    const src = join(root, 'src');
    const dist = join(root, 'dist');
    mkdirSync(join(src, 'live'), { recursive: true });
    mkdirSync(join(dist, 'live'), { recursive: true });
    mkdirSync(join(dist, 'gone', 'nested'), { recursive: true });
    writeFileSync(join(src, 'live', 'keep.ts'), 'export const x = 1;\n');
    writeFileSync(join(src, 'live', 'data.json'), '{}\n');
    writeFileSync(join(dist, 'live', 'keep.js'), 'export const x = 1;\n');
    writeFileSync(join(dist, 'live', 'keep.d.ts'), 'export declare const x: number;\n');
    writeFileSync(join(dist, 'live', 'data.json'), '{}\n');
    writeFileSync(join(dist, 'live', 'stale-only.d.ts'), 'export {};\n');
    writeFileSync(join(dist, 'gone', 'nested', 'removed.d.ts'), 'export {};\n');
    pruneSdkOutput(dist, src);
    assert.equal(existsSync(join(dist, 'live', 'keep.js')), true);
    assert.equal(existsSync(join(dist, 'live', 'keep.d.ts')), true);
    assert.equal(existsSync(join(dist, 'live', 'data.json')), true);
    assert.equal(existsSync(join(dist, 'live', 'stale-only.d.ts')), false);
    assert.equal(existsSync(join(dist, 'gone')), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
