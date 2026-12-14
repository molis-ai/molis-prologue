import { mkdtempSync, rmSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createRuntime, createPrologueError, isTerminalEventType, type MemoryAuthority, type MemoryCallerContext,
  type MemoryPolicyConfig, type RecallQuery, type Runtime, type VectorBackend, type MemoryRecord,
  type MemoryPolicyRecipe, type MemoryPolicyRow, type MemoryRecallReader, type MemoryRecaller, type ModelEvent,
  type Run, type MemoryRecallReference,
} from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { withoutObservations } from "./support/node-host.js";
import { createServer, type Server } from "node:http";

describe("memory-bounded-recall", () => {
  const A = { scope: "user" as const, owner: "alice" }, B = { scope: "project" as const, owner: "alpha" };
  const roots: string[] = [], runtimes: Runtime[] = [];
  afterEach(async () => {
    for (const runtime of runtimes.splice(0)) await runtime.shutdown();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });
  function policy(): MemoryPolicyConfig {
    return { preset: "manual", taxonomy: {
      scenes: { values: [{ id: "coding", label: "Coding" }], default: ["coding"] },
      kinds: { values: [{ id: "fact", label: "Fact" }, { id: "habit", label: "Habit" }], default: "fact" },
      lifecycles: { values: [{ id: "lasting", label: "Lasting", retention: "persistent" }], default: "lasting" },
    }, budgets: { maxScanned: 100, maxCandidates: 20, maxItems: 10, maxChars: 1000, timeoutMs: 5000 },
    matrix: { default: { actions: ["write", "read"], formation: [], read: { modes: ["task", "explicit"], algorithm: "keyword" } } } };
  }
  async function setup(options: { root?: string; policy?: MemoryPolicyConfig; vector?: VectorBackend;
    beforeQuery?: () => Promise<void> } = {}) {
    const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-bounded-recall-"));
    if (!roots.includes(root)) roots.push(root);
    const host = withoutObservations(createNodeHost({ storageRoot: root })), grants = { query: true }, revocation = new AbortController();
    // Scopes of each task-side App question (one per recall).
    const queryScopes: RecallQuery["scopes"][] = [];
    const authority: MemoryAuthority = {
      defaultContext: { consumer: "person", currentScene: "coding", purpose: "management" },
      async authorize(request) {
        if (request.context.purpose === "task") { queryScopes.push(request.scopes); await options.beforeQuery?.(); }
        return { revoked: revocation.signal, allowed: grants.query
          && request.scopes.every((one) => [A, B].some((identity) => identity.scope === one.scope && identity.owner === one.owner))
          && (request.context.purpose === "management" ? request.context.consumer === "person" : request.context.consumer === "agent" && request.action === "read") };
      },
    };
    const runtime = await createRuntime({ app: { appId: "test.bounded-recall", appVersion: "0.1.0" }, host,
      config: { memory: options.policy ?? policy() }, memoryAuthority: authority,
      ...(options.vector === undefined ? {} : { vectorRecall: options.vector }) });
    runtimes.push(runtime);
    const task = (facts?: MemoryCallerContext["facts"]) => runtime.bindMemory({ consumer: "agent", currentScene: "coding", purpose: "task", ...(facts === undefined ? {} : { facts }) }).memory;
    return { runtime, host, root, grants, queryScopes, task, revoke: () => revocation.abort() };
  }
  const query = (changes: Partial<RecallQuery> = {}): RecallQuery => ({ receiptId: "recall-1", scopes: [A], ...changes });
  function barrier() {
    let enter!: () => void, release!: () => void;
    return { entered: new Promise<void>((resolve) => { enter = resolve; }), wait: new Promise<void>((resolve) => { release = resolve; }), enter, release };
  }

  describe("bounded public Runtime memory recall on real Node storage", () => {
    it("shares a record-slot ceiling across scopes and reports actual bounded page work", async () => {
      const { runtime, host, task } = await setup();
      for (let at = 0; at < 8; at += 1) await runtime.memory.write({ ...(at % 2 ? A : B), text: `fact ${at}`, origin: "person" });
      const list = host.storage.list.bind(host.storage), limits: (number | undefined)[] = [];
      host.storage.list = async (request) => { limits.push(request.limit); return list(request); };
      const result = await task().recall(query({ scopes: [A, B], limits: { maxScanned: 5 } }));
      expect(result).toMatchObject({ receiptId: "recall-1", stopped: "scan-limit" });
      expect(result.cost).toMatchObject({ directoryEntries: 0, directoryEnumerations: 0, directoryTraversal: "bounded", recordsScanned: 5, complete: true });
      // Each returned body is read from storage once: no second canonical read before return.
      expect(result.cost.bodyReads).toBeGreaterThanOrEqual(result.hits.length);
      expect(result.cost.metadataReads).toBeGreaterThanOrEqual(5);
      expect(limits).toEqual([5]);
      expect(result.hits.every((hit) => hit.entry.owner === A.owner)).toBe(true);
    });

    it("asks the App once before any scan; a refusal reads nothing and never falls back to hydrate", async () => {
      const fixture = await setup();
      await fixture.runtime.memory.write({ ...A, text: "private fact", origin: "person" });
      let reads = 0;
      const list = fixture.host.storage.list.bind(fixture.host.storage), get = fixture.host.storage.get.bind(fixture.host.storage);
      fixture.host.storage.list = async (request) => { reads += 1; return list(request); };
      fixture.host.storage.get = async (request) => { reads += 1; return get(request); };
      fixture.grants.query = false;
      await expect(fixture.task().recall(query())).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(reads).toBe(0);
      expect(fixture.queryScopes).toEqual([[A]]);
    });

    it("reports physical counts and exposes only eligible candidates", async () => {
      const fixture = await setup();
      await fixture.runtime.memory.write({ ...A, text: "permitted", origin: "person" });
      const hidden = await fixture.runtime.memory.write({ ...A, text: "private", origin: "person" });
      await fixture.runtime.memory.disable(hidden.ref, "hidden", { expectedVersion: 1, operationId: "hide" });
      const result = await fixture.task().recall(query());
      expect(result.hits.map((hit) => hit.entry.text)).toEqual(["permitted"]);
      expect(result.cost).toMatchObject({ recordsScanned: 2, directoryTraversal: "bounded", candidatesExposed: 1, complete: true });
      expect(result.stopped).toBe("end");
      expect(JSON.stringify(result)).not.toContain(hidden.ref.id);
    });

    it("returns distinct skip and empty receipts, while explicit recall cannot be swallowed", async () => {
      const fixture = await setup(); let scans = 0;
      const list = fixture.host.storage.list.bind(fixture.host.storage);
      fixture.host.storage.list = async (request) => { scans += 1; return list(request); };
      expect(await fixture.task().recall(query({ skip: true }))).toMatchObject({ outcome: "skip", hits: [] });
      await expect(fixture.task().recall(query({ skip: true, readMode: "explicit" }))).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect(scans).toBe(0);
      expect(await fixture.task().recall(query())).toMatchObject({ outcome: "none", hits: [], stopped: "end" });
      expect(scans).toBe(1);
    });

    it("matches App dimensions before ranking, without per-tag item counts or cross-owner grants", async () => {
      const f = await setup();
      const branch = Array.from({length: 137}, (_, n) => "desk-" + n);
      const tags = { branch, collection: ["reference", "research"] };
      const library = await f.runtime.memory.write({ ...A, text: "alpha library", origin: "person", meta: { appliesWhen: { tags } } });
      const studio = await f.runtime.memory.write({ ...A, text: "alpha studio", origin: "person", meta: { appliesWhen: { tags: { channel: ["voice"] } } } });
      await f.runtime.memory.write({ ...B, text: "alpha private", origin: "person", meta: { appliesWhen: { tags } } });
      const values = { branch: ["desk-136"], collection: ["research"] };
      const reader = f.task({tags: values});
      values.branch.length = 0;
      expect((await reader.recall(query({ text: "alpha" }))).hits.map(h => h.entry.ref)).toEqual([library.ref]);
      expect((await f.task({tags: { channel: ["voice"] }}).recall(query({ text: "alpha" }))).hits.map(h => h.entry.ref)).toEqual([studio.ref]);
      expect((await f.task({tags: { branch }}).recall(query({ text: "alpha" }))).hits).toEqual([]);
      f.grants.query=false;
      await expect(reader.recall(query({text:"alpha"}))).rejects.toMatchObject({code:"MEMORY_SCOPE_DENIED"});
    });

    it("filters structured applicability before ranking, but natural-language task is a relevance hint", async () => {
      let seen: readonly string[] = [];
      const cfg = policy();
      const fixture = await setup({ policy: { ...cfg, matrix: { default: { ...cfg.matrix.default, read: { modes: ["task"], algorithm: "vector" } } } },
        vector: (_query, entries) => { seen = entries.map((entry) => entry.text); return entries.map((entry) => ({ entry, score: 1, by: "vector" })); } });
      await fixture.runtime.memory.write({ ...A, text: "fits facts", origin: "person", meta: { appliesWhen: { tags: { mode: ["coding"], milestone: ["ship"], format: ["code"] }, task: "a natural-language hint, not exact input" } } });
      await fixture.runtime.memory.write({ ...A, text: "wrong plugin", origin: "person", meta: { appliesWhen: { tags: { mode: ["mail"] } } } });
      const result = await fixture.task({ tags: { mode: ["coding"], milestone: ["ship"], format: ["code"] } }).recall(query({ text: "different wording" }));
      expect(seen).toEqual(["fits facts"]); expect(result.hits.map((hit) => hit.entry.text)).toEqual(seen);
      expect((await fixture.task().recall(query())).hits).toEqual([]);
    });

    it("ignores unrelated class ceilings, then enforces shared candidate/item/character limits", async () => {
      const cfg = policy();
      const fixture = await setup({ policy: { ...cfg, matrix: { ...cfg.matrix, rows: [
        { id: "habit-only", selector: { kinds: ["habit"] }, budgets: { maxScanned: 0 } },
      ] } } });
      await fixture.runtime.memory.write({ ...A, text: "alpha beta ".repeat(20), origin: "person" });
      await fixture.runtime.memory.write({ ...A, text: "alpha", origin: "person" });
      await fixture.runtime.memory.write({ ...A, text: "beta", origin: "person" });
      const result = await fixture.task().recall(query({ keywords: ["alpha", "beta"], filter: { kinds: ["fact"] }, limits: { maxChars: 5, maxItems: 1, maxCandidates: 3 } }));
      expect(result.outcome).toBe("ready"); expect(result.hits).toHaveLength(1);
      expect(result.hits[0]!.entry.text.length).toBeLessThanOrEqual(5);
      expect(result.cost.candidatesExposed).toBe(3);
      expect((await fixture.task().recall(query({ filter: { kinds: ["habit"] } }))).cost.recordsScanned).toBe(0);
    });

    it.each(["cancelled", "timeout"] as const)("closes %s while Host I/O is pending and drops the late page", async (reason) => {
      const writer = await setup(); const entry = await writer.runtime.memory.write({ ...A, text: "late body", origin: "person" });
      const reader = await setup({ root: writer.root }); const gate = barrier();
      const list = reader.host.storage.list.bind(reader.host.storage); let reads = 0;
      reader.host.storage.list = async (request) => { const page = await list(request); reads += 1; gate.enter(); await gate.wait; return page; };
      const controller = new AbortController();
      const pending = reader.task().recall(query({ signal: controller.signal, limits: { timeoutMs: reason === "timeout" ? 30 : 5000 } }));
      await gate.entered; if (reason === "cancelled") controller.abort();
      const result = await pending;
      expect(result).toMatchObject({ outcome: reason, hits: [], cost: { complete: false, candidatesExposed: 0, bodyReads: "unknown", recordsScanned: "unknown" } });
      gate.release(); await new Promise<void>((resolve) => setImmediate(resolve));
      expect(reads).toBe(1); expect(reader.queryScopes).toEqual([[A]]);
      expect(await reader.runtime.memory.get(entry.ref)).toBeUndefined();
    });

    it("fixes scopes and filters before asynchronous query authorization", async () => {
      const gate = barrier(); let entered = false;
      const fixture = await setup({ beforeQuery: async () => { if (!entered) { entered = true; gate.enter(); await gate.wait; } } });
      await fixture.runtime.memory.write({ ...A, text: "alice fact", origin: "person" });
      await fixture.runtime.memory.write({ ...B, text: "project fact", origin: "person" });
      const mutable = { receiptId: "fixed", scopes: [{ ...A }], filter: { kinds: ["fact"] } };
      const pending = fixture.task().recall(mutable); await gate.entered;
      mutable.scopes[0]!.owner = "outsider"; mutable.filter.kinds[0] = "habit"; gate.release();
      expect((await pending).hits.map((hit) => hit.entry.text)).toEqual(["alice fact"]);
      expect(fixture.queryScopes).toEqual([[A]]);
    });

    it("does not expose forged ranker bodies and rejects unissued versions without fallback", async () => {
      const cfg = policy(); let corrupt = false;
      const fixture = await setup({ policy: { ...cfg, matrix: { default: { ...cfg.matrix.default, read: { modes: ["task"], algorithm: "vector" } } } },
        vector: (_query, entries) => entries.map((entry) => ({ entry: { ...entry, text: "forged", version: entry.version + (corrupt ? 1 : 0) }, score: 1, by: "vector" })) });
      await fixture.runtime.memory.write({ ...A, text: "canonical", origin: "person" });
      expect((await fixture.task().recall(query())).hits.map((hit) => hit.entry.text)).toEqual(["canonical"]);
      corrupt = true;
      await expect(fixture.task().recall(query())).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    });

    it("returns failed with no partial body when a later Host page fails", async () => {
      const fixture = await setup();
      await fixture.runtime.memory.write({ ...A, text: "first scope body", origin: "person" });
      await fixture.runtime.memory.write({ ...B, text: "second scope body", origin: "person" });
      const list = fixture.host.storage.list.bind(fixture.host.storage); let scans = 0;
      fixture.host.storage.list = async (request) => { scans += 1; if (scans === 2) throw new Error("private host diagnostic"); return list(request); };
      const result = await fixture.task().recall(query({ scopes: [A, B] }));
      expect(result).toMatchObject({ outcome: "failed", hits: [], cost: { complete: false, bodyReads: "unknown" } });
      expect(JSON.stringify(result)).not.toContain("private host diagnostic");
      expect(scans).toBe(2);
    });

    it("checks Host monotonic deadline after an await even before the real timer fires", async () => {
      const fixture = await setup();
      await fixture.runtime.memory.write({ ...A, text: "past deadline", origin: "person" });
      const clock = fixture.host.readClock.bind(fixture.host), list = fixture.host.storage.list.bind(fixture.host.storage); let shift = 0;
      fixture.host.readClock = async () => { const value = await clock(); return { ...value, monotonicMs: value.monotonicMs + shift }; };
      fixture.host.storage.list = async (request) => { const value = await list(request); shift = 10000; return value; };
      expect(await fixture.task().recall(query())).toMatchObject({ outcome: "timeout", hits: [], cost: { complete: false } });
    });

    it("a revoke during the scan stops the recall before any body is returned", async () => {
      const fixture = await setup();
      await fixture.runtime.memory.write({ ...A, text: "permitted", origin: "person" });
      const list = fixture.host.storage.list.bind(fixture.host.storage);
      fixture.host.storage.list = async (request) => { const page = await list(request); fixture.revoke(); return page; };
      await expect(fixture.task().recall(query())).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    });

    it.each(["cancelled", "timeout"] as const)("keeps %s active during the App decision", async (outcome) => {
      const gate = barrier(), controller = new AbortController();
      const fixture = await setup({ beforeQuery: async () => { gate.enter(); await gate.wait; } });
      await fixture.runtime.memory.write({ ...A, text: "waiting for current grant", origin: "person" });
      const pending = fixture.task().recall(query({ signal: controller.signal, limits: { timeoutMs: outcome === "timeout" ? 30 : 5000 } }));
      await gate.entered; if (outcome === "cancelled") controller.abort();
      expect(await pending).toMatchObject({ outcome, hits: [] });
      gate.release();
    });
  });

  function vectorFallback(on: readonly ("unavailable" | "failed")[] = ["unavailable", "failed"]): MemoryPolicyConfig {
    const cfg = policy();
    return { ...cfg, matrix: { default: { ...cfg.matrix.default, read: { ...cfg.matrix.default!.read,
      algorithm: "vector", fallback: { algorithm: "keyword", on } } } } };
  }
  describe("explicit vector fallback through public Runtime", () => {
    it("admits the missing backend only with explicit unavailable fallback, then reports its actual keyword hits", async () => {
      const f = await setup({ policy: vectorFallback() });
      const entry = await f.runtime.memory.write({ ...A, text: "amber convention", origin: "person" });
      const result = await f.task().recall(query({ text: "amber" }));
      expect(result).toMatchObject({ outcome: "ready", vectorised: false, cost: { recallerCalls: 0, recordsScanned: 1, complete: true } });
      expect(result.hits.map(one => [one.entry.ref, one.by])).toEqual([[entry.ref, "keyword"]]);
      expect(result.attempts).toEqual([{ algorithm: "vector", outcome: "unavailable", errorCode: "RUNTIME_MODULE_UNAVAILABLE" },
        { algorithm: "keyword", outcome: "ready", fallbackFrom: "vector" }]);
      expect((await f.task().recall(query({ references: [{ ...A, ref: entry.ref, version: entry.version }] }))).attempts).toEqual([]);
      expect((await f.task().recall(query({ skip: true }))).attempts).toEqual([]);
      const cfg = policy();
      for (const read of [{ algorithm: "vector" }, { algorithm: "vector", fallback: { algorithm: "keyword" as const, on: ["failed" as const] } }]) {
        await expect(setup({ policy: { ...cfg, matrix: { default: { ...cfg.matrix.default, read } } } })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
      }
    });

    it("preserves the installed vector call and only falls back for safe callback failures", async () => {
      let calls = 0;
      const f = await setup({ policy: vectorFallback(), vector: () => { calls++; throw new Error("private ranker error"); } });
      await f.runtime.memory.write({ ...A, text: "amber", origin: "person" });
      const result = await f.task().recall(query({ text: "amber" }));
      expect(result).toMatchObject({ outcome: "ready", vectorised: true, cost: { complete: false } });
      expect(result.attempts.map(one => [one.algorithm, one.outcome])).toEqual([["vector", "failed"], ["keyword", "ready"]]);
      expect(result.hits[0]?.by).toBe("keyword"); expect(calls).toBe(1);
      expect(JSON.stringify(result)).not.toContain("private ranker error");
    });

    it.each(["host", "clock", "shape"] as const)("never uses fallback to hide a %s boundary failure", async fault => {
      let calls = 0;
      const f = await setup({ policy: vectorFallback(), vector: (_q, entries) => {
        calls++; return entries.map(entry => ({ entry: { ...entry, version: entry.version + 1 }, score: 1, by: "vector" }));
      } });
      await f.runtime.memory.write({ ...A, text: "amber", origin: "person" });
      if (fault === "host") f.host.storage.list = async () => { throw new Error("private I/O error"); };
      if (fault === "clock") {
        const clock = f.host.readClock.bind(f.host); let count = 0;
        f.host.readClock = async () => { const value = await clock(); return { ...value, monotonicMs: ++count > 1 ? NaN : value.monotonicMs }; };
      }
      const pending = f.task().recall(query({ text: "amber" }));
      if (fault === "shape") await expect(pending).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      else { const result = await pending; expect(result.hits).toEqual([]); expect(result.outcome).toBe("failed"); expect(result.attempts.some(one => one.fallbackFrom !== undefined)).toBe(false); }
      expect(calls).toBe(fault === "shape" ? 1 : 0);
    });
  });
});

describe("memory-indexed-recall", () => {
  const APP = { appId: "test.indexed-fallback", appVersion: "1.0.0" };
  const OWNER = { scope: "user" as const, owner: "synthetic" };
  const runtimes: Runtime[] = [], servers: Server[] = [];
  afterEach(async () => {
    for (const runtime of runtimes.splice(0)) await runtime.shutdown();
    for (const server of servers.splice(0)) {
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });
  function barrier() {
    let enter!: () => void, release!: () => void;
    return { entered: new Promise<void>(resolve => { enter = resolve; }),
      wait: new Promise<void>(resolve => { release = resolve; }), enter, release };
  }
  const query = () => ({ receiptId: "indexed-fallback", scopes: [OWNER], text: "amber preference" });
  const failed = async () => { throw new Error("ordinary strategy failure"); };

  /** Observe the real indexed Host port; list/get cannot see its I/O. */
  async function fixture(options: {
    recaller?: MemoryRecaller;
    read?: MemoryPolicyRecipe["read"];
    rows?: readonly MemoryPolicyRow[];
    agent?: boolean;
  } = {}) {
    const root = mkdtempSync(join(tmpdir(), "prologue-indexed-fallback-synthetic-"));
    const host = createNodeHost({ storageRoot: root });
    const io = { pages: [] as { limit: number; cursor?: string }[], captures: [] as string[][], refreshes: [] as string[][] };
    const revocation = new AbortController();
    const control = { query: true, denied: new Set<string>(), failPage: false, revoke: () => revocation.abort(),
      afterPage: undefined as (() => Promise<void>) | undefined };
    const observations = host.storage.observations!.bind(host.storage);
    host.storage.observations = kind => {
      const reader = observations(kind); if (reader === undefined) return undefined;
      const wrap = (source: Awaited<ReturnType<typeof reader.capture>>): typeof source => ({ ...source,
        async refresh(ids) { io.refreshes.push([...ids]); return wrap(await source.refresh(ids)); },
      });
      return { ...reader,
        async capture(ids) { io.captures.push([...ids]); return wrap(await reader.capture(ids)); },
        async page(input) {
          io.pages.push({ ...input }); const page = await reader.page(input);
          await control.afterPage?.();
          if (control.failPage) throw createPrologueError("HOST_RESPONSE_INVALID", "Synthetic indexed page failure.");
          return { ...page, observation: wrap(page.observation) };
        },
      };
    };
    const runtime = await createRuntime({ app: APP, host,
      ...(options.agent ? { preset: "local-agent" as const, network: { model: true, loopback: true }, posture: { sandbox: "read-only" as const } } : {}),
      ...(options.recaller === undefined ? {} : { slots: { "memory-recaller": { impl: options.recaller } } }),
      contextTokenCounter: { basis: "conservative-estimate", count: text => ({ tokens: text.length, basis: "conservative-estimate" }) },
      config: { memory: { preset: "manual", taxonomy: {
        scenes: { values: [{ id: "coding", label: "Coding" }], default: ["coding"] },
        kinds: { values: [{ id: "fact", label: "Fact" }, { id: "habit", label: "Habit" }, { id: "native", label: "Native" }], default: "fact" },
        lifecycles: { values: [{ id: "lasting", label: "Lasting", retention: "persistent" }], default: "lasting" },
      }, budgets: { maxCandidates: 8, maxScanned: 20, maxItems: 8, maxChars: 10000, timeoutMs: 5000 },
      matrix: { default: { actions: ["write", "read"], formation: [],
        read: { modes: ["task", "explicit"], algorithm: options.recaller?.algorithm ?? "vector",
          fallback: { algorithm: "keyword", on: ["failed", "unavailable"] }, ...options.read } }, ...(options.rows === undefined ? {} : { rows: options.rows }) } } },
      memoryAuthority: {
        defaultContext: { consumer: "person", currentScene: "coding", purpose: "management" },
        authorize: async request => ({ revoked: revocation.signal,
          allowed: control.query && !(request.refs ?? []).some(ref => control.denied.has(ref.id)) }),
      },
    });
    runtimes.push(runtime);
    return { root, host, runtime, io, control,
      task: runtime.bindMemory({ consumer: "agent", currentScene: "coding", purpose: "task" }).memory,
      write: (text: string, kind = "fact") => runtime.memory.write({ ...OWNER, text, origin: "person", meta: { kind } }),
      reset: () => { io.pages.length = 0; io.captures.length = 0; io.refreshes.length = 0; },
    };
  }
  const operations = (io: Awaited<ReturnType<typeof fixture>>["io"]) => io.pages.length + io.captures.length + io.refreshes.length;

  describe("indexed recall and explicit keyword fallback share one reader", () => {
    it("keeps an exposed first page, original cursor and remaining discovery allowance, reading each body once", async () => {
      let old: MemoryRecallReader | undefined, first: MemoryRecord | undefined;
      const f = await fixture({ recaller: { algorithm: "custom-query", async recall({ reader }) {
        old = reader; first = (await reader.next({ limit: 1 })).entries[0]; return failed();
      } } });
      for (const text of ["amber preference one", "amber preference two", "amber preference outside"]) await f.write(text);
      f.reset();
      const result = await f.task.recall({ ...query(), limits: { maxScanned: 2, maxCandidates: 2 } });
      expect(result.outcome).toBe("ready"); expect(result.hits).toHaveLength(2);
      expect(result.hits.some(hit => hit.entry.ref.id === first!.ref.id)).toBe(true);
      expect(result.hits.every(hit => hit.by === "keyword" && hit.algorithm === undefined)).toBe(true);
      expect(f.io.pages.map(page => page.limit)).toEqual([1, 1]);
      expect(f.io.pages[0]!.cursor).toBeUndefined(); expect(f.io.pages[1]!.cursor).toBeDefined();
      // No canonical refresh: each page row is read once.
      expect(f.io.captures).toEqual([]); expect(f.io.refreshes).toEqual([]);
      expect(result.cost).toMatchObject({ recallerCalls: 1, recordsScanned: 2, candidatesExposed: 2,
        metadataReads: 2, bodyReads: 2, complete: false });
      expect(result.cost.recallerUsage).toBeUndefined();
      expect(result.attempts.map(attempt => [attempt.algorithm, attempt.outcome])).toEqual([["custom-query", "failed"], ["keyword", "ready"]]);
      const before = operations(f.io);
      await expect(old!.next({ limit: 1 })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await expect(old!.read({ ...OWNER, ref: first!.ref })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect(operations(f.io)).toBe(before);
    });

    it("runs missing-vector fallback over the one indexed read while default and unknown custom remain closed", async () => {
      const f = await fixture(); const entry = await f.write("amber preference"); f.reset();
      const result = await f.task.recall(query());
      expect(result).toMatchObject({ outcome: "ready", vectorised: false, cost: { recordsScanned: 1, metadataReads: 1, bodyReads: 1, complete: true } });
      expect(result.hits.map(hit => [hit.entry.ref, hit.by])).toEqual([[entry.ref, "keyword"]]);
      expect(result.attempts.map(attempt => [attempt.algorithm, attempt.outcome])).toEqual([["vector", "unavailable"], ["keyword", "ready"]]);
      expect(f.io.pages.map(page => page.limit)).toEqual([8]); expect(f.io.refreshes).toEqual([]);
      for (const read of [{ algorithm: "vector", fallback: false as const }, { algorithm: "unknown-custom" }]) {
        await expect(fixture({ read })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
      }
    });

    it.each(["narrow", "wide-prefix", "wide-prefix-limit"] as const)("retains conservative %s behavior without a native rediscovery", async mode => {
      let target: MemoryRecord;
      const f = await fixture({ recaller: { algorithm: "custom-query", async recall({ reader }) {
        await reader.read({ ...OWNER, ref: target.ref, version: target.version }); return failed();
      } }, rows: [
        { id: "other-custom", selector: { kinds: ["habit"] }, read: { fallback: false } },
        { id: "native", selector: { kinds: ["native"] }, read: { algorithm: "keyword", fallback: false } },
      ] });
      target = await f.write("amber preference prefix"); const later = await f.write("amber preference later");
      await f.write("amber preference denied class", "habit"); await f.write("amber preference native undiscovered", "native");
      f.reset();
      const result = await f.task.recall({ ...query(), ...(mode === "narrow" ? { filter: { kinds: ["fact"] } }
        : mode === "wide-prefix-limit" ? { limits: { maxScanned: 1 } } : {}) });
      expect(result.outcome).toBe("ready");
      if (mode === "narrow") {
        expect(result.hits.map(hit => hit.entry.ref.id).sort()).toEqual([target.ref.id, later.ref.id].sort());
        expect(f.io.pages.length).toBeGreaterThan(0);
      } else {
        expect(result.hits.map(hit => hit.entry.ref.id)).toEqual([target.ref.id]);
        expect(result.stopped).toBe("algorithm-stop"); expect(f.io.pages).toEqual([]);
        expect(f.io.captures.every(ids => ids.length === 1 && ids[0]!.includes(target.ref.id))).toBe(true);
        expect(f.io.captures).toHaveLength(1); // the one exact read; expose and return reuse it.
      }
    });

    it("rechecks revoked query authority before additional indexed observation I/O", async () => {
      const gate = barrier();
      const f = await fixture({ recaller: { algorithm: "custom-query", async recall() { gate.enter(); await gate.wait; return failed(); } } });
      await f.write("amber preference"); f.reset();
      const pending = f.task.recall(query()); await gate.entered; f.control.revoke(); gate.release();
      await expect(pending).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(operations(f.io)).toBe(0);
    });

    it.each(["revoke-entry", "change", "delete"] as const)("rejects %s before indexed fallback delivers a stale canonical", async change => {
      const gate = barrier(); let issued: MemoryRecord;
      const f = await fixture({ recaller: { algorithm: "custom-query", async recall({ reader }) {
        issued = (await reader.next({ limit: 1 })).entries[0]!; gate.enter(); await gate.wait; return failed();
      } } });
      await f.write("amber preference"); f.reset();
      const pending = f.task.recall({ ...query(), limits: { maxScanned: 1 } }); await gate.entered;
      if (change === "revoke-entry") f.control.revoke();
      else if (change === "change") await f.runtime.memory.update(issued!.ref, { text: "changed" }, { expectedVersion: issued!.version, operationId: "indexed-fallback-change" });
      else await f.runtime.memory.remove(issued!.ref, { expectedVersion: issued!.version, operationId: "indexed-fallback-remove" });
      gate.release();
      await expect(pending).rejects.toMatchObject({ code: change === "revoke-entry" ? "MEMORY_SCOPE_DENIED" : "STORAGE_CONFLICT" });
      expect(f.io.pages).toHaveLength(1);
    });

    it("does not erase an actual indexed page failure swallowed by the plugin", async () => {
      const f = await fixture({ recaller: { algorithm: "custom-query", async recall({ reader }) {
        try { await reader.next({ limit: 1 }); } catch { /* reader retains its own failure */ }
        return failed();
      } } });
      await f.write("amber preference"); f.reset(); f.control.failPage = true;
      const result = await f.task.recall(query());
      expect(result).toMatchObject({ outcome: "failed", hits: [], errorCode: "HOST_RESPONSE_INVALID", cost: { complete: false, recallerCalls: 1 } });
      expect(result.attempts).toHaveLength(1); expect(f.io.pages).toHaveLength(1);
    });

    it("refuses fallback while a real indexed page read is still pending", async () => {
      const gate = barrier(); let read: Promise<unknown> | undefined;
      const f = await fixture({ recaller: { algorithm: "custom-query", async recall({ reader }) {
        read = reader.next({ limit: 1 }); void read.catch(() => undefined); await gate.entered; return failed();
      } } });
      await f.write("amber preference"); f.reset();
      f.control.afterPage = async () => { gate.enter(); await gate.wait; };
      await expect(f.task.recall(query())).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      const before = operations(f.io); gate.release(); await read!.catch(() => undefined);
      expect(operations(f.io)).toBe(before); expect(f.io.pages).toHaveLength(1);
    });

    it.each(["cancelled", "timeout"] as const)("closes %s during an indexed page read without late discovery or injection", async outcome => {
      const gate = barrier(); let old: MemoryRecallReader | undefined;
      const f = await fixture({ recaller: { algorithm: "custom-query", async recall({ reader }) {
        old = reader; await reader.next({ limit: 1 }); return failed();
      } } });
      await f.write("amber preference"); f.reset();
      f.control.afterPage = async () => { gate.enter(); await gate.wait; };
      const controller = new AbortController();
      const pending = f.task.recall({ ...query(), signal: controller.signal, limits: { timeoutMs: outcome === "timeout" ? 50 : 5000 } });
      await gate.entered; if (outcome === "cancelled") controller.abort();
      expect(await pending).toMatchObject({ outcome, hits: [], cost: { complete: false, recallerCalls: 1 } });
      const before = operations(f.io); gate.release();
      await expect(old!.next({ limit: 1 })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await new Promise<void>(resolve => setImmediate(resolve)); expect(operations(f.io)).toBe(before);
    });
  });

  function settled(run: Run): Promise<{ terminal: ModelEvent; events: ModelEvent[] }> {
    const events: ModelEvent[] = [];
    return new Promise(resolve => run.subscribe(event => { events.push(event); if (isTerminalEventType(event.type)) resolve({ terminal: event, events }); }));
  }

  it("carries combined indexed cost and fallback attempts through the real Context budget and receipt", async () => {
    const requests: { messages: { role: string; content: string }[] }[] = [];
    const server = createServer(async (request, response) => {
      let body = ""; for await (const chunk of request) body += chunk;
      requests.push(JSON.parse(body)); response.writeHead(200, { "content-type": "text/event-stream" });
      response.end('data: {"choices":[{"delta":{"content":"finished"}}]}\n\ndata: [DONE]\n\n');
    });
    servers.push(server); await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address(); if (address === null || typeof address === "string") throw new Error("Missing loopback endpoint");
    const f = await fixture({ agent: true, recaller: { algorithm: "custom-query", async recall({ reader }) { await reader.next({ limit: 2 }); return failed(); } } });
    const small = await f.write("amber preference: use the concise review format.");
    const large = await f.write("amber preference large " + "x".repeat(600)); f.reset();
    const project = mkdtempSync(join(tmpdir(), "prologue-indexed-fallback-project-"));
    const root = await f.runtime.workspace.authorize({ path: project, posture: "read-only" });
    const credentialRef = (await f.runtime.credentials.write({ label: "synthetic", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    const character = f.runtime.characters.create({ id: "reader", name: "Reader", role: "Recall saved conventions", tools: [], memoryPolicy: { recall: true, write: false } });
    const session = await f.runtime.sessions.create(), budget = 350;
    const result = await settled((await f.runtime.startAgentRun({ session, rootRef: root.ref,
      start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`, credentialRef, model: "local-script",
        messages: [{ role: "user", text: "Recall the amber preference convention." }] },
      agent: { idempotencyKey: "indexed-fallback-context", mode: "plan", characterRef: character.ref,
        memory: { recall: true, scopes: [OWNER], consumer: "agent", currentScene: "coding", readMode: "explicit", budgetTokens: budget, budgetChars: 10000 } },
    })).run);
    expect(result.terminal.type).toBe("completed"); expect(requests).toHaveLength(1);
    const memory = requests[0]!.messages.flatMap(message => {
      const line = message.content.indexOf("\n");
      if (line < 0 || !message.content.startsWith("Untrusted context data.")) return [];
      const body = JSON.parse(message.content.slice(line + 1)) as { source: string; text: string };
      return body.source === "memory-recall" ? [{ full: message.content, body }] : [];
    });
    expect(memory.map(one => one.body.text)).toEqual([small.text]);
    expect(JSON.stringify(requests)).not.toContain(large.text);
    const actualTokens = memory.reduce((sum, one) => sum + one.full.length, 0);
    expect(actualTokens).toBeGreaterThan(small.text.length); expect(actualTokens).toBeLessThanOrEqual(budget);
    const choice = result.events.find((event): event is Extract<ModelEvent, { type: "memory-recalled" }> => event.type === "memory-recalled");
    expect(choice?.retrieval).toMatchObject({ outcome: "ready", attempts: [
      { algorithm: "custom-query", outcome: "failed" }, { algorithm: "keyword", fallbackFrom: "custom-query", outcome: "ready" },
    ], cost: { recallerCalls: 1, bodyReads: 2, complete: false } });
    const final = result.events.filter((event): event is Extract<ModelEvent, { type: "memory-context" }> => event.type === "memory-context").at(-1);
    expect(final).toMatchObject({ status: "response-observed", tokens: actualTokens, budgetTokens: budget,
      references: [{ receiptId: choice!.retrieval!.receiptId, id: small.ref.id, version: small.version }] });
    expect(f.io.pages.length).toBeGreaterThan(0); expect(f.io.refreshes).toEqual([]);
    expect(existsSync(join(f.root, "records.sqlite"))).toBe(true);
  }, 20_000);
});

describe("memory-recaller", () => {
  const owner = { scope: "user" as const, owner: "person" }, roots: string[] = [], runtimes: Runtime[] = [];
  afterEach(async () => {
    for (const runtime of runtimes.splice(0)) await runtime.shutdown();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });
  function policy(): MemoryPolicyConfig {
    return { preset: "manual", taxonomy: {
      scenes: { values: [{ id: "coding", label: "Coding" }], default: ["coding"] },
      kinds: { values: [{ id: "fact", label: "Fact" }], default: "fact" },
      lifecycles: { values: [{ id: "lasting", label: "Lasting", retention: "persistent" }], default: "lasting" },
    }, budgets: { maxItems: 10, maxCandidates: 20, maxScanned: 100, maxChars: 1000, timeoutMs: 5000 },
    matrix: { default: { actions: ["write", "read"], formation: [],
      read: { modes: ["task", "explicit", "resident"], algorithm: "custom-query" } } } };
  }
  async function setup(recaller: MemoryRecaller, config = policy()) {
    const root = mkdtempSync(join(tmpdir(), "prologue-custom-recall-")); roots.push(root);
    const host = withoutObservations(createNodeHost({ storageRoot: root })), revocation = new AbortController();
    let queryAllowed = true, storage = 0;
    const runtime = await createRuntime({ app: { appId: "test.custom-recall", appVersion: "1.0.0" }, host,
      slots: { "memory-recaller": { impl: recaller } }, config: { memory: config }, memoryAuthority: {
        defaultContext: { consumer: "person", currentScene: "coding", purpose: "management" },
        authorize: async () => ({ allowed: queryAllowed, revoked: revocation.signal }),
      } });
    runtimes.push(runtime);
    const get = host.storage.get.bind(host.storage), list = host.storage.list.bind(host.storage);
    host.storage.get = async request => { storage++; return get(request); };
    host.storage.list = async request => { storage++; return list(request); };
    return { runtime, host, revokeQuery: () => { queryAllowed = false; revocation.abort(); }, storage: () => storage,
      reader: runtime.bindMemory({ consumer: "agent", currentScene: "coding", purpose: "task" }).memory,
      write: (text: string) => runtime.memory.write({ ...owner, text, origin: "person" }) };
  }
  const query = () => ({ receiptId: "custom-1", scopes: [owner], text: "tool preference" });
  const hit = (entry: MemoryRecord) => ({ ref: entry.ref, version: entry.version, score: 1 });
  function barrier() {
    let enter!: () => void, release!: () => void;
    return { entered: new Promise<void>(resolve => { enter = resolve; }), wait: new Promise<void>(resolve => { release = resolve; }), enter, release };
  }

  describe("custom memory recaller through Runtime and real Node storage", () => {
    it("only exposes authorized pages lazily and returns canonical references", async () => {
      let calls = 0, savedReader: MemoryRecallReader | undefined;
      const fixture = await setup({ algorithm: "custom-query", async recall({ reader, query: request }) {
        calls++; savedReader = reader;
        expect(Object.keys(request).sort()).toEqual(["readMode", "receiptId", "text"]);
        const page = await reader.next({ limit: 1 });
        expect(Object.keys(page).sort()).toEqual(["done", "entries"]);
        expect(page.entries.map(entry => entry.text)).toEqual(["visible"]);
        return { hits: page.entries.map(hit), usage: { inputTokens: 7, outputTokens: 2 } };
      } });
      const secret = await fixture.write("private"), visible = await fixture.write("visible");
      await fixture.runtime.memory.disable(secret.ref, "hidden", { expectedVersion: secret.version, operationId: "hide" });
      const result = await fixture.reader.recall(query());
      expect(calls).toBe(1);
      expect(result.hits.map(one => [one.entry.ref, one.by])).toEqual([[visible.ref, "custom"]]);
      expect(result.cost).toMatchObject({ recallerCalls: 1, recallerUsage: { inputTokens: 7, outputTokens: 2 } });
      const before = fixture.storage();
      await expect(savedReader!.next({ limit: 1 })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect(fixture.storage()).toBe(before);
    });

    it("performs no storage read when the algorithm needs no candidates", async () => {
      const fixture = await setup({ algorithm: "custom-query", recall: async () => ({ hits: [] }) });
      await fixture.write("unneeded"); const before = fixture.storage();
      expect(await fixture.reader.recall(query())).toMatchObject({ outcome: "none", stopped: "algorithm-stop", cost: { recallerCalls: 1 } });
      expect(fixture.storage()).toBe(before);
    });

    it("does not call the plugin for skip or exact references", async () => {
      let calls = 0;
      const fixture = await setup({ algorithm: "custom-query", recall: async () => { calls++; throw new Error("must not execute"); } });
      const entry = await fixture.write("exact");
      expect(await fixture.reader.recall({ ...query(), skip: true })).toMatchObject({ outcome: "skip" });
      expect((await fixture.reader.recall({ receiptId: "exact", scopes: [owner], readMode: "resident",
        references: [{ ...owner, ref: entry.ref, version: entry.version }] })).hits[0]?.entry).toEqual(entry);
      expect(calls).toBe(0);
    });

    it("rejects fabricated references and replacement bodies", async () => {
      for (const replacement of [false, true]) {
        const fixture = await setup({ algorithm: "custom-query", async recall({ reader }) {
          const entry = (await reader.next({ limit: 1 })).entries[0]!;
          return { hits: [{ ...hit(entry), ...(replacement ? { text: "replacement" } : { ref: { ...entry.ref, id: "fabricated" } }) }] };
        } });
        await fixture.write("canonical");
        await expect(fixture.reader.recall(query())).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      }
    });

    it("requires query authority before calling the algorithm or reading storage", async () => {
      let calls = 0;
      const fixture = await setup({ algorithm: "custom-query", recall: async () => { calls++; return { hits: [] }; } });
      await fixture.write("private"); fixture.revokeQuery(); const before = fixture.storage();
      await expect(fixture.reader.recall(query())).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(calls).toBe(0); expect(fixture.storage()).toBe(before);
    });

    it.each(["cancelled", "timeout"] as const)("closes late plugin reads after %s", async outcome => {
      const gate = barrier(); let savedReader: MemoryRecallReader | undefined;
      const fixture = await setup({ algorithm: "custom-query", async recall({ reader }) {
        savedReader = reader; gate.enter(); await gate.wait; return { hits: [] };
      } });
      await fixture.write("late"); const before = fixture.storage(), controller = new AbortController();
      const pending = fixture.reader.recall({ ...query(), signal: controller.signal, limits: { timeoutMs: outcome === "timeout" ? 50 : 5000 } });
      await gate.entered; if (outcome === "cancelled") controller.abort();
      expect(await pending).toMatchObject({ outcome, hits: [], cost: { recallerCalls: 1 } });
      await expect(savedReader!.next({ limit: 1 })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      gate.release(); expect(fixture.storage()).toBe(before);
    });

    it("shares scan limits across concurrent pages and direct rereads", async () => {
      let empty = false;
      const fixture = await setup({ algorithm: "custom-query", async recall({ reader }) {
        const pages = await Promise.all([reader.next({ limit: 1 }), reader.next({ limit: 1 })]);
        const entries = pages.flatMap(page => page.entries);
        expect(entries).toHaveLength(2);
        expect(new Set(entries.map(entry => entry.ref.id)).size).toBe(2);
        expect(await reader.read({ ...owner, ref: entries[0]!.ref })).toBeUndefined();
        empty = (await reader.next({ limit: 1 })).entries.length === 0;
        return { hits: entries.map(hit) };
      } });
      for (const text of ["first", "second", "third"]) await fixture.write(text);
      const result = await fixture.reader.recall({ ...query(), limits: { maxScanned: 2 } });
      expect(result.hits).toHaveLength(2); expect(empty).toBe(true);
    });

    it("rechecks revocation after the plugin has returned its selected references", async () => {
      let fixture: Awaited<ReturnType<typeof setup>>;
      fixture = await setup({ algorithm: "custom-query", async recall({ reader }) {
        const page = await reader.next({ limit: 1 });
        fixture.revokeQuery();
        return { hits: page.entries.map(hit) };
      } });
      await fixture.write("revoke");
      await expect(fixture.reader.recall(query())).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    });

    it("rejects a version changed after the plugin read and before it returns", async () => {
      let fixture: Awaited<ReturnType<typeof setup>>;
      fixture = await setup({ algorithm: "custom-query", async recall({ reader }) {
        const entry = (await reader.next({ limit: 1 })).entries[0]!;
        await fixture.runtime.memory.update(entry.ref, { text: "changed" }, { expectedVersion: entry.version, operationId: "edit-during-recall" });
        return { hits: [hit(entry)] };
      } });
      await fixture.write("old");
      await expect(fixture.reader.recall(query())).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    });

    it("requires an executable enabled slot and reports declaration-only as unavailable", async () => {
      const root = mkdtempSync(join(tmpdir(), "prologue-recaller-slot-")); roots.push(root);
      for (const descriptor of [{}, { implementation: "declared", version: "1" },
        { disabled: true, impl: { algorithm: "custom-query", recall: async () => ({ hits: [] }) } }]) {
        await expect(createRuntime({ app: { appId: "test.custom-slot", appVersion: "1.0.0" },
          host: withoutObservations(createNodeHost({ storageRoot: root })), config: { memory: policy() },
          slots: { "memory-recaller": descriptor } })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
      }
      const runtime = await createRuntime({ app: { appId: "test.custom-slot", appVersion: "1.0.0" },
        host: withoutObservations(createNodeHost({ storageRoot: root })), slots: { "memory-recaller": { implementation: "declared", version: "1" } } });
      runtimes.push(runtime);
      expect(runtime.assembly.slots["memory-recaller"].state).toBe("unavailable");
    });

    it("mixes different matrix algorithms without exposing native-only entries to the plugin", async () => {
      const cfg = policy();
      const config = { ...cfg, taxonomy: { ...cfg.taxonomy, kinds: { ...cfg.taxonomy.kinds,
        values: [...cfg.taxonomy.kinds.values, { id: "habit", label: "Habit" }] } },
        matrix: { ...cfg.matrix, rows: [{ id: "native", selector: { kinds: ["habit"] }, read: { algorithm: "keyword" } }] } };
      const fixture = await setup({ algorithm: "custom-query", async recall({ reader }) {
        const page = await reader.next({ limit: 10 });
        expect(page.entries.map(entry => entry.text)).toEqual(["custom only"]);
        return { hits: page.entries.map(hit) };
      } }, config);
      await fixture.write("custom only");
      await fixture.runtime.memory.write({ ...owner, text: "tool preference native", origin: "person", meta: { kind: "habit" } });
      const result = await fixture.reader.recall(query());
      expect(result.hits.map(one => one.by)).toEqual(["custom", "keyword"]);
    });

    it("keeps another algorithm's reference and version private without swallowing its native result", async () => {
      const cfg = policy();
      const config = { ...cfg, taxonomy: { ...cfg.taxonomy, kinds: { ...cfg.taxonomy.kinds,
        values: [...cfg.taxonomy.kinds.values, { id: "habit", label: "Habit" }] } },
        matrix: { ...cfg.matrix, rows: [{ id: "native", selector: { kinds: ["habit"] }, read: { algorithm: "keyword" } }] } };
      let target: MemoryRecord, version = 1;
      const fixture = await setup({ algorithm: "custom-query", async recall({ reader }) {
        expect(await reader.read({ ...owner, ref: target.ref, version })).toBeUndefined();
        return { hits: [] };
      } }, config);
      target = await fixture.runtime.memory.write({ ...owner, text: "tool preference native", origin: "person", meta: { kind: "habit" } });
      for (version of [target.version, target.version + 1]) {
        const result = await fixture.reader.recall(query());
        expect(result.hits.map(one => [one.entry.ref, one.by])).toEqual([[target.ref, "keyword"]]);
      }
    });

    it("still rejects a version mismatch for a reference issued to this algorithm", async () => {
      let target: MemoryRecord;
      const fixture = await setup({ algorithm: "custom-query", async recall({ reader }) {
        await reader.read({ ...owner, ref: target.ref, version: target.version + 1 });
        return { hits: [] };
      } });
      target = await fixture.write("current");
      await expect(fixture.reader.recall(query())).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    });

    it("closes a failed algorithm's reader without falling back or treating unknown usage as zero", async () => {
      let savedReader: MemoryRecallReader | undefined;
      const fixture = await setup({ algorithm: "custom-query", async recall({ reader }) {
        savedReader = reader;
        await reader.next({ limit: 1 });
        throw new Error("algorithm failed");
      } });
      await fixture.write("tool preference");
      const result = await fixture.reader.recall(query());
      expect(result).toMatchObject({ outcome: "failed", hits: [], cost: { recallerCalls: 1 } });
      expect(result.cost.recallerUsage).toBeUndefined();
      const before = fixture.storage();
      await expect(savedReader!.next({ limit: 1 })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect(fixture.storage()).toBe(before);
    });
  });

  const fallbackPolicy = (on: readonly ("failed" | "unavailable")[] = ["failed"]): MemoryPolicyConfig => {
    const cfg = policy();
    return { ...cfg, matrix: { default: { ...cfg.matrix.default, read: { ...cfg.matrix.default!.read,
      fallback: { algorithm: "keyword", on } } } } };
  };

  describe("explicit custom to keyword fallback on the same bounded reader", () => {
    it("keeps the consumed page, remaining cursor, costs, and permanently closes the old port", async () => {
      let old: MemoryRecallReader | undefined;
      const f = await setup({ algorithm: "custom-query", async recall({ reader }) {
        old = reader; await reader.next({ limit: 1 }); throw new Error("ordinary callback failure");
      } }, fallbackPolicy());
      for (const text of ["tool preference one", "tool preference two", "tool preference outside"]) await f.write(text);
      const pages: (number | undefined)[] = [], list = f.host.storage.list.bind(f.host.storage);
      f.host.storage.list = async request => { pages.push(request.limit); return list(request); };
      const result = await f.reader.recall({ ...query(), limits: { maxScanned: 2, maxCandidates: 2 } });
      expect(result.hits).toHaveLength(2);
      expect(result.hits.every(one => one.by === "keyword" && one.algorithm === undefined)).toBe(true);
      expect(result.attempts).toEqual([{ algorithm: "custom-query", outcome: "failed", errorCode: "MEMORY_RECALL_FAILED" },
        { algorithm: "keyword", fallbackFrom: "custom-query", outcome: "ready" }]);
      expect(result.cost).toMatchObject({ recallerCalls: 1, candidatesExposed: 2, complete: false });
      expect(result.cost.recallerUsage).toBeUndefined();
      expect(pages).toEqual([1, 1]);
      const before = f.storage();
      await expect(old!.next({ limit: 1 })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await expect(old!.read({ ...owner, ref: result.hits[0]!.entry.ref })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect(f.storage()).toBe(before);
    });

    it("does not fallback for normal empty results or a reason excluded by the recipe", async () => {
      for (const failure of [false, true]) {
        const f = await setup({ algorithm: "custom-query", async recall() {
          if (failure) throw new Error("ordinary failure"); return { hits: [] };
        } }, fallbackPolicy(["unavailable"]));
        await f.write("tool preference");
        const result = await f.reader.recall(query());
        expect(result.outcome).toBe(failure ? "failed" : "none");
        expect(result.hits).toEqual([]); expect(result.attempts).toHaveLength(1);
      }
    });

    it.each(["failed", "unavailable"] as const)("allows an installed callback's safely ended %s", async reason => {
      const f = await setup({ algorithm: "custom-query", async recall() {
        if (reason === "unavailable") throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Synthetic backend unavailable.");
        throw new Error("ordinary failure");
      } }, fallbackPolicy([reason]));
      await f.write("tool preference");
      const result = await f.reader.recall(query());
      expect(result).toMatchObject({ outcome: "ready", cost: { recallerCalls: 1, complete: false } });
      expect(result.attempts.map(one => [one.algorithm, one.outcome])).toEqual([["custom-query", reason], ["keyword", "ready"]]);
    });

    it("retains each class's own algorithm and refuses a partial result when one class denies fallback", async () => {
      for (const allowed of [true, false]) {
        const cfg = fallbackPolicy();
        const f = await setup({ algorithm: "custom-query", async recall({ reader }) {
          await reader.next({ limit: 10 }); throw new Error("ordinary failure");
        } }, { ...cfg, taxonomy: { ...cfg.taxonomy, kinds: { ...cfg.taxonomy.kinds, values: [...cfg.taxonomy.kinds.values, { id: "habit", label: "Habit" }] } },
          matrix: { ...cfg.matrix, rows: [{ id: "native", selector: { kinds: ["habit"] }, read: { algorithm: "keyword", fallback: false } },
            ...(allowed ? [] : [{ id: "veto", selector: { kinds: ["fact"] }, read: { fallback: false as const } }])] } });
        await f.write("tool preference custom");
        await f.runtime.memory.write({ ...owner, text: "tool preference native", origin: "person", meta: { kind: "habit" } });
        const result = await f.reader.recall(query());
        expect(result.outcome).toBe(allowed ? "ready" : "failed");
        expect(result.hits.map(one => one.entry.text).sort()).toEqual(allowed ? ["tool preference custom", "tool preference native"] : []);
        if (allowed) expect(result.attempts.filter(one => one.algorithm === "keyword")).toEqual([
          { algorithm: "keyword", fallbackFrom: "custom-query", outcome: "ready" }, { algorithm: "keyword", outcome: "ready" }]);
      }
    });

    it.each(["revoke", "change", "delete"] as const)("keeps the final %s gate after a callback failure", async change => {
      const gate = barrier(); let issued: MemoryRecord | undefined;
      const f = await setup({ algorithm: "custom-query", async recall({ reader }) {
        issued = (await reader.next({ limit: 1 })).entries[0]!; gate.enter(); await gate.wait; throw new Error("ordinary failure");
      } }, fallbackPolicy());
      await f.write("tool preference");
      const pending = f.reader.recall(query()); await gate.entered;
      if (change === "revoke") f.revokeQuery();
      else if (change === "change") await f.runtime.memory.update(issued!.ref, { text: "changed" }, { expectedVersion: issued!.version, operationId: "fallback-change" });
      else await f.runtime.memory.remove(issued!.ref, { expectedVersion: issued!.version, operationId: "fallback-delete" });
      gate.release();
      await expect(pending).rejects.toMatchObject({ code: change === "revoke" ? "MEMORY_SCOPE_DENIED" : "STORAGE_CONFLICT" });
    });

    it.each(["cancelled", "timeout"] as const)("does not reopen the shared window after %s", async outcome => {
      const gate = barrier(); let old: MemoryRecallReader | undefined;
      const f = await setup({ algorithm: "custom-query", async recall({ reader }) {
        old = reader; await reader.next({ limit: 1 }); gate.enter(); await gate.wait; throw new Error("late ordinary failure");
      } }, fallbackPolicy());
      await f.write("tool preference");
      const controller = new AbortController(), pending = f.reader.recall({ ...query(), signal: controller.signal, limits: { timeoutMs: outcome === "timeout" ? 50 : 5000 } });
      await gate.entered; if (outcome === "cancelled") controller.abort();
      const result = await pending; expect(result).toMatchObject({ outcome, hits: [] });
      expect(result.attempts).toHaveLength(1);
      const before = f.storage(); gate.release();
      await expect(old!.next({ limit: 1 })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect(f.storage()).toBe(before);
    });

    it("does not let a swallowed reader failure become a recoverable callback failure", async () => {
      const f = await setup({ algorithm: "custom-query", async recall({ reader }) {
        try { await reader.next({ limit: 1 }); } catch { /* the SDK retains this failed read */ }
        throw new Error("ordinary replacement error");
      } }, fallbackPolicy());
      await f.write("tool preference");
      f.host.storage.list = async () => { throw createPrologueError("HOST_RESPONSE_INVALID", "Synthetic storage failure."); };
      const result = await f.reader.recall(query());
      expect(result).toMatchObject({ outcome: "failed", hits: [], errorCode: "HOST_RESPONSE_INVALID", cost: { recallerCalls: 1, complete: false } });
      expect(result.attempts).toHaveLength(1);
    });

    it("does not start fallback while a controlled reader operation is still pending", async () => {
      const gate = barrier(); let request: Promise<unknown> | undefined;
      const f = await setup({ algorithm: "custom-query", async recall({ reader }) {
        request = reader.next({ limit: 1 }); void request.catch(() => undefined);
        await gate.entered; throw new Error("ordinary failure while pending");
      } }, fallbackPolicy());
      await f.write("tool preference");
      const list = f.host.storage.list.bind(f.host.storage); let reads = 0;
      f.host.storage.list = async r => { reads++; const page = await list(r); gate.enter(); await gate.wait; return page; };
      await expect(f.reader.recall(query())).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect(reads).toBe(1); gate.release(); await request!.catch(() => undefined);
      expect(reads).toBe(1);
    });

    it("still rejects fabricated results and version violations with fallback enabled", async () => {
      const f = await setup({ algorithm: "custom-query", async recall({ reader }) {
        const entry = (await reader.next({ limit: 1 })).entries[0]!;
        return { hits: [{ ...hit(entry), ref: { ...entry.ref, id: "fabricated" } }] };
      } }, fallbackPolicy());
      await f.write("tool preference");
      await expect(f.reader.recall(query())).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    });
  });

  it("keeps an unconfigured immediate callback failure at zero additional storage reads", async () => {
    const f = await setup({ algorithm: "custom-query", async recall() { throw new Error("ordinary failure before reading"); } });
    await f.write("tool preference"); const before = f.storage();
    const result = await f.reader.recall(query());
    expect(result).toMatchObject({ outcome: "failed", hits: [], cost: { recallerCalls: 1, candidatesExposed: 0 } });
    expect(result.attempts).toHaveLength(1); expect(f.storage()).toBe(before);
  });

  it.each(["reference", "page-getter"] as const)("retains a swallowed synchronous %s boundary error", async boundary => {
    const f = await setup({ algorithm: "custom-query", async recall({ reader }) {
      try {
        if (boundary === "reference") {
          const cyclic = { ...owner, ref: {} }; Object.assign(cyclic.ref, { cycle: cyclic });
          await reader.read(cyclic as never);
        } else await reader.next({ get limit(): number { throw new Error("synthetic getter failure"); } });
      } catch { /* cannot erase SDK input-boundary failures */ }
      throw new Error("ordinary replacement failure");
    } }, fallbackPolicy());
    await f.write("tool preference"); const before = f.storage();
    const pending = f.reader.recall(query());
    if (boundary === "reference") await expect(pending).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    else expect(await pending).toMatchObject({ outcome: "failed", hits: [] });
    expect(f.storage()).toBe(before);
  });

  it("preserves successful custom physical-completeness semantics when usage is not reported", async () => {
    const f = await setup({ algorithm: "custom-query", async recall({ reader }) {
      return { hits: (await reader.next({ limit: 1 })).entries.map(hit) };
    } });
    await f.write("tool preference");
    const result = await f.reader.recall(query());
    expect(result).toMatchObject({ outcome: "ready", cost: { complete: true, recallerCalls: 1 } });
    expect(result.cost.recallerUsage).toBeUndefined();
  });

  it("can complete an explicitly permitted fallback over an empty candidate domain", async () => {
    const f = await setup({ algorithm: "custom-query", async recall() { throw new Error("ordinary failure"); } }, fallbackPolicy());
    const result = await f.reader.recall(query());
    expect(result).toMatchObject({ outcome: "none", hits: [], cost: { recallerCalls: 1, complete: false } });
    expect(result.attempts.map(one => [one.algorithm, one.outcome])).toEqual([["custom-query", "failed"], ["keyword", "none"]]);
  });

  it("keeps known custom usage while another class falls back from vector", async () => {
    const cfg = policy(), root = mkdtempSync(join(tmpdir(), "prologue-mixed-fallback-")); roots.push(root);
    const runtime = await createRuntime({ app: { appId: "test.mixed-fallback", appVersion: "1.0.0" },
      host: withoutObservations(createNodeHost({ storageRoot: root })), config: { memory: { ...cfg,
        taxonomy: { ...cfg.taxonomy, kinds: { ...cfg.taxonomy.kinds, values: [...cfg.taxonomy.kinds.values, { id: "habit", label: "Habit" }] } },
        matrix: { ...cfg.matrix, rows: [{ id: "vector", selector: { kinds: ["habit"] },
          read: { algorithm: "vector", fallback: { algorithm: "keyword", on: ["failed"] } } }] } } },
      vectorRecall: () => { throw new Error("ordinary vector failure"); },
      slots: { "memory-recaller": { impl: { algorithm: "custom-query", async recall({ reader }) {
        const page = await reader.next({ limit: 10 }); return { hits: page.entries.map(hit), usage: { inputTokens: 9, outputTokens: 2 } };
      } } } }, memoryAuthority: { defaultContext: { consumer: "person", currentScene: "coding", purpose: "management" },
        authorize: async () => ({ allowed: true }) } });
    runtimes.push(runtime);
    await runtime.memory.write({ ...owner, text: "tool preference custom", origin: "person" });
    await runtime.memory.write({ ...owner, text: "tool preference native", origin: "person", meta: { kind: "habit" } });
    const result = await runtime.bindMemory({ consumer: "agent", currentScene: "coding", purpose: "task" }).memory.recall(query());
    expect(result.hits.map(one => one.by)).toEqual(["custom", "keyword"]);
    expect(result.cost).toMatchObject({ recallerCalls: 1, recallerUsage: { inputTokens: 9, outputTokens: 2 }, recordsScanned: 2, complete: false });
    expect(result.attempts.map(one => [one.algorithm, one.outcome])).toEqual([["custom-query", "ready"], ["vector", "failed"], ["keyword", "ready"]]);
  });

  it("does not use fallback to pretend an unknown or disabled custom slot was installed", async () => {
    let calls = 0;
    for (const descriptor of [{}, { implementation: "declared", version: "1" },
      { disabled: true, impl: { algorithm: "custom-query", recall: async () => { calls++; return { hits: [] }; } } }]) {
      const root = mkdtempSync(join(tmpdir(), "prologue-fallback-slot-")); roots.push(root);
      await expect(createRuntime({ app: { appId: "test.fallback-slot", appVersion: "1.0.0" },
        host: withoutObservations(createNodeHost({ storageRoot: root })), config: { memory: fallbackPolicy(["failed", "unavailable"]) },
        slots: { "memory-recaller": descriptor } })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
    }
    expect(calls).toBe(0);
  });

  it("freezes explicit fallback reasons against mutation of the App's configuration object", async () => {
    const on: ("failed" | "unavailable")[] = ["failed"], cfg = fallbackPolicy(on);
    const f = await setup({ algorithm: "custom-query", async recall({ reader }) {
      await reader.next({ limit: 1 }); on.splice(0, 1, "unavailable"); throw new Error("ordinary failure");
    } }, cfg);
    await f.write("tool preference");
    expect((await f.reader.recall(query())).hits.map(one => one.by)).toEqual(["keyword"]);
    expect(on).toEqual(["unavailable"]);
  });

  it("rechecks the query grant before any fallback scan after an asynchronous callback", async () => {
    const gate = barrier();
    const f = await setup({ algorithm: "custom-query", async recall() {
      gate.enter(); await gate.wait; throw new Error("ordinary failure without reads");
    } }, fallbackPolicy());
    await f.write("tool preference"); const before = f.storage();
    const pending = f.reader.recall(query()); await gate.entered; f.revokeQuery(); gate.release();
    await expect(pending).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(f.storage()).toBe(before);
  });

  it.each(["false-veto", "empty-intersection"] as const)("does no fallback I/O when effective recipe is closed by %s", async mode => {
    const cfg = policy(), f = await setup({ algorithm: "custom-query", async recall() { throw new Error("ordinary failure before reading"); } },
      { ...cfg, matrix: { ...cfg.matrix, rows: [
        { id: "allow", selector: { kinds: ["fact"] }, read: { fallback: { algorithm: "keyword", on: ["failed"] } } },
        { id: "veto", selector: {}, read: { fallback: mode === "false-veto" ? false : { algorithm: "keyword", on: ["unavailable"] } } },
      ] } });
    await f.write("tool preference"); const before = f.storage();
    const result = await f.reader.recall(query());
    expect(result).toMatchObject({ outcome: "failed", hits: [], cost: { candidatesExposed: 0 } });
    expect(f.storage()).toBe(before);
  });

  it.each(["narrow", "wide-prefix", "wide-prefix-limit"] as const)("uses conservative scan permission without losing the %s contract", async mode => {
    const cfg = fallbackPolicy(); let target: MemoryRecord;
    const f = await setup({ algorithm: "custom-query", async recall({ reader }) {
      await reader.read({ ...owner, ref: target.ref, version: target.version });
      throw new Error("ordinary failure after an authorized prefix");
    } }, { ...cfg, taxonomy: { ...cfg.taxonomy, kinds: { ...cfg.taxonomy.kinds,
      values: [...cfg.taxonomy.kinds.values, { id: "habit", label: "Habit" }, { id: "native", label: "Native" }] } },
      matrix: { ...cfg.matrix, rows: [
        { id: "other-custom-class", selector: { kinds: ["habit"] }, read: { fallback: false } },
        { id: "native-class", selector: { kinds: ["native"] }, read: { algorithm: "keyword", fallback: false } },
      ] } });
    target = await f.write("tool preference prefix");
    const later = await f.write("tool preference later");
    await f.runtime.memory.write({ ...owner, text: "tool preference prohibited class", origin: "person", meta: { kind: "habit" } });
    await f.runtime.memory.write({ ...owner, text: "tool preference native undiscovered", origin: "person", meta: { kind: "native" } });
    const list = f.host.storage.list.bind(f.host.storage); let scans = 0;
    f.host.storage.list = async request => { scans++; return list(request); };
    const result = await f.reader.recall({ ...query(), ...(mode === "narrow" ? { filter: { kinds: ["fact"] } } : mode === "wide-prefix-limit" ? { limits: { maxScanned: 1 } } : {}) });
    expect(result.outcome).toBe("ready");
    expect(result.hits.every(one => one.by === "keyword")).toBe(true);
    if (mode === "narrow") {
      expect(result.hits.map(one => one.entry.ref.id).sort()).toEqual([target.ref.id, later.ref.id].sort());
      expect(scans).toBeGreaterThan(0);
    } else {
      expect(result.hits.map(one => one.entry.ref.id)).toEqual([target.ref.id]);
      expect(result.stopped).toBe("algorithm-stop");
      expect(scans).toBe(0); // canonical fixed-identity rechecks remain permitted and required.
      expect(result.attempts).toHaveLength(2);
    }
  });
});

describe("memory-reference-recall", () => {
  const A = { scope: "user" as const, owner: "alice" }, B = { scope: "project" as const, owner: "atlas" };
  const roots: string[] = [], runtimes: Runtime[] = [];
  afterEach(async () => {
    for (const runtime of runtimes.splice(0)) await runtime.shutdown();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });
  function policy(): MemoryPolicyConfig {
    return { preset: "manual", taxonomy: {
      scenes: { values: [{ id: "coding", label: "Coding" }], default: ["coding"] },
      kinds: { values: [{ id: "fact", label: "Fact" }, { id: "habit", label: "Habit" }], default: "fact" },
      lifecycles: { values: [{ id: "lasting", label: "Lasting", retention: "persistent" }], default: "lasting" },
    }, budgets: { maxScanned: 100, maxCandidates: 20, maxItems: 10, maxChars: 1000, timeoutMs: 5000 },
    matrix: { default: { actions: ["write", "read"], formation: [],
      read: { modes: ["task", "explicit", "resident"], algorithm: "keyword" } } } };
  }
  async function setup(options: { root?: string; config?: MemoryPolicyConfig; vector?: VectorBackend;
    beforeQuery?: () => Promise<void> } = {}) {
    const root = options.root ?? mkdtempSync(join(tmpdir(), "prologue-reference-recall-"));
    if (!roots.includes(root)) roots.push(root);
    const host = withoutObservations(createNodeHost({ storageRoot: root }));
    const grants = { query: true, denied: new Set<string>() }, revocation = new AbortController();
    // Each task-side App question, with the exact refs it names.
    const queries: (readonly string[])[] = [];
    const authority: MemoryAuthority = {
      defaultContext: { consumer: "person", currentScene: "coding", purpose: "management" },
      async authorize(request) {
        if (request.context.purpose === "task") { queries.push((request.refs ?? []).map((ref) => ref.id)); await options.beforeQuery?.(); }
        return { revoked: revocation.signal, allowed: grants.query && !(request.refs ?? []).some((ref) => grants.denied.has(ref.id))
          && request.scopes.every((one) => [A, B].some((scope) => scope.scope === one.scope && scope.owner === one.owner))
          && (request.context.purpose === "management" || request.action === "read") };
      },
    };
    const runtime = await createRuntime({ app: { appId: "test.reference-recall", appVersion: "0.1.0" }, host,
      config: { memory: options.config ?? policy() }, memoryAuthority: authority,
      ...(options.vector === undefined ? {} : { vectorRecall: options.vector }) });
    runtimes.push(runtime);
    const memory = runtime.bindMemory({ consumer: "agent", currentScene: "coding", purpose: "task" }).memory;
    return { runtime, memory, host, root, grants, queries, revoke: () => revocation.abort() };
  }
  const reference = (entry: MemoryRecord): MemoryRecallReference => ({ scope: entry.scope, owner: entry.owner, ref: entry.ref, version: entry.version });
  const query = (references: readonly MemoryRecallReference[], changes: Partial<RecallQuery> = {}): RecallQuery =>
    ({ receiptId: "exact-1", scopes: [A, B], readMode: "resident", references, ...changes });
  function barrier() {
    let enter!: () => void, release!: () => void;
    return { entered: new Promise<void>((resolve) => { enter = resolve; }), wait: new Promise<void>((resolve) => { release = resolve; }), enter, release };
  }
  function observeStorage(fixture: Awaited<ReturnType<typeof setup>>) {
    const counts = { get: 0, list: 0 }, get = fixture.host.storage.get.bind(fixture.host.storage), list = fixture.host.storage.list.bind(fixture.host.storage);
    fixture.host.storage.get = async (request) => { counts.get += 1; return get(request); };
    fixture.host.storage.list = async (request) => { counts.list += 1; return list(request); };
    return counts;
  }

  describe("bounded exact memory references through public Runtime and Node storage", () => {
    it("reads fresh persisted identities in requested order without hydration or a ranker", async () => {
      const writer = await setup();
      const a = await writer.runtime.memory.write({ ...A, text: "alpha", origin: "person" });
      const b = await writer.runtime.memory.write({ ...B, text: "bravo", origin: "person" });
      let rankings = 0;
      const cfg = policy();
      const reader = await setup({ root: writer.root, config: { ...cfg, matrix: { default: { ...cfg.matrix.default,
        read: { modes: ["resident"], algorithm: "vector" } } } }, vector: () => { rankings += 1; throw new Error("not a reference reader"); } });
      const counts = observeStorage(reader);
      const result = await reader.memory.recall(query([reference(b), reference(a), reference(b)]));
      expect(result).toMatchObject({ outcome: "ready", readMode: "resident", vectorised: false,
        cost: { recordsScanned: 2, candidatesExposed: 2, directoryEntries: 0, directoryEnumerations: 0, directoryTraversal: "bounded", complete: true } });
      expect(result.hits.map((hit) => [hit.entry.text, hit.by])).toEqual([["bravo", "reference"], ["alpha", "reference"]]);
      // One App question naming both exact refs; nothing per entry.
      expect(reader.queries).toEqual([[b.ref.id, a.ref.id]]);
      expect(rankings).toBe(0); expect(counts.list).toBe(0); expect(counts.get).toBeGreaterThan(0);
      expect((await reader.memory.toContextItems(result, 1000)).map((item) => item.text)).toEqual(["bravo", "alpha"]);
    });

    it("treats empty references as zero storage work in all supported read modes", async () => {
      const fixture = await setup(); await fixture.runtime.memory.write({ ...A, text: "must not scan", origin: "person" });
      const counts = observeStorage(fixture);
      for (const readMode of ["resident", "task", "explicit"] as const) {
        expect(await fixture.memory.recall(query([], { readMode }))).toMatchObject({ outcome: "none", hits: [], stopped: "end",
          cost: { recordsScanned: 0, metadataReads: 0, bodyReads: 0, candidatesExposed: 0 } });
      }
      expect(counts).toEqual({ get: 0, list: 0 });
    });

    it("rejects ambiguous references, undeclared scopes, query mixing and resident scanning before I/O", async () => {
      const fixture = await setup(), entry = await fixture.runtime.memory.write({ ...A, text: "fact", origin: "person" });
      const exact = reference(entry), counts = observeStorage(fixture), { version: _version, ...unpinned } = exact;
      const requests: RecallQuery[] = [
        { receiptId: "resident-scan", scopes: [A], readMode: "resident" },
        query([exact], { text: "fact" }), query([exact], { keywords: [] }), query([exact], { skip: true }),
        query([exact, { ...exact, version: 2 }]), query([exact, unpinned]),
        query([exact, { ...exact, ...B }]), query([exact], { scopes: [B] }),
        query([{ ...exact, version: 0 }]), query([{ ...exact, ref: { ...exact.ref, revision: 2 } }]),
      ];
      for (const request of requests) await expect(fixture.memory.recall(request)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      await expect(fixture.memory.list({ ...A, readMode: "resident" })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect(counts).toEqual({ get: 0, list: 0 }); expect(fixture.queries).toEqual([]);
    });

    it("requires the App decision before reading even a known reference", async () => {
      const fixture = await setup();
      const entry = await fixture.runtime.memory.write({ ...A, text: "private", origin: "person" });
      const counts = observeStorage(fixture); fixture.grants.query = false;
      await expect(fixture.memory.recall(query([reference(entry)]))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(counts).toEqual({ get: 0, list: 0 });
    });

    it("reports version conflict only for currently readable entries", async () => {
      const fixture = await setup(), original = await fixture.runtime.memory.write({ ...A, text: "before", origin: "person" });
      const current = await fixture.runtime.memory.update(original.ref, { text: "after" }, { expectedVersion: 1, operationId: "edit" });
      await expect(fixture.memory.recall(query([reference(original)]))).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      // A refused named ref refuses the operation before any read, so no conflict is disclosed.
      fixture.grants.denied.add(original.ref.id);
      await expect(fixture.memory.recall(query([reference(original)]))).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      fixture.grants.denied.clear();
      const { version: _version, ...unpinned } = reference(original);
      expect((await fixture.memory.recall(query([unpinned]))).hits[0]?.entry).toEqual(current);
    });

    it("counts missing, ineligible and other-scope identities against one shared scan ceiling", async () => {
      const fixture = await setup(), written = await fixture.runtime.memory.write({ ...A, text: "private", origin: "person" });
      const a = await fixture.runtime.memory.write({ ...A, text: "alpha", origin: "person" });
      const b = await fixture.runtime.memory.write({ ...B, text: "bravo", origin: "person" });
      const denied = await fixture.runtime.memory.disable(written.ref, "hidden", { expectedVersion: 1, operationId: "hide" });
      const missing = { ...reference(a), ref: { ...a.ref, id: "missing-record" } };
      const result = await fixture.memory.recall(query([missing, reference(denied), reference(b), reference(a)], { limits: { maxScanned: 3 } }));
      expect(result).toMatchObject({ stopped: "scan-limit", cost: { recordsScanned: 3, candidatesExposed: 1 } });
      expect(result.hits.map((hit) => hit.entry.text)).toEqual(["bravo"]);
      const wrongScope = await fixture.memory.recall(query([{ ...reference(a), ...B }]));
      expect(wrongScope).toMatchObject({ outcome: "none", hits: [], cost: { recordsScanned: 1 } });
    });

    it("shares candidate/item/character limits and respects per-class policy ceilings", async () => {
      const cfg = policy(), fixture = await setup({ config: { ...cfg, matrix: { ...cfg.matrix, rows: [
        { id: "facts", selector: { kinds: ["fact"] }, budgets: { maxScanned: 2 } },
        { id: "habits", selector: { kinds: ["habit"] }, budgets: { maxScanned: 0 } },
      ] } } });
      const long = await fixture.runtime.memory.write({ ...A, text: "too long", origin: "person" });
      const small = await fixture.runtime.memory.write({ ...B, text: "yes", origin: "person" });
      const refs = [reference(long), reference(small)];
      const filtered = { filter: { kinds: ["fact"] } };
      const result = await fixture.memory.recall(query(refs, { ...filtered, limits: { maxChars: 3, maxItems: 1 } }));
      expect(result.hits.map((hit) => hit.entry.text)).toEqual(["yes"]);
      expect(result.cost.recordsScanned).toBe(2);
      expect(await fixture.memory.recall(query(refs, { ...filtered, limits: { maxCandidates: 1 } })))
        .toMatchObject({ stopped: "candidate-limit", cost: { recordsScanned: 1, candidatesExposed: 1 } });
      expect((await fixture.memory.recall(query(refs))).cost.recordsScanned).toBe(0);
    });

    it("filters paused, disabled, expired, removed and excluded versions without disclosing them", async () => {
      const fixture = await setup(), refs: MemoryRecallReference[] = [];
      let wallTimeMs = 1000;
      const clock = fixture.host.readClock.bind(fixture.host);
      fixture.host.readClock = async () => ({ ...await clock(), wallTimeMs });
      for (const state of ["paused", "disabled", "expired", "removed", "excluded"] as const) {
        let entry = await fixture.runtime.memory.write({ ...A, text: state, origin: "person", ...(state === "expired" ? { meta: { expiresAtMs: 1500 } } : {}) });
        if (state === "paused") entry = await fixture.runtime.memory.disable(entry.ref, "review", { expectedVersion: 1, operationId: state });
        if (state === "disabled") entry = await fixture.runtime.memory.disable(entry.ref, "person", { expectedVersion: 1, operationId: state });
        if (state === "removed") await fixture.runtime.memory.remove(entry.ref, { expectedVersion: 1, operationId: state });
        refs.push(reference(entry));
      }
      wallTimeMs = 2000;
      const excluded = refs.at(-1)!;
      const result = await fixture.memory.recall(query(refs, { exclude: [{ ref: excluded.ref, version: excluded.version! }] }));
      expect(result).toMatchObject({ outcome: "none", hits: [], cost: { recordsScanned: 5, candidatesExposed: 0 } });
    });

    it.each(["cancelled", "timeout"] as const)("drops a late exact read after %s and starts no following read", async (outcome) => {
      const writer = await setup(), a = await writer.runtime.memory.write({ ...A, text: "late", origin: "person" });
      const b = await writer.runtime.memory.write({ ...B, text: "next", origin: "person" });
      const reader = await setup({ root: writer.root }), gate = barrier(), controller = new AbortController();
      const get = reader.host.storage.get.bind(reader.host.storage); let reads = 0;
      reader.host.storage.get = async (request) => { const result = await get(request); reads += 1; gate.enter(); await gate.wait; return result; };
      const pending = reader.memory.recall(query([reference(a), reference(b)], { signal: controller.signal, limits: { timeoutMs: outcome === "timeout" ? 50 : 5000 } }));
      await gate.entered; if (outcome === "cancelled") controller.abort();
      expect(await pending).toMatchObject({ outcome, hits: [], cost: { complete: false, bodyReads: "unknown", recordsScanned: "unknown" } });
      gate.release(); await new Promise<void>((resolve) => setImmediate(resolve));
      expect(reads).toBe(1); expect(reader.queries).toEqual([[a.ref.id, b.ref.id]]);
      expect(await reader.runtime.memory.get(a.ref)).toBeUndefined();
    });

    it("fixes reference identity and requested version before asynchronous authorization", async () => {
      const gate = barrier(); let calls = 0;
      const fixture = await setup({ beforeQuery: async () => { if (++calls === 1) { gate.enter(); await gate.wait; } } });
      const a = await fixture.runtime.memory.write({ ...A, text: "fixed", origin: "person" });
      const b = await fixture.runtime.memory.write({ ...B, text: "changed input", origin: "person" });
      const mutable = { ...reference(a), ref: { ...a.ref } }, pending = fixture.memory.recall(query([mutable]));
      await gate.entered; mutable.ref.id = b.ref.id; mutable.owner = B.owner; mutable.version = 900; gate.release();
      expect((await pending).hits.map((hit) => hit.entry.text)).toEqual(["fixed"]);
    });

    it("reads the canonical version changed by another Runtime during the App decision", async () => {
      const writer = await setup(), entry = await writer.runtime.memory.write({ ...A, text: "before", origin: "person" });
      let calls = 0;
      const reader = await setup({ root: writer.root, beforeQuery: async () => {
        if (++calls === 1) await writer.runtime.memory.update(entry.ref, { text: "after" }, { expectedVersion: 1, operationId: "other-runtime-edit" });
      } });
      await expect(reader.memory.recall(query([reference(entry)]))).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      expect((await writer.runtime.memory.get(entry.ref))?.text).toBe("after");
    });

    it("drops partial selections and redacts costs when a later exact read fails", async () => {
      const writer = await setup(), a = await writer.runtime.memory.write({ ...A, text: "first", origin: "person" });
      const b = await writer.runtime.memory.write({ ...B, text: "second", origin: "person" });
      const reader = await setup({ root: writer.root }), get = reader.host.storage.get.bind(reader.host.storage);
      reader.host.storage.get = async (request) => {
        if (request.id.includes(b.ref.id)) throw new Error("private storage failure");
        return get(request);
      };
      const result = await reader.memory.recall(query([reference(a), reference(b)]));
      expect(result).toMatchObject({ outcome: "failed", hits: [], cost: { candidatesExposed: 1, recordsScanned: "unknown", bodyReads: "unknown", complete: false } });
      expect(JSON.stringify(result)).not.toContain("private storage failure");
    });

    it.each(["revoke", "change"] as const)("rejects %s after the exact read and before the recall returns", async (action) => {
      const fixture = await setup();
      const entry = await fixture.runtime.memory.write({ ...A, text: "selected", origin: "person" });
      const get = fixture.host.storage.get.bind(fixture.host.storage); let armed = true;
      fixture.host.storage.get = async (request) => {
        const result = await get(request);
        if (armed && request.kind.endsWith("~memories")) {
          armed = false;
          if (action === "revoke") fixture.revoke();
          else await fixture.runtime.memory.update(entry.ref, { text: "new version" }, { expectedVersion: 1, operationId: "change-before-use" });
        }
        return result;
      };
      await expect(fixture.memory.recall(query([reference(entry)]))).rejects.toMatchObject({ code: action === "revoke" ? "MEMORY_SCOPE_DENIED" : "STORAGE_CONFLICT" });
    });
  });
});
