import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' });
const resolveCargo = () => {
  const fromHome = join(homedir(), '.cargo', 'bin', process.platform === 'win32' ? 'cargo.exe' : 'cargo');
  if (process.env.PATH?.split(process.platform === 'win32' ? ';' : ':').some((dir) => existsSync(join(dir, process.platform === 'win32' ? 'cargo.exe' : 'cargo')))) {
    return 'cargo';
  }
  return existsSync(fromHome) ? fromHome : 'cargo';
};

run('pnpm', ['exec', 'tsc', '-p', 'tsconfig.typecheck.json', '--noEmit']);
run('pnpm', ['build']);
for (const script of ['public-api.mjs', 'quality-ratchet.mjs', 'check-doc-links.mjs']) run(process.execPath, [`scripts/${script}`]);
run(process.execPath, ['--test', 'scripts/quality-gates.test.mjs']);

/*
 * **所有非 live 用例和全部纯本地 live 用例都跑。**
 * 只有确实依赖外部 Provider API 密钥、真实桌面/Chrome GUI 或 macOS RAM 盘的
 * 14 个文件在 `externalLive` 里显式排除；其余 200+ 个纯本地 `.live.test.ts`
 * 全部纳入 CI，且新增测试文件默认自动进入门禁。
 */
const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'packages/sdk/test'], { encoding: 'utf8' })
  .split('\n')
  .filter((file) => file.endsWith('.test.ts'));
const nonLive = tracked.filter((file) => !file.endsWith('.live.test.ts'));
const externalLive = new Set([
  // Require real external Provider API key (MINIMAX_API_KEY)
  'packages/sdk/test/approval-attribution.live.test.ts',
  'packages/sdk/test/approval-lands.live.test.ts',
  'packages/sdk/test/ask-user-fields.live.test.ts',
  'packages/sdk/test/board-shared.live.test.ts',
  'packages/sdk/test/character-persona.live.test.ts',
  'packages/sdk/test/function-engine.live.test.ts',
  'packages/sdk/test/host-headless.live.test.ts',
  'packages/sdk/test/image-generation.live.test.ts',
  'packages/sdk/test/inbound-screening.live.test.ts',
  'packages/sdk/test/s2-readonly-agent.live.test.ts',
  'packages/sdk/test/scenarios.live.test.ts',
  // Require interactive desktop GUI / real Chrome / macOS hdiutil RAM disk
  'packages/sdk/test/computer-use.live.test.ts',
  'packages/sdk/test/desktop-computer-use.live.test.ts',
  'packages/sdk/test/host-storage-full.live.test.ts',
]);
const live = tracked.filter((file) => file.endsWith('.live.test.ts') && !externalLive.has(file));
run('pnpm', ['exec', 'vitest', 'run', '--maxWorkers=4', '--testTimeout=15000', ...nonLive, ...live]);
run(process.execPath, ['scripts/clean-consumer.mjs']);
const cargo = resolveCargo();
run(cargo, ['fmt', '--manifest-path', 'crates/Cargo.toml', '--all', '--', '--check']);
run(cargo, ['clippy', '--manifest-path', 'crates/Cargo.toml', '--workspace', '--all-targets', '--locked', '--', '-D', 'warnings']);
run(cargo, ['test', '--manifest-path', 'crates/Cargo.toml', '--workspace', '--locked']);
