import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryHost } from "../src/testing/api/index.js";
import { createRuntime, type ModelEvent, type Runtime } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let project: string;
let store: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "ev-"));
  store = mkdtempSync(join(tmpdir(), "ev-store-"));
  writeFileSync(join(project, "a.ts"), "export const a = 1;\n");
});
afterEach(() => {
  for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
});

/** 模型：读一下，改一下，然后收工。 */
const READS_THEN_WRITES = {
  turns: [
    {
      frames: [
        'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n',
        "data: [DONE]\n",
      ],
    },
    {
      frames: [
        'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c2","function":{"name":"write","arguments":"{\\"path\\":\\"a.ts\\",\\"text\\":\\"export const a = 2;\\\\n\\"}"}}]}}]}\n',
        "data: [DONE]\n",
      ],
    },
    { frames: ['data: {"choices":[{"delta":{"content":"done"}}]}\n', "data: [DONE]\n"] },
  ],
};

/** 模型跑一条检查，然后收工。 */
const RUNS_CHECK = {
  turns: [
    {
      frames: [
        'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"run-command","arguments":"{\\"executable\\":\\"echo\\",\\"argv\\":[\\"ok\\"]}"}}]}}]}\n',
        "data: [DONE]\n",
      ],
    },
    { frames: ['data: {"choices":[{"delta":{"content":"done"}}]}\n', "data: [DONE]\n"] },
  ],
};

/** 模型什么也不干，直接说做完了。 */
const JUST_TALKS = {
  turns: [{ frames: ['data: {"choices":[{"delta":{"content":"all set"}}]}\n', "data: [DONE]\n"] }],
};

async function runWith(script: unknown): Promise<{
  runtime: Runtime;
  evidence: Awaited<ReturnType<Runtime["startAgentRun"]>>["evidence"];
}> {
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({
      script: script as never,
      files: { "a.ts": "export const a = 1;\n" },
    }),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [
      { source: "user" as const, effect: "allow" as const, kinds: ["local_write" as const] },
      // 命令那一关也放行，否则它在更外面就被拒了，验不出证据有没有记上。
      { source: "user" as const, effect: "allow" as const, kinds: ["exec" as const, "external_send" as const] },
    ],
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const { run, evidence } = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "go" }],
    },
    agent: { idempotencyKey: `ev-${Math.random()}`.replace(".", "-"), mode: "build" },
  });
  await new Promise<void>((resolve) => {
    run.subscribe((event: ModelEvent) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
  return { runtime, evidence };
}

describe("完成证据接到 Run", () => {
  it("**没有回执就是未解决**，不按模型说的话标完成", async () => {
    const { evidence } = await runWith(JUST_TALKS);
    const settled = evidence.settle(["changed-files", "ran-checks"]);
    expect(settled.resolved).toBe(false);
    expect(settled.gaps.map((one) => one.claim).sort()).toEqual(["changed-files", "ran-checks"]);
    // 缺项说得出为什么。
    expect(settled.gaps[0]?.why).toContain("no write receipt");
  });

  it("真写过就有变更回执，而且**是真实回执不是口头汇报**", async () => {
    const { evidence } = await runWith(READS_THEN_WRITES);
    const settled = evidence.settle(["changed-files"]);
    expect(settled.resolved).toBe(true);
    expect(settled.changes.map((one) => one.path)).toEqual(["a.ts"]);
    // 回执带着检查点——回退按它找，这正是「可核对」的意思。
    expect(settled.changes[0]?.checkpointId).toBeDefined();
    expect(settled.changes[0]?.byteLength).toBeGreaterThan(0);

    // 写过了不等于测过了：另一项照样是缺项。
    expect(evidence.settle(["changed-files", "ran-checks"]).resolved).toBe(false);
  });

  it("真跑过命令就有检查回执，**退出码也记着**", async () => {
    const { evidence } = await runWith(RUNS_CHECK);
    const settled = evidence.settle(["ran-checks"]);
    expect(settled.resolved).toBe(true);
    expect(settled.checks.map((one) => one.executable)).toEqual(["echo"]);
    expect(settled.checks[0]?.argv).toEqual(["ok"]);
    // 退出码是**执行事实**，记下来就完了——「测试通过」的结论不在这里
    // 下。这个 Host 上 `echo` 根本不存在（127），而证据照样成立：
    // 它回答的是「跑没跑过」，不是「跑得对不对」。
    expect(settled.checks[0]?.exitCode).toBeDefined();
    expect(settled.checks[0]?.timedOut).toBe(false);
  });

  it("什么也没声称就没有缺项", async () => {
    const { evidence } = await runWith(JUST_TALKS);
    expect(evidence.settle([]).resolved).toBe(true);
  });
});
