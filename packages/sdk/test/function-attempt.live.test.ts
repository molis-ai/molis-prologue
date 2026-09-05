import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { createRuntime, type PrologueError, type Runtime } from "../src/index.js";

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

/** 一个进程内会挂掉的调用：用来造「派出了但没回执」。 */
async function boot(script: unknown): Promise<{
  runtime: Runtime;
  contractRef: Awaited<ReturnType<Runtime["functions"]["register"]>>["ref"];
  credentialRef: Awaited<ReturnType<Runtime["credentials"]["write"]>>["ref"];
}> {
  const runtime = await createRuntime({
    app: APP,
    // 落盘走真实 Host（尝试账要跨重启），模型走脚本。
    host: {
      ...createMemoryHost({ script: script as never, files: {} }),
      storage: createNodeHost({ storageRoot: store }).storage,
    } as never,
    preset: "typed-function",
    network: { model: true },
  });
  const contract = runtime.functions.register({
    id: "titler",
    version: 1,
    label: "Title a line of text",
  });
  runtime.functions.attach(contract.ref, {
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

describe("准备与崩溃恢复", () => {
  it("跑完之后**问得出走到哪一步了**", async () => {
    const { runtime, contractRef, credentialRef } = await boot(ANSWER);
    await runtime.runFunction({
      contractRef,
      idempotencyKey: "done-1",
      input: { text: "hello" },
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef,
    });
    const attempt = await runtime.inspectFunction("done-1");
    expect(attempt?.phase).toBe("settled");
    expect(attempt?.receipt?.output).toEqual({ title: "ok" });
  });

  it("没跑过的**查不到就是没准备过**", async () => {
    const { runtime } = await boot(ANSWER);
    expect(await runtime.inspectFunction("never")).toBeUndefined();
  });

  it("**派出了但没回执的，重启之后仍然是 `dispatched`**，不当成功", async () => {
    // 它可能已经花了钱、已经在对方那边留下了记录。
    const failing = { frames: [], fail: { code: "MODEL_HTTP_ERROR", message: "boom" } };
    const first = await boot(failing);
    await failure(() =>
      first.runtime.runFunction({
        contractRef: first.contractRef,
        idempotencyKey: "half-1",
        input: { text: "hello" },
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: first.credentialRef,
      }),
    );
    expect((await first.runtime.inspectFunction("half-1"))?.phase).toBe("dispatched");

    // 换一个 Runtime，同一个落盘位置——重启。
    const second = await boot(ANSWER);
    const after = await second.runtime.inspectFunction("half-1");
    expect(after?.phase).toBe("dispatched");
    // **不当成功**：回放拿不到结果。
    await failure(() => second.runtime.replayFunction("half-1"));
    // 也不许直接再发一次——那是把同一件事做两遍。
    const again = await failure(() =>
      second.runtime.runFunction({
        contractRef: second.contractRef,
        idempotencyKey: "half-1",
        input: { text: "hello" },
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: second.credentialRef,
      }),
    );
    expect(again.message).toContain("outcome is unknown");
  });

  it("成功那次**重启之后回放得到，且出网为零**", async () => {
    const first = await boot(ANSWER);
    await first.runtime.runFunction({
      contractRef: first.contractRef,
      idempotencyKey: "kept-1",
      input: { text: "hello" },
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: first.credentialRef,
    });

    const second = await boot({ frames: [], fail: { code: "MODEL_HTTP_ERROR", message: "never" } });
    const replayed = await second.runtime.replayFunction("kept-1");
    expect(replayed.replayed).toBe(true);
    expect(replayed.output).toEqual({ title: "ok" });
  });

  it("设了超时的，**截止在派出之前就定下来**", async () => {
    const { runtime, contractRef, credentialRef } = await boot(ANSWER);
    await runtime.runFunction({
      contractRef,
      idempotencyKey: "deadline-1",
      input: { text: "hello" },
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef,
      timeoutMs: 5_000,
    });
    const attempt = await runtime.inspectFunction("deadline-1");
    expect(attempt?.deadlineAtMs).toBeGreaterThan(0);
  });
});
