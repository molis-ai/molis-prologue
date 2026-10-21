import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const root = mkdtempSync(join(tmpdir(), 'prologue-installed-'));
try {
  execFileSync('pnpm', ['pack', '--pack-destination', root], { cwd: resolve('packages/sdk'), stdio: 'pipe' });
  const archive = readdirSync(root).find(name => name.endsWith('.tgz'));
  if (!archive) throw new Error('pnpm pack produced no archive');
  writeFileSync(join(root, 'package.json'), JSON.stringify({ private: true, type: 'module', dependencies: { '@prologue/sdk': `file:./${archive}` } }));
  execFileSync('pnpm', ['install', '--offline', '--ignore-scripts'], { cwd: root, stdio: 'pipe' });
  copyFileSync('packages/sdk/test/fixtures/quality-consumer.mjs', join(root, 'consumer.mjs'));
  execFileSync(process.execPath, ['consumer.mjs'], { cwd: root, stdio: 'inherit', timeout: 60_000 });
} finally { rmSync(root, { recursive: true, force: true }); }
