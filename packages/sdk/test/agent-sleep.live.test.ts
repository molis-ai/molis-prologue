import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, isTerminalEventType, type ModelEvent, type PrologueHost, type Run, type Runtime } from "../src/index.js";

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
const calls = (id: string, name: string, args: unknown) => [
  `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"${id}","function":{"name":"${name}","arguments":${JSON.stringify(
    JSON.stringify(args),
  )}}}]}}]}\n`,
  "data: [DONE]\n",
];

/** 模型那条路脚本化并记下每次送出的时刻；Session、事件账在真磁盘上，定时器是真的。 */
function scriptedNodeHost(storageRoot: string, turns: readonly (readonly string[])[]) {
  const node = createNodeHost({ storageRoot });
  let next = 0;
  let turn = 0;
  const sentAt: number[] = [];
  const host: PrologueHost = {
    ...node,
    async prepareModelNetwork() {
      return { id: `scripted-${(next += 1)}` };
    },
    async executeModelNetwork(exec) {
      sentAt.push(Date.now());
      for (const frame of turns[turn] ?? []) exec.onFrame(frame);
      turn += 1;
      return "completed";
    },
    async cancelModelNetwork() {
      return;
    },
  };
  return { host, sentAt };
}

async function boot(turns: readonly (readonly string[])[]) {
  const { host, sentAt } = scriptedNodeHost(temp("sleep-store-"), turns);
  const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" } });
  runtimes.push(runtime);
  const grant = await runtime.workspace.authorize({ path: temp("sleep-proj-") });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const seen: ModelEvent[] = [];
  const started = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "wait a bit" }],
    },
    agent: { idempotencyKey: `sleep-live-${Math.random()}`.replace(".", "-"), mode: "build" },
  });
  const done = new Promise<ModelEvent>((resolve) => {
    started.run.subscribe((event) => {
      seen.push(event);
      if (isTerminalEventType(event.type)) resolve(event);
    });
  });
  return { runtime, run: started.run as Run, control: started.control, seen, sentAt, done };
}

describe("Run 内自节奏休眠（真实 Node Host、真定时器、真磁盘）", () => {
  it("睡 200ms：第二次模型调用真的晚了 200ms，账上有 sleeping 和随后的 running", async () => {
    const { seen, sentAt, done } = await boot([calls("c1", "sleep", { ms: 200 }), says("awake")]);
    expect((await done).type).toBe("completed");
    expect(sentAt).toHaveLength(2);
    expect(sentAt[1]! - sentAt[0]!).toBeGreaterThanOrEqual(200);
    const states = seen.filter((one) => one.type === "agent-control").map((one) => (one as { state: string }).state);
    expect(states).toContain("sleeping");
    expect(states.indexOf("sleeping")).toBeLessThan(states.lastIndexOf("running"));
  }, 20_000);

  it("睡着时取消：几十毫秒内收尾，不等到点", async () => {
    const { run, control, done } = await boot([calls("c1", "sleep", { ms: 10_000 }), says("never")]);
    await new Promise<void>((resolve) => {
      const stop = control.subscribe(() => {
        if (control.state === "sleeping") {
          stop();
          resolve();
        }
      });
    });
    const before = Date.now();
    await run.cancel();
    expect((await done).type).toBe("cancelled");
    expect(Date.now() - before).toBeLessThan(500);
  }, 20_000);
});
