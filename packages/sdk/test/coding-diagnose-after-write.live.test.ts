import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  CODING_EXECUTORS,
  createRuntime,
  isTerminalEventType,
  OFFICIAL_CODING_PACK,
  type ModelEvent,
  type PrologueHost,
  type Runtime,
} from "../src/index.js";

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
const say = (text: string) => [`data: {"choices":[{"delta":{"content":${JSON.stringify(text)}}}]}\n`, "data: [DONE]\n"];
const writeCall = [
  `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"write","arguments":${JSON.stringify(
    JSON.stringify({ path: "broken.js", text: "function ( { return 1 }\n" }),
  )}}}]}}]}\n`,
  "data: [DONE]\n",
];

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

describe("写后诊断回灌（真实 Node Host、真文件、真进程）", () => {
  it("写了一个有语法错的文件：执行器真的跑 node --check，错误原文回到写入的观察里", async () => {
    const project = temp("diag-proj-");
    const runtime = await createRuntime({
      app: APP,
      host: scriptedNodeHost(temp("diag-store-"), [writeCall, say("done")]),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", kinds: ["mutate-local", "mutate-external"] }],
      config: { workspace: { diagnoseAfterWrite: true } },
    });
    runtimes.push(runtime);
    const grant = await runtime.workspace.authorize({ path: project });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const noop = async () => "ok";
    const session = await runtime.sessions.create({
      pack: OFFICIAL_CODING_PACK,
      executors: {
        [CODING_EXECUTORS.git]: noop,
        [CODING_EXECUTORS.symbols]: noop,
        [CODING_EXECUTORS.notebook]: noop,
        [CODING_EXECUTORS.formatter]: noop,
        // App 的执行器：SDK 不内置语言服务器，这里是 App 自己跑 node --check。
        [CODING_EXECUTORS.diagnostics]: async ({ args }) => {
          const checked = spawnSync("node", ["--check", join(project, String(args.path))], { encoding: "utf8" });
          return checked.status === 0 ? "no diagnostics" : checked.stderr.trim().split("\n").slice(0, 6).join("\n");
        },
      },
    });
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "write it" }],
      },
      agent: { idempotencyKey: `diag-live-${Math.random()}`.replace(".", "-"), mode: "build" },
    });
    const end = await new Promise<ModelEvent>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (isTerminalEventType(event.type)) resolve(event);
      });
    });
    expect(end.type).toBe("completed");
    const observation = (seen.find((one) => one.type === "tool-result") as Extract<ModelEvent, { type: "tool-result" }>).text;
    expect(observation).toMatch(/^wrote broken\.js/);
    expect(observation).toContain("Diagnostics after write");
    expect(observation).toContain("SyntaxError");
  }, 30_000);
});
