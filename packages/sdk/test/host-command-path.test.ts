/**
 * Node Host 起命令时 `PATH` 只留绝对项。
 *
 * 起进程不经 shell，裸名按子进程环境里的 `PATH` 找；`.`、空项、相对项都相对子进程的目录，也就是授权根。
 * 这里在授权根里放一个可执行的 `fakecheck`（模型写得到的地方），根外的绝对目录里放另一个，看 Host 跑的是哪一个。
 */
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type PrologueHost } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

let project: string;
let outside: string;
let store: string;
let savedPath: string | undefined;

function executable(dir: string, says: string): void {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "fakecheck");
  writeFileSync(file, `#!/bin/sh\necho ${says}\n`);
  chmodSync(file, 0o755);
}

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "cmd-path-root-"));
  outside = mkdtempSync(join(tmpdir(), "cmd-path-outside-"));
  store = mkdtempSync(join(tmpdir(), "cmd-path-store-"));
  executable(project, "IN-ROOT");
  executable(join(project, "bin"), "IN-ROOT-BIN");
  executable(outside, "OUTSIDE");
  savedPath = process.env.PATH;
});
afterEach(() => {
  if (savedPath === undefined) delete process.env.PATH;
  else process.env.PATH = savedPath;
  for (const dir of [project, outside, store]) rmSync(dir, { recursive: true, force: true });
});

async function ready(): Promise<{ host: PrologueHost; rootRef: Awaited<ReturnType<PrologueHost["authorizeRoot"]>>["ref"] }> {
  const host = createNodeHost({ storageRoot: store });
  const runtime = await createRuntime({ app: APP, host, preset: "local-agent", posture: { sandbox: "workspace-write" } });
  const grant = await runtime.workspace.authorize({ path: project });
  return { host, rootRef: grant.ref };
}

const request = (rootRef: Awaited<ReturnType<typeof ready>>["rootRef"]) => ({
  rootRef,
  executable: "fakecheck",
  argv: [],
  cwd: ".",
  envAllowlist: ["PATH"],
  timeoutMs: 5_000,
});

describe("Node Host：起命令时 PATH 只留绝对项", () => {
  for (const [why, path] of [
    ["PATH 是 .", () => "."],
    ["PATH 里有空项（::）", () => "/nonexistent-a::/nonexistent-b"],
    ["PATH 以 : 结尾", () => "/nonexistent-a:"],
    ["PATH 里有相对项（bin）", () => "bin:/nonexistent-a"],
  ] as const) {
    it(`前台命令：${why}时，根里同名的可执行文件不会被找到`, async () => {
      const { host, rootRef } = await ready();
      process.env.PATH = path();
      const receipt = await host.runCommand(request(rootRef));
      expect(receipt).toMatchObject({ exitCode: undefined, stdout: "", cancelled: false, timedOut: false });
    });
  }

  it("前台命令：绝对项照常找，排在它前面的 . 被丢掉", async () => {
    const { host, rootRef } = await ready();
    process.env.PATH = `.:${outside}`;
    const receipt = await host.runCommand(request(rootRef));
    expect(receipt).toMatchObject({ exitCode: 0, stdout: "OUTSIDE\n" });
  });

  it("后台命令（和交互进程同一处起子进程）：PATH 里的 . 被丢掉，绝对项照常找", async () => {
    const { host, rootRef } = await ready();
    process.env.PATH = ".";
    // 起不来就不发句柄（node-processes.ts 的 startBackgroundCommand）。
    await expect(host.startBackgroundCommand(request(rootRef))).rejects.toMatchObject({ code: "COMMAND_FAILED" });
    process.env.PATH = `.:${outside}`;
    const kept = await host.startBackgroundCommand(request(rootRef));
    expect(await host.waitBackgroundCommand(kept.commandId)).toMatchObject({ exitCode: 0, stdout: "OUTSIDE\n" });
  });
});
