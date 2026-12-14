import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, openMcpStdio, type Runtime } from "../src/index.js";
import { callOverStdio, commandHook } from "../src/experimental.js";
import { carriesUserinfo } from "../src/host/core/index.js";

/**
 * 进程的输入输出，在真 Node Host、真子进程、真管道上（Host 合同 PR-B）：
 * stdin 整段写进去随即关掉（`PL-18`）、输出窗口只留最新字节且从不反压（`HP-27`）、
 * `readInteractive.waitMs` 有动静就回（`HP-15`）、代理地址带凭据的不交给子进程（`C-02`）。
 */

const SERVER = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "mcp-server.mjs");
const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "pio-"));
  copyFileSync(SERVER, join(project, "server.mjs"));
  store = mkdtempSync(join(tmpdir(), "pio-store-"));
});
afterEach(() => {
  for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
});

async function ready(options: { readonly processOutputWindowBytes?: number; readonly finishedBackgroundBytes?: number; readonly finishedBackgroundCount?: number } = {}) {
  const host = createNodeHost({ storageRoot: store, ...options });
  const runtime: Runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
  });
  const grant = await runtime.workspace.authorize({ path: project });
  return { host, runtime, rootRef: grant.ref };
}

const base = { argv: [] as string[], cwd: ".", envAllowlist: ["PATH"], timeoutMs: 20_000 };

describe("stdin：整段写进去，随即关掉", () => {
  it("前台和后台命令都读得到、读到 EOF 就退出", async () => {
    const { host, runtime, rootRef } = await ready();
    try {
      const payload = JSON.stringify({ event: "tool-before", input: "x".repeat(300_000) });
      const run = await host.runCommand({
        ...base,
        rootRef,
        executable: "node",
        argv: ["-e", "let n='';process.stdin.on('data',c=>n+=c).on('end',()=>console.log(n.length, n.slice(0, 10)))"],
        stdin: payload,
      });
      expect(run.timedOut).toBe(false);
      expect(run.stdout.trim()).toBe(`${String(payload.length)} ${payload.slice(0, 10)}`);

      const { commandId } = await host.startBackgroundCommand({ ...base, rootRef, executable: "cat", stdin: "piped in" });
      const fed = await host.waitBackgroundCommand(commandId);
      expect(fed.stdout).toBe("piped in");
      expect(fed.exitCode).toBe(0);

      // 不给就是空的 stdin：读一下就是 EOF，不挂住。
      const empty = await host.runCommand({ ...base, rootRef, executable: "cat" });
      expect(empty).toMatchObject({ exitCode: 0, stdout: "", timedOut: false });
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);

  it("命令型钩子从 stdin 读正文，argv 里没有它", async () => {
    const { host, runtime, rootRef } = await ready();
    try {
      const script =
        "let n='';process.stdin.on('data',c=>n+=c).on('end',()=>{const p=JSON.parse(n);" +
        "console.log(JSON.stringify(p.tool==='write'&&!process.argv.join(' ').includes('tool-before')?{kind:'deny',why:'saw '+p.event}:{kind:'allow'}))})";
      const hook = commandHook(host, { rootRef, executable: "node", argv: ["-e", script] });
      expect(await hook({ event: "tool-before", toolName: "write", input: { text: "y".repeat(200_000) } })).toEqual({
        kind: "deny",
        why: "saw tool-before",
      });
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);
});

describe("输出窗口只留最新字节，从不反压子进程（HP-27）", () => {
  it("后台命令的输出越过原来 64 KiB 的上限：最后几行一定在，窗口小了明说丢了多少", async () => {
    const lines = "for(let n=0;n<40000;n++)console.log('line '+String(n).padStart(6,'0'))";
    const { host, runtime, rootRef } = await ready();
    try {
      const { commandId } = await host.startBackgroundCommand({ ...base, rootRef, executable: "node", argv: ["-e", lines] });
      const receipt = await host.waitBackgroundCommand(commandId);
      expect(receipt.truncated).toBe(false);
      expect(receipt.stdout.length).toBeGreaterThan(64 * 1024);
      expect(receipt.stdout.endsWith("line 039999\n")).toBe(true);
    } finally {
      await runtime.shutdown();
    }

    const small = await ready({ processOutputWindowBytes: 4096 });
    try {
      const { commandId } = await small.host.startBackgroundCommand({
        ...base,
        rootRef: small.rootRef,
        executable: "node",
        argv: ["-e", lines],
      });
      const receipt = await small.host.waitBackgroundCommand(commandId);
      expect(receipt.truncated).toBe(true);
      expect(receipt.stdout).toMatch(/^…\[\d+ bytes of output omitted\]…\n/);
      expect(receipt.stdout.endsWith("line 039999\n")).toBe(true);
      const late = await small.host.readBackgroundOutput({ commandId, cursor: 0 });
      expect(late.droppedBytes).toBe(40000 * 12 - Buffer.byteLength(late.stdout));
    } finally {
      await small.runtime.shutdown();
    }
  }, 30_000);

  it("stdio MCP 长会话：一条条超过 64 KiB 的答复照样收得到", async () => {
    const { host, runtime, rootRef } = await ready();
    const session = await openMcpStdio({
      port: host,
      spec: { rootRef, executable: "node", argv: ["server.mjs"], requestTimeoutMs: 15_000 },
      clientName: "prologue-test",
      now: async () => Date.now(),
    });
    try {
      for (let round = 0; round < 6; round += 1) {
        const text = `${String(round)}`.repeat(200_000);
        expect(await callOverStdio(session, "echo", { text })).toContain(text);
      }
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 60_000);

  it("答复比窗口大：绝不当成功收下，到期限时以结果不明结束", async () => {
    const { host, runtime, rootRef } = await ready({ processOutputWindowBytes: 4096 });
    const session = await openMcpStdio({
      port: host,
      spec: { rootRef, executable: "node", argv: ["server.mjs"], requestTimeoutMs: 1_500 },
      clientName: "prologue-test",
      now: async () => Date.now(),
    });
    try {
      const started = Date.now();
      const outcome = await callOverStdio(session, "echo", { text: "q".repeat(200_000) }).then(
        (text) => ({ ok: true as const, text }),
        (error: unknown) => ({ ok: false as const, code: (error as { code?: string }).code }),
      );
      expect(outcome.ok).toBe(false);
      expect(outcome).toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
      expect(Date.now() - started).toBeLessThan(10_000);
    } finally {
      await session.close();
      await runtime.shutdown();
    }
  }, 60_000);
});

describe("stdin 的边角：不挂住、结果照实", () => {
  const big = "x".repeat(8 * 1024 * 1024);

  it("子进程不读 stdin 就退出：大段 stdin 写不完也不挂住，退出码照实", async () => {
    const { host, runtime, rootRef } = await ready();
    try {
      const run = await host.runCommand({ ...base, rootRef, executable: "node", argv: ["-e", "process.exit(3)"], stdin: big });
      expect(run).toMatchObject({ exitCode: 3, timedOut: false, cancelled: false });
      const { commandId } = await host.startBackgroundCommand({ ...base, rootRef, executable: "node", argv: ["-e", "process.exit(4)"], stdin: big });
      expect(await host.waitBackgroundCommand(commandId)).toMatchObject({ exitCode: 4, cancelled: false });
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);

  it("一边灌大段 stdin、一边子进程狂写 stdout：两头都不卡", async () => {
    const { host, runtime, rootRef } = await ready();
    try {
      const flood =
        "let n=0;process.stdin.on('data',c=>{n+=c.length;process.stdout.write('y'.repeat(c.length))})" +
        ".on('end',()=>{process.stderr.write(String(n))})";
      const run = await host.runCommand({ ...base, rootRef, executable: "node", argv: ["-e", flood], stdin: big });
      expect(run.timedOut).toBe(false);
      expect(run.exitCode).toBe(0);
      expect(run.stderr).toBe(String(big.length));
      const { commandId } = await host.startBackgroundCommand({ ...base, rootRef, executable: "node", argv: ["-e", flood], stdin: big });
      const receipt = await host.waitBackgroundCommand(commandId);
      expect(receipt.exitCode).toBe(0);
      expect(receipt.stderr).toBe(String(big.length));
    } finally {
      await runtime.shutdown();
    }
  }, 60_000);

  it("写到一半取消：不挂住，回执说取消了", async () => {
    const { host, runtime, rootRef } = await ready();
    try {
      // 子进程不读 stdin、一直睡：8 MiB 塞不进管道，写在半路上。
      const sleeper = ["-e", "setTimeout(()=>{}, 60000)"];
      const running = host.runCommand({ ...base, rootRef, executable: "node", argv: sleeper, stdin: big, commandId: "fg-cancel" });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(await host.cancelCommand("fg-cancel")).toBe(true);
      expect(await running).toMatchObject({ cancelled: true, exitCode: undefined });

      const { commandId } = await host.startBackgroundCommand({ ...base, rootRef, executable: "node", argv: sleeper, stdin: big });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(await host.cancelCommand(commandId)).toBe(true);
      expect(await host.waitBackgroundCommand(commandId)).toMatchObject({ cancelled: true, exitCode: undefined });
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);
});

describe("已经结束的后台命令不一直占着内存（L5）", () => {
  it("合起来超过 8 扇窗口时，从最早结束的那一条起放掉；最新的照读，在等的照样拿到回执", async () => {
    const { host, runtime, rootRef } = await ready({ processOutputWindowBytes: 4096 });
    try {
      const ids: string[] = [];
      for (let n = 0; n < 12; n += 1) {
        const { commandId } = await host.startBackgroundCommand({
          ...base,
          rootRef,
          executable: "node",
          argv: ["-e", `process.stdout.write('${String(n % 10)}'.repeat(8192))`],
        });
        const receipt = await host.waitBackgroundCommand(commandId);
        expect(receipt.stdout.endsWith(String(n % 10).repeat(4096))).toBe(true);
        ids.push(commandId);
      }
      await expect(host.readBackgroundOutput({ commandId: ids[0] as string })).rejects.toMatchObject({
        code: "COMMAND_FAILED",
        safeMessage: expect.stringContaining("finished and its output was released"),
      });
      await expect(host.readBackgroundOutput({ commandId: "never-started" })).rejects.toMatchObject({
        safeMessage: expect.stringContaining("no background command"),
      });
      const last = await host.readBackgroundOutput({ commandId: ids[11] as string });
      expect(last.done).toBe(true);
      expect(last.stdout).toBe("1".repeat(4096));
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);
});

describe("readInteractive.waitMs（HP-15）", () => {
  it("有新字节、进程退出、关掉都马上回；没动静就等满再空手回", async () => {
    const { host, runtime, rootRef } = await ready();
    const echo =
      "process.stdin.setEncoding('utf8').on('data',d=>{process.stdout.write(d);if(d.includes('bye'))process.exit(0)})";
    try {
      const { sessionId } = await host.openInteractive({ ...base, rootRef, executable: "node", argv: ["-e", echo] });

      let started = Date.now();
      const idle = await host.readInteractive({ sessionId, cursor: 0, waitMs: 300 });
      expect(idle).toMatchObject({ stdout: "", done: false });
      expect(Date.now() - started).toBeGreaterThanOrEqual(280);

      started = Date.now();
      setTimeout(() => void host.writeInteractive({ sessionId, text: "ping\n" }), 200);
      const pinged = await host.readInteractive({ sessionId, cursor: 0, waitMs: 10_000 });
      expect(pinged.stdout).toBe("ping\n");
      expect(Date.now() - started).toBeLessThan(5_000);

      started = Date.now();
      setTimeout(() => void host.writeInteractive({ sessionId, text: "bye\n" }), 200);
      let page = await host.readInteractive({ sessionId, cursor: pinged.cursor, waitMs: 10_000 });
      let seen = page.stdout;
      while (!page.done) {
        page = await host.readInteractive({ sessionId, cursor: page.cursor, waitMs: 10_000 });
        seen += page.stdout;
      }
      expect(seen).toBe("bye\n");
      expect(page.exitCode).toBe(0);
      expect(Date.now() - started).toBeLessThan(5_000);
      await host.closeInteractive(sessionId);

      // 只来了半个字符：不算「有新的」，等满再回，而不是马上空手回来。
      const half = await host.openInteractive({
        ...base,
        rootRef,
        executable: "node",
        argv: ["-e", "process.stdout.write(Buffer.from([0xe6, 0xb1])); setTimeout(()=>{}, 5000)"],
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      started = Date.now();
      const partial = await host.readInteractive({ sessionId: half.sessionId, cursor: 0, waitMs: 400 });
      expect(partial).toMatchObject({ stdout: "", done: false });
      expect(Date.now() - started).toBeGreaterThanOrEqual(380);
      await host.closeInteractive(half.sessionId);

      // 没滑过窗口时，开头的坏续字节是子进程自己写的：按替换符交出，不报丢了。
      const stray = await host.openInteractive({
        ...base,
        rootRef,
        executable: "node",
        argv: ["-e", "process.stdout.write(Buffer.from([0x80, 0x61, 0x62]))"],
      });
      let strayPage = await host.readInteractive({ sessionId: stray.sessionId, cursor: 0, waitMs: 5_000 });
      let straySeen = strayPage.stdout;
      expect(strayPage.droppedBytes).toBeUndefined();
      while (!strayPage.done) {
        strayPage = await host.readInteractive({ sessionId: stray.sessionId, cursor: strayPage.cursor, waitMs: 5_000 });
        straySeen += strayPage.stdout;
        expect(strayPage.droppedBytes).toBeUndefined();
      }
      expect(straySeen).toBe("\uFFFDab");
      await host.closeInteractive(stray.sessionId);

      // 关掉（取消）：等着的读当场醒，交出 `done`，之后没有迟到的输出。
      const cat = await host.openInteractive({ ...base, rootRef, executable: "cat" });
      started = Date.now();
      setTimeout(() => void host.closeInteractive(cat.sessionId), 200);
      const closed = await host.readInteractive({ sessionId: cat.sessionId, cursor: 0, waitMs: 10_000 });
      expect(closed.done).toBe(true);
      expect(Date.now() - started).toBeLessThan(5_000);
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);
});

describe("代理地址带凭据的不交给子进程（C-02）", () => {
  it("值里有 `@` 就当带了：URL 解析器读不成的写法也算（和 Rust 同一条）", () => {
    for (const carrying of [
      "http://user:pass@proxy:8080",
      "user:pass@proxy:8080",
      "http://user@proxy",
      "socks5://u:p@[::1]:1080",
      "http:/user:pass@proxy:8080",
      "http:\\\\user:pass@proxy:8080",
      "not a url @ all",
      "@proxy",
    ]) {
      expect(carriesUserinfo(carrying), carrying).toBe(true);
    }
    for (const clean of ["http://proxy:8080", "proxy:8080", "https://proxy.example", ""]) {
      expect(carriesUserinfo(clean), clean).toBe(false);
    }
  });

  it("点名「不许带凭据」的变量：带了不给，干净的照给；没点名的是 App 的决定", async () => {
    const names = ["PROLOGUE_TS_PROXY_CRED", "PROLOGUE_TS_PROXY_BARE", "PROLOGUE_TS_PROXY_SLASH", "PROLOGUE_TS_PROXY_CLEAN", "PROLOGUE_TS_PROXY_NAMED"];
    process.env.PROLOGUE_TS_PROXY_CRED = "http://user:secret@proxy.example:8080";
    process.env.PROLOGUE_TS_PROXY_BARE = "user:secret@proxy.example:8080";
    process.env.PROLOGUE_TS_PROXY_SLASH = "http:/user:secret@proxy.example:8080";
    process.env.PROLOGUE_TS_PROXY_CLEAN = "http://proxy.example:8080";
    process.env.PROLOGUE_TS_PROXY_NAMED = "http://app:chosen@proxy.example:8080";
    const { host, runtime, rootRef } = await ready();
    try {
      const receipt = await host.runCommand({
        ...base,
        rootRef,
        executable: "node",
        argv: ["-e", "console.log(JSON.stringify(process.env))"],
        envAllowlist: ["PATH", ...names],
        envWithoutUserinfo: names.slice(0, 4),
      });
      const env = JSON.parse(receipt.stdout) as Record<string, string>;
      expect(env.PROLOGUE_TS_PROXY_CRED).toBeUndefined();
      expect(env.PROLOGUE_TS_PROXY_BARE).toBeUndefined();
      expect(env.PROLOGUE_TS_PROXY_SLASH).toBeUndefined();
      expect(env.PROLOGUE_TS_PROXY_CLEAN).toBe("http://proxy.example:8080");
      expect(env.PROLOGUE_TS_PROXY_NAMED).toBe("http://app:chosen@proxy.example:8080");
    } finally {
      for (const name of names) delete process.env[name];
      await runtime.shutdown();
    }
  }, 30_000);
});

it("resumes stdout and stderr by raw byte position through invalid bytes, clipping and EOF", async () => {
  const { host, runtime, rootRef } = await ready({ processOutputWindowBytes: 65_536 });
  try {
    const { commandId } = await host.startBackgroundCommand({ ...base, rootRef, executable: "node",
      argv: ["-e","process.stdout.write('ok');process.stderr.write(Buffer.concat([Buffer.alloc(65536,120),Buffer.from([255,228,184])]))"] });
    await host.waitBackgroundCommand(commandId);
    const full = await host.readBackgroundOutput({ commandId });
    expect(full).toMatchObject({ cursor: 2, stderrCursor: 65_539, stderrDroppedBytes: 3, done: true });
    const end = await host.readBackgroundOutput({ commandId, cursor: full.cursor, stderrCursor: 65_536 });
    expect(end).toMatchObject({ stdout: "", stderr: "��", stderrCursor: 65_539, truncated: false });
    expect(await host.readBackgroundOutput({ commandId, stderrCursor: end.stderrCursor }))
      .toMatchObject({ stdout: "ok", stderr: "", done: true });
    expect((await host.readBackgroundOutput({ commandId, cursor: 2, stderrCursor: 65_536 })).stderr).toBe("��");
  } finally { await runtime.shutdown(); }
});

it("keeps waiting through partial stderr and releases only acknowledged interactive bytes", async () => {
  const { host, runtime, rootRef } = await ready();
  try {
    const { sessionId } = await host.openInteractive({ ...base, rootRef, executable: "node", argv: ["-e",
      "process.stderr.write(Buffer.from([240,159]));setTimeout(()=>process.stderr.write(Buffer.from([152,138])),150);process.stdin.resume()"] });
    try {
      const first = await host.readInteractive({ sessionId, cursor: 0, stderrCursor: 0, waitMs: 5000 });
      expect(first).toMatchObject({ stdout: "", stderr: "😊", cursor: 0, stderrCursor: 4, done: false });
      expect((await host.readInteractive({ sessionId, stderrCursor: 0 })).stderr).toBe("😊");
      expect(await host.readInteractive({ sessionId, stderrCursor: 1 })).toMatchObject({ stderr: "", stderrCursor: 4, stderrDroppedBytes: 3 });
      expect((await host.readInteractive({ sessionId, stderrCursor: 4 })).stderr).toBe("");
    } finally { await host.closeInteractive(sessionId); }
  } finally { await runtime.shutdown(); }
});

it("Host 可以指定小窗口和已结束命令的清理量", async () => {
  const {host, runtime, rootRef} = await ready({processOutputWindowBytes: 5, finishedBackgroundCount: 1});
  try {
    const launch = async () => {
      const {commandId} = await host.startBackgroundCommand({...base, rootRef, executable:"node", argv:["-e","process.stdout.write('original-tail')"]});
      await host.waitBackgroundCommand(commandId);
      return commandId;
    };
    const first = await launch();
    expect(await host.readBackgroundOutput({commandId:first})).toMatchObject({cursor:13,stdout:"-tail",droppedBytes:8});
    const last = await launch();
    await expect(host.readBackgroundOutput({commandId:first})).rejects.toMatchObject({code:"COMMAND_FAILED"});
    expect((await host.readBackgroundOutput({commandId:last})).stdout).toBe("-tail");
  } finally { await runtime.shutdown(); }
});
