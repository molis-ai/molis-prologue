import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { fixtureIsAlive } from "./support/process-lifetime.js";

const CHILD = fileURLToPath(new URL("./fixtures/background-exit-child.mjs", import.meta.url));

/** Starts the fixture, cleans up after it whatever happens, and hands back its pid file and how it ended. */
function startChild(how: "exit" | "signal" | "app-signal") {
  const temp = mkdtempSync(join(tmpdir(), "bg-exit-"));
  const child = spawn(process.execPath, [CHILD, temp, how], { stdio: ["ignore", "pipe", "pipe"] });
  const pidFile = join(temp, "project", "pid");
  let pid = 0;
  const alive = () => fixtureIsAlive(pid, pidFile);
  // Runs on a timeout too (a `finally` would not): a command that was not stopped must not outlive the test either.
  onTestFinished(() => {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    // Removing the fixture also releases an orphaned shell on test failure.
    rmSync(temp, { recursive: true, force: true });
  });
  let err = "";
  child.stderr.on("data", (chunk: Buffer) => { err += chunk.toString(); });
  const ended = once(child, "exit") as Promise<[number | null, NodeJS.Signals | null]>;
  const ready = new Promise<void>((resolve) => {
    child.stdout.on("data", (chunk: Buffer) => { if (chunk.toString().includes("ready")) resolve(); });
  });
  return {
    child, ended, ready, alive,
    waitGone: () => vi.waitFor(() => expect(alive()).toBe(false), { timeout: 5000 }),
    err: () => err,
    commandPid: () => {
      pid = Number(readFileSync(pidFile, "utf8").trim());
      return pid;
    },
  };
}

describe("后台命令不比看着它的进程活得久", () => {
  it("进程退出而 Runtime 没关时，它起的后台命令一起停掉", async () => {
    const run = startChild("exit");
    const [code] = await run.ended;
    expect(code, run.err()).toBe(0);
    expect(run.commandPid()).toBeGreaterThan(0);
    await run.waitGone();
  }, 30_000);

  it.skipIf(process.platform === "win32")("被 SIGTERM 杀掉时（没人接这个信号）也一起停掉，进程照样死于这个信号", async () => {
    const run = startChild("signal");
    await run.ready;
    expect(run.commandPid()).toBeGreaterThan(0);
    expect(run.alive()).toBe(true);
    run.child.kill("SIGTERM");
    const [code, signal] = await run.ended;
    expect({ code, signal }, run.err()).toEqual({ code: null, signal: "SIGTERM" });
    await run.waitGone();
  }, 30_000);

  it.skipIf(process.platform === "win32")("App 自己接了 SIGTERM：信号归 App 处理，App 结束进程时命令照样停掉", async () => {
    const run = startChild("app-signal");
    await run.ready;
    expect(run.commandPid()).toBeGreaterThan(0);
    expect(run.alive()).toBe(true);
    run.child.kill("SIGTERM");
    const [code] = await run.ended;
    // The App's handler decided how the process ends (exit code 7), not the SDK.
    expect(code, run.err()).toBe(7);
    await run.waitGone();
  }, 30_000);
});
