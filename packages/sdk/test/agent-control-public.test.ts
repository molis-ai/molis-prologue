import { describe, expect, it } from "vitest";
import {
  createRuntime,
  isTerminalEventType,
  type AgentControl,
  type AgentControlState,
  type AgentLoop,
  type ModelEvent,
  type Run,
} from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});

const READ_A = {
  frames: [
    'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n',
    "data: [DONE]\n",
  ],
};

async function waitUntil(label: string, check: () => boolean, ms = 4_000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > ms) {
      throw new Error(`timed out waiting for ${label}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function waitState(control: AgentControl, state: AgentControlState): Promise<void> {
  return new Promise((resolve) => {
    let stop: () => void = () => undefined;
    stop = control.subscribe(() => {
      if (control.state === state) {
        stop();
        resolve();
      }
    });
  });
}

function waitTerminal(run: Run, seen: ModelEvent[]): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (isTerminalEventType(event.type)) {
        resolve(event);
      }
    });
  });
}

async function boot(turns: readonly { frames: readonly string[] }[]) {
  const probe: MemoryHostPrepareProbe = {};
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost(
      {
        script: { turns: turns.map((one) => ({ frames: [...one.frames] })) },
        files: { "a.ts": "export const a = 1;\n" },
      },
      probe,
    ),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  return { runtime, cred, grant, probe };
}

describe("公开路径：同一 Run 的暂停、继续、转向、取消", () => {
  it("文件回执后暂停：paused 期间零新请求，恢复同 Run 且不重放", async () => {
    const { runtime, cred, grant, probe } = await boot([READ_A, says("done")]);
    const seen: ModelEvent[] = [];
    const { run, control } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "read a.ts" }],
      },
      agent: { idempotencyKey: `pub-pause-${Math.random()}`.replace(".", "-"), mode: "plan" },
    });
    const runId = run.ref.id;
    const frozen = control.frozen.fingerprint;
    const ended = waitTerminal(run, seen);
    run.subscribe((event) => {
      if (event.type === "tool-result") {
        control.pause();
      }
    });
    await waitUntil("file receipt", () =>
      seen.some((one) => one.type === "tool-result" && one.name === "read" && !/AGENT_TOOL_NOT_ALLOWED|TOOL_/.test(one.text)),
    );
    expect(["pausing", "paused"]).toContain(control.state);
    expect(seen.some((one) => one.type === "tool-result" && /AGENT_TOOL_NOT_ALLOWED|not authorized/i.test(one.text))).toBe(
      false,
    );
    await waitState(control, "paused");
    const pausedAt = probe.prepareCount ?? 0;
    expect(pausedAt).toBeGreaterThan(0);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(probe.prepareCount).toBe(pausedAt);
    expect(control.state).toBe("paused");
    expect(run.ref.id).toBe(runId);

    control.steer({ text: "first steer" });
    control.steer({ text: "second steer" });
    expect(control.queuedSteers).toBe(2);
    expect(control.frozen.fingerprint).toBe(frozen);
    control.resume();
    const terminal = await ended;
    expect(terminal.type).toBe("completed");
    expect(run.ref.id).toBe(runId);
    expect(control.frozen.fingerprint).toBe(frozen);
    const afterPause = (probe.bodies ?? []).slice(pausedAt);
    expect(afterPause.length).toBeGreaterThan(0);
    const resumedBody = afterPause.join("\n");
    expect(resumedBody.indexOf("first steer")).toBeGreaterThanOrEqual(0);
    expect(resumedBody.indexOf("second steer")).toBeGreaterThan(resumedBody.indexOf("first steer"));
    expect(seen.filter((one) => one.type === "tool-result")).toHaveLength(1);
    expect(seen.filter((one) => one.type === "agent-control").map((one) => one.state)).toEqual([
      "pausing",
      "paused",
      "running",
    ]);
    await runtime.shutdown();
  }, 20_000);

  it("暂停期间取消能够结束，不发出新的模型请求", async () => {
    const { runtime, cred, grant, probe } = await boot([READ_A, says("should not run")]);
    const seen: ModelEvent[] = [];
    const { run, control } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "read a.ts" }],
      },
      agent: { idempotencyKey: `pub-cancel-${Math.random()}`.replace(".", "-"), mode: "plan" },
    });
    const ended = waitTerminal(run, seen);
    run.subscribe((event) => {
      if (event.type === "tool-result") {
        control.pause();
      }
    });
    await waitState(control, "paused");
    const pausedAt = probe.prepareCount ?? 0;
    await run.cancel();
    const terminal = await ended;
    expect(terminal.type).toBe("cancelled");
    expect(control.state).toBe("cancelled");
    expect(probe.prepareCount).toBe(pausedAt);
    await runtime.shutdown();
  }, 20_000);

  it("暂停一个 Run 不影响另一个 Run", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(
        {
          script: {
            turns: [READ_A, says("other done"), says("paused done")].map((one) => ({
              frames: [...one.frames],
            })),
          },
          files: { "a.ts": "export const a = 1;\n" },
        },
        probe,
      ),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const pausedSeen: ModelEvent[] = [];
    const otherSeen: ModelEvent[] = [];
    const paused = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "hold" }],
      },
      agent: { idempotencyKey: `pub-hold-${Math.random()}`.replace(".", "-"), mode: "plan" },
    });
    paused.run.subscribe((event) => {
      pausedSeen.push(event);
      if (event.type === "tool-result") {
        paused.control.pause();
      }
    });
    await waitState(paused.control, "paused");
    expect(paused.control.state).toBe("paused");

    const other = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "other" }],
      },
      agent: { idempotencyKey: `pub-other-${Math.random()}`.replace(".", "-"), mode: "plan" },
    });
    const otherEnd = waitTerminal(other.run, otherSeen);
    expect((await otherEnd).type).toBe("completed");
    expect(paused.control.state).toBe("paused");
    expect(paused.run.ref.id).not.toBe(other.run.ref.id);
    paused.control.resume();
    const pausedEnd = waitTerminal(paused.run, pausedSeen);
    expect((await pausedEnd).type).toBe("completed");
    await runtime.shutdown();
  }, 20_000);

  it("工具派出前的暂停不会被 recheck 误读成拒绝", async () => {
    const { runtime, cred, grant } = await boot([READ_A, says("done")]);
    const seen: ModelEvent[] = [];
    const { run, control } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "read a.ts" }],
      },
      agent: { idempotencyKey: `pub-recheck-${Math.random()}`.replace(".", "-"), mode: "plan" },
    });
    const ended = waitTerminal(run, seen);
    run.subscribe((event) => {
      if (event.type === "tool-call") {
        control.pause();
      }
    });
    await waitUntil(
      "successful file receipt",
      () =>
        seen.some(
          (one) => one.type === "tool-result" && one.name === "read" && one.text.includes("export const a"),
        ),
    );
    expect(seen.some((one) => one.type === "tool-result" && /AGENT_TOOL_NOT_ALLOWED|TOOL_/.test(one.text))).toBe(
      false,
    );
    await waitState(control, "paused");
    control.resume();
    expect((await ended).type).toBe("completed");
    await runtime.shutdown();
  }, 20_000);
});

const SEED = 8;

function seedScriptTurns(turns: readonly { frames: readonly string[] }[]): { frames: string[] }[] {
  return [
    ...Array.from({ length: SEED }, (_, index) => ({
      frames: [...says(`seeded reply ${index}`).frames],
    })),
    ...turns.map((one) => ({ frames: [...one.frames] })),
  ];
}

async function seedHistory(
  runtime: Awaited<ReturnType<typeof createRuntime>>,
  session: Awaited<ReturnType<Awaited<ReturnType<typeof createRuntime>>["sessions"]["create"]>>,
  cred: Awaited<ReturnType<Awaited<ReturnType<typeof createRuntime>>["credentials"]["write"]>>,
  grant: Awaited<ReturnType<Awaited<ReturnType<typeof createRuntime>>["workspace"]["authorize"]>>,
): Promise<void> {
  for (let index = 0; index < SEED; index += 1) {
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: `earlier turn ${index}` }],
      },
      agent: { idempotencyKey: `seed-${index}-${Math.random()}`.replace(".", "-"), mode: "plan" },
    });
    await waitTerminal(run, seen);
  }
}

describe("公开路径：摘要等待期间的暂停是下一个模型边界", () => {
  it("挂起摘要时暂停：释放后实际 paused、零请求；两条转向 resume 后一次请求含摘要和转向", async () => {
    const probe: MemoryHostPrepareProbe = {};
    let release: (text: string) => void = () => undefined;
    let held = false;
    const hung = new Promise<string>((resolve) => {
      release = resolve;
    });
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(
        {
          script: { turns: seedScriptTurns([says("after resume")]) },
          files: { "a.ts": "export const a = 1;\n" },
        },
        probe,
      ),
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
    await seedHistory(runtime, session, cred, grant);
    const prepared = probe.prepareCount ?? 0;
    const seen: ModelEvent[] = [];
    const { run, control } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: `ctl-pause-cp-${Math.random()}`.replace(".", "-"), mode: "plan" },
      history: "session",
      context: { compactAboveTokens: 1 },
      compactor: async () => {
        held = true;
        return hung;
      },
    });
    const runId = run.ref.id;
    const ended = waitTerminal(run, seen);
    await waitUntil("compactor held", () => held);
    expect(probe.prepareCount ?? 0).toBe(prepared);
    control.pause();
    expect(control.state).toBe("pausing");
    release("HELD-SUMMARY");
    await waitState(control, "paused");
    expect(control.state).toBe("paused");
    expect(run.ref.id).toBe(runId);
    expect(seen.some((one) => one.type === "compacted")).toBe(true);
    expect(probe.prepareCount ?? 0).toBe(prepared);
    control.steer({ text: "first steer" });
    control.steer({ text: "second steer" });
    expect(control.queuedSteers).toBe(2);
    control.resume();
    expect((await ended).type).toBe("completed");
    expect(run.ref.id).toBe(runId);
    expect(probe.prepareCount).toBe(prepared + 1);
    const body = probe.bodies?.at(-1) ?? probe.bodyText ?? "";
    expect(body).toContain("HELD-SUMMARY");
    expect(body.indexOf("first steer")).toBeGreaterThanOrEqual(0);
    expect(body.indexOf("second steer")).toBeGreaterThan(body.indexOf("first steer"));
    await runtime.shutdown();
  }, 20_000);

  it("该 paused 边界上取消：零后续请求", async () => {
    const probe: MemoryHostPrepareProbe = {};
    let release: (text: string) => void = () => undefined;
    let held = false;
    const hung = new Promise<string>((resolve) => {
      release = resolve;
    });
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(
        {
          script: { turns: seedScriptTurns([says("should not run")]) },
          files: { "a.ts": "export const a = 1;\n" },
        },
        probe,
      ),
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
    await seedHistory(runtime, session, cred, grant);
    const prepared = probe.prepareCount ?? 0;
    const seen: ModelEvent[] = [];
    const { run, control } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: `ctl-pause-cancel-${Math.random()}`.replace(".", "-"), mode: "plan" },
      history: "session",
      context: { compactAboveTokens: 1 },
      compactor: async () => {
        held = true;
        return hung;
      },
    });
    const ended = waitTerminal(run, seen);
    await waitUntil("compactor held", () => held);
    control.pause();
    release("HELD-SUMMARY");
    await waitState(control, "paused");
    expect(probe.prepareCount ?? 0).toBe(prepared);
    await run.cancel();
    expect((await ended).type).toBe("cancelled");
    expect(control.state).toBe("cancelled");
    expect(probe.prepareCount ?? 0).toBe(prepared);
    await runtime.shutdown();
  }, 20_000);
});

describe("可替换循环的终态守卫", () => {
  it("没发终态就返回：合同失败，不是用户取消，control 同步收口", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const silent: AgentLoop = async () => undefined;
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ script: { turns: [says("should not run")] }, files: {} }, probe),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      slots: { "agent-loop": { implementation: "silent", version: "1", impl: silent } },
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const seen: ModelEvent[] = [];
    const { run, control } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "go" }],
      },
      agent: { idempotencyKey: `loop-silent-${Math.random()}`.replace(".", "-"), mode: "plan" },
    });
    const terminal = await waitTerminal(run, seen);
    expect(terminal.type).toBe("failed");
    expect((terminal as Extract<ModelEvent, { type: "failed" }>).error.code).toBe(
      "AGENT_CONTROL_INVALID",
    );
    expect(run.state).toBe("failed");
    expect(control.state).toBe("failed");
    expect(seen.some((one) => one.type === "cancelled")).toBe(false);
    expect(probe.prepareCount).toBeUndefined();
    await runtime.shutdown();
  }, 20_000);
});
