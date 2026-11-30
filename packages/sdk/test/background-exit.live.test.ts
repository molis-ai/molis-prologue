import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, onTestFinished } from "vitest";

const CHILD = fileURLToPath(new URL("./fixtures/background-exit-child.mjs", import.meta.url));
const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** Starts the fixture, cleans up after it whatever happens, and hands back its pid file and how it ended. */
function startChild(how: "exit" | "signal" | "app-signal") {
  const temp = mkdtempSync(join(tmpdir(), "bg-exit-"));
  const child = spawn(process.execPath, [CHILD, temp, how], { stdio: ["ignore", "pipe", "pipe"] });
  let pid = 0;
  // Runs on a timeout too (a `finally` would not): a command that was not stopped must not outlive the test either.
  onTestFinished(() => {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    if (pid > 0 && alive(pid)) process.kill(pid, "SIGKILL");
    rmSync(temp, { recursive: true, force: true });
  });
  let err = "";
  child.stderr.on("data", (chunk: Buffer) => { err += chunk.toString(); });
  const ended = once(child, "exit") as Promise<[number | null, NodeJS.Signals | null]>;
  const ready = new Promise<void>((resolve) => {
    child.stdout.on("data", (chunk: Buffer) => { if (chunk.toString().includes("ready")) resolve(); });
  });
  return {
    child, ended, ready,
    err: () => err,
    commandPid: () => {
      pid = Number(readFileSync(join(temp, "project", "pid"), "utf8").trim());
      return pid;
    },
  };
}

/*
 * Gone means reaped: the SIGTERM sent to the group ends the command, but the orphan is a zombie (and still answers
 * signal 0) until init collects it, which under load takes a while. Wait for that, with no cap of our own: the
 * command sleeps far longer than this test's timeout, so if it was never stopped the test times out.
 */
async function waitGone(pid: number): Promise<void> {
  while (alive(pid)) await new Promise((resolve) => setTimeout(resolve, 20));
}

describe("后台命令不比看着它的进程活得久", () => {
  it("进程退出而 Runtime 没关时，它起的后台命令一起停掉", async () => {
    const run = startChild("exit");
    const [code] = await run.ended;
    expect(code, run.err()).toBe(0);
    const pid = run.commandPid();
    expect(pid).toBeGreaterThan(0);
    await waitGone(pid);
    expect(alive(pid)).toBe(false);
  }, 30_000);

  it.skipIf(process.platform === "win32")("被 SIGTERM 杀掉时（没人接这个信号）也一起停掉，进程照样死于这个信号", async () => {
    const run = startChild("signal");
    await run.ready;
    const pid = run.commandPid();
    expect(alive(pid)).toBe(true);
    run.child.kill("SIGTERM");
    const [code, signal] = await run.ended;
    expect({ code, signal }, run.err()).toEqual({ code: null, signal: "SIGTERM" });
    await waitGone(pid);
    expect(alive(pid)).toBe(false);
  }, 30_000);

  it.skipIf(process.platform === "win32")("App 自己接了 SIGTERM：信号归 App 处理，App 结束进程时命令照样停掉", async () => {
    const run = startChild("app-signal");
    await run.ready;
    const pid = run.commandPid();
    run.child.kill("SIGTERM");
    const [code] = await run.ended;
    // The App's handler decided how the process ends (exit code 7), not the SDK.
    expect(code, run.err()).toBe(7);
    await waitGone(pid);
    expect(alive(pid)).toBe(false);
  }, 30_000);
});
