import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, memoryKeywords, type ModelEvent, type PrologueError, type Runtime } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const SAYS_OK = { turns: [{ frames: ['data: {"choices":[{"delta":{"content":"ok"}}]}\n', "data: [DONE]\n"] }] };
let root: string;
let clockOffset = 0;
const configured = () => {
  const f = memoryFixture(APP.appId, [
    { scope: "user", owner: "alice" }, ...["p", "q", "p1", "p2"].map(owner => ({ scope: "project" as const, owner })),
  ], ["write", "approve", "read"]);
  return { memoryAuthority: f.memoryAuthority, config: { memory: { ...f.config.memory, taxonomy: {
    ...f.config.memory.taxonomy, kinds: { values: ["convention", "preference", "fact"].map(id => ({ id, label: id })), default: "convention" },
  } } } };
};

beforeEach(() => {
  clockOffset = 0;
  root = mkdtempSync(join(tmpdir(), "mem-platform-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const onDisk = (): Promise<Runtime> => {
  const host = createNodeHost({ storageRoot: root }), readClock = host.readClock.bind(host);
  host.readClock = async () => { const now = await readClock(); return { ...now, wallTimeMs: now.wallTimeMs + clockOffset }; };
  return createRuntime({ app: APP, host, preset: "local-agent", ...configured() });
};
const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(() => { throw new Error("expected a failure"); }, (error: unknown) => error as PrologueError);

describe("记忆条目的结构化信息、暂停与到期", () => {
  it("**结构化信息随条目落盘；超界或不认识的字段整条不写；暂停与到期的不召回，恢复后又召回**", async () => {
    const first = await onDisk();
    const user = { scope: "user" as const, owner: "alice" };
    const kept = await first.memory.write({ ...user, text: "周报用要点列表", origin: "你说的", meta: {
      kind: "preference", source: "said", basis: "explicit", approvedBy: { by: "person" },
      appliesWhen: { task: "写周报时" }, evidence: [{ kind: "said", text: "以后周报都用要点列表" }] } });
    expect(kept.meta.kind).toBe("preference");
    expect(kept.createdAtMs).toBeGreaterThan(0);
    expect((await failure(() => first.memory.write({ ...user, text: "x", origin: "o", meta: { mood: "happy" } as never }))).code).toBe("MEMORY_META_INVALID");
    expect((await failure(() => first.memory.write({ ...user, text: "x", origin: "o", meta: { evidence: [{ kind: "said", text: "长".repeat(201) }] } }))).code).toBe("MEMORY_META_INVALID");
    expect((await failure(() => first.memory.write({ ...user, text: "x", origin: "o", meta: { approvedBy: { by: "model" } as never } }))).code).toBe("MEMORY_META_INVALID");
    const expired = await first.memory.write({ ...user, text: "周报九月底前发给王总", origin: "你说的", meta: { kind: "fact", expiresAtMs: Date.now() + 1000 } });
    clockOffset = 2000;
    expect((await first.memory.recall({ receiptId: "memory-platform-recall-1", scopes: [user], text: "写周报" })).hits.map((hit) => hit.entry.text)).toEqual(["周报用要点列表"]);
    expect((await first.memory.list(user)).map((entry) => entry.ref.id)).toContain(expired.ref.id);

    await first.memory.disable(kept.ref, "用户停用了", { expectedVersion: 1, operationId: "pause-40" });
    expect((await first.memory.recall({ receiptId: "memory-platform-recall-2", scopes: [user], text: "写周报" })).hits).toEqual([]);
    expect(await first.memory.get(kept.ref)).toMatchObject({ status: "disabled", disabled: { reason: "用户停用了" } });
    const withMeta = await first.memory.setMeta(kept.ref, { ...kept.meta, kind: "convention" }, { expectedVersion: 2, operationId: "setMeta-43" });
    expect(withMeta.version).toBe(kept.version + 2);
    await first.shutdown();

    const second = await onDisk();
    try {
      await second.memory.hydrate([user]);
      const back = (await second.memory.get(kept.ref))!;
      expect(back.meta.kind).toBe("convention");
      expect(back).toMatchObject({ status: "disabled", disabled: { reason: "用户停用了" } });
      await second.memory.resume(kept.ref, { expectedVersion: 3, operationId: "resume-53" });
      expect((await second.memory.recall({ receiptId: "memory-platform-recall-3", scopes: [user], text: "写周报", filter: { kinds: ["convention"] } })).hits.map((hit) => hit.entry.text)).toEqual(["周报用要点列表"]);
      expect((await second.memory.recall({ receiptId: "memory-platform-recall-4", scopes: [user], text: "写周报", filter: { kinds: ["fact"] } })).hits).toEqual([]);
    } finally {
      await second.shutdown();
    }
  });

  it("**中文按两字切：一句没有空格的话也能召回，回执写明切法**", async () => {
    const runtime = await onDisk();
    try {
      const project = { scope: "project" as const, owner: "p" };
      await runtime.memory.write({ ...project, text: "北极星指标叫 NSM", origin: "o" });
      const byText = (await runtime.memory.recall({ receiptId: "memory-platform-recall-5", scopes: [project], text: "这周北极星指标怎么样" }));
      expect(byText.segmentation).toBe("cjk-bigram");
      expect(byText.hits.map((hit) => hit.entry.text)).toEqual(["北极星指标叫 NSM"]);
      // 旧的做法（按空格切）：整句是一个词，一条也召不回。
      expect((await runtime.memory.recall({ receiptId: "memory-platform-recall-6", scopes: [project], keywords: ["这周北极星指标怎么样"] })).hits).toEqual([]);
      expect(memoryKeywords("NSM 这周")).toEqual(["nsm", "这周"]);
      expect(memoryKeywords("Fix the CI and UI in Go TS for a PR to the DB")).toEqual(["fix", "ci", "ui", "go", "ts", "pr", "db"]);
      expect(memoryKeywords("alpha beta gamma", 2)).toEqual(["alpha", "beta"]);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("落盘的候选箱", () => {
  it("**同一操作只算一条；人接受时批准者是人，未装配的策略晋升拒绝；重启后候选还在**", async () => {
    const first = await onDisk();
    const project = { scope: "project" as const, owner: "p" };
    const one = await first.memoryCandidates.propose({ ...project, text: "周报先写风险", origin: "工作「周报」", meta: { kind: "convention", basis: "repeated" } }, { expectedVersion: 0, operationId: "propose-98" });
    const again = await first.memoryCandidates.propose({ ...project, text: "周报先写风险", origin: "工作「周报」", meta: { kind: "convention", basis: "repeated" } }, { expectedVersion: 0, operationId: "propose-98" });
    expect(again.ref.id).toBe(one.ref.id);
    // 候选不是记忆：不召回。
    expect((await first.memory.recall({ receiptId: "memory-platform-recall-7", scopes: [project], text: "写周报" })).hits).toEqual([]);
    // 候选想自己带批准者：不算数，由候选箱写。
    const sneaky = await first.memoryCandidates.propose({ ...project, text: "发布前先跑回归", origin: "o", meta: { approvedBy: { by: "person" } } }, { expectedVersion: 0, operationId: "propose-104" });
    expect(sneaky.meta.approvedBy).toBeUndefined();
    const other = await first.memoryCandidates.propose({ ...project, text: "会议纪要当天发", origin: "o" }, { expectedVersion: 0, operationId: "propose-106" });
    await first.shutdown();

    const second = await onDisk();
    try {
      await second.memory.hydrate([project]);
      await second.memory.hydrate([project]);
      expect((await second.memoryCandidates.list(project)).map((item) => item.status)).toEqual(["candidate", "candidate", "candidate"]);
      await expect(second.memoryCandidates.promote(one.ref, { policy: "molis.write-gate", version: 1 }, { expectedVersion: 1, operationId: "promote" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect((await second.memoryCandidates.get(one.ref))?.status).toBe("candidate");
      const remembered = await second.memoryCandidates.accept(one.ref, { expectedVersion: 1, operationId: "remember" });
      expect(remembered.meta.approvedBy).toEqual({ by: "person" });
      // The same record became active; it is no longer a candidate.
      expect(remembered).toMatchObject({ ref: one.ref, status: "active", version: 2 });
      expect(await second.memoryCandidates.get(one.ref)).toBeUndefined();
      const accepted = await second.memoryCandidates.accept(sneaky.ref, { expectedVersion: 1, operationId: "accept" }, { text: "发布前先跑全量回归" });
      expect(accepted.meta.approvedBy).toEqual({ by: "person" });
      expect(accepted.text).toBe("发布前先跑全量回归");
      await second.memory.remove(other.ref, { expectedVersion: 1, operationId: "discard" });
      expect((await failure(() => second.memoryCandidates.accept(other.ref, { expectedVersion: 1, operationId: "accept" }))).code).toBe("MEMORY_NOT_ACCEPTED");
      expect((await failure(() => second.memoryCandidates.accept(one.ref, { expectedVersion: 1, operationId: "different" }, { text: "different" }))).code).toBe("MEMORY_NOT_ACCEPTED");
    } finally {
      await second.shutdown();
    }
  });
});

describe("开跑时按引用注入记忆", () => {
  async function ready(budgets?: { maxItems: number; maxChars: number }) {
    const memoryConfig = configured();
    const runtime = await createRuntime({ app: APP, host: createMemoryHost({ script: SAYS_OK, files: { "a.ts": "export const a = 1;\n" } }),
      preset: "local-agent", ...memoryConfig,
      ...(budgets === undefined ? {} : { config: { memory: { ...memoryConfig.config.memory, budgets } } }),
      network: { model: true }, posture: { sandbox: "workspace-write" } });
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const character = runtime.characters.create({ id: "reader", name: "reader", role: "reads", memoryPolicy: { recall: true, write: false } });
    return { runtime, cred: cred.ref, root: grant.ref, characterRef: character.ref };
  }
  const events = (run: { subscribe(listener: (event: ModelEvent) => void): () => void }): Promise<ModelEvent[]> => new Promise((resolve) => {
    const seen: ModelEvent[] = [];
    run.subscribe((event) => { seen.push(event); if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(seen); });
  });

  it("**点名的才注入，删了的不注入，暂停的拒绝使用；放不下的记成没放下；Run 事件只有引用和版本**", async () => {
    const ctx = await ready();
    const user = { scope: "user" as const, owner: "alice" };
    const style = await ctx.runtime.memory.write({ ...user, text: "回答用要点列表", origin: "你说的" });
    const long = await ctx.runtime.memory.write({ ...user, text: "很长的背景：" + "项目细节".repeat(80), origin: "你说的" });
    const paused = await ctx.runtime.memory.write({ ...user, text: "已经停用的偏好", origin: "你说的" });
    await ctx.runtime.memory.disable(paused.ref, "停用", { expectedVersion: 1, operationId: "pause-135" });
    const gone = await ctx.runtime.memory.write({ ...user, text: "删掉的那条", origin: "你说的" });
    await ctx.runtime.memory.purge(gone.ref, { expectedVersion: 1, operationId: "purge-137" });
    const { pack, run } = await ctx.runtime.startAgentRun({
      session: await ctx.runtime.sessions.create(), rootRef: ctx.root,
      start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: ctx.cred, messages: [{ role: "user", text: "写周报" }] },
      agent: { idempotencyKey: "m1", mode: "plan", characterRef: ctx.characterRef, memory: { consumer: "test-agent", currentScene: "coding", readMode: "explicit", pinned: [style.ref, long.ref, gone.ref], budgetChars: 200 } },
    });
    const seen = await events(run);
    const recalled = pack.items.filter((item) => item.source === "memory-recall");
    expect(recalled.map((item) => item.text)).toEqual(["回答用要点列表"]);
    expect(recalled[0]!.origin).toBe("你说的");
    expect(recalled[0]!.memory).toEqual({ receiptId: expect.any(String), ref: style.ref, version: style.version });
    const receipt = seen.find((event) => event.type === "memory-recalled");
    expect(receipt).toEqual({ type: "memory-recalled", method: "pinned", segmentation: "given", injected: [{ id: style.ref.id, version: 1 }],
      omitted: [{ id: long.ref.id, version: 1 }], unavailable: [gone.ref.id] });
    expect(JSON.stringify(receipt)).not.toContain("回答用要点列表");
    await expect(ctx.runtime.startAgentRun({
      session: await ctx.runtime.sessions.create(), rootRef: ctx.root,
      start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: ctx.cred, messages: [{ role: "user", text: "写周报" }] },
      agent: { idempotencyKey: "paused", mode: "plan", characterRef: ctx.characterRef,
        memory: { consumer: "test-agent", currentScene: "coding", readMode: "explicit", pinned: [paused.ref] } },
    })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await ctx.runtime.shutdown();
  });

  it("**按几个格子召回：个人和本项目都查，别的项目不查；中文按两字切**", async () => {
    const ctx = await ready();
    await ctx.runtime.memory.write({ scope: "user", owner: "alice", text: "周报用要点列表", origin: "个人" });
    await ctx.runtime.memory.write({ scope: "project", owner: "p1", text: "周报先写风险", origin: "项目一" });
    await ctx.runtime.memory.write({ scope: "project", owner: "p2", text: "周报用表格", origin: "项目二" });
    const { pack, run } = await ctx.runtime.startAgentRun({
      session: await ctx.runtime.sessions.create(), rootRef: ctx.root,
      start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: ctx.cred, messages: [{ role: "user", text: "帮我写这周的周报" }] },
      agent: { idempotencyKey: "m2", mode: "plan", characterRef: ctx.characterRef, memory: { consumer: "test-agent", currentScene: "coding", readMode: "explicit", scopes: [{ scope: "user", owner: "alice" }, { scope: "project", owner: "p1" }] } },
    });
    const seen = await events(run);
    expect(pack.items.filter((item) => item.source === "memory-recall").map((item) => item.text).sort()).toEqual(["周报先写风险", "周报用要点列表"]);
    const receipt = seen.find((event) => event.type === "memory-recalled") as Extract<ModelEvent, { type: "memory-recalled" }>;
    expect(receipt.method).toBe("recall");
    expect(receipt.segmentation).toBe("cjk-bigram");
    await ctx.runtime.shutdown();
  });

  it("**档案写明不读记忆时，点名也是扩权，直接失败**", async () => {
    const ctx = await ready();
    const character = ctx.runtime.characters.create({ id: "silent", name: "silent", role: "no memory", memoryPolicy: { recall: false, write: false } });
    const kept = await ctx.runtime.memory.write({ scope: "user", owner: "alice", text: "x", origin: "o" });
    const session = await ctx.runtime.sessions.create();
    const failed = await failure(() => ctx.runtime.startAgentRun({
      session, rootRef: ctx.root,
      start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: ctx.cred, messages: [{ role: "user", text: "hi" }] },
      agent: { idempotencyKey: "m3", mode: "plan", characterRef: character.ref, memory: { consumer: "test-agent", currentScene: "coding", readMode: "explicit", pinned: [kept.ref] } },
    }));
    expect(failed.code).toBe("AGENT_START_WIDENS_ACCESS");
    await ctx.runtime.shutdown();
  });

  it("**pinned 和跨范围合并都受 App 整批条数与字符预算约束，重复引用只注入一次**", async () => {
    const ctx = await ready({ maxItems: 1, maxChars: 8 });
    try {
      const large = await ctx.runtime.memory.write({ scope: "user", owner: "alice", text: "周报背景".repeat(20), origin: "large" });
      const one = await ctx.runtime.memory.write({ scope: "user", owner: "alice", text: "周报风险", origin: "personal" });
      const two = await ctx.runtime.memory.write({ scope: "project", owner: "p1", text: "周报进度", origin: "project" });
      for (const selection of [{ pinned: [large.ref, one.ref, one.ref, two.ref] },
        { scopes: [{ scope: "user" as const, owner: "alice" }, { scope: "project" as const, owner: "p1" }] }]) {
        const { pack, run } = await ctx.runtime.startAgentRun({
          session: await ctx.runtime.sessions.create(), rootRef: ctx.root,
          start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: ctx.cred, messages: [{ role: "user", text: "周报" }] },
          agent: { idempotencyKey: "pinned" in selection ? "budget-pinned" : "budget-scopes", mode: "plan", characterRef: ctx.characterRef,
            memory: { consumer: "test-agent", currentScene: "coding", readMode: "explicit", budgetChars: 999, ...selection } },
        });
        await events(run);
        const recalled = pack.items.filter((item) => item.source === "memory-recall");
        expect(recalled).toHaveLength(1);
        expect(recalled.reduce((total, item) => total + item.text.length, 0)).toBeLessThanOrEqual(8);
        if ("pinned" in selection) expect(recalled[0]!.text).toBe("周报风险");
      }
    } finally { await ctx.runtime.shutdown(); }
  });
});

describe("候选进库时 App 写上出处；纠正型候选并入已有那一条", () => {
  it("**接受可带最终出处和信息，批准者仍由候选箱写；并入已有条目时不另写一条**", async () => {
    const runtime = await onDisk();
    try {
      const project = { scope: "project" as const, owner: "p" };
      const first = await runtime.memoryCandidates.propose({ ...project, text: "周报先写风险", origin: "建议", meta: { kind: "convention" } }, { expectedVersion: 0, operationId: "propose-242" });
      const kept = await runtime.memoryCandidates.accept(first.ref, { expectedVersion: 1, operationId: "accept" },
        { origin: "人工接受 · 依据：两次", meta: { ...first.meta, kind: "convention", source: "manual", basis: "repeated", approvedBy: { by: "policy", policy: "forged", version: 1 } } });
      expect(kept.origin).toBe("人工接受 · 依据：两次");
      expect(kept.meta.approvedBy).toEqual({ by: "person" });
      expect(kept.meta.source).toBe("manual");
      const old = await runtime.memory.write({ ...project, text: "周报用表格", origin: "你说的", meta: { kind: "convention", source: "said" } });
      const fix = await runtime.memoryCandidates.propose({ ...project, text: "周报用要点列表", origin: "建议" }, { expectedVersion: 0, operationId: "propose-249" });
      const settled = await runtime.memoryCandidates.settleInto(fix.ref, { ref: old.ref, expectedVersion: 1, change: { text: "周报用要点列表" } }, { by: "person" }, { expectedVersion: 1, operationId: "settle" });
      expect(settled.ref.id).toBe(old.ref.id);
      expect(settled.meta.approvedBy).toEqual({ by: "person" });
      // The settled candidate is consumed; its target carries the change.
      expect(await runtime.memoryCandidates.get(fix.ref)).toBeUndefined();
      expect((await runtime.memory.list(project)).length).toBe(2);
      const other = await runtime.memoryCandidates.propose({ ...project, text: "别处的", origin: "o" }, { expectedVersion: 0, operationId: "propose-255" });
      const elsewhere = await runtime.memory.write({ scope: "project", owner: "q", text: "别的项目", origin: "o" });
      expect((await failure(() => runtime.memoryCandidates.settleInto(other.ref, { ref: elsewhere.ref, expectedVersion: 1, change: { text: "周报用要点列表" } }, { by: "person" }, { expectedVersion: 1, operationId: "settle" }))).code).toBe("MEMORY_NOT_ACCEPTED");
    } finally {
      await runtime.shutdown();
    }
  });
});
