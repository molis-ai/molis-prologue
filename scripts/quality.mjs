// `node scripts/quality.mjs [ts] [consumer] [docs] [rust]` —— 不给参数就是全部（`pnpm quality`）。
//   ts       类型检查、构建、公开 API 快照、类型安全债棘轮、门禁脚本自测，以及 `packages/**/test` 下全部用例；
//   consumer 一次 `pnpm pack` + 离线安装的干净消费者验收（需要构建产物，单独跑时先构建）；
//   docs     文档相对链接；
//   rust     `crates/` 的 fmt / clippy / test。
// 打真实外部 Provider 或要本机 GUI / RAM 盘的验证不在这里：见 `evals/`（`pnpm test:live-provider` / `pnpm test:os-smoke`）。
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const PARTS = ['ts', 'consumer', 'docs', 'rust'];
const asked = process.argv.slice(2);
const unknown = asked.filter(part => !PARTS.includes(part));
if (unknown.length) throw new Error(`Unknown quality part(s): ${unknown.join(', ')}. Use: ${PARTS.join(', ')}.`);
const parts = new Set(asked.length ? asked : PARTS);

const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' });
const resolveCargo = () => {
  const name = process.platform === 'win32' ? 'cargo.exe' : 'cargo';
  if (process.env.PATH?.split(process.platform === 'win32' ? ';' : ':').some(dir => existsSync(join(dir, name)))) return 'cargo';
  const fromHome = join(homedir(), '.cargo', 'bin', name);
  return existsSync(fromHome) ? fromHome : 'cargo';
};

let built = false;
const build = () => { if (!built) { run('pnpm', ['build']); built = true; } };

if (parts.has('ts')) {
  run('pnpm', ['exec', 'tsc', '-p', 'tsconfig.typecheck.json', '--noEmit']);
  build();
  for (const script of ['public-api.mjs', 'quality-ratchet.mjs']) run(process.execPath, [`scripts/${script}`]);
  run(process.execPath, ['--test', 'scripts/quality-gates.test.mjs']);
  run('pnpm', ['exec', 'vitest', 'run', '--maxWorkers=4', '--testTimeout=15000']);
}
if (parts.has('consumer')) {
  build();
  run(process.execPath, ['scripts/clean-consumer.mjs']);
}
if (parts.has('docs')) run(process.execPath, ['scripts/check-doc-links.mjs']);
if (parts.has('rust')) {
  const cargo = resolveCargo();
  run(cargo, ['fmt', '--manifest-path', 'crates/Cargo.toml', '--all', '--', '--check']);
  run(cargo, ['clippy', '--manifest-path', 'crates/Cargo.toml', '--workspace', '--all-targets', '--locked', '--', '-D', 'warnings']);
  run(cargo, ['test', '--manifest-path', 'crates/Cargo.toml', '--workspace', '--locked']);
}
