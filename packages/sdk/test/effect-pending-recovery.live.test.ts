import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { DatabaseSync } from "node:sqlite";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, it } from "vitest";
import { type ExactRef, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

const APP = { appId: "prologue.effect-pending.live", appVersion: "0.1.0" };
const CHILD = fileURLToPath(new URL("./fixtures/effect-pending-recovery-child.mjs", import.meta.url));

let root: string | undefined;

afterEach(() => {
  if (root !== undefined) {
    rmSync(root, { recursive: true, force: true });
    root = undefined;
  }
});

async function stop(child: ChildProcess): Promise<void> {
  if (child.exitCode === null && child.signalCode === null) {
    const exited = once(child, "exit");
    child.kill("SIGKILL");
    await exited;
  }
}

type ChildRef = { readonly kind: string; readonly id: string; readonly revision: number };

async function fromChild(mode: "patch" | "pending" | "dispatched" | "completed" | "expiry"): Promise<{
  temp: string;
  before: Record<string, unknown>;
}> {
  const temp = mkdtempSync(join(tmpdir(), "prologue-effect-pending-"));
  root = temp;
  mkdirSync(join(temp, "project"));
  writeFileSync(join(temp, "project/draft.txt"), "Original\n");
  const child = spawn(process.execPath, [CHILD, temp, mode], { stdio: ["ignore", "pipe", "pipe"] });
  try {
    const before = await new Promise<Record<string, unknown>>((resolve, reject) => {
      let out = "";
      let err = "";
      const timer = setTimeout(
        () => reject(new Error("Producer did not reach its boundary: " + err.slice(-600))),
        15_000,
      );
      child.stderr?.on("data", (chunk) => {
        err += chunk;
      });
      child.stdout?.on("data", (chunk) => {
        out += chunk;
        const end = out.indexOf("\n");
        if (end >= 0) {
          clearTimeout(timer);
          resolve(JSON.parse(out.slice(0, end)) as Record<string, unknown>);
        }
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error("Producer exited before boundary: " + code + " " + err.slice(-600)));
      });
    });
    await stop(child);
    return { temp, before };
  } catch (error) {
    await stop(child);
    throw error;
  }
}

async function recoveredRuntime(temp: string, host = createNodeHost({ storageRoot: join(temp, "store") })) {
  let modelCalls = 0;
  let writeCalls = 0;
  const guarded = {
    ...host,
    prepareModelNetwork: async () => {
      modelCalls += 1;
      throw new Error("Recovery unexpectedly requested a model");
    },
    rewindToCheckpoint: async () => {
      writeCalls += 1;
      throw new Error("Recovery unexpectedly restored a file");
    },
    applyPatch: async () => {
      writeCalls += 1;
      throw new Error("Recovery unexpectedly wrote a file");
    },
    runCommand: async () => {
      writeCalls += 1;
      throw new Error("Recovery unexpectedly ran a command");
    },
  };
  const runtime = await openForInspection({
    app: APP,
    host: guarded,
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "ask", match: { what: "path", under: [] } }],
  });
  return { runtime, modelCalls: () => modelCalls, writeCalls: () => writeCalls, actual: host };
}

async function fullReview(runtime: Runtime, ref: ExactRef<"resource">): Promise<unknown> {
  const parts: Uint8Array[] = [];
  let offset = 0;
  for (;;) {
    const chunk = await runtime.resources.readChunk(ref, offset);
    parts.push(chunk.bytes);
    offset += chunk.bytes.byteLength;
    if (chunk.done) {
      break;
    }
  }
  return JSON.parse(Buffer.concat(parts).toString("utf8"));
}

describe("真实进程死后的 Effect/Pending 恢复", () => {
  it("待审展示后立刻 SIGKILL，新 Runtime 找回同一 Pending、Effect、完整 Review 和 Session", async () => {
    const { temp, before } = await fromChild("pending");
    const { runtime, modelCalls, writeCalls, actual } = await recoveredRuntime(temp);
    try {
      const effectRef = before.effect as ExactRef<"effect">;
      const pendingRef = before.pending as ExactRef<"pending">;
      const resourceRef = before.resource as ExactRef<"resource">;
      const sessionRef = before.session as ExactRef<"session">;
      expect((await actual.inspectDispatch({ fingerprint: APP.appId + "~" + String(before.fingerprint) })).state).toBe(
        "not-dispatched",
      );
      expect(readFileSync(join(temp, "project/draft.txt"), "utf8")).toBe("Edited\n");
      const pendings = await runtime.restorePendings();
      expect(pendings.map((one) => one.ref.id)).toContain(pendingRef.id);
      expect(runtime.effects.get(effectRef)).toMatchObject({
        ref: effectRef,
        state: "awaiting-approval",
        proposal: { inputFingerprint: before.fingerprint, reviewRef: resourceRef },
        pending: { ref: pendingRef, state: "open" },
      });
      expect(runtime.effects.get(effectRef)?.proposal.origin?.session).toBe(sessionRef.id);
      expect(await fullReview(runtime, resourceRef)).toMatchObject({
        kind: "workspace-rewind",
        sessionId: sessionRef.id,
        checkpointId: before.checkpointId,
        operationKey: "recovery-pending",
        files: [{ path: "draft.txt", current: { exists: true, text: "Edited\n" }, restored: { exists: true, text: "Original\n" } }],
      });
      expect(modelCalls()).toBe(0);
      expect(writeCalls()).toBe(0);
    } finally {
      await runtime.shutdown();
    }
  });

  it("目标已写入但 Host 回执未收口时 SIGKILL，重启可见需对账且不会重放", async () => {
    const { temp, before } = await fromChild("dispatched");
    const { runtime, modelCalls, writeCalls, actual } = await recoveredRuntime(temp);
    try {
      const effectRef = before.effect as ExactRef<"effect">;
      expect((await actual.inspectDispatch({ fingerprint: APP.appId + "~" + String(before.fingerprint) })).state).toBe("unknown");
      expect(readFileSync(join(temp, "project/draft.txt"), "utf8")).toBe("Original\n");
      expect(runtime.effects.get(effectRef)).toMatchObject({
        ref: effectRef,
        state: "reconcile-required",
        proposal: { inputFingerprint: before.fingerprint },
      });
      const report = await runtime.listOpenWork();
      expect(report.items).toEqual(
        expect.arrayContaining([expect.objectContaining({ kind: "effect", id: effectRef.id })]),
      );
      let writes = 0;
      await expect(
        effectOwner(runtime).dispatch(effectRef, { recheck: () => true, run: async () => void (writes += 1) }),
      ).rejects.toMatchObject({ code: "EFFECT_ALREADY_DISPATCHED" });
      expect(writes).toBe(0);
      expect(modelCalls()).toBe(0);
      expect(writeCalls()).toBe(0);
    } finally {
      await runtime.shutdown();
    }
  });

  it("完成回执已返回后 SIGKILL，不再作为待办出现", async () => {
    const { temp, before } = await fromChild("completed");
    const { runtime, modelCalls, writeCalls, actual } = await recoveredRuntime(temp);
    try {
      const effectRef = before.effect as ExactRef<"effect">;
      expect((await actual.inspectDispatch({ fingerprint: APP.appId + "~" + String(before.fingerprint) })).state).toBe("dispatched");
      expect(readFileSync(join(temp, "project/draft.txt"), "utf8")).toBe("Original\n");
      expect(runtime.effects.get(effectRef)).toMatchObject({ ref: effectRef, state: "completed" });
      const report = await runtime.listOpenWork();
      expect(report.items.some((item) => item.id === effectRef.id)).toBe(false);
      expect(await runtime.restorePendings()).toEqual([]);
      expect(modelCalls()).toBe(0);
      expect(writeCalls()).toBe(0);
    } finally {
      await runtime.shutdown();
    }
  });

  it("新进程单调钟起点不同且墙钟已过期时，不得恢复为可回答", async () => {
    const { temp, before } = await fromChild("expiry");
    await delay(Math.max(0, Number(before.deadlineWall) - Date.now()) + 150);
    const runtime = await openForInspection({
      app: APP,
      host: createNodeHost({ storageRoot: join(temp, "store") }),
      preset: "local-agent",
    });
    try {
      expect((await runtime.readClock()).wallTimeMs).toBeGreaterThan(Number(before.deadlineWall));
      expect(await runtime.restorePendings()).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  });
});

const ASK_RULES = [
  { source: "user" as const, effect: "ask" as const, match: { what: "path" as const, under: [] } },
];

async function nodeRuntime(
  temp: string,
  host = createNodeHost({ storageRoot: join(temp, "store") }),
  extra?: { readonly maxChunkBytes?: number },
) {
  return openForInspection({
    app: APP,
    host,
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    rules: ASK_RULES,
    ...(extra?.maxChunkBytes === undefined
      ? {}
      : { config: { resource: { publish: { maxChunkBytes: extra.maxChunkBytes } } } }),
  });
}

async function publishReview(runtime: Runtime, text: string) {
  const bytes = new TextEncoder().encode(text);
  const stage = runtime.resources.stage({
    mediaKind: "binary",
    byteLength: bytes.length,
    label: "Synthetic review",
  });
  stage.write(bytes);
  return stage.publishDurable();
}

function reviewProposal(
  reviewRef: ExactRef<"resource">,
  fingerprint: string,
  extra?: { readonly session?: string; readonly approvalTtlMs?: number },
) {
  return {
    kind: "local_write" as const,
    subject: { what: "path" as const, segments: ["synthetic.txt"] },
    summary: "Synthetic review proposal",
    inputFingerprint: fingerprint,
    approvalTtlMs: extra?.approvalTtlMs ?? 60_000,
    reviewRef,
    ...(extra?.session === undefined ? {} : { origin: { session: extra.session } }),
  };
}

describe("按来源回读，不解密其他会话", () => {
  it("检查单会话仍使用 Runtime 的时钟保护，不用异常时刻改写期限", async () => {
    root = mkdtempSync(join(tmpdir(), "origin-clock-"));
    const host = createNodeHost({ storageRoot: join(root, "store") });
    const runtime = await nodeRuntime(root, host);
    const read = host.readClock.bind(host);
    try {
      const session = await runtime.sessions.create();
      const at = await runtime.readClock();
      const item = await effectOwner(runtime).pendings.open({ kind: "text", why: "Title?", ttlMs: 60_000,
        origin: { session: session.ref.id, run: "title" } }, at);
      const key = { kind: APP.appId + "~pendings", id: item.ref.id };
      const version = (await host.storage.get(key))!.version;
      host.readClock = async () => ({ ...at, monotonicMs: Infinity });
      await expect(runtime.sessions.inspectRecovery(session.ref)).rejects.toThrow();
      expect(runtime.effects.pendings.get(item.ref)?.state).toBe("open");
      expect((await host.storage.get(key))!.version).toBe(version);
    } finally { host.readClock = read; await runtime.shutdown(); }
  });

  it.each(["intact", "lost", "changed-option", "other-shape", "wrong-blank"])("重启核对问卷所属题目及答案类型 %s", async path => {
    root = mkdtempSync(join(tmpdir(), "saved-questionnaire-"));
    const first = await nodeRuntime(root);
    const session = await first.sessions.create();
    const origin = { session: session.ref.id, run: "confirmation" };
    const asked = await effectOwner(first).pendings.open({ kind: "questionnaire", why: "Publication",
      origin, ttlMs: 5000, questions: [
        { index: 0, id: "format", prompt: "Format", options: [{ index: 0, label: "Book" }, { index: 1, label: "Bulletin" }] },
        { index: 1, id: "length", type: "number", prompt: "Copies", options: [] },
        { index: 2, id: "discount", type: "number", prompt: "Discount", required: false, options: [] },
      ] }, await first.readClock());
    await first.effects.answer(asked.ref, { kind: "questionnaire", answers: [{ question: 1, value: 17 }, { question: 0, indexes: [0] }] });
    await first.shutdown();
    const host = createNodeHost({ storageRoot: join(root, "store") });
    const key = { kind: APP.appId + "~pendings", id: asked.ref.id };
    if (path !== "intact") {
      const record = (await host.storage.get(key))!;
      const body = JSON.parse(new TextDecoder().decode(await host.storage.readSecure(key))) as { picked: { labels: string[] }[] };
      if (path === "lost") body.picked.pop();
      else if (path === "wrong-blank") Reflect.set(body.picked[2]!, "value", []);
      else if (path === "other-shape") { Reflect.deleteProperty(body, "picked"); Reflect.set(body, "value", "17"); }
      else body.picked[0]!.labels = ["Not an offered option"];
      await host.storage.commit({ ...key, expectedVersion: record.version, metadata: record.metadata,
        secureBody: new TextEncoder().encode(JSON.stringify(body)) });
    }
    const reopened = await nodeRuntime(root, host);
    try {
      const settled = await effectOwner(reopened).pendings.readSettlement(asked.ref);
      expect(settled?.pending.state).toBe("settled");
      if (path === "intact") expect(settled?.picked).toMatchObject([
        { id: "format", labels: ["Book"] }, { id: "length", value: 17 }, { id: "discount", value: null },
      ]);
      else {
        expect(settled?.unavailable).toBe(true);
        expect(settled?.picked).toBeUndefined();
        expect(settled?.value).toBeUndefined();
      }
      expect(await reopened.restorePendings()).toEqual([]);
    } finally { await reopened.shutdown(); }
  });

  it("已过墙钟期限的等待在重开后按来源查询与原引用一致", async () => {
    root = mkdtempSync(join(tmpdir(), "origin-expired-"));
    const first = await nodeRuntime(root);
    const session = await first.sessions.create();
    const origin = { session: session.ref.id, run: "one" };
    const item = await effectOwner(first).pendings.open({ kind: "text", why: "Title?", origin, ttlMs: 5000 }, await first.readClock());
    await first.shutdown();
    const host = createNodeHost({ storageRoot: join(root, "store") });
    const read = host.readClock.bind(host);
    host.readClock = async () => { const now = await read(); return { ...now, wallTimeMs: now.wallTimeMs + 60000 }; };
    const second = await nodeRuntime(root, host);
    try {
      const current = second.effects.pendings.get(item.ref);
      expect(current?.state).toBe("expired");
      expect(await second.effects.pendings.readByOrigin(origin)).toEqual([current]);
      expect(await second.effects.pendings.read(item.ref)).toEqual(current);
      expect(await second.restorePendings()).toEqual([]);
      await expect(second.effects.answer(item.ref, { kind: "text", text: "late" })).rejects.toMatchObject({ code: "PENDING_EXPIRED" });
    } finally { await second.shutdown(); }
  });

  it("未获版本的坏信封在清除前被另一连接修复，健康原件保留", async () => {
    root = mkdtempSync(join(tmpdir(), "repair-before-purge-"));
    const first = await nodeRuntime(root);
    const session = await first.sessions.create();
    const origin = { session: session.ref.id, run: "one" };
    const item = await effectOwner(first).pendings.open({ kind: "text", why: "Word?", origin, ttlMs: 40_000 }, await first.readClock());
    await first.effects.answer(item.ref, { kind: "text", text: "Blue" });
    await first.shutdown();
    const host = createNodeHost({ storageRoot: join(root, "store") });
    const runtime = await nodeRuntime(root, host);
    const db = new DatabaseSync(join(root, "store", "records.sqlite"));
    try {
      const key = { kind: APP.appId + "~pendings", id: item.ref.id };
      const saved = db.prepare("SELECT envelope FROM records WHERE kind=? AND id=?").get(key.kind, key.id)!;
      const write = db.prepare("UPDATE records SET envelope=? WHERE kind=? AND id=?");
      write.run(Buffer.from("not a record"), key.kind, key.id);
      expect((await runtime.effects.readRecovery({ session: origin.session })).unavailable).toMatchObject([{ id: key.id }]);
      for (const op of ["purge", "discard"] as const) {
        const commit = host.storage[op].bind(host.storage);
        host.storage[op] = async input => {
          if (input.id === key.id) write.run(saved.envelope!, key.kind, key.id);
          await commit(input);
        };
      }
      await expect(runtime.effects.resolveUnreadable(item.ref)).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      expect(await runtime.effects.pendings.read(item.ref)).toMatchObject({ state: "settled", why: "Word?" });
    } finally { db.close(); await runtime.shutdown(); }
  });

  it("核销重开后才坏的终态问题，来源索引不复活已清除的行", async () => {
    root = mkdtempSync(join(tmpdir(), "origin-cleared-"));
    const first = await nodeRuntime(root);
    const a = await first.sessions.create(), b = await first.sessions.create();
    const origin = { session: a.ref.id, run: "one" };
    const item = await effectOwner(first).pendings.open({ kind: "text", why: "Name?", origin, ttlMs: 40_000 }, await first.readClock());
    await first.effects.answer(item.ref, { kind: "text", text: "Blue" });
    await first.shutdown();
    const host = createNodeHost({ storageRoot: join(root, "store") });
    const runtime = await nodeRuntime(root, host);
    try {
      const key = { kind: APP.appId + "~pendings", id: item.ref.id };
      const prior = (await host.storage.get(key))!;
      await host.storage.commit({ ...key, expectedVersion: prior.version, metadata: prior.metadata, secureBody: new Uint8Array([1]) });
      expect((await runtime.effects.readRecovery({ session: a.ref.id })).unavailable).toMatchObject([{ id: item.ref.id, ...origin }]);
      await expect(runtime.effects.pendings.readByOrigin(origin)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
      expect(await runtime.effects.pendings.readByOrigin({ ...origin, session: b.ref.id })).toEqual([]);
      await runtime.effects.resolveUnreadable(item.ref);
      expect((await host.storage.get(key))?.tombstoned).toBe(true);
      expect((await runtime.effects.readRecovery({ session: a.ref.id })).unavailable).toEqual([]);
      expect((await runtime.effects.readRecovery({ session: b.ref.id })).unavailable).toEqual([]);
      expect(await runtime.effects.pendings.readByOrigin(origin)).toEqual([]);
      expect(runtime.effects.unreadableRecords()).toEqual([]);
    } finally { await runtime.shutdown(); }
  });

  it("正文后来损坏仍报告本会话缺口，另一会话可独立查询，到期检查不跨会话写入", async () => {
    root = mkdtempSync(join(tmpdir(), "scope-damaged-"));
    const host = createNodeHost({ storageRoot: join(root, "store") });
    const runtime = await nodeRuntime(root, host);
    try {
      const a = await runtime.sessions.create(), b = await runtime.sessions.create();
      const at = await runtime.readClock();
      host.readClock = async () => at;
      const issue = (session: string) => effectOwner(runtime).pendings.open({
        kind: "text", why: "Continue?", origin: { session, run: "repeat" }, ttlMs: 100,
      }, at);
      const left = await issue(a.ref.id), right = await issue(b.ref.id);
      const row = { kind: APP.appId + "~pendings", id: right.ref.id };
      const prior = (await host.storage.get(row))!;
      host.readClock = async () => ({ wallTimeMs: at.wallTimeMs + 150, monotonicMs: at.monotonicMs + 150 });
      await runtime.sessions.inspectRecovery(a.ref);
      expect(runtime.effects.pendings.get(left.ref)?.state).toBe("expired");
      expect((await host.storage.get(row))!.version).toBe(prior.version);
      await host.storage.commit({ ...row, metadata: prior.metadata, secureBody: new Uint8Array([1]), expectedVersion: prior.version });
      expect((await runtime.effects.readRecovery({ session: b.ref.id })).unavailable).toContainEqual(
        expect.objectContaining({ kind: "pending", id: right.ref.id, session: b.ref.id }));
      expect((await runtime.effects.readRecovery({ session: a.ref.id })).unavailable).toEqual([]);
      expect(runtime.effects.unreadableRecords().some(item => item.id === right.ref.id)).toBe(false);
    } finally { await runtime.shutdown(); }
  });

  it("重启后只读命中的原问题和审批，保留终态且不打开其他来源", async () => {
    root = mkdtempSync(join(tmpdir(), "policy-origin-"));
    const host = createNodeHost({ storageRoot: join(root, "store") });
    const first = await nodeRuntime(root, host);
    const a = await first.sessions.create(), b = await first.sessions.create();
    const origin = { session: a.ref.id, run: "first-run" };
    const owner = effectOwner(first), now = await first.readClock();
    const question = await owner.pendings.open({ kind: "text", origin, why: "Which chapter?", ttlMs: 90_000 }, now);
    await first.effects.answer(question.ref, { kind: "text", text: "Seven" });
    const ask = (session: string, run: string) => owner.prepare({
      kind: "local_write", subject: { what: "path", segments: ["summary"] }, origin: { session, run },
      summary: "Write summary", inputFingerprint: session + run,
    }, now);
    const current = await ask(a.ref.id, "next-run");
    const other = await ask(b.ref.id, origin.run);
    await first.effects.cancel(current.ref);
    await first.effects.cancel(other.ref);
    expect((await first.effects.pendings.readByOrigin(origin)).map(item => item.ref)).toEqual([question.ref]);
    await first.shutdown();
    const second = await nodeRuntime(root, host);
    const reads: string[] = [], lists: string[] = [];
    const secure = host.storage.readSecure.bind(host.storage), list = host.storage.list.bind(host.storage);
    const tracked = (kind: string) => kind.endsWith("~effects") || kind.endsWith("~pendings");
    host.storage.readSecure = async input => {
      if (tracked(input.kind)) reads.push(input.id);
      return secure(input);
    };
    host.storage.list = async input => {
      if (tracked(input.kind)) lists.push(input.kind);
      return list(input);
    };
    try {
      expect(await second.effects.pendings.readByOrigin(origin)).toMatchObject([{ ref: question.ref, state: "settled", why: "Which chapter?" }]);
      expect(reads).toEqual([question.ref.id]);
      expect(await second.effects.pendings.readByOrigin({ session: b.ref.id, run: "next-run" })).toEqual([]);
      expect(second.effects.pendings.get(question.ref)).toBeUndefined();
      expect(reads).toEqual([question.ref.id]);
      const recovery = await second.effects.readRecovery({ session: a.ref.id });
      expect(recovery.effects).toMatchObject([{ ref: current.ref, pending: { state: "cancelled" } }]);
      expect((await second.sessions.inspectRecovery(a.ref)).runs).toEqual([]);
      expect(reads).not.toContain(other.ref.id);
      expect(reads).not.toContain(other.pending!.ref.id);
      expect(lists).toEqual([]);
      expect((await second.effects.readRecovery()).effects).toHaveLength(2);
    } finally { await second.shutdown(); }
  });
});

describe("可见恢复查询与原正文完整性", () => {
  it("索引仍在但后续分块不可读时，不能批准旧操作；只挡这一笔，不让整本账读不出（R4-10）", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-effect-unread-"));
    root = temp;
    const firstHost = createNodeHost({ storageRoot: join(temp, "store") });
    const first = await nodeRuntime(temp, firstHost, { maxChunkBytes: 8 });
    const session = await first.sessions.create();
    const review = await publishReview(first, "0123456789abcdefghijklmn");
    const effect = await effectOwner(first).prepare(
      reviewProposal(review.ref, "unread-body", { session: session.ref.id }),
      await first.readClock(),
    );
    await first.shutdown();

    let failedReads = 0;
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    const storage = new Proxy(actual.storage, {
      get(target, key) {
        if (key === "readSecure") {
          return async (input: Parameters<typeof target.readSecure>[0]) => {
            if (
              input.kind.endsWith("~published-resource-chunk") &&
              input.id.startsWith(`${review.ref.id}-`) &&
              input.id !== `${review.ref.id}-0`
            ) {
              failedReads += 1;
              throw Object.assign(new Error("A later original review chunk cannot be read."), {
                code: "STORAGE_UNAVAILABLE",
              });
            }
            return target.readSecure(input);
          };
        }
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const { runtime, modelCalls, writeCalls } = await recoveredRuntime(temp, { ...actual, storage });
    try {
      await expect(runtime.resources.readChunk(review.ref, 8)).rejects.toMatchObject({
        code: "STORAGE_UNAVAILABLE",
      });
      const report = await runtime.listOpenWork();
      const answer = await runtime.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: "allow" })
        .then((value) => ({ value }), (error: unknown) => ({ error }));
      // 缺原审查只挡批准这一笔（批准时现查，拒绝与取消照常）：账照常列得出，这道审批也还在待办里。
      expect({
        unavailable: report.unavailable,
        listed: report.items.some((one) => one.kind === "pending" && one.id === effect.pending!.ref.id),
        answerRejected: "error" in answer,
      }).toEqual({ unavailable: [], listed: true, answerRejected: true });
      expect(failedReads).toBeGreaterThan(0);
      const opened = await runtime.sessions.open(session.ref);
      expect(opened).toBeDefined();
      expect(opened!.ref).toEqual(session.ref);
      expect((await actual.inspectDispatch({ fingerprint: APP.appId + "~" + "unread-body" })).state).toBe("not-dispatched");
      expect(modelCalls()).toBe(0);
      expect(writeCalls()).toBe(0);
    } finally {
      await runtime.shutdown();
    }
  });

  it("原审查启动时不读；批准时读通一次之后，再核只查元数据、不整份重读（OM-C16、R4-10）", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-effect-reread-"));
    root = temp;
    const first = await nodeRuntime(temp, createNodeHost({ storageRoot: join(temp, "store") }), { maxChunkBytes: 8 });
    const session = await first.sessions.create();
    const review = await publishReview(first, "0123456789abcdefghijklmn");
    const effect = await effectOwner(first).prepare(reviewProposal(review.ref, "reread-body", { session: session.ref.id }), await first.readClock());
    await first.shutdown();

    let chunkReads = 0;
    const actual = createNodeHost({ storageRoot: join(temp, "store") });
    const storage = new Proxy(actual.storage, {
      get(target, key) {
        if (key === "readSecure") {
          return async (input: Parameters<typeof target.readSecure>[0]) => {
            if (input.kind.endsWith("~published-resource-chunk") && input.id.startsWith(`${review.ref.id}-`)) chunkReads += 1;
            return target.readSecure(input);
          };
        }
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const { runtime } = await recoveredRuntime(temp, { ...actual, storage });
    try {
      const once = await runtime.listOpenWork();
      expect(once.unavailable).toEqual([]);
      // Restart reads no review body: it is checked when someone approves.
      expect(chunkReads).toBe(0);
      const answer = await runtime.effects.answer(effect.pending!.ref, { kind: "effect-approval", answer: "allow" })
        .then(() => "answered", (error: unknown) => String((error as { code?: string }).code));
      expect(answer).toBe("answered");
      const afterApproval = chunkReads;
      expect(afterApproval).toBeGreaterThan(0);
      // Read through once; looking again (open work, the recovery report) does not read it again.
      await runtime.listOpenWork();
      await runtime.effects.readRecovery();
      expect(chunkReads).toBe(afterApproval);
    } finally {
      await runtime.shutdown();
    }
  });

  it("取消后同进程与新 Runtime 的 readRecovery 都保留原引用和 cancelled，且结束等待仍不能回答", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-effect-recover-cancel-"));
    root = temp;
    const first = await nodeRuntime(temp);
    const session = await first.sessions.create();
    const review = await publishReview(first, "Complete synthetic review: Before -> After");
    const effect = await effectOwner(first).prepare(
      reviewProposal(review.ref, "recover-cancel", { session: session.ref.id }),
      await first.readClock(),
    );
    const pendingRef = effect.pending!.ref;
    const cancelled = await effectOwner(first).pendings.cancel(pendingRef);
    expect(cancelled.state).toBe("cancelled");
    const sameProcess = await first.effects.readRecovery();
    expect(sameProcess.effects).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ref: effect.ref,
          state: "cancelled",
          preparedAtMs: effect.preparedAtMs,
          proposal: expect.objectContaining({
            reviewRef: review.ref,
            origin: { session: session.ref.id },
            inputFingerprint: "recover-cancel",
          }),
          pending: expect.objectContaining({
            ref: pendingRef,
            state: "cancelled",
            origin: { session: session.ref.id },
            preparedAtMs: effect.pending?.preparedAtMs,
          }),
        }),
      ]),
    );
    expect(first.effects.pendings.get(pendingRef)?.state).toBe("cancelled");
    const stored = await firstHostRecord(temp, effect.ref.id);
    await first.shutdown();

    const { runtime, modelCalls, writeCalls, actual } = await recoveredRuntime(temp);
    try {
      expect(runtime.effects.pendings.get(pendingRef)).toBeUndefined();
      expect(await runtime.restorePendings()).toEqual([]);
      const report = await runtime.effects.readRecovery();
      expect(report.unavailable).toEqual([]);
      expect(report.effects).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            ref: effect.ref,
            state: "cancelled",
            preparedAtMs: effect.preparedAtMs,
            proposal: expect.objectContaining({
              reviewRef: review.ref,
              origin: { session: session.ref.id },
            }),
            pending: expect.objectContaining({
              ref: pendingRef,
              state: "cancelled",
              origin: { session: session.ref.id },
              preparedAtMs: effect.pending?.preparedAtMs,
            }),
          }),
        ]),
      );
      const recovered = report.effects.find((one) => one.ref.id === effect.ref.id);
      expect(recovered).toBeDefined();
      if (recovered?.proposal.subject.what === "path") {
        (recovered.proposal.subject.segments as string[]).push("mutated");
      }
      if (recovered?.pending !== undefined) {
        (recovered.pending.options as { index: number; label: string }[]).push({ index: 99, label: "nope" });
        if (recovered.pending.origin !== undefined) {
          (recovered.pending.origin as { session?: string }).session = "forged";
        }
      }
      if (recovered?.proposal.reviewRef !== undefined) {
        (recovered.proposal.reviewRef as { id: string }).id = "forged";
      }
      const again = await runtime.effects.readRecovery();
      const afterMutate = again.effects.find((one) => one.ref.id === effect.ref.id);
      expect(afterMutate?.proposal.subject).toEqual({ what: "path", segments: ["synthetic.txt"] });
      expect(afterMutate?.proposal.reviewRef).toEqual(review.ref);
      expect(afterMutate?.pending?.origin).toEqual({ session: session.ref.id });
      expect(afterMutate?.pending?.options).toEqual(effect.pending?.options);
      await expect(
        runtime.effects.answer(pendingRef, { kind: "effect-approval", answer: "allow" }),
      ).rejects.toMatchObject({ code: "PENDING_ALREADY_SETTLED" });
      let writes = 0;
      await expect(
        effectOwner(runtime).dispatch(effect.ref, { recheck: () => true, run: async () => void (writes += 1) }),
      ).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      expect(writes).toBe(0);
      expect((await actual.inspectDispatch({ fingerprint: APP.appId + "~" + "recover-cancel" })).state).toBe("not-dispatched");
      expect(await firstHostRecord(temp, effect.ref.id)).toEqual(stored);
      expect(modelCalls()).toBe(0);
      expect(writeCalls()).toBe(0);
    } finally {
      await runtime.shutdown();
    }
  });

  it("过期与稍后重建后，readRecovery 对应原期限状态和唯一当前等待", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-effect-recover-ttl-"));
    root = temp;
    const first = await nodeRuntime(temp);
    const session = await first.sessions.create();
    const review = await publishReview(first, "Later and expiry recovery review");
    const laterEffect = await effectOwner(first).prepare(
      reviewProposal(review.ref, "recover-later", { session: session.ref.id }),
      await first.readClock(),
    );
    const later = await first.effects.answer(laterEffect.pending!.ref, { kind: "effect-approval", answer: "later" });
    const expired = await effectOwner(first).prepare(
      {
        ...reviewProposal(review.ref, "recover-expiry", { session: session.ref.id, approvalTtlMs: 80 }),
        subject: { what: "path", segments: ["expiry.txt"] },
      },
      await first.readClock(),
    );
    const expiredPending = expired.pending!.ref;
    await first.shutdown();
    await delay(150);

    const { runtime, modelCalls, writeCalls, actual } = await recoveredRuntime(temp);
    try {
      const report = await runtime.effects.readRecovery();
      const laterHeld = report.effects.find((one) => one.ref.id === laterEffect.ref.id);
      const expiredHeld = report.effects.find((one) => one.ref.id === expired.ref.id);
      expect(laterHeld).toMatchObject({
        ref: laterEffect.ref,
        state: "awaiting-approval",
        pending: {
          ref: later.reopened?.ref,
          state: "open",
          origin: { session: session.ref.id },
          preparedAtMs: laterEffect.pending?.preparedAtMs,
        },
      });
      expect(expiredHeld).toMatchObject({
        ref: expired.ref,
        state: "denied",
        pending: { ref: expiredPending, state: "expired", origin: { session: session.ref.id } },
      });
      const open = await runtime.restorePendings();
      expect(open.map((one) => one.ref.id)).toEqual([later.reopened!.ref.id]);
      expect(runtime.effects.pendings.get(laterEffect.pending!.ref)).toBeUndefined();
      expect(runtime.effects.pendings.get(expiredPending)?.state).toBe("expired");
      await expect(
        runtime.effects.answer(laterEffect.pending!.ref, { kind: "effect-approval", answer: "allow" }),
      ).rejects.toMatchObject({ code: "PENDING_ALREADY_SETTLED" });
      await expect(
        runtime.effects.answer(expiredPending, { kind: "effect-approval", answer: "allow" }),
      ).rejects.toMatchObject({ code: "PENDING_EXPIRED" });
      expect((await actual.inspectDispatch({ fingerprint: APP.appId + "~" + "recover-later" })).state).toBe("not-dispatched");
      expect((await actual.inspectDispatch({ fingerprint: APP.appId + "~" + "recover-expiry" })).state).toBe("not-dispatched");
      expect(modelCalls()).toBe(0);
      expect(writeCalls()).toBe(0);
    } finally {
      await runtime.shutdown();
    }
  });
});

async function firstHostRecord(temp: string, effectId: string) {
  const host = createNodeHost({ storageRoot: join(temp, "store") });
  const held = await host.storage.get({ kind: `${APP.appId}~effects`, id: effectId });
  return held === undefined ? undefined : { version: held.version, tombstoned: held.tombstoned };
}

it("补丁的第 201 行首次审阅与重启后的审阅一致，始终未获批写入", async () => {
  const { temp, before } = await fromChild("patch");
  const { runtime, modelCalls, writeCalls } = await recoveredRuntime(temp);
  try {
    const ref = before.resource as ExactRef<"resource">;
    await runtime.restorePendings();
    expect(runtime.effects.get(before.effect as ExactRef<"effect">)).toMatchObject({
      state: "awaiting-approval", proposal: { reviewRef: ref },
    });
    const review = await fullReview(runtime, ref);
    const all = Array.from({ length: 201 }, (_, i) => "+row " + i);
    expect(review).toMatchObject({ kind: "workspace-patch", preview: { hunks: [{ toCount: 201, lines: ["-Original", "-", ...all] }] } });
    expect(before).toMatchObject({ added: 201, last: "+row 200" });
    expect(readFileSync(join(temp, "project/draft.txt"), "utf8")).toBe("Original\n");
    expect([modelCalls(), writeCalls()]).toEqual([0, 0]);
  } finally { await runtime.shutdown(); }
});
