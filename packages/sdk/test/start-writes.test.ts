import { describe, expect, it, vi } from "vitest";
import { createRuntime, type PermissionCheck, type PermissionIdentity, type PermissionPort, type Runtime, type Session } from "../src/index.js";
import type { HostStorage } from "../src/host/core/index.js";
import { recordIdempotent, inspectIdempotent, ScopedStorage } from "../src/runtime/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

/**
 * 起步少写、不排队（任务板重构 T6）：开跑的幂等解析一笔写成、孩子身份不挡起跑、不读父亲的分叉不排父会话写队。
 * 用一层包着 Host 存储的闸看「写了几笔、谁在等谁」：数提交、按条件卡住或弄坏某一类提交。
 */

const APP = { appId: "prologue.start-writes", appVersion: "1.0.0" };

type Commit = Parameters<HostStorage["commit"]>[0];

function watched(host: ReturnType<typeof createMemoryHost>) {
  const inner = host.storage;
  const commits: Commit[] = [];
  const holds: { readonly when: (input: Commit) => boolean; readonly gate: Promise<void> }[] = [];
  const failures: ((input: Commit) => boolean)[] = [];
  const storage: HostStorage = {
    get: (input) => inner.get(input),
    list: (input) => inner.list(input),
    readSecure: (input) => inner.readSecure(input),
    commit: async (input) => {
      commits.push(input);
      for (const hold of holds) if (hold.when(input)) await hold.gate;
      if (failures.some((fails) => fails(input))) throw new Error("disk full");
      return inner.commit(input);
    },
    commitBatch: (inputs) => inner.commitBatch(inputs),
    ...(inner.commitGuarded === undefined ? {} : { commitGuarded: (inputs: Parameters<NonNullable<HostStorage["commitGuarded"]>>[0], assertCurrent: () => void) => inner.commitGuarded!(inputs, assertCurrent) }),
    remove: (input) => inner.remove(input),
    purge: (input) => inner.purge(input),
    discard: (input) => inner.discard(input),
  };
  Object.defineProperty(host, "storage", { value: storage, writable: true, enumerable: true, configurable: true });
  return {
    commits,
    /** Holds every matching commit until the returned release is called. */
    hold(when: (input: Commit) => boolean): () => void {
      let release!: () => void;
      holds.push({ when, gate: new Promise<void>((resolve) => { release = resolve; }) });
      return release;
    },
    fail(when: (input: Commit) => boolean): void {
      failures.push(when);
    },
  };
}

const of = (kind: string) => (input: Commit): boolean => input.kind.endsWith(`~${kind}`);
/** Whether `promise` settles within `ms`. */
const settledWithin = (promise: Promise<unknown>, ms = 50): Promise<boolean> => Promise.race([
  promise.then(() => true, () => true),
  new Promise<boolean>((resolve) => setTimeout(() => resolve(false), ms)),
]);

const tool = (name: string, input: unknown) => ({ frames: [
  `data: ${JSON.stringify({ type: "content_block_start", content_block: { type: "tool_use", id: `call-${name}-${Math.random()}`, name, input } })}\n`,
  'data: {"type":"message_stop"}\n',
] });
const say = (text: string) => ({ frames: [
  `data: ${JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text } })}\n`,
  'data: {"type":"message_stop"}\n',
] });

describe("开跑的幂等解析一笔写成（T6）", () => {
  it("同键同指纹只记一次、之后回放；不同指纹冲突；同键并发只进一笔；写坏了什么都不留、下一次照常记", async () => {
    const host = createMemoryHost();
    const disk = watched(host);
    const runtime = await createRuntime({ app: APP, host });
    try {
      const store = new ScopedStorage(host.storage, runtime.identity);
      const input = { command: "agent-start", key: "k1", fingerprint: "f1" };
      const before = disk.commits.length;
      expect(await recordIdempotent(store, input, { v: 1 })).toEqual({ value: { v: 1 }, replayed: false });
      expect(disk.commits.length - before).toBe(1);
      expect(await recordIdempotent(store, input, { v: 2 })).toEqual({ value: { v: 1 }, replayed: true });
      await expect(recordIdempotent(store, { ...input, fingerprint: "f2" }, { v: 3 })).rejects.toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });

      const same = await Promise.all([1, 2].map((n) => recordIdempotent(store, { ...input, key: "k2" }, { n })));
      expect(same.map((one) => one.replayed).sort()).toEqual([false, true]);
      expect(same[0]!.value).toEqual(same[1]!.value);
      const different = await Promise.allSettled(["a", "b"].map((fingerprint) => recordIdempotent(store, { ...input, key: "k3", fingerprint }, fingerprint)));
      expect(different.map((one) => one.status).sort()).toEqual(["fulfilled", "rejected"]);
      expect((different.find((one) => one.status === "rejected") as PromiseRejectedResult).reason).toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });

      disk.fail((commit) => commit.id.includes("k4"));
      await expect(recordIdempotent(store, { ...input, key: "k4" }, "x")).rejects.toThrow("disk full");
      expect(await inspectIdempotent(store, { command: "agent-start", key: "k4" })).toEqual({ state: "absent" });
    } finally {
      await runtime.shutdown();
    }
  });

  it("带开始键开跑：幂等账只写一笔，而且一开始就是「完成」，从不写占位", async () => {
    const host = createMemoryHost({ network: { model: true }, script: { turns: [say("done")] } });
    const disk = watched(host);
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true } });
    try {
      const credential = await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("test-only") } });
      const started = await runtime.startAgentRun({ ...(await bound(runtime)),
        start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "fixture", credentialRef: credential.ref,
          messages: [{ role: "user", text: "hi" }] }, agent: { mode: "build", idempotencyKey: "one-write" } });
      await new Promise<void>((resolve) => started.run.subscribe((event) => { if (["completed", "failed", "cancelled"].includes(event.type)) resolve(); }));
      const ledger = disk.commits.filter(of("idempotency"));
      expect(ledger).toHaveLength(1);
      expect((ledger[0]!.metadata as { state?: string }).state).toBe("completed");
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("孩子的身份记下来，但不挡起跑（T6）", () => {
  async function delegating(port: PermissionPort, host: ReturnType<typeof createMemoryHost>): Promise<{ runtime: Runtime; finished: Promise<void> }> {
    const parent: PermissionIdentity = { scope: "space-1", principal: "agent-parent" };
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" },
      permissions: { port, identity: { scope: "space-1", principal: "person-1" }, deriveIdentity: (from, child) => ({ scope: from.scope, principal: `${from.principal}/${child.kind}` }) } });
    const credential = await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("test-only") } });
    const root = await runtime.workspace.authorize({ path: "/project" });
    const started = await runtime.startAgentRun({ ...(await bound(runtime)), rootRef: root.ref, identity: parent,
      start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "fixture", credentialRef: credential.ref,
        messages: [{ role: "user", text: "delegate" }] }, agent: { mode: "build", idempotencyKey: `identity-${Math.random()}` } });
    const finished = new Promise<void>((resolve) => started.run.subscribe((event) => { if (["completed", "failed", "cancelled"].includes(event.type)) resolve(); }));
    return { runtime, finished };
  }

  const childTurns = () => [
    tool("dispatch-subagent", { instruction: "update note.txt", tools: ["read", "write"], idempotencyKey: "child" }),
    tool("write", { path: "note.txt", text: "updated\n" }), say("child result"), say("parent result"),
  ];

  it("身份那一笔还卡着，孩子照样起跑、按派生的身份过权限口、跑完；关机等那一笔写完", async () => {
    const host = createMemoryHost({ network: { model: true }, files: { "note.txt": "hello\n" }, script: { turns: childTurns() } });
    const disk = watched(host);
    const release = disk.hold(of("permission-child-identities"));
    const principals: string[] = [];
    const port: PermissionPort = { check: (request) => { principals.push(request.identity.principal); return undefined; }, recordGrant: () => ({ grantId: "g" }), onRevoked: () => () => undefined };
    const { runtime, finished } = await delegating(port, host);
    expect(await settledWithin(finished, 2_000)).toBe(true);
    expect(runtime.subagents.list()).toHaveLength(1);
    expect(principals).toContain("agent-parent/subagent");
    expect(disk.commits.filter(of("permission-child-identities"))).toHaveLength(1);

    const stopping = runtime.shutdown();
    expect(await settledWithin(stopping)).toBe(false);
    release();
    await stopping;
    const child = runtime.subagents.list()[0]!.session.id;
    const stored = await host.storage.get({ kind: disk.commits.find(of("permission-child-identities"))!.kind, id: child });
    expect(stored?.metadata).toEqual({ scope: "space-1", principal: "agent-parent/subagent" });
  }, 30_000);

  it("身份写坏了：记 permission-record-failed，孩子照样按派生的身份跑", async () => {
    const host = createMemoryHost({ network: { model: true }, files: { "note.txt": "hello\n" }, script: { turns: childTurns() } });
    const disk = watched(host);
    disk.fail(of("permission-child-identities"));
    const principals: string[] = [];
    const port: PermissionPort = { check: (request) => { principals.push(request.identity.principal); return undefined; }, recordGrant: () => ({ grantId: "g" }), onRevoked: () => () => undefined };
    const { runtime, finished } = await delegating(port, host);
    try {
      await finished;
      expect(principals).toContain("agent-parent/subagent");
      expect(runtime.ledgerFailures.filter((one) => one.kind === "permission-record-failed")).toHaveLength(1);
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);
});

describe("不读父亲的分叉不排父会话的写队（T6）", () => {
  it("父会话一笔写还卡着：不继承的分叉照样分出来，继承历史的照旧等它", async () => {
    const host = createMemoryHost();
    const disk = watched(host);
    const runtime = await createRuntime({ app: APP, host });
    try {
      const parent = await runtime.sessions.create();
      const release = disk.hold((commit) => of("sessions")(commit) && commit.id === parent.ref.id);
      const relabel = parent.updateMetadata({ favorite: true });
      await new Promise((resolve) => setTimeout(resolve, 10));

      const bare = parent.fork({ inheritance: "none" });
      expect(await settledWithin(bare)).toBe(true);
      expect((await bare).receipt).toMatchObject({ parent: parent.ref, inheritance: "none", inherited: [] });
      const withHistory = parent.fork({ inheritance: "all" });
      expect(await settledWithin(withHistory)).toBe(false);

      release();
      await relabel;
      expect((await withHistory).receipt.inheritance).toBe("all");
    } finally {
      await runtime.shutdown();
    }
  });

  it("父会话正在清除：不继承的分叉也拒，SESSION_NOT_ACTIVE，什么都不建", async () => {
    const host = createMemoryHost();
    const disk = watched(host);
    const runtime = await createRuntime({ app: APP, host });
    try {
      const parent = await runtime.sessions.create();
      const preview = await parent.previewPurge();
      const release = disk.hold((commit) => of("sessions")(commit) && commit.id === parent.ref.id);
      const relabel = parent.updateMetadata({ favorite: true });
      await new Promise((resolve) => setTimeout(resolve, 10));
      // The purge has begun (it waits behind the held write in the session lane).
      const purging = parent.purge(preview).catch(() => undefined);
      const sessionsBefore = disk.commits.filter((commit) => of("sessions")(commit) && commit.id !== parent.ref.id).length;

      await expect(parent.fork({ inheritance: "none" })).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
      expect(disk.commits.filter((commit) => of("sessions")(commit) && commit.id !== parent.ref.id)).toHaveLength(sessionsBefore);

      release();
      await relabel.catch(() => undefined);
      await purging;
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("重启后身份没落盘：分叉出来的会话按会话树上的父亲认，问人（T6）", () => {
  const START = { protocol: "anthropic-compatible" as const, endpoint: "https://api.anthropic.com/v1/messages", model: "fixture" };
  const PERSON: PermissionIdentity = { scope: "space-1", principal: "person-1" };
  /** One run's turns: read note.txt, then write it (the write is what the App's port is asked about), then a word. */
  const readThenWrite = () => [tool("read", { path: "note.txt" }), tool("write", { path: "note.txt", text: "updated\n" })];
  function appPort() {
    const checks: PermissionCheck[] = [];
    const port: PermissionPort = { check: (request) => { checks.push(request); return undefined; }, recordGrant: () => ({ grantId: "g" }), onRevoked: () => () => undefined };
    return { port, checks };
  }
  const options = (host: ReturnType<typeof createMemoryHost>) => ({ app: APP, host, preset: "local-agent" as const, network: { model: true },
    posture: { sandbox: "workspace-write" as const } });
  /**
   * Starts a run on `session` that writes note.txt and returns how the write was decided: asked with no App check (who it is
   * could not be told; the run is then cancelled), or checked with the App as some principal (the run is let finish).
   */
  async function writeOn(runtime: Runtime, session: Session, rootRef: NonNullable<Parameters<Runtime["startAgentRun"]>[0]["rootRef"]>, checks: readonly PermissionCheck[], identity?: PermissionIdentity) {
    const credential = await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("test-only") } });
    const started = await runtime.startAgentRun({ ...(await bound(runtime, session)), rootRef, ...(identity === undefined ? {} : { identity }),
      start: { ...START, credentialRef: credential.ref, messages: [{ role: "user", text: "write it" }] },
      agent: { mode: "build", idempotencyKey: `restart-write-${Math.random()}`, toolNames: ["read", "write"] } });
    const run = started.run.ref.id;
    const decided = await vi.waitFor(async () => {
      const asked = (await runtime.restorePendings()).some((one) => one.origin?.run === run);
      const checked = [...new Set(checks.filter((one) => one.origin?.run === run).map((one) => one.identity.principal))];
      expect(asked || checked.length > 0).toBe(true);
      return { asked, checked };
    }, { timeout: 10_000, interval: 20 });
    if (decided.asked) await started.run.cancel();
    else await new Promise<void>((resolve) => started.run.subscribe((event) => { if (["completed", "failed", "cancelled"].includes(event.type)) resolve(); }));
    return decided;
  }

  it("派出的孩子：身份那一笔和登记表那一行都没落上盘就断了，重启后在孩子会话上再起跑——问人，不拿 Runtime 级身份顶替", async () => {
    const host = createMemoryHost({ network: { model: true }, files: { "note.txt": "hello\n" }, script: { turns: [
      tool("dispatch-subagent", { instruction: "say hi", tools: ["read"], idempotencyKey: "child" }), ...readThenWrite(),
    ] } });
    const disk = watched(host);
    // Neither ever lands: the process is gone before them.
    disk.hold(of("permission-child-identities"));
    disk.hold(of("subagents"));
    const first = await createRuntime({ ...options(host), permissions: { port: appPort().port, identity: PERSON,
      deriveIdentity: (from, child) => ({ scope: from.scope, principal: `${from.principal}/${child.kind}` }) } });
    const credential = await first.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("test-only") } });
    const root = await first.workspace.authorize({ path: "/project" });
    await first.startAgentRun({ ...(await bound(first)), rootRef: root.ref, identity: { scope: "space-1", principal: "agent-parent" },
      start: { ...START, credentialRef: credential.ref, messages: [{ role: "user", text: "delegate" }] }, agent: { mode: "build", idempotencyKey: `restart-${Math.random()}` } });
    // The child was started (its start waits for its registry row, which never lands) and its identity write was sent.
    const child = await vi.waitFor(() => {
      expect(disk.commits.filter(of("permission-child-identities"))).toHaveLength(1);
      const one = first.subagents.list()[0];
      expect(one).toBeDefined();
      return one!;
    }, { timeout: 10_000, interval: 20 });

    // A new Runtime on the same Host (the first one never shut down).
    const app = appPort();
    const second = await createRuntime({ ...options(host), permissions: { port: app.port, identity: PERSON } });
    expect(second.subagents.list()).toHaveLength(0);
    await second.workspace.adopt({ ref: root.ref, displayName: "project" });
    const reopened = (await second.sessions.open(child.session))!;
    expect(await writeOn(second, reopened, root.ref, app.checks)).toEqual({ asked: true, checked: [] });
    await second.shutdown();
  }, 30_000);

  it("App 自己分叉：重启后不给身份开跑问人；给了身份照常按它问 App；没有父亲的会话照旧用 Runtime 级身份", async () => {
    const host = createMemoryHost({ network: { model: true }, files: { "note.txt": "hello\n" }, script: { turns: [
      // The first run stops at its write (asked); the other two are let through and end with a word.
      ...readThenWrite(), ...readThenWrite(), say("as given"), ...readThenWrite(), say("plain"),
    ] } });
    const first = await createRuntime({ ...options(host), permissions: { port: appPort().port, identity: PERSON } });
    const root = await first.workspace.authorize({ path: "/project" });
    const parent = await first.sessions.create();
    const { session: forked } = await parent.fork({ inheritance: "none" });
    await first.shutdown();

    const app = appPort();
    const second = await createRuntime({ ...options(host), permissions: { port: app.port, identity: PERSON } });
    await second.workspace.adopt({ ref: root.ref, displayName: "project" });
    const reopened = (await second.sessions.open(forked.ref))!;
    expect(await writeOn(second, reopened, root.ref, app.checks)).toEqual({ asked: true, checked: [] });
    expect((await writeOn(second, reopened, root.ref, app.checks, { scope: "space-1", principal: "agent-fork" })).checked).toEqual(["agent-fork"]);
    const plain = (await second.sessions.open(parent.ref))!;
    expect((await writeOn(second, plain, root.ref, app.checks)).checked).toEqual(["person-1"]);
    await second.shutdown();
  }, 30_000);
});
