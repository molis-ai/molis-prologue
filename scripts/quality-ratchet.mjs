// 类型安全债只降不升：`explicit-any`、`as unknown as`、`@ts-ignore` / `@ts-nocheck` 三项计数。
// 只扫相对基线改动过的 `packages/sdk/src/**/*.ts`（`git diff --name-only` + 未跟踪文件），
// 按「改动文件集合」求和比较——文件改名或挪动只要不新增，就不算增长。
// 不锁行数、文件数或函数长度（`D-59`）。
import ts from 'typescript';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const DEBT = ['explicit-any', 'double-assertion', 'type-suppression'];

function debt(source, file = 'source.ts') {
  const counts = Object.fromEntries(DEBT.map(name => [name, 0]));
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const walk = (node) => {
    if (node.kind === ts.SyntaxKind.AnyKeyword) counts['explicit-any'] += 1;
    if (ts.isAsExpression(node) && ts.isAsExpression(node.expression) && node.expression.type.kind === ts.SyntaxKind.UnknownKeyword) counts['double-assertion'] += 1;
    ts.forEachChild(node, walk);
  };
  walk(ast);
  counts['type-suppression'] = [...source.matchAll(/@ts-(?:ignore|nocheck)\b/g)].length;
  return counts;
}

export function growth(beforeSources, afterSources) {
  const total = (sources) => {
    const sum = Object.fromEntries(DEBT.map(name => [name, 0]));
    for (const [file, source] of sources) for (const [name, value] of Object.entries(debt(source, file))) sum[name] += value;
    return sum;
  };
  const before = total(beforeSources); const after = total(afterSources);
  return DEBT.filter(name => after[name] > before[name]).map(name => `${name}: ${after[name]} > ${before[name]}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim();
  const base = git('merge-base', 'HEAD', process.env.QUALITY_BASE || 'origin/main');
  // `-z`：非 ASCII 路径原样给出，不会被 core.quotePath 转义成带引号的形式后漏掉。
  const lines = (text) => text.split('\0').filter(file => file.endsWith('.ts'));
  const changed = new Set([
    ...lines(git('diff', '--name-only', '-z', '--no-renames', base, '--', 'packages/sdk/src')),
    ...lines(git('ls-files', '-z', '--others', '--exclude-standard', 'packages/sdk/src')),
  ]);
  const existedAtBase = new Set(lines(git('ls-tree', '-r', '-z', '--name-only', base, '--', 'packages/sdk/src')));
  const old = [...changed].filter(file => existedAtBase.has(file));
  // 基线上的旧版本一次 `git cat-file --batch` 读完，不按文件 fork。
  const batch = execFileSync('git', ['cat-file', '--batch'], { input: old.map(file => `${base}:${file}\n`).join(''), maxBuffer: 256 * 1024 * 1024 });
  const before = new Map(); const after = new Map();
  let at = 0;
  for (const file of old) {
    const header = batch.indexOf(10, at);
    const size = Number(batch.subarray(at, header).toString('utf8').split(' ')[2]);
    before.set(file, batch.subarray(header + 1, header + 1 + size).toString('utf8'));
    at = header + 1 + size + 1;
  }
  for (const file of changed) if (existsSync(file)) after.set(file, readFileSync(file, 'utf8'));
  const failures = growth(before, after);
  if (failures.length) throw new Error(`Type-safety debt grew relative to merge-base ${base} in changed files:\n${failures.join('\n')}`);
  console.log(`Type-safety debt did not grow across ${changed.size} changed file(s) relative to ${base}.`);
}
