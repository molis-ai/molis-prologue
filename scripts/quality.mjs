import { execFileSync } from 'node:child_process';
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' });
run('pnpm', ['exec', 'tsc', '-p', 'tsconfig.typecheck.json', '--noEmit']);
run('pnpm', ['build']);
for (const script of ['public-api.mjs', 'quality-ratchet.mjs', 'check-doc-links.mjs']) run(process.execPath, [`scripts/${script}`]);
run(process.execPath, ['--test', 'scripts/quality-gates.test.mjs']);
// Stable engineering suite: real disk/process/loopback tests remain required, credentials and interactive desktop are separate.
run('pnpm', ['exec', 'vitest', 'run',
  'live-tree', 'public-surface', 'host-contract-shared', 'tauri-contract', 'host-call-sites', 'gate-closers', 'test-storage-roots',
  'app-data.live', 'runtime-', 'session-', 'effect-', 'taskboard-', 'subagent-', 'input-queue', 'input-board-',
  'ask-user-parked-restart', 'review-resource-recovery', 'packaged-consumer',
]);
run(process.execPath, ['scripts/clean-consumer.mjs']);
run('cargo', ['fmt', '--manifest-path', 'crates/Cargo.toml', '--all', '--', '--check']);
run('cargo', ['clippy', '--manifest-path', 'crates/Cargo.toml', '--workspace', '--all-targets', '--locked', '--', '-D', 'warnings']);
