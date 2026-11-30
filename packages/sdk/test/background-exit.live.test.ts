import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, onTestFinished } from "vitest";

const CHILD = fileURLToPath(new URL("./fixtures/background-exit-child.mjs", import.meta.url));
const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };

describe("后台命令不比看着它的进程活得久", () => {
  it("进程退出而 Runtime 没关时，它起的后台命令一起停掉", async () => {
    const temp = mkdtempSync(join(tmpdir(), "bg-exit-"));
    const child = spawn(process.execPath, [CHILD, temp], { stdio: ["ignore", "pipe", "pipe"] });
    let pid = 0;
    // Runs on a timeout too (a `finally` would not): a command that was not stopped must not outlive the test either.
    onTestFinished(() => {
      if (child.exitCode === null) child.kill("SIGKILL");
      if (pid > 0 && alive(pid)) process.kill(pid, "SIGKILL");
      rmSync(temp, { recursive: true, force: true });
    });
    let err = "";
    child.stderr.on("data", (chunk: Buffer) => { err += chunk.toString(); });
    const [code] = await once(child, "exit");
    expect(code, err).toBe(0);
    pid = Number(readFileSync(join(temp, "project", "pid"), "utf8").trim());
    expect(pid).toBeGreaterThan(0);
    /*
     * Gone means reaped: the SIGTERM sent at exit ends the command, but the orphan is a zombie (and still answers
     * signal 0) until init collects it, which under load takes a while. Wait for that, with no cap of our own: the
     * command sleeps far longer than this test's timeout, so if it was never stopped the test times out.
     */
    while (alive(pid)) await new Promise((resolve) => setTimeout(resolve, 20));
    expect(alive(pid)).toBe(false);
  }, 30_000);
});
