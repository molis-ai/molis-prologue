import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const removal = { recursive: true, force: true, maxRetries: 3 };
const NAME = /^pro-(\d+)-[A-Za-z0-9]{6}$/;

const isRunning = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};

/**
 * vitest globalSetup：整轮测试共用一个临时目录，测试进程的 `tmpdir()` 都落在里面，跑完整个删掉（失败也删）。
 * 名字带主进程号：上一轮被强行结束、来不及删的，下一轮开始时清掉。
 */
export default function setup() {
  // macOS 的 Unix socket 路径只容 103 字节，系统给每个用户的临时目录自己就占 49：放到 /tmp 下。
  const shared = process.platform === 'darwin' ? '/tmp' : tmpdir();
  for (const name of readdirSync(shared)) {
    const pid = Number(NAME.exec(name)?.[1]);
    if (!pid || isRunning(pid)) continue;
    try {
      rmSync(join(shared, name), removal);
    } catch {
      // 另一轮正在删，或不是本用户的。
    }
  }
  const directory = mkdtempSync(join(shared, `pro-${process.pid}-`));
  const names = ['TMPDIR', 'TMP', 'TEMP'];
  const saved = names.map((name) => [name, process.env[name]]);
  for (const name of names) process.env[name] = directory;
  return () => {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    try {
      rmSync(directory, removal);
    } catch (error) {
      console.error(`临时目录没有删掉：${directory}（${error.message}）`);
    }
  };
}
