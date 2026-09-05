import { describe, expect, it } from "vitest";
import {
  contextItem,
  createConservativeCounter,
  createRuntime,
  packContext,
  type ModelEvent,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

/** 一轮：模型读一个大文件，然后收工。 */
const READ_THEN_DONE = {
  turns: [
    {
      frames: [
        'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"big.txt\\"}"}}]}}]}\n',
        "data: [DONE]\n",
      ],
    },
    { frames: ['data: {"choices":[{"delta":{"content":"ok"}}]}\n', "data: [DONE]\n"] },
  ],
};

/**
 * **太大的工具结果从下一轮的模型前缀里拿掉，改成资源引用；事件账不删。**
 *
 * 整份灌回去的话，两三次工具调用就能把窗口吃光——而那几次调用里真正
 * 有用的往往只有开头几十行。
 */
describe("卸载到资源", () => {
  async function readBig(size: number) {
    const host = createMemoryHost({
      script: READ_THEN_DONE,
      files: { "big.txt": "x".repeat(size) },
    });
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "read big.txt" }],
      },
      agent: { idempotencyKey: `off-${Math.random()}`, mode: "plan" },
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
    const result = seen.find(
      (one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result",
    );
    return { runtime, result };
  }

  it("大结果只内联一截，整份进资源，引用是**单独一个字段**", async () => {
    const { runtime, result } = await readBig(64 * 1024);
    expect(result?.text.length).toBeLessThan(64 * 1024);
    expect(result?.text).toContain("truncated");
    // 从正文里刮一个 id 出来不算「查得到」。
    expect(result?.resourceRef).toBeDefined();
    // 事件账指得过去：整份还在，而且**真的是整份**。
    const ref = result?.resourceRef as NonNullable<NonNullable<typeof result>["resourceRef"]>;
    expect(runtime.resources.inspect(ref)).toBeDefined();
    expect(runtime.resources.read(ref, 0).bytes.byteLength).toBeGreaterThan(0);
  });

  it("小结果照旧整份内联，不无谓地开一个资源", async () => {
    const { result } = await readBig(12);
    expect(result?.text).toContain("xxxxxxxxxxxx");
    expect(result?.resourceRef).toBeUndefined();
  });
});

/**
 * 裁掉的**摊出来**，不是数一个数：一个 `3` 说不出裁掉的是三条记忆还是
 * 三段工具结果——前者无所谓，后者说明这一轮的窗口该调了。
 */
describe("回执要标明裁了什么", () => {
  it("裁掉的条目带着来源和出处", () => {
    const pack = packContext({
      items: [
        contextItem({ source: "user", origin: "user", text: "hi", required: true }),
        contextItem({ source: "memory-recall", origin: "ses_7", text: "a memory that will not fit" }),
        contextItem({ source: "tool-result", origin: "c1", text: "an observation that will not fit" }),
      ],
      windowTokens: 6,
      counter: createConservativeCounter(),
    });
    expect(pack.omitted.map((one) => one.source)).toEqual(["memory-recall", "tool-result"]);
    expect(pack.omitted.map((one) => one.origin)).toEqual(["ses_7", "c1"]);
    // 必需的那条还在——裁的只是可裁的。
    expect(pack.items.map((one) => one.source)).toEqual(["user"]);
  });

  it("放得下就什么也不裁", () => {
    const pack = packContext({
      items: [contextItem({ source: "user", origin: "user", text: "hi", required: true })],
      windowTokens: 1000,
      counter: createConservativeCounter(),
    });
    expect(pack.omitted).toHaveLength(0);
  });
});
