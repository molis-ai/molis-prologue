import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";

/**
 * 硬拒绝必须在**每一条起进程的路径**上生效。
 *
 * 之前裸名与 `NEVER_RUN` 只在 `runCommand` 里；后台和交互直接走
 * `spawnFor`，于是同一台 Host 对 `rm` 给出两种答案。这三条用例把
 * 前台、后台、交互放在一起验，修完以前两条会真的把文件删掉。
 */
let project: string;
let store: string;
let victim: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "prologue-hard-deny-"));
  store = mkdtempSync(join(tmpdir(), "prologue-hard-deny-store-"));
  victim = join(project, "victim.txt");
  writeFileSync(victim, "must survive");
});

afterEach(() => {
  rmSync(project, { recursive: true, force: true });
  rmSync(store, { recursive: true, force: true });
});

async function ready() {
  const host = createNodeHost({ storageRoot: store });
  await host.declareSandbox({ posture: "workspace-write" });
  const grant = await host.authorizeRoot({ path: project });
  const base = { rootRef: grant.ref, cwd: ".", envAllowlist: [], timeoutMs: 5_000 } as const;
  return { host, base };
}

describe("命令硬拒绝在所有起进程路径上生效", () => {
  it("前台、后台、交互都拒绝 NEVER_RUN 和带路径的可执行文件", async () => {
    const { host, base } = await ready();
    for (const executable of ["rm", "/bin/rm", "sudo", "chmod"]) {
      for (const start of [
        () => host.runCommand({ ...base, executable, argv: [victim] }),
        () => host.startBackgroundCommand({ ...base, executable, argv: [victim] }),
        () => host.openInteractive({ ...base, executable, argv: [] }),
      ]) {
        await expect(start()).rejects.toMatchObject({ code: "COMMAND_DENIED" });
      }
    }
    expect(existsSync(victim), "任何一条被拒的路径都不该真的执行").toBe(true);
  });

  it("裸名本身仍然可以起——拒绝的是名单和路径，不是所有命令", async () => {
    const { host, base } = await ready();
    const started = await host.startBackgroundCommand({ ...base, executable: "true", argv: [] });
    expect(started.commandId).toBeTruthy();
    await expect(host.waitBackgroundCommand(started.commandId)).resolves.toMatchObject({ exitCode: 0 });
  });
});
