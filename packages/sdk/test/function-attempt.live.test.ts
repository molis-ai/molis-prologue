import { hostRows, openForInspection } from "./support/storage-inspection.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { type PrologueError, type Runtime } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let store: string;

beforeEach(() => {
  store = mkdtempSync(join(tmpdir(), "fn-store-"));
});
afterEach(() => rmSync(store, { recursive: true, force: true }));

const ANSWER = {
  frames: [
    'data: {"choices":[{"index":0,"delta":{"content":"{\\"title\\":\\"ok\\"}"}}]}\n',
    "data: [DONE]\n",
  ],
};

async function boot(script: unknown, attach = true, audit?: { record(entry: { kind: string }): void }): Promise<{
  runtime: Runtime;
  contractRef: Awaited<ReturnType<Runtime["functions"]["register"]>>["ref"];
  credentialRef: Awaited<ReturnType<Runtime["credentials"]["write"]>>["ref"];
}> {
  const runtime = await openForInspection({
    app: APP,
    // 落盘走真实 Host（结果缓存要跨重启），模型走脚本。
    host: {
      ...createMemoryHost({ script: script as never, files: {} }),
      storage: createNodeHost({ storageRoot: store }).storage,
    } as never,
    preset: "typed-function",
    network: { model: true },
    ...(audit === undefined ? {} : { audit }),
  });
  const contract = runtime.functions.register({
    id: "titler",
    version: 1,
    label: "Title a line of text",
  });
  if (attach) runtime.functions.attach(contract.ref, {
    validateInput: (value) =>
      typeof (value as { text?: unknown }).text === "string"
        ? { ok: true }
        : { ok: false, why: "text must be a string" },
    validateOutput: (value) =>
      typeof (value as { title?: unknown }).title === "string"
        ? { ok: true }
        : { ok: false, why: "title must be a string" },
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  return { runtime, contractRef: contract.ref, credentialRef: cred.ref };
}

const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

const wire = {
  protocol: "openai-compatible" as const,
  endpoint: "https://api.example.com/v1/chat/completions",
  model: "m",
};

describe("结果缓存与重试", () => {
  it("模型失败不占键：重启之后同一个键直接重跑就能成功", async () => {
    const failing = { frames: [], fail: { code: "MODEL_HTTP_ERROR", message: "boom" } };
    const first = await boot(failing);
    await failure(() =>
      first.runtime.runFunction({
        contractRef: first.contractRef,
        idempotencyKey: "half-1",
        input: { text: "hello" },
        credentialRef: first.credentialRef,
        ...wire,
      }),
    );
    // 没有成功结果可回放。
    expect((await failure(() => first.runtime.replayFunction("half-1"))).code).toBe("FUNCTION_RUN_NOT_REPLAYABLE");

    // 换一个 Runtime，同一个落盘位置——重启。没有需要对账的半截记录。
    const second = await boot(ANSWER);
    const receipt = await second.runtime.runFunction({
      contractRef: second.contractRef,
      idempotencyKey: "half-1",
      input: { text: "hello" },
      credentialRef: second.credentialRef,
      ...wire,
    });
    expect(receipt.replayed).toBe(false);
    expect(receipt.output).toEqual({ title: "ok" });
  });

  it("同一进程里失败之后同一个键也能直接重试", async () => {
    const failing = { frames: [], fail: { code: "MODEL_HTTP_ERROR", message: "boom" } };
    const { runtime, contractRef, credentialRef } = await boot(failing);
    const run = () => runtime.runFunction({ contractRef, idempotencyKey: "retry-1", input: { text: "hello" }, credentialRef, ...wire });
    const once = await failure(run);
    const twice = await failure(run);
    // 第二次是真的又试了一次，不是被一把锁住的键拒掉。
    expect(twice.code).toBe(once.code);
    expect(twice.message).not.toContain("Reconcile");
  });

  it("读不出的一条缓存单独跳过，不拖垮重启；别的键照样回放", async () => {
    const first = await boot(ANSWER);
    await first.runtime.runFunction({
      contractRef: first.contractRef,
      idempotencyKey: "good-1",
      input: { text: "hello" },
      credentialRef: first.credentialRef,
      ...wire,
    });
    await hostRows(first.runtime).commit({ kind: "function-attempt", id: "junk-1", expectedVersion: 0, metadata: { junk: true } });
    // 形状像、但回放要用的字段坏了：回执没有约定引用、指纹不是 JSON。
    const storedPage = await hostRows(first.runtime).list({ kind: "function-attempt" });
    const good = storedPage.records.find(
      (row) => (row.metadata as { idempotencyKey?: unknown }).idempotencyKey === "good-1",
    );
    expect(good).toBeDefined();
    const metadata = good!.metadata as Record<string, unknown>;
    await hostRows(first.runtime).commit({ kind: "function-attempt", id: "bad-ref", expectedVersion: 0,
      metadata: { ...metadata, idempotencyKey: "bad-ref", receipt: { ...(metadata.receipt as object), contractRef: "nope" } } });
    await hostRows(first.runtime).commit({ kind: "function-attempt", id: "bad-print", expectedVersion: 0,
      metadata: { ...metadata, idempotencyKey: "bad-print", inputFingerprint: "{not json" } });

    const recorded: { kind: string }[] = [];
    const second = await boot(ANSWER, true, { record: (entry) => { recorded.push(entry); } });
    expect((await second.runtime.replayFunction("good-1")).output).toEqual({ title: "ok" });
    for (const key of ["junk-1", "bad-ref", "bad-print"]) {
      expect((await failure(() => second.runtime.replayFunction(key))).code).toBe("FUNCTION_RUN_NOT_REPLAYABLE");
    }
    // 跳过看得见：每条一笔诊断。
    expect(recorded.filter((one) => one.kind === "stored-row-skipped")).toHaveLength(3);
  });

  it("重启后还没挂校验器时，回放把产出时验过的结果原样交回", async () => {
    const first = await boot(ANSWER);
    await first.runtime.runFunction({
      contractRef: first.contractRef,
      idempotencyKey: "bare-1",
      input: { text: "hello" },
      credentialRef: first.credentialRef,
      ...wire,
    });
    const second = await boot({ frames: [], fail: { code: "MODEL_HTTP_ERROR", message: "never" } }, false);
    const replayed = await second.runtime.replayFunction("bare-1");
    expect(replayed.replayed).toBe(true);
    expect(replayed.output).toEqual({ title: "ok" });
  });

  it("成功那次**重启之后回放得到，且出网为零**", async () => {
    const first = await boot(ANSWER);
    await first.runtime.runFunction({
      contractRef: first.contractRef,
      idempotencyKey: "kept-1",
      input: { text: "hello" },
      credentialRef: first.credentialRef,
      ...wire,
    });

    const second = await boot({ frames: [], fail: { code: "MODEL_HTTP_ERROR", message: "never" } });
    const replayed = await second.runtime.replayFunction("kept-1");
    expect(replayed.replayed).toBe(true);
    expect(replayed.output).toEqual({ title: "ok" });
    // 同键同内容再跑也是回放，不打那个会失败的模型。
    const again = await second.runtime.runFunction({
      contractRef: second.contractRef,
      idempotencyKey: "kept-1",
      input: { text: "hello" },
      credentialRef: second.credentialRef,
      ...wire,
    });
    expect(again.replayed).toBe(true);
  });
});
