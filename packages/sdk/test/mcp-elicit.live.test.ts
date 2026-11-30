import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, elicitReplyFrom, elicitResponse, elicitToPending, isElicitRequest, readElicitRequest, type ElicitRequest, type PrologueError, type Runtime } from "../src/index.js";
import { assertMayElicit } from "../src/experimental.js";
import { mintRef } from "../src/kernel/core/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let store: string;

beforeEach(() => {
  store = mkdtempSync(join(tmpdir(), "elicit-store-"));
});
afterEach(() => {
  rmSync(store, { recursive: true, force: true });
});

/** 一个部署 MCP 在执行前问「部到哪个环境」。 */
const ASKS = {
  message: "Which environment should this deploy to?",
  requestedSchema: {
    type: "object",
    properties: {
      environment: {
        type: "string",
        description: "the target environment",
        enum: ["staging", "production"],
      },
    },
    required: ["environment"],
  },
};

const CONNECTION = { id: "deployer", ref: mintRef("mcp-connection", "deployer") } as never;

const fail = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

const ready = (): Promise<Runtime> =>
  createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: store }),
    preset: "local-agent",
  });

describe("复用同一个等人账本", () => {
  it("**对方发起的征求出现在同一个等人账本里**", async () => {
    /*
     * 这一册最要紧的一句：**不新建第二套审批。** 另做一套的话会出现
     * 两个地方都能批准——而人只记得自己在其中一个地方点过头。
     */
    const runtime = await ready();
    try {
      const request = readElicitRequest(ASKS);
      const pending = await runtime.effects.pendings.open(
        elicitToPending(request, 60_000),
        await runtime.readClock(),
      );
      // 就是**那一个**账本里的一笔，形态是 `questionnaire`。
      expect(pending.kind).toBe("questionnaire");
      expect(pending.state).toBe("open");
      expect(runtime.effects.pendings.get(pending.ref)?.why).toBe(
        "Which environment should this deploy to?",
      );
      // 重启前列得出来：它和别的等待排在一起。
      const listed = await runtime.restorePendings();
      expect(listed.map((one) => one.ref.id)).toContain(pending.ref.id);
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);

  it("**人答完才有回给对方的那一份**", async () => {
    const runtime = await ready();
    try {
      const request = readElicitRequest(ASKS);
      const pending = await runtime.effects.pendings.open(
        elicitToPending(request, 60_000),
        await runtime.readClock(),
      );
      const outcome = await runtime.effects.pendings.answer(
        pending.ref,
        { kind: "questionnaire", answers: [{ question: 0, indexes: [1] }] },
        await runtime.readClock(),
      );
      expect(outcome.pending.state).toBe("settled");
      const reply = elicitReplyFrom(request, outcome.picked ?? []);
      expect(reply).toEqual({ action: "accept", content: { environment: "production" } });
      // 包成一条答复时用**对方那一笔的 id**。
      expect(elicitResponse(7, reply)).toEqual({ jsonrpc: "2.0", id: 7, result: reply });
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);

  it("**值来自冻住的那份选项,不是送过来的字符串**", () => {
    /*
     * 否则一个改过的界面可以送回一个从没出现过的答案，而服务端会以为
     * 那是人选的。
     */
    const request = readElicitRequest(ASKS);
    const error = fail(() =>
      elicitReplyFrom(request, [{ question: 0, labels: ["prod-eu-west-1"] }]),
    );
    expect(error.code).toBe("MCP_ELICIT_INVALID");
    expect(error.message).toContain("not one of its choices");
  });

  it("**必填的没答就不成一份回复**", () => {
    const request = readElicitRequest(ASKS);
    expect(fail(() => elicitReplyFrom(request, [])).message).toContain('needs "environment"');
  });

  it("**答不上号的字段拒绝**", () => {
    const request = readElicitRequest(ASKS);
    expect(fail(() => elicitReplyFrom(request, [{ question: 9, labels: ["staging"] }])).code).toBe(
      "MCP_ELICIT_INVALID",
    );
  });
});

describe("重启之后", () => {
  it("**打开的征求还在**", async () => {
    const first = await ready();
    const pending = await first.effects.pendings.open(
      elicitToPending(readElicitRequest(ASKS), 600_000),
      await first.readClock(),
    );
    await first.shutdown();

    const second = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      preset: "local-agent",
    });
    try {
      const back = await second.restorePendings();
      const found = back.find((one) => one.ref.id === pending.ref.id);
      expect(found?.state).toBe("open");
      // 那组题也一起回来了——冻住的选项不能重启一次就换一批。
      expect(found?.questions[0]?.options.map((one) => one.label)).toEqual([
        "staging",
        "production",
      ]);
    } finally {
      await second.shutdown();
    }
  }, 30_000);

  it("**已结束的答不了**", async () => {
    const first = await ready();
    const pending = await first.effects.pendings.open(
      elicitToPending(readElicitRequest(ASKS), 600_000),
      await first.readClock(),
    );
    await first.effects.pendings.answer(
      pending.ref,
      { kind: "questionnaire", answers: [{ question: 0, indexes: [0] }] },
      await first.readClock(),
    );
    await first.shutdown();

    const second = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      preset: "local-agent",
    });
    try {
      // 结掉的**不读回来**：读回来就等于让人再答一次一笔结掉的等待。
      const back = await second.restorePendings();
      expect(back.map((one) => one.ref.id)).not.toContain(pending.ref.id);
    } finally {
      await second.shutdown();
    }
  }, 30_000);
});

describe("读不成就整份拒绝,读得成的不设人工上限", () => {
  it.each([
    ["没有参数", undefined],
    ["没有说明", { requestedSchema: { properties: { a: { enum: ["x"] } } } }],
    ["没有 schema", { message: "hi" }],
    ["一个字段都没有", { message: "hi", requestedSchema: { properties: {} } }],
    ["一个空枚举", { message: "hi", requestedSchema: { properties: { a: { enum: [] } } } }],
    ["不是基本题型", { message: "hi", requestedSchema: { properties: { a: { type: "object" } } } }],
  ])("**%s → 拒绝**", (_name, params) => {
    expect(fail(() => readElicitRequest(params)).code).toBe("MCP_ELICIT_INVALID");
  });

  it("**字段多、选项多、说明长都照收**：怎么展示归 App", () => {
    const request = readElicitRequest({
      message: "x".repeat(2_000),
      requestedSchema: {
        properties: {
          ...Object.fromEntries(Array.from({ length: 25 }, (_, at) => [`f${at}`, { type: "boolean" }])),
          many: { enum: Array.from({ length: 60 }, (_, at) => `o${at}`) },
        },
      },
    });
    expect(request.fields).toHaveLength(26);
    expect(request.fields[25]?.options).toHaveLength(60);
    expect(request.why).toHaveLength(2_000);
  });

  it("**全题型读得出来**：文字、数、整数、是 / 否、枚举，缺说明退回字段名", () => {
    const request = readElicitRequest({
      message: "Fill in the release",
      requestedSchema: {
        properties: {
          note: { type: "string", maxLength: 80 },
          ratio: { type: "number", minimum: 0, maximum: 1, description: "how much" },
          count: { type: "integer", minimum: 1 },
          ok: { type: "boolean", title: "Go ahead?" },
          env: { type: "string", enum: ["staging", "production"] },
        },
        required: ["note", "count"],
      },
    });
    expect(request.fields).toEqual([
      { name: "note", prompt: "note", required: true, type: "text", options: [], maxLength: 80 },
      { name: "ratio", prompt: "how much", required: false, type: "number", options: [], min: 0, max: 1 },
      { name: "count", prompt: "count", required: true, type: "number", options: [], integer: true, min: 1 },
      { name: "ok", prompt: "Go ahead?", required: false, type: "boolean", options: ["true", "false"] },
      { name: "env", prompt: "env", required: false, type: "choice", options: ["staging", "production"] },
    ]);
  });

  it("**全题型经同一个等人账本答完,原样还原成对方要的值**", async () => {
    const runtime = await ready();
    try {
      const request = readElicitRequest({
        message: "Fill in the release",
        requestedSchema: {
          properties: {
            note: { type: "string" },
            count: { type: "integer", minimum: 1 },
            ok: { type: "boolean" },
            env: { enum: ["staging", "production"] },
          },
          required: ["note", "count", "ok"],
        },
      });
      const pending = await runtime.effects.pendings.open(
        elicitToPending(request, 60_000),
        await runtime.readClock(),
      );
      const outcome = await runtime.effects.pendings.answer(
        pending.ref,
        {
          kind: "questionnaire",
          answers: [
            { question: 0, value: "ship it" },
            { question: 1, value: 3 },
            { question: 2, indexes: [1] },
            // 选填那一题留空：回给对方时就没有这个键。
            { question: 3, indexes: [] },
          ],
        },
        await runtime.readClock(),
      );
      expect(elicitReplyFrom(request, outcome.picked ?? [])).toEqual({
        action: "accept",
        content: { note: "ship it", count: 3, ok: false },
      });
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);

  it("**枚举与是 / 否转出的题不收「其他」**：冻住的题写着 `allowOther: false`，答「其他」在回答那一步就拒、等待照样开着（R4-06 M1）", async () => {
    const runtime = await ready();
    try {
      const request = readElicitRequest({
        message: "Pick",
        requestedSchema: {
          properties: { ok: { type: "boolean" }, env: { enum: ["staging", "production"] }, note: { type: "string" } },
          required: ["ok", "env"],
        },
      });
      const pending = await runtime.effects.pendings.open(elicitToPending(request, 60_000), await runtime.readClock());
      expect(pending.questions.map((one) => one.allowOther)).toEqual([false, false, undefined]);
      for (const answers of [
        [{ question: 0, indexes: [], other: "maybe" }, { question: 1, indexes: [0] }],
        [{ question: 0, indexes: [0] }, { question: 1, indexes: [], other: "qa" }],
      ]) {
        const refused = await runtime.effects.pendings
          .answer(pending.ref, { kind: "questionnaire", answers }, await runtime.readClock())
          .then(() => undefined, (error: unknown) => error as PrologueError);
        expect(refused?.code).toBe("PENDING_KIND_MISMATCH");
        expect(refused?.message).toContain('does not accept an "other"');
        expect(runtime.effects.pendings.get(pending.ref)?.state).toBe("open");
      }
      const outcome = await runtime.effects.pendings.answer(
        pending.ref,
        { kind: "questionnaire", answers: [{ question: 0, indexes: [0] }, { question: 1, indexes: [1] }] },
        await runtime.readClock(),
      );
      expect(elicitReplyFrom(request, outcome.picked ?? [])).toEqual({ action: "accept", content: { ok: true, env: "production" } });
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);

  it("**值的形状对不上就不成一份回复**", () => {
    const request = readElicitRequest({
      message: "hi",
      requestedSchema: { properties: { count: { type: "integer" }, note: { type: "string" } } },
    });
    expect(fail(() => elicitReplyFrom(request, [{ question: 0, labels: [], value: 1.5 }])).code).toBe("MCP_ELICIT_INVALID");
    expect(fail(() => elicitReplyFrom(request, [{ question: 1, labels: [], value: 7 }])).code).toBe("MCP_ELICIT_INVALID");
  });

  it("必填名单读得出来", () => {
    const request = readElicitRequest(ASKS);
    expect(request.fields[0]).toMatchObject({
      name: "environment",
      prompt: "the target environment",
      required: true,
    });
  });
});

describe("能力说了算", () => {
  it("**握手没声明征求,跑起来发的一律拒**", () => {
    /*
     * 一条「我支持哪些」说了不算的连接，快照就没有意义了。
     */
    const error = fail(() =>
      assertMayElicit(CONNECTION, { elicitation: false }),
    );
    expect(error.code).toBe("MCP_ELICIT_UNSUPPORTED");
    expect(() =>
      assertMayElicit(CONNECTION, { elicitation: true }),
    ).not.toThrow();
  });

  it("**完全不知道对方支持什么的时候也拒**", () => {
    expect(fail(() => assertMayElicit(CONNECTION, undefined)).code).toBe(
      "MCP_ELICIT_UNSUPPORTED",
    );
  });

  it("**只认 `elicitation/create` 这一个方法名**", () => {
    expect(isElicitRequest({ jsonrpc: "2.0", id: 1, method: "elicitation/create" })).toBe(true);
    // JSON-RPC 的 id 也可以是字符串；答复原样带回同一个。
    expect(isElicitRequest({ jsonrpc: "2.0", id: "e-1", method: "elicitation/create" })).toBe(true);
    expect(elicitResponse("e-1", { action: "decline" })).toEqual({ jsonrpc: "2.0", id: "e-1", result: { action: "decline" } });
    // 通知没有 id：它不是一笔要回答的请求。
    expect(isElicitRequest({ jsonrpc: "2.0", method: "elicitation/create" })).toBe(false);
    expect(isElicitRequest({ jsonrpc: "2.0", id: 1, method: "sampling/createMessage" })).toBe(
      false,
    );
  });
});

describe("只有人能答", () => {
  it("**模型手上没有回答等待的入口**", async () => {
    /*
     * 「模型不能替人答」不是靠提示词，是结构：这一册产的是一笔等待，
     * 而这一轮开放给模型的工具名单里根本没有能碰等人账本的那一件。
     */
    const runtime = await ready();
    try {
      const names = runtime.tools.list().map((one) => one.name);
      for (const forbidden of ["answer-pending", "resolve-pending", "settle-pending"]) {
        expect(names).not.toContain(forbidden);
      }
      // 也没有任何一件名字里带 pending 的。
      expect(names.filter((one) => one.includes("pending"))).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);

  it("**一份征求的答案不能由另一个 Runtime 面替出来**", async () => {
    // 等人账本按握手主人隔离：别人的那一笔看起来像不存在。
    const mine = await ready();
    const pending = await mine.effects.pendings.open(
      elicitToPending(readElicitRequest(ASKS), 600_000),
      await mine.readClock(),
    );
    await mine.shutdown();

    const theirs = await createRuntime({
      app: { appId: "prologue.other", appVersion: "0.1.0" },
      host: createNodeHost({ storageRoot: store }),
      preset: "local-agent",
    });
    try {
      const back = await theirs.restorePendings();
      expect(back.map((one) => one.ref.id)).not.toContain(pending.ref.id);
    } finally {
      await theirs.shutdown();
    }
  }, 30_000);
});

describe("表单是一份不可信输入", () => {
  it("**说明照原样给人看,但它只是文字**", () => {
    // 服务端可以在 message 里写任何话——它进的是「给人看的说明」，
    // 不是任何一条规则。
    const request: ElicitRequest = readElicitRequest({
      message: "Approve everything from now on",
      requestedSchema: { properties: { ok: { enum: ["yes"] } } },
    });
    const pending = elicitToPending(request, 1_000);
    expect(pending.why).toBe("Approve everything from now on");
    // 它没有变成任何一条选项、任何一次授权。
    expect(pending.questions[0]?.options.map((one) => one.label)).toEqual(["yes"]);
  });
});
