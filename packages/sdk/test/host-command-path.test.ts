/**
 * Node Host 起命令时 `PATH` 只丢 `.`、空项和相对项（`HP-23`）。
 *
 * 起进程不经 shell，裸名按子进程环境里的 `PATH` 找。相对项相对子进程的目录，也就是授权根——丢掉；绝对项
 * 一律留下，`$HOME` 下的工具链、根里的 `.venv/bin` 不因为根恰好包着它们就被抹掉。拼出来的 `PATH` 用 `env` 看；
 * 子进程环境里的变量名单（注入类、密钥类拦下，研发普通变量放行）也在这里看。
 */
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type PrologueHost } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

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
async function ready(input: { readonly others?: readonly string[] } = {}): Promise<{ host: PrologueHost; rootRef: RootRef }> {
  const host = createNodeHost({ storageRoot: store });
  const runtime = await createRuntime({ app: APP, host, preset: "local-agent", posture: { sandbox: "workspace-write" } });
  const grant = await runtime.workspace.authorize({ path: project });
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

describe("Node Host：起命令时 PATH 只丢 .、空项和相对项", () => {
  for (const [why, path] of [
    ["PATH 是 .", () => "."],
    ["PATH 里有空项（::）", () => "/nonexistent-a::/nonexistent-b"],
    ["PATH 以 : 结尾", () => "/nonexistent-a:"],
    ["PATH 里有相对项（bin）", () => "bin:/nonexistent-a"],
  ] as const) {
    it(`前台命令：${why}时，根里同名的可执行文件不会被找到`, async () => {
      const { host, rootRef } = await ready();
      process.env.PATH = path();
      await expect(host.runCommand(request(rootRef))).rejects.toMatchObject(NOT_STARTED);
    });
  }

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

  it("拼出来的 PATH：绝对项一律留下（根里的、根外的、经链接进根的），相对项丢掉", async () => {
    const { host, rootRef } = await ready({ others: [other] });
    process.env.PATH = ["/usr/bin", ".", join(project, "bin"), "rel/bin", join(outside, "linked-sub"), other].join(":");
    const receipt = await host.runCommand(request(rootRef, "env"));
    expect(receipt.stdout.split("\n").find((line) => line.startsWith("PATH="))).toBe(
      `PATH=${["/usr/bin", join(project, "bin"), join(outside, "linked-sub"), other].join(":")}`,
    );
  });

  it("前台命令：根里的绝对项照常找（如 .venv/bin），排在它前面的 . 被丢掉", async () => {
    const { host, rootRef } = await ready();
    process.env.PATH = `.:${join(project, "bin")}:${outside}`;
    expect(await host.runCommand(request(rootRef))).toMatchObject({ exitCode: 0, stdout: "IN-ROOT-BIN\n" });
  });

  it("后台命令（和交互进程同一处起子进程）：相对项被丢掉，绝对项照常找", async () => {
    const { host, rootRef } = await ready();
    process.env.PATH = ".";
    // 起不来就不发句柄（node-processes.ts 的 startBackground）。
    await expect(host.startBackgroundCommand(request(rootRef))).rejects.toMatchObject(NOT_STARTED);
    process.env.PATH = `.:${outside}`;
    const kept = await host.startBackgroundCommand(request(rootRef));
    expect(await host.waitBackgroundCommand(kept.commandId)).toMatchObject({ exitCode: 0, stdout: "OUTSIDE\n" });
  });
});

describe("Node Host：子进程环境只挡注入类和密钥类变量", () => {
  const BLOCKED = {
    SSH_AUTH_SOCK: "/tmp/agent.sock",
    NODE_OPTIONS: "--require /tmp/x.js",
    LD_PRELOAD: "/tmp/x.so",
    DYLD_INSERT_LIBRARIES: "/tmp/x.dylib",
    RUBYOPT: "-r/tmp/x",
    PERL5OPT: "-M/tmp/x",
    GITHUB_TOKEN: "ghp-test",
    AWS_SECRET_ACCESS_KEY: "secret-test",
    AWS_ACCESS_KEY_ID: "id-test",
    OPENAI_API_KEY: "sk-test",
  } as const;
  const PASSED = {
    PYTHONPATH: "/opt/py",
    AWS_REGION: "us-east-1",
    GITHUB_REF: "refs/heads/main",
    CARGO_HOME: "/opt/cargo",
    VIRTUAL_ENV: "/opt/venv",
  } as const;
  let saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    saved = {};
    for (const [name, value] of Object.entries({ ...BLOCKED, ...PASSED })) {
      saved[name] = process.env[name];
      process.env[name] = value;
    }
  });
  afterEach(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  it("名单里点了名也拿不到注入类与密钥类（含 SSH_AUTH_SOCK），研发普通变量照给", async () => {
    const { host, rootRef } = await ready();
    process.env.PATH = "/usr/bin:/bin";
    const receipt = await host.runCommand({
      ...request(rootRef, "env"),
      envAllowlist: ["PATH", ...Object.keys(BLOCKED), ...Object.keys(PASSED)],
    });
    const names = receipt.stdout.split("\n").map((line) => line.split("=")[0]);
    for (const name of Object.keys(BLOCKED)) expect(names, name).not.toContain(name);
    for (const [name, value] of Object.entries(PASSED)) expect(receipt.stdout).toContain(`${name}=${value}`);
  });
});

describe("Node Host：前台命令的收口与输出", () => {
  it("HP-23：直系进程退了，留下的子孙占着管道也只等一小段宽限就交退出码，子孙随之清掉", async () => {
    const { host, rootRef } = await ready();
    process.env.PATH = "/usr/bin:/bin";
    const started = Date.now();
    const receipt = await host.runCommand({
      ...request(rootRef, "sh"),
      argv: ["-c", "sleep 30 & echo main-done; exit 7"],
      timeoutMs: 20_000,
    });
    expect(receipt).toMatchObject({ exitCode: 7, timedOut: false, cancelled: false });
    expect(receipt.stdout).toContain("main-done");
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it("D-20：超长输出留头也留尾，中间丢了多少写在正文里，切口在完整字符上", async () => {
    const { host, rootRef } = await ready();
    process.env.PATH = `${dirname(process.execPath)}:/usr/bin:/bin`;
    const receipt = await host.runCommand({
      ...request(rootRef, "node"),
      envAllowlist: ["PATH"],
      argv: ["-e", `process.stdout.write("HEAD-MARK" + "é".repeat(60000) + "TAIL-MARK")`],
    });
    expect(receipt.truncated).toBe(true);
    expect(receipt.stdout.startsWith("HEAD-MARK")).toBe(true);
    expect(receipt.stdout.endsWith("TAIL-MARK")).toBe(true);
    expect(receipt.stdout).toMatch(/…\[\d+ bytes of output omitted\]…/);
    expect(receipt.stdout).not.toContain("\uFFFD");
  });
});
