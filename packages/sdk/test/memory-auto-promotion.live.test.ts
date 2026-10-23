import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, isTerminalEventType, type MemoryScope, type ModelEvent, type PrologueHost, type Runtime } from "../src/index.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const dirs: string[] = [];
const runtimes: Runtime[] = [];
afterEach(async () => {
  while (runtimes.length > 0) await runtimes.pop()?.shutdown().catch(() => undefined);
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  }
});
const temp = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
};
const says = (text: string) => [`data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`, "data: [DONE]\n"];

function scriptedNodeHost(storageRoot: string, turns: readonly (readonly string[])[]) {
  const node = createNodeHost({ storageRoot });
  const probe = { prepared: 0, executed: 0 };
  const host: PrologueHost = {
    ...node,
    async prepareModelNetwork() {
      return { id: `scripted-${++probe.prepared}` };
    },
    async executeModelNetwork(exec) {
      for (const frame of turns[probe.executed] ?? []) exec.onFrame(frame);
      probe.executed += 1;
      return "completed";
    },
    async cancelModelNetwork() { return; },
  };
  return { host, probe };
}

const isMemoryKind = (kind: string) => [`${APP.appId}~memories`, `${APP.appId}~memory-candidates`].includes(kind);

describe("移除自动晋升（真实 Node Host 和磁盘，脚本化模型协议）", () => {
  it.each(["extraction", "promotion"] as const)("拒绝旧 %s 配置，不请求模型、不提交磁盘记录", async (legacy) => {
    const { host, probe } = scriptedNodeHost(temp("removed-promo-options-"), []);
    const commit = vi.spyOn(host.storage, "commit");
    const commitBatch = vi.spyOn(host.storage, "commitBatch");
    const decide = vi.fn(() => "promote" as const);
    await expect(createRuntime({
      app: APP, host,
      ...(legacy === "extraction"
        ? { config: { memory: { extraction: true } } }
        : { config: { memory: { extraction: false } }, memoryPromotion: { policy: "old-policy", version: 1, decide } as unknown as import("../src/index.js").MemoryPromotionLatch }),
    })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
    expect(decide).not.toHaveBeenCalled();
    expect(probe).toEqual({ prepared: 0, executed: 0 });
    expect(commit).not.toHaveBeenCalled();
    expect(commitBatch).not.toHaveBeenCalled();
  });

  it("正常 Agent 完成不形成或改写记忆，重启后仍只有人工保存的原件", async () => {
    const storageRoot = temp("no-auto-promo-store-");
    const scopes: { scope: MemoryScope; owner: string }[] = [{ scope: "app", owner: APP.appId }];
    const fixture = memoryFixture(APP.appId, scopes, ["save", "manage-read"]);
    const { host, probe } = scriptedNodeHost(storageRoot, [says("This project runs tests with vitest, never jest.")]);
    const commit = vi.spyOn(host.storage, "commit");
    const commitBatch = vi.spyOn(host.storage, "commitBatch");
    const runtime = await createRuntime({
      app: APP, host, preset: "local-agent", network: { model: true },
      config: fixture.config, memoryAuthority: fixture.memoryAuthority,
    });
    runtimes.push(runtime);
    const original = await runtime.memory.write({
      scope: "app", owner: APP.appId, text: "The user explicitly chose jest.", origin: "user confirmation",
    });
    expect(commit.mock.calls.some(([input]) => isMemoryKind(input.kind))).toBe(true);
    commit.mockClear();
    commitBatch.mockClear();
    fixture.authorizations.length = 0;
    const grant = await runtime.workspace.authorize({ path: temp("no-auto-promo-proj-") });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const session = await runtime.sessions.create();
    scopes.push({ scope: "session", owner: session.ref.id });
    const { run } = await runtime.startAgentRun({
      session, rootRef: grant.ref,
      start: {
        protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions",
        model: "m", credentialRef: cred.ref, messages: [{ role: "user", text: "how do we test" }],
      },
      agent: { idempotencyKey: "no-auto-promotion-live", mode: "build" },
    });
    const end = await new Promise<ModelEvent>((resolve) => {
      run.subscribe((event) => { if (isTerminalEventType(event.type)) resolve(event); });
    });
    expect(end.type).toBe("completed");
    expect(probe).toEqual({ prepared: 1, executed: 1 });
    expect(runtime).not.toHaveProperty("memoryInbox");
    expect(runtime.ledgerFailures).toEqual([]);
    expect(await runtime.memory.list(scopes[0]!)).toEqual([original]);
    expect(await runtime.memory.list(scopes[1]!)).toEqual([]);
    for (const scope of scopes) expect(await runtime.memoryCandidates.list(scope)).toEqual([]);
    await runtime.shutdown();
    runtimes.pop();
    expect(commit.mock.calls.filter(([input]) => isMemoryKind(input.kind))).toEqual([]);
    expect(commitBatch.mock.calls.flatMap(([inputs]) => inputs).filter((input) => isMemoryKind(input.kind))).toEqual([]);
    expect(fixture.authorizations.filter((request) => request.action !== "manage-read")).toEqual([]);

    const again = await createRuntime({
      app: APP, host: createNodeHost({ storageRoot }), preset: "local-agent",
      config: fixture.config, memoryAuthority: fixture.memoryAuthority,
    });
    runtimes.push(again);
    expect(await again.memory.list(scopes[0]!)).toEqual([original]);
    expect(await again.memory.list(scopes[1]!)).toEqual([]);
    for (const scope of scopes) expect(await again.memoryCandidates.list(scope)).toEqual([]);
  }, 30_000);
});
