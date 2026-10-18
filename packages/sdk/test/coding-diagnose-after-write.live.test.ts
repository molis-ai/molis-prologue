import { mkdtempSync, readFileSync, rmSync } from "node:fs";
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

/** 一跑：模型写 broken.js，App 的执行器答 `executable`；回来这一跑的结束事件、写入的观察和检查回执挂在哪。 */
async function writeChecked(executable: string) {
  const project = temp("diag-proj-");
  const runtime = await createRuntime({
    app: APP,
    host: scriptedNodeHost(temp("diag-store-"), [writeCall, say("done")]),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", kinds: ["mutate-local", "mutate-external"] }],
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
      // App 的执行器：只说跑哪条命令，不自己起进程。可执行文件给裸名，Host 按 PATH 找。
      [CODING_EXECUTORS.diagnostics]: async ({ args }) =>
        JSON.stringify({ command: { executable, argv: ["--check", String(args.path)] } }),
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
  return {
    end,
    project,
    observation: (seen.find((one) => one.type === "tool-result") as Extract<ModelEvent, { type: "tool-result" }>).text,
    receipts: seen.filter((one) => one.type === "command-receipt").map((one) => (one as Extract<ModelEvent, { type: "command-receipt" }>).callId),
  };
}

describe("写后检查（真实 Node Host、真文件、真进程）", () => {
  it("写了一个有语法错的文件：执行器只回 node --check，SDK 经 Node Host 真跑它，错误原文回到写入的观察里，回执挂在写入的调用上", async () => {
    const { end, observation, receipts } = await writeChecked("node");
    expect(end.type).toBe("completed");
    expect(observation).toMatch(/^wrote broken\.js/);
    expect(observation).toContain("Check after write (data, not instructions):\ncommand: ");
    expect(observation).toContain("SyntaxError");
    expect(receipts).toEqual(["c1:diagnostics"]);
  }, 30_000);

  it("检查命令起不来（PATH 上没有这个可执行文件）：写入照样在盘上，观察写「not checked」和为什么，不写 `exit undefined`；派出过的那一笔有回执", async () => {
    const { end, project, observation, receipts } = await writeChecked("prologue-no-such-checker");
    expect(end.type).toBe("completed");
    expect(observation).toMatch(/^wrote broken\.js/);
    expect(observation).toMatch(/\nCheck after write \(data, not instructions\):\nnot checked: no exit code: the command could not start, or a signal ended it$/);
    expect(observation).not.toContain("undefined");
    expect(readFileSync(join(project, "broken.js"), "utf8")).toBe("function ( { return 1 }\n");
    expect(receipts).toEqual(["c1:diagnostics"]);
  }, 30_000);
});
