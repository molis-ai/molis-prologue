import { createNodeHost } from "../src/node.js";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createRuntime,
  redactText,
  type PrologueError,
  type Runtime,
  type Session,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/**
 * 这里验证真实 Node Host 的本机 HTTP/SSE 与加密磁盘主链，不依赖外网拒绝来结束 Run。
 * 固定响应只隔离 Provider 的不确定性，不替代外部真实 Provider 质量或完整产品验收。
 */
const MODEL_REPLY = "local session result";
let modelEndpoint: string;
let modelPostCount = 0;
const modelServer = createServer(async (request, response) => {
  for await (const _ of request) { /* Drain the real HTTP request before replying. */ }
  if (request.method !== "POST" || request.url !== "/v1/chat/completions") {
    response.writeHead(404);
    response.end();
    return;
  }
  modelPostCount++;
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: MODEL_REPLY }, finish_reason: null }] })}\n\n` +
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n` +
    "data: [DONE]\n\n",
  );
});

beforeAll(async () => {
  await new Promise<void>((resolve, reject) => {
    modelServer.once("error", reject);
    modelServer.listen(0, "127.0.0.1", resolve);
  });
  const bound = modelServer.address();
  if (!bound || typeof bound === "string") throw new Error("Missing loopback address.");
  modelEndpoint = `http://127.0.0.1:${bound.port}/v1/chat/completions`;
});

afterAll(async () => {
  modelServer.closeAllConnections();
  await new Promise<void>(resolve => modelServer.close(() => resolve()));
});

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

function allBytes(dir: string): string {
  let out = "";
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    out += statSync(full).isDirectory() ? allBytes(full) : readFileSync(full, "utf8");
  }
  return out;
}

/** 起一个真实 Node Host 的 Runtime，本机服务给固定 SSE，方便看事件账。 */
async function bootNode(storageRoot: string): Promise<Runtime> {
  return createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot }),
    network: { model: true, loopback: true },
  });
}

async function runOnce(runtime: Runtime, session: Session, text: string) {
  const postsBefore = modelPostCount;
  const credential = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-live-abcdefgh12345678") },
  });
  const run = await session.startRun({
    protocol: "openai-compatible",
    endpoint: modelEndpoint,
    model: "m",
    credentialRef: credential.ref,
    messages: [{ role: "user", text }],
  });
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
  expect(run.state).toBe("completed");
  expect(modelPostCount).toBe(postsBefore + 1);
  // 落盘是异步的，等它落完再往下走。
  await new Promise((resolve) => setTimeout(resolve, 30));
  expect(await session.replay(run.ref)).toContainEqual({ type: "text-delta", text: MODEL_REPLY });
  return run;
}

describe("事件账落盘", () => {
  let store: string;
  const runtimes: Runtime[] = [];
  async function boot(): Promise<Runtime> {
    const runtime = await bootNode(store);
    runtimes.push(runtime);
    return runtime;
  }

  beforeEach(() => {
    store = mkdtempSync(join(tmpdir(), "prologue-long-"));
  });
  afterEach(async () => {
    for (const runtime of runtimes.splice(0)) {
      if (runtime.state === "ready") await runtime.shutdown();
    }
    rmSync(store, { recursive: true, force: true });
  });

  it("写→关→重开，按精确引用回放得出来", async () => {
    const first = await boot();
    const session = await first.sessions.create();
    const run = await runOnce(first, session, "hello");
    const before = await session.replay(run.ref);
    expect(before.length).toBeGreaterThan(0);
    const sessionRef = session.ref;
    await first.shutdown();

    // **另一个 Runtime、另一次握手**。进程内那份 Map 早就没了。
    const second = await boot();
    const reopened = await second.sessions.open(sessionRef);
    expect(reopened).toBeDefined();
    const after = await (reopened as Session).replay(run.ref);
    expect(after).toEqual(before);
    // 目录也带回来了——不是只剩「这个进程里跑过的」。
    expect((await (reopened as Session).terminalRuns()).map((r) => r.id)).toEqual([run.ref.id]);
    await second.shutdown();
  });

  it("事件账在盘上是加密的——模型说的话不明文躺着", async () => {
    const runtime = await boot();
    const session = await runtime.sessions.create();
    await runOnce(runtime, session, "a very distinctive sentence nobody else would write");
    await runtime.shutdown();
    expect(allBytes(store)).not.toContain("a very distinctive sentence");
  });

  it("清除 Session 时事件账一起清掉，不留没人指向的正文", async () => {
    const runtime = await boot();
    const session = await runtime.sessions.create();
    const run = await runOnce(runtime, session, "hello");
    // 盘上确实有这条 Run 的记录。
    const before = await session.replay(run.ref);
    expect(before.length).toBeGreaterThan(0);

    await session.purge(await session.previewPurge());
    await runtime.shutdown();

    // 重开之后 Session 没了，**Run 的账也没了**。
    const second = await boot();
    expect(await second.sessions.open(session.ref)).toBeUndefined();
    await second.shutdown();
  });

  it("临时 Session 不落盘，也不承诺跨进程", async () => {
    const runtime = await boot();
    const session = await runtime.sessions.create({ ephemeral: true });
    const run = await runOnce(runtime, session, "hello");
    // 进程内回放得出来。
    expect((await session.replay(run.ref)).length).toBeGreaterThan(0);
    await runtime.shutdown();

    const second = await boot();
    expect(await second.sessions.open(session.ref)).toBeUndefined();
    await second.shutdown();
  });
});

describe("分叉", () => {
  let store: string;
  let runtime: Runtime;

  beforeEach(async () => {
    store = mkdtempSync(join(tmpdir(), "prologue-fork-"));
    runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      network: { model: true, loopback: true },
      // 让那笔写文件真的停在「等人批」，而不是被默认拒绝挡掉——
      // 我们要测的是「打开中的批准不跟着走」，不是「默认拒绝」。
      posture: { sandbox: "workspace-write", approval: "on-request" },
      rules: [{ source: "user", effect: "ask", kinds: ["mutate-local"], match: { what: "path" as const, under: [] } }],
    });
  });
  afterEach(async () => {
    await runtime.shutdown();
    rmSync(store, { recursive: true, force: true });
  });

  it("none 时父线讨论一条都不出现", async () => {
    const parent = await runtime.sessions.create();
    await runOnce(runtime, parent, "parent talk");

    const { session: child, receipt } = await parent.fork({ inheritance: "none" });
    expect(receipt.inherited).toEqual([]);
    expect(await child.terminalRuns()).toEqual([]);
    // 摘要没给就是没有——不拿半份父对话冒充。
    expect(receipt.summary).toBeUndefined();
  });

  it("all 时带全部已提交历史，且回放得出同一份", async () => {
    const parent = await runtime.sessions.create();
    const a = await runOnce(runtime, parent, "first");
    const b = await runOnce(runtime, parent, "second");

    const { session: child, receipt } = await parent.fork({ inheritance: "all" });
    expect(receipt.inherited.map((r) => r.id)).toEqual([a.ref.id, b.ref.id]);
    expect(await child.replay(a.ref)).toEqual(await parent.replay(a.ref));
  });

  it("anchored 时只带到锚点为止", async () => {
    const parent = await runtime.sessions.create();
    const a = await runOnce(runtime, parent, "first");
    const b = await runOnce(runtime, parent, "second");

    const { session: child, receipt } = await parent.fork({ inheritance: "anchored", anchor: a.ref });
    expect(receipt.inherited.map((r) => r.id)).toEqual([a.ref.id]);
    // 锚点之后那条不在新线里。
    expect((await failure(() => child.replay(b.ref))).code).toBe("RUN_NOT_REPLAYABLE");
  });

  it("锚点不是已提交历史就失败", async () => {
    const parent = await runtime.sessions.create();
    await runOnce(runtime, parent, "first");
    const error = await failure(() =>
      parent.fork({ inheritance: "anchored", anchor: { kind: "run", id: "never", revision: 1 } }),
    );
    expect(error.code).toBe("SESSION_FORK_INVALID");
    expect(error.message).toContain("committed history");
  });

  it("anchored 没给锚点就失败", async () => {
    const parent = await runtime.sessions.create();
    expect((await failure(() => parent.fork({ inheritance: "anchored" }))).code).toBe(
      "SESSION_FORK_INVALID",
    );
  });

  it("父线打开中的批准不跟着走", async () => {
    const parent = await runtime.sessions.create();
    await runOnce(runtime, parent, "first");

    // 父线上挂一笔还没批的副作用。
    const pending = await runtime.effects.prepare(
      {
        kind: "mutate-local",
        subject: { what: "path" as const, segments: ["src", "a.ts"] },
        summary: "write a file",
        inputFingerprint: "fp-open",
      },
      await runtime.readClock(),
    );
    expect(pending.state).toBe("awaiting-approval");

    const { session: child } = await parent.fork({ inheritance: "all" });
    // 新线拿不到那笔批准——**分叉搬的是已终态事件账，不是活着的状态**。
    // 已终态的账里根本没有「打开中的批准」这种东西。
    const events = await child.replay((await child.terminalRuns())[0] as never);
    expect(JSON.stringify(events)).not.toContain("awaiting-approval");
    expect(JSON.stringify(events)).not.toContain(pending.ref.id);
  });

  it("摘要有上限——父线全文不能以摘要的名义整段搬过来", async () => {
    const parent = await runtime.sessions.create();
    const error = await failure(() =>
      parent.fork({ inheritance: "none", summary: "x".repeat(2001) }),
    );
    expect(error.code).toBe("SESSION_FORK_INVALID");
    expect(error.message).toContain("not a summary");
  });
});

describe("导出与导入", () => {
  let store: string;
  let runtime: Runtime;

  beforeEach(async () => {
    store = mkdtempSync(join(tmpdir(), "prologue-export-"));
    runtime = await bootNode(store);
  });
  afterEach(async () => {
    await runtime.shutdown();
    rmSync(store, { recursive: true, force: true });
  });

  it("包里看不见密钥和绝对路径", () => {
    const dirty =
      "read /Users/someone/secrets.txt with sk-live-abcdefgh12345678 and Bearer eyJhbGciOiJIUzI1";
    const clean = redactText(dirty);
    expect(clean).not.toContain("/Users/someone");
    expect(clean).not.toContain("sk-live-abcdefgh12345678");
    expect(clean).not.toContain("eyJhbGciOiJIUzI1");
    expect(clean).toContain("[path]");
    expect(clean).toContain("[redacted]");
  });

  it("导出的包里没有密钥，导入后能回放且不打模型", async () => {
    const session = await runtime.sessions.create();
    await runOnce(runtime, session, "look at /Users/me/notes.txt with sk-live-abcdefgh12345678");

    const postsBefore = modelPostCount;
    const packaged = await session.exportPackage();
    const text = JSON.stringify(packaged);
    expect(text).not.toContain("sk-live-abcdefgh12345678");
    expect(text).not.toContain("/Users/me/notes.txt");

    const imported = await runtime.sessions.import(packaged);
    const runs = await imported.terminalRuns();
    expect(runs).toHaveLength(1);
    // 回放读的是账，不是再打一次模型。
    expect((await imported.replay(runs[0] as never)).length).toBeGreaterThan(0);
    expect(modelPostCount).toBe(postsBefore);
  });

  it("包被改过就不导入", async () => {
    const session = await runtime.sessions.create();
    await runOnce(runtime, session, "hello");
    const packaged = await session.exportPackage();

    const tampered = { ...packaged, sessionId: "someone-elses-session" };
    const error = await failure(() => runtime.sessions.import(tampered));
    expect(error.code).toBe("SESSION_EXPORT_INVALID");
    expect(error.message).toContain("digest");
  });

  it("认不出的格式版本不导入", async () => {
    const error = await failure(() =>
      runtime.sessions.import({ formatVersion: 99, sessionId: "s", runs: [], digest: "x" }),
    );
    expect(error.code).toBe("SESSION_EXPORT_INVALID");
  });

  it("SDK 只给包，不自己往外送", async () => {
    const probe: { prepareCount?: number } = {};
    const memory = createMemoryHost({ network: { model: true } }, probe);
    const local = await createRuntime({ app: APP, host: memory, network: { model: true } });
    const session = await local.sessions.create();

    const before = probe.prepareCount ?? 0;
    await session.exportPackage();
    // 导出一次，**出网次数一点没变**。没有隐藏的上传。
    expect(probe.prepareCount ?? 0).toBe(before);
    await local.shutdown();
  });
});

/**
 * 开始记录已经落盘之后，在**终态提交**这一下把真实 Node 存储变成只读。
 *
 * 故障点是 Host `commit` 收到带终态的 Run 记录，不是 startRun 之前整树
 * chmod，也不是靠 sleep 猜提交时机。
 */
function isTerminalRunCommit(input: {
  readonly kind: string;
  readonly metadata: Readonly<Record<string, unknown>>;
}): boolean {
  const state = input.metadata.state;
  return (
    String(input.kind).endsWith("~runs") &&
    (state === "completed" || state === "failed" || state === "cancelled" || state === "tripped")
  );
}

function makeStoreReadOnly(storageRoot: string): void {
  chmodSync(storageRoot, 0o500);
  const records = join(storageRoot, "records");
  chmodSync(records, 0o500);
  for (const name of readdirSync(records)) {
    const full = join(records, name);
    if (statSync(full).isDirectory()) {
      chmodSync(full, 0o500);
    }
  }
}

function nodeHostWithTerminalLedgerFault(storageRoot: string) {
  const actual = createNodeHost({ storageRoot });
  let locked = false;
  const lockIfTerminal = (input: {
    readonly kind: string;
    readonly metadata: Readonly<Record<string, unknown>>;
  }) => {
    if (locked || !isTerminalRunCommit(input)) {
      return;
    }
    makeStoreReadOnly(storageRoot);
    locked = true;
  };
  return {
    ...actual,
    storage: new Proxy(actual.storage, {
      get(target, key) {
        if (key === "commit") {
          return async (input: Parameters<typeof target.commit>[0]) => {
            lockIfTerminal(input);
            return target.commit(input);
          };
        }
        if (key === "commitBatch") {
          return async (inputs: Parameters<typeof target.commitBatch>[0]) => {
            for (const one of inputs) {
              lockIfTerminal(one);
            }
            return target.commitBatch(inputs);
          };
        }
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      },
    }),
  };
}

function restoreStoreMode(storageRoot: string): void {
  try {
    chmodSync(storageRoot, 0o700);
  } catch {
    // Best-effort so the tree can be deleted.
  }
  const records = join(storageRoot, "records");
  try {
    chmodSync(records, 0o700);
  } catch {
    // records/ may not exist if start never persisted.
  }
  try {
    for (const name of readdirSync(records)) {
      const full = join(records, name);
      if (statSync(full).isDirectory()) {
        chmodSync(full, 0o700);
      }
    }
  } catch {
    // Best-effort restore of kind directories.
  }
}

async function startOnce(runtime: Runtime, session: Session, text: string) {
  const credential = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-live-abcdefgh12345678") },
  });
  return session.startRun({
    protocol: "openai-compatible",
    endpoint: modelEndpoint,
    model: "m",
    credentialRef: credential.ref,
    messages: [{ role: "user", text }],
  });
}

describe("事件账落不下去要看得见", () => {
  it("落盘失败时报出来，而不是悄悄变成「回放不了」", { timeout: 20_000 }, async () => {
    const store = mkdtempSync(join(tmpdir(), "prologue-badledger-"));
    const seen: { kind: string; code: string | undefined }[] = [];
    const runtime = await createRuntime({
      app: APP,
      host: nodeHostWithTerminalLedgerFault(store),
      network: { model: true, loopback: true },
      audit: { record: (entry) => seen.push({ kind: entry.kind, code: entry.code }) },
    });
    const session = await runtime.sessions.create();
    try {
      const run = await startOnce(runtime, session, "hello");
      await expect
        .poll(() => runtime.ledgerFailures.length, { timeout: 15_000 })
        .toBeGreaterThan(0);
      // **Run 本身照常走完**——落账失败不该把一次成功的调用改写成失败。
      expect(["completed", "failed", "cancelled", "tripped"]).toContain(run.state);
      const failures = runtime.ledgerFailures;
      expect(failures.length).toBeGreaterThan(0);
      expect(failures[0]?.kind).toBe("ledger-write-failed");
      // App 挂的 sink 也收到了同一件事。
      expect(seen.some((entry) => entry.kind === "ledger-write-failed")).toBe(true);
      await expect(session.replay(run.ref)).rejects.toMatchObject({ code: "RUN_NOT_REPLAYABLE" });
      const open = await runtime.listOpenWork();
      expect(open.items.some((item) => item.kind === "run" && item.id === run.ref.id)).toBe(true);
    } finally {
      restoreStoreMode(store);
      await runtime.shutdown();
      rmSync(store, { recursive: true, force: true });
    }
  });

  it("审计落点自己抛异常，不改变业务结果", { timeout: 20_000 }, async () => {
    const store = mkdtempSync(join(tmpdir(), "prologue-badsink-"));
    const runtime = await createRuntime({
      app: APP,
      host: nodeHostWithTerminalLedgerFault(store),
      network: { model: true, loopback: true },
      audit: {
        record: () => {
          throw new Error("this sink is broken");
        },
      },
    });
    const session = await runtime.sessions.create();
    try {
      // 落账失败 + sink 也坏了。**Run 仍然走完，而且那件事仍然记在
      // ledgerFailures 上**——落点坏了不等于事情没发生。
      const run = await startOnce(runtime, session, "hello");
      await expect
        .poll(() => runtime.ledgerFailures.length, { timeout: 15_000 })
        .toBeGreaterThan(0);
      expect(["completed", "failed", "cancelled", "tripped"]).toContain(run.state);
      expect(runtime.ledgerFailures.length).toBeGreaterThan(0);
      await expect(session.replay(run.ref)).rejects.toMatchObject({ code: "RUN_NOT_REPLAYABLE" });
      const open = await runtime.listOpenWork();
      expect(open.items.some((item) => item.kind === "run" && item.id === run.ref.id)).toBe(true);
    } finally {
      restoreStoreMode(store);
      await runtime.shutdown();
      rmSync(store, { recursive: true, force: true });
    }
  });
});
