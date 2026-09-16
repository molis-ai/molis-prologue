import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type PrologueError, type Session } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { createMemoryHost } from "../src/testing/api/index.js";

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

async function fromChild(mode: "run" | "completed" | "ephemeral"): Promise<{
  temp: string;
  before: { session: ChildRef; run: ChildRef; startedAtMs: number | undefined };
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
      const events: unknown = JSON.parse(new TextDecoder().decode(input.secureBody));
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

  it("身份元数据损坏的持久 Run 报 Run 源不可用", async () => {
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
      await session.startRun({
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
      const record = await actual.storage.get(recordKey);
      if (record === undefined) {
        throw new Error("The committed Run record was not readable.");
      }
      await actual.storage.commit({ ...recordKey, expectedVersion: record.version, metadata: {} });
      const report = await runtime.listOpenWork();
      expect(report.unavailable.map((item) => item.kind)).toEqual(["run"]);
      expect(report.items.filter((item) => item.kind === "pending" || item.kind === "effect")).toEqual([]);
    } finally {
      await runtime.shutdown();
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
