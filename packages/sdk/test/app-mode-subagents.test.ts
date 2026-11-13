import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type ScenarioPack, type ToolRunner } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

const APP = { appId: "prologue.app-subagents", appVersion: "0.1.0" };

/** 父亲派一个人出去。 */
const dispatch = (args: Record<string, unknown>) => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c${String(args.idempotencyKey)}","name":"dispatch-subagent","input":${JSON.stringify(args)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

/** 调一个包里的工具。 */
const calls = (name: string, args: Record<string, unknown>) => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c-${name}","name":${JSON.stringify(name)},"input":${JSON.stringify(args)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

const says = (text: string) => ({
  frames: [
    `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

/** 一个 App 的业务包：一条只读的业务工具，执行器由 App 提供。 */
function businessPack(looked: unknown[]): { pack: ScenarioPack; executors: Record<string, ToolRunner> } {
  const lookup: ToolRunner = async (input) => {
    looked.push(input.args);
    return "plan-7: three items";
  };
  return {
    executors: { lookup },
    pack: {
      id: "business-actions", version: "1.0.0", source: { kind: "app-embedded" },
      needs: { hostCapabilities: [], executors: ["lookup"] },
      permissions: { tools: ["lookup"], network: [], paths: [] }, memory: { scope: "session", write: "deny" },
      roster: [{ role: "assistant", skills: [], writes: true }], planning: { plannedBy: "assistant", planFirst: false }, config: {},
      tools: [{
        executor: "lookup",
        registration: {
          name: "lookup", version: "1", description: "look up a business record",
          parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false },
          effectKind: "safe-read", gate: "broker", timeoutMs: 5000, idempotency: "none",
        },
      }],
    },
  };
}

interface Ran {
  readonly events: readonly ModelEvent[];
  readonly toolResults: readonly string[];
  readonly children: readonly { readonly workspace?: unknown; readonly childEvents?: readonly string[] }[];
  readonly terminal: ModelEvent | undefined;
}

async function run(input: {
  readonly turns: readonly { readonly frames: readonly string[] }[];
  readonly toolNames?: readonly string[];
  readonly subagents?: Record<string, unknown>;
  readonly looked?: unknown[];
}): Promise<Ran> {
  const looked: unknown[] = input.looked ?? [];
  const { pack, executors } = businessPack(looked);
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({
      network: { model: true },
      script: { turns: input.turns.map(one => ({ frames: [...one.frames] })) },
    }),
    network: { model: true },
    preset: "local-agent",
    rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
  });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const session = await runtime.sessions.create({ pack, executors });
  const { collaboration } = await bound(runtime, session);
  const { run: started } = await runtime.startAgentRun({
    session,
    workspace: "app",
    collaboration,
    ...(input.subagents === undefined ? {} : { subagents: input.subagents }),
    start: {
      protocol: "anthropic-compatible",
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "primary",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "get the plan" }],
    },
    agent: {
      idempotencyKey: `app-${Math.random()}`,
      mode: "build",
      toolNames: [...(input.toolNames ?? ["lookup", "dispatch-subagent", "await-subagents"])],
    },
  });

  const events: ModelEvent[] = [];
  const toolResults: string[] = [];
  await new Promise<void>((resolve) => {
    started.subscribe((event) => {
      events.push(event);
      if (event.type === "tool-result") toolResults.push((event as { readonly text: string }).text);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
    });
  });
  const handles = runtime.subagents.list();
  const childEvents: string[] = [];
  const first = handles[0];
  if (first !== undefined) {
    const childSession = await runtime.sessions.open(first.session);
    for (const event of (await childSession?.replay(first.run)) ?? []) childEvents.push(JSON.stringify(event).slice(0, 220));
  }
  const children = handles.map(one => ({ workspace: one.workspace, childEvents: childEvents as readonly string[] }));
  await runtime.shutdown();
  return { events, toolResults, children, terminal: events.at(-1) };
}

describe("App 模式的有界子代理", () => {
  it("**App 模式的 Run 能派出子代理，孩子用同一个业务工具，不碰任何目录**", { timeout: 20_000 }, async () => {
    const looked: unknown[] = [];
    const { terminal, toolResults, children } = await run({
      looked,
      turns: [
        dispatch({ instruction: "look up record x", idempotencyKey: "child-1", tools: ["lookup"] }),
        calls("lookup", { id: "x" }),
        says("child looked it up"),
        says("done"),
      ],
    });
    expect(terminal?.type).toBe("completed");
    // 孩子的执行器真的跑了，参数就是孩子的输入：包跟着孩子走。
    expect(looked).toEqual([{ id: "x" }]);
    expect(toolResults.join("\n")).toContain("child looked it up");
    // 父亲拿到的是孩子那句话，不是「孩子没跑」或「工具不可用」。
    expect(looked).toEqual([{ id: "x" }]);
    expect(toolResults.join("\n")).toContain("child looked it up");
    // 登记表上只有一个孩子，而且它没有工作区。
    expect(children).toHaveLength(1);
    expect(children[0]?.workspace).toBeUndefined();
  });

  it("**App 模式给子代理要目录＝越权，当场拒**", { timeout: 20_000 }, async () => {
    const { terminal, toolResults } = await run({
      turns: [
        dispatch({ instruction: "look in a folder", idempotencyKey: "child-2", tools: ["lookup"], workspace: "somewhere" }),
        says("done"),
      ],
    });
    expect(terminal?.type).toBe("completed");
    // 拒绝发生在派出那一刻，工具结果把原因带回给模型；不是一个没跑的孩子。
    expect(toolResults.some(one => one.includes("holds no workspace"))).toBe(true);
  });

  it("**App 模式带子目录授权在准入就被拒**", { timeout: 20_000 }, async () => {
    await expect(run({
      turns: [says("should not start")],
      subagents: { workspaces: [{ id: "w", rootRef: { id: "r", revision: 1 } as never }] },
    })).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
  });
});
