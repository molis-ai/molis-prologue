import { describe, expect, it, vi } from "vitest";
import { createRuntime, isTerminalEventType, type ModelEvent, type MemoryScope } from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});
const READS = {
  frames: [
    'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n',
    "data: [DONE]\n",
  ],
};

describe("旧自动提炼入口已移除", () => {
  it("显式 extraction:true 在装配时拒绝，不发模型请求或写入存储", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost({}, probe);
    const commit = vi.spyOn(host.storage, "commit");
    const commitBatch = vi.spyOn(host.storage, "commitBatch");
    await expect(createRuntime({ app: APP, host, config: { memory: { extraction: true } } }))
      .rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
    expect(probe.prepareCount ?? 0).toBe(0);
    expect(commit).not.toHaveBeenCalled();
    expect(commitBatch).not.toHaveBeenCalled();
  });

  it.each([
    { name: "默认配置", extraction: undefined, turns: [says("她用 pnpm，不用 npm。")] },
    { name: "显式关闭旧开关", extraction: false, turns: [says("她用 pnpm，不用 npm。")] },
    { name: "工具往返后完成", extraction: undefined, turns: [READS, says("看完了，她用 pnpm。")] },
  ])("$name：正常完成，但最终回复不形成候选或记忆", async ({ extraction, turns }) => {
    const scopes: { scope: MemoryScope; owner: string }[] = [{ scope: "app", owner: APP.appId }];
    const fixture = memoryFixture(APP.appId, scopes, ["manage-read"]);
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost({ script: { turns }, files: { "a.ts": "一\n" } }, probe);
    const commit = vi.spyOn(host.storage, "commit");
    const commitBatch = vi.spyOn(host.storage, "commitBatch");
    const runtime = await createRuntime({
      app: APP, host, preset: "local-agent", network: { model: true },
      posture: { sandbox: "workspace-write" },
      memoryAuthority: fixture.memoryAuthority,
      config: { memory: { ...fixture.config.memory, ...(extraction === undefined ? {} : { extraction }) } },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    try {
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const session = await runtime.sessions.create();
      scopes.push({ scope: "session", owner: session.ref.id });
      const { run } = await runtime.startAgentRun({
        session, rootRef: grant.ref,
        start: {
          protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions",
          model: "m", credentialRef: cred.ref, messages: [{ role: "user", text: "请检查项目，并记一下我用 pnpm。" }],
        },
        agent: { idempotencyKey: "no-auto-extraction", mode: "build" },
      });
      const end = await new Promise<ModelEvent>((resolve) => {
        run.subscribe((event) => { if (isTerminalEventType(event.type)) resolve(event); });
      });
      expect(end.type).toBe("completed");
      expect(probe.prepareCount).toBe(turns.length);
      expect(runtime).not.toHaveProperty("memoryInbox");
      for (const scope of scopes) {
        expect(await runtime.memory.list(scope)).toEqual([]);
        expect(await runtime.memoryCandidates.list(scope)).toEqual([]);
      }
      expect(fixture.authorizations.filter((request) => request.action !== "manage-read")).toEqual([]);
      expect(commit.mock.calls.filter(([input]) => [`${APP.appId}~memories`, `${APP.appId}~memory-candidates`].includes(input.kind))).toEqual([]);
      expect(commitBatch.mock.calls.flatMap(([inputs]) => inputs).filter((input) => [`${APP.appId}~memories`, `${APP.appId}~memory-candidates`].includes(input.kind))).toEqual([]);
      expect(runtime.ledgerFailures).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);
});
