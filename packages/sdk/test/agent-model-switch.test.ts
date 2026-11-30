import { describe, expect, it } from "vitest";
import {
  createRuntime,
  isTerminalEventType,
  type AgentControl,
  type AgentControlState,
  type ModelEvent,
  type PrologueError,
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

const A = { protocol: "openai-compatible" as const, endpoint: "https://a.example/v1", model: "m1" };
const B = { protocol: "openai-compatible" as const, endpoint: "https://b.example/v1", model: "m2" };

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

function waitState(control: AgentControl, state: AgentControlState): Promise<void> {
  return new Promise((resolve) => {
    if (control.state === state) {
      resolve();
      return;
    }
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

/** 在第一次工具回执之后的边界停住：那里正是「下一次请求之前」。 */
async function pausedAfterFirstTool(
  turns: readonly { frames: readonly string[] }[],
  params?: { readonly parallelToolCalls?: boolean },
) {
  const { runtime, cred, grant, probe } = await boot(turns);
  const seen: ModelEvent[] = [];
  const { run, control } = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: grant.ref,
    start: {
      ...A,
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "look at a.ts then answer" }],
      ...(params === undefined ? {} : { params }),
    },
    agent: { idempotencyKey: `switch-${Math.random()}`.replace(".", "-"), mode: "plan" },
  });
  const ended = waitTerminal(run, seen);
  await new Promise<void>((resolve) => {
    run.subscribe((event) => {
      if (event.type === "tool-call") {
        control.pause();
        resolve();
      }
    });
  });
  await waitState(control, "paused");
  return { runtime, probe, run, control, seen, ended, cred };
}

describe("中途换模型：下一个模型边界起发往新目标", () => {
  it("暂停在工具回执后的边界换目标：第二次请求是新模型新地址，轨迹保留，账上一条 model-switched", async () => {
    const { runtime, probe, run, control, seen, ended, cred } = await pausedAfterFirstTool([READ_A, says("done")]);
    expect(probe.prepareCount).toBe(1);
    expect(probe.endpoint).toBe(A.endpoint);
    const runId = run.ref.id;

    // B 在另一个来源：开始时那把钥匙不送过去（C-02），给它自己的。
    await control.switchModel({ ...B, credentialRef: cred.ref });
    control.resume();
    expect((await ended).type).toBe("completed");

    // 同一 Run，没有新开。
    expect(run.ref.id).toBe(runId);
    expect(probe.prepareCount).toBe(2);
    expect(probe.endpoint).toBe(B.endpoint);
    const second = JSON.parse(probe.bodies?.[1] ?? "{}") as { model: string; messages: { role: string; content: unknown }[] };
    expect(second.model).toBe("m2");
    // 轨迹保留：第一轮的用户消息和工具回执都在第二次请求里。
    const dumped = JSON.stringify(second.messages);
    expect(dumped).toContain("look at a.ts then answer");
    expect(dumped).toContain("export const a = 1;");
    // 账上一条，且在工具回执之后、终态之前。
    const switched = seen.filter((one) => one.type === "model-switched");
    expect(switched).toHaveLength(1);
    expect(switched[0]).toMatchObject({ from: { protocol: "openai-compatible", model: "m1" }, to: { protocol: "openai-compatible", model: "m2" } });
    const at = seen.indexOf(switched[0]!);
    expect(at).toBeGreaterThan(seen.findIndex((one) => one.type === "tool-result"));
    expect(at).toBeLessThan(seen.length - 1);
    await runtime.shutdown();
  }, 20_000);

  it("边界之前换两次：后一次盖前一次，账上仍只有一条", async () => {
    const { runtime, probe, control, seen, ended, cred } = await pausedAfterFirstTool([READ_A, says("done")]);
    await control.switchModel({ ...B, model: "m2", credentialRef: cred.ref });
    await control.switchModel({ ...B, model: "m3", credentialRef: cred.ref });
    control.resume();
    expect((await ended).type).toBe("completed");
    expect((JSON.parse(probe.bodies?.[1] ?? "{}") as { model: string }).model).toBe("m3");
    const switched = seen.filter((one) => one.type === "model-switched");
    expect(switched).toHaveLength(1);
    expect(switched[0]).toMatchObject({ to: { model: "m3" } });
    await runtime.shutdown();
  }, 20_000);

  it("冻住的 params 新协议不支持：当场拒绝，零变化，原目标照跑", async () => {
    const { runtime, probe, control, seen, ended } = await pausedAfterFirstTool([READ_A, says("done")], {
      parallelToolCalls: false,
    });
    const error = await failure(() =>
      control.switchModel({ protocol: "anthropic-compatible", endpoint: "https://c.example/v1", model: "c1" }),
    );
    expect(error.code).toBe("MODEL_PARAM_UNSUPPORTED");
    expect(error.message).toContain("parallelToolCalls");
    control.resume();
    expect((await ended).type).toBe("completed");
    expect(probe.endpoint).toBe(A.endpoint);
    expect((JSON.parse(probe.bodies?.[1] ?? "{}") as { model: string }).model).toBe("m1");
    expect(seen.some((one) => one.type === "model-switched")).toBe(false);
    await runtime.shutdown();
  }, 20_000);

  it("协议没装：当场拒绝，零变化", async () => {
    const { runtime, probe, control, ended } = await pausedAfterFirstTool([READ_A, says("done")]);
    const error = await failure(() =>
      control.switchModel({ protocol: "gemmy-native" as never, endpoint: "https://g.example/v1", model: "g" }),
    );
    expect(error.code).toBe("MODEL_PROTOCOL_UNSUPPORTED");
    control.resume();
    expect((await ended).type).toBe("completed");
    expect(probe.endpoint).toBe(A.endpoint);
    await runtime.shutdown();
  }, 20_000);

  it("跑已经结束：换目标零变化，报的是「来晚了」", async () => {
    const { runtime, control, ended } = await pausedAfterFirstTool([READ_A, says("done")]);
    control.resume();
    expect((await ended).type).toBe("completed");
    const error = await failure(() => control.switchModel(B));
    expect(error.code).toBe("RUN_NOT_RUNNING");
    await runtime.shutdown();
  }, 20_000);

  it("边界之前取消：排着的换模型作废，不发事件", async () => {
    const { runtime, control, seen, ended } = await pausedAfterFirstTool([READ_A, says("done")]);
    await control.switchModel(B);
    control.stop("cancelled");
    expect((await ended).type).toBe("cancelled");
    expect(seen.some((one) => one.type === "model-switched")).toBe(false);
    await runtime.shutdown();
  }, 20_000);
});
