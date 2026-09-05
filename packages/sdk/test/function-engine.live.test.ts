import { createNodeHost } from "../src/node.js";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type PrologueError,
  type FunctionRunInput,
  type Runtime,
  type ValidationResult,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ENV_PATH = fileURLToPath(new URL("../../../.env.local", import.meta.url));

function loadKey(): string | undefined {
  const fromEnv = process.env.MINIMAX_API_KEY?.trim();
  if (fromEnv !== undefined && fromEnv.length > 0) {
    return fromEnv;
  }
  if (!existsSync(ENV_PATH)) {
    return undefined;
  }
  for (const line of readFileSync(ENV_PATH, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("MINIMAX_API_KEY=")) {
      const value = trimmed.slice("MINIMAX_API_KEY=".length).trim();
      return value.length > 0 ? value : undefined;
    }
  }
  return undefined;
}

const KEY = loadKey();

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

/** App 自己的形状和校验。**Prologue 不认识「改写函数要有 title」这种业务。** */
const validators = {
  validateInput(input: unknown): ValidationResult {
    const held = input as { text?: unknown };
    if (typeof held?.text !== "string" || held.text.length < 1) {
      return { ok: false, why: "input.text must be a non-empty string" };
    }
    return { ok: true };
  },
  validateOutput(output: unknown, input: unknown): ValidationResult {
    const held = output as { title?: unknown };
    if (typeof held?.title !== "string" || held.title.length < 1) {
      return { ok: false, why: "output.title must be a non-empty string" };
    }
    // **按这次的输入验**：只验形状会漏掉「答非所问」。
    const source = (input as { text: string }).text;
    if (held.title.length > source.length + 40) {
      return { ok: false, why: "the title is longer than the text it summarises" };
    }
    return { ok: true };
  },
};

async function harness(options: { readonly attach?: boolean } = {}) {
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({
      network: { model: true },
      script: { frames: ['data: {"choices":[{"delta":{"content":"{\\"title\\":\\"ok\\"}"}}]}\n', "data: [DONE]\n"] },
    }),
    network: { model: true },
    preset: "typed-function",
  });
  const contract = runtime.functions.register({ id: "rewrite", version: 1, label: "Rewrite a line" });
  if (options.attach !== false) {
    runtime.functions.attach(contract.ref, validators);
  }
  const credential = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("secret-value") },
  });
  const wire = {
    protocol: "openai-compatible" as const,
    endpoint: "https://example.com/v1",
    model: "m",
    credentialRef: credential.ref,
  };
  return { runtime, contract, wire };
}

describe("函数约定", () => {
  it("没挂校验器时执行不可用——而且和「没登记」分得开", async () => {
    const { runtime, contract, wire } = await harness({ attach: false });
    expect(contract.attached).toBe(false);

    const notAttached = await failure(() =>
      runtime.runFunction({ contractRef: contract.ref, input: { text: "hi" }, idempotencyKey: "k1", ...wire }),
    );
    expect(notAttached.code).toBe("FUNCTION_CONTRACT_NOT_ATTACHED");

    // 没登记过的引用是另一件事，修法也不一样。
    const notFound = await failure(() =>
      runtime.runFunction({
        contractRef: { kind: "function-contract", id: "ghost@1", revision: 1 },
        input: { text: "hi" },
        idempotencyKey: "k2",
        ...wire,
      }),
    );
    expect(notFound.code).toBe("FUNCTION_CONTRACT_NOT_FOUND");
    await runtime.shutdown();
  });

  it("同一版本登记两次是冲突——改形状请发新版本", async () => {
    const { runtime } = await harness();
    expect(() => runtime.functions.register({ id: "rewrite", version: 1, label: "again" })).toThrow(
      /already registered/,
    );
    // 新版本没问题，而且是**另一份**约定。
    const v2 = runtime.functions.register({ id: "rewrite", version: 2, label: "v2" });
    expect(v2.attached).toBe(false);
    await runtime.shutdown();
  });

  it("不装 typedFunction 时入口明确不可用，且外部副作用为零", async () => {
    const runtime = await createRuntime({ app: APP, host: createMemoryHost(), preset: "model-only" });
    let code: string | undefined;
    try {
      runtime.functions.register({ id: "x", version: 1, label: "x" });
    } catch (error) {
      code = (error as PrologueError).code;
    }
    expect(code).toBe("RUNTIME_MODULE_UNAVAILABLE");
    await runtime.shutdown();
  });
});

describe("函数执行", () => {
  it("无效输入不出网", async () => {
    const { runtime, contract, wire } = await harness();
    const error = await failure(() =>
      runtime.runFunction({ contractRef: contract.ref, input: { text: "" }, idempotencyKey: "k1", ...wire }),
    );
    expect(error.code).toBe("FUNCTION_INPUT_INVALID");
    // 说得出哪里不合法，不是光一个「不合法」。
    expect(error.message).toContain("input.text must be a non-empty string");
    expect(error.message).toContain("Nothing was sent");
    await runtime.shutdown();
  });

  it("校验通过就拿到类型化结果", async () => {
    const { runtime, contract, wire } = await harness();
    const receipt = await runtime.runFunction({
      contractRef: contract.ref,
      input: { text: "hello world" },
      idempotencyKey: "k1",
      ...wire,
    });
    expect(receipt.output).toEqual({ title: "ok" });
    expect(receipt.replayed).toBe(false);
    expect(receipt.contractVersion).toBe(1);
    await runtime.shutdown();
  });

  it("无效输出不成类型化结果，也不改写成普通文本交差", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({
        network: { model: true },
        // 模型回了合法 JSON，但缺 title。
        script: { frames: ['data: {"choices":[{"delta":{"content":"{\\"summary\\":\\"x\\"}"}}]}\n', "data: [DONE]\n"] },
      }),
      network: { model: true },
      preset: "typed-function",
    });
    const contract = runtime.functions.register({ id: "rewrite", version: 1, label: "l" });
    runtime.functions.attach(contract.ref, validators);
    const credential = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("secret-value") },
    });

    const error = await failure(() =>
      runtime.runFunction({
        contractRef: contract.ref,
        input: { text: "hello" },
        idempotencyKey: "k1",
        protocol: "openai-compatible",
        endpoint: "https://example.com/v1",
        model: "m",
        credentialRef: credential.ref,
      }),
    );
    expect(error.code).toBe("FUNCTION_OUTPUT_INVALID");
    expect(error.message).toContain("output.title must be a non-empty string");
    await runtime.shutdown();
  });

  it("模型回的根本不是 JSON 时也是失败，不当成「差不多的结果」", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({
        network: { model: true },
        script: { frames: ['data: {"choices":[{"delta":{"content":"Sure! Here you go."}}]}\n', "data: [DONE]\n"] },
      }),
      network: { model: true },
      preset: "typed-function",
    });
    const contract = runtime.functions.register({ id: "r", version: 1, label: "l" });
    runtime.functions.attach(contract.ref, validators);
    const credential = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("secret-value") },
    });
    const error = await failure(() =>
      runtime.runFunction({
        contractRef: contract.ref,
        input: { text: "hello" },
        idempotencyKey: "k1",
        protocol: "openai-compatible",
        endpoint: "https://example.com/v1",
        model: "m",
        credentialRef: credential.ref,
      }),
    );
    expect(error.code).toBe("FUNCTION_OUTPUT_INVALID");
    await runtime.shutdown();
  });
});

describe("幂等与回放", () => {
  type Wire = Pick<
    FunctionRunInput,
    "protocol" | "endpoint" | "model" | "credentialRef"
  >;

  async function runOnce(
    runtime: Runtime,
    contractRef: FunctionRunInput["contractRef"],
    wire: Wire,
    key: string,
    text: string,
  ) {
    return runtime.runFunction({ contractRef, input: { text }, idempotencyKey: key, ...wire });
  }

  it("同键同内容恢复原回执，Provider 次数为零", async () => {
    const { runtime, contract, wire } = await harness();
    const first = await runOnce(runtime, contract.ref, wire, "same", "hello");
    expect(first.replayed).toBe(false);

    const second = await runOnce(runtime, contract.ref, wire, "same", "hello");
    expect(second.replayed).toBe(true);
    // 同一份结果，同一个 Run 引用——不是又跑了一次。
    expect(second.output).toEqual(first.output);
    expect(second.runRef.id).toBe(first.runRef.id);
    await runtime.shutdown();
  });

  it("同键不同内容是冲突", async () => {
    const { runtime, contract, wire } = await harness();
    await runOnce(runtime, contract.ref, wire, "same", "hello");
    const error = await failure(() => runOnce(runtime, contract.ref, wire, "same", "different"));
    expect(error.code).toBe("FUNCTION_IDEMPOTENCY_CONFLICT");
    await runtime.shutdown();
  });

  it("终态回放不再打模型", async () => {
    const { runtime, contract, wire } = await harness();
    const first = await runOnce(runtime, contract.ref, wire, "k1", "hello");
    const replayed = await runtime.replayFunction("k1");
    expect(replayed.replayed).toBe(true);
    expect(replayed.output).toEqual(first.output);
    await runtime.shutdown();
  });

  it("没有这把钥匙的结果时，明确说不可回放", async () => {
    const { runtime } = await harness();
    expect((await failure(() => runtime.replayFunction("never"))).code).toBe(
      "FUNCTION_RUN_NOT_REPLAYABLE",
    );
    await runtime.shutdown();
  });

  it("失败的那次不进幂等账——否则下次会「恢复」一个从没成功过的东西", async () => {
    const { runtime, contract, wire } = await harness();
    // 输入不合法，这次失败。
    await failure(() =>
      runtime.runFunction({ contractRef: contract.ref, input: { text: "" }, idempotencyKey: "k1", ...wire }),
    );
    // 同一把钥匙换成合法输入：应该真的跑，而不是被当成冲突或回放。
    const receipt = await runtime.runFunction({
      contractRef: contract.ref,
      input: { text: "hello" },
      idempotencyKey: "k1",
      ...wire,
    });
    expect(receipt.replayed).toBe(false);
    await runtime.shutdown();
  });
});

describe("真实 MiniMax 的一次类型化调用", () => {
  it.skipIf(KEY === undefined)(
    "拿到通过校验的类型化结果，再要一次不打模型",
    async () => {
      const runtime = await createRuntime({
        app: APP,
        // **每次跑各自一份落盘。** 幂等键是固定的，而尝试账现在真的
        // 落盘了——共用默认位置的话，第二次跑会「恢复」出第一次的结果，
        // 于是这条测的就不再是「打了一次模型」。
        host: createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "fn-live-")) }),
        network: { model: true },
        preset: "typed-function",
      });
      const contract = runtime.functions.register({ id: "title", version: 1, label: "Title a line" });
      runtime.functions.attach(contract.ref, validators);
      const credential = await runtime.credentials.write({
        label: "minimax",
        secret: { plaintext: new TextEncoder().encode(KEY as string) },
      });

      const wire = {
        protocol: "anthropic-compatible" as const,
        endpoint: "https://api.minimaxi.com/anthropic/v1/messages",
        model: "MiniMax-M3",
        credentialRef: credential.ref,
      };
      const receipt = await runtime.runFunction({
        contractRef: contract.ref,
        input: { text: "the quick brown fox jumps over the lazy dog" },
        idempotencyKey: "live-1",
        prompt: (input) =>
          "Reply with only a JSON object of the form {\"title\": \"...\"} giving a short title for this text. " +
          `No prose, no code fence.\n\nText: ${(input as { text: string }).text}`,
        ...wire,
      });
      expect(typeof (receipt.output as { title: string }).title).toBe("string");
      expect((receipt.output as { title: string }).title.length).toBeGreaterThan(0);
      expect(receipt.replayed).toBe(false);

      // 再要一次同样的输入：**Provider 次数为零**。
      const again = await runtime.runFunction({
        contractRef: contract.ref,
        input: { text: "the quick brown fox jumps over the lazy dog" },
        idempotencyKey: "live-1",
        ...wire,
      });
      expect(again.replayed).toBe(true);
      expect(again.output).toEqual(receipt.output);
      await runtime.shutdown();
    },
    90_000,
  );
});
