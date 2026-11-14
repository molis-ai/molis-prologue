import { execFileSync } from 'node:child_process';
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' });

run('pnpm', ['exec', 'tsc', '-p', 'tsconfig.typecheck.json', '--noEmit']);
run('pnpm', ['build']);
for (const script of ['public-api.mjs', 'quality-ratchet.mjs', 'check-doc-links.mjs']) run(process.execPath, [`scripts/${script}`]);
run(process.execPath, ['--test', 'scripts/quality-gates.test.mjs']);

/*
 * **所有非 live 用例都跑。** 以前这里按文件名子串挑，359 个文件
 * （其中 178 个非 live）从来没进过 CI：结构守卫红了没人知道，普通
 * 单测退化了也没人知道。非 live 由文件名后缀判，**不按目录或名单**，
 * 新加一个非 live 文件自动进来。
 *
 * live 里只跑**不依赖 Provider 凭据、桌面窗口或交互操作**的那一批；
 * 其余由 `.live.test.ts` 的约定留给本机真实证据，并在切片里写明。
 */
const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'packages/sdk/test'], { encoding: 'utf8' })
  .split('\n')
  .filter((file) => file.endsWith('.test.ts'));
const nonLive = tracked.filter((file) => !file.endsWith('.live.test.ts'));
const stableLive = [
  'app-data.live', 'runtime-', 'session-', 'effect-', 'taskboard-', 'subagent-',
  'input-queue', 'input-board-', 'ask-user-parked-restart', 'review-resource-recovery',
];
const live = tracked.filter((file) => file.endsWith('.live.test.ts') && stableLive.some((one) => file.includes(one)));
run('pnpm', ['exec', 'vitest', 'run', '--maxWorkers=4', ...nonLive, ...live]);
run(process.execPath, ['scripts/clean-consumer.mjs']);
run('cargo', ['fmt', '--manifest-path', 'crates/Cargo.toml', '--all', '--', '--check']);
run('cargo', ['clippy', '--manifest-path', 'crates/Cargo.toml', '--workspace', '--all-targets', '--locked', '--', '-D', 'warnings']);
