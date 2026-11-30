import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type MemoryMeta, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "prologue.memory-edit-replay", appVersion: "0.1.0" };
const OWNER = { scope: "user" as const, owner: "alice" };
const START = 1_900_000_000_000, EXPIRY = START + 1_000;
const roots: string[] = [], runtimes: Runtime[] = [];
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

async function ready(root = mkdtempSync(join(tmpdir(), "prologue-edit-replay-")), at = START, restriction?: "kind" | "retention" | "key-mode") {
  if (!roots.includes(root)) roots.push(root);
  const host = createNodeHost({ storageRoot: root }), clock = host.readClock.bind(host);
  // `onClock` runs once at the next Host clock read: inside a local check, after its Session proof was captured.
  const time = { now: at, onClock: undefined as (() => Promise<void>) | undefined };
  host.readClock = async () => { const reading = await clock(), hook = time.onClock; time.onClock = undefined; await hook?.(); return { ...reading, wallTimeMs: time.now }; };
  const fixture = memoryFixture(APP.appId, [OWNER], ["write", "read"]);
  // Setting `current` false revokes every decision already handed out (their revoked signal aborts).
  let revocation = new AbortController(), current = true;
  const grants = { allowed: true, afterAuthorize: undefined as (() => Promise<void>) | undefined,
    get current() { return current; },
    set current(value: boolean) { if (!value) revocation.abort(); else if (!current) revocation = new AbortController(); current = value; } };
  const runtime = await createRuntime({ app: APP, host, memoryAuthority: { ...fixture.memoryAuthority,
    async authorize(request) {
      const allowed = grants.allowed && (await fixture.memoryAuthority.authorize(request)).allowed, revoked = revocation.signal;
      await grants.afterAuthorize?.();
      return { allowed: allowed && current, revoked };
    },
  },
    config: { memory: { ...fixture.config.memory, keyDomains: ["preferences"],
      matrix: { default: { ...fixture.config.memory.matrix.default,
        write: { keyDomains: ["preferences"], modes: restriction === "key-mode" ? ["append"] : ["append", "reject", "replace"] },
        ...(restriction === "retention" ? { retention: { mode: "expiry", maxTtlMs: 1 } } : {}),
      } }, taxonomy: { ...fixture.config.memory.taxonomy,
      kinds: { values: [{ id: "convention", label: "Convention" }, { id: "preference", label: "Preference", enabled: restriction !== "kind" }], default: "convention" },
      lifecycles: { values: [{ id: "short-term", label: "Short term", retention: "expiry" }], default: "short-term" },
    } } } });
  runtimes.push(runtime);
  const commit = host.storage.commit.bind(host.storage), writes = { memories: 0 };
  host.storage.commit = async request => {
    if (request.kind.endsWith("~memories")) writes.memories += 1;
    return commit(request);
  };
  return { root, host, runtime, time, writes, grants };
}

async function seed(memory: Runtime["memory"], meta: MemoryMeta = {}, keyed = false) {
  const input = { ...OWNER, text: "A person's classification correction", origin: "person", meta: { ...meta, expiresAtMs: EXPIRY } };
  const entry = await memory.write(keyed
    ? { ...input, mode: "reject", key: { domain: "preferences", key: "format" }, expectedVersion: 0, operationId: "create" } : input);
  return { entry, meta: { ...entry.meta, kind: "preference", source: "manual", approvedBy: { by: "person" as const } },
    options: { expectedVersion: entry.version, operationId: "person-classification" } };
}

type Edit = Omit<Awaited<ReturnType<typeof seed>>, "meta"> & { readonly meta: MemoryMeta };
const edit = (memory: Runtime["memory"], method: "setMeta" | "update", request: Edit) => method === "setMeta"
  ? memory.setMeta(request.entry.ref, request.meta, request.options)
  : memory.update(request.entry.ref, { text: "Corrected body and classification", origin: "person correction", meta: request.meta }, request.options);

describe.each(["setMeta", "update"] as const)("committed %s replay on real Node storage", method => {
  it("confirms the original committed correction after caller ledger failure, expiry and restart without another write", async () => {
    const first = await ready(), request = await seed(first.runtime.memory), { entry, meta } = request;
    await expect((async () => {
      await edit(first.runtime.memory, method, request);
      throw new Error("caller ledger unavailable after SDK commit");
    })()).rejects.toThrow("caller ledger unavailable after SDK commit");
    const committed = await first.runtime.memory.get(entry.ref);
    expect(committed).toMatchObject({ ref: entry.ref, version: 2, meta });
    await first.runtime.shutdown();

    const reopened = await ready(first.root, EXPIRY + 1);
    await reopened.runtime.memory.hydrate([OWNER]);
    expect(await edit(reopened.runtime.memory, method, request)).toEqual(committed);
    expect(await edit(reopened.runtime.memory, method, request)).toEqual(committed);
    expect(reopened.writes.memories).toBe(0);
    const task = reopened.runtime.bindMemory({ consumer: "test-agent", currentScene: "coding", purpose: "task" });
    await expect(task.memory.get(entry.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await reopened.runtime.shutdown();
    const third = await ready(first.root, EXPIRY + 2);
    await third.runtime.memory.hydrate([OWNER]);
    expect(await third.runtime.memory.get(entry.ref)).toEqual(committed);
  });

  it("confirms a real Host commit when its receipt is lost after the deadline without dispatching another commit", async () => {
    const { host, runtime, time, writes } = await ready(), request = await seed(runtime.memory), { entry, meta } = request;
    const commit = host.storage.commit.bind(host.storage);
    host.storage.commit = async request => {
      const result = await commit(request);
      if (request.kind.endsWith("~memories")) { time.now = EXPIRY + 1; throw new Error("Host receipt lost after commit"); }
      return result;
    };
    const before = writes.memories;
    expect(await edit(runtime.memory, method, request)).toMatchObject({ ref: entry.ref, version: 2, meta });
    expect(writes.memories - before).toBe(1);
    expect(await runtime.memory.get(entry.ref)).toMatchObject({ version: 2, meta });
  });

  it("refuses an uncommitted expired request, including changed expiry, with no target write", async () => {
    const { runtime, time, writes } = await ready(), request = await seed(runtime.memory);
    time.now = EXPIRY + 1;
    const before = writes.memories;
    await expect(edit(runtime.memory, method, request)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(edit(runtime.memory, method, { ...request, meta: { ...request.meta, expiresAtMs: EXPIRY + 10_000 } }))
      .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(writes.memories).toBe(before);
    expect(await runtime.memory.get(request.entry.ref)).toEqual(request.entry);
  });

  it("cancels before a new write but returns the proven committed result for an aborted replay", async () => {
    const { runtime, time, writes } = await ready(), request = await seed(runtime.memory);
    const controller = new AbortController(); controller.abort();
    const cancelled = { ...request, options: { ...request.options, signal: controller.signal } };
    const before = writes.memories;
    await expect(edit(runtime.memory, method, cancelled)).rejects.toMatchObject({ code: "CANCELLED" });
    expect(writes.memories).toBe(before);
    expect(await runtime.memory.get(request.entry.ref)).toEqual(request.entry);
    const committed = await edit(runtime.memory, method, request);
    time.now = EXPIRY + 1;
    expect(await edit(runtime.memory, method, cancelled)).toEqual(committed);
    expect(writes.memories - before).toBe(1);
  });

  it("keeps the complete original command, operation kind and expected version fixed", async () => {
    const { runtime, time, writes } = await ready(), request = await seed(runtime.memory);
    const committed = await edit(runtime.memory, method, request);
    time.now = EXPIRY + 1;
    const before = writes.memories;
    for (const altered of [
      { ...request, meta: { ...request.meta, kind: "convention" } },
      { ...request, meta: { ...request.meta, namespace: "other" } },
      { ...request, meta: { ...request.meta, approvedBy: { by: "policy" as const, policy: "different-decision", version: 1 } } },
      { ...request, meta: { ...request.meta, appliesWhen: { goals: ["different-goal"] } } },
      { ...request, options: { ...request.options, expectedVersion: 2 } },
    ]) await expect(edit(runtime.memory, method, altered)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(edit(runtime.memory, method === "setMeta" ? "update" : "setMeta", request))
      .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    if (method === "update") {
      await expect(runtime.memory.update(request.entry.ref, { text: "Different body", origin: "person correction", meta: request.meta }, request.options))
        .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await expect(runtime.memory.update(request.entry.ref, { text: "Corrected body and classification", origin: "different origin", meta: request.meta }, request.options))
        .rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    }
    expect(writes.memories).toBe(before);
    expect(await runtime.memory.get(request.entry.ref)).toEqual(committed);
  });

  it.each(["grant", "final-grant", "caller", "task"] as const)("refuses replay after expiry when %s no longer permits it", async failure => {
    const { runtime, time, writes, grants } = await ready(), request = await seed(runtime.memory);
    const committed = await edit(runtime.memory, method, request);
    time.now = EXPIRY + 1;
    const before = writes.memories;
    if (failure === "grant") grants.allowed = false;
    if (failure === "final-grant") grants.afterAuthorize = async () => { grants.current = false; };
    const memory = failure === "caller" || failure === "task" ? runtime.bindMemory({
      consumer: failure === "caller" ? "other-person" : "test-agent", currentScene: "coding",
      purpose: failure === "task" ? "task" : "management",
    }).memory : runtime.memory;
    await expect(edit(memory, method, request)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    if (failure === "final-grant") expect(grants.current).toBe(false);
    expect(writes.memories).toBe(before);
    grants.allowed = true; grants.current = true; grants.afterAuthorize = undefined;
    expect(await runtime.memory.get(request.entry.ref)).toEqual(committed);
  });

  it.each(["kind", "retention", "key-mode"] as const)("rechecks the current %s policy after expiry and restart", async restriction => {
    const first = await ready(), request = await seed(first.runtime.memory, {}, true);
    const committed = await edit(first.runtime.memory, method, request);
    await first.runtime.shutdown();
    const reopened = await ready(first.root, EXPIRY + 1, restriction);
    await reopened.runtime.memory.hydrate([OWNER]);
    await expect(edit(reopened.runtime.memory, method, request)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(reopened.writes.memories).toBe(0);
    expect(await reopened.runtime.memory.get(request.entry.ref)).toEqual(committed);
  });

  it("does not disclose a committed result after a lost Host receipt when the final grant was withdrawn", async () => {
    const { host, runtime, time, writes, grants } = await ready(), request = await seed(runtime.memory);
    const commit = host.storage.commit.bind(host.storage), before = writes.memories;
    host.storage.commit = async input => {
      const result = await commit(input);
      if (input.kind.endsWith("~memories")) {
        time.now = EXPIRY + 1; grants.current = false;
        throw new Error("Host receipt lost with withdrawn grant");
      }
      return result;
    };
    await expect(edit(runtime.memory, method, request)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(writes.memories - before).toBe(1);
    grants.current = true;
    const committed = await runtime.memory.get(request.entry.ref);
    expect(committed).toMatchObject({ version: 2, meta: request.meta });
    expect(await edit(runtime.memory, method, request)).toEqual(committed);
    expect(writes.memories - before).toBe(1);
  });

  it.each(["successor", "removed", "purged"] as const)("does not treat a %s result as the original committed correction", async state => {
    const { runtime, time, writes } = await ready(), request = await seed(runtime.memory);
    const committed = await edit(runtime.memory, method, request);
    if (state === "successor") await runtime.memory.update(request.entry.ref, { text: "A later person's edit" }, { expectedVersion: committed.version, operationId: "successor" });
    else {
      const removed = await runtime.memory.remove(request.entry.ref, { expectedVersion: committed.version, operationId: "remove" });
      if (state === "purged") await runtime.memory.purge(request.entry.ref, { expectedVersion: removed.version, operationId: "purge" });
    }
    time.now = EXPIRY + 1;
    const before = writes.memories, current = await runtime.memory.get(request.entry.ref);
    await expect(edit(runtime.memory, method, request)).rejects.toMatchObject({ code: state === "purged" ? "MEMORY_NOT_FOUND" : "STORAGE_CONFLICT" });
    expect(writes.memories).toBe(before);
    expect(await runtime.memory.get(request.entry.ref)).toEqual(current);
  });

  describe.each(["replay", "lost-receipt"] as const)("%s result after authorization waits", exit => {
    it.each(["updated", "removed", "purged"] as const)("rejects after this owner observes a concurrently %s successor", async state => {
      const a = await ready(), request = await seed(a.runtime.memory), b = await ready(a.root);
      await b.runtime.memory.hydrate([OWNER]);
      let entered!: () => void, release!: () => void;
      const waiting = new Promise<void>(resolve => { entered = resolve; });
      const held = new Promise<void>(resolve => { release = resolve; });
      const blockAuthorization = async () => { a.grants.afterAuthorize = undefined; entered(); await held; };
      if (exit === "replay") {
        await edit(a.runtime.memory, method, request);
        a.time.now = EXPIRY + 1;
        a.grants.afterAuthorize = blockAuthorization;
      } else {
        const commit = a.host.storage.commit.bind(a.host.storage);
        // The lost receipt is reconciled under the operation's own decision: wait inside that local recheck.
        a.host.storage.commit = async input => {
          const result = await commit(input);
          if (input.kind.endsWith("~memories")) {
            a.time.now = EXPIRY + 1; a.time.onClock = async () => { entered(); await held; };
            throw new Error("Host receipt lost before concurrent observation");
          }
          return result;
        };
      }
      const before = a.writes.memories;
      const pending = edit(a.runtime.memory, method, request).then(
        entry => ({ status: "fulfilled" as const, entry }),
        error => ({ status: "rejected" as const, code: error.code }),
      );
      try {
        await waiting;
        b.time.now = EXPIRY + 1;
        if (state === "updated") {
          const renewed = await b.runtime.memory.renew(request.entry.ref, EXPIRY + 10_000,
            { expectedVersion: 2, operationId: "successor-renewal" });
          const successor = await b.runtime.memory.update(request.entry.ref, { text: "A later person's correction" },
            { expectedVersion: renewed.version, operationId: "successor-update" });
          expect(successor.version).toBe(4);
          expect(await a.runtime.memory.get(request.entry.ref)).toEqual(successor);
        } else {
          const removed = await b.runtime.memory.remove(request.entry.ref, { expectedVersion: 2, operationId: "successor-removal" });
          expect(removed.version).toBe(3);
          if (state === "purged") await b.runtime.memory.purge(request.entry.ref, { expectedVersion: removed.version, operationId: "successor-purge" });
          expect(await a.runtime.memory.get(request.entry.ref)).toBeUndefined();
        }
      } finally { release(); }
      expect(await pending).toEqual({ status: "rejected", code: "MEMORY_NOT_ACCEPTED" });
      expect(a.writes.memories - before).toBe(exit === "replay" ? 0 : 1);
      expect(await a.runtime.memory.get(request.entry.ref)).toEqual(await b.runtime.memory.get(request.entry.ref));
      const reopened = await ready(a.root, EXPIRY + 2);
      await reopened.runtime.memory.hydrate([OWNER]);
      expect(await reopened.runtime.memory.get(request.entry.ref)).toEqual(await b.runtime.memory.get(request.entry.ref));
    });
  });

  it("keeps the Session proof across the waits of the final check", async () => {
    const { runtime, time, writes, grants } = await ready(), session = await runtime.sessions.create();
    const memory = runtime.bindMemory({ consumer: "test-person", currentScene: "coding", purpose: "management", sessionRef: session.ref }).memory;
    const request = await seed(memory, { sessionRef: session.ref });
    const committed = await edit(memory, method, request);
    time.now = EXPIRY + 1;
    const before = writes.memories;
    let transitioned = false;
    grants.afterAuthorize = async () => {
      grants.afterAuthorize = undefined;
      time.onClock = async () => { await session.archive(); await session.restore(); transitioned = true; };
    };
    await expect(edit(memory, method, request)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(transitioned).toBe(true);
    expect(writes.memories).toBe(before);
    grants.afterAuthorize = undefined;
    expect(await memory.get(request.entry.ref)).toEqual(committed);
    await session.archive();
    await expect(edit(memory, method, request)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(writes.memories).toBe(before);
  });
});
