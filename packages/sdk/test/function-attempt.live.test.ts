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

async function boot(script: unknown, attach = true, audit?: { record(entry: { kind: string }): void }, storage = createNodeHost({ storageRoot: store }).storage): Promise<{
  runtime: Runtime;
  contractRef: Awaited<ReturnType<Runtime["functions"]["register"]>>["ref"];
  credentialRef: Awaited<ReturnType<Runtime["credentials"]["write"]>>["ref"];
}> {
  const runtime = await openForInspection({
    app: APP,
    // 落盘走真实 Host（结果缓存要跨重启），模型走脚本。
    host: {
      ...createMemoryHost({ script: script as never, files: {} }),
      storage,
    } as never,
    preset: "typed-function",
    network: { model: true },
    ...(audit === undefined ? {} : { audit }),
  });
  const contract = runtime.functions.register({
    id: "titler",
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
    const rows = hostRows(first.runtime);
    const [good] = (await rows.list({ kind: "function-attempt" })).records;
    expect(good!.hasSecureBody).toBe(true);
    expect(good!.metadata).toEqual({});
    const ids = new Set([good!.id]);
    for (const key of ["junk-1", "bad-ref", "bad-print"]) {
      await first.runtime.runFunction({ contractRef: first.contractRef, idempotencyKey: key, input: { text: "hello" }, credentialRef: first.credentialRef, ...wire });
      const record = (await rows.list({ kind: "function-attempt" })).records.find(row => !ids.has(row.id))!;
      ids.add(record.id);
      const stored = JSON.parse(new TextDecoder().decode(await rows.readSecure(record)));
      if (key === "bad-ref") stored.outcome.receipt.contractRef = "nope";
      if (key === "bad-print") stored.fingerprint = "{not json";
      await rows.commit({ kind: "function-attempt", id: record.id, expectedVersion: record.version, metadata: {},
        secureBody: new TextEncoder().encode(key === "junk-1" ? "{" : JSON.stringify(stored)) });
    }
    await first.runtime.shutdown();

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

it("merges equal live keys, isolates colliding requests and snapshots each invocation", async () => {
  const { runtime, contractRef, credentialRef } = await boot(ANSWER);
  const key = "甲".repeat(12_000) + "@2";
  const request = { ...wire, contractRef, credentialRef, input: { text: "original" }, idempotencyKey: key };
  const first = runtime.runFunction(request);
  const second = runtime.runFunction(request);
  request.input.text = "changed";
  const third = failure(() => runtime.runFunction(request));
  runtime.functions.attach(contractRef, {
    validateInput: () => ({ ok: true }),
    validateOutput: () => ({ ok: false, why: "new definition" }),
  });
  expect((await third).code).toBe("FUNCTION_IDEMPOTENCY_CONFLICT");
  const [one, two] = await Promise.all([first, second]);
  expect(one.replayed).toBe(false);
  expect(two).toEqual({ ...one, replayed: true });
  expect(two.output).not.toBe(one.output);
  await expect(runtime.replayFunction(key, contractRef)).rejects.toMatchObject({ code: "FUNCTION_OUTPUT_INVALID" });
  await runtime.shutdown();
  const next = await boot(ANSWER);
  expect(await next.runtime.replayFunction(key, next.contractRef)).toEqual(two);
  await expect(next.runtime.runFunction({ ...request, credentialRef: next.credentialRef })).rejects.toMatchObject({ code: "FUNCTION_IDEMPOTENCY_CONFLICT" });
  await next.runtime.shutdown();
});

it("reads back the committed encrypted result if its acknowledgement was lost", async () => {
  const storage = createNodeHost({ storageRoot: store }).storage;
  const commit = storage.commit.bind(storage);
  let writes = 0;
  storage.commit = async (input) => {
    const row = await commit(input);
    if (input.kind.endsWith("function-attempt")) {
      writes++;
      throw new Error("commit reply lost");
    }
    return row;
  };
  const { runtime, contractRef, credentialRef } = await boot(ANSWER, true, undefined, storage);
  const request = { ...wire, contractRef, credentialRef, input: { text: "original" }, idempotencyKey: "saved" };
  const receipt = await runtime.runFunction(request);
  expect(receipt.output).toEqual({ title: "ok" });
  expect(await runtime.runFunction(request)).toEqual({ ...receipt, replayed: true });
  expect(writes).toBe(1);
  await runtime.shutdown();
});

it("snapshots unkeyed requests and never touches result storage for them", async () => {
  const storage = createNodeHost({ storageRoot: store }).storage;
  const get = storage.get.bind(storage);
  let reads = 0;
  storage.get = async input => {
    if (input.kind.endsWith("function-attempt")) reads++;
    return get(input);
  };
  const { runtime, contractRef, credentialRef } = await boot(ANSWER, true, undefined, storage);
  runtime.functions.attach(contractRef, {
    validateInput: () => ({ ok: true }),
    validateOutput: (_, input) => (input as { text: string }).text === "initial" ? { ok: true } : { ok: false, why: "input changed" },
  });
  const submitted = { ...wire, contractRef, credentialRef, input: { text: "initial" } };
  const work = runtime.runFunction(submitted);
  submitted.input.text = "later";
  submitted.contractRef = runtime.functions.register({ id: "another", label: "Another" }).ref;
  expect(await work).toMatchObject({ contractRef, output: { title: "ok" } });
  expect(reads).toBe(0);
  await runtime.shutdown();
});

it("rejects non-string keys before the prompt, model request or write", async () => {
  const { runtime, contractRef, credentialRef } = await boot(ANSWER);
  let prompts = 0;
  const request = { ...wire, contractRef, credentialRef, input: { text: "early" }, prompt: () => { prompts++; return "test"; } };
  await expect(runtime.runFunction({ ...request, idempotencyKey: null as never })).rejects.toMatchObject({ code: "FUNCTION_INPUT_INVALID" });
  await expect(runtime.replayFunction(1 as never)).rejects.toMatchObject({ code: "FUNCTION_INPUT_INVALID" });
  expect(prompts).toBe(0);
  expect((await hostRows(runtime).list({ kind: "function-attempt" })).records).toHaveLength(0);
  await runtime.shutdown();
});

it("rejects late and post-shutdown reads on a saved replay handle", async () => {
  const storage = createNodeHost({ storageRoot: store }).storage;
  const { runtime, contractRef, credentialRef } = await boot(ANSWER, true, undefined, storage);
  await runtime.runFunction({ ...wire, contractRef, credentialRef, input: { text: "one" }, idempotencyKey: "saved" });
  const read = storage.readSecure.bind(storage);
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  let reads = 0;
  storage.readSecure = async input => {
    const bytes = await read(input);
    if (input.kind.endsWith("function-attempt")) { reads++; entered.resolve(); await release.promise; }
    return bytes;
  };
  const replay = runtime.replayFunction;
  const late = replay("saved");
  await entered.promise;
  await runtime.shutdown();
  release.resolve();
  await expect(late).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
  await expect(replay("saved")).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
  expect(reads).toBe(1);
});

it("rejects keyed values that cannot round trip, without limiting custom unkeyed prompts", async () => {
  const { runtime, contractRef, credentialRef } = await boot(ANSWER);
  let prompts = 0;
  const request = { ...wire, contractRef, credentialRef, prompt: () => { prompts++; return "prompt"; } };
  for (const value of [new Map([["one", "value"]]), new Date(0), [undefined], Number.NaN]) {
    await expect(runtime.runFunction({ ...request, input: { text: "x", value }, idempotencyKey: "shared" }))
      .rejects.toMatchObject({ code: "FUNCTION_INPUT_INVALID" });
  }
  expect(prompts).toBe(0);
  expect((await runtime.runFunction({ ...request, input: { text: "x", value: new Map() } })).output).toEqual({ title: "ok" });
  expect(prompts).toBe(1);
  await runtime.shutdown();
});
