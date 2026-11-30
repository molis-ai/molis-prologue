import { describe, expect, it } from "vitest";
import { createRuntime, DEFAULT_MODULE_CONFIG, resolveModuleConfig, type ModelEvent, type Run } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

/* `config.model.timeoutMs`（S-09 余项）：单次 Run 与 Agent 循环两处缺省取同一个值，按次给的盖它。 */

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const FRAMES = ['data: {"choices":[{"index":0,"delta":{"content":"ok"}}]}\n', "data: [DONE]\n"];

function settled(run: Run): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event);
    });
  });
}

async function timeoutsSent(config: { model?: { timeoutMs?: number } } | undefined, explicit?: number) {
  const host = createMemoryHost({ network: { model: true }, script: { turns: [{ frames: FRAMES }, { frames: FRAMES }] } });
  const sent: number[] = [];
  const prepare = host.prepareModelNetwork.bind(host);
  host.prepareModelNetwork = async (input, ...rest) => { sent.push(input.timeoutMs); return prepare(input, ...rest); };
  const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true }, ...(config === undefined ? {} : { config }) });
  try {
    const credential = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("k") } });
    const start = {
      protocol: "openai-compatible" as const,
      endpoint: "https://example.com/v1/chat/completions",
      model: "m",
      credentialRef: credential.ref,
      messages: [{ role: "user" as const, text: "hi" }],
      ...(explicit === undefined ? {} : { timeoutMs: explicit }),
    };
    const session = await runtime.sessions.create();
    await settled(await session.startRun(start));
    const { run } = await runtime.startAgentRun({ session: await runtime.sessions.create(), start, agent: { mode: "plan" } });
    await settled(run);
    return sent;
  } finally { await runtime.shutdown(); }
}

describe("模型调用的默认超时", () => {
  it("不配就是 180 秒；坏值当没配", () => {
    expect(DEFAULT_MODULE_CONFIG.model.timeoutMs).toBe(180_000);
    expect(resolveModuleConfig({ model: { timeoutMs: 90_500.7 } }).model.timeoutMs).toBe(90_500);
    expect(resolveModuleConfig({ model: { timeoutMs: -1 } }).model.timeoutMs).toBe(180_000);
    expect(resolveModuleConfig({ model: { timeoutMs: Number.NaN } }).model.timeoutMs).toBe(180_000);
  });

  it("单次 Run 与 Agent 循环都取 config.model.timeoutMs，按次给的盖它", async () => {
    expect(await timeoutsSent(undefined)).toEqual([180_000, 180_000]);
    expect(await timeoutsSent({ model: { timeoutMs: 240_000 } })).toEqual([240_000, 240_000]);
    expect(await timeoutsSent({ model: { timeoutMs: 240_000 } }, 30_000)).toEqual([30_000, 30_000]);
  });
});
