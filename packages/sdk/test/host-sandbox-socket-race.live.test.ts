import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost, type NodeHostOptions } from "../src/node.js";
import { createRuntime, openMcpStdio, type McpProcessPort, type PrologueError } from "../src/index.js";

// 真实 Host 证据（Linux bwrap）：命令启动前会列出本机所有 Unix 套接字逐个遮住。列出之后、bwrap 挂载之前，
// 别的进程关掉自己的服务、删掉套接字文件，bwrap 就在只读根上建不出挂载点，命令一行都没跑就退出。
// 这里在派出前的同步围栏里删掉套接字，确定地复现这一刻。不在这里持续开关大量套接字：本机的套接字表是共享的，
// 那样会让同时在跑的别的测试文件一起撞上。

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const SERVER = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "mcp-server.mjs");

let project: string, store: string, sockets: string;
const servers: Server[] = [];

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "prologue-socket-race-"));
  store = mkdtempSync(join(tmpdir(), "prologue-socket-race-store-"));
  sockets = mkdtempSync(join(tmpdir(), "prologue-other-app-"));
  copyFileSync(SERVER, join(project, "server.mjs"));
});

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise(resolve => server.close(resolve))));
  for (const dir of [project, store, sockets]) rmSync(dir, { recursive: true, force: true });
});

/** Another program's listening socket, which the sandbox must hide. */
async function otherAppSocket(name: string): Promise<string> {
  const path = join(sockets, name);
  const server = createServer();
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(path, resolve));
  servers.push(server);
  return path;
}

async function sandboxed(beforeCommandDispatch: NodeHostOptions["beforeCommandDispatch"], network?: NodeHostOptions["network"]) {
  const host = createNodeHost({ storageRoot: store, ...(network && { network }), ...(beforeCommandDispatch && { beforeCommandDispatch }) });
  const runtime = await createRuntime({ app: APP, host, preset: "local-agent", posture: { sandbox: "workspace-write" },
    rules: [{ source: "user" as const, effect: "allow" as const, kinds: ["exec" as const, "external_send" as const] }] });
  // On a Linux CI runner a missing sandbox is a failed check here, not a skip.
  expect(runtime.capabilities.sandbox).toBe("present");
  const grant = await runtime.workspace.authorize({ path: project });
  // Each connection is its own command (one effect, one dispatch); the same plan is otherwise idempotent.
  let connections = 0;
  const connect = async () => {
    const operationKey = `connect-${++connections}`;
    const mutator = runtime.createMutator({ rootRef: grant.ref, mode: "build" });
    const now = await runtime.readClock();
    const port: McpProcessPort = {
      openInteractive: (request) => mutator.openInteractive(mutator.prepareCommand({ executable: request.executable,
        argv: [...request.argv], cwd: request.cwd, envAllowlist: [...request.envAllowlist], timeoutMs: request.timeoutMs, operationKey }), now),
      writeInteractive: (input) => mutator.writeInteractive(input, now),
      readInteractive: (input) => mutator.readInteractive(input.sessionId, input.cursor, undefined, input.waitMs),
      closeInteractive: (sessionId) => mutator.closeInteractive(sessionId),
    };
    return openMcpStdio({ port, spec: { rootRef: grant.ref, executable: "node", argv: ["server.mjs"], requestTimeoutMs: 8_000 },
      clientName: "prologue-test", now: async () => Date.now() });
  };
  return { host, runtime, root: grant.ref, connect };
}

/** Removes the next socket file right before each launch: after the sandbox listed it, before bwrap mounts over it. */
function removeBeforeLaunch(paths: string[]) {
  const launches = { count: 0 };
  const guard: NodeHostOptions["beforeCommandDispatch"] = () => () => {
    launches.count++;
    const next = paths.shift();
    if (next) unlinkSync(next);
  };
  return { launches, guard };
}

describe.runIf(process.platform === "linux")("Linux 沙箱启动时，被遮住的套接字在挂载前消失", () => {
  it("前台命令重新列一遍再起，只跑一次，读到的输出里没有启动器的报错", async () => {
    const { launches, guard } = removeBeforeLaunch([await otherAppSocket("vanishing.sock")]);
    const { host, runtime, root } = await sandboxed(guard);
    try {
      const receipt = await host.runCommand({ rootRef: root, cwd: ".", executable: "node", envAllowlist: ["PATH"], timeoutMs: 10_000,
        argv: ["-e", "require('node:fs').appendFileSync('runs', 'x'); console.log('ran')"] });
      expect(receipt.exitCode, receipt.stderr).toBe(0);
      expect(receipt.stdout.trim()).toBe("ran");
      expect(receipt.stderr).toBe("");
      expect(launches.count).toBe(2);
      expect(readFileSync(join(project, "runs"), "utf8")).toBe("x");
    } finally { await runtime.shutdown(); }
  });

  it("stdio MCP 服务照常握手：第一次启动没起来不算取消", async () => {
    const { launches, guard } = removeBeforeLaunch([await otherAppSocket("vanishing.sock")]);
    const { runtime, connect } = await sandboxed(guard);
    try {
      const session = await connect();
      try {
        expect(session.serverName).toBe("fixture");
        expect(session.tools.map(tool => tool.name)).toContain("echo");
      } finally { await session.close(); }
      expect(launches.count).toBe(2);
    } finally { await runtime.shutdown(); }
  });

  it("接连消失十个套接字和它们的目录，命令照常跑一次；还在的套接字仍然连不上", async () => {
    const folders = Array.from({ length: 10 }, (_, index) => join(sockets, `helper-${index}`));
    for (const folder of folders) { mkdirSync(folder); await otherAppSocket(join(basename(folder), "helper.sock")); }
    const staying = await otherAppSocket("staying.sock");
    const launches = { count: 0 };
    const { host, runtime, root } = await sandboxed(() => () => {
      const folder = folders[launches.count++];
      if (folder) rmSync(folder, { recursive: true });
    });
    try {
      const receipt = await host.runCommand({ rootRef: root, cwd: ".", executable: "node", envAllowlist: ["PATH"], timeoutMs: 10_000,
        argv: ["-e", `require('node:fs').appendFileSync('runs', 'x');
          require('node:net').connect(${JSON.stringify(staying)}).on('connect', () => { console.log('reached'); process.exit(); }).on('error', () => console.log('refused'));`] });
      expect(receipt.exitCode, receipt.stderr).toBe(0);
      expect(receipt.stdout.trim()).toBe("refused");
      expect(launches.count).toBe(11);
      expect(readFileSync(join(project, "runs"), "utf8")).toBe("x");
    } finally { await runtime.shutdown(); }
  });

  it.each([["断网", false], ["联网", true]] as const)("路径都还在、挂载仍失败：五次后停下（%s）", async (_name, network) => {
    // The socket's file becomes a directory after the list: the path exists, and a file cannot be mounted over it.
    const paths = await Promise.all(Array.from({ length: 6 }, (_, index) => otherAppSocket(`${index}.sock`)));
    const launches = { count: 0 };
    const { host, runtime, root } = await sandboxed(() => () => {
      const path = paths[launches.count++]!;
      unlinkSync(path);
      mkdirSync(path);
    }, { commandHosts: ["registry.npmjs.org"] });
    try {
      await expect(host.runCommand({ rootRef: root, cwd: ".", executable: "true", argv: [], envAllowlist: ["PATH"], timeoutMs: 10_000,
        ...(network && { grants: { network: true as const } }) }))
        .rejects.toMatchObject({ code: "COMMAND_FAILED", message: expect.stringContaining("The command sandbox could not be set up: bwrap:") });
      expect(launches.count).toBe(5);
    } finally { await runtime.shutdown(); }
  });

  it("每次启动都遇上：报沙箱没建起来和启动器的原话，不报取消", async () => {
    const paths = await Promise.all(Array.from({ length: 60 }, (_, index) => otherAppSocket(`${index}.sock`)));
    const { launches, guard } = removeBeforeLaunch([...paths]);
    const { runtime, connect } = await sandboxed(guard);
    try {
      const failure = await connect().then(() => { throw new Error("expected a failure"); }, (error: unknown) => error as PrologueError);
      expect(failure.code).toBe("COMMAND_FAILED");
      expect(failure.message).toContain("The command sandbox could not be set up: bwrap:");
      expect(failure.message).toContain(paths[59]);
      expect(launches.count).toBe(60);
    } finally { await runtime.shutdown(); }
  });
});
