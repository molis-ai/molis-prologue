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
  const contract = runtime.functions.register({ id: "rewrite", label: "Rewrite a line" });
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

  it("同一 id 原地更新，校验器和引用不变，另一 id 独立登记", async () => {
    const { runtime, contract, wire } = await harness();
    const again = runtime.functions.register({ id: "rewrite", label: "again" });
    expect(again.ref).toEqual(contract.ref);
    expect(again.label).toBe("again");
    expect(again.attached).toBe(true);
    expect(runtime.functions.list().filter((one) => one.id === "rewrite")).toHaveLength(1);
    const receipt = await runtime.runFunction({ contractRef: again.ref, input: { text: "hello" }, ...wire });
    expect(receipt.output).toEqual({ title: "ok" });
    // 另一约定没有挂载校验器。
    const v2 = runtime.functions.register({ id: "rewrite@second", label: "v2" });
    expect(v2.attached).toBe(false);
    await runtime.shutdown();
  });

  it("热重载换了校验器：缓存的结果要过新校验，过不了就回放失败、同键真跑一次", async () => {
    const { runtime, contract, wire } = await harness();
    const first = await runtime.runFunction({ contractRef: contract.ref, input: { text: "hello" }, idempotencyKey: "hot", ...wire });
    expect(first.replayed).toBe(false);
    const stricter = {
      validateInput: validators.validateInput,
      validateOutput: (output: unknown): ValidationResult =>
        (output as { title?: unknown }).title === "fresh" ? { ok: true } : { ok: false, why: "title must be fresh" },
    };
    runtime.functions.register({ id: "rewrite", label: "stricter", validators: stricter });
    expect((await failure(() => runtime.replayFunction("hot"))).code).toBe("FUNCTION_OUTPUT_INVALID");
    // 同键再跑：不回放那份过不了新校验的旧结果，而是真跑（脚本仍回 ok，于是这一次按新校验失败）。
    const again = await failure(() =>
      runtime.runFunction({ contractRef: contract.ref, input: { text: "hello" }, idempotencyKey: "hot", ...wire }),
    );
    expect(again.code).toBe("FUNCTION_OUTPUT_INVALID");
    expect(again.message).toContain("does not satisfy the contract");
    await runtime.shutdown();
  });

  it("同键跨约定独立执行和精确回放，同一约定换内容冲突", async () => {
    const { runtime, contract, wire } = await harness();
    const v1 = await runtime.runFunction({ contractRef: contract.ref, input: { text: "hello" }, idempotencyKey: "ver", ...wire });
    const v2 = runtime.functions.register({ id: "rewrite@second", label: "v2", validators });
    const fresh = await runtime.runFunction({ contractRef: v2.ref, input: { text: "hello" }, idempotencyKey: "ver", ...wire });
    expect(fresh.replayed).toBe(false);
    expect(fresh.contractRef.id).toBe("rewrite@second");
    expect(fresh.runRef.id).not.toBe(v1.runRef.id);
    expect((await runtime.replayFunction("ver", v2.ref)).runRef).toEqual(fresh.runRef);
    expect((await runtime.replayFunction("ver", contract.ref)).runRef).toEqual(v1.runRef);
    expect((await failure(() =>
      runtime.runFunction({ contractRef: v2.ref, input: { text: "other" }, idempotencyKey: "ver", ...wire }),
    )).code).toBe("FUNCTION_IDEMPOTENCY_CONFLICT");
    await runtime.shutdown();
  });

  it("登记时带上不完整的校验器当场失败", async () => {
    const { runtime } = await harness({ attach: false });
    expect(() => runtime.functions.register({ id: "half", label: "half",
      validators: { validateInput: validators.validateInput } as never })).toThrow(/validateInput and validateOutput/);
    await runtime.shutdown();
  });

  it("登记时带上校验器就一步可跑", async () => {
    const { runtime, wire } = await harness({ attach: false });
    const inline = runtime.functions.register({ id: "inline", label: "Inline", validators });
    expect(inline.attached).toBe(true);
    const receipt = await runtime.runFunction({ contractRef: inline.ref, input: { text: "hello" }, ...wire });
    expect(receipt.output).toEqual({ title: "ok" });
    expect(receipt.idempotencyKey).toBeUndefined();
    await runtime.shutdown();
  });

  it("不装 typedFunction 时入口明确不可用，且外部副作用为零", async () => {
    const runtime = await createRuntime({ app: APP, host: createMemoryHost(), preset: "model-only" });
    let code: string | undefined;
    try {
      runtime.functions.register({ id: "x", label: "x" });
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
    expect(receipt.contractRef).toEqual(contract.ref);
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
    const contract = runtime.functions.register({ id: "rewrite", label: "l" });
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
    const contract = runtime.functions.register({ id: "r", label: "l" });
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

  it("不带键就是普通调用：每次都真跑，不进缓存", async () => {
    const { runtime, contract, wire } = await harness();
    const first = await runtime.runFunction({ contractRef: contract.ref, input: { text: "hello" }, ...wire });
    const second = await runtime.runFunction({ contractRef: contract.ref, input: { text: "hello" }, ...wire });
    expect(first.replayed).toBe(false);
    expect(second.replayed).toBe(false);
    expect(second.runRef.id).not.toBe(first.runRef.id);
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

it("输入校验、提示和输出校验修改副本不会改变同键结果及回放", async () => {
  const { runtime, contract, wire } = await harness({ attach: false });
  const seen: string[][] = [];
  runtime.functions.attach(contract.ref, {
    validateInput(value) {
      (value as string[]).push("validator");
      return { ok: true };
    },
    validateOutput(output, input) {
      seen.push([...(input as string[])]);
      Object.assign(output as object, { title: "changed" });
      return { ok: true };
    },
  });
  const request = { ...wire, contractRef: contract.ref, input: ["b", "a"], idempotencyKey: "stable",
    prompt(input: unknown) { return (input as string[]).sort().join(","); } };
  try {
    const first = await runtime.runFunction(request);
    const second = await runtime.runFunction(request);
    const replay = await runtime.replayFunction("stable", contract.ref);
    expect(request.input).toEqual(["b", "a"]);
    expect(first.output).toEqual({ title: "ok" });
    for (const result of [second, replay]) {
      expect(result).toMatchObject({ output: { title: "ok" }, runRef: first.runRef, replayed: true });
    }
    expect(seen).toEqual([["b", "a"], ["b", "a"], ["b", "a"]]);
  } finally { await runtime.shutdown(); }
});
