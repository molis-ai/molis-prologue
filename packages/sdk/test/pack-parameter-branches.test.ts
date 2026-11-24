import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type ModelEvent,
  type PackParameterBranches,
  type Runtime,
  type ScenarioPack,
  type Session,
  type ToolRunner,
} from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const call = (id: string, name: string, args: unknown) => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(
      args,
    )}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});
const done = {
  frames: [
    'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"ok"}}\n',
    'data: {"type":"message_stop"}\n',
  ],
};

/** 和 App 的网关同一个形状：身份一个字符串，`input` 什么都收。 */
const GENERIC_INPUT = {
  description: "The input for the chosen thing.",
  type: ["object", "array", "string", "number", "boolean", "null"],
};
const LOOKUP_PARAMETERS = {
  type: "object",
  properties: { thing: { type: "string" }, input: GENERIC_INPUT },
  required: ["thing", "input"],
  additionalProperties: false,
};
const ORDER_BRANCH = {
  title: "orders.read@1",
  type: "object",
  properties: { order_id: { type: "string" }, include_lines: { type: "boolean" } },
  required: ["order_id"],
  additionalProperties: false,
};

function pack(id = "acme-gateway"): ScenarioPack {
  return {
    id,
    version: "1.0.0",
    source: { kind: "app-embedded" },
    permissions: { tools: ["acme-lookup"], network: [], paths: [] },
    memory: { scope: "session", write: "deny" },
    needs: { hostCapabilities: [], executors: ["acme.lookup"] },
    roster: [{ role: "planner", skills: [], writes: false }],
    planning: { plannedBy: "planner", planFirst: true },
    config: {},
    tools: [
      {
        registration: {
          name: "acme-lookup",
          version: "1",
          description: "Look one thing up by its id.",
          parameters: LOOKUP_PARAMETERS,
          effectKind: "safe-read",
          timeoutMs: 1_000,
          idempotency: "pure",
        },
        executor: "acme.lookup",
      },
    ],
  };
}

async function bench(deferBeyond?: number) {
  const turns: { readonly frames: readonly string[] }[] = [];
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost({ network: { model: true }, script: { turns } }, probe);
  const runtime: Runtime = await createRuntime({
    app: APP,
    host,
    network: { model: true },
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    ...(deferBeyond === undefined ? {} : { config: { tool: { deferToolSchemasBeyond: deferBeyond } } }),
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }] as NonNullable<
      Parameters<typeof createRuntime>[0]["rules"]
    >,
  });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  return { runtime, turns, probe, cred, grant };
}

type Bench = Awaited<ReturnType<typeof bench>>;
type SentTool = { name: string; description: string; input_schema?: Record<string, unknown> };

async function run(kit: Bench, session: Session): Promise<{ events: ModelEvent[]; requests: SentTool[][] }> {
  const before = kit.probe.bodies?.length ?? 0;
  const { run: started } = await kit.runtime.startAgentRun({
    session,
    rootRef: kit.grant.ref,
    start: {
      protocol: "anthropic-compatible",
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "primary",
      credentialRef: kit.cred.ref,
      messages: [{ role: "user", text: "look it up" }],
    },
    agent: { idempotencyKey: `branches-${Math.random()}`, mode: "build" },
  });
  const events: ModelEvent[] = [];
  await new Promise<void>((resolve) => {
    started.subscribe((event) => {
      events.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
    });
  });
  const requests = (kit.probe.bodies ?? []).slice(before).map(
    (raw) => (JSON.parse(raw) as { tools?: SentTool[] }).tools ?? [],
  );
  return { events, requests };
}

const lookupIn = (request: readonly SentTool[]) => request.find((one) => one.name === "acme-lookup");
const inputOf = (request: readonly SentTool[]) =>
  (lookupIn(request)?.input_schema?.properties as Record<string, unknown> | undefined)?.input;

function executors(seen: Readonly<Record<string, unknown>>[], also?: () => void): Record<string, ToolRunner> {
  return {
    "acme.lookup": async (input) => {
      seen.push(input.args);
      also?.();
      return "looked up";
    },
  };
}

describe("会话给自己包里的工具参数加分支", () => {
  it("**只这一条会话的声明多了分支**：同一个包的另一条会话照登记时那一份", async () => {
    const kit = await bench();
    kit.turns.push(done, done);
    const branches: PackParameterBranches = () => ({ input: [ORDER_BRANCH] });
    const typed = await kit.runtime.sessions.create({ pack: pack(), executors: executors([]), parameterBranches: branches });
    const plain = await kit.runtime.sessions.create({ pack: pack(), executors: executors([]) });

    const one = await run(kit, typed);
    expect(inputOf(one.requests[0] ?? [])).toEqual({ description: GENERIC_INPUT.description, anyOf: [ORDER_BRANCH, GENERIC_INPUT] });
    // 顶层的参数名和必填项不变：Tool 那道门核的正是这两样。
    const sent = lookupIn(one.requests[0] ?? [])?.input_schema;
    expect(Object.keys((sent?.properties ?? {}) as object).sort()).toEqual(["input", "thing"]);
    expect(sent?.required).toEqual(["thing", "input"]);
    expect(sent?.additionalProperties).toBe(false);

    const other = await run(kit, plain);
    expect(lookupIn(other.requests[0] ?? [])?.input_schema).toEqual(LOOKUP_PARAMETERS);
    await kit.runtime.shutdown();
  }, 30_000);

  it("**每次组请求时现问**：一跑之中分支变了，下一次请求就带新的", async () => {
    const kit = await bench();
    kit.turns.push(call("c1", "acme-lookup", { thing: "orders.read@1", input: { order_id: "o-1" } }), done);
    const known: Readonly<Record<string, unknown>>[] = [];
    const session = await kit.runtime.sessions.create({
      pack: pack(),
      // 工具跑完才知道这一样长什么样：像 App 的「找过之后才声明」。
      executors: executors([], () => known.push(ORDER_BRANCH)),
      parameterBranches: () => ({ input: known }),
    });
    const { events, requests } = await run(kit, session);
    expect(events.at(-1)?.type).toBe("completed");
    expect(requests).toHaveLength(2);
    // 一份都没有的时候不包一层 anyOf。
    expect(inputOf(requests[0] ?? [])).toEqual(GENERIC_INPUT);
    expect(inputOf(requests[1] ?? [])).toEqual({ description: GENERIC_INPUT.description, anyOf: [ORDER_BRANCH, GENERIC_INPUT] });
    await kit.runtime.shutdown();
  }, 30_000);

  it("**调用照旧按登记核**：分支以外的写法照样执行，登记不收的照样拒", async () => {
    const kit = await bench();
    kit.turns.push(
      // 不合分支（没有 order_id），登记那一份收：照样执行。
      call("c1", "acme-lookup", { thing: "else.read@1", input: "plain text" }),
      // 少了登记里必填的 `input`：照样拒，有分支也一样。
      call("c2", "acme-lookup", { thing: "orders.read@1" }),
      done,
    );
    const seen: Readonly<Record<string, unknown>>[] = [];
    const session = await kit.runtime.sessions.create({
      pack: pack(),
      executors: executors(seen),
      parameterBranches: () => ({ input: [ORDER_BRANCH] }),
    });
    const { events } = await run(kit, session);
    expect(seen).toEqual([{ thing: "else.read@1", input: "plain text" }]);
    const results = events.filter((one) => one.type === "tool-result").map((one) => JSON.stringify(one));
    expect(results.some((one) => one.includes("looked up"))).toBe(true);
    expect(results.some((one) => one.includes("requires") && one.includes("input"))).toBe(true);
    await kit.runtime.shutdown();
  }, 30_000);

  it("**只问这一条会话自己包里的工具**：系统工具和直接登记的都不问", async () => {
    const kit = await bench();
    kit.turns.push(done, done);
    kit.runtime.tools.register({
      name: "calendar-list-events",
      version: "1",
      description: "List events on the calendar.",
      parameters: { type: "object", properties: { who: { type: "string" } }, required: ["who"], additionalProperties: false },
      effectKind: "safe-read",
      timeoutMs: 1_000,
      idempotency: "pure",
    });
    const asked: string[] = [];
    const session = await kit.runtime.sessions.create({
      pack: pack(),
      executors: executors([]),
      parameterBranches: (tool) => {
        asked.push(tool);
        return undefined;
      },
    });
    const { requests } = await run(kit, session);
    expect(new Set(asked)).toEqual(new Set(["acme-lookup"]));
    // 返回 `undefined` 就是登记时那一份，一个字不改。
    expect(lookupIn(requests[0] ?? [])?.input_schema).toEqual(LOOKUP_PARAMETERS);
    expect(requests[0]?.some((one) => one.name === "calendar-list-events")).toBe(true);
    await kit.runtime.shutdown();
  }, 30_000);

  it("**点了登记里没有的参数就整体失败**，不悄悄丢掉：开跑时就错的起不来，跑到一半错的那一跑失败", async () => {
    const kit = await bench();
    kit.turns.push(done);
    const wrong = await kit.runtime.sessions.create({
      pack: pack(),
      executors: executors([]),
      parameterBranches: () => ({ payload: [ORDER_BRANCH] }),
    });
    const refused = await run(kit, wrong).then(
      () => undefined,
      (error: unknown) => error as { code?: string; message?: string },
    );
    expect(refused?.code).toBe("SCENARIO_PACK_INVALID");
    expect(refused?.message).toContain("payload");
    expect(kit.probe.bodies ?? []).toHaveLength(0);

    kit.turns.length = 0;
    kit.turns.push(call("c1", "acme-lookup", { thing: "orders.read@1", input: {} }), done);
    let broken = false;
    const later = await kit.runtime.sessions.create({
      pack: pack(),
      executors: executors([], () => (broken = true)),
      parameterBranches: () => (broken ? { payload: [ORDER_BRANCH] } : undefined),
    });
    const { events, requests } = await run(kit, later);
    const last = events.at(-1) as { type: string; error?: { code?: string } } | undefined;
    expect(last?.type).toBe("failed");
    expect(last?.error?.code).toBe("SCENARIO_PACK_INVALID");
    // 第二次请求没有发出去。
    expect(requests).toHaveLength(1);
    await kit.runtime.shutdown();
  }, 30_000);

  it("**延后了也一样**：`find-tools` 交出的形状和之后声明的都带着分支", async () => {
    const kit = await bench(3);
    kit.turns.push(call("f1", "find-tools", { query: "lookup" }), done);
    const session = await kit.runtime.sessions.create({
      pack: pack(),
      executors: executors([]),
      parameterBranches: () => ({ input: [ORDER_BRANCH] }),
    });
    const { events, requests } = await run(kit, session);
    expect(lookupIn(requests[0] ?? [])).toBeUndefined();
    const found = events.find((one) => one.type === "tool-result") as { text?: string } | undefined;
    expect(found?.text).toContain("orders.read@1");
    expect(inputOf(requests[1] ?? [])).toEqual({ description: GENERIC_INPUT.description, anyOf: [ORDER_BRANCH, GENERIC_INPUT] });
    await kit.runtime.shutdown();
  }, 30_000);
});
