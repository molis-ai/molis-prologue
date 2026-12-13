import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type PrologueError } from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

/*
 * 对象引用题的种类名单可以跟着这一跑走（`agent.askUserReferenceKinds`）：同一台 Runtime 上，不同项目装的东西不同，
 * 名单由开跑那一刻给，换掉 Runtime 那一份。见 `docs/slices/ask-user-run-reference-kinds.md`。
 */

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const RUNTIME_KINDS = [{ kind: "goal", title: "目标" }];
const RUN_KINDS = [{ kind: "note", title: "笔记" }, { kind: "ext_card", title: "外部卡片" }];

function openaiTool(id: string, name: string, args: Record<string, unknown>) {
  return { frames: [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":${JSON.stringify(id)},"function":{"name":${JSON.stringify(name)},"arguments":${JSON.stringify(JSON.stringify(args))}}}]}}]}\n`,
    "data: [DONE]\n",
  ] };
}
const openaiSays = (text: string) => ({ frames: [`data: {"choices":[{"delta":{"content":${JSON.stringify(text)}}}]}\n`, "data: [DONE]\n"] });

function waitUntil(check: () => boolean, ms = 8_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      if (check()) { clearInterval(timer); resolve(); } else if (Date.now() - start > ms) { clearInterval(timer); reject(new Error("timed out")); }
    }, 5);
  });
}

type RefKinds = { items?: { enum?: string[] }; description?: string };
/** What the provider was told `refKinds` takes, in one request body. */
function refKindsIn(body: string): RefKinds | undefined {
  const tools = (JSON.parse(body) as { tools?: { function: { name: string; parameters: { properties: { questions: { items: { properties: { refKinds?: RefKinds } } } } } } }[] }).tools ?? [];
  return tools.find((one) => one.function.name === "ask-user")?.function.parameters.properties.questions.items.properties.refKinds;
}

async function open(turns: readonly { frames: readonly string[] }[], tool: Record<string, unknown>, hold?: Promise<void>) {
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost({ network: { model: true }, script: { turns }, files: { "a.ts": "export const a = 1;\n" } }, probe);
  if (hold) {
    const prepare = host.prepareModelNetwork.bind(host);
    host.prepareModelNetwork = async (request) => { await hold; return prepare(request); };
  }
  const runtime = await createRuntime({
    app: APP, host, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    config: { tool },
  });
  const credentialRef = (await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } })).ref;
  const rootRef = (await runtime.workspace.authorize({ path: "/project" })).ref;
  const start = async (agent: Record<string, unknown>, session?: Awaited<ReturnType<typeof bound>>) => {
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      ...(session ?? { session: await runtime.sessions.create() }),
      rootRef,
      start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef, messages: [{ role: "user", text: "约个会" }] },
      agent: { idempotencyKey: `kinds-${Math.random()}`, mode: "build", ...agent },
    });
    run.subscribe((event) => seen.push(event));
    const result = () => { const one = seen.find((event) => event.type === "tool-result"); return one && "text" in one ? one.text : undefined; };
    return { run, seen, result };
  };
  return { runtime, probe, start };
}

const failure = async (task: () => Promise<unknown>): Promise<PrologueError> => {
  try { await task(); } catch (error) { return error as PrologueError; }
  throw new Error("expected a failure");
};

describe("ask-user：这一跑自己的对象种类名单", () => {
  const TYPES = ["choice", "reference"];

  it("给了就换掉 Runtime 那一份：模型看到的 refKinds 是这一份，名单外的（包括 Runtime 名单里的）当场失败，不开等待", async () => {
    const { runtime, probe, start } = await open(
      [openaiTool("c1", "ask-user", { why: "?", questions: [{ prompt: "哪个目标", type: "reference", refKinds: ["goal"] }] }), openaiSays("换个问法")],
      { askUserQuestionTypes: TYPES, askUserReferenceKinds: RUNTIME_KINDS },
    );
    try {
      const asked = await start({ toolNames: ["ask-user"], askUserReferenceKinds: RUN_KINDS });
      await waitUntil(() => asked.seen.some((one) => one.type === "tool-result"));
      const told = refKindsIn(probe.bodies![0]!);
      expect(told?.items?.enum).toEqual(["note", "ext_card"]);
      expect(told?.description).toContain("note (笔记), ext_card (外部卡片)");
      expect(told?.description).not.toContain("goal");
      expect(asked.result()).toContain("Question 0 asks for kinds of object this app does not have: goal.");
      expect(asked.result()).toContain("This app has: note (笔记), ext_card (外部卡片).");
      expect(asked.seen.some((one) => one.type === "awaiting-input")).toBe(false);
    } finally {
      await runtime.shutdown();
    }
  });

  it("这一跑名单里的照常问，等待里的题写着它", async () => {
    const { runtime, start } = await open(
      [openaiTool("c1", "ask-user", { why: "?", questions: [{ prompt: "哪张卡片", type: "reference", refKinds: ["ext_card"] }] }), openaiSays("done")],
      { askUserQuestionTypes: TYPES, askUserReferenceKinds: RUNTIME_KINDS },
    );
    try {
      const asked = await start({ toolNames: ["ask-user"], askUserReferenceKinds: RUN_KINDS });
      await waitUntil(() => asked.seen.some((one) => one.type === "awaiting-input" || one.type === "tool-result"));
      const event = asked.seen.find((one) => one.type === "awaiting-input") as Extract<ModelEvent, { type: "awaiting-input" }> | undefined;
      expect(event, asked.result()).toBeDefined();
      expect(runtime.effects.pendings.get(event!.pendingRef)!.questions[0]).toMatchObject({ type: "reference", refKinds: ["ext_card"] });
    } finally {
      await runtime.shutdown();
    }
  });

  it("不给就照旧：Runtime 有名单用 Runtime 的，没名单就是任意字符串", async () => {
    const listed = await open([openaiSays("ok")], { askUserQuestionTypes: TYPES, askUserReferenceKinds: RUNTIME_KINDS });
    try {
      const plain = await listed.start({ toolNames: ["ask-user"] });
      await waitUntil(() => plain.seen.some((one) => one.type === "completed"));
      expect(refKindsIn(listed.probe.bodies![0]!)?.items?.enum).toEqual(["goal"]);
    } finally {
      await listed.runtime.shutdown();
    }
    const free = await open([openaiSays("ok")], { askUserQuestionTypes: TYPES });
    try {
      const plain = await free.start({ toolNames: ["ask-user"] });
      await waitUntil(() => plain.seen.some((one) => one.type === "completed"));
      expect(refKindsIn(free.probe.bodies![0]!)?.items).toEqual({ type: "string" });
    } finally {
      await free.runtime.shutdown();
    }
  });

  it("名单写坏、或 Runtime 没开对象引用题：开跑当场 AGENT_START_INVALID，一次都不调模型", async () => {
    const { runtime, probe, start } = await open([openaiSays("never")], { askUserQuestionTypes: TYPES, questionnaire: { maxAppRefKinds: 100, maxRefKindChars: 64 } });
    try {
      const many = Array.from({ length: 101 }, (_, index) => ({ kind: `k${String(index)}`, title: "x" }));
      for (const kinds of [[], [{ kind: "note", title: "笔记" }, { kind: "note", title: "又一个" }], [{ kind: "no\nte", title: "笔记" }],
        [{ kind: "note", title: "第一行\n第二行" }], [{ kind: "note", title: " " }], [{ kind: "x".repeat(65), title: "x" }], [{ kind: "note" }], many]) {
        const error = await failure(() => start({ toolNames: ["ask-user"], askUserReferenceKinds: kinds }));
        expect(error.code, JSON.stringify(kinds).slice(0, 80)).toBe("AGENT_START_INVALID");
      }
      expect(probe.bodies ?? []).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
    const choiceOnly = await open([openaiSays("never")], { askUserQuestionTypes: ["choice"] });
    try {
      const error = await failure(() => choiceOnly.start({ toolNames: ["ask-user"], askUserReferenceKinds: RUN_KINDS }));
      expect(error.code).toBe("AGENT_START_INVALID");
      expect(error.message).toContain('"reference"');
      expect(choiceOnly.probe.bodies ?? []).toEqual([]);
    } finally {
      await choiceOnly.runtime.shutdown();
    }
  });

  it("父 Run 从无包起步，首次挂包只约束下次启动，不改变已冻结的子任务题型", async () => {
    let release!: () => void;
    const hold = new Promise<void>((resolve) => { release = resolve; });
    const { runtime, probe, start } = await open([
      openaiTool("c1", "dispatch-subagent", { instruction: "问一下用哪张卡片", idempotencyKey: "child1", tools: ["ask-user"] }),
      openaiSays("child done"),
      openaiSays("parent done"),
    ], { askUserReferenceKinds: RUNTIME_KINDS }, hold);
    try {
      const binding = await bound(runtime);
      const parent = await start({ askUserReferenceKinds: RUN_KINDS }, binding);
      await runtime.sessions.open(binding.session.ref, {
        pack: {
          id: "acme.onlychoice",
          permissions: { tools: [], network: [], paths: [] },
          memory: { scope: "session", write: "deny" },
          needs: { hostCapabilities: [] },
          config: { tool: { askUserQuestionTypes: ["choice"] } },
          tools: [],
        },
        executors: {},
      });
      release();
      await waitUntil(() => parent.seen.some((one) => one.type === "completed" || one.type === "failed"));
      expect(probe.bodies).toHaveLength(3);
      expect(refKindsIn(probe.bodies![1]!)?.items?.enum).toEqual(["note", "ext_card"]);
      expect(parent.seen.some((one) => one.type === "completed")).toBe(true);
      const error = await failure(() => start({ askUserReferenceKinds: RUN_KINDS }, binding));
      expect(error.code).toBe("AGENT_START_INVALID");
    } finally {
      release();
      await runtime.shutdown();
    }
  });

  it("派出去的子任务沿用父亲这一跑的名单", async () => {
    const { runtime, probe, start } = await open([
      openaiTool("c1", "dispatch-subagent", { instruction: "问一下用哪张卡片", idempotencyKey: "child1", tools: ["ask-user"] }),
      openaiSays("child done"),
      openaiSays("parent done"),
    ], { askUserQuestionTypes: TYPES, askUserReferenceKinds: RUNTIME_KINDS });
    try {
      const parent = await start({ askUserReferenceKinds: RUN_KINDS }, await bound(runtime));
      await waitUntil(() => parent.seen.some((one) => one.type === "completed" || one.type === "failed"));
      const bodies = probe.bodies ?? [];
      expect(bodies.length).toBeGreaterThanOrEqual(2);
      expect(refKindsIn(bodies[1]!)?.items?.enum, "the child's first request").toEqual(["note", "ext_card"]);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("问卷上界（config.tool.questionnaire）在开跑这一侧也生效，只认 App / Runtime 那一层（113-7 R4-09）", () => {
  const TYPES = ["choice", "reference"];
  const many = (n: number) => Array.from({ length: n }, (_, index) => ({ kind: `k${String(index)}`, title: `种类 ${String(index)}` }));

  it("admits caller-supplied reference lists without implicit kind count or length cutoffs", async () => {
    const { runtime, start } = await open([openaiSays("好")], { askUserQuestionTypes: TYPES });
    try {
      const kinds = [...many(120), { kind: "complex-id".repeat(10), title: "display".repeat(10) }];
      const { run } = await start({ toolNames: ["ask-user"], askUserReferenceKinds: kinds });
      expect(run).toBeDefined();
    } finally { await runtime.shutdown(); }
  });

  it("开跑给的种类名单按 Runtime 配的上界核：配到 100 种拒，配到 150 种就收", async () => {
    const plain = await open([openaiSays("好")], { askUserQuestionTypes: TYPES, questionnaire: { maxAppRefKinds: 100, maxRefKindChars: 64 } });
    try {
      expect((await failure(() => plain.start({ toolNames: ["ask-user"], askUserReferenceKinds: many(120) }))).code).toBe("AGENT_START_INVALID");
    } finally { await plain.runtime.shutdown(); }
    const wide = await open([openaiSays("好")], { askUserQuestionTypes: TYPES, questionnaire: { maxAppRefKinds: 150 } });
    try {
      const { run } = await wide.start({ toolNames: ["ask-user"], askUserReferenceKinds: many(120) });
      expect(run).toBeDefined();
    } finally { await wide.runtime.shutdown(); }
  });

  it("场景包里写的 tool.questionnaire 不生效：仍按 App / Runtime 那一份核", async () => {
    const { runtime, start } = await open([openaiSays("好")], { askUserQuestionTypes: TYPES, questionnaire: { maxAppRefKinds: 100, maxRefKindChars: 64 } });
    try {
      const session = await runtime.sessions.create({
        pack: {
          id: "acme.questionnaire",
          permissions: { tools: [], network: [], paths: [] },
          memory: { scope: "session", write: "deny" },
          needs: { hostCapabilities: [] },
          config: { tool: { questionnaire: { maxAppRefKinds: 150 } } },
          tools: [],
        },
        executors: {},
      });
      expect((await failure(() => start({ toolNames: ["ask-user"], askUserReferenceKinds: many(120) }, { session } as never)))
        .code).toBe("AGENT_START_INVALID");
    } finally { await runtime.shutdown(); }
  });

  const packWithKinds = (id: string, kinds: readonly { kind: string; title: string }[]) => ({
    pack: {
      id,
      permissions: { tools: [], network: [], paths: [] },
      memory: { scope: "session" as const, write: "deny" as const },
      needs: { hostCapabilities: [] },
      config: { tool: { askUserReferenceKinds: kinds } },
      tools: [],
    },
    executors: {},
  });

  it("uses the session's question shape on the wire, with the Run's own reference kinds", async () => {
    const { runtime, probe, start } = await open([openaiTool("c1", "ask-user", {
      why: "?", questions: [{ type: "reference", prompt: "?", refKinds: ["goal"] }],
    }), openaiSays("done")], {});
    const binding = packWithKinds("acme.project-forms", RUNTIME_KINDS);
    try {
      const session = await runtime.sessions.create({ ...binding, pack: { ...binding.pack, config: { tool: {
        ...binding.pack.config.tool, askUserQuestionTypes: ["choice", "reference", "text"],
      } } } });
      const asked = await start({ toolNames: ["ask-user"], askUserReferenceKinds: RUN_KINDS }, { session } as never);
      await waitUntil(() => asked.seen.some(e => e.type === "tool-result" || e.type === "awaiting-input"));
      expect(refKindsIn(probe.bodies![0]!)?.items?.enum).toEqual(["note", "ext_card"]);
      expect(asked.result()).toContain("this app does not have: goal");
    } finally { await runtime.shutdown(); }
  });

  it.each([true, false])("honors text limit setting %s without weakening the App ceiling", async allowed => {
    const { runtime, probe, start } = await open([openaiTool("c1", "ask-user", {
      why: "?", questions: [{ type: "text", prompt: "?", maxLength: 2 }],
    }), openaiSays("done")], { askUserQuestionTypes: ["choice", "text"], allowModelTextLimit: allowed, questionnaire: { maxTextChars: 4 } });
    try {
      const asked = await start({ toolNames: ["ask-user"] });
      await waitUntil(() => asked.seen.some(e => e.type === "awaiting-input"));
      const event = asked.seen.find(e => e.type === "awaiting-input")!;
      const fields = JSON.parse(probe.bodies![0]!).tools[0].function.parameters.properties.questions.items.properties;
      expect("maxLength" in fields).toBe(allowed);
      const answer = (value: string) => runtime.effects.answer(event.pendingRef, { kind: "questionnaire", answers: [{ question: 0, value }] });
      await expect(answer("12345")).rejects.toMatchObject({ code: "PENDING_KIND_MISMATCH" });
      if (allowed) await expect(answer("123")).rejects.toMatchObject({ code: "PENDING_KIND_MISMATCH" });
      await answer(allowed ? "12" : "1234");
      await waitUntil(() => asked.seen.some(e => e.type === "completed"));
      expect(JSON.parse(asked.result()!).picked[0].value).toBe(allowed ? "12" : "1234");
    } finally { await runtime.shutdown(); }
  });

  it("场景包的种类名单按 App 放宽后的上界核：App 配到 150，包给 120 种照收", async () => {
    const { runtime, start } = await open([openaiSays("好")],
      { askUserQuestionTypes: TYPES, questionnaire: { maxAppRefKinds: 150 } });
    try {
      const session = await runtime.sessions.create(packWithKinds("acme.wide-kinds", many(120)) as never);
      // 原来包这一层按缺省上界（100 种）核，在这里就被拒了。
      const { run } = await start({ toolNames: ["ask-user"] }, { session } as never);
      expect(run).toBeDefined();
    } finally { await runtime.shutdown(); }
  });

  it("场景包的种类名单按 App 收紧后的上界核：App 收到 3，包给 10 种被拒（包压不过 App）", async () => {
    const { runtime, start } = await open([openaiSays("好")],
      { askUserQuestionTypes: TYPES, questionnaire: { maxAppRefKinds: 3 } });
    try {
      const error = await failure(async () => {
        const session = await runtime.sessions.create(packWithKinds("acme.narrow-kinds", many(10)) as never);
        await start({ toolNames: ["ask-user"] }, { session } as never);
      });
      expect(error.code).toBe("RUNTIME_OPTIONS_INVALID");
      expect(error.message).toContain("askUserReferenceKinds");
    } finally { await runtime.shutdown(); }
  });
});

