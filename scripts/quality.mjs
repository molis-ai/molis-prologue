// `node scripts/quality.mjs [ts] [consumer] [docs] [rust] [host-cage]` —— 不给参数就是前四项（`pnpm quality`）；
// 同一次调用里点多项只构建一次（CI 的 TS 腿就是 `ts consumer docs` 一步跑完）。
//   ts       类型检查、构建、公开 API 快照、类型安全债棘轮、门禁脚本自测，以及 `packages/**/test` 下全部用例；
//   consumer 一次 `pnpm pack` + 离线安装的干净消费者验收（需要构建产物，单独跑时先构建）；
//   docs     文档相对链接；
//   rust     `crates/` 的 fmt / clippy / test。
//   host-cage 只跑 Node Host 路径笼子那几份（realpath、符号链接、大小写不敏感文件系统、硬保路径），
//            给 CI 的 macOS 腿用；它是 ts 的子集，不在默认全集里。
// 打真实外部 Provider 或要本机 GUI / RAM 盘的验证不在这里：见 `evals/`（`pnpm test:live-provider` / `pnpm test:os-smoke`）。
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const DEFAULT_PARTS = ['ts', 'consumer', 'docs', 'rust'];
const PARTS = [...DEFAULT_PARTS, 'host-cage'];
const HOST_CAGE = [
  'host-command-path.test.ts',
  'command-buttons.live.test.ts',
  'host-sandbox.live.test.ts',
  'host-command-directories.live.test.ts',
  'workspace-root.live.test.ts',
  'workspace-symlink-cwd.live.test.ts',
  'workspace-ignore.live.test.ts',
  'workspace-watch.live.test.ts',
  'resource-intake.live.test.ts',
  'host-storage.live.test.ts',
  'host-storage-reads.live.test.ts',
  'host-storage-concurrency.live.test.ts',
].map(file => `packages/sdk/test/${file}`);
// `pnpm quality:ts -- …` 会把字面的 `--` 传进来，忽略它。
const asked = process.argv.slice(2).filter(arg => arg !== '--');
const unknown = asked.filter(part => !PARTS.includes(part));
if (unknown.length) throw new Error(`Unknown quality part(s): ${unknown.join(', ')}. Use: ${PARTS.join(', ')}.`);
const parts = new Set(asked.length ? asked : DEFAULT_PARTS);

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
if (parts.has('host-cage')) {
  // 多进程那几条（`host-storage-concurrency`）在子进程里 import 构建产物。
  build();
  run('pnpm', ['exec', 'vitest', 'run', '--maxWorkers=4', '--testTimeout=15000', ...HOST_CAGE]);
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
