import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createPrologueError, createRuntime, type PrologueError, type Session } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { boardOf } from "./support/boards.js";
import { runBoardOf } from "../src/composition/core/runtime-handle.js";

const APP = { appId: "prologue.run-recovery.live", appVersion: "0.1.0" };
const CHILD = fileURLToPath(new URL("./fixtures/run-recovery-child.mjs", import.meta.url));

let root: string | undefined;

afterEach(() => {
  if (root !== undefined) {
    rmSync(root, { recursive: true, force: true });
    root = undefined;
  }
});

async function stop(child: ChildProcess): Promise<void> {
  if (child.exitCode === null && child.signalCode === null) {
    const exited = once(child, "exit");
    child.kill("SIGKILL");
    await exited;
  }
}

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

type ChildRef = { readonly kind: string; readonly id: string; readonly revision: number };

async function fromChild(mode: "run" | "completed" | "ephemeral" | "wrote" | "pending" | "unknown" | "question" | "progress" | "steer"): Promise<{
  temp: string;
  before: { session: ChildRef; run: ChildRef; startedAtMs: number | undefined; observed?: import("../src/index.js").ModelEvent[] };
}> {
  const temp = mkdtempSync(join(tmpdir(), "prologue-run-recovery-"));
  root = temp;
  mkdirSync(join(temp, "project"));
  const child = spawn(process.execPath, [CHILD, temp, mode], { stdio: ["ignore", "pipe", "pipe"] });
  try {
    const before = await new Promise<{
      session: ChildRef;
      run: ChildRef;
      startedAtMs: number | undefined;
    }>((resolve, reject) => {
      let out = "";
      let err = "";
      const timer = setTimeout(() => reject(new Error("Producer did not reach its boundary: " + err.slice(-600))), 15_000);
      child.stderr?.on("data", (chunk) => {
        err += chunk;
      });
      child.stdout?.on("data", (chunk) => {
        out += chunk;
        const end = out.indexOf("\n");
        if (end >= 0) {
          clearTimeout(timer);
          resolve(
            JSON.parse(out.slice(0, end)) as {
              session: ChildRef;
              run: ChildRef;
              startedAtMs: number | undefined;
            },
          );
        }
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error("Producer exited before boundary: " + code + " " + err.slice(-600)));
      });
    });
    await stop(child);
    return { temp, before };
  } catch (error) {
    await stop(child);
    throw error;
  }
}

describe("真实进程死后的 Run 恢复", () => {
  it("杀掉未结束的 Run 后，新 Runtime 仍列同一条 Session 和 Host 时刻", async () => {
    const { temp, before } = await fromChild("run");
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    let modelCalls = 0;
    const host = {
      ...actual,
      prepareModelNetwork: async () => {
        modelCalls += 1;
        throw new Error("Recovery unexpectedly requested a model");
      },
    };
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent" });
    try {
      expect((await runtime.sessions.open(before.session as { kind: "session"; id: string; revision: number }))?.ref.id).toBe(
        before.session.id,
      );
      const report = await runtime.listOpenWork();
      expect(report.unavailable).toEqual([]);
      const item = report.items.find((one) => one.kind === "run" && one.id === before.run.id);
      expect(item?.origin.session).toBe(before.session.id);
      expect(item?.origin.startedAtMs).toBe(before.startedAtMs);
      expect(item?.origin.startedAtMs).toBeGreaterThan(0);
      expect(modelCalls).toBe(0);
    } finally {
      await runtime.shutdown();
    }
  }, 20_000);

  it("终态已经落盘后再杀进程，新 Runtime 不把它列成未结束，仍能按原引用回放", async () => {
    const { temp, before } = await fromChild("completed");
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    let modelCalls = 0;
    const host = {
      ...actual,
      prepareModelNetwork: async () => {
        modelCalls += 1;
        throw new Error("Recovery unexpectedly requested a model");
      },
    };
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent" });
    try {
      const session = await runtime.sessions.open(
        before.session as { kind: "session"; id: string; revision: number },
      );
      expect(session).toBeDefined();
      const report = await runtime.listOpenWork();
      expect(report.items.some((item) => item.id === before.run.id)).toBe(false);
      const replayed = await session!.replay(before.run as { kind: "run"; id: string; revision: number });
      expect(replayed.some((event) => event.type === "completed")).toBe(true);
      expect(modelCalls).toBe(0);
    } finally {
      await runtime.shutdown();
    }
  }, 20_000);

  it("临时 Session 被杀掉后不留下可恢复的 Run", async () => {
    const { temp, before } = await fromChild("ephemeral");
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: join(temp, "store") }),
      preset: "local-agent",
    });
    try {
      expect(
        await runtime.sessions.open(before.session as { kind: "session"; id: string; revision: number }),
      ).toBeUndefined();
      const report = await runtime.listOpenWork();
      expect(report.items.some((item) => item.id === before.run.id)).toBe(false);
    } finally {
      await runtime.shutdown();
    }
  }, 20_000);
});

describe("真实 Host 存储闸口", () => {
  it("拒绝 Run 开始记录时 startAgentRun 失败，模型次数为零", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-run-start-"));
    root = temp;
    mkdirSync(join(temp, "project"));
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    const model = createMemoryHost({ network: { model: true }, script: { frames: [], hang: true } });
    let calls = 0;
    let blockedWrites = 0;
    const host = {
      ...actual,
      storage: new Proxy(actual.storage, {
        get(target, key) {
          const rejectRun = (input: Parameters<typeof actual.storage.commit>[0]) => {
            if (!input.kind.endsWith("~runs")) {
              return;
            }
            blockedWrites += 1;
            const error = new Error("Synthetic Run record write rejected.") as Error & { code: string };
            error.code = "STORAGE_CONFLICT";
            throw error;
          };
          if (key === "commit") {
            return async (input: Parameters<typeof actual.storage.commit>[0]) => {
              rejectRun(input);
              return target.commit(input);
            };
          }
          if (key === "commitBatch") {
            return async (inputs: Parameters<typeof actual.storage.commitBatch>[0]) => {
              for (const one of inputs) {
                rejectRun(one);
              }
              return target.commitBatch(inputs);
            };
          }
          const value = Reflect.get(target, key) as unknown;
          return typeof value === "function" ? (value as (...args: never[]) => unknown).bind(target) : value;
        },
      }),
      writeCredential: model.writeCredential,
      replaceCredential: model.replaceCredential,
      deleteCredential: model.deleteCredential,
      inspectCredential: model.inspectCredential,
      prepareModelNetwork: async (input: Parameters<typeof model.prepareModelNetwork>[0]) => {
        calls += 1;
        return model.prepareModelNetwork(input);
      },
      executeModelNetwork: model.executeModelNetwork,
      cancelModelNetwork: model.cancelModelNetwork,
      inspectModelNetwork: model.inspectModelNetwork,
    };
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
    });
    try {
      const session = await runtime.sessions.create();
      const rootRef = (await runtime.workspace.authorize({ path: join(temp, "project") })).ref;
      const credential = await runtime.credentials.write({
        label: "synthetic",
        secret: { plaintext: new TextEncoder().encode("synthetic-test-value") },
      });
      const error = await failure(() =>
        runtime.startAgentRun({
          session,
          rootRef,
          start: {
            protocol: "openai-compatible",
            endpoint: "https://example.com/v1/chat/completions",
            model: "local-script",
            credentialRef: credential.ref,
            messages: [{ role: "user", text: "Synthetic task." }],
          },
          agent: { mode: "plan", idempotencyKey: "start-record-rejected" },
        }),
      );
      expect(error.code).toBe("SESSION_LEDGER_COMMIT_FAILED");
      expect(blockedWrites).toBeGreaterThan(0);
      expect(calls).toBe(0);
      expect(await session.terminalRuns()).toEqual([]);
      expect((await runtime.listOpenWork()).items.filter((item) => item.kind === "run")).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  }, 20_000);

  it("完成事件在加密终态账提交完成前不会暴露", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-run-terminal-"));
    root = temp;
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    const model = createMemoryHost({
      network: { model: true },
      script: {
        frames: [
          'data: {"choices":[{"index":0,"delta":{"content":"Finished synthetic task."}}]}\n',
          "data: [DONE]\n",
        ],
      },
    });
    let entered!: () => void;
    let release!: () => void;
    const atCommit = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const beforeCommit = async (input: Parameters<typeof actual.storage.commit>[0]) => {
      if (!input.kind.endsWith("~runs") || input.secureBody === undefined) {
        return;
      }
      const parsed = JSON.parse(new TextDecoder().decode(input.secureBody)) as { events?: unknown };
      const events = parsed?.events;
      if (!Array.isArray(events) || !events.some((event) => (event as { type?: string }).type === "completed")) {
        return;
      }
      entered();
      await held;
    };
    const host = {
      ...actual,
      storage: new Proxy(actual.storage, {
        get(target, key) {
          if (key === "commit") {
            return async (input: Parameters<typeof actual.storage.commit>[0]) => {
              await beforeCommit(input);
              return target.commit(input);
            };
          }
          if (key === "commitBatch") {
            return async (inputs: Parameters<typeof actual.storage.commitBatch>[0]) => {
              for (const one of inputs) {
                await beforeCommit(one);
              }
              return target.commitBatch(inputs);
            };
          }
          const value = Reflect.get(target, key) as unknown;
          return typeof value === "function" ? (value as (...args: never[]) => unknown).bind(target) : value;
        },
      }),
      writeCredential: model.writeCredential,
      replaceCredential: model.replaceCredential,
      deleteCredential: model.deleteCredential,
      inspectCredential: model.inspectCredential,
      prepareModelNetwork: model.prepareModelNetwork,
      executeModelNetwork: model.executeModelNetwork,
      cancelModelNetwork: model.cancelModelNetwork,
      inspectModelNetwork: model.inspectModelNetwork,
    };
    let runtime: Awaited<ReturnType<typeof createRuntime>> | undefined;
    let session: Session | undefined;
    try {
      runtime = await createRuntime({
        app: APP,
        host,
        preset: "local-agent",
        network: { model: true },
      });
      session = await runtime.sessions.create();
      const credential = await runtime.credentials.write({
        label: "synthetic",
        secret: { plaintext: new TextEncoder().encode("synthetic-test-value") },
      });
      const run = await session.startRun({
        protocol: "openai-compatible",
        endpoint: "https://example.com/v1/chat/completions",
        model: "local-script",
        credentialRef: credential.ref,
        messages: [{ role: "user", text: "Synthetic terminal task." }],
      });
      const seen: string[] = [];
      let completed!: () => void;
      const wasCompleted = new Promise<void>((resolve) => {
        completed = resolve;
      });
      run.subscribe((event) => {
        if (event.type === "completed") {
          seen.push(event.type);
          completed();
        }
      });
      await atCommit;
      expect(seen).toEqual([]);
      release();
      await wasCompleted;
      expect(seen).toEqual(["completed"]);
      expect(await session.replay(run.ref)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ type: "prompt", role: "user", text: "Synthetic terminal task." }),
          expect.objectContaining({ type: "completed" }),
        ]),
      );
    } finally {
      release();
      await session?.conversation();
      await runtime?.shutdown();
    }
  }, 20_000);

  it("身份元数据损坏的那一条 Run 不让整次读失败，别的照常列（S-02，R4-10）", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-run-unavailable-"));
    root = temp;
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    const model = createMemoryHost({ network: { model: true }, script: { frames: [], hang: true } });
    let recordKey: { kind: string; id: string } | undefined;
    let enteredModel!: () => void;
    const modelStarted = new Promise<void>((resolve) => {
      enteredModel = resolve;
    });
    const observe = (input: Parameters<typeof actual.storage.commit>[0]) => {
      if (input.kind.endsWith("~runs")) {
        recordKey = { kind: input.kind, id: input.id };
      }
    };
    const host = {
      ...actual,
      storage: new Proxy(actual.storage, {
        get(target, key) {
          if (key === "commit") {
            return async (input: Parameters<typeof actual.storage.commit>[0]) => {
              observe(input);
              return target.commit(input);
            };
          }
          if (key === "commitBatch") {
            return async (inputs: Parameters<typeof actual.storage.commitBatch>[0]) => {
              inputs.forEach(observe);
              return target.commitBatch(inputs);
            };
          }
          const value = Reflect.get(target, key) as unknown;
          return typeof value === "function" ? (value as (...args: never[]) => unknown).bind(target) : value;
        },
      }),
      writeCredential: model.writeCredential,
      replaceCredential: model.replaceCredential,
      deleteCredential: model.deleteCredential,
      inspectCredential: model.inspectCredential,
      prepareModelNetwork: async (input: Parameters<typeof model.prepareModelNetwork>[0]) => {
        enteredModel();
        return model.prepareModelNetwork(input);
      },
      executeModelNetwork: model.executeModelNetwork,
      cancelModelNetwork: model.cancelModelNetwork,
      inspectModelNetwork: model.inspectModelNetwork,
    };
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
    });
    try {
      const session = await runtime.sessions.create();
      const credential = await runtime.credentials.write({
        label: "synthetic",
        secret: { plaintext: new TextEncoder().encode("synthetic-test-value") },
      });
      const firstRun = await session.startRun({
        protocol: "openai-compatible",
        endpoint: "https://example.com/v1/chat/completions",
        model: "local-script",
        credentialRef: credential.ref,
        messages: [{ role: "user", text: "Synthetic open task." }],
      });
      await modelStarted;
      if (recordKey === undefined) {
        throw new Error("The started persistent Run did not write a record.");
      }
      const damagedKey = recordKey;
      // 同一台 Runtime 上另一条会话的一跑照样列得出：一条坏记录不让整次读失败。
      const other = await runtime.sessions.create();
      const otherRun = await other.startRun({
        protocol: "openai-compatible",
        endpoint: "https://example.com/v1/chat/completions",
        model: "local-script",
        credentialRef: credential.ref,
        messages: [{ role: "user", text: "Another synthetic open task." }],
      });
      const record = await actual.storage.get(damagedKey);
      if (record === undefined) {
        throw new Error("The committed Run record was not readable.");
      }
      await actual.storage.commit({ ...damagedKey, expectedVersion: record.version, metadata: {} });
      const report = await runtime.listOpenWork();
      expect(report.unavailable).toEqual([]);
      // 读不出的那一条是这一进程里还在跑的一跑：照常按它列一次；另一条会话的那一跑也照常列。
      const runs = report.items.filter((item) => item.kind === "run");
      expect(runs.map((item) => item.id).sort()).toEqual([firstRun.ref.id, otherRun.ref.id].sort());
      expect(runs.some((item) => item.id === otherRun.ref.id && item.origin.session === other.ref.id)).toBe(true);
      expect(report.items.filter((item) => item.kind === "pending" || item.kind === "effect")).toEqual([]);
      // 查看这条会话不再整条抛错：读不出的那一条单列，它的执行者还活着就挡着（R4-10 评审 M2）。
      const inspected = await runtime.sessions.inspectRecovery(session.ref);
      expect(inspected.unreadable).toEqual([expect.objectContaining({ ref: expect.objectContaining({ id: firstRun.ref.id }), canClose: false })]);
    } finally {
      await runtime.shutdown();
    }
  }, 20_000);

  it("Host 报信封读不出的那条 Run：按没结束收板上的尝试（不当它已结束、不留 running），会话查看单列它，App 经 recoverRun 删掉、再删一次不报错（R4-10 评审 M1 / M2 / L3）", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-run-damaged-"));
    root = temp;
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    // Host 那一侧坏了的信封：列的时候报进 `damaged`、按编号读时失败。删掉之后就没了。
    const damaged = new Set<string>();
    const host = {
      ...actual,
      storage: new Proxy(actual.storage, {
        get(target, key) {
          if (key === "list") {
            return async (input: Parameters<typeof actual.storage.list>[0]) => {
              const page = await target.list(input);
              const ids = input.kind.endsWith("~runs") ? [...damaged] : [];
              return ids.length === 0 ? page : { ...page, damaged: [...(page.damaged ?? []), ...ids] };
            };
          }
          if (key === "get") {
            return async (input: Parameters<typeof actual.storage.get>[0]) => {
              if (input.kind.endsWith("~runs") && damaged.has(input.id)) {
                throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "A stored record could not be decoded.");
              }
              return target.get(input);
            };
          }
          if (key === "purge") {
            return async (input: Parameters<typeof actual.storage.purge>[0]) => {
              if (input.kind.endsWith("~runs")) damaged.delete(input.id);
              return target.purge(input);
            };
          }
          const value = Reflect.get(target, key) as unknown;
          return typeof value === "function" ? (value as (...args: never[]) => unknown).bind(target) : value;
        },
      }),
    };
    const open = () => createRuntime({ app: APP, host, preset: "local-agent", network: { model: true } });
    const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };
    const first = await open();
    const parent = await first.sessions.create();
    const child = await first.sessions.create();
    const run = { kind: "run" as const, id: "r-torn", revision: 1 as const };
    let board = await boardOf(first.boards, { keepFinished: 5, nodes: [
      { id: "p", title: "parent step", ...NODE, assignee: parent.ref },
      { id: "c", title: "child step", ...NODE, parent: "p", assignee: child.ref },
    ] });
    board = await runBoardOf(first).beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "c",
      attempt: { session: child.ref, requestKey: "c", run }, atMs: 1 });
    board = await first.boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "c", to: "running" });
    await first.shutdown();
    damaged.add(`${child.ref.id}.${run.id}`);

    const second = await open();
    try {
      // 只知道盘上编号的那一条按没结束算：尝试按被截断收（RUN_INTERRUPTED），步骤回 blocked 交还派出方，不留在 running。
      const step = second.boards.get(board.ref).nodes.find((one) => one.id === "c")!;
      expect(step.attempts[0]).toMatchObject({ state: "settled", reason: { code: "RUN_INTERRUPTED" } });
      expect(step).toMatchObject({ state: "blocked", assignee: parent.ref });
      expect(second.ledgerFailures.some((one) => one.kind === "stored-row-skipped" && (one.detail ?? "").includes(`${child.ref.id}.${run.id}`))).toBe(true);
      expect((await second.listOpenWork()).items).toContainEqual(expect.objectContaining({ kind: "run", id: `${child.ref.id}.${run.id}` }));
      // 会话查看照常：读不出的那一条单列（版本 0），没有拦截；别的跑照常收口。
      const inspected = await second.sessions.inspectRecovery(child.ref);
      expect(inspected.runs).toEqual([]);
      expect(inspected.unreadable).toEqual([{ ref: expect.objectContaining({ id: run.id }), version: 0, why: expect.any(String), blockers: [], canClose: true }]);
      // 出口：按查看到的版本删掉；之后不再列、不再挡，再做一次什么都不变。
      // Another process repairs the record between the damaged read and the Host transaction.
      const id = child.ref.id + "." + run.id;
      const address = { kind: APP.appId + "~runs", id };
      await actual.storage.commit({ ...address, expectedVersion: 0, metadata: { repaired: true }, secureBody: new Uint8Array([17]) });
      await expect(second.sessions.recoverRun(child.ref, inspected.unreadable![0]!.ref, 0)).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      expect(await actual.storage.readSecure(address)).toEqual(new Uint8Array([17]));
      await actual.storage.remove({ ...address, expectedVersion: 1 });
      await actual.storage.purge(address);
      damaged.add(id);
      const after = await second.sessions.recoverRun(child.ref, inspected.unreadable![0]!.ref, 0);
      expect(after.unreadable).toBeUndefined();
      expect(damaged.size).toBe(0);
      expect((await second.listOpenWork()).items.filter((item) => item.kind === "run")).toEqual([]);
      // 已删掉的再删一次按已清处理（L3）。
      expect((await second.sessions.recoverRun(child.ref, inspected.unreadable![0]!.ref, 0)).unreadable).toBeUndefined();
    } finally {
      await second.shutdown();
    }
  }, 20_000);

  it("开始记录提交被挂住时清除，完成后不得再派模型或留下 Run", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-run-purge-start-"));
    root = temp;
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    const model = createMemoryHost({ network: { model: true }, script: { frames: [], hang: true } });
    let recordKey: { kind: string; id: string } | undefined;
    let entered!: () => void;
    let release!: () => void;
    const atStartCommit = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let modelCalls = 0;
    const beforeCommit = async (input: Parameters<typeof actual.storage.commit>[0]) => {
      if (!input.kind.endsWith("~runs") || recordKey !== undefined) {
        return;
      }
      recordKey = { kind: input.kind, id: input.id };
      entered();
      await held;
    };
    const host = {
      ...actual,
      storage: new Proxy(actual.storage, {
        get(target, key) {
          if (key === "commit") {
            return async (input: Parameters<typeof actual.storage.commit>[0]) => {
              await beforeCommit(input);
              return target.commit(input);
            };
          }
          if (key === "commitBatch") {
            return async (inputs: Parameters<typeof actual.storage.commitBatch>[0]) => {
              for (const one of inputs) {
                await beforeCommit(one);
              }
              return target.commitBatch(inputs);
            };
          }
          const value = Reflect.get(target, key) as unknown;
          return typeof value === "function" ? (value as (...args: never[]) => unknown).bind(target) : value;
        },
      }),
      writeCredential: model.writeCredential,
      replaceCredential: model.replaceCredential,
      deleteCredential: model.deleteCredential,
      inspectCredential: model.inspectCredential,
      prepareModelNetwork: async (input: Parameters<typeof model.prepareModelNetwork>[0]) => {
        modelCalls += 1;
        return model.prepareModelNetwork(input);
      },
      executeModelNetwork: model.executeModelNetwork,
      cancelModelNetwork: model.cancelModelNetwork,
      inspectModelNetwork: model.inspectModelNetwork,
    };
    let runtime: Awaited<ReturnType<typeof createRuntime>> | undefined;
    let run: Awaited<ReturnType<Session["startRun"]>> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      runtime = await createRuntime({
        app: APP,
        host,
        preset: "local-agent",
        network: { model: true },
      });
      const session = await runtime.sessions.create();
      const credential = await runtime.credentials.write({
        label: "synthetic",
        secret: { plaintext: new TextEncoder().encode("synthetic-test-value") },
      });
      const starting = session
        .startRun({
          protocol: "openai-compatible",
          endpoint: "https://example.com/v1/chat/completions",
          model: "local-script",
          credentialRef: credential.ref,
          messages: [{ role: "user", text: "Synthetic task being cleared." }],
        })
        .then(
          (value) => {
            run = value;
            return "started";
          },
          (error: { code?: string }) => error.code,
        );
      await atStartCommit;
      await expect(runtime.sessions.recoverRun(session.ref, { kind: "run", id: "older-run", revision: 1 }, 1))
        .rejects.toMatchObject({ code: "SESSION_RECOVERY_BUSY" });
      const purging = session.purge(await session.previewPurge());
      const purgedWhileHeld = await Promise.race([
        purging.then(() => true),
        new Promise<false>((resolve) => {
          timer = setTimeout(() => resolve(false), 300);
        }),
      ]);
      clearTimeout(timer);
      release();
      await starting;
      await purging;
      await run?.cancel();
      expect(session.state).toBe("purged");
      if (recordKey === undefined) {
        throw new Error("No initial Run commit was observed.");
      }
      const stored = await actual.storage.get(recordKey);
      const report = await runtime.listOpenWork();
      expect({
        modelCallsAfterCompletedPurge: purgedWhileHeld ? modelCalls : 0,
        unclearedRunRecord: stored !== undefined && !stored.tombstoned,
        unfinishedRunIds: report.items.filter((item) => item.kind === "run").map((item) => item.id),
      }).toEqual({
        modelCallsAfterCompletedPurge: 0,
        unclearedRunRecord: false,
        unfinishedRunIds: [],
      });
      await expect(actual.storage.readSecure(recordKey)).rejects.toBeDefined();
    } finally {
      clearTimeout(timer);
      release();
      await run?.cancel();
      await runtime?.shutdown();
    }
  }, 20_000);
});


describe("公开核对与中断收口", () => {
  it.each(["progress", "steer"] as const)("%s：已经发布的正文、真实读取结果与补充在强杀后按原顺序恢复，收口不重放", async mode => {
    const { temp, before } = await fromChild(mode);
    let modelCalls = 0;
    const runtime = await createRuntime({ app: APP, preset: "local-agent", host: {
      ...createNodeHost({ storageRoot: join(temp, "store") }),
      prepareModelNetwork: async () => { modelCalls++; throw new Error("No model during recovery"); },
    } });
    try {
      const sessionRef = before.session as { kind: "session"; id: string; revision: number };
      const runRef = before.run as { kind: "run"; id: string; revision: number };
      const session = (await runtime.sessions.open(sessionRef))!;
      const prefix = await session.readRunProgress(runRef);
      expect(before.observed?.some(event => event.type === "text-delta")).toBe(true);
      expect(before.observed?.some(event => event.type === "tool-result" && event.text.includes("durable fixture content"))).toBe(true);
      expect(before.observed?.some(event => event.type === "awaiting-input")).toBe(true);
      expect(prefix.slice(0, before.observed!.length)).toEqual(before.observed);
      expect(prefix.some(event => event.type === "completed")).toBe(false);
      if (mode === "steer") {
        expect(prefix.flatMap(event => event.type === "prompt" && event.steerId !== undefined ? [event.text] : [])).toEqual([
          "Keep the existing tests unchanged.", "This supplement is not my answer to the question.",
        ]);
        expect(prefix.some(event => event.type === "steer-applied")).toBe(false);
      }
      await expect(session.replay(runRef)).rejects.toMatchObject({ code: "RUN_NOT_REPLAYABLE" });
      const other = await runtime.sessions.create();
      await expect(other.readRunProgress(runRef)).rejects.toMatchObject({ code: "RUN_NOT_REPLAYABLE" });
      await expect(session.readRunProgress({ ...runRef, revision: 2 })).rejects.toMatchObject({ code: "RUN_NOT_REPLAYABLE" });
      const interrupted = (await runtime.sessions.inspectRecovery(sessionRef)).runs[0]!;
      await runtime.sessions.recoverRun(sessionRef, runRef, interrupted.version);
      const reopened = (await runtime.sessions.open(sessionRef))!;
      const closed = await reopened.replay(runRef);
      expect(closed.slice(0, prefix.length)).toEqual(prefix);
      expect(closed.find(event => event.type === "run-recovered")).toMatchObject({ transcript: "durable-prefix" });
      expect(closed.filter(event => event.type === "tool-call" && event.call.name === "read")).toHaveLength(1);
      expect(closed.at(-1)).toMatchObject({ type: "failed", error: { code: "RUN_INTERRUPTED" } });
      expect((await reopened.conversation()).turns[0]?.assistant).toBe("Inspecting the file. The durable content was read. ");
      expect(readFileSync(join(temp, "project", "value.txt"), "utf8")).toBe("durable fixture content\n");
      expect(modelCalls).toBe(0);
    } finally { await runtime.shutdown(); }
  }, 20_000);

  it.each(["question", "steer"] as const)("%s：强杀后的新请求收到已提出且关闭的问题事实，不伪造用户回答或工具重放", async mode => {
    const { temp, before } = await fromChild(mode);
    const probe: MemoryHostPrepareProbe = {};
    const model = createMemoryHost({ network: { model: true }, script: { frames: [
      'data: {"choices":[{"index":0,"delta":{"content":"Observed recovery."}}]}\n',
      'data: [DONE]\n',
    ] } }, probe);
    const runtime = await createRuntime({ app: APP, preset: "local-agent", network: { model: true }, host: {
      ...createNodeHost({ storageRoot: join(temp, "store") }),
      writeCredential: model.writeCredential,
      replaceCredential: model.replaceCredential,
      deleteCredential: model.deleteCredential,
      inspectCredential: model.inspectCredential,
      prepareModelNetwork: model.prepareModelNetwork,
      executeModelNetwork: model.executeModelNetwork,
      cancelModelNetwork: model.cancelModelNetwork,
      inspectModelNetwork: model.inspectModelNetwork,
    } });
    try {
      const sessionRef = before.session as { kind: "session"; id: string; revision: number };
      const report = await runtime.sessions.inspectRecovery(sessionRef);
      const interrupted = report.runs[0]!;
      await runtime.sessions.recoverRun(sessionRef, interrupted.ref, interrupted.version);
      expect(probe.bodies ?? []).toEqual([]);
      const session = (await runtime.sessions.open(sessionRef))!;
      const credential = await runtime.credentials.write({ label: "synthetic", secret: { plaintext: new TextEncoder().encode("synthetic-only") } });
      const rootRef = (await runtime.workspace.authorize({ path: join(temp, "project") })).ref;
      const { run } = await runtime.startAgentRun({ session, rootRef, history: "session",
        start: { protocol: "openai-compatible", endpoint: "https://example.com/v1/chat/completions", model: "local-script",
          credentialRef: credential.ref, messages: [{ role: "user", text: "Explain the interruption without taking action." }] },
        agent: { mode: "plan", idempotencyKey: "recovery-question-continuation" } });
      const ended = await new Promise<string>(resolve => run.subscribe(event => {
        if (["completed", "failed", "cancelled"].includes(event.type)) resolve(event.type);
      }));
      expect(ended).toBe("completed");
      expect(probe.bodies).toHaveLength(1);
      const messages = (JSON.parse(probe.bodies![0]!) as { messages: { role: string; content: string }[] }).messages;
      const facts = messages.filter(message => typeof message.content === "string" && message.content.startsWith("[historical runtime "))
        .map(message => JSON.parse(message.content.slice(message.content.indexOf("\n") + 1)) as { kind: string; text?: string });
      const recovery = JSON.parse(facts.find(fact => fact.kind === "run-recovery")!.text!) as { unansweredQuestions: unknown[]; note: string };
      expect(recovery.unansweredQuestions).toEqual([{ ...interrupted.questions[0], state: "closed-without-answer" }]);
      expect(recovery.note).toContain("Listed questions were already asked");
      // 会话级持久排队（input-queue.md）：没读到的两条补充在续跑里不以任何身份入模，只留不带正文的说明；
      // 它们留在会话排队里，等 App 决定带不带（这一跑没说带）。
      expect(messages.filter(message => message.role === "user" && !message.content.startsWith("[historical ")).map(message => message.content))
        .toEqual(["Keep this synthetic task open.", "Explain the interruption without taking action."]);
      if (mode === "steer") {
        expect(probe.bodies![0]).not.toContain("Keep the existing tests unchanged.");
        expect(probe.bodies![0]).not.toContain("This supplement is not my answer to the question.");
        expect(facts.filter(fact => fact.kind === "input-unread")).toHaveLength(2);
        expect(facts.some(fact => ["steer-received", "steer-applied", "steer-application-unconfirmed"].includes(fact.kind))).toBe(false);
        const queue = await session.inputQueue();
        expect(queue.queued.map(one => one.text)).toEqual(["Keep the existing tests unchanged.", "This supplement is not my answer to the question."]);
        expect(queue.queued.map(one => one.from)).toEqual(queue.queued.map(() => ({
          run: interrupted.ref.id, applied: false, endedBy: { state: "failed", code: "RUN_INTERRUPTED" },
        })));
      }
      expect(await runtime.effects.pendings.read(interrupted.questions[0]!.ref)).toMatchObject({ state: "cancelled" });
    } finally { await runtime.shutdown(); }
  }, 20_000);

  it("已读的中断问题后来丢失时保留原会话与执行编号，不能按完整记录收口", async () => {
    const { temp, before } = await fromChild("question");
    const host = createNodeHost({ storageRoot: join(temp, "store") });
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent" });
    const session = before.session as { kind: "session"; id: string; revision: number };
    try {
      const other = await runtime.sessions.create();
      const first = (await runtime.sessions.inspectRecovery(session)).runs[0]!;
      const key = { kind: APP.appId + "~pendings", id: first.questions[0]!.ref.id };
      const row = (await host.storage.get(key))!;
      await host.storage.remove({ ...key, expectedVersion: row.version });
      const current = (await runtime.sessions.inspectRecovery(session)).runs[0]!;
      expect(current.canClose).toBe(false);
      expect((await runtime.effects.readRecovery({ session: session.id })).unavailable)
        .toContainEqual(expect.objectContaining({ id: key.id, session: session.id, run: first.ref.id }));
      expect((await runtime.effects.readRecovery({ session: other.ref.id })).unavailable).toEqual([]);
      await expect(runtime.sessions.recoverRun(session, first.ref, first.version)).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
    } finally { await runtime.shutdown(); }
  }, 20_000);

  it.each(["run", "wrote", "pending", "question"] as const)("%s: 原任务与实际操作保留，关闭中断不重放，重启可继续读原历史", async mode => {
    const { temp, before } = await fromChild(mode);
    let modelCalls = 0;
    const open = () => createRuntime({ app: APP, host: { ...createNodeHost({ storageRoot: join(temp, "store") }),
      prepareModelNetwork: async () => { modelCalls++; throw new Error("Recovery must not request a model"); } }, preset: "local-agent" });
    let runtime = await open();
    const sessionRef = before.session as { kind: "session"; id: string; revision: number };
    const runRef = before.run as { kind: "run"; id: string; revision: number };
    try {
      const report = await runtime.sessions.inspectRecovery(sessionRef);
      expect(report.runs).toHaveLength(1);
      const interrupted = report.runs[0]!;
      expect(interrupted.canClose).toBe(true);
      if (mode === "wrote" || mode === "pending") expect(interrupted.operations.map(item => item.outcome)).toEqual([mode === "wrote" ? "completed" : "not-dispatched"]);
      if (mode === "pending") expect(interrupted.waiting).toBe(1);
      const other = await runtime.sessions.create();
      await expect(runtime.sessions.recoverRun(other.ref, runRef, interrupted.version)).rejects.toMatchObject({ code: "RUN_NOT_REPLAYABLE" });
      await expect(runtime.sessions.recoverRun(sessionRef, runRef, interrupted.version + 1)).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
      // Version 0 is only for a run whose record cannot be read; a readable run has its own version (R4-10 round 3, L3).
      await expect(runtime.sessions.recoverRun(sessionRef, runRef, 0)).rejects.toMatchObject({ code: "RUN_NOT_REPLAYABLE" });
      expect((await runtime.sessions.recoverRun(sessionRef, runRef, interrupted.version)).runs).toEqual([]);
      await runtime.sessions.recoverRun(sessionRef, runRef, interrupted.version);
      const session = (await runtime.sessions.open(sessionRef))!;
      const events = await session.replay(runRef);
      expect(events.filter(event => event.type === "run-recovered")).toHaveLength(1);
      if (mode === "question") {
        expect(interrupted.questions[0]?.prompt).toBe("Should tests run?");
        expect(events.find(event => event.type === "run-recovered")).toMatchObject({ questions: interrupted.questions });
        expect(await runtime.effects.pendings.read(interrupted.questions[0]!.ref)).toMatchObject({ state: "cancelled", why: "Should tests run?" });
        expect(await runtime.effects.pendings.readByOrigin({ session: sessionRef.id, run: runRef.id })).toEqual([expect.objectContaining({ state: "cancelled", why: "Should tests run?" })]);
      }
      expect(events.at(-1)).toMatchObject({ type: "failed", error: { code: "RUN_INTERRUPTED" } });
      expect(events.some(event => event.type === "completed")).toBe(false);
      expect(events.filter(event => event.type === "text-delta" || event.type === "tool-result")).toEqual([]);
      const conversation = await session.conversation();
      expect(conversation.turns[0]?.user[0]?.text).toBe("Keep this synthetic task open.");
      expect(conversation.turns[0]?.entries.some(entry => entry.kind === "recovery")).toBe(true);
      expect((await runtime.listOpenWork()).items.filter(item => item.origin.session === sessionRef.id)).toEqual([]);
      if (mode === "wrote" || mode === "pending") expect(readFileSync(join(temp, "project", "value.txt"), "utf8")).toBe(mode === "wrote" ? "after\n" : "before\n");
      await runtime.shutdown(); runtime = await open();
      expect((await runtime.sessions.inspectRecovery(sessionRef)).runs).toEqual([]);
      expect(await (await runtime.sessions.open(sessionRef))!.replay(runRef)).toEqual(events);
      expect(modelCalls).toBe(0);
    } finally { await runtime.shutdown(); }
  }, 20_000);

  it("中断收口的原子提交失败不会留下半份终态，重试不重复写入", async () => {
    const { temp, before } = await fromChild("wrote");
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    let rejectRecovery = true;
    const storage = new Proxy(actual.storage, {
      get(target, key) {
        if (key === "commitBatch") return async (inputs: Parameters<typeof actual.storage.commitBatch>[0]) => {
          if (rejectRecovery && inputs.some(item => item.kind.endsWith("~runs") && item.secureBody
            && new TextDecoder().decode(item.secureBody).includes('"run-recovered"'))) throw new Error("Recovery commit unavailable");
          return target.commitBatch(inputs);
        };
        const value = Reflect.get(target, key) as unknown;
        return typeof value === "function" ? (value as (...args: never[]) => unknown).bind(target) : value;
      },
    });
    const runtime = await createRuntime({ app: APP, host: { ...actual, storage }, preset: "local-agent" });
    const sessionRef = before.session as { kind: "session"; id: string; revision: number };
    const runRef = before.run as { kind: "run"; id: string; revision: number };
    try {
      const initial = await runtime.sessions.inspectRecovery(sessionRef);
      await expect(runtime.sessions.recoverRun(sessionRef, runRef, initial.runs[0]!.version)).rejects.toThrow();
      expect(await (await runtime.sessions.open(sessionRef))!.terminalRuns()).toEqual([]);
      expect((await runtime.sessions.inspectRecovery(sessionRef)).runs).toEqual(initial.runs);
      rejectRecovery = false;
      await runtime.sessions.recoverRun(sessionRef, runRef, initial.runs[0]!.version);
      expect(await (await runtime.sessions.open(sessionRef))!.terminalRuns()).toEqual([runRef]);
      expect(readFileSync(join(temp, "project", "value.txt"), "utf8")).toBe("after\n");
    } finally { await runtime.shutdown(); }
  }, 20_000);

  it("有一笔写说不清、那一跑的记录又读不出：不能去掉它，去掉就没处告诉下一跑", async () => {
    const { temp, before } = await fromChild("unknown");
    const host = createNodeHost({ storageRoot: join(temp, "store") });
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent" });
    const session = before.session as { kind: "session"; id: string; revision: number };
    try {
      const key = { kind: APP.appId + "~runs", id: `${session.id}.${before.run.id}` };
      await host.storage.commit({ ...key, expectedVersion: (await host.storage.get(key))!.version, metadata: {} });
      const [lost] = (await runtime.sessions.inspectRecovery(session)).unreadable!;
      expect(lost).toMatchObject({ canClose: false, blockers: [expect.stringContaining("unknown outcome")] });
      await expect(runtime.sessions.recoverRun(session, lost!.ref, lost!.version)).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
    } finally { await runtime.shutdown(); }
  }, 20_000);

  it("真实写入后丢失派出回执：这一跑收得了口，那一笔仍是未知，不重写、不重放，整棵树照旧停写，直到人说清", async () => {
    const { temp, before } = await fromChild("unknown");
    const open = () => createRuntime({ app: APP, host: createNodeHost({ storageRoot: join(temp, "store") }), preset: "local-agent",
      posture: { sandbox: "workspace-write" }, rules: [{ source: "user", effect: "allow", match: { what: "path", under: [] } }] });
    let runtime = await open();
    const sessionRef = before.session as { kind: "session"; id: string; revision: number };
    const runRef = before.run as { kind: "run"; id: string; revision: number };
    const at = (name: string) => readFileSync(join(temp, "project", name), "utf8");
    writeFileSync(join(temp, "project", "other.txt"), "before\n");
    const another = async () => {
      const rootRef = (await runtime.workspace.authorize({ path: join(temp, "project") })).ref;
      const mutator = runtime.createMutator({ rootRef, mode: "build", sessionId: sessionRef.id });
      return mutator.applyPatch(await mutator.preparePatch({ path: "other.txt", nextText: "after\n" }), await runtime.readClock());
    };
    try {
      const [run] = (await runtime.sessions.inspectRecovery(sessionRef)).runs;
      expect(run).toMatchObject({ canClose: true, blockers: [], operations: [{ outcome: "unknown" }] });
      expect((await runtime.sessions.recoverRun(sessionRef, runRef, run!.version)).runs).toEqual([]);
      await runtime.shutdown();
      runtime = await open();
      const session = (await runtime.sessions.open(sessionRef))!;
      expect(await session.terminalRuns()).toEqual([runRef]);
      const events = await session.replay(runRef);
      expect(events.find(event => event.type === "run-recovered")).toMatchObject({ operations: [{ outcome: "unknown" }] });
      expect(events.at(-1)).toMatchObject({ type: "failed", error: { code: "EFFECT_RECONCILE_REQUIRED" } });
      const recovery = (await session.conversation()).turns.flatMap(turn => turn.entries).find(entry => entry.kind === "recovery");
      expect(recovery).toMatchObject({ text: expect.stringContaining("may or may not have happened") });
      const held = (await runtime.effects.readRecovery({ session: sessionRef.id })).effects;
      expect(held).toMatchObject([{ state: "reconcile-required" }]);
      await expect(another()).rejects.toMatchObject({ code: "EFFECT_PAUSED_FOR_RECONCILE" });
      expect([at("value.txt"), at("other.txt")]).toEqual(["after\n", "before\n"]);
      await runtime.effects.reconcile(held[0]!.ref, { kind: "person-confirmed-happened" });
      await another();
      expect([at("value.txt"), at("other.txt")]).toEqual(["after\n", "after\n"]);
    } finally { await runtime.shutdown(); }
  }, 20_000);
});

it("archived unfinished progress survives reopening and cannot escape a concurrent purge", async () => {
  const { temp, before } = await fromChild("progress");
  const first = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: join(temp, "store") }) });
  const sessionRef = { ...before.session, kind: "session" } as const;
  const runRef = { ...before.run, kind: "run" } as const;
  let prefix: readonly import("../src/index.js").ModelEvent[];
  try {
    const session = (await first.sessions.open(sessionRef))!;
    prefix = await session.readRunProgress(runRef);
    expect(prefix.some(event => event.type === "text-delta")).toBe(true);
    await session.archive();
    expect(await session.readRunProgress(runRef)).toEqual(prefix);
    expect(await session.terminalRuns()).toEqual([]);
    await expect(session.replay(runRef)).rejects.toMatchObject({ code: "RUN_NOT_REPLAYABLE" });
  } finally { await first.shutdown(); }
  const host = createNodeHost({ storageRoot: join(temp, "store") });
  const second = await createRuntime({ app: APP, host });
  let release!: () => void, enter!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const entered = new Promise<void>(resolve => { enter = resolve; });
  let reading: Promise<string> | undefined;
  try {
    const session = (await second.sessions.open(sessionRef))!;
    expect(session.state).toBe("archived");
    expect(await session.readRunProgress(runRef)).toEqual(prefix!);
    const other = await second.sessions.create();
    await expect(other.readRunProgress(runRef)).rejects.toMatchObject({ code: "RUN_NOT_REPLAYABLE" });
    const preview = await session.previewPurge();
    const readSecure = host.storage.readSecure.bind(host.storage);
    let paused = false;
    host.storage.readSecure = async input => {
      const bytes = await readSecure(input);
      if (!paused && input.kind.endsWith("~runs")) { paused = true; enter(); await held; }
      return bytes;
    };
    reading = session.readRunProgress(runRef).then(() => "unexpected-body", (error: { code: string }) => error.code);
    await entered;
    await second.sessions.purge(preview);
    release();
    expect(await reading).toBe("SESSION_NOT_ACTIVE");
    await expect(session.readRunProgress(runRef)).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
    expect((await second.sessions.open(other.ref))?.state).toBe("active");
  } finally { release(); await reading; await second.shutdown(); }
}, 20_000);

it.each([0, 1])("finishes abandoned progress cleanup after restart for inspected version %i", async version => {
  root = mkdtempSync(join(tmpdir(), "run-orphans-"));
  const host = createNodeHost({ storageRoot: root });
  const rt = await createRuntime({ app: APP, host });
  const session = (await rt.sessions.create()).ref;
  const run = { kind: "run", revision: 1, id: "torn" } as const;
  const key = { kind: APP.appId + "~runs", id: session.id + "." + run.id };
  const kind = APP.appId + "~run-blocks";
  const block = (id: string, runId: string) => host.storage.commit({ kind, id, expectedVersion: 0,
    metadata: { sessionId: session.id, runId, from: 0, to: 1 }, secureBody: new TextEncoder().encode("private progress") });
  await block(key.id + ".0", run.id);
  await block(key.id + ".x.0", "torn.x");
  await block(key.id + ".unrelated.0", run.id);
  if (version === 1) {
    await host.storage.commit({ ...key, metadata: {}, expectedVersion: 0 });
    const discard = host.storage.discard.bind(host.storage);
    host.storage.discard = async request => {
      if (request.kind === kind) throw new Error("interrupted during cleanup");
      return discard(request);
    };
    await expect(rt.sessions.recoverRun(session, run, version)).rejects.toThrow("interrupted during cleanup");
  }
  await rt.shutdown();
  const fresh = createNodeHost({ storageRoot: root });
  const next = await createRuntime({ app: APP, host: fresh });
  try {
    await next.sessions.recoverRun(session, run, version);
    expect(await fresh.storage.get({ kind, id: key.id + ".0" })).toBeUndefined();
    expect((await fresh.storage.get({ kind, id: key.id + ".x.0" }))?.hasSecureBody).toBe(true);
    expect((await fresh.storage.get({ kind, id: key.id + ".unrelated.0" }))?.hasSecureBody).toBe(true);
    await next.sessions.recoverRun(session, run, version);
  } finally { await next.shutdown(); }
});
