import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, isTerminalEventType, type ModelEvent, type PrologueHost, type Runtime } from "../src/index.js";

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
  let next = 0;
  let turn = 0;
  const host: PrologueHost = {
    ...node,
    async prepareModelNetwork() {
      return { id: `scripted-${(next += 1)}` };
    },
    async executeModelNetwork(exec) {
      for (const frame of turns[turn] ?? []) exec.onFrame(frame);
      turn += 1;
      return "completed";
    },
    async cancelModelNetwork() {
      return;
    },
  };
  return host;
}

describe("自动晋升的门闩（真实 Node Host、真磁盘记忆）", () => {
  it("门闩晋升后换一个 Runtime：库里那条还在，带着策略批准", async () => {
    const storageRoot = temp("promo-store-");
    const runtime = await createRuntime({
      app: APP,
      host: scriptedNodeHost(storageRoot, [says("This project runs tests with vitest, never jest.")]),
      preset: "local-agent",
      network: { model: true },
      config: { memory: { extraction: true } },
      memoryPromotion: { policy: "molis.auto-notes", version: 1, decide: () => "promote" },
    });
    runtimes.push(runtime);
    const grant = await runtime.workspace.authorize({ path: temp("promo-proj-") });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const session = await runtime.sessions.create();
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "how do we test" }],
      },
      agent: { idempotencyKey: `promo-live-${Math.random()}`.replace(".", "-"), mode: "build" },
    });
    const end = await new Promise<ModelEvent>((resolve) => {
      run.subscribe((event) => {
        if (isTerminalEventType(event.type)) resolve(event);
      });
    });
    expect(end.type).toBe("completed");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(runtime.ledgerFailures).toEqual([]);
    const owner = session.ref.id;
    expect(runtime.memory.list({ scope: "session", owner })).toHaveLength(1);
    await runtime.shutdown();
    runtimes.pop();

    const again = await createRuntime({ app: APP, host: createNodeHost({ storageRoot }), preset: "local-agent" });
    runtimes.push(again);
    await again.memory.hydrate([{ scope: "session", owner }]);
    const back = again.memory.list({ scope: "session", owner });
    expect(back).toHaveLength(1);
    expect(back[0]?.text).toContain("vitest");
    expect(back[0]?.meta.approvedBy).toEqual({ by: "policy", policy: "molis.auto-notes", version: 1 });
  }, 30_000);
});
