/**
 * Node Host 起命令时 `PATH` 只留授权根之外的绝对项。
 *
 * 起进程不经 shell，裸名按子进程环境里的 `PATH` 找。这里在授权根里放一个可执行的 `fakecheck`（模型写得到的
 * 地方），根外的绝对目录里放另一个，看 Host 跑的是哪一个；拼出来的 `PATH` 本身用 `env` 看。
 */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type PrologueHost } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/** 同一个目录换一种大小写。 */
const otherCase = (path: string) => join(dirname(path), basename(path).toUpperCase());
/** 这台机器的临时目录不分大小写吗（macOS 默认的 APFS 不分）。分的盘上，大小写那两条没有可证的。 */
const caseInsensitive = (() => {
  const probe = mkdtempSync(join(tmpdir(), "cmd-path-case-"));
  try {
    return existsSync(otherCase(probe));
  } finally {
    rmSync(probe, { recursive: true, force: true });
  }
})();

let project: string;
let other: string;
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
  // `tmpdir()` 在 macOS 上是 `/var/…`，真实路径是 `/private/var/…`：下面每条用例都按写法给，不按真实路径给。
  project = mkdtempSync(join(tmpdir(), "cmd-path-root-"));
  other = mkdtempSync(join(tmpdir(), "cmd-path-other-"));
  outside = mkdtempSync(join(tmpdir(), "cmd-path-outside-"));
  store = mkdtempSync(join(tmpdir(), "cmd-path-store-"));
  executable(project, "IN-ROOT");
  executable(join(project, "bin"), "IN-ROOT-BIN");
  mkdirSync(join(project, "sub"));
  executable(other, "IN-OTHER-ROOT");
  executable(outside, "OUTSIDE");
  symlinkSync(join(project, "bin"), join(outside, "linked-bin"));
  symlinkSync(join(project, "sub"), join(outside, "linked-sub"));
  savedPath = process.env.PATH;
});
afterEach(() => {
  if (savedPath === undefined) delete process.env.PATH;
  else process.env.PATH = savedPath;
  for (const dir of [project, other, outside, store]) rmSync(dir, { recursive: true, force: true });
});

type RootRef = Awaited<ReturnType<PrologueHost["authorizeRoot"]>>["ref"];

/** 授权 `project`，再授权 `others` 里的每一个；命令跑在 `project` 里。 */
async function ready(input: { readonly projectAs?: string; readonly others?: readonly string[] } = {}): Promise<{ host: PrologueHost; rootRef: RootRef }> {
  const host = createNodeHost({ storageRoot: store });
  const runtime = await createRuntime({ app: APP, host, preset: "local-agent", posture: { sandbox: "workspace-write" } });
  const grant = await runtime.workspace.authorize({ path: input.projectAs ?? project });
  for (const path of input.others ?? []) await runtime.workspace.authorize({ path });
  return { host, rootRef: grant.ref };
}

const request = (rootRef: RootRef, executable = "fakecheck") => ({
  rootRef,
  executable,
  argv: [],
  cwd: ".",
  envAllowlist: ["PATH"],
  timeoutMs: 5_000,
});

/** 找不到就是起不来：和后台、交互进程一样报 `COMMAND_FAILED`，不交回执。 */
const NOT_STARTED = { code: "COMMAND_FAILED" };

describe("Node Host：起命令时 PATH 只留授权根之外的绝对项", () => {
  for (const [why, path] of [
    ["PATH 是 .", () => "."],
    ["PATH 里有空项（::）", () => "/nonexistent-a::/nonexistent-b"],
    ["PATH 以 : 结尾", () => "/nonexistent-a:"],
    ["PATH 里有相对项（bin）", () => "bin:/nonexistent-a"],
    ["PATH 是授权根本身的绝对路径", () => project],
    ["PATH 是根里 bin 的绝对路径", () => join(project, "bin")],
    ["PATH 是根外一个指向根里 bin 的符号链接", () => join(outside, "linked-bin")],
    ["PATH 先跟根外的链接进根、再退一级（字面上在根外）", () => join(outside, "linked-sub") + "/../bin"],
  ] as const) {
    it(`前台命令：${why}时，根里同名的可执行文件不会被找到`, async () => {
      const { host, rootRef } = await ready();
      process.env.PATH = path();
      await expect(host.runCommand(request(rootRef))).rejects.toMatchObject(NOT_STARTED);
    });
  }

  it("前台命令：另一个已授权的根也一样躲开（模型写得进每一个根）", async () => {
    const { host, rootRef } = await ready({ others: [other] });
    process.env.PATH = other;
    await expect(host.runCommand(request(rootRef))).rejects.toMatchObject(NOT_STARTED);
  });

  it("前台命令起不来：命令 id 不留在登记里，取消它是取消一条不存在的命令", async () => {
    const { host, rootRef } = await ready();
    process.env.PATH = ".";
    await expect(host.runCommand({ ...request(rootRef), commandId: "never-started" })).rejects.toMatchObject(NOT_STARTED);
    expect(await host.cancelCommand("never-started")).toBe(false);
  });

  it("前台命令：argv 里带 NUL，spawn 当场抛错，也报 COMMAND_FAILED，命令 id 不留在登记里", async () => {
    const { host, rootRef } = await ready();
    process.env.PATH = outside;
    await expect(host.runCommand({ ...request(rootRef), argv: ["a\u0000b"], commandId: "nul-argv" })).rejects.toMatchObject(NOT_STARTED);
    expect(await host.cancelCommand("nul-argv")).toBe(false);
  });

  it("拼出来的 PATH：根里还不存在的目录也丢掉（模型之后可能建它，含经链接进根的），根外的绝对项照常留下", async () => {
    const { host, rootRef } = await ready();
    process.env.PATH = [
      "/usr/bin",
      join(project, "later"),
      join(project, "later", "deeper"),
      join(outside, "linked-sub", "later"),
      outside,
    ].join(":");
    const receipt = await host.runCommand(request(rootRef, "env"));
    expect(receipt.stdout.split("\n").find((line) => line.startsWith("PATH="))).toBe(`PATH=/usr/bin:${outside}`);
  });

  it.runIf(caseInsensitive)("不分大小写的盘上：换一种大小写写根里的 bin，照样丢掉", async () => {
    const { host, rootRef } = await ready();
    process.env.PATH = join(otherCase(project), "bin");
    await expect(host.runCommand(request(rootRef))).rejects.toMatchObject(NOT_STARTED);
  });

  it.runIf(caseInsensitive)("不分大小写的盘上：根是换了大小写授权的，PATH 按盘上的写法给，照样丢掉", async () => {
    const { host, rootRef } = await ready({ projectAs: otherCase(project) });
    process.env.PATH = join(project, "bin");
    await expect(host.runCommand(request(rootRef))).rejects.toMatchObject(NOT_STARTED);
  });

  it("前台命令：根外的绝对项照常找，排在它前面的 . 被丢掉", async () => {
    const { host, rootRef } = await ready();
    process.env.PATH = `.:${outside}`;
    expect(await host.runCommand(request(rootRef))).toMatchObject({ exitCode: 0, stdout: "OUTSIDE\n" });
  });

  it("后台命令（和交互进程同一处起子进程）：根里的项被丢掉，根外的绝对项照常找", async () => {
    const { host, rootRef } = await ready();
    process.env.PATH = `.:${join(project, "bin")}`;
    // 起不来就不发句柄（node-processes.ts 的 startBackground）。
    await expect(host.startBackgroundCommand(request(rootRef))).rejects.toMatchObject(NOT_STARTED);
    process.env.PATH = `.:${join(project, "bin")}:${outside}`;
    const kept = await host.startBackgroundCommand(request(rootRef));
    expect(await host.waitBackgroundCommand(kept.commandId)).toMatchObject({ exitCode: 0, stdout: "OUTSIDE\n" });
  });
});
