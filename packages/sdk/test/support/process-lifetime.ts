import { spawnSync } from "node:child_process";
import { closeSync, openSync } from "node:fs";

/** Linux 子进程报告的是隔离环境里的 PID。用本次夹具持有的文件锁观察它的生命周期。 */
export function fixtureIsAlive(pid: number, lockPath: string): boolean {
  if (process.platform === "linux") {
    const fd = openSync(lockPath, "r");
    try {
      const busy = 42;
      const { status, error } = spawnSync("flock", ["-n", "-E", String(busy), "3"], {
        stdio: ["ignore", "ignore", "ignore", fd],
      });
      if (error) throw error;
      if (status === busy) return true;
      if (status === 0) return false;
      throw new Error(`flock failed with status ${status}`);
    } finally {
      closeSync(fd);
    }
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
    throw error;
  }
}
