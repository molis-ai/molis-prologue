// tsc does not remove files emitted for deleted or renamed modules.
// Only remove complete, regular output pairs after a successful compilation.
import { existsSync, lstatSync, readdirSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const sdk = fileURLToPath(new URL('../packages/sdk/', import.meta.url));
const dist = resolve(sdk, 'dist');
if (!lstatSync(dist).isDirectory()) throw new Error('Expected a local SDK output directory');

function prune(output, source) {
  const entries = readdirSync(output, { withFileTypes: true });
  const files = new Set(entries.filter(entry => entry.isFile()).map(entry => entry.name));
  for (const entry of entries) {
    if (entry.isDirectory()) prune(join(output, entry.name), join(source, entry.name));
    if (!entry.isFile() || !entry.name.endsWith('.js')) continue;
    const stem = entry.name.slice(0, -3);
    if (!files.has(stem + '.d.ts') || existsSync(join(source, stem + '.ts'))) continue;
    unlinkSync(join(output, entry.name));
    unlinkSync(join(output, stem + '.d.ts'));
  }
}
prune(dist, join(sdk, 'src'));
