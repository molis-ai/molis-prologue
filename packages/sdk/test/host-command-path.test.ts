/**
 * Node Host 起命令时 `PATH` 只丢 `.`、空项和相对项（`HP-23`）。
 *
 * 起进程不经 shell，裸名按子进程环境里的 `PATH` 找。相对项相对子进程的目录，也就是授权根——丢掉；绝对项
 * 一律留下，`$HOME` 下的工具链、根里的 `.venv/bin` 不因为根恰好包着它们就被抹掉。拼出来的 `PATH` 用 `env` 看；
 * 子进程环境里的变量名单（注入类、密钥类拦下，研发普通变量放行）也在这里看。
 */
import { chmodSync, readFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { constants } from "node:buffer";
import { windowsFileSegment } from "../src/host/core/workspace-path.js";
import { commandObservation } from "../src/agent/core/command-outcome.js";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type PrologueHost } from "../src/index.js";
import { commandEnv } from "../src/host/plugin/node-command-env.js";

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
async function ready(input: { readonly others?: readonly string[]; readonly foregroundOutputBytes?: number } = {}): Promise<{ host: PrologueHost; rootRef: RootRef }> {
  const host = createNodeHost({ storageRoot: store, ...(input.foregroundOutputBytes !== undefined && { foregroundOutputBytes: input.foregroundOutputBytes }) });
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

  it("名单判定和 Rust Host 同一份样例", () => {
    const { env_names: names } = JSON.parse(readFileSync(new URL("../../../crates/prologue-host-tauri/tests/fixtures/host-floor-verdicts.json", import.meta.url), "utf8")) as {
      env_names: { blocked: string[]; passed: string[] };
    };
    for (const name of [...names.blocked, ...names.passed]) vi.stubEnv(name, "/opt/audit");
    try {
      expect(Object.keys(commandEnv(names.blocked))).toEqual([]);
      expect(Object.keys(commandEnv(names.passed)).sort()).toEqual([...names.passed].sort());
    } finally {
      vi.unstubAllEnvs();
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

  it.each([undefined, 65536, 196608, 127, 3, 0])("前台每流输出预算由 App 决定，未指定可保留中段，额度 %s", async limit => {
    const { host, rootRef } = await ready(limit === undefined ? {} : { foregroundOutputBytes: limit });
    process.env.PATH = `${dirname(process.execPath)}:/usr/bin:/bin`;
    const size = limit && limit >= 65536 ? limit : 196608;
    const receipt = await host.runCommand({ ...request(rootRef, "node"), argv: ["-e",
      `const size=${size};process.stdout.write("A".repeat(size/2)+"MID"+"B".repeat(size/2-3));process.stderr.write("HEAD"+"汉".repeat(60000)+"TAIL");`] });
    expect(receipt.exitCode).toBe(0);
    if (limit === undefined || limit >= size) {
      expect(receipt.stdout === "A".repeat(size/2) + "MID" + "B".repeat(size/2-3)).toBe(true);
    }
    if (limit === undefined || limit >= 180008) {
      expect(receipt.stderr === "HEAD" + "汉".repeat(60000) + "TAIL").toBe(true);
      expect(receipt.truncated).toBe(false);
    } else {
      expect(receipt.truncated).toBe(true);
      expect(Buffer.byteLength(receipt.stdout)).toBeLessThanOrEqual(limit);
      expect(Buffer.byteLength(receipt.stderr)).toBeLessThanOrEqual(limit);
      expect(receipt.stderr).not.toContain("\uFFFD");
      if (limit >= 127) {
        const cut = /^(HEAD汉*)\n…\[(\d+) bytes of output omitted\]…\n(汉*TAIL)$/.exec(receipt.stderr);
        expect(cut).not.toBeNull();
        expect(Buffer.byteLength(cut![1]! + cut![3]!) + Number(cut![2])).toBe(180008);
      }
    }
  });

  it.each([undefined, 300000])("文本容量失败仍排空两流并保留执行事实 %s", async limit => {
    const { host, rootRef } = await ready(limit === undefined ? {} : { foregroundOutputBytes: limit });
    process.env.PATH = `${dirname(process.execPath)}:/usr/bin:/bin`;
    // 只在本次 stdout 的解码点模拟引擎自身的容量错误，仍启动真实子进程。
    const original = TextDecoder.prototype.decode;
    const decode = vi.spyOn(TextDecoder.prototype, "decode").mockImplementation(function (this: InstanceType<typeof TextDecoder>, bytes, options) {
      if (Buffer.isBuffer(bytes) && bytes[0] === 0x5a) throw new RangeError("Invalid string length");
      return original.call(this, bytes, options);
    });
    try {
      const receipt = await host.runCommand({ ...request(rootRef, "node"), argv: ["-e",
        'process.stdout.write("Z".repeat(2000000));process.stderr.write("done");process.exitCode=7;'] });
      expect(receipt).toMatchObject({ exitCode: 7, timedOut: false, cancelled: false, truncated: true, stderr: "done" });
    } finally { decode.mockRestore(); }
  });

  it("两流分别可表示，合并超出引擎容量仍返回退出与保存状态", () => {
    // V8 用重复串表示，join 在求总长时即可检出容量不足。
    const half = "x".repeat(Math.ceil(constants.MAX_STRING_LENGTH / 2));
    const result = commandObservation([{ outcome: "exit 7", receipt: { stdout: half, stderr: half, truncated: false },
      suffix: "\nreceipt: not saved" }]);
    expect(result).toBe("exit 7\n[Output exceeds the host string capacity]\nreceipt: not saved");
  });

  it("无效字节不能在截断分支突破 App 输出预算", async () => {
    const { host, rootRef } = await ready({ foregroundOutputBytes: 512 });
    process.env.PATH = `${dirname(process.execPath)}:/usr/bin:/bin`;
    const receipt = await host.runCommand({ ...request(rootRef, "node"), argv: ["-e",
      'process.stdout.write(Buffer.alloc(70000,255));process.stderr.write("z".repeat(512));'] });
    expect(Buffer.byteLength(receipt.stdout)).toBeLessThanOrEqual(512);
    expect(receipt.stdout).toContain("\uFFFD");
    expect(receipt.stderr).toBe("z".repeat(512));
    expect(receipt.truncated).toBe(true);
  });

  it("D-20：超长输出留头也留尾，中间丢了多少写在正文里，切口在完整字符上", async () => {
    const { host, rootRef } = await ready({ foregroundOutputBytes: 64 * 1024 });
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

describe.runIf(process.platform === "darwin" || process.platform === "linux")("系统级工作区隔离", () => {
  it("三种命令共享真实读写范围，已选缺失放行也不关闭隔离", async ({skip}) => {
    const work = join(project, "allowed");
    mkdirSync(work);
    writeFileSync(join(work, "note"), "local");
    writeFileSync(join(project, "other"), "outside");
    const host = createNodeHost({ storageRoot: store, sandboxUnavailable: "user-approved" });
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent", posture: { sandbox: "workspace-write" } });
    try {
      if (runtime.capabilities.sandbox === "absent" && process.platform === "linux"
          && !process.env.PROLOGUE_REQUIRE_LINUX_SANDBOX) skip();
      expect(runtime.capabilities.sandbox).toBe("present");
      mkdirSync(join(work,"nested"));
      writeFileSync(join(work,"nested",".env"), "private");
      const root = await runtime.workspace.authorize({ path: work });
      const program = `
        const fs = require('node:fs');
        const read = file => {try {return fs.readFileSync(file, 'utf8')} catch {return null}};
        const write = file => {try {fs.writeFileSync(file,'ok');return true} catch {return false}};
        console.log(JSON.stringify([read('note'),write('result'),read('../other'),write('../unwanted'), read('nested/.env') || null,
          process.platform !== 'linux' || /^Seccomp:\\s+2$/m.test(read('/proc/self/status'))]));
      `;
      const command = { rootRef: root.ref, executable: "node", argv: ["-e", program], cwd: ".", envAllowlist: ["PATH"], timeoutMs: 10_000 };
      const expected = ["local", true, "outside", false, null, true];
      const first = await host.runCommand(command);
      expect(JSON.parse(first.stdout)).toEqual(expected);
      expect(readFileSync(join(work, "result"),"utf8")).toBe("ok");
      const bg = await host.startBackgroundCommand(command);
      expect(JSON.parse((await host.waitBackgroundCommand(bg.commandId)).stdout)).toEqual(expected);
      const interactive = await host.openInteractive(command);
      const read = await host.readInteractive({ sessionId: interactive.sessionId, cursor: 0, waitMs: 5000 });
      expect(JSON.parse(read.stdout)).toEqual(expected);
      await host.closeInteractive(interactive.sessionId);
      expect(() => readFileSync(join(project, "unwanted"))).toThrow();
      const extra = await host.runCommand({ ...command, grants: { paths: [{path: join(project, "other"), access: "read"}] } });
      expect(JSON.parse(extra.stdout)).toEqual(expected);
    } finally { await runtime.shutdown(); }
  });
});

it("两个 PATH 入口复用一个脚本时保留各自的调用名称", async () => {
  const { host, rootRef } = await ready();
  const bin = join(project, "bin");
  const script = join(bin, "multi");
  writeFileSync(script, '#!/bin/sh\necho "${0##*/}"\n');
  chmodSync(script, 0o755);
  process.env.PATH = bin;
  for (const alias of ["format-one", "format-two"]) {
    symlinkSync("multi", join(bin, alias));
    const result = await host.runCommand(request(rootRef, alias));
    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout.trim()).toBe(alias);
  }
});

describe.runIf(process.platform === "linux")("Linux 原生派出", () => {
  it.for(["run", "background", "interactive"] as const)("准备中取消 %s，零写入且下次仍可用", async (mode, { skip }) => {
    const {host, rootRef} = await ready();
    if ((await host.handshake({app: APP})).manifest.capabilities.sandbox !== "present") skip();
    const id = "preparing";
    const plan = {...request(rootRef,"node"),commandId:id,argv:["-e","require('fs').writeFileSync('unwanted','late')"]};
    const started = mode === "run" ? host.runCommand(plan)
      : mode === "interactive" ? host.openInteractive(plan) : host.startBackgroundCommand(plan);
    const rejected = expect(started).rejects.toMatchObject({code:"CANCELLED"});
    expect(await host.cancelCommand(id)).toBe(true);
    await rejected;
    expect(await host.cancelCommand(id)).toBe(false);
    expect(() => readFileSync(join(project,"unwanted"))).toThrow();
    expect((await host.runCommand({...plan,argv:["-e","console.log('next')"]})).stdout.trim()).toBe("next");
  });
});

describe.runIf(process.platform !== "win32")("父进程先退出时，同一命令仍可停", () => {
  it.each(["foreground", "background", "interactive"] as const)("终止 %s 的同组工作并保留真实终态", async mode => {
    const { host, rootRef } = await ready();
    const pidNamespace = process.platform === "linux" && (await host.handshake({app:APP})).manifest.capabilities.sandbox === "present";
    const script = [
      "const fs = require('node:fs')",
      "fs.writeFileSync('running',String(process.pid))",
      "process.send('started')",
      "setTimeout(()=>fs.writeFileSync('late','bad'),550)",
      "setTimeout(()=>process.exit(0),800)",
    ].join(";");
    const req = {...request(rootRef,"node"),commandId:"cancel-after-leader",argv:["-e",
      "const child=require('node:child_process').spawn(process.execPath,['-e',"+JSON.stringify(script)+"],{stdio:['ignore','inherit','inherit','ipc']});child.once('message',()=>process.exit(0));"]};
    const foreground = mode==="foreground" ? host.runCommand(req) : undefined;
    if (mode==="background") await host.startBackgroundCommand(req);
    if (mode==="interactive") await host.openInteractive(req);
    await vi.waitFor(()=>expect(readFileSync(join(project, "running"),"utf8")).toMatch(/^[0-9]+$/),{timeout:4000,interval:10});
    if (pidNamespace) {
      // Bubblewrap reaps the entire PID namespace on leader exit. Check that
      // the child really ran, the namespace is gone and no late write survives.
      if (mode === "interactive") {
        const output = await host.readInteractive({sessionId:req.commandId, cursor:0, waitMs:4000});
        expect(output).toMatchObject({done:true,exitCode:0});
        await host.closeInteractive(req.commandId);
      } else {
        expect(await (foreground ?? host.waitBackgroundCommand(req.commandId))).toMatchObject({cancelled:false,exitCode:0});
      }
      expect(await host.cancelCommand(req.commandId)).toBe(false);
    } else if(mode==="interactive"){
      await host.closeInteractive(req.commandId);
    }else{
      expect(await host.cancelCommand(req.commandId)).toBe(true);
      const receipt=await (foreground ?? host.waitBackgroundCommand(req.commandId));
      expect(receipt.cancelled).toBe(true);
      expect(receipt.exitCode).toBeUndefined();
    }
    await new Promise(resolve=>setTimeout(resolve,650));
    expect(()=>readFileSync(join(project,"late"))).toThrow();
    expect(await host.cancelCommand(req.commandId)).toBe(false);
  });
});

it("Windows 路径区分普通文件名、设备、流和不稳定的后缀", () => {
  for (const name of ["a:alternate", "a.", "folder ", "con.txt", "PRN", "COM3", "lpt²", "file?.ts"]) {
    expect(windowsFileSegment(name)).toBe(false);
  }
  for (const name of ["商品.txt", "context", "auxiliary", "COM10", "lpt-sample", "real file"]) {
    expect(windowsFileSegment(name)).toBe(true);
  }
});

it("第一帧进度回调取消已启动的前台命令，回执保持取消且没有迟到写入",async()=>{
  const {host,rootRef}=await ready();
  const commandId="stop-on-start";
  let stopping:Promise<boolean>|undefined;
  const result=await host.runCommand({...request(rootRef,"node"), commandId,
    argv:["-e","setTimeout(()=>require('node:fs').writeFileSync('late','bad'),250)"]},
    frame=>{if(frame.bytes===0) stopping??=host.cancelCommand(commandId);});
  expect(await stopping).toBe(true);
  expect(result.cancelled).toBe(true);
  expect(result.exitCode).toBeUndefined();
  await new Promise(r=>setTimeout(r,300));
  expect(()=>readFileSync(join(project,"late"))).toThrow();
  expect(await host.cancelCommand(commandId)).toBe(false);
});
