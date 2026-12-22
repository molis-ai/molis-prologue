import { createDeliveryBox } from "../src/delivery/core/index.js";
import { deliveryOwner, hostRows, openForInspection } from "./support/storage-inspection.js";
import {
  createLocalQueue,
  type StoredTask,
  type TaskRowStore,
} from "../src/orchestration/core/index.js";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createCharacterRegistry,
  createSkillRegistry,
  discoverSkills,
  type AuditEntry,
  type ElicitReply,
  type ElicitRequest,
  type ModelEvent,
  type PrologueError,
  type ScenarioPack,
} from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { createPrologueError, isPrologueError, mintRef } from "../src/kernel/core/index.js";
import { parsePattern } from "../src/kernel/core/index.js";
import {
  createRunBoard,
  createWaitOwner,
  watchSubagentAuthority,
  type StoredWait,
  type WaitRowStore,
} from "../src/orchestration/core/index.js";
import type { EnvelopeRowStore, StoredEnvelope } from "../src/delivery/core/index.js";
import { postOAuthForm } from "../src/mcp/plugin/oauth-node.js";
import { openMcpStdio, type McpProcessPort } from "../src/mcp/plugin/stdio.js";
import { createGitSkillFetcher } from "../src/skill/plugin/git.js";
import { createPluginInstaller } from "../src/plugin/core/index.js";
import { assembleAudit } from "../src/composition/core/assemble-integrations.js";
import { resolveModuleConfig } from "../src/composition/core/config.js";
import { createRunPermissions } from "../src/composition/core/runtime-permissions.js";
import { MAX_LEDGER_FAILURES, pushLedgerFailure } from "../src/composition/core/runtime-support.js";
import type { BackgroundOutput, PrologueHost } from "../src/host/core/index.js";
import type { Run } from "../src/session/core/index.js";
import { bound } from "./support/bound.js";

const APP = { appId: "prologue.r2.polish", appVersion: "0.1.0" };
const SECRET_BYTES = new TextEncoder().encode("sk-test");
const EGRESS_PUBLIC = { resolveHost: async () => ["93.184.216.34"] };

function wrapHostStorage(
  base: PrologueHost,
  overrides: Partial<PrologueHost["storage"]>,
  hostOverrides?: Partial<PrologueHost>,
): PrologueHost {
  const storage = Object.assign(
    Object.create(Object.getPrototypeOf(base.storage) as object),
    base.storage,
    overrides,
  ) as PrologueHost["storage"];
  return Object.assign(
    Object.create(Object.getPrototypeOf(base) as object),
    base,
    { storage },
    hostOverrides ?? {},
  ) as PrologueHost;
}

const waitTerminal = (run: { subscribe: (listener: (event: ModelEvent) => void) => void }): Promise<ModelEvent> =>
  new Promise((resolve) => {
    run.subscribe((ev) => {
      if (ev.type === "completed" || ev.type === "failed" || ev.type === "cancelled") resolve(ev);
    });
  });

async function expectErrorCode(fn: () => Promise<unknown>, code: string): Promise<PrologueError> {
  try {
    await fn();
  } catch (error) {
    expect(isPrologueError(error)).toBe(true);
    expect((error as PrologueError).code).toBe(code);
    return error as PrologueError;
  }
  throw new Error(`expected error ${code}`);
}

describe("R2 #1: command conditions & wait observations", () => {
  it("checks syntax without executing or prohibiting particular quantifier shapes", () => {
    const nested = [
      "((a|a))+b",
      "(?:(?:a|aa))+b",
      ".*[a-z]+",
      "\\w+[a-z]+",
      ".*a?.*a?.*a?x",
      "(.*)(.*)(.*)x",
      ".*(?:).*",
      "a+a+a+a+b",
      "a+b*a+",
      "((?=a)a)+",
      "^([a-z]+)+$",
    ];
    const safe = [
      "[0-9]+[a-z]+",
      "[A-Z]+[0-9]+",
      "[A-Z]{2}[0-9]{4}",
      "(\\d{2}:)+",
      "(?:[0-9a-f]{2}:)+",
      "READY:\\s+\\d+",
      "\\u{2000}",
      "(\\u{41})+",
      "^v\\d+\\.\\d+\\.\\d+$",
      "(?:INFO|WARN|ERROR):\\s+[a-z0-9_-]+",
    ];
    for (const pattern of [...nested, ...safe]) {
      expect(() => parsePattern(pattern), pattern).not.toThrow();
    }
  });

  it("wait-observations fails an invalid persisted command match instead of silently matching arbitrary output", async () => {
    const waitId = "w-unsafe-match";
    const stored: StoredWait = {
      id: waitId,
      session: mintRef("session", "s1"),
      scope: { kind: "board-step" as const, board: "b1", node: "n1", generation: 1 },
      on: [{ kind: "command", task: "cmd-1", until: "output", match: "(unclosed" }],
      mode: "all",
      until: "success",
      onFailure: "block",
      onEarlyContinue: "keep",
      deadlineMs: 60_000,
      autoContinue: false,
      reason: "watch output",
      by: "agent",
      state: "waiting",
      observations: [{ status: "pending", atMs: 1_000 }],
      createdAtMs: 1_000,
    };
    const store: WaitRowStore = {
      async put() { return { at: 2 }; },
      async list() { return [{ at: 1, value: structuredClone(stored) }]; },
    };
    const owner = createWaitOwner({
      newId: () => "w-new",
      now: async () => 2_000,
      store,
      board: {
        arm: async () => undefined,
        settle: async () => undefined,
        prepareStepCancellation: () => async () => undefined,
      },
      sources: {
        command: () => ({
          id: "cmd-1",
          session: mintRef("session", "s1"),
          summary: "echo",
          state: "running",
          stdout: "arbitrary hello world",
          stderr: "",
          startedAtMs: 1_000,
          truncated: false,
        }),
        commandOutput: async () => ({ text: "should never be called", cursor: 10, stderrCursor: 0, done: false, matched: "should never be called" }),
        envelope: () => undefined,
        replyTo: () => undefined,
        node: () => undefined,
        question: () => undefined,
        pending: () => undefined,
        holds: () => true,
      },
    });
    try {
      await owner.registry.hydrate();
      await owner.registry.check(2_000);
      const after = owner.registry.get(waitId);
      expect(after?.state).toBe("failed");
      expect(after?.observations[0]?.status).toBe("failed");
      expect(after?.observations[0]?.note).toContain("invalid");
    } finally {
      owner.registry.close();
    }
  });
});

describe("R2 #2: delivery WriteBatch baseline rollback, validation side effects, ttlMs<=0 order, non-starving flush & shutdown reporting", () => {
  it("rolls back double failures to persisted baseline, avoids send() side effects on invalid calls, orders ttlMs<=0 events, and never starves flush()", async () => {
    let id = 0;
    const rows = new Map<string, StoredEnvelope>();
    const failures: Array<Error | undefined> = [];
    let onPutStart: (() => void) | undefined;
    const store: EnvelopeRowStore = {
      async put({ id: rowId, value }) {
        onPutStart?.();
        const err = failures.shift();
        if (err !== undefined) throw err;
        rows.set(rowId, structuredClone(value));
      },
      async list() {
        return [...rows.values()].map((value) => ({ value: structuredClone(value) }));
      },
    };
    const from = mintRef("session", "s-from");
    const to = mintRef("session", "s-to");
    const badTo = mintRef("session", "s-unknown");
    const box = createDeliveryBox({
      newId: () => `env-${++id}`,
      canReceive: (ref) => ref.id !== badTo.id,
      store,
    });
    const events: string[] = [];
    box.subscribe((ev) => events.push(`${ev.type}:${ev.envelope.ref.id}:${ev.envelope.state}`));

    // 1. Never-persisted envelope failing on send + transition rolls back completely (deleted, not stale memory).
    failures.push(new Error("fail-1"), new Error("fail-2"));
    const unsaved = box.send({ from, to, kind: "notice", body: "never saved", idempotencyKey: "k-unsaved" }, 1_000);
    box.markDelivered(unsaved.ref, 1_010);
    await expect(box.flush()).rejects.toThrow("fail-1");
    expect(() => box.get(unsaved.ref)).toThrow();

    // 2. Persisted v1 envelope with interleaved v2/v3 double failure rolls back to persisted v1 ("queued").
    const v1 = box.send({ from, to, kind: "notice", body: "persisted v1", idempotencyKey: "k-v1", ttlMs: 60_000 }, 2_000);
    await box.flush();
    expect(rows.get(v1.ref.id)?.state).toBe("queued");
    failures.push(new Error("fail-v2"), new Error("fail-v3"));
    box.markDelivered(v1.ref, 2_010);
    box.respond(v1.ref, true, 2_020);
    await expect(box.flush()).rejects.toThrow("fail-v2");
    expect(box.get(v1.ref).state).toBe("queued");

    // 3. Invalid send() must not trigger lazy expiration on unrelated expired envelopes.
    const expiring = box.send({ from, to, kind: "notice", body: "soon expired", idempotencyKey: "k-exp", ttlMs: 10 }, 3_000);
    await box.flush();
    expect(() =>
      box.send({ from, to: badTo, kind: "notice", body: "bad target", idempotencyKey: "k-bad" }, 5_000),
    ).toThrow();
    expect(rows.get(expiring.ref.id)?.state).toBe("queued");

    // 4. ttlMs <= 0 emits "sent" BEFORE "state:expired".
    events.length = 0;
    const instant = box.send({ from, to, kind: "notice", body: "instant expire", idempotencyKey: "k-zero", ttlMs: 0 }, 6_000);
    await box.flush();
    const sentIdx = events.indexOf(`sent:${instant.ref.id}:expired`);
    const stateIdx = events.indexOf(`state:${instant.ref.id}:expired`);
    expect(sentIdx).toBeGreaterThanOrEqual(0);
    expect(stateIdx).toBeGreaterThan(sentIdx);

    // 5. flush() resolves at its fixed batch cutoff instead of starving under continuous new writes.
    let extraSent = 0;
    onPutStart = () => {
      if (extraSent < 5) {
        extraSent += 1;
        box.send({ from, to, kind: "notice", body: `extra-${extraSent}`, idempotencyKey: `k-extra-${extraSent}` }, 7_000 + extraSent);
      }
    };
    box.send({ from, to, kind: "notice", body: "trigger", idempotencyKey: "k-trigger" }, 7_000);
    await box.flush();
    // Cutoff batch finished without being starved by all 5 cascading writes!
    expect(extraSent).toBeGreaterThanOrEqual(1);
    expect(extraSent).toBeLessThan(5);
    onPutStart = undefined;
    await box.flush();

    // 6. Earlier put failure followed by a later successful put in the same batch surfaces the first error while retaining persisted latest state, and next flush succeeds.
    const latest = box.send({ from, to, kind: "notice", body: "supersede", idempotencyKey: "k-sup" }, 8_000);
    await box.flush();
    failures.push(new Error("transient-1"), undefined);
    box.markDelivered(latest.ref, 8_010);
    box.respond(latest.ref, true, 8_020);
    await expect(box.flush()).rejects.toThrow("transient-1");
    expect(box.get(latest.ref).state).toBe("accepted");
    expect(rows.get(latest.ref.id)?.state).toBe("accepted");
    await expect(box.flush()).resolves.toBeUndefined();
  });

  it("runtime shutdown records delivery flush failure into ledgerFailures and audit sink instead of swallowing it", async () => {
    const base = createMemoryHost();
    let failEnvelopeWrite = false;
    const host = wrapHostStorage(base, {
      async commit(req) {
        if (failEnvelopeWrite && req.kind.includes("envelopes")) {
          throw createPrologueError("STORAGE_UNAVAILABLE", "simulated envelope flush error");
        }
        return base.storage.commit(req);
      },
    });
    const audited: AuditEntry[] = [];
    const runtime = await openForInspection({
      app: APP,
      host,
      preset: "local-agent",
      audit: { record: (entry) => audited.push(entry) },
    });
    const session = await runtime.sessions.create();
    failEnvelopeWrite = true;
    deliveryOwner(runtime).send({ from: session.ref, to: session.ref, kind: "notice", body: "will fail flush", idempotencyKey: "k-fail-sd" }, 1_000);
    await runtime.shutdown();
    expect(runtime.ledgerFailures.some((e) => e.kind === "ledger-write-failed" && (e.detail ?? "").includes("delivery flush failed during shutdown"))).toBe(true);
    expect(audited.some((e) => e.kind === "ledger-write-failed" && (e.detail ?? "").includes("delivery flush failed during shutdown"))).toBe(true);
  });
});

describe("R2 #3: queue retry/cancel persistence failure recovery & concurrent cancel race", () => {
  it("moves task out of zombie running on retry save failure and aborts raced tick() during cancel()", async () => {
    const now = 1_000;
    let id = 0;
    const rows = new Map<string, StoredTask>();
    let failNextState: string | undefined;
    let holdPutState: string | undefined;
    let releaseHoldPut: (() => void) | undefined;
    const store: TaskRowStore = {
      async get(_scope, rowId) {
        const hit = rows.get(rowId);
        return hit === undefined ? undefined : { value: structuredClone(hit), shape: 1 };
      },
      async put({ id: rowId, value }) {
        if (holdPutState !== undefined && value.state === holdPutState) {
          holdPutState = undefined;
          await new Promise<void>((resolve) => { releaseHoldPut = resolve; });
        }
        if (failNextState !== undefined && value.state === failNextState) {
          failNextState = undefined;
          throw new Error(`disk fail on ${value.state}`);
        }
        rows.set(rowId, structuredClone(value));
      },
      async list() {
        return [...rows.values()].map((value) => ({ value: structuredClone(value) }));
      },
    };

    let runnerMode: "fail" | "hang" = "fail";
    let hangAborted = false;
    let releaseHang: (() => void) | undefined;
    let syncFireArm = false;
    let racedTick: Promise<unknown> | undefined;
    const queue = createLocalQueue({
      newId: () => `t-${++id}`,
      now: async () => now,
      detached: () => true,
      arm: (ms, fn) => {
        if (syncFireArm && ms === 0) {
          syncFireArm = false;
          // Simulate tick() starting the task right as resolveReconcile("retry") rearms, before parked cancel() resumes!
          racedTick = queue.tick(now);
          return () => undefined;
        }
        const handle = setTimeout(fn, ms);
        return () => clearTimeout(handle);
      },
      store,
      runner: async (_task, signal) => {
        if (runnerMode === "fail") return { outcome: "retry" };
        await new Promise<void>((resolve) => {
          releaseHang = resolve;
          if (signal.aborted) {
            hangAborted = true;
            resolve();
            return;
          }
          signal.addEventListener("abort", () => {
            hangAborted = true;
            resolve();
          }, { once: true });
        });
      },
    });
    try {
      const task = await queue.enqueue({
        key: "k-retry-save-fail",
        sessionRef: mintRef("session", "s1"),
        work: { kind: "job", payload: {} },
        dueAtMs: 1_000,
        maxAttempts: 3,
      });
      failNextState = "queued";
      await expect(queue.tick(now)).rejects.toThrow("disk fail on queued");
      expect(queue.get(task.ref)?.state).toBe("reconcile-required");

      const resolved = await queue.resolveReconcile(task.ref, "cancel");
      expect(resolved.state).toBe("cancelled");

      runnerMode = "hang";
      const task2 = await queue.enqueue({
        key: "k-race-cancel",
        sessionRef: mintRef("session", "s1"),
        work: { kind: "job", payload: {} },
        dueAtMs: 1_000,
        maxAttempts: 2,
      });
      rows.set(task2.ref.id, { ...rows.get(task2.ref.id)!, state: "running" });
      await queue.hydrate();
      expect(queue.get(task2.ref)?.state).toBe("reconcile-required");

      holdPutState = "queued";
      syncFireArm = true;
      const retryPromise = queue.resolveReconcile(task2.ref, "retry");
      // Wait for resolveReconcile to enter resolving save(queued).
      for (let i = 0; i < 20 && releaseHoldPut === undefined; i += 1) {
        await Promise.resolve();
      }
      expect(releaseHoldPut).toBeDefined();
      // Park cancel() on resolving while resolveReconcile is mid-save.
      const cancelPromise = queue.cancel(task2.ref);
      releaseHoldPut!();
      await retryPromise;
      await cancelPromise;
      await racedTick;
      releaseHang?.();
      expect(racedTick).toBeDefined();
      expect(queue.get(task2.ref)?.state).toBe("cancelled");
      // Either cancel() aborted control before runner started (runs === 0) or aborted the running signal (hangAborted === true).
      expect(hangAborted || queue.get(task2.ref)?.runs === 0).toBe(true);
    } finally {
      queue.detachTimers();
    }
  });
});

describe("R2 #4: waits backoff/permanent-conflict, continueEarly cancelStep, blocked report & reopen redaction", () => {
  it("stops retrying permanent conflicts, cancels child steps even when settleBoard fails, and records blocked explanation", async () => {
    let id = 0;
    const board = createRunBoard(() => `b-${++id}`);
    let state = await board.open({ key: "r2-waits-board" });
    state = await board.add({
      ref: state.ref,
      expectedVersion: state.version,
      nodes: [
        { id: "parent", title: "Parent", dependsOn: [], onFailure: "block-for-human" },
        { id: "child", title: "Child", dependsOn: [], parent: "parent", onFailure: "block-for-human" },
      ],
    });
    state = await board.transition({ ref: state.ref, expectedVersion: state.version, nodeId: "parent", to: "running" });
    state = await board.transition({ ref: state.ref, expectedVersion: state.version, nodeId: "child", to: "running" });

    let settleMode: "transient" | "permanent" | "ok" = "transient";
    let settleCalls = 0;
    const cancelledSteps: string[] = [];
    const owner = createWaitOwner({
      newId: () => `w-${++id}`,
      now: async () => 2_000,
      board: {
        arm: ({ scope, wait, target, auto, ends }) =>
          board.armWait({ ref: mintRef("task-board", scope.board), scope: { node: scope.node, generation: scope.generation }, wait, target, auto, ...(ends === undefined ? {} : { ends }) }),
        settle: async (req) => {
          settleCalls += 1;
          if (settleMode === "transient") throw new Error("transient storage error");
          if (settleMode === "permanent") throw createPrologueError("TASKBOARD_CONFLICT", "permanent board conflict");
          await board.settleWait({
            ref: mintRef("task-board", req.board),
            nodeId: req.node,
            wait: req.wait,
            outcome: req.outcome,
            onFailure: req.onFailure,
            ...(req.reason === undefined ? {} : { reason: req.reason }),
            ...(req.atMs === undefined ? {} : { atMs: req.atMs }),
          });
        },
        prepareStepCancellation: ({ node }) => async () => {
          cancelledSteps.push(node);
        },
      },
      sources: {
        command: () => undefined,
        commandOutput: async () => undefined,
        envelope: () => undefined,
        replyTo: () => undefined,
        node: (boardId, nodeId) => {
          const n = board.get(mintRef("task-board", boardId)).nodes.find((one) => one.id === nodeId);
          return n === undefined ? undefined : { state: n.state };
        },
        question: () => undefined,
        pending: () => undefined,
        holds: (boardId, nodeId, waitId) => board.get(mintRef("task-board", boardId)).nodes.find((n) => n.id === nodeId)?.wait?.ref.id === waitId,
      },
    });
    try {
      const parentGen = board.get(state.ref).nodes.find((n) => n.id === "parent")!.generation;
      const armed = await owner.registry.arm(
        {
          session: mintRef("session", "s1"),
          reason: "wait for child",
          arrangement: {
            scope: { kind: "board-step" as const, board: state.ref.id, node: "parent", generation: parentGen },
            on: [{ kind: "node", board: state.ref.id, node: "child" }],
            mode: "all",
            until: "success",
            onFailure: "block",
            onEarlyContinue: "cancel",
            deadlineMs: 60_000,
            autoContinue: false,
          },
        },
        1_000,
      );
      await expect(owner.registry.continueEarly(armed.wait.ref.id, 1_500)).rejects.toThrow("transient storage error");
      expect(cancelledSteps).toEqual(["child"]);

      settleMode = "permanent";
      const beforePerm = settleCalls;
      await expect(owner.registry.check(2_000)).rejects.toThrow("permanent board conflict");
      expect(settleCalls).toBe(beforePerm + 1);
      await expect(owner.registry.check(3_000)).resolves.toBeUndefined();
      expect(settleCalls).toBe(beforePerm + 1);
    } finally {
      owner.registry.close();
    }

    let state2 = await board.open({ key: "r2-blocked-report" });
    state2 = await board.add({
      ref: state2.ref,
      expectedVersion: state2.version,
      nodes: [
        { id: "parent2", title: "Parent2", dependsOn: [], onFailure: "block-for-human" },
        { id: "child2", title: "Child2", dependsOn: [], parent: "parent2", onFailure: "block-for-human" },
      ],
    });
    state2 = await board.transition({ ref: state2.ref, expectedVersion: state2.version, nodeId: "parent2", to: "running" });
    state2 = await board.transition({ ref: state2.ref, expectedVersion: state2.version, nodeId: "child2", to: "running" });
    state2 = await board.transition({ ref: state2.ref, expectedVersion: state2.version, nodeId: "child2", to: "failed" });
    const parent2Gen = board.get(state2.ref).nodes.find((n) => n.id === "parent2")!.generation;
    await board.armWait({
      ref: state2.ref,
      scope: { node: "parent2", generation: parent2Gen },
      wait: mintRef("wait", "w-end-step"),
      target: mintRef("session", "s1"),
      auto: false,
      ends: true,
    });
    const settledBoard = await board.settleWait({
      ref: state2.ref,
      nodeId: "parent2",
      wait: mintRef("wait", "w-end-step"),
      outcome: "satisfied",
      onFailure: "block",
      atMs: 5_000,
    });
    const parent2Node = settledBoard.nodes.find((n) => n.id === "parent2")!;
    expect(parent2Node.state).toBe("blocked");
    expect(parent2Node.reports.some((r) => r.note.includes("moved to blocked"))).toBe(true);
  });

  it("redacts secrets and local paths in reopen settleWait failure diagnostics", async () => {
    const base = createMemoryHost();
    const first = await openForInspection({ app: APP, host: base, preset: "local-agent" });
    const session = await first.sessions.create();
    const boardState = await first.boards.open({ key: "reopen-redact" });
    const withNodes = await first.boards.add({
      ref: boardState.ref,
      expectedVersion: boardState.version,
      nodes: [
        { id: "step-a", title: "A", dependsOn: [], onFailure: "block-for-human" },
        { id: "step-b", title: "B", dependsOn: [], onFailure: "block-for-human" },
      ],
    });
    const running = await first.boards.transition({
      ref: boardState.ref,
      expectedVersion: withNodes.version,
      nodeId: "step-a",
      to: "running",
    });
    const stepAGen = running.nodes.find((n) => n.id === "step-a")!.generation;
    const now = (await first.readClock()).wallTimeMs;
    await first.waits.arm(
      {
        session: session.ref,
        by: "app",
        reason: "wait on step-b",
        arrangement: {
          scope: { kind: "board-step" as const, board: boardState.ref.id, node: "step-a", generation: stepAGen },
          on: [{ kind: "node", board: boardState.ref.id, node: "step-b" }],
          mode: "all",
          until: "success",
          onFailure: "block",
          onEarlyContinue: "keep",
          deadlineMs: now + 60_000,
          autoContinue: false,
          afterwards: "end-step",
        },
      },
    );
    // Remove the persisted wait row so reopen sees an armed wait missing on disk and calls boards.settleWait().
    const waitRows = (await hostRows(first).list({ kind: "waits" })).records;
    expect(waitRows.length).toBeGreaterThanOrEqual(1);
    for (const row of waitRows) {
      await hostRows(first).discard({ kind: "waits", id: row.id });
    }
    await first.shutdown();

    const secretHost = wrapHostStorage(base, {
      async commit(req) {
        if (req.kind.includes("taskboards")) {
          throw new Error("boom Bearer sk-secret-1234567890abcdef at /Users/alice/private/db.sqlite");
        }
        return base.storage.commit(req);
      },
      async commitBatch(req) {
        if (JSON.stringify(req).includes("taskboards")) {
          throw new Error("boom Bearer sk-secret-1234567890abcdef at /Users/alice/private/db.sqlite");
        }
        return base.storage.commitBatch(req);
      },
    });
    const reopened = await openForInspection({ app: APP, host: secretHost, preset: "local-agent" });
    try {
      const diag = reopened.ledgerFailures.find((e) => (e.detail ?? "").includes("could not settle during reopen"));
      expect(diag).toBeDefined();
      expect(diag!.detail).not.toContain("sk-secret-1234567890abcdef");
      expect(diag!.detail).not.toContain("/Users/alice/private");
    } finally {
      await reopened.shutdown();
    }
  });
});

describe("R2 #5 & #10: MCP OAuth DNS pinning & timeout coverage", () => {
  it("rejects non-loopback hostnames resolving to loopback, aborts hung DNS within timeoutMs, and connects to the address it checked", async ({ onTestFinished }) => {
    const form = { grant_type: "authorization_code", code: "abc" };
    let resolveHost: (hostname: string) => Promise<readonly string[]> = async () => ["127.0.0.1"];
    const storageRoot = mkdtempSync(join(tmpdir(), "prologue-oauth-dns-"));
    const host = createNodeHost({ storageRoot, resolveHost: (hostname) => resolveHost(hostname) });
    onTestFinished(async () => {
      await host.closeStorage();
      rmSync(storageRoot, { recursive: true, force: true });
    });
    await host.handshake({ app: { appId: "oauth.fixture", appVersion: "1.0.0" } });
    await host.allowNetwork({ mcp: true, loopback: true });
    await expectErrorCode(() => postOAuthForm(host, "https://rebind.example.com/token", form, 5_000), "NETWORK_TARGET_DENIED");

    resolveHost = () => new Promise<readonly string[]>(() => { /* intentionally never resolves */ });
    const start = Date.now();
    const err = await expectErrorCode(() => postOAuthForm(host, "https://slow-dns.example.com/token", form, 80), "MCP_AUTH_FAILED");
    expect(err.safeMessage).toContain("80ms");
    expect(Date.now() - start).toBeLessThan(2_000);

    const server = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ access_token: "tok-pinned-ok" }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    try {
      resolveHost = async () => ["127.0.0.1"];
      const reply = await postOAuthForm(host, `http://localhost:${port}/token`, form, 5_000);
      expect(reply.access_token).toBe("tok-pinned-ok");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("R2 #6 & #12: audit exporter drain, monotonic bounded ledgerFailures, and runPermissions.flush()", () => {
  it("drains audit entries queued during completion microtask and keeps monotonic seq with 256 cap", async () => {
    const exported: number[] = [];
    let releaseFirst: (() => void) | undefined;
    let calls = 0;
    const probeExporter = { export: async () => undefined };
    const host = createMemoryHost();
    const probe = await openForInspection({ app: APP, host, preset: "local-agent", slots: { exporter: { impl: probeExporter } } });
    const assembly = probe.assembly;
    await probe.shutdown();

    const exporter = {
      export: async (entries: readonly AuditEntry[]) => {
        calls += 1;
        if (calls === 1) {
          await new Promise<void>((resolve) => { releaseFirst = resolve; });
        }
        for (const entry of entries) exported.push(entry.seq);
      },
    };
    const ledgerFailures: AuditEntry[] = [];
    const { exportAudit, flushExports } = assembleAudit({
      input: { app: APP, host, slots: { exporter: { impl: exporter } } },
      assembly,
      runtimeConfig: resolveModuleConfig(),
      ledgerFailures,
    });
    exportAudit({ seq: 1, kind: "ledger-write-failed", detail: "first" });
    await Promise.resolve();
    releaseFirst?.();
    exportAudit({ seq: 2, kind: "ledger-write-failed", detail: "second" });
    await flushExports();
    expect(exported).toEqual([1, 2]);

    for (let i = 0; i < MAX_LEDGER_FAILURES + 20; i += 1) {
      pushLedgerFailure(ledgerFailures, { kind: "ledger-write-failed", detail: `item ${i} Bearer sk-secret-abcdef123456` });
    }
    expect(ledgerFailures).toHaveLength(MAX_LEDGER_FAILURES);
    expect(ledgerFailures[ledgerFailures.length - 1]!.seq).toBe(MAX_LEDGER_FAILURES + 20);
    expect(ledgerFailures[0]!.seq).toBe(21);
    expect(ledgerFailures[0]!.detail).not.toContain("sk-secret-abcdef123456");
  });

  it("runPermissions.flush() drains newly enqueued forgetSession writes before resolving", async () => {
    const ledgerFailures: AuditEntry[] = [];
    const live = new Set<Run>();
    let releaseFirst: (() => void) | undefined;
    let discards = 0;
    const base = createMemoryHost();
    const runtime = await openForInspection({ app: APP, host: base, preset: "local-agent" });
    const scopedStore = hostRows(runtime);
    const originalDiscard = scopedStore.discard.bind(scopedStore);
    const wrappedStore = Object.assign(Object.create(Object.getPrototypeOf(scopedStore) as object), scopedStore, {
      async discard(req: Parameters<typeof scopedStore.discard>[0]) {
        discards += 1;
        if (discards === 1) {
          await new Promise<void>((resolve) => { releaseFirst = resolve; });
        }
        return originalDiscard(req);
      },
    }) as typeof scopedStore;
    const perms = createRunPermissions(
      {
        port: {
          check: () => undefined,
          recordGrant: () => ({ grantId: "g1" }),
          onRevoked: () => () => undefined,
        },
        identity: { scope: "space-1", principal: "person-1" },
      },
      ledgerFailures,
      live,
      wrappedStore,
    )!;
    try {
      await perms.hydrate();
      const firstForget = perms.forgetSession("s1");
      const flushPromise = perms.flush();
      const secondForget = perms.forgetSession("s2");
      for (let i = 0; i < 20 && releaseFirst === undefined; i += 1) {
        await Promise.resolve();
      }
      releaseFirst?.();
      await Promise.all([firstForget, secondForget, flushPromise]);
      expect(discards).toBe(2);
    } finally {
      perms.close();
      await runtime.shutdown();
    }
  });
});

describe("R2 #7: scenario-pack in-flight create, live run pinning, and failed same-id rebind rollback", () => {
  it("protects in-flight sessions.create, preserves live run pack characters across rebind, and restores previous character on failed rebind", async () => {
    const registration = {
          name: "acme.tool",
          description: "tool",
          parameters: { type: "object", properties: {}, required: [] },
          effectKind: "read",
          timeoutMs: 1_000,
          idempotent: true,
        } as const;
    const packV1: ScenarioPack = {
      id: "acme.r2",
      roster: [{ role: "worker", skills: [], writes: false }],
    };
    const packV2SameId: ScenarioPack = {
      id: "acme.r2",
      roster: [{ role: "worker", skills: [], writes: true }],
    };
    const otherPack: ScenarioPack = {
      id: "acme.other",
      roster: [{ role: "planner", skills: [], writes: false }],
    };

    let holdCreateSession: (() => void) | undefined;
    let createHeld = false;
    let failNextSessionCommit = false;
    let releaseRunModel: (() => void) | undefined;
    let waitForModel = false;
    const base = createMemoryHost({
      network: { model: true },
      script: {
        turns: [{
          frames: [
            'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"done"}}\n',
            'data: {"type":"message_stop"}\n',
          ],
        }],
      },
    });
    const host = wrapHostStorage(
      base,
      {
        async commit(req) {
          if (req.kind.includes("sessions") && createHeld) {
            createHeld = false;
            await new Promise<void>((resolve) => { holdCreateSession = resolve; });
          }
          if (req.kind.includes("sessions") && failNextSessionCommit) {
            failNextSessionCommit = false;
            throw createPrologueError("STORAGE_UNAVAILABLE", "rebind commit failed");
          }
          return base.storage.commit(req);
        },
      },
      {
        async prepareModelNetwork(req) {
          if (waitForModel) {
            await new Promise<void>((resolve) => { releaseRunModel = resolve; });
          }
          return base.prepareModelNetwork(req);
        },
      },
    );

    const runtime = await openForInspection({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
    });
    try {
      const s1 = await runtime.sessions.create({ pack: packV1, tools: [{ registration, run: async () => "1" }] });
      const workerRef = runtime.sessions.rosterOf(s1.ref)!.byRole.get("worker")!;
      createHeld = true;
      const creatingS2 = runtime.sessions.create({ pack: packV1, tools: [{ registration, run: async () => "2" }] });
      await Promise.resolve();
      await runtime.sessions.purge(await s1.previewPurge());
      expect(runtime.characters.resolve(workerRef).ref).toEqual(workerRef);
      holdCreateSession?.();
      const s2 = await creatingS2;

      expect(runtime.characters.resolve(workerRef).input.role).toContain("reads only");
      const s3 = await runtime.sessions.create({ pack: otherPack });
      failNextSessionCommit = true;
      await expect(runtime.sessions.open(s3.ref, { pack: packV2SameId, tools: [{ registration, run: async () => "v2" }] })).rejects.toThrow();
      // Failed same-pack-id bind on s3 must restore s2's previous packV1 character definition ("reads only"), not leave packV2SameId ("may change files")!
      expect(runtime.characters.resolve(workerRef).input.role).toContain("reads only");

      const cred = (await runtime.credentials.write({ label: "k", secret: { plaintext: SECRET_BYTES } })).ref;
      waitForModel = true;
      const started = await runtime.startAgentRun({
        session: s2,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred,
          messages: [{ role: "user", text: "hi" }],
        },
        agent: { mode: "build", characterRef: workerRef },
      });
      for (let i = 0; i < 50 && releaseRunModel === undefined; i += 1) {
        await new Promise((r) => setTimeout(r, 5));
      }
      await runtime.sessions.open(s2.ref, { pack: otherPack });
      expect(runtime.characters.resolve(workerRef).ref).toEqual(workerRef);

      const terminal = waitTerminal(started.run);
      releaseRunModel?.();
      expect((await terminal).type).toBe("completed");
      expect(() => runtime.characters.resolve(workerRef)).toThrow();
    } finally {
      releaseRunModel?.();
      await runtime.shutdown();
    }
  });
});

describe("R2 #8: MCP stdio per-request elicitation isolation and clock error resilience", () => {
  it("cancels only the owning request's elicitation, declines orphaned elicitations, and handles slice.done even when now() throws", async () => {
    const clock = 1_000;
    let failClock = false;
    const pendingReads: ((out: BackgroundOutput) => void)[] = [];
    const sentFrames: unknown[] = [];
    let buffered = "";
    let cursor = 0;
    let sessionClosed = false;

    const pushRead = (out: Partial<BackgroundOutput>): void => {
      const stdout = out.stdout ?? "";
      const waiter = pendingReads.shift();
      if (waiter !== undefined) {
        const payload = buffered + stdout;
        buffered = "";
        cursor += payload.length;
        waiter({ stdout: payload, stderr: "", stderrCursor: 0, cursor, done: out.done ?? false, exitCode: out.exitCode, truncated: false });
      } else {
        buffered += stdout;
      }
    };

    const reqIds: number[] = [];
    const port: McpProcessPort = {
      async openInteractive() { return { sessionId: "io-r2" }; },
      async writeInteractive({ text }) {
        const frame = JSON.parse(text.trim()) as { id?: number; method?: string };
        sentFrames.push(frame);
        if (frame.method === "initialize" && frame.id !== undefined) {
          queueMicrotask(() => pushRead({ stdout: `${JSON.stringify({ jsonrpc: "2.0", id: frame.id, result: { protocolVersion: "2025-06-18", serverInfo: { name: "s" }, capabilities: { tools: {} } } })}\n` }));
        } else if (frame.method === "tools/list" && frame.id !== undefined) {
          queueMicrotask(() => pushRead({ stdout: `${JSON.stringify({ jsonrpc: "2.0", id: frame.id, result: { tools: [] } })}\n` }));
        } else if (frame.method === "tools/call" && frame.id !== undefined) {
          reqIds.push(frame.id);
        }
      },
      async readInteractive() {
        if (sessionClosed) return Promise.resolve({ stdout: "", stderr: "", cursor, stderrCursor: 0, done: true, exitCode: 0, truncated: false });
        if (buffered.length > 0) {
          const chunk = buffered;
          buffered = "";
          cursor += chunk.length;
          return { stdout: chunk, stderr: "", stderrCursor: 0, cursor, done: false, exitCode: undefined, truncated: false };
        }
        return new Promise<BackgroundOutput>((resolve) => pendingReads.push(resolve));
      },
      async closeInteractive() {
        sessionClosed = true;
        while (pendingReads.length > 0) {
          pendingReads.shift()!({ stdout: "", stderr: "", stderrCursor: 0, cursor, done: true, exitCode: 0, truncated: false });
        }
      },
    };

    const elicitSignals: AbortSignal[] = [];
    const elicitRequests: ElicitRequest[] = [];
    const onElicit = (req: ElicitRequest, call?: { readonly signal: AbortSignal }): Promise<ElicitReply> => {
      elicitRequests.push(req);
      if (call?.signal !== undefined) elicitSignals.push(call.signal);
      return new Promise<ElicitReply>((_resolve, reject) => {
        call?.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
    };

    const session = await openMcpStdio({
      port,
      spec: { rootRef: mintRef("authorized-root", "r1"), executable: "fake-mcp", requestTimeoutMs: 2_000 },
      clientName: "test",
      now: async () => {
        if (failClock) throw new Error("clock broken");
        return clock;
      },
      onElicit,
    });
    try {
      // 1. Orphaned elicitation arriving after the only request was cancelled (0 active requests) is immediately declined.
      const abort0 = new AbortController();
      const call0 = session.request(
        (id) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "orphan-check", arguments: {} } }),
        { signal: abort0.signal },
      ).catch((error: unknown) => error);
      await new Promise((r) => setTimeout(r, 10));
      abort0.abort();
      expect(await call0).toBeInstanceOf(Error);
      pushRead({
        stdout: `${JSON.stringify({
          jsonrpc: "2.0",
          id: 900,
          method: "elicitation/create",
          params: { message: "orphan", requestedSchema: { type: "object", properties: { choice: { type: "string" } } } },
        })}\n`,
      });
      await new Promise((r) => setTimeout(r, 20));
      expect(elicitRequests).toHaveLength(0);
      expect(sentFrames.some((f) => (f as { id?: number; result?: { action?: string } }).id === 900 && (f as { result?: { action?: string } }).result?.action === "decline")).toBe(true);

      // 2. Concurrent requests: cancelling Request 1 aborts its elicitation even though Request 2 is still running.
      reqIds.length = 0;
      const abort1 = new AbortController();
      const call1 = session.request(
        (id) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "a", arguments: {} } }),
        { signal: abort1.signal },
      ).catch((error: unknown) => error);
      const call2 = session.request(
        (id) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "b", arguments: {} } }),
      ).catch((error: unknown) => error);
      await new Promise((r) => setTimeout(r, 15));
      expect(reqIds).toHaveLength(2);
      pushRead({
        stdout: `${JSON.stringify({
          jsonrpc: "2.0",
          id: 901,
          method: "elicitation/create",
          params: {
            message: "for-req-1",
            requestedSchema: { type: "object", properties: { choice: { type: "string" } } },
            _meta: { relatedRequestId: reqIds[0] },
          },
        })}\n`,
      });
      await new Promise((r) => setTimeout(r, 20));
      expect(elicitSignals).toHaveLength(1);
      expect(elicitSignals[0]!.aborted).toBe(false);

      abort1.abort();
      expect(await call1).toBeInstanceOf(Error);
      expect(elicitSignals[0]!.aborted).toBe(true);

      // 3. Even if now() throws when slice.done arrives, transport still closes and rejects call2 cleanly.
      failClock = true;
      pushRead({ stdout: "", done: true, exitCode: 0 });
      expect(await call2).toBeInstanceOf(Error);
    } finally {
      await session.close();
    }
  });
});

describe("R2 #9: git skill fetcher isolates .git state across repositories", () => {
  it("wipes prior repository .git objects, corrupt config, and index.lock before fetching a different repository", async () => {
    const work = mkdtempSync(join(tmpdir(), "prologue-r2-git-"));
    try {
      const repoA = join(work, "repo-a");
      const repoB = join(work, "repo-b");
      const stageRoot = join(work, "stage-root");
      const storeDir = join(work, "store");
      mkdirSync(repoA, { recursive: true });
      mkdirSync(repoB, { recursive: true });
      mkdirSync(stageRoot, { recursive: true });

      const git = (cwd: string, ...args: string[]): string =>
        execFileSync("git", args, {
          cwd,
          encoding: "utf8",
          env: {
            ...process.env,
            GIT_AUTHOR_NAME: "Test",
            GIT_AUTHOR_EMAIL: "test@example.com",
            GIT_COMMITTER_NAME: "Test",
            GIT_COMMITTER_EMAIL: "test@example.com",
          },
        }).trim();

      git(repoA, "init", "--quiet", "--initial-branch", "main", ".");
      writeFileSync(join(repoA, "SKILL.md"), "---\nname: a\ndescription: from repo A\n---\nBody A\n");
      git(repoA, "add", "-A");
      git(repoA, "commit", "--quiet", "-m", "commit A");
      const shaA = git(repoA, "rev-parse", "HEAD");

      git(repoB, "init", "--quiet", "--initial-branch", "main", ".");
      writeFileSync(join(repoB, "SKILL.md"), "---\nname: b\ndescription: from repo B\n---\nBody B\n");
      git(repoB, "add", "-A");
      git(repoB, "commit", "--quiet", "-m", "commit B");
      const shaB = git(repoB, "rev-parse", "HEAD");

      const host = createNodeHost({ storageRoot: storeDir });
      const runtime = await openForInspection({
        app: APP,
        host,
        preset: "local-agent",
        posture: { sandbox: "workspace-write" },
      });
      try {
        const grant = await runtime.workspace.authorize({ path: stageRoot });
        const fetcher = createGitSkillFetcher({
          port: host,
          workRoot: grant.ref,
          stagingDir: ".stage",
          egress: EGRESS_PUBLIC,
        });

        const fetchedA = await fetcher({ kind: "git", repository: repoA, commit: shaA }, { maxFiles: 10, maxBytes: 10_000 });
        expect(fetchedA.files.find((f) => f.path === "SKILL.md")?.text).toContain("Body A");

        writeFileSync(join(stageRoot, ".stage", ".git", "index.lock"), "stale lock");
        writeFileSync(join(stageRoot, ".stage", ".git", "config"), "[broken\n\t<<<corrupt");

        const fetchedB = await fetcher({ kind: "git", repository: repoB, commit: shaB }, { maxFiles: 10, maxBytes: 10_000 });
        expect(fetchedB.files.find((f) => f.path === "SKILL.md")?.text).toContain("Body B");
        expect(git(join(stageRoot, ".stage"), "rev-parse", "HEAD")).toBe(shaB);
        expect(() => git(join(stageRoot, ".stage"), "cat-file", "-e", `${shaA}^{commit}`)).toThrow();
      } finally {
        await runtime.shutdown();
      }
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
});

describe("R2 #11, #13, #14, #15: character/skill cloning & prototype defense, plugin cancel, subagent authority & discovery", () => {
  it("defends character SANDBOX_WIDTH against prototype keys and returns isolated clones from character & skill registries", () => {
    const characters = createCharacterRegistry();
    const evil = characters.create({
      id: "proto-test",
      name: "Proto",
      role: "tester",
      posture: { sandbox: "toString" as unknown as "read-only" },
    });
    const frozen = characters.freeze({
      ref: evil.ref,
      ceilingTools: ["read"],
      ceilingSandbox: "workspace-write",
    });
    expect(frozen.posture?.sandbox).toBe("read-only");

    const resolved = characters.resolve(evil.ref);
    (resolved.input as { name: string }).name = "MUTATED";
    expect(characters.resolve(evil.ref).input.name).toBe("Proto");
    const listed = characters.list();
    (listed[0]!.input as { name: string }).name = "MUTATED-LIST";
    expect(characters.resolve(evil.ref).input.name).toBe("Proto");

    const skills = createSkillRegistry();
    const reg = skills.register({
      id: "s-clone",
      label: "Clone Skill",
      tools: ["read"],
      description: "orig",
    });
    (reg.manifest as { description?: string }).description = "MUTATED";
    expect(skills.resolve(reg.ref).manifest.description).toBe("orig");
    const resolvedSkill = skills.resolve(reg.ref);
    (resolvedSkill.manifest.tools as string[]).push("evil");
    expect(skills.resolve(reg.ref).manifest.tools).toEqual(["read"]);
  });

  it("discoverSkills strips UTF-8 BOM and ignores indented nested description keys", async () => {
    const found = await discoverSkills({
      dirs: ["skills"],
      maxSummaryChars: 500,
      read: async () => [
        {
          path: "skills/bom-skill/SKILL.md",
          text: "\uFEFF---\nname: bom-skill\nmetadata:\n  description: nested-wrong\ndescription: top-level-right\n---\nbody\n",
        },
      ],
    });
    expect(found.candidates).toHaveLength(1);
    expect(found.candidates[0]!.summary).toBe("top-level-right");
  });

  it("plugin install unconditionally checks request.cancelled() inside serial lock", async () => {
    const installer = createPluginInstaller({
      fetch: async () => ({
        manifest: {
          id: "cancel-me",
          name: "Cancel Me",
        },
      }),
      registrars: [],
    });
    let cancelled = false;
    const promise = installer.install({
      source: { from: { kind: "inline" } },
      cancelled: () => cancelled,
    });
    cancelled = true;
    await expectErrorCode(() => promise, "CANCELLED");
  });

  it("watchSubagentAuthority cleans up when subscribe invokes listener synchronously", async () => {
    // Case A: boards.subscribe synchronously triggers revocation -> board unsubscribed immediately, run never subscribed.
    let boardUnsubA = 0;
    let runUnsubA = 0;
    let cancelA = 0;
    await watchSubagentAuthority(
      {
        subscribe: (fn: (ev: { type: string; board: string; nodeId: string }) => void) => {
          fn({ type: "node", board: "b1", nodeId: "n1" });
          return () => { boardUnsubA += 1; };
        },
      } as unknown as Parameters<typeof watchSubagentAuthority>[0],
      {
        state: "running",
        subscribe: () => () => { runUnsubA += 1; },
        cancel: async () => { cancelA += 1; },
      } as unknown as Parameters<typeof watchSubagentAuthority>[1],
      () => { throw new Error("authority revoked"); },
      { board: "b1", node: "n1" },
    );
    expect(cancelA).toBe(1);
    expect(boardUnsubA).toBe(1);
    expect(runUnsubA).toBe(0);

    // Case B: run.subscribe synchronously emits terminal event -> both board and run unsubscribed immediately.
    let boardUnsubB = 0;
    let runUnsubB = 0;
    const runB = {
      state: "running" as string,
      subscribe: (fn: (ev: { type: string }) => void) => {
        runB.state = "completed";
        fn({ type: "completed" });
        return () => { runUnsubB += 1; };
      },
      cancel: async () => undefined,
    };
    await watchSubagentAuthority(
      {
        subscribe: () => () => { boardUnsubB += 1; },
      } as unknown as Parameters<typeof watchSubagentAuthority>[0],
      runB as unknown as Parameters<typeof watchSubagentAuthority>[1],
      () => undefined,
      { board: "b1", node: "n1" },
    );
    expect(boardUnsubB).toBe(1);
    expect(runUnsubB).toBe(1);
  });
});

describe("R2 Cross-module A (#34 #4) & B (#35 #3)", () => {
  it("Cross-module A: two contracts sharing idempotencyKey persist under distinct row IDs without conflict and replay after restart", async () => {
    const storeDir = mkdtempSync(join(tmpdir(), "r2-fn-store-"));
    const wire = {
      protocol: "openai-compatible" as const,
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "gpt-test",
    };
    const passThrough = {
      validateInput: () => ({ ok: true as const }),
      validateOutput: () => ({ ok: true as const }),
    };
    try {
      const first = await openForInspection({
        app: APP,
        host: {
          ...createMemoryHost({
            network: { model: true },
            script: {
              turns: [
                { frames: ['data: {"choices":[{"index":0,"delta":{"content":"{\\"v\\":\\"A\\"}"}}]}\n', "data: [DONE]\n"] },
                { frames: ['data: {"choices":[{"index":0,"delta":{"content":"{\\"v\\":\\"B\\"}"}}]}\n', "data: [DONE]\n"] },
              ],
            },
          }),
          storage: createNodeHost({ storageRoot: storeDir }).storage,
        } as PrologueHost,
        preset: "typed-function",
        network: { model: true },
      });
      const cA = first.functions.register({ id: "contract-a", label: "Contract A" });
      const cB = first.functions.register({ id: "contract-b", label: "Contract B" });
      first.functions.attach(cA.ref, passThrough);
      first.functions.attach(cB.ref, passThrough);
      const cred = (await first.credentials.write({ label: "k", secret: { plaintext: SECRET_BYTES } })).ref;

      const [outA, outB] = await Promise.all([
        first.runFunction({ contractRef: cA.ref, idempotencyKey: "same-key", input: { q: "1" }, credentialRef: cred, ...wire }),
        first.runFunction({ contractRef: cB.ref, idempotencyKey: "same-key", input: { q: "2" }, credentialRef: cred, ...wire }),
      ]);
      expect([outA.output, outB.output].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))).toEqual([
        { v: "A" },
        { v: "B" },
      ]);
      const storedRows = (await hostRows(first).list({ kind: "function-attempt" })).records;
      expect(storedRows).toHaveLength(2);
      expect(storedRows[0]!.id).not.toBe(storedRows[1]!.id);
      await first.shutdown();

      const second = await openForInspection({
        app: APP,
        host: {
          ...createMemoryHost({
            network: { model: true },
            script: { frames: [], fail: { code: "MODEL_HTTP_ERROR", message: "no network expected" } },
          }),
          storage: createNodeHost({ storageRoot: storeDir }).storage,
        } as PrologueHost,
        preset: "typed-function",
        network: { model: true },
      });
      try {
        const sA = second.functions.register({ id: "contract-a", label: "Contract A" });
        const sB = second.functions.register({ id: "contract-b", label: "Contract B" });
        second.functions.attach(sA.ref, passThrough);
        second.functions.attach(sB.ref, passThrough);
        const rA = await second.runFunction({ contractRef: cA.ref, idempotencyKey: "same-key", input: { q: "1" }, credentialRef: cred, ...wire });
        const rB = await second.runFunction({ contractRef: cB.ref, idempotencyKey: "same-key", input: { q: "2" }, credentialRef: cred, ...wire });
        expect(rA.replayed).toBe(true);
        expect(rB.replayed).toBe(true);
        expect(rA.output).toEqual(outA.output);
        expect(rB.output).toEqual(outB.output);
      } finally {
        await second.shutdown();
      }
    } finally {
      rmSync(storeDir, { recursive: true, force: true });
    }
  });

  it("Cross-module B: subagent does NOT inherit nestedRules when parent has projectTrusted: false, but DOES when true", async () => {
    const decoder = new TextDecoder();
    const runCase = async (projectTrusted: boolean): Promise<string> => {
      const seenBodies: string[] = [];
      const runtime = await openForInspection({
        app: APP,
        host: createMemoryHost({
          network: { model: true },
          script: {
            turns: [
              {
                frames: [
                  `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c-sub","name":"dispatch-subagent","input":${JSON.stringify({ instruction: "check rules", idempotencyKey: "kid" })}}}\n`,
                  'data: {"type":"message_stop"}\n',
                ],
              },
              {
                frames: [
                  'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"child done"}}\n',
                  'data: {"type":"message_stop"}\n',
                ],
              },
              {
                frames: [
                  'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"parent done"}}\n',
                  'data: {"type":"message_stop"}\n',
                ],
              },
            ],
          },
        }),
        onModelRequest: (obs) => {
          seenBodies.push(decoder.decode(obs.body));
        },
        preset: "local-agent",
        network: { model: true },
        posture: { sandbox: "workspace-write" },
        rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      });
      try {
        const session = await runtime.sessions.create();
        const root = await runtime.workspace.authorize({ path: "/proj", posture: "workspace-write" });
        const { collaboration } = await bound(runtime, session);
        const cred = (await runtime.credentials.write({ label: "k", secret: { plaintext: SECRET_BYTES } })).ref;
        const started = await runtime.startAgentRun({
          session,
          rootRef: root.ref,
          collaboration,
          start: {
            protocol: "anthropic-compatible",
            endpoint: "https://api.anthropic.com/v1/messages",
            model: "primary",
            credentialRef: cred,
            messages: [{ role: "user", text: "go" }],
          },
          agent: { idempotencyKey: "parent", mode: "build", toolNames: ["read", "dispatch-subagent"] },
          context: {
            projectTrusted,
            nestedRules: [{ directory: ".", text: "SECRET_NESTED_RULE_TOKEN_XYZ" }],
          },
        });
        expect((await waitTerminal(started.run)).type).toBe("completed");
        expect(seenBodies.length).toBeGreaterThanOrEqual(2);
        return seenBodies[1]!;
      } finally {
        await runtime.shutdown();
      }
    };

    const untrustedChildReq = await runCase(false);
    expect(untrustedChildReq).not.toContain("SECRET_NESTED_RULE_TOKEN_XYZ");

    const trustedChildReq = await runCase(true);
    expect(trustedChildReq).toContain("SECRET_NESTED_RULE_TOKEN_XYZ");
  });
});
