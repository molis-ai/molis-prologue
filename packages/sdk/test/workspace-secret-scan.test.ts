import { describe, expect, it } from "vitest";
import {
  createRuntime,
  HARD_SECRET_PATTERNS,
  type ModelEvent,
  type PrologueError,
  type Runtime,
} from "../src/index.js";
import { createMemoryHost, type MemoryHostScript } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/** 看得出形状的假密钥。**都不是真的**，形状对就够了。 */
const AWS = "AKIAIOSFODNN7EXAMPLE";
const GITHUB = `ghp_${"a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8".slice(0, 36)}`;
const SLACK = "xoxb-1234567890-abcdefghijkl";
const OPENAI = "sk-proj-abcdefghijklmnopqrstuvwxyz0123";
const PEM = "-----BEGIN RSA PRIVATE KEY-----";

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

async function ready(input?: {
  readonly files?: Readonly<Record<string, string>>;
  readonly quickTimeoutMs?: number;
  readonly secretPatterns?: readonly string[];
  readonly script?: MemoryHostScript;
  readonly countWrites?: { writes: number };
}): Promise<{
  runtime: Runtime;
  rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
  read: (path: string) => Promise<string>;
}> {
  const host = createMemoryHost({
    files: input?.files ?? { "a.ts": "export const a = 1;\n" },
    ...(input?.script === undefined ? {} : { script: input.script }),
  });
  const counted = input?.countWrites;
  const runtime = await createRuntime({
    app: APP,
    host:
      counted === undefined
        ? host
        : {
            ...host,
            applyPatch: async (request) => {
              counted.writes += 1;
              return host.applyPatch(request);
            },
          },
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", kinds: ["local_write"] }],
    ...(input?.secretPatterns === undefined
      ? {}
      : { config: { workspace: { secretPatterns: input.secretPatterns }, ...(input.quickTimeoutMs ? { tool: { quickTimeoutMs: input.quickTimeoutMs } } : {}) } }),
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const reader = runtime.workspace.reader(grant.ref, runtime.workspace.ignoreFor(grant.ref));
  return {
    runtime,
    rootRef: grant.ref,
    read: async (path) => (await reader.read({ path })).text,
  };
}

describe("写前扫密钥：提案之前就停", () => {
  it.each([
    ["aws-access-key-id", `const key = "${AWS}";\n`],
    ["github-token", `token: ${GITHUB}\n`],
    ["slack-token", `SLACK_TOKEN=${SLACK}\n`],
    ["openai-style-key", `export const apiKey = "${OPENAI}";\n`],
    ["private-key-block", `${PEM}\nMIIE...\n`],
  ])("%s：零提案、零写入，错误带路径与行号、不带内容", async (kind, text) => {
    const { runtime, rootRef, read } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const error = await failure(() => mutator.preparePatch({ path: "config.ts", nextText: text }));
    expect(error.code).toBe("WORKSPACE_SECRET_DETECTED");
    expect(error.message).toContain('"config.ts"');
    expect(error.message).toContain(kind);
    // **错误里没有密钥本身**——不然事件账和模型上下文里就各多一份。
    for (const secret of [AWS, GITHUB, SLACK, OPENAI]) {
      expect(error.message).not.toContain(secret);
    }
    await expect(failure(() => read("config.ts"))).resolves.toMatchObject({ code: "ROOT_NOT_FOUND" });
    await runtime.shutdown();
  });

  it("行号指向新加的那一行", async () => {
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const error = await failure(() =>
      mutator.preparePatch({ path: "x.ts", nextText: `a\nb\nconst k = "${AWS}";\nc\n` }),
    );
    expect(error.message).toContain("line 3");
    await runtime.shutdown();
  });

  it("只扫新加的行：文件里本来就有的密钥行不动，别的行照样能改", async () => {
    const existing = `export const old = "${AWS}";\nexport const b = 1;\n`;
    const { runtime, rootRef, read } = await ready({ files: { "keys.ts": existing } });
    await read("keys.ts");
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const plan = await mutator.preparePatch({
      path: "keys.ts",
      nextText: `export const old = "${AWS}";\nexport const b = 2;\n`,
    });
    expect(plan.preview.hunks.length).toBeGreaterThan(0);
    await runtime.shutdown();
  });

  it("把旧密钥改成另一把，是新加的行，照样拦", async () => {
    const existing = `export const old = "${AWS}";\n`;
    const { runtime, rootRef, read } = await ready({ files: { "keys.ts": existing } });
    await read("keys.ts");
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const error = await failure(() =>
      mutator.preparePatch({ path: "keys.ts", nextText: `export const old = "AKIAZZZZZZZZZZZZZZZZ";\n` }),
    );
    expect(error.code).toBe("WORKSPACE_SECRET_DETECTED");
    await runtime.shutdown();
  });

  it("不带密钥的写照旧；长得像但不是的也不拦", async () => {
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const plan = await mutator.preparePatch({
      path: "notes.md",
      nextText: "The desk-lamp task-runner uses sk-1 as a label; AKIA is a prefix.\n",
    });
    expect(plan.path).toBe("notes.md");
    await runtime.shutdown();
  });

  it("Stripe 测试钥匙、泛 `sk-` 标签和夹具不拦；生产钥匙与厂商前缀钥匙照拦", async () => {
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const allowed = [
      `STRIPE_KEY=sk_test_${"a1".repeat(12)}`,
      `STRIPE_RESTRICTED=rk_test_${"b2".repeat(12)}`,
      `const fixture = "sk-live-must-not-leak-0123456789";`,
      `label: sk-${"s".repeat(24)}`,
      // 少一位、多一位、带大写、全是字母或全是数字、前后还接着别的词，都不是 32 位的那种钥匙。
      ...["a1".repeat(15) + "a", "a1".repeat(16) + "a", "A1".repeat(16), "s".repeat(32), "0".repeat(32)].map((rest) => `label: sk-${rest}`),
      ...["my-sk-", "my_sk-"].map((prefix) => `label: ${prefix}${"a1f0".repeat(8)}`),
      `label: sk-${"a1f0".repeat(8)}-old`,
    ].join("\n");
    const plan = await mutator.preparePatch({ path: "fixtures.ts", nextText: `${allowed}\n` });
    expect(plan.path).toBe("fixtures.ts");
    for (const [kind, line] of [
      ["stripe-key", `sk_live_${"a1".repeat(12)}`],
      ["stripe-key", `rk_live_${"b2".repeat(12)}`],
      ["openai-style-key", `sk-ant-api03-${"x".repeat(24)}`],
      ["openai-style-key", OPENAI],
      ["sk-32-key", `DEEPSEEK_API_KEY=sk-${"a1f0".repeat(8)}`],
      ["sk-32-key", `密钥是sk-${"a1f0".repeat(8)}，别外传`],
      ["sk-32-key", `curl "https://api.example/v1?key=sk-${"a1f0".repeat(8)}&n=1"`],
    ] as const) {
      const error = await failure(() => mutator.preparePatch({ path: "real.ts", nextText: `${line}\n` }));
      expect(error.code).toBe("WORKSPACE_SECRET_DETECTED");
      expect(error.message).toContain(kind);
      expect(error.message).not.toContain(line);
    }
    await runtime.shutdown();
  });
});

describe("写前扫密钥：App 只能加模式，加不掉内置的", () => {
  it("配置里的额外模式一样拦，种类标成 configured-N", async () => {
    const { runtime, rootRef } = await ready({ secretPatterns: ["\\bACME_[0-9]{12}\\b"] });
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const error = await failure(() =>
      mutator.preparePatch({ path: "x.ts", nextText: "const t = 'ACME_123456789012';\n" }),
    );
    expect(error.code).toBe("WORKSPACE_SECRET_DETECTED");
    expect(error.message).toContain("configured-1");
    // 内置的还在。
    const still = await failure(() => mutator.preparePatch({ path: "y.ts", nextText: `${AWS}\n` }));
    expect(still.message).toContain("aws-access-key-id");
    await runtime.shutdown();
  });

  it("写前检查可用重复分组，交回新增行号，检查失败不产生提案", async () => {
    const { runtime, rootRef } = await ready({ secretPatterns: ["(?:ACME_\\d+)+"] });
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const result = await failure(() => mutator.preparePatch({ path: "x.ts", nextText: "a\nb\nACME_12ACME_23\n" }));
    expect(result.code).toBe("WORKSPACE_SECRET_DETECTED");
    expect(result.message).toMatch(/line 3.*configured-1/);
    expect(result.message).not.toContain("ACME");
    await runtime.shutdown();
  });

  it("扫描超时或准备中取消时不交回待写计划，也不触发写入", async () => {
    const countWrites = { writes: 0 };
    const { runtime, rootRef } = await ready({ secretPatterns: ["example"], countWrites, quickTimeoutMs: 1 });
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const request = { path: "new.ts", nextText: "plain text" };
    await expect(mutator.preparePatch(request)).rejects.toMatchObject({ code: "TOOL_TIMEOUT" });
    const stop = new AbortController();
    const pending = mutator.preparePatch(request, stop.signal);
    stop.abort();
    await expect(pending).rejects.toMatchObject({ code: "CANCELLED" });
    expect(countWrites.writes).toBe(0);
    await runtime.shutdown();
  });

  it("语法无效的模式：建 Runtime 就失败，不留到写盘那一刻", async () => {
    const host = createMemoryHost({ files: {} });
    const error = await failure(() =>
      createRuntime({
        app: APP,
        host,
        preset: "local-agent",
        network: { model: true },
        config: { workspace: { secretPatterns: ["("] } },
      }),
    );
    expect(error.code).toBe("RUNTIME_OPTIONS_INVALID");
  });

  it("内置名单公开出去，而且每一条都不带 g 标志（test 才无状态）", () => {
    expect(HARD_SECRET_PATTERNS.map((one) => one.kind)).toEqual([
      "private-key-block",
      "aws-access-key-id",
      "github-token",
      "slack-token",
      "openai-style-key",
      "sk-32-key",
      "google-api-key",
      "stripe-key",
    ]);
    for (const one of HARD_SECRET_PATTERNS) {
      expect(one.pattern.global).toBe(false);
    }
  });
});

describe("写前扫密钥：模型那条路", () => {
  it("write 工具带着密钥：Host 零写入，模型看到的失败里没有密钥", async () => {
    const counted = { writes: 0 };
    const { runtime, rootRef } = await ready({
      countWrites: counted,
      script: {
        turns: [
          {
            frames: [
              `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"w1","function":{"name":"write","arguments":${JSON.stringify(
                JSON.stringify({ path: "secrets.ts", text: `export const key = "${AWS}";\n` }),
              )}}}]}}]}\n`,
              "data: [DONE]\n",
            ],
          },
          { frames: ['data: {"choices":[{"delta":{"content":"done"}}]}\n', "data: [DONE]\n"] },
        ],
      },
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const session = await runtime.sessions.create();
    const { run } = await runtime.startAgentRun({
      session,
      rootRef,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://example.com/v1",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "write the key" }],
      },
      agent: { idempotencyKey: "secret-write-1", mode: "build" },
    });
    const seen: ModelEvent[] = [];
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    expect(counted.writes).toBe(0);
    const observation = seen.find(
      (event): event is Extract<ModelEvent, { type: "tool-result" }> =>
        event.type === "tool-result" && event.callId === "w1",
    );
    expect(observation?.outcome).toBe("failed");
    expect(observation?.errorCode).toBe("WORKSPACE_SECRET_DETECTED");
    expect(observation?.text).toContain("aws-access-key-id");
    // 模型看见的那份失败里**没有密钥**——它是模型自己写的，可它不该再从账上被读回去。
    expect(observation?.text).not.toContain(AWS);
    await runtime.shutdown();
  });
});
