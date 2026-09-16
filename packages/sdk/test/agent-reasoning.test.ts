import { describe, expect, it } from "vitest";
import { createRuntime } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import type { ModelEvent } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/*
 * 推理在 **Agent 循环那条路上**也要看得见，而且**不能进历史**。
 *
 * 两条路（单次调用 / Agent 循环）说的话必须一样，否则「换一条路跑」就等于
 * 换了语义。而推理一旦进了「这一轮说了什么」，换一个协议续跑时就会被当成
 * 对方的原生推理送回去——那是拿 A 模型的思考冒充 B 模型的。
 *
 * **必须走 `startAgentRun`**：不带 `rootRef` 的话走的是单次调用那条路，
 * 事件根本不经过循环的转发，测了也白测（我第一版就是这么写的，变异测试
 * 立刻证明它没在测循环）。
 */
describe("Agent 循环里的推理与未知帧", () => {
  it("推理与未知帧转发得出来，而且没混进正文", async () => {
    const host = createMemoryHost({
      script: {
        frames: [
          'data: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"hmm"}}\n',
          'data: {"type":"content_block_delta","delta":{"type":"signature_delta","signature":"secret-sig"}}\n',
          'data: {"type":"never_seen_before","x":1}\n',
          'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Answer"}}\n',
          'data: {"type":"message_stop"}\n',
        ],
      },
      files: { "a.ts": "export const a = 1;\n" },
    });
    const runtime = await createRuntime({
      app: APP,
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
    const session = await runtime.sessions.create();
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "hi" }],
      },
      agent: { idempotencyKey: "reasoning-1", mode: "plan" },
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });

    // **循环这条路上也看得见。**
    expect(seen.filter((one) => one.type === "reasoning-delta")).toHaveLength(1);
    expect(seen.filter((one) => one.type === "unknown")).toHaveLength(1);
    // 正文里没有推理那段字，也没有那个未知帧。
    const text = seen
      .filter((one) => one.type === "text-delta")
      .map((one) => (one as { text: string }).text)
      .join("");
    expect(text).toBe("Answer");
    expect(text).not.toContain("hmm");
    expect(text).not.toContain("never_seen_before");
    expect(text).not.toContain("secret-sig");
    expect(JSON.stringify(seen.filter((one) => one.type === "unknown"))).not.toContain("secret-sig");
    await runtime.shutdown();
  });
});
