import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createServer, type Server } from "node:http";
import { createHash } from "node:crypto";
import { appendFile } from "node:fs/promises";
import { afterEach, describe, expect, it, beforeEach } from "vitest";
import {
  createRuntime,
  isTerminalEventType,
  validateQuestionnaireAnswer,
  createLineExporter,
  type ModelEvent,
  type PrologueHost,
  type Run,
  type Runtime,
  type PendingQuestion,
  type AuditEntry,
} from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { useNodeFixture, scriptedNodeHost } from "./support/node-fixture.js";

/**
 * Agent 循环在真实 Node Host 上（真盘、真定时器、本机 HTTP）：自节奏休眠、带类型的问卷跨重启、旧观察微压缩、
 * 工具并发、Turn 级变更摘要、exporter 槽。
 * 每个顶层 describe 对应合并前的一个 `<名字>.live.test.ts`（名字即原文件名），同名的 `<名字>.test.ts` 是它在内存 Host 上的那一半。
 */

describe("composed tool receipts on Node", () => {
  const { temp, runtimes } = useNodeFixture();
  it.each(["run-script", "invoke-skill"])("keeps the committed write visible if the %s summary cannot be stored", async name => {
    const root = temp("receipt-project-");
    writeFileSync(join(root, "data"), "readable".repeat(160));
    const args = name === "run-script"
      ? { steps: [{ id: "persist", call: "write", args: { path: { literal: "saved.txt" }, text: { literal: "once" } } }],
          result: { literal: "R".repeat(60_000) } }
      : { skill: "save-and-read" };
    const fn = { name, arguments: JSON.stringify(args) };
    const sent: string[] = [];
    const host = scriptedNodeHost(temp("receipt-store-"), [
      [`data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "one", function: fn }] } }] })}\n`, "data: [DONE]\n"],
      ['data: {"choices":[{"index":0,"delta":{"content":"done"}}]}\n', "data: [DONE]\n"],
    ]);
    const prepare = host.prepareModelNetwork.bind(host);
    host.prepareModelNetwork = async request => {
      sent.push(new TextDecoder().decode(request.body));
      return prepare(request);
    };
    const runtime = await createRuntime({ host, app: { appId: "prologue.receipts", appVersion: "1.0.0" }, preset: "local-agent",
      network: { model: true }, posture: { sandbox: "workspace-write" },
      config: { resource: { publish: { maxBytes: name === "run-script" ? 45_000 : 2200 } }, tool: { observation: { maxBytes: 2000 } } },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } },
        { source: "user", effect: "allow", kinds: ["local_write"] }] });
    runtimes.push(runtime);
    if (name === "invoke-skill") runtime.skills.register({ id: "save-and-read", label: "Save and read", tools: ["write", "read"],
      recipe: { steps: [
        { id: "persist", tool: "write", args: { path: "saved.txt", text: "once" } },
        { id: "first", tool: "read", args: { path: "data" } },
        { id: "second", tool: "read", args: { path: "data" } },
      ] } });
    const grant = await runtime.workspace.authorize({ path: root });
    const cred = await runtime.credentials.write({ label: "local", secret: { plaintext: new TextEncoder().encode("local") } });
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(), rootRef: grant.ref,
      start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions",
        model: "primary", credentialRef: cred.ref, messages: [{ role: "user", text: "save once" }] },
      agent: { idempotencyKey: "save-once", mode: "build" },
    });
    const seen: ModelEvent[] = [];
    await new Promise<void>(resolve => run.subscribe(event => { seen.push(event); if (isTerminalEventType(event.type)) resolve(); }));
    expect(readFileSync(join(root, "saved.txt"), "utf8")).toBe("once");
    expect(seen.at(-1)?.type).toBe("completed");
    const result = seen.find(event => event.type === "tool-result" && event.name === name);
    expect(result).toMatchObject({ outcome: "returned", truncated: true });
    for (const text of [result?.type === "tool-result" ? result.text : "", sent[1]]) {
      expect(text).toContain("RESOURCE_LIMIT_EXCEEDED");
      expect(text).toContain(name === "run-script" ? "1 step" : "3 steps");
      expect(text).toContain("persist");
      expect(text).toContain("Do not repeat");
    }
  });
});

describe("agent-sleep", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
  const { temp, runtimes } = useNodeFixture();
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
    const runtime = await openForInspection({ app: APP, host, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" } });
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
});

describe("ask-user-fields", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
  const TYPES = ["choice", "text", "number", "date", "datetime", "reference"] as const;

  const QUESTIONS: readonly PendingQuestion[] = [
    { index: 0, id: "day", type: "date", prompt: "哪一天？", options: [], min: "2026-10-12" },
    { index: 1, id: "minutes", type: "number", prompt: "多久？", options: [], integer: true, min: 15, max: 120, default: 30 },
    { index: 2, id: "goal", type: "reference", prompt: "关联哪个 Goal？", options: [], refKinds: ["goal"] },
    { index: 3, id: "format", prompt: "方式？", options: [{ index: 0, label: "线上", description: "人少", recommended: true }, { index: 1, label: "线下" }] },
  ];

  /**
   * 真实 Node Host、真实磁盘：带类型的问卷落盘，关掉 Runtime，换一个读回来，
   * 原题原样、照样答得动；答完再换一个，读到的是已结束的那一笔和它的值。
   */
  describe("带类型的问卷在真实 Node Host 上跨重启", () => {
    let store: string;

    beforeEach(() => {
      store = mkdtempSync(join(tmpdir(), "prologue-ask-fields-"));
    });
    afterEach(() => {
      rmSync(store, { recursive: true, force: true });
    });

    async function boot(): Promise<Runtime> {
      return openForInspection({ app: APP, host: createNodeHost({ storageRoot: store }), config: { tool: { askUserQuestionTypes: [...TYPES] } } });
    }

    it("omits the disabled model limit on the wire, ignores a forced limit and replays the long original", async () => {
      const question = { why: "collect the brief", questions: [{ prompt: "brief", type: "text", maxLength: 2, multiline: true }] };
      const sent: string[] = [];
      const scripted = scriptedNodeHost(store, [
        [`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "q1",
          function: { name: "ask-user", arguments: JSON.stringify(question) } }] } }] })}\n`, "data: [DONE]\n"],
        ['data: {"choices":[{"delta":{"content":"done"}}]}\n', "data: [DONE]\n"],
      ]);
      const host: PrologueHost = { ...scripted, async prepareModelNetwork(input) {
        sent.push(new TextDecoder().decode(input.body));
        return scripted.prepareModelNetwork(input);
      } };
      const rt = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true },
        config: { tool: { askUserQuestionTypes: ["choice", "text"], allowModelTextLimit: false } } });
      const value = "  first\n" + "长文本".repeat(1050) + "\n\n尾行  ";
      const session = await rt.sessions.create();
      let active!: Run;
      try {
        const credentialRef = (await rt.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("test-only") } })).ref;
        active = (await rt.startAgentRun({ session, start: {
          protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions",
          model: "m", credentialRef, messages: [{ role: "user", text: "ask" }],
        }, agent: { mode: "build", toolNames: ["ask-user"] } })).run;
        let ready!: (event: ModelEvent) => void;
        const first = new Promise<ModelEvent>(resolve => { ready = resolve; });
        const end = new Promise<ModelEvent>(resolve => active.subscribe(e => {
          if (e.type === "awaiting-input" || e.type === "tool-result" || isTerminalEventType(e.type)) ready(e);
          if (isTerminalEventType(e.type)) resolve(e);
        }));
        const event = await first;
        const fn = JSON.parse(sent[0]!).tools[0].function;
        expect(fn.name).toBe("ask-user");
        const fields = fn.parameters.properties.questions.items.properties;
        expect(fields.type.enum).toEqual(["choice", "text"]);
        expect(fields.multiline.type).toBe("boolean");
        expect(fields).not.toHaveProperty("maxLength");
        if (event.type !== "awaiting-input") throw new Error("a typed question must wait for the user");
        expect(rt.effects.pendings.get(event.pendingRef)?.questions[0]).not.toHaveProperty("maxLength");
        // A real transactional refusal on this isolated database. The caller must see it, with no partial answer.
        const db = new DatabaseSync(join(store, "records.sqlite"));
        try {
          db.exec("CREATE TRIGGER refuse_answer BEFORE INSERT ON records WHEN NEW.kind LIKE '%pendings' BEGIN SELECT RAISE(ABORT,'refused answer'); END");
          try {
            await expect(rt.effects.answer(event.pendingRef, { kind: "questionnaire", answers: [{ question: 0, value: value + " rejected" }] }))
              .rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
            expect(rt.effects.pendings.get(event.pendingRef)?.state).toBe("open");
            expect(sent).toHaveLength(1);
          } finally { db.exec("DROP TRIGGER refuse_answer"); }
        } finally { db.close(); }
        await rt.effects.answer(event.pendingRef, { kind: "questionnaire", answers: [{ question: 0, value }] });
        expect((await end).type).toBe("completed");
        const answer = JSON.parse(sent[1]!).messages.find((m: { role: string }) => m.role === "tool");
        expect(JSON.parse(answer.content).picked[0].value).toBe(value);
      } finally { await rt.shutdown(); }

      const reopened = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }) });
      try {
        const events = await (await reopened.sessions.open(session.ref))!.replay(active.ref);
        const response = events.find(event => event.type === "tool-result");
        expect(JSON.parse(response!.text).picked[0].value).toBe(value);
      } finally { await reopened.shutdown(); }
    });

    it("applies an explicit answer budget beyond one million and restores the full original", async () => {
      const original = "begin\n" + "计划".repeat(510000) + "\nend";
      const rt = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: store }),
        config: { tool: { questionnaire: { maxTextChars: original.length } } } });
      try {
        const pending = await effectOwner(rt).pendings.open({ kind: "questionnaire", why: "brief",
          questions: [{ type: "text", prompt: "text", index: 0, options: [], default: "initial" }], ttlMs: 60000 }, await rt.readClock());
        const answer = (value: string) => rt.effects.answer(pending.ref, { kind: "questionnaire", answers: [{ question: 0, value }] });
        await expect(answer(original + "!")).rejects.toMatchObject({ code: "PENDING_KIND_MISMATCH" });
        expect((await answer(original)).picked?.[0]?.value === original).toBe(true);
        await rt.shutdown();
        const second = await boot();
        try {
          const restored = await second.effects.pendings.read(pending.ref);
          expect(restored?.state).toBe("settled");
          const settlement = await effectOwner(second).pendings.readSettlement(pending.ref);
          expect(settlement?.picked?.[0]?.value === original).toBe(true);
        } finally { await second.shutdown(); }
      } finally { await rt.shutdown(); }
    });

    it.each([true, false])("keeps the original open-question budgets across restart (limited %s)", async limited => {
      const limits = { maxTextChars: 4, maxOtherChars: 4, maxReferences: 1, maxReferenceChars: 4 };
      const start = (capped: boolean) => openForInspection({ app: APP, host: createNodeHost({ storageRoot: store }),
        ...(capped && { config: { tool: { questionnaire: limits } } }) });
      const first = await start(limited);
      const questions = [
        { index: 0, type: "text", prompt: "name", options: [] },
        { index: 1, type: "choice", prompt: "role", options: [{ index: 0, label: "cat" }], allowOther: true },
        { index: 2, type: "reference", prompt: "item", options: [], multiple: true, refKinds: ["project"] },
        { index: 3, type: "reference", prompt: "label", options: [], refKinds: ["project"] },
      ] as const;
      const pending = await effectOwner(first).pendings.open({ kind: "questionnaire", why: "prepare", questions,
        ttlMs: 60000 }, await first.readClock());
      const ref = { kind: "project", id: "x", label: "item" };
      const input = (long: boolean) => {
        const value = long ? "extra" : "text";
        return [{ question: 0, value }, { question: 1, indexes: [], other: value },
          { question: 2, value: long ? [ref, { ...ref, id: "y" }] : [ref] },
          { question: 3, value: [{ ...ref, label: value }] }];
      };
      const problems = validateQuestionnaireAnswer(pending.questions, input(true));
      await first.shutdown();
      const second = await start(!limited);
      try {
        const restored = (await second.effects.pendings.read(pending.ref))!;
        const rejected = validateQuestionnaireAnswer(restored.questions, input(true));
        const submit = (long: boolean) => second.effects.answer(pending.ref, { kind: "questionnaire", answers: input(long) });
        if (limited) await expect(submit(true)).rejects.toMatchObject({ code: "PENDING_KIND_MISMATCH" });
        expect((await submit(!limited)).picked?.[0]?.value).toBe(limited ? "text" : "extra");
        expect(problems.map(issue => issue.question)).toEqual(limited ? [0, 1, 2, 3] : []);
        expect(rejected).toEqual(problems);
        expect(restored.questions).toEqual(pending.questions);
      } finally { await second.shutdown(); }
    });

    it.each([["", "required"], ["  \n", "required"], [42, "wrong-shape"], [null, "wrong-shape"]] as const)(
      "requires a valid other answer, permits retry and recovers exact text (%j)", async (bad, reason) => {
        const start = () => openForInspection({ app: APP, host: createNodeHost({ storageRoot: store }) });
        const rt = await start();
        const text = "  one\ntwo  ";
        const pending = await effectOwner(rt).pendings.open({ kind: "questionnaire", why: "choose", ttlMs: 60_000,
          questions: [{ index: 0, prompt: "?", options: [{ index: 1, label: "x" }] }] }, await rt.readClock());
        try {
          const answers = (other: unknown) => [{ question: 0, indexes: [], other: other as string }];
          const submit = (other: unknown) => rt.effects.answer(pending.ref, { kind: "questionnaire", answers: answers(other) });
          expect(validateQuestionnaireAnswer(pending.questions, answers(bad)).map(problem => problem.reason)).toEqual([reason]);
          await expect(submit(bad)).rejects.toMatchObject({ code: "PENDING_KIND_MISMATCH" });
          expect((await rt.effects.pendings.read(pending.ref))?.state).toBe("open");
          expect((await submit(text)).picked?.[0]?.other).toBe(text);
        } finally { await rt.shutdown(); }
        const restored = await start();
        try {
          expect((await effectOwner(restored).pendings.readSettlement(pending.ref))?.picked?.[0]?.other).toBe(text);
        } finally { await restored.shutdown(); }
      });

    it("落盘、换 Runtime 读回、逐题校验、作答、再换 Runtime 读到结束的那一笔", async () => {
      const first = await boot();
      const opened = await effectOwner(first).pendings.open(
        { kind: "questionnaire", why: "约复盘会", questions: QUESTIONS, ttlMs: 60 * 60 * 1000 },
        await first.readClock(),
      );
      await first.shutdown();

      const second = await boot();
      await second.restorePendings();
      const back = second.effects.pendings.get(opened.ref);
      expect(back?.state).toBe("open");
      expect(back?.questions).toEqual(opened.questions);
      const wrong = [
        { question: 0, value: "2026-10-01" },
        { question: 1, value: 200 },
        { question: 2, value: [] },
        { question: 3, indexes: [] },
      ];
      expect(validateQuestionnaireAnswer(back!.questions, wrong).map((one) => [one.id, one.reason])).toEqual([
        ["day", "too-early"],
        ["minutes", "too-large"],
        ["goal", "required"],
        ["format", "required"],
      ]);
      await expect(second.effects.answer(opened.ref, { kind: "questionnaire", answers: wrong }))
        .rejects.toMatchObject({ code: "PENDING_KIND_MISMATCH" });
      const outcome = await second.effects.answer(opened.ref, {
        kind: "questionnaire",
        answers: [
          { question: 0, value: "2026-10-13" },
          { question: 1, value: 45 },
          { question: 2, value: [{ kind: "goal", id: "g-42", label: "十月发布" }] },
          { question: 3, indexes: [0] },
        ],
      });
      expect(outcome.picked?.map((one) => one.value ?? one.labels)).toEqual(["2026-10-13", 45, [{ kind: "goal", id: "g-42", label: "十月发布" }], ["线上"]]);
      await second.shutdown();

      const third = await boot();
      const settled = await third.effects.pendings.read(opened.ref);
      expect(settled?.state).toBe("settled");
      expect(settled?.questions[3]?.options[0]?.recommended).toBe(true);
      expect((await third.restorePendings()).map((one) => one.ref.id)).not.toContain(opened.ref.id);
      await third.shutdown();
    });
  });
});

describe("context-micro-compaction", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
  const { temp, runtimes } = useNodeFixture();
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
      const runtime = await openForInspection({ app: APP, host, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" }, config: { agent: { maxTurns: 12 } } });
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
});

describe("tool-concurrency", () => {
  /**
   * 同一轮的并发段与头尾截断（113-7 `T-04` / `T-05`）——**真实 Node Host**：真读盘、真写盘、真子进程，本机回环的模型。
   *
   * 一条回复里四条读、一条写、一条命令：读同飞、结果按原序；写和命令各自独占；命令那四百行输出在观察里留开头和结尾，
   * 全文进资源。只走公开入口。
   */

  const APP = { appId: "prologue.tool-concurrency.live", appVersion: "0.1.0" };
  const dirs: string[] = [];
  const closers: (() => Promise<void>)[] = [];
  afterEach(async () => {
    for (const close of closers.splice(0).reverse()) await close();
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("真实 Host：读同飞且按原序交回，写与命令独占，长输出头尾截断、全文进资源", async () => {
    const home = mkdtempSync(join(tmpdir(), "prologue-tool-concurrency-"));
    dirs.push(home);
    const project = join(home, "project");
    mkdirSync(project);
    for (const name of ["a", "b", "c", "d"]) writeFileSync(join(project, `${name}.txt`), `content ${name}\n`);

    const bodies: string[] = [];
    const server: Server = createServer(async (request, response) => {
      let raw = "";
      for await (const chunk of request) raw += chunk;
      bodies.push(raw);
      response.writeHead(200, { "content-type": "text/event-stream" });
      if (bodies.length > 1) {
        response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: "done" } }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\ndata: [DONE]\n\n`);
        return;
      }
      const calls = [
        ["r1", "read", { path: "a.txt" }],
        ["r2", "read", { path: "b.txt" }],
        ["r3", "read", { path: "c.txt" }],
        ["r4", "read", { path: "d.txt" }],
        ["w1", "write", { path: "e.txt", text: "written\n" }],
        ["x1", "run-command", { executable: "node", argv: ["-e", "for (let i = 1; i <= 400; i++) console.log('row ' + i)"] }],
      ] as const;
      const entries = calls.map(([id, name, args], index) => ({ index, id, type: "function", function: { name, arguments: JSON.stringify(args) } }));
      response.end(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: entries } }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\ndata: [DONE]\n\n`);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    closers.push(async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("the model has no address");

    const runtime = await openForInspection({
      app: APP,
      host: createNodeHost({ storageRoot: join(home, "store") }),
      preset: "local-agent",
      network: { model: true, loopback: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", kinds: ["local_write", "exec"] }],
    });
    closers.push(() => runtime.shutdown().then(() => undefined));
    const credentialRef = (await runtime.credentials.write({ label: "scripted", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    const grant = await runtime.workspace.authorize({ path: project });
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: `http://127.0.0.1:${String(address.port)}/chat`,
        credentialRef,
        model: "scripted",
        messages: [{ role: "user", text: "read, write and run" }],
      },
      agent: { idempotencyKey: `concurrency-live-${String(Date.now())}`, mode: "build" },
    });
    const seen: ModelEvent[] = [];
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (isTerminalEventType(event.type)) resolve();
      });
    });

    expect(seen.at(-1)?.type).toBe("completed");
    const results = seen.filter((one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result");
    expect(results.map((one) => [one.callId, one.outcome])).toEqual([
      ["r1", "returned"], ["r2", "returned"], ["r3", "returned"], ["r4", "returned"], ["w1", "returned"], ["x1", "returned"],
    ]);
    // 四条读是一个并发段，按原序交回、各是各的内容；写与命令独自跑，不标段。
    expect(results.slice(0, 4).map((one) => one.group)).toEqual([1, 1, 1, 1]);
    for (const [index, name] of ["a", "b", "c", "d"].entries()) expect(results[index]!.text).toContain(`content ${name}`);
    expect(results[4]!.group).toBeUndefined();
    expect(results[5]!.group).toBeUndefined();
    expect(readFileSync(join(project, "e.txt"), "utf8")).toBe("written\n");

    // 命令的四百行：观察里有开头和结尾，中间一行省略说明，全文在资源里。
    const command = results[5]!;
    expect(command.truncated).toBe(true);
    expect(command.text).toContain("row 1\n");
    expect(command.text).toMatch(/\n…\(\d+ lines?, \d+ bytes? omitted\)…\n/);
    expect(command.text).toContain("row 400");
    expect(command.text).not.toContain("row 200\n");
    expect(command.text).toMatch(/…\(truncated; full output is in resource [^)]+\)$/);
    const full = new TextDecoder().decode(runtime.resources.read(command.resourceRef!, 0).bytes);
    expect(full).toContain("row 200\n");
    // 下一次模型请求里看得见命令输出的结尾。
    expect(bodies[1] ?? "").toContain("row 400");
  }, 30_000);
});

describe("evidence-turn-changes", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
  const { temp, runtimes } = useNodeFixture();
  const says = (text: string) => [`data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`, "data: [DONE]\n"];
  const writes = [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"write","arguments":${JSON.stringify(
      JSON.stringify({ path: "src/a.ts", text: "export const a = 1;\n" }),
    )}}},{"index":1,"id":"c2","function":{"name":"write","arguments":${JSON.stringify(JSON.stringify({ path: "README.md", text: "# hi\n" }))}}}]}}]}\n`,
    "data: [DONE]\n",
  ];

  describe("Turn 级变更摘要（真实 Node Host、真文件）", () => {
    it("角色只读与可写目录求交，根任务不能创建文件或父目录", async () => {
      const project = temp("turn-read-");
      const runtime = await openForInspection({
        app: APP, host: scriptedNodeHost(temp("turn-store-"), [writes, says("done")]),
        preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" },
        rules: [{ source: "user", effect: "allow", kinds: ["local_write"] }],
      });
      runtimes.push(runtime);
      const grant = await runtime.workspace.authorize({ path: project });
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("fixture") } });
      const review = runtime.characters.create({ id: "reader", name: "reader", role: "read", posture: { sandbox: "read-only" } });
      const { run } = await runtime.startAgentRun({
        session: await runtime.sessions.create(), rootRef: grant.ref, agent: { mode: "build", characterRef: review.ref },
        start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions",
          model: "m", credentialRef: cred.ref, messages: [{ role: "user", text: "write two files" }] },
      });
      const results: ModelEvent[] = [];
      await new Promise<void>(resolve => run.subscribe(event => {
        if (event.type === "tool-result") results.push(event);
        if (isTerminalEventType(event.type)) resolve();
      }));
      expect(results).toHaveLength(2);
      for (const result of results) expect(JSON.stringify(result)).toContain("COMMAND_DENIED");
      expect(readdirSync(project)).toEqual([]);
    });

    it("写两个真文件：事件里的摘要等于盘上文件的 SHA-256，字节数等于文件大小", async () => {
      const project = temp("turn-proj-");
      const host = scriptedNodeHost(temp("turn-store-"), [writes, says("done")]);
      const runtime = await openForInspection({
        app: APP,
        host,
        preset: "local-agent",
        network: { model: true },
        posture: { sandbox: "workspace-write" },
        rules: [{ source: "user", effect: "allow", kinds: ["local_write", "exec", "external_send"] }],
      });
      runtimes.push(runtime);
      const grant = await runtime.workspace.authorize({ path: project });
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const seen: ModelEvent[] = [];
      const { run } = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "write two files" }],
        },
        agent: { idempotencyKey: `turn-live-${Math.random()}`.replace(".", "-"), mode: "build" },
      });
      const end = await new Promise<ModelEvent>((resolve) => {
        run.subscribe((event) => {
          seen.push(event);
          if (isTerminalEventType(event.type)) resolve(event);
        });
      });
      expect(end.type).toBe("completed");
      const turns = seen.filter((one): one is Extract<ModelEvent, { type: "turn-changes" }> => one.type === "turn-changes");
      expect(turns).toHaveLength(1);
      expect(turns[0]!.changes.map((one) => one.path).sort()).toEqual(["README.md", "src/a.ts"]);
      for (const change of turns[0]!.changes) {
        const bytes = readFileSync(join(project, change.path));
        expect(change.byteLength).toBe(bytes.byteLength);
        expect(change.digest).toBe(createHash("sha256").update(bytes).digest("hex"));
      }
    }, 30_000);
  });
});

describe("observability-exporter", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
  const { temp, runtimes } = useNodeFixture();
  const says = (text: string) => [`data: {"choices":[{"delta":{"content":${JSON.stringify(text)}}}]}\n`, "data: [DONE]\n"];
  const readCall = [
    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"notes.md\\"}"}}]}}]}\n',
    "data: [DONE]\n",
  ];

  describe("exporter 槽（真实 Node Host、真文件）", () => {
    it("内置 JSONL exporter 经 App 的 emit 追加到真文件：每行可解析、按 seq 有序、没有裸路径", async () => {
      const project = temp("exp-proj-");
      const out = join(temp("exp-out-"), "audit.jsonl");
      const runtime = await openForInspection({
        app: APP,
        host: scriptedNodeHost(temp("exp-store-"), [readCall, says("done")]),
        preset: "local-agent",
        network: { model: true },
        posture: { sandbox: "workspace-write" },
        slots: {
          exporter: {
            implementation: "jsonl-file",
            version: "1",
            // I/O 是 App 的：SDK 只交序列化好的行。
            impl: createLineExporter({ emit: (lines) => appendFile(out, lines, "utf8") }),
          },
        },
      });
      runtimes.push(runtime);
      const grant = await runtime.workspace.authorize({ path: project });
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const { run } = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "read the notes" }],
        },
        agent: { idempotencyKey: `exp-live-${Math.random()}`.replace(".", "-"), mode: "build" },
      });
      const end = await new Promise<ModelEvent>((resolve) => {
        run.subscribe((event) => {
          if (isTerminalEventType(event.type)) resolve(event);
        });
      });
      expect(end.type).toBe("completed");
      /*
       * The terminal event only queues the last batch: export is batched and async, and `emit` is the App's own I/O, so
       * the append can still be in flight when the run ends. Shutdown is where the Runtime drains every queued batch and
       * waits for the App's emit to finish; read the file after that, not after a guess at how long a write takes.
       */
      await runtime.shutdown();
      const text = readFileSync(out, "utf8");
      const entries = text.trim().split("\n").map((line) => JSON.parse(line) as AuditEntry);
      expect(entries[0]?.kind).toBe("run-started");
      // 终态之后账上还会来用量入账一类的事件，投影照实标 unknown——所以只钉「有」不钉「最后一条」。
      expect(entries.some((one) => one.kind === "run-completed")).toBe(true);
      expect(entries.every((one, i) => i === 0 || one.seq > entries[i - 1]!.seq)).toBe(true);
      expect(text).not.toContain("/Users/");
      expect(text).not.toContain(project);
      expect(text).not.toContain("sk-x");
      expect(runtime.ledgerFailures).toEqual([]);
    }, 30_000);
  });
});
