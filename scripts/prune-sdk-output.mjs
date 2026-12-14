// tsc does not remove files emitted for deleted or renamed modules.
// Remove orphaned JS / declaration / sourcemap outputs and now-empty subdirectories.
import { existsSync, lstatSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

function sourceStem(fileName) {
  for (const suffix of ['.d.ts.map', '.js.map', '.d.ts', '.js']) {
    if (fileName.endsWith(suffix)) return fileName.slice(0, -suffix.length);
  }
  return undefined;
}

export function pruneSdkOutput(output, source, isRoot = true) {
  for (const entry of readdirSync(output, { withFileTypes: true })) {
    const childOut = join(output, entry.name);
    const childSrc = join(source, entry.name);
    if (entry.isDirectory()) {
      pruneSdkOutput(childOut, childSrc, false);
      continue;
    }
    if (!entry.isFile()) continue;
    const stem = sourceStem(entry.name);
    if (stem !== undefined) {
      if (!existsSync(join(source, stem + '.ts'))) unlinkSync(childOut);
    } else if (entry.name.endsWith('.json') && !existsSync(childSrc)) {
      unlinkSync(childOut);
    }
  }
  if (!isRoot && readdirSync(output).length === 0) rmdirSync(output);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const sdk = fileURLToPath(new URL('../packages/sdk/', import.meta.url));
  const dist = resolve(sdk, 'dist');
  if (!lstatSync(dist).isDirectory()) throw new Error('Expected a local SDK output directory');
  pruneSdkOutput(dist, join(sdk, 'src'));
}
