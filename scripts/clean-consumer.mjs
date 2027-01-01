// 干净安装验收：一次 `pnpm pack` + 一次离线安装，所有「打出来的包能被消费」的判据都在这一份装好的包上验。
// 源码树里的测试全都 import `../src/`，证明不了产物能用：少导出一个名字、`exports` 写错、
// 产物里留一条只在源码树下解析得到的路径，源码测试照绿。所以这里只碰 `dist/` 和装好的包。
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';

const PACKAGE_ROOT = resolve('packages/sdk');
const DIST = join(PACKAGE_ROOT, 'dist');
const fail = (message) => { throw new Error(`clean-consumer: ${message}`); };

// 一、清单：装的是发布包，不是本机路径旁路；运行时零依赖，Tauri 只是可选 peer。
for (const manifest of ['package.json', 'packages/sdk/package.json']) {
  if (/"(?:file|link|portal):/.test(readFileSync(manifest, 'utf8'))) fail(`${manifest} depends on a local path (file:/link:/portal:)`);
}
const pkg = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8'));
if (pkg.dependencies !== undefined) fail('@prologue/sdk must have zero runtime dependencies');
if (pkg.sideEffects !== false) fail('@prologue/sdk must declare sideEffects: false');
if (pkg.peerDependenciesMeta?.['@tauri-apps/api']?.optional !== true) fail('@tauri-apps/api must stay an optional peer dependency');

// 二、产物：WebView 侧入口（根 / experimental / tauri）的传递 import 图不碰 `node:`；产物不指回源码树。
if (!existsSync(join(DIST, 'index.js'))) fail('packages/sdk/dist is missing; run pnpm build first');
const importsOf = (file) => ts.preProcessFile(readFileSync(file, 'utf8'), true, true).importedFiles.map(one => one.fileName);
const graph = (entry) => {
  const seen = new Set();
  const walk = (file) => {
    if (seen.has(file) || !existsSync(file)) return;
    seen.add(file);
    for (const specifier of importsOf(file)) {
      if (specifier.startsWith('.')) walk(resolve(dirname(file), specifier));
    }
  };
  walk(join(DIST, entry));
  return seen;
};
for (const entry of ['index.js', 'experimental.js', 'native.js', 'tauri.js', 'artifact/api/illustration.js']) {
  const offenders = [...graph(entry)].filter(file => importsOf(file).some(specifier => specifier.startsWith('node:')));
  if (offenders.length) fail(`${entry} pulls node: builtins via ${offenders.map(file => relative(PACKAGE_ROOT, file)).join(', ')}`);
}
if ([...graph('index.js')].some(file => file.startsWith(join(DIST, 'artifact', 'core', 'illustration') + sep))) fail('Runtime loads the optional drawing kit');
if (!existsSync(join(DIST, 'node.js'))) fail('dist/node.js is missing');
const files = (dir) => readdirSync(dir).flatMap(name => statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : [join(dir, name)]);
const orphaned = files(DIST).map(file => relative(DIST, file)).filter(file =>
  !existsSync(join(PACKAGE_ROOT, 'src', file.replace(/\.(?:d\.ts|js)$/, '.ts'))));
if (orphaned.length) fail('dist contains files with no corresponding source: ' + orphaned.join(', '));
const backToSrc = files(DIST).filter(file => file.endsWith('.js') && readFileSync(file, 'utf8').includes('../src/'));
if (backToSrc.length) fail(`dist points back into the source tree: ${backToSrc.map(file => relative(PACKAGE_ROOT, file)).join(', ')}`);

// 三、按包名解析：所有公开入口都落在 dist，内部路径被 `exports` 封死；装好的包真能起 Runtime。
const BY_NAME = `
import assert from 'node:assert/strict';
import { createRuntime } from '@prologue/sdk';
import { decodeVisual, illustrationSkill, staticImage } from '@prologue/sdk/illustration';
const draft = illustrationSkill.body.match(/<<<VISUAL>>>[\\s\\S]*?<<<END_VISUAL>>>/)[0];
const drawing = decodeVisual(draft, 'svg');
assert.equal(drawing.kind, 'svg');
assert.ok(staticImage(drawing.source) && drawing.source.includes('小舟'));
import { createNodeHost } from '@prologue/sdk/node';
import { createNativeModelHost } from '@prologue/sdk/native';
import { createMemoryHost } from '@prologue/sdk/testing';
for (const spec of ['@prologue/sdk', '@prologue/sdk/experimental', '@prologue/sdk/node', '@prologue/sdk/native', '@prologue/sdk/tauri', '@prologue/sdk/illustration', '@prologue/sdk/testing']) {
  assert.ok(import.meta.resolve(spec).includes('/dist/'), spec + ' must resolve into dist');
}
for (const spec of ['@prologue/sdk/dist/composition/core/runtime.js', '@prologue/sdk/src/index.js', '@prologue/sdk/dist/artifact/core/illustration/drawing.js', '@prologue/sdk/package.json']) {
  assert.throws(() => import.meta.resolve(spec), error => error.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED', spec + ' must stay sealed');
}
const memory = await createRuntime({ app: { appId: 'consumer.by-name', appVersion: '1.0.0' }, host: createMemoryHost(), preset: 'typed-function' });
assert.equal(memory.state, 'ready');
await memory.shutdown();
const port = createMemoryHost({ capabilities: { "workspace.read": "absent" } });
const native = await createRuntime({
  app: { appId: 'consumer.native', appVersion: '1.0.0' },
  host: createNativeModelHost({ ...port, async handshake(input) {
    const receipt = await port.handshake(input);
    return { ...receipt, manifest: { ...receipt.manifest, commandEscalation: false } };
  } }),
  preset: 'model-only',
});
assert.equal(native.state, 'ready');
await native.shutdown();
const runtime = await createRuntime({
  app: { appId: 'consumer.smoke', appVersion: '1.0.0' },
  host: createNodeHost({ storageRoot: new URL('./store', import.meta.url).pathname }),
  preset: 'typed-function',
});
const reported = runtime.capabilities.sandbox;
runtime.collections.register({ id: 'notes', sensitivity: 'header-only' });
const notes = runtime.collections.open('notes');
await notes.create({ id: 'n1', header: { title: 'from a packaged consumer' } });
assert.equal((await notes.get('n1'))?.header.title, 'from a packaged consumer');
const contract = runtime.functions.register({ id: 'echo', label: 'echo' });
await assert.rejects(runtime.runFunction({
  contractRef: contract.ref, input: {}, idempotencyKey: 'k', protocol: 'openai-compatible',
  endpoint: 'https://example.com/v1', model: 'm', credentialRef: { kind: 'credential', id: 'nope', revision: 1 },
}), error => error.code === 'FUNCTION_CONTRACT_NOT_ATTACHED');
await runtime.shutdown();
const fs = await import('node:fs');
const path = await import('node:path');
const project = path.resolve('approved');
fs.mkdirSync(project);
fs.writeFileSync('other.txt', 'outside');
const host = createNodeHost({ storageRoot: path.resolve('command-store') });
const local = await createRuntime({
  app: { appId: 'consumer.local', appVersion: '1.0.0' }, host, preset: 'local-agent',
  posture: { sandbox: 'workspace-write' },
});
try {
  assert.equal(local.capabilities.sandbox, reported);
  const root = await local.workspace.authorize({ path: project });
  const attempt = host.runCommand({
    rootRef: root.ref, executable: 'node', cwd: '.', timeoutMs: 10000, envAllowlist: ['PATH'],
    argv: ['-e', "const fs = require('node:fs'); fs.writeFileSync('result', 'ok'); const p='../other.txt'; console.log(fs.readFileSync(p, 'utf8')); try { fs.writeFileSync(p, 'changed'); process.exitCode = 1; } catch {}"],
  });
  if (reported === 'present') {
    const receipt = await attempt;
    assert.equal(receipt.exitCode, 0);
    assert.equal(receipt.stdout.trim(), 'outside');
    assert.equal(fs.readFileSync('other.txt', 'utf8'), 'outside');
    assert.equal(fs.readFileSync(path.join(project, 'result'), 'utf8'), 'ok');
  } else {
    assert.equal(reported, 'absent');
    await assert.rejects(attempt, { code: 'HOST_CAPABILITY_MISSING' });
    assert.equal(fs.existsSync(path.join(project, 'result')), false);
  }
} finally { await local.shutdown(); }
console.log('Installed SDK: public subpaths resolve, internals are sealed, Node and Memory Hosts boot.');
`;

const root = mkdtempSync(join(tmpdir(), 'prologue-installed-'));
try {
  execFileSync('pnpm', ['pack', '--pack-destination', root], { cwd: PACKAGE_ROOT, stdio: 'pipe' });
  const archive = readdirSync(root).find(name => name.endsWith('.tgz'));
  if (!archive) fail('pnpm pack produced no archive');
  writeFileSync(join(root, 'package.json'), JSON.stringify({ private: true, type: 'module', dependencies: { '@prologue/sdk': `file:./${archive}` } }));
  execFileSync('pnpm', ['install', '--offline', '--ignore-scripts'], { cwd: root, stdio: 'pipe' });
  const pnpmStore = join(root, 'node_modules', '.pnpm');
  const installedTauriInPnpm = existsSync(pnpmStore) && readdirSync(pnpmStore).some(name => name.startsWith('@tauri-apps+api@'));
  if (existsSync(join(root, 'node_modules', '@tauri-apps', 'api')) || installedTauriInPnpm) fail('a clean Node install must not pull in @tauri-apps/api');
  writeFileSync(join(root, 'by-name.mjs'), BY_NAME);
  copyFileSync('packages/sdk/test/fixtures/quality-consumer.mjs', join(root, 'consumer.mjs'));
  copyFileSync('packages/sdk/test/fixtures/subagent-consumer.mjs', join(root, 'subagent-consumer.mjs'));
  for (const script of ['by-name.mjs', 'consumer.mjs', 'subagent-consumer.mjs']) {
    execFileSync(process.execPath, [script], { cwd: root, stdio: 'inherit', timeout: 60_000 });
  }
} finally { rmSync(root, { recursive: true, force: true }); }
