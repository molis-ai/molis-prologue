import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type ExactRef, type Runtime } from "../src/index.js";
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

async function fromChild(mode: "pending" | "dispatched" | "completed" | "expiry"): Promise<{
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
  const runtime = await createRuntime({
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
      expect((await actual.inspectDispatch({ fingerprint: String(before.fingerprint) })).state).toBe(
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
      expect((await actual.inspectDispatch({ fingerprint: String(before.fingerprint) })).state).toBe("unknown");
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
        runtime.effects.dispatch(effectRef, { recheck: () => true, run: async () => void (writes += 1) }),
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
      expect((await actual.inspectDispatch({ fingerprint: String(before.fingerprint) })).state).toBe("dispatched");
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
    const runtime = await createRuntime({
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
  return createRuntime({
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

describe("可见恢复查询与原正文完整性", () => {
  it("索引仍在但后续分块不可读时，不能批准旧操作；只挡这一笔，不让整本账读不出（R4-10）", async () => {
    const temp = mkdtempSync(join(tmpdir(), "prologue-effect-unread-"));
    root = temp;
    const firstHost = createNodeHost({ storageRoot: join(temp, "store") });
    const first = await nodeRuntime(temp, firstHost, { maxChunkBytes: 8 });
    const session = await first.sessions.create();
    const review = await publishReview(first, "0123456789abcdefghijklmn");
    const effect = await first.effects.prepare(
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
      const answer = await runtime.effects.pendings
        .answer(effect.pending!.ref, { kind: "effect-approval", answer: "allow" }, await runtime.readClock())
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
      expect((await actual.inspectDispatch({ fingerprint: "unread-body" })).state).toBe("not-dispatched");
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
    const effect = await first.effects.prepare(reviewProposal(review.ref, "reread-body", { session: session.ref.id }), await first.readClock());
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
      const answer = await runtime.effects.pendings
        .answer(effect.pending!.ref, { kind: "effect-approval", answer: "allow" }, await runtime.readClock())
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
    const effect = await first.effects.prepare(
      reviewProposal(review.ref, "recover-cancel", { session: session.ref.id }),
      await first.readClock(),
    );
    const pendingRef = effect.pending!.ref;
    const cancelled = await first.effects.pendings.cancel(pendingRef);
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
        runtime.effects.pendings.answer(
          pendingRef,
          { kind: "effect-approval", answer: "allow" },
          await runtime.readClock(),
        ),
      ).rejects.toMatchObject({ code: "PENDING_ALREADY_SETTLED" });
      let writes = 0;
      await expect(
        runtime.effects.dispatch(effect.ref, { recheck: () => true, run: async () => void (writes += 1) }),
      ).rejects.toMatchObject({ code: "EFFECT_NOT_AUTHORIZED" });
      expect(writes).toBe(0);
      expect((await actual.inspectDispatch({ fingerprint: "recover-cancel" })).state).toBe("not-dispatched");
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
    const laterEffect = await first.effects.prepare(
      reviewProposal(review.ref, "recover-later", { session: session.ref.id }),
      await first.readClock(),
    );
    const later = await first.effects.pendings.answer(
      laterEffect.pending!.ref,
      { kind: "effect-approval", answer: "later" },
      await first.readClock(),
    );
    const expired = await first.effects.prepare(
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
        runtime.effects.pendings.answer(
          laterEffect.pending!.ref,
          { kind: "effect-approval", answer: "allow" },
          await runtime.readClock(),
        ),
      ).rejects.toMatchObject({ code: "PENDING_ALREADY_SETTLED" });
      await expect(
        runtime.effects.pendings.answer(
          expiredPending,
          { kind: "effect-approval", answer: "allow" },
          await runtime.readClock(),
        ),
      ).rejects.toMatchObject({ code: "PENDING_EXPIRED" });
      expect((await actual.inspectDispatch({ fingerprint: "recover-later" })).state).toBe("not-dispatched");
      expect((await actual.inspectDispatch({ fingerprint: "recover-expiry" })).state).toBe("not-dispatched");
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
