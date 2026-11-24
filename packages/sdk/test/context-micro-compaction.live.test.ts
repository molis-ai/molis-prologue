import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
const readCall = (id: string) => [
  `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"${id}","function":{"name":"read","arguments":"{\\"path\\":\\"notes.md\\"}"}}]}}]}\n`,
  "data: [DONE]\n",
];

/** 模型那条路脚本化并留下每次请求体；文件、Session、事件账都在真磁盘上。 */
function scriptedNodeHost(storageRoot: string, turns: readonly (readonly string[])[]) {
  const node = createNodeHost({ storageRoot });
  let next = 0;
  let turn = 0;
  const bodyOf = new Map<string, string>();
  const bodies: string[] = [];
  const host: PrologueHost = {
    ...node,
    async prepareModelNetwork(input) {
      const id = `scripted-${(next += 1)}`;
      bodyOf.set(id, new TextDecoder().decode(input.body));
      return { id };
    },
    async executeModelNetwork(exec) {
      bodies.push(bodyOf.get(exec.handle.id) ?? "");
      for (const frame of turns[turn] ?? []) exec.onFrame(frame);
      turn += 1;
      return "completed";
    },
    async cancelModelNetwork() {
      return;
    },
  };
  return { host, bodies };
}

const count = (text: string, needle: string) => text.split(needle).length - 1;

describe("旧工具观察微压缩（真实 Node Host、真文件、真磁盘事件账）", () => {
  it("真文件读八次（默认阶梯 stepTurns=4）：第八轮之后的请求里前四次批收为标记，磁盘上的事件账八条全文都在", async () => {
    const project = temp("micro-proj-");
    writeFileSync(join(project, "notes.md"), `${"real notes line\n".repeat(120)}`);
    const { host, bodies } = scriptedNodeHost(temp("micro-store-"), [...Array.from({ length: 8 }, (_, i) => readCall(`c${i + 1}`)), says("done")]);
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" }, config: { agent: { maxTurns: 12 } } });
    runtimes.push(runtime);
    const grant = await runtime.workspace.authorize({ path: project });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const session = await runtime.sessions.create();
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "read the notes a few times" }],
      },
      agent: { idempotencyKey: `micro-live-${Math.random()}`.replace(".", "-"), mode: "build" },
    });
    const end = await new Promise<ModelEvent>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (isTerminalEventType(event.type)) resolve(event);
      });
    });
    expect(end.type).toBe("completed");
    const last = bodies.at(-1) ?? "";
    expect(count(last, "observation compacted: read")).toBe(4);
    expect(count(last, "real notes line")).toBeGreaterThanOrEqual(4 * 120);
    // 磁盘上的事件账：八条工具结果原样，没有一条是标记。
    const replayed = await session.replay(run.ref);
    const results = replayed.filter((one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result");
    expect(results).toHaveLength(8);
    expect(results.every((one) => one.text.includes("real notes line") && !one.text.includes("compacted"))).toBe(true);
  }, 30_000);
});
