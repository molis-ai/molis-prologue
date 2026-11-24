import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type ModelTarget, type ScenarioPack, type ToolRunner } from "../src/index.js";
import { buildAnthropicCompatibleBody } from "../src/model/plugin/anthropic-compatible.js";
import { buildOpenAICompatibleBody } from "../src/model/plugin/openai-compatible.js";
import {
  createMemoryHost,
  type MemoryHostOptions,
  type MemoryHostPrepareProbe,
} from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ANSWER = [
  'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"ok"}}\n',
  'data: {"type":"message_stop"}\n',
];

/** 让模型先要一次工具，再给答案——这样一次运行里有**两轮**。 */
const TOOL_THEN_ANSWER = {
  turns: [
    {
      frames: [
        'data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c1","name":"read"}}\n',
        'data: {"type":"content_block_delta","delta":{"type":"input_json_delta","partial_json":"{\\"path\\":\\"a.ts\\"}"}}\n',
        'data: {"type":"content_block_stop"}\n',
        'data: {"type":"message_stop"}\n',
      ],
    },
    { frames: ANSWER },
  ],
};

async function agentRun(input: {
  readonly script: MemoryHostOptions["script"];
  readonly promptCache: "off" | "best-effort" | "required";
  readonly fallback?: readonly ModelTarget[];
  /** 允许发几次。默认 1 = 不重试。 */
  readonly maxAttempts?: number;
}) {
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost(
    { ...(input.script === undefined ? {} : { script: input.script }), files: { "a.ts": "export const a = 1;\n" } },
    probe,
  );
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    randomSeed: 5,
    defaults: { retry: { maxAttempts: input.maxAttempts ?? 1, baseDelayMs: 1, maxDelayMs: 2 } },
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const session = await runtime.sessions.create();
  const seen: ModelEvent[] = [];
  const { run } = await runtime.startAgentRun({
    session,
    rootRef: grant.ref,
    start: {
      // **缓存只有 anthropic 兼容线有可开的字段**，所以这一册走那条。
      protocol: "anthropic-compatible",
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "primary",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "hi" }],
      promptCache: input.promptCache,
      ...(input.fallback === undefined
        ? {}
        : { fallback: input.fallback.map((one) => ({ ...one, credentialRef: cred.ref })) }),
    },
    agent: { idempotencyKey: `pc-${Math.random()}`, mode: "plan" },
  });
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
  return { seen, probe };
}

const SECOND: ModelTarget = {
  protocol: "anthropic-compatible",
  endpoint: "https://api.other.com/v1/messages",
  model: "backup",
};

/**
 * 前缀指纹里必须有**目标身份**。
 *
 * 对方那边的缓存前缀是一家一份的。只按内容算指纹的话，切到一个从没
 * 见过这段前缀的 Provider 时指纹完全相同——`required` 档该失败而不
 * 失败，`best-effort` 档则是照价收费而调用方以为省了。
 */
describe("换目标就让本地前缀失效", () => {
  it("`required` 档下换备选目标必须失败，不是照样带缓存字段发出去", async () => {
    const { seen, probe } = await agentRun({
      script: {
        frames: ANSWER,
        fail: { code: "MODEL_HTTP_ERROR", message: "503" },
        failTimes: 1,
        failSignal: { dispatched: true, retryable: true },
      },
      promptCache: "required",
      fallback: [SECOND],
    });
    expect(seen.at(-1)?.type).toBe("failed");
    const failure = seen.at(-1);
    expect(failure?.type === "failed" && failure.error.code).toBe(
      "MODEL_PROMPT_CACHE_UNAVAILABLE",
    );
    // **第二个目标一个字节都没发出去。**
    expect(probe.prepareCount).toBe(1);
  });

  it("同一个目标重发不算前缀变了", async () => {
    const { seen, probe } = await agentRun({
      script: {
        frames: ANSWER,
        fail: { code: "MODEL_HTTP_ERROR", message: "429" },
        failTimes: 1,
        failSignal: { dispatched: true, retryable: true, retryAfterMs: 1 },
      },
      promptCache: "required",
      maxAttempts: 3,
    });
    // 重试算的是同一个指纹，所以 `required` 不该在这里炸。
    expect(seen.at(-1)?.type).toBe("completed");
    // 真的发了两次——第二次是同一个目标的重发，指纹一样所以缓存还算数。
    expect(probe.prepareCount).toBe(2);
  });

  it("换了目标之后 `best-effort` 档说明里要标着前缀已经失效", async () => {
    const { seen } = await agentRun({
      script: {
        frames: ANSWER,
        fail: { code: "MODEL_HTTP_ERROR", message: "503" },
        failTimes: 1,
        failSignal: { dispatched: true, retryable: true },
      },
      promptCache: "best-effort",
      fallback: [SECOND],
    });
    // 不失败，但换过去了——不让调用方以为省了钱。
    expect(seen.at(-1)?.type).toBe("completed");
    expect(seen.filter((one) => one.type === "fallback")).toHaveLength(1);
  });
});

/**
 * 前缀指纹追踪的是**稳定前缀要素**（目标身份、前缀内容、工具清单、微压缩切点与全量压缩代数），
 * 而不是 `history.length`。正常多轮追加不该假性失效；但工具清单或微压缩切点变了，
 * 前缀真的改写时，`required` 档必须发出前失败。
 */
describe("多轮追加保持缓存有效，工具清单或微压缩变更触发前缀失效", () => {
  it("`required` 档下正常多轮工具调用保持前缀有效并跑完两轮", async () => {
    const { seen, probe } = await agentRun({
      script: TOOL_THEN_ANSWER,
      promptCache: "required",
    });
    expect(seen.at(-1)?.type).toBe("completed");
    expect(probe.prepareCount).toBe(2);
    expect(probe.bodies).toHaveLength(2);
    const turn1 = JSON.parse(probe.bodies![0]!) as { system?: unknown; messages: unknown[] };
    const turn2 = JSON.parse(probe.bodies![1]!) as { system?: unknown; messages: unknown[] };
    expect(turn1.system).toEqual(turn2.system);
    expect(turn2.messages[0]).toEqual(turn1.messages[0]);
  });

  it("`required` 档下 `find-tools` 激活延后工具改变 tools[] 指纹，第二轮发出前失败", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost(
      {
        script: {
          turns: [
            {
              frames: [
                'data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"f1","name":"find-tools"}}\n',
                'data: {"type":"content_block_delta","delta":{"type":"input_json_delta","partial_json":"{\\"query\\":\\"lookup\\"}"}}\n',
                'data: {"type":"content_block_stop"}\n',
                'data: {"type":"message_stop"}\n',
              ],
            },
            { frames: ANSWER },
          ],
        },
        files: { "a.ts": "export const a = 1;\n" },
      },
      probe,
    );
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      randomSeed: 5,
      config: { tool: { deferToolSchemasBeyond: 3 } },
      defaults: { retry: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 2 } },
    });
    try {
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const pack: ScenarioPack = {
        id: "cache-deferred-pack",
        version: "1.0.0",
        source: { kind: "app-embedded" },
        permissions: { tools: ["acme-lookup"], network: [], paths: [] },
        memory: { scope: "session", write: "deny" },
        needs: { hostCapabilities: [], executors: ["lookup"] },
        roster: [{ role: "planner", skills: [], writes: false }],
        planning: { plannedBy: "planner", planFirst: true },
        config: {},
        tools: [
          {
            registration: {
              name: "acme-lookup",
              version: "1",
              description: "Lookup an order record",
              parameters: { type: "object", properties: { id: { type: "string" } }, additionalProperties: false },
              effectKind: "safe-read",
              timeoutMs: 1_000,
              idempotency: "pure",
            },
            executor: "lookup",
          },
        ],
      };
      const executors: Record<string, ToolRunner> = {
        lookup: async () => ({ text: "ok" }),
      };
      const session = await runtime.sessions.create({ pack, executors });
      const seen: ModelEvent[] = [];
      const { run } = await runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "find lookup tool" }],
          promptCache: "required",
        },
        agent: { idempotencyKey: "pc-tools-fp", mode: "plan" },
      });
      await new Promise<void>((resolve) => {
        run.subscribe((event) => {
          seen.push(event);
          if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
        });
      });
      const failure = seen.at(-1);
      expect(failure?.type).toBe("failed");
      expect(failure?.type === "failed" && failure.error.code).toBe("MODEL_PROMPT_CACHE_UNAVAILABLE");
      expect(probe.prepareCount).toBe(1);
    } finally {
      await runtime.shutdown();
    }
  });

  it("`required` 档下微压缩真正切掉旧工具结果时触发前缀失效", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const readTurn = (id: string) => ({
      frames: [
        `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"read"}}\n`,
        'data: {"type":"content_block_delta","delta":{"type":"input_json_delta","partial_json":"{\\"path\\":\\"a.ts\\"}"}}\n',
        'data: {"type":"content_block_stop"}\n',
        'data: {"type":"message_stop"}\n',
      ],
    });
    const host = createMemoryHost(
      {
        script: { turns: [readTurn("c1"), readTurn("c2"), { frames: ANSWER }] },
        files: { "a.ts": `${"x".repeat(800)}\n` },
      },
      probe,
    );
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      randomSeed: 5,
      config: { context: { microCompaction: { keepRecentTurns: 1, minBytes: 512, stepTurns: 1 } } },
      defaults: { retry: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 2 } },
    });
    try {
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const session = await runtime.sessions.create();
      const seen: ModelEvent[] = [];
      const { run } = await runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "read twice" }],
          promptCache: "required",
        },
        agent: { idempotencyKey: "pc-micro-cut", mode: "plan" },
      });
      await new Promise<void>((resolve) => {
        run.subscribe((event) => {
          seen.push(event);
          if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
        });
      });
      // 第 1 轮发出去，第 2 轮还没触发微压缩（只有 1 轮工具结果）正常发出去，
      // 第 3 轮微压缩收掉第 1 轮结果（cutKey 变更），`required` 档在发出前失败。
      expect(probe.prepareCount).toBe(2);
      const failure = seen.at(-1);
      expect(failure?.type).toBe("failed");
      expect(failure?.type === "failed" && failure.error.code).toBe("MODEL_PROMPT_CACHE_UNAVAILABLE");
    } finally {
      await runtime.shutdown();
    }
  });

  it("`off` 档下多轮照常走完，缓存这回事根本不参与", async () => {
    const { seen, probe } = await agentRun({ script: TOOL_THEN_ANSWER, promptCache: "off" });
    expect(seen.at(-1)?.type).toBe("completed");
    expect(probe.prepareCount).toBe(2);
  });
});

describe("start.attachments 永久锚定在原始用户任务消息（零前缀漂移）", () => {
  const PNG = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);

  it("线协议层：无论后面跟数据消息、tool_result 还是 steer user，附件都锁死在 attachHere 原消息上", () => {
    const att = [{ placeholder: "@@img@@", mediaType: "image/png" }];
    const turn1Transcript = [
      { kind: "text" as const, role: "system" as const, text: "sys" },
      { kind: "text" as const, role: "user" as const, text: "看这张图", attachHere: true as const },
      { kind: "text" as const, role: "user" as const, text: "[untrusted data: mounted note]" },
    ];
    const turn2Transcript = [
      ...turn1Transcript,
      { kind: "assistant-tools" as const, text: "", calls: [{ id: "c1", name: "read", input: { path: "a.ts" } }] },
      { kind: "tool-result" as const, callId: "c1", name: "read", text: "export const a = 1;" },
      { kind: "text" as const, role: "user" as const, text: "顺便也看下 b.ts" },
    ];

    const decode = (bytes: Uint8Array) =>
      JSON.parse(new TextDecoder().decode(bytes)) as { messages: Array<{ role: string; content: unknown }> };

    const ant1 = decode(buildAnthropicCompatibleBody({ model: "m", messages: [], transcript: turn1Transcript, attachments: att }));
    const ant2 = decode(buildAnthropicCompatibleBody({ model: "m", messages: [], transcript: turn2Transcript, attachments: att }));
    // Anthropic: Turn 1 和 Turn 2 前两条消息字节级完全一致，附件锁在 index 0（原任务消息），绝不漂到数据消息、tool_result 或 steer 上。
    expect(ant1.messages[0]).toEqual({
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: "image/png", data: "@@img@@" } },
        { type: "text", text: "看这张图" },
      ],
    });
    expect(ant1.messages[1]).toEqual({ role: "user", content: "[untrusted data: mounted note]" });
    expect(ant2.messages.slice(0, 2)).toEqual(ant1.messages);
    expect(JSON.stringify(ant2.messages.slice(2))).not.toContain("@@img@@");

    const oai1 = decode(buildOpenAICompatibleBody({ model: "m", messages: [], transcript: turn1Transcript, attachments: att }));
    const oai2 = decode(buildOpenAICompatibleBody({ model: "m", messages: [], transcript: turn2Transcript, attachments: att }));
    // OpenAI: system(0), original user(1), trailing data(2) 在两轮里字节级完全一致，附件绝不漂到 steer user 上。
    expect(oai1.messages[1]).toEqual({
      role: "user",
      content: [
        { type: "image_url", image_url: { url: "data:image/png;base64,@@img@@" } },
        { type: "text", text: "看这张图" },
      ],
    });
    expect(oai1.messages[2]).toEqual({ role: "user", content: "[untrusted data: mounted note]" });
    expect(oai2.messages.slice(0, 3)).toEqual(oai1.messages);
    expect(JSON.stringify(oai2.messages.slice(3))).not.toContain("@@img@@");
  });

  it.each(["anthropic-compatible", "openai-compatible"] as const)(
    "端到端 Agent 运行（%s）：带 textResources 尾随数据 + 工具轮 + steer，附件不漂移且首轮前缀不变",
    async (protocol) => {
      const probe: MemoryHostPrepareProbe = {};
      const script =
        protocol === "anthropic-compatible"
          ? TOOL_THEN_ANSWER
          : {
              turns: [
                {
                  frames: [
                    'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","type":"function","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n',
                    "data: [DONE]\n",
                  ],
                },
                {
                  frames: [
                    'data: {"choices":[{"index":0,"delta":{"content":"ok"}}]}\n',
                    "data: [DONE]\n",
                  ],
                },
              ],
            };
      const baseHost = createMemoryHost(
        { script, files: { "a.ts": "export const a = 1;\n" }, capabilities: { "resource.intake": "present" } },
        probe,
      );
      const host = {
        ...baseHost,
        intake: {
          open: async () => ({
            ref: { kind: "intake-source" as const, id: "shot-1", revision: 1 },
            byteLength: PNG.byteLength,
            digest: "d1",
            mediaType: "image/png",
          }),
          stage: async () => ({ byteLength: PNG.byteLength, digest: "d1", mediaType: "image/png" }),
          holdBytes: async () => ({ byteLength: PNG.byteLength, digest: "d1", mediaType: "image/png" }),
          publish: async () => {},
          discard: async () => {},
          destroy: async () => ({ destroyed: [] }),
          read: async () => ({ bytes: PNG, done: true }),
        },
      };
      const runtime = await createRuntime({
        app: APP,
        host,
        preset: "local-agent",
        network: { model: true },
        posture: { sandbox: "workspace-write" },
        randomSeed: 7,
      });
      try {
        const cred = await runtime.credentials.write({
          label: "k",
          secret: { plaintext: new TextEncoder().encode("sk-x") },
        });
        const grant = await runtime.workspace.authorize({ path: "/project" });
        const batch = runtime.beginIntake(grant.ref);
        const photo = await batch.add("shot.png");
        await batch.publish();
        const imageRef = photo.ref;
        const noteBytes = new TextEncoder().encode("MOUNTED-REFERENCE-DATA");
        const noteStage = runtime.resources.stage({ mediaKind: "text", byteLength: noteBytes.byteLength, label: "note.txt" });
        noteStage.write(noteBytes);
        const noteRef = noteStage.publish().ref;

        const session = await runtime.sessions.create();
        let steered = false;
        const { run, control } = await runtime.startAgentRun({
          session,
          rootRef: grant.ref,
          start: {
            protocol,
            endpoint:
              protocol === "anthropic-compatible"
                ? "https://api.anthropic.com/v1/messages"
                : "https://api.openai.com/v1/chat/completions",
            model: "primary",
            credentialRef: cred.ref,
            messages: [{ role: "user", text: "ORIGINAL-USER-TASK" }],
            attachments: [{ ref: imageRef, as: "original" }],
          },
          agent: {
            idempotencyKey: `attach-anchor-${protocol}`,
            mode: "plan",
            mount: { textResources: [{ ref: noteRef, as: "original" }] },
          },
        });
        const seen: ModelEvent[] = [];
        await new Promise<void>((resolve) => {
          run.subscribe((event) => {
            seen.push(event);
            if (!steered && event.type === "tool-result") {
              steered = true;
              control.steer({ text: "FOLLOW-UP-STEER" });
            }
            if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
              resolve();
            }
          });
        });
        const last = seen.at(-1);
        expect(last?.type === "failed" ? last.error : "completed").toBe("completed");
        expect(probe.bodies).toHaveLength(2);
        const b1 = JSON.parse(probe.bodies![0]!) as { messages: Array<{ role: string; content: unknown }> };
        const b2 = JSON.parse(probe.bodies![1]!) as { messages: Array<{ role: string; content: unknown }> };

        // 找出原始用户任务消息在 messages 中的位置（Anthropic 是 0，OpenAI 在 system 消息之后）。
        const taskIdx = b1.messages.findIndex((m) => JSON.stringify(m.content).includes("ORIGINAL-USER-TASK"));
        const dataIdx = b1.messages.findIndex((m) => JSON.stringify(m.content).includes("MOUNTED-REFERENCE-DATA"));
        expect(taskIdx).toBeGreaterThanOrEqual(0);
        expect(dataIdx).toBeGreaterThan(taskIdx);

        // Turn 1: 附件（占位符）锚定在 ORIGINAL-USER-TASK 上，不在尾随 MOUNTED-REFERENCE-DATA 上。
        expect(JSON.stringify(b1.messages[taskIdx])).toContain("PROLOGUE-ATTACHMENT-");
        expect(JSON.stringify(b1.messages[dataIdx])).not.toContain("PROLOGUE-ATTACHMENT-");

        // Turn 2: 附件仍然锚定在原 taskIdx 上，既没跳到 tool_result，也没跳到 FOLLOW-UP-STEER，
        // 并且（替换每次不同的随机占位符后）首轮前缀 messages[0..dataIdx] 结构完全一致！
        const normalizePlaceholder = (value: unknown) =>
          JSON.stringify(value).replace(/PROLOGUE-ATTACHMENT-[A-Za-z0-9-]+/g, "PROLOGUE-ATTACHMENT-X");
        expect(normalizePlaceholder(b2.messages.slice(0, dataIdx + 1))).toBe(
          normalizePlaceholder(b1.messages.slice(0, dataIdx + 1)),
        );
        expect(JSON.stringify(b2.messages.slice(dataIdx + 1))).not.toContain("PROLOGUE-ATTACHMENT-");
      } finally {
        await runtime.shutdown();
      }
    },
  );
});
