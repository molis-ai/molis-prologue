import ts from 'typescript';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function metrics(source, file = 'source.ts') {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found = new Map(); const occurrences = new Map(); let behavior = false;
  const lines = node => ast.getLineAndCharacterOfPosition(node.end).line - ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1;
  function walk(node, owner = '') {
    let next = owner;
    const fn = ts.isFunctionLike(node) && node.body;
    if (fn || ts.isClassDeclaration(node)) {
      behavior = true;
      const name = node.name?.getText(ast) ?? (ts.isVariableDeclaration(node.parent) || ts.isPropertyAssignment(node.parent) ? node.parent.name.getText(ast) : '<anonymous>');
      const base = `${owner}/${name}`;
      const occurrence = occurrences.get(base) ?? 0; occurrences.set(base, occurrence + 1);
      next = `${base}#${occurrence}`;
      found.set(`${fn ? 'function' : 'class'}:${next}`, { value: lines(node), limit: fn ? 150 : 300 });
    }
    if (node.kind === ts.SyntaxKind.AnyKeyword) add('explicit-any');
    if (ts.isAsExpression(node) && ts.isAsExpression(node.expression) && node.expression.type.kind === ts.SyntaxKind.UnknownKeyword) add('double-assertion');
    ts.forEachChild(node, child => walk(child, next));
  }
  function add(name) { const key = `static:${name}`; found.set(key, { value: (found.get(key)?.value ?? 0) + 1, limit: 0 }); }
  walk(ast);
  for (const _ of source.matchAll(/@ts-(?:ignore|nocheck)\b/g)) add('type-suppression');
  if (behavior) found.set('file', { value: source.split('\n').length, limit: 800 });
  return found;
}
export function growth(before, after) {
  return [...after].filter(([key, metric]) => metric.value > Math.max(metric.limit, before.get(key)?.value ?? 0)).map(([key, metric]) => `${key}: ${metric.value} > ${Math.max(metric.limit, before.get(key)?.value ?? 0)}`);
}
// A moved unit may carry only its previous debt; keeping the original as well gets no allowance.
export function auditGrowth(beforeFiles, afterFiles) {
  const retired = new Map(); const failures = []; const oldStatic = new Map(); const newStatic = new Map();
  for (const [file, values] of beforeFiles) for (const [key, metric] of values) {
    if (key.startsWith('static:')) oldStatic.set(key, (oldStatic.get(key) ?? 0) + metric.value);
    else if (key !== 'file' && !afterFiles.get(file)?.has(key)) {
      const candidates = retired.get(key) ?? []; candidates.push(metric.value); retired.set(key, candidates);
    }
  }
  for (const [file, values] of afterFiles) for (const [key, metric] of values) {
    if (key.startsWith('static:')) { newStatic.set(key, (newStatic.get(key) ?? 0) + metric.value); continue; }
    let old = beforeFiles.get(file)?.get(key)?.value;
    if (old === undefined && key !== 'file') old = retired.get(key)?.shift();
    if (metric.value > Math.max(metric.limit, old ?? 0)) failures.push(`${file} ${key}: ${metric.value} > ${Math.max(metric.limit, old ?? 0)}`);
  }
  for (const [key, value] of newStatic) if (value > (oldStatic.get(key) ?? 0)) failures.push(`${key}: ${value} > ${oldStatic.get(key) ?? 0}`);
  return failures;
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  const base = git('merge-base', 'HEAD', process.env.QUALITY_BASE || 'origin/main');
  const files = git('ls-files', '--cached', '--others', '--exclude-standard', 'packages/sdk/src').split('\n').filter(p => p.endsWith('.ts'));
  const priorFiles = git('ls-tree', '-r', '--name-only', base, '--', 'packages/sdk/src').split('\n').filter(p => p.endsWith('.ts'));
  const before = new Map(priorFiles.map(file => [file, metrics(execFileSync('git', ['show', `${base}:${file}`], { encoding: 'utf8' }), file)]));
  const after = new Map();
  for (const file of files) { try { after.set(file, metrics(readFileSync(file, 'utf8'), file)); } catch { /* Deleted file. */ } }
  const failures = auditGrowth(before, after);
  if (failures.length) throw new Error(`Quality debt grew relative to merge-base ${base}:\n${failures.join('\n')}`);
  console.log(`Quality debt did not grow relative to ${base}.`);
}
