import { createRegistryStore, type RegistryScope, type RegistryStore } from "../src/runtime/core/index.js";
import { hostRows, openForInspection } from "./support/storage-inspection.js";
import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { withoutObservations } from "./support/node-host.js";
import {
  createPrologueError,
  type PrologueError,
  type NodeProposal,
  type Runtime,
} from "../src/index.js";
import { ScopedStorage } from "../src/runtime/core/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import type { StorageObservation } from "../src/host/core/index.js";
import { boardOf } from "./support/boards.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const OTHER = { appId: "prologue.other", appVersion: "0.1.0" };

interface Row {
  readonly title: string;
}

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "reg-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/**
 * 真 Node Host、真落盘、真加密体。
 *
 * 「重启后还在」只有换一个 Runtime 指向同一个存储根才证明得了；
 * 内存里的一张表怎么测都还是那张表。
 */
async function ready(
  app: typeof APP = APP,
): Promise<{ readonly runtime: Runtime; readonly rows: RegistryStore<Row>; readonly host: ReturnType<typeof createNodeHost> }> {
  const host = withoutObservations(createNodeHost({ storageRoot: root }));
  const runtime = await openForInspection({ app, host });
  const rows = createRegistryStore<Row>({
    store: new ScopedStorage(host.storage, runtime.identity),
    // **自己的表名**，不占用真表：Runtime 现在会在启动时读 `goals`，
    // 而这里写的行根本不是一份 Goal。
    kind: "testrows",
  });
  return { runtime, rows, host };
}

const GLOBAL: RegistryScope = { kind: "global" };
const S1: RegistryScope = { kind: "session", id: "s1" };
const S2: RegistryScope = { kind: "session", id: "s2" };

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("登记表落盘", () => {
  it.each(["normal", "conflict", "invalid"])("clears fallback body after %s read", async exit => {
    const { rows, runtime, host } = await ready();
    try {
      const input = { scope: GLOBAL, id: "sample", shape: 1, value: { title: "example" } };
      await rows.put({ ...input, expectedAt: 0 });
      const read = host.storage.readSecure.bind(host.storage);
      let delivered: Uint8Array | undefined;
      host.storage.readSecure = async request => {
        const bytes = await read(request);
        if (request.kind.endsWith("~testrows")) {
          delivered = bytes;
          if (exit === "invalid") bytes.fill(1);
          if (exit === "conflict") await rows.put({ ...input, expectedAt: 1, value: { title: "new" } });
        }
        return bytes;
      };
      const result = rows.get(GLOBAL, "sample");
      if (exit === "normal") await expect(result).resolves.toMatchObject({ value: input.value });
      else await expect(result).rejects.toMatchObject({ code: exit === "conflict" ? "STORAGE_CONFLICT" : "STORAGE_UNAVAILABLE" });
      expect(delivered?.length).toBeGreaterThan(0);
      expect(delivered?.every(byte => byte === 0)).toBe(true);
    } finally { await runtime.shutdown(); }
  });

  it.each([true, false])("indexed Registry batch=%s preserves scoped order/cost and wipes later unconsumed bodies", async batch => {
    const host = createNodeHost({ storageRoot: root });
    const runtime = await openForInspection({ app: APP, host });
    try {
      const rows = createRegistryStore<Row>({ store: new ScopedStorage(host.storage, runtime.identity), kind: "memories" });
      for (const [scope, id] of [[S1, "a"], [S1, "b"], [S1, "c"], [S2, "foreign"]] as const)
        await rows.put({ scope, id, shape: 1, value: { title: id }, expectedAt: 0 });
      // A foreign body's invalid AEAD cannot be touched by the target scope's batch.
      const db = new DatabaseSync(join(root, "records.sqlite")), kind = `${APP.appId}~memories`;
      const raw = db.prepare("SELECT envelope FROM records WHERE kind=? AND id=?").get(kind, "a.session.s2.foreign")!.envelope as Uint8Array;
      const envelope = JSON.parse(Buffer.from(raw).toString()); envelope.secure.tag = Buffer.alloc(16, 7).toString("base64");
      db.prepare("UPDATE records SET envelope=? WHERE kind=? AND id=?").run(Buffer.from(JSON.stringify(envelope)), kind, "a.session.s2.foreign"); db.close();
      const observe = host.storage.observations!.bind(host.storage), delivered: Uint8Array[] = [], issued: string[][] = [];
      let invalidBatch = false;
      const wrap = (source: StorageObservation): StorageObservation => {
        const { readSecureMany: many, ...single } = source;
        return { ...single,
          readSecure(id) { issued.push([id]); const bytes = source.readSecure(id); delivered.push(bytes); return bytes; },
          ...(batch ? { readSecureMany(ids: readonly string[]) {
            issued.push([...ids]); const bodies = many!.call(source, ids); delivered.push(...bodies);
            // A malformed Host item cannot prevent cleanup of later valid bodies.
            return invalidBatch ? [bodies[0], null, ...bodies.slice(1)] as unknown as readonly Uint8Array[] : bodies;
          } } : {}),
          refresh: async ids => wrap(await source.refresh(ids)),
        };
      };
      host.storage.observations = kind => {
        const observer = observe(kind); if (observer === undefined) return undefined;
        return { ...observer, capture: async ids => wrap(await observer.capture(ids)),
          page: async input => { const page = await observer.page(input); return { ...page, observation: wrap(page.observation) }; },
          ...(observer.pagePrefix === undefined ? {} : { pagePrefix: async (input: Parameters<NonNullable<typeof observer.pagePrefix>>[0]) => {
            const page = await observer.pagePrefix!(input); return { ...page, observation: wrap(page.observation) };
          } }),
        };
      };
      const pages = await rows.observations!(S1)!.list();
      expect(pages.flatMap(page => page.rows.map(row => row.value.title))).toEqual(["a", "b", "c"]);
      expect(pages.reduce((n, page) => n + page.cost.bodyReads, 0)).toBe(3);
      expect(issued.flat()).toEqual(["a.session.s1.a", "a.session.s1.b", "a.session.s1.c"]);
      expect(delivered.every(body => body.every(byte => byte === 0))).toBe(true);
      if (batch) {
        delivered.length = 0; invalidBatch = true;
        await expect(rows.list(S1)).rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });
        expect(delivered).toHaveLength(3); expect(delivered.every(body => body.every(byte => byte === 0))).toBe(true);
        invalidBatch = false;
      }
      const broken = await hostRows(runtime).get({ kind: "memories", id: "a.session.s1.b" });
      await hostRows(runtime).commit({ kind: "memories", id: "a.session.s1.b", expectedVersion: broken!.version,
        metadata: broken!.metadata, secureBody: new TextEncoder().encode("not JSON") });
      delivered.length = 0; issued.length = 0;
      await expect(rows.list(S1)).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
      expect(delivered).toHaveLength(batch ? 3 : 2);
      expect(delivered.every(body => body.every(byte => byte === 0))).toBe(true);
      // The body failure never changes durable rows; a later ordinary read still sees c.
      expect((await rows.get(S1, "c"))?.value.title).toBe("c");
    } finally { await runtime.shutdown(); await host.closeStorage(); }
  });

  it("indexed scoped list and an old reader return identical complete rows across overlapping empty pages", async () => {
    const host = createNodeHost({ storageRoot: root });
    const runtime = await openForInspection({ app: APP, host });
    try {
      const rows = createRegistryStore<Row>({ store: new ScopedStorage(host.storage, runtime.identity), kind: "memories" });
      await rows.put({ scope: S1, id: "z-first", shape: 2, value: { title: "first target" }, expectedAt: 0 });
      await rows.put({ scope: S1, id: "z-last", shape: 7, value: { title: "last target" }, expectedAt: 0 });
      await rows.retire(S1, "z-last");
      for (const id of ["s1.branch", "s10", "S1", "s1-_branch"])
        await rows.put({ scope: { kind: "session", id }, id: "foreign", shape: 1, value: { title: `private ${id}` }, expectedAt: 0 });
      // A dotted foreign address is a candidate for this prefix, but its metadata scope is still foreign.
      // Ordinary list must retain its existing scope-first filtering, rather than validate that foreign header as ours.
      const db = new DatabaseSync(join(root, "records.sqlite"));
      try {
        const kind = `${APP.appId}~memories`, id = "h.session.s1.branch.foreign";
        const raw = db.prepare("SELECT envelope FROM records WHERE kind=? AND id=?").get(kind, id)!.envelope as Uint8Array;
        const envelope = JSON.parse(Buffer.from(raw).toString()); envelope.metadata.rowId = "foreign-header-mismatch";
        db.prepare("UPDATE records SET envelope=? WHERE kind=? AND id=?").run(Buffer.from(JSON.stringify(envelope)), kind, id);
      } finally { db.close(); }
      const observe = host.storage.observations!.bind(host.storage);
      const expected = [
        { id: "z-first", at: 1, shape: 2, state: "active", value: { title: "first target" } },
        { id: "z-last", at: 2, shape: 7, state: "retired", value: { title: "last target" } },
      ];
      const read = async (prefix: boolean) => {
        const called: string[] = [], metadata: number[] = [];
        host.storage.observations = kind => {
          const reader = observe(kind); if (reader === undefined) return undefined;
          const { pagePrefix, ...legacy } = reader;
          expect(pagePrefix).toBeTypeOf("function");
          return { ...legacy,
            page: async input => { called.push("page"); const page = await reader.page({ ...input, limit: 1 }); metadata.push(page.cost.metadataReads); return page; },
            ...(prefix ? { pagePrefix: async (input: Parameters<NonNullable<typeof pagePrefix>>[0]) => {
              called.push(input.prefix); const page = await pagePrefix!.call(reader, { ...input, limit: 1 }); metadata.push(page.cost.metadataReads); return page;
            } } : {}),
          };
        };
        const pages = await rows.observations!(S1)!.list();
        expect(pages.flatMap(page => page.rows)).toEqual(expected);
        expect(pages.reduce((sum, page) => sum + Number(page.cost.metadataReads), 0)).toBe(metadata.reduce((sum, count) => sum + count, 0));
        expect(pages.reduce((sum, page) => sum + page.cost.bodyReads, 0)).toBe(2);
        expect(pages[0]!.rows).toEqual(prefix ? [expected[0]] : []);
        if (prefix) {
          expect(called).toEqual(["a.session.s1.", "a.session.s1."]);
          expect(pages.flatMap(page => page.ids)).toEqual(["a.session.s1.z-first", "a.session.s1.z-last"]);
          expect(metadata.reduce((sum, count) => sum + count, 0)).toBe(2);
        } else {
          expect(called).toEqual(Array.from({ length: 6 }, () => "page"));
          expect(metadata.reduce((sum, count) => sum + count, 0)).toBe(6);
        }
        expect(await rows.list({ kind: "session", id: "absent" })).toEqual([]);
        return pages.flatMap(page => page.rows);
      };
      expect(await read(true)).toEqual(await read(false));
    } finally { await runtime.shutdown(); await host.closeStorage(); }
  });

  it("a long owner prefix keeps ordinary list's old empty result through the full-page fallback", async () => {
    const host = createNodeHost({ storageRoot: root });
    const runtime = await openForInspection({ app: APP, host });
    try {
      const rows = createRegistryStore<Row>({ store: new ScopedStorage(host.storage, runtime.identity), kind: "memories" });
      await rows.put({ scope: S1, id: "visible-elsewhere", shape: 1, value: { title: "unrelated" }, expectedAt: 0 });
      const observe = host.storage.observations!.bind(host.storage); let pages = 0, prefixes = 0;
      host.storage.observations = kind => {
        const reader = observe(kind); if (reader === undefined) return undefined;
        expect(reader.pagePrefix).toBeTypeOf("function");
        return { ...reader, page: async input => { pages++; return reader.page(input); },
          pagePrefix: async input => { prefixes++; return reader.pagePrefix!(input); } };
      };
      expect(await rows.list({ kind: "owner", id: "long".repeat(40) })).toEqual([]);
      expect(prefixes).toBe(0); expect(pages).toBe(1);
    } finally { await runtime.shutdown(); await host.closeStorage(); }
  });

  it("each list returns ordered current rows independent of earlier mutable values", async () => {
    const host = createNodeHost({ storageRoot: root });
    const runtime = await openForInspection({ app: APP, host });
    try {
      const rows = createRegistryStore<Row>({ store: new ScopedStorage(host.storage, runtime.identity), kind: "memories" });
      for (const id of ["a", "b"]) await rows.put({ scope: S1, id, shape: 1, value: { title: `private ${id}` }, expectedAt: 0 });
      const first = await rows.observations!(S1)!.list();
      Object.assign(first[0]!.rows[0]!.value, { title: "caller-mutated plaintext" });
      const warm = await rows.observations!(S1)!.list();
      expect(warm.flatMap(page => page.rows.map(one => [one.id, one.at, one.value.title]))).toEqual([
        ["a", 1, "private a"], ["b", 1, "private b"],
      ]);
      expect(warm.reduce((sum, page) => sum + page.cost.bodyReads, 0)).toBe(2);
      // Ordinary Registry consumers still receive freshly authenticated complete rows.
      expect((await rows.list(S1)).map(one => one.value.title)).toEqual(["private a", "private b"]);
    } finally { await runtime.shutdown(); await host.closeStorage(); }
  });

  it("authenticated list decode failure wipes every delivered body, including later rows", async () => {
    const host = createNodeHost({ storageRoot: root });
    const runtime = await openForInspection({ app: APP, host });
    try {
      const rows = createRegistryStore<Row>({ store: new ScopedStorage(host.storage, runtime.identity), kind: "memories" });
      for (const id of ["a", "c"]) await rows.put({ scope: S1, id, shape: 1, value: { title: `private ${id}` }, expectedAt: 0 });
      await host.storage.commit({ kind: `${APP.appId}~memories`, id: "a.session.s1.b", expectedVersion: 0,
        metadata: { scope: "session.s1", rowId: "b", state: "active", shape: 1 }, secureBody: new TextEncoder().encode("{broken") });
      const observe = host.storage.observations!.bind(host.storage), delivered: Uint8Array[] = [];
      host.storage.observations = kind => {
        const reader = observe(kind); if (reader === undefined) return undefined;
        return { ...reader, pagePrefix: async input => {
          const page = await reader.pagePrefix!(input), source = page.observation;
          return { ...page, observation: { ...source, readSecureMany: requests => {
            const result = source.readSecureMany!(requests);
            delivered.push(...result);
            return result;
          } } };
        } };
      };
      await expect(rows.observations!(S1)!.list()).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
      expect(delivered).toHaveLength(3); expect(delivered.every(body => body.every(byte => byte === 0))).toBe(true);
      expect((await rows.get(S1, "c"))?.value.title).toBe("private c");
    } finally { await runtime.shutdown(); await host.closeStorage(); }
  });

  it("indexed prefix pages keep two Apps' same owner private and reject the other App's real cursor", async () => {
    const host = createNodeHost({ storageRoot: root });
    const runtime = await openForInspection({ app: APP, host });
    let otherRuntime: Runtime | undefined;
    try {
      otherRuntime = await openForInspection({ app: OTHER, host });
      const mine = new ScopedStorage(host.storage, runtime.identity), theirs = new ScopedStorage(host.storage, otherRuntime.identity);
      const ownRows = createRegistryStore<Row>({ store: mine, kind: "memories" });
      const otherRows = createRegistryStore<Row>({ store: theirs, kind: "memories" });
      const owner: RegistryScope = { kind: "owner", id: "user-same" }, prefix = "f.owner.user-same.";
      for (const id of ["same", "tail"]) {
        await ownRows.put({ scope: owner, id, shape: 1, value: { title: `App A private ${id}` }, expectedAt: 0 });
        await otherRows.put({ scope: owner, id, shape: 1, value: { title: `App B private ${id}` }, expectedAt: 0 });
      }
      const observe = host.storage.observations!.bind(host.storage), calls: Array<{ kind: string; prefix: string }> = [];
      host.storage.observations = kind => {
        const reader = observe(kind); if (reader === undefined) return undefined;
        expect(reader.pagePrefix).toBeTypeOf("function");
        return { ...reader, pagePrefix: async input => {
          calls.push({ kind, prefix: input.prefix });
          return reader.pagePrefix!(input);
        } };
      };
      const expected = (app: string) => ["same", "tail"].map(id => ({
        id, at: 1, shape: 1, state: "active", value: { title: `App ${app} private ${id}` },
      }));
      expect(await ownRows.list(owner)).toEqual(expected("A"));
      expect(await otherRows.list(owner)).toEqual(expected("B"));
      expect(calls).toEqual([{ kind: `${APP.appId}~memories`, prefix }, { kind: `${OTHER.appId}~memories`, prefix }]);

      const ownReader = mine.observations("memories")!, otherReader = theirs.observations("memories")!;
      const first = await ownReader.pagePrefix!({ prefix, limit: 1 });
      expect(first.cursor).toBeTypeOf("string");
      expect(first.observation.ids).toEqual([`${prefix}same`]);
      expect(first.observation.records[0]).toMatchObject({ kind: "memories", id: `${prefix}same`, metadata: { scope: "owner.user-same" } });
      // A plain cursor carries no authority: in the other App's view it only continues that App's own rows.
      const crossed = await otherReader.pagePrefix!({ prefix, limit: 1, cursor: first.cursor! });
      expect(new TextDecoder().decode(crossed.observation.readSecure(`${prefix}tail`))).toContain("App B private tail");
      expect(calls.at(-1)).toEqual({ kind: `${OTHER.appId}~memories`, prefix });
      const next = await ownReader.pagePrefix!({ prefix, limit: 1, cursor: first.cursor! });
      expect(next.observation.ids).toEqual([`${prefix}tail`]);
      expect(next.cursor).toBeUndefined();

      const before = calls.length;
      await expect(ownReader.pagePrefix!({ prefix: `${OTHER.appId}~${prefix}`, limit: 1 })).rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
      expect(calls, "the ScopedStorage view rejects the reserved App separator before Host dispatch").toHaveLength(before);
      expect(await ownRows.list(owner)).toEqual(expected("A"));
      expect(await otherRows.list(owner)).toEqual(expected("B"));
    } finally { await otherRuntime?.shutdown(); await runtime.shutdown(); await host.closeStorage(); }
  });

  it.each(["header", "ciphertext"] as const)("scoped ordinary list still rejects its target's damaged %s", async damage => {
    const host = createNodeHost({ storageRoot: root });
    const runtime = await openForInspection({ app: APP, host });
    try {
      const rows = createRegistryStore<Row>({ store: new ScopedStorage(host.storage, runtime.identity), kind: "memories" });
      await rows.put({ scope: S1, id: "target", shape: 1, value: { title: "retained" }, expectedAt: 0 });
      const db = new DatabaseSync(join(root, "records.sqlite"));
      try {
        const kind = `${APP.appId}~memories`, id = "a.session.s1.target";
        const raw = db.prepare("SELECT envelope FROM records WHERE kind=? AND id=?").get(kind, id)!.envelope as Uint8Array;
        const envelope = JSON.parse(Buffer.from(raw).toString());
        if (damage === "header") envelope.metadata.rowId = "not-the-address";
        else envelope.secure.tag = Buffer.alloc(16, 9).toString("base64");
        db.prepare("UPDATE records SET envelope=? WHERE kind=? AND id=?").run(Buffer.from(JSON.stringify(envelope)), kind, id);
      } finally { db.close(); }
      await expect(rows.list(S1)).rejects.toMatchObject({ code: damage === "header" ? "STORAGE_RECONCILE_REQUIRED" : "STORAGE_ENCRYPTION_UNAVAILABLE" });
    } finally { await runtime.shutdown(); await host.closeStorage(); }
  });

  it("one unreadable envelope is skipped and named; every other row in the kind still lists", async () => {
    const host = createNodeHost({ storageRoot: root });
    const runtime = await openForInspection({ app: APP, host });
    try {
      const rows = createRegistryStore<Row>({ store: new ScopedStorage(host.storage, runtime.identity), kind: "memories" });
      await rows.put({ scope: S1, id: "target", shape: 1, value: { title: "retained" }, expectedAt: 0 });
      await rows.put({ scope: S2, id: "broken", shape: 1, value: { title: "foreign" }, expectedAt: 0 });
      const db = new DatabaseSync(join(root, "records.sqlite"));
      try { db.prepare("UPDATE records SET envelope=? WHERE kind=? AND id=?").run(Buffer.from("{}"), `${APP.appId}~memories`, "a.session.s2.broken"); }
      finally { db.close(); }
      expect(await rows.list(S1)).toEqual([{ id: "target", at: 1, state: "active", shape: 1, value: { title: "retained" } }]);
      expect(await rows.list(S2)).toEqual([]);
      expect((await rows.scanValidated(S1, { limit: 1000 })).rows.map(row => row.id)).toEqual(["target"]);
      const page = await host.storage.list({ kind: `${APP.appId}~memories` });
      expect(page.records.map(record => record.id)).toEqual(["a.session.s1.target"]);
      expect(page.damaged).toEqual(["a.session.s2.broken"]);
      // The App-scoped view passes the same report through, without the App prefix on the kind.
      const scoped = new ScopedStorage(host.storage, runtime.identity).observations("memories")!;
      expect((await scoped.capture(["a.session.s1.target", "a.session.s2.broken"])).damaged).toEqual(["a.session.s2.broken"]);
      expect((await scoped.page({ limit: 10 })).observation.damaged).toEqual(["a.session.s2.broken"]);
      // The exact read stays loud; a write expecting version 0 replaces the bad row.
      await expect(host.storage.get({ kind: `${APP.appId}~memories`, id: "a.session.s2.broken" })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
      await expect(host.storage.commit({ kind: `${APP.appId}~memories`, id: "a.session.s2.broken", expectedVersion: 0, metadata: {} })).resolves.toMatchObject({ version: 1 });
      await runtime.shutdown(); await host.closeStorage();
    } finally { await runtime.shutdown(); await host.closeStorage(); }
  });

  it("cancellation during indexed capture opens no secure body", async () => {
    const host = createNodeHost({ storageRoot: root });
    const rt = await openForInspection({ app: APP, host });
    try {
      const rows = createRegistryStore<Row>({ store: new ScopedStorage(host.storage, rt.identity), kind: "testrows" });
      await rows.put({ scope: GLOBAL, id: "a", shape: 1, value: { title: "kept" } });
      const observe = host.storage.observations!.bind(host.storage), controller = new AbortController();
      let opened = 0;
      host.storage.observations = kind => {
        const reader = observe(kind)!;
        return { ...reader, capture: async ids => {
          const observed = await reader.capture(ids);
          controller.abort();
          return { ...observed,
            readSecure(id) { opened++; return observed.readSecure(id); },
            readSecureMany(keys) { opened += keys.length; return observed.readSecureMany!(keys); },
          };
        } };
      };
      await expect(rows.read(GLOBAL, "a", { signal: controller.signal })).rejects.toMatchObject({ code: "CANCELLED" });
      expect(opened).toBe(0);
    } finally { await rt.shutdown(); }
  });

  it("checks damaged identities again even on an otherwise empty final page", async () => {
    const { runtime, rows } = await ready();
    try {
      await rows.put({ scope: GLOBAL, id: "unreadable", shape: 1, value: { title: "kept" } });
      const db = new DatabaseSync(join(root, "records.sqlite")), kind = APP.appId + "~testrows";
      try {
        db.prepare("UPDATE records SET envelope=? WHERE kind=?").run(Buffer.from("{}"), kind);
        await expect(rows.scanIdentities({ limit: 2, inspect: async identity => {
          expect(identity.valid).toBe(false);
          db.prepare("UPDATE records SET id=? WHERE kind=?").run("global.another.v1", kind);
        } })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      } finally { db.close(); }
    } finally { await runtime.shutdown(); }
  });

  it("scans current metadata identities without opening secure content, including cleared and malformed rows", async () => {
    const { runtime, rows, host } = await ready();
    await rows.put({ scope: S1, id: "a", shape: 2, value: { title: "kept" } });
    await rows.put({ scope: S2, id: "b", shape: 2, value: { title: "cleared" } });
    await rows.purge(S2, "b", { retainIdentity: true });
    await hostRows(runtime).commit({ kind: "testrows", id: "broken", expectedVersion: 0,
      metadata: {}, secureBody: new TextEncoder().encode("private") });
    const secure = host.storage.readSecure.bind(host.storage); let bodyReads = 0;
    host.storage.readSecure = async (request) => { bodyReads += 1; return secure(request); };
    const all: Awaited<ReturnType<typeof rows.scanIdentities>>["records"][number][] = [];
    let cursor: string | undefined;
    do {
      const page = await rows.scanIdentities({ limit: 1, ...(cursor === undefined ? {} : { cursor }) });
      all.push(...page.records); cursor = page.cursor;
    } while (cursor !== undefined);
    expect(all).toEqual([{ valid: true, cleared: false, scope: "session.s1", id: "a", shape: 2, at: 1, state: "active", tombstoned: false }, { valid: true, cleared: true }, { valid: false }]);
    expect(bodyReads).toBe(0);
    await runtime.shutdown();
  });

  it("单条身份区分缺失与保留墓碑，不读取正文或枚举", async () => {
    const { runtime, rows, host } = await ready();
    try {
      expect(await rows.identity(S1, "identity")).toBeUndefined();
      const written = await rows.put({ scope: S1, id: "identity", shape: 1, value: { title: "Private body" }, expectedAt: 0 });
      let bodyReads = 0, enumerations = 0;
      const read = host.storage.readSecure.bind(host.storage), list = host.storage.list.bind(host.storage);
      host.storage.readSecure = async (request) => { bodyReads += 1; return read(request); };
      host.storage.list = async (request) => { enumerations += 1; return list(request); };
      expect(await rows.identity(S1, "identity")).toEqual({ at: written.at, tombstoned: false });
      expect(await rows.identity(S2, "identity")).toBeUndefined();
      await rows.purge(S1, "identity", { expectedAt: written.at, retainIdentity: true });
      expect(await rows.identity(S1, "identity")).toEqual({ at: written.at + 1, tombstoned: true });
      expect(await rows.get(S1, "identity")).toBeUndefined();
      expect([bodyReads, enumerations]).toEqual([0, 0]);
    } finally { await runtime.shutdown(); }
  });

  it("reports measured single-row reads and stops before decryption on cancellation", async () => {
    const { rows, host } = await ready();
    await rows.put({ scope: S1, id: "measured", shape: 1, value: { title: "Measured" } });
    const get = host.storage.get.bind(host.storage), secure = host.storage.readSecure.bind(host.storage);
    let metadataReads = 0, bodyReads = 0;
    host.storage.get = async (request) => { metadataReads += 1; return get(request); };
    host.storage.readSecure = async (request) => { bodyReads += 1; return secure(request); };
    const present = await rows.read(S1, "measured");
    expect(present.row?.value.title).toBe("Measured");
    expect(present.cost).toEqual({ metadataReads, bodyReads });
    expect(bodyReads).toBe(1);
    metadataReads = 0; bodyReads = 0;
    const missing = await rows.read(S2, "measured");
    expect(missing.row).toBeUndefined();
    expect(missing.cost).toEqual({ metadataReads, bodyReads });
    expect(bodyReads).toBe(0);
    const controller = new AbortController();
    metadataReads = 0; bodyReads = 0;
    host.storage.get = async (request) => { const row = await get(request); metadataReads += 1; controller.abort(); return row; };
    await expect(rows.read(S1, "measured", { signal: controller.signal })).rejects.toMatchObject({ code: "CANCELLED" });
    expect(metadataReads).toBe(1);
    expect(bodyReads).toBe(0);
  });

  it.each(["scan", "scanValidated"] as const)("%s consumes foreign headers without decrypting them and continues through empty scoped pages", async scan => {
    const { rows, host, runtime } = await ready();
    await rows.put({ scope: S1, id: "a", shape: 1, value: { title: "foreign" } });
    await rows.put({ scope: S2, id: "b", shape: 1, value: { title: "wanted" } });
    const first = await rows[scan](S2, { limit: 1 });
    expect(first.rows).toEqual([]);
    expect(first.scanned).toBe(1);
    expect(first.exhausted).toBe(false);
    expect(first.cost.bodyReads).toBe(0);
    expect(first.cost.metadataReads).toBe(1);
    expect(first.cost.directoryEntries).toBe(0);
    const second = await rows[scan](S2, { limit: 1, cursor: first.cursor! });
    expect(second.rows.map((row) => row.value.title)).toEqual(["wanted"]);
    expect(second.cost.bodyReads).toBe(1);
    expect(second.cost.metadataReads).toBe(3);
    expect(second.exhausted).toBe(true);
    expect(second.cost.directoryTraversal).toBe("bounded");
    void host; void runtime;
  });

  it.each(["scan", "scanValidated"] as const)("%s stops subsequent metadata and body reads when cancelled during decryption", async scan => {
    const { rows, host } = await ready();
    for (const id of ["a", "b"]) await rows.put({ scope: S1, id, shape: 1, value: { title: id } });
    const controller = new AbortController();
    const read = host.storage.readSecure.bind(host.storage);
    let reads = 0;
    host.storage.readSecure = async (input) => { reads += 1; const value = await read(input); controller.abort(); return value; };
    await expect(rows[scan](S1, { limit: 2, signal: controller.signal })).rejects.toMatchObject({ code: "CANCELLED" });
    expect(reads).toBe(1);
    expect((await rows.get(S1, "b"))?.value.title).toBe("b");
  });

  it("validated scanning rechecks a current header damaged after the Host page was read", async () => {
    const { rows, runtime, host } = await ready();
    await rows.put({ scope: S1, id: "changing", shape: 1, value: { title: "Retained" } });
    const key = { kind: "testrows", id: "a.session.s1.changing" }, record = (await hostRows(runtime).get(key))!;
    const body = await hostRows(runtime).readSecure(key), { scope: _scope, ...damaged } = record.metadata;
    const list = host.storage.list.bind(host.storage), read = host.storage.readSecure.bind(host.storage);
    let reads = 0;
    host.storage.readSecure = async request => { reads++; return read(request); };
    host.storage.list = async request => {
      const page = await list(request);
      await hostRows(runtime).commit({ ...key, expectedVersion: record.version, metadata: damaged, secureBody: body });
      host.storage.list = list;
      return page;
    };
    await expect(rows.scanValidated(S1, { limit: 1 })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    expect(reads).toBe(0);
    expect((await rows.scan(S1, { limit: 1 })).rows).toEqual([]);
    expect(new TextDecoder().decode(await hostRows(runtime).readSecure(key))).toContain("Retained");
    await runtime.shutdown();
  });

  it("keeps dotted foreign scope and dotted id independent without reading a foreign body", async () => {
    const { rows, runtime, host } = await ready(), foreign = { kind: "session" as const, id: "s1.branch" };
    await rows.put({ scope: foreign, id: "foreign", shape: 1, value: { title: "Keep foreign" } });
    const read = host.storage.readSecure.bind(host.storage); let reads = 0;
    host.storage.readSecure = async request => { reads++; return read(request); };
    expect((await rows.scan(S1, { limit: 1 })).rows).toEqual([]);
    expect((await rows.scanValidated(S1, { limit: 1 })).rows).toEqual([]);
    expect(reads).toBe(0);
    await rows.put({ scope: S1, id: "branch.foreign", shape: 1, value: { title: "Local" } });
    expect((await rows.get(S1, "branch.foreign"))?.value.title).toBe("Local");
    expect((await rows.get(foreign, "foreign"))?.value.title).toBe("Keep foreign");
    await runtime.shutdown();
  });

  it("validated scanning skips an actually cleared tombstone but refuses missing clearance evidence", async () => {
    const { rows, runtime, host } = await ready();
    await rows.put({ scope: S1, id: "cleared", shape: 1, value: { title: "Cleared" } });
    await rows.purge(S1, "cleared", { retainIdentity: true });
    expect((await rows.scanValidated(S1, { limit: 1 })).rows).toEqual([]);
    const list = host.storage.list.bind(host.storage);
    host.storage.list = async request => {
      const page = await list(request);
      // Faulty Host capability evidence; an absent field is not false.
      return { ...page, records: page.records.map(record => ({ ...record, hasSecureBody: undefined as unknown as boolean })) };
    };
    await expect(rows.scanValidated(S1, { limit: 1 })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    await runtime.shutdown();
  });

  it("scan does not invent directory or metadata costs for a Host which does not report them", async () => {
    const { rows, host } = await ready();
    await rows.put({ scope: S1, id: "a", shape: 1, value: { title: "wanted" } });
    const list = host.storage.list.bind(host.storage);
    host.storage.list = async (input) => { const { cost: _unknown, ...page } = await list(input); return page; };
    const page = await rows.scan(S1, { limit: 2 });
    expect(page.rows).toHaveLength(1);
    expect(page.scanned).toBe(2);
    expect(page.cost).toEqual({ directoryEntries: "unknown", directoryEnumerations: "unknown", directoryTraversal: "unknown", metadataReads: "unknown", bodyReads: 1 });
  });

  it("**换一个 Runtime 指向同一存储根,内容还在而且一致**", async () => {
    const first = await ready();
    await first.rows.put({
      scope: GLOBAL,
      id: "ship-it",
      shape: 1,
      value: { title: "把它发出去" },
    });
    await first.runtime.shutdown();

    const second = await ready();
    try {
      const back = await second.rows.get(GLOBAL, "ship-it");
      expect(back?.value.title).toBe("把它发出去");
      expect(back?.state).toBe("active");
    } finally {
      await second.runtime.shutdown();
    }
  });

  it("**换一个握手主人,前一个的登记看起来像不存在**", async () => {
    // 报「不许」会泄漏邻域里到底有没有这一条。
    const mine = await ready();
    await mine.rows.put({ scope: GLOBAL, id: "secret", shape: 1, value: { title: "我的" } });
    await mine.runtime.shutdown();

    const theirs = await ready(OTHER);
    try {
      expect(await theirs.rows.get(GLOBAL, "secret")).toBeUndefined();
      expect(await theirs.rows.list(GLOBAL)).toEqual([]);
    } finally {
      await theirs.runtime.shutdown();
    }
  });

  it("**作用域之间互不串**", async () => {
    const { runtime, rows } = await ready();
    try {
      await rows.put({ scope: S1, id: "a", shape: 1, value: { title: "会话一的" } });
      await rows.put({ scope: S2, id: "a", shape: 1, value: { title: "会话二的" } });
      await rows.put({ scope: GLOBAL, id: "a", shape: 1, value: { title: "全局的" } });

      // 同一个 id 在三个作用域里各是各的——不带作用域的话它们会互相覆盖。
      expect((await rows.get(S1, "a"))?.value.title).toBe("会话一的");
      expect((await rows.get(S2, "a"))?.value.title).toBe("会话二的");
      expect((await rows.get(GLOBAL, "a"))?.value.title).toBe("全局的");
      expect(await rows.list(S1)).toHaveLength(1);
    } finally {
      await runtime.shutdown();
    }
  });

  it("停用身份不能覆写，新定义另选 id", async () => {
    const { runtime, rows } = await ready();
    try {
      await rows.put({ scope: GLOBAL, id: "x", shape: 1, value: { title: "旧的" } });
      await rows.retire(GLOBAL, "x");
      expect(
        (
          await failure(() =>
            rows.put({ scope: GLOBAL, id: "x", shape: 1, value: { title: "冒充新的" } }),
          )
        ).code,
      ).toBe("REGISTRY_VERSION_RETIRED");
      await rows.put({ scope: GLOBAL, id: "new", shape: 1, value: { title: "真新的" } });
      expect((await rows.get(GLOBAL, "new"))?.value.title).toBe("真新的");
      expect((await rows.get(GLOBAL, "x"))?.value.title).toBe("旧的");
    } finally {
      await runtime.shutdown();
    }
  });

  it("**停用不是删除**：冻住它的那一次仍然读得到", async () => {
    const { runtime, rows } = await ready();
    try {
      await rows.put({ scope: GLOBAL, id: "x", shape: 1, value: { title: "还在" } });
      await rows.retire(GLOBAL, "x");
      const held = await rows.get(GLOBAL, "x");
      expect(held?.state).toBe("retired");
      // 正文没被抹掉——一次 Run 冻的就是这一版。
      expect(held?.value.title).toBe("还在");
    } finally {
      await runtime.shutdown();
    }
  });

  it("**真删按密钥作废,之后取不到**", async () => {
    const { runtime, rows } = await ready();
    try {
      await rows.put({ scope: GLOBAL, id: "x", shape: 1, value: { title: "要没了" } });
      await rows.purge(GLOBAL, "x");
      expect(await rows.get(GLOBAL, "x")).toBeUndefined();
      // 墓碑的也不进列表。
      expect(await rows.list(GLOBAL)).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("**墓碑了但还没物理清掉的,也不列**", async () => {
    /*
     * 清除是「先墓碑，再按密钥作废」两步。做到一半（墓碑成功、作废
     * 失败）会留下一条**正文已经读不出来**的记录——按 metadata 里的
     * state 判的话它照样被列出来，而它的内容已经没了。
     */
    const host = createNodeHost({ storageRoot: root });
    const runtime = await openForInspection({ app: APP, host });
    try {
      const scoped = new ScopedStorage(host.storage, runtime.identity);
      const rows = createRegistryStore<Row>({ store: scoped, kind: "testrows" });
      await rows.put({ scope: GLOBAL, id: "x", shape: 1, value: { title: "要没了" } });
      // 只走第一步：立墓碑，不做按密钥作废。
      const held = await scoped.get({ kind: "testrows", id: "global.x" });
      await scoped.remove({ kind: "testrows", id: "global.x", expectedVersion: held!.version });

      expect(await rows.list(GLOBAL)).toEqual([]);
      expect(await rows.get(GLOBAL, "x")).toBeUndefined();
    } finally {
      await runtime.shutdown();
    }
  });

  it("**清理过的行点名墓碑那一版就能按原身份重建**；没点名的迟到写仍被墓碑挡住", async () => {
    const host = createNodeHost({ storageRoot: root });
    const runtime = await openForInspection({ app: APP, host });
    try {
      const scoped = new ScopedStorage(host.storage, runtime.identity);
      const rows = createRegistryStore<Row>({ store: scoped, kind: "testrows" });
      await rows.put({ scope: GLOBAL, id: "x", shape: 1, value: { title: "旧的" } });
      await rows.purge(GLOBAL, "x", { retainIdentity: true });
      expect(await rows.get(GLOBAL, "x")).toBeUndefined();

      await expect(rows.put({ scope: GLOBAL, id: "x", shape: 1, value: { title: "迟到" } }))
        .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      await expect(rows.put({ scope: GLOBAL, id: "x", shape: 1, value: { title: "迟到" }, expectedAt: 0 }))
        .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      const cleared = await rows.identity(GLOBAL, "x");
      expect(cleared?.tombstoned).toBe(true);
      await rows.put({ scope: GLOBAL, id: "x", shape: 1, value: { title: "新的" }, expectedAt: cleared!.at });
      expect((await rows.get(GLOBAL, "x"))?.value).toEqual({ title: "新的" });
      expect((await rows.list(GLOBAL)).map((one) => one.value.title)).toEqual(["新的"]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("**形状升级一步一步走,每步有回执**", async () => {
    const { runtime, rows } = await ready();
    try {
      await rows.put({ scope: GLOBAL, id: "x", shape: 1, value: { title: "一" } });
      const receipt = await rows.migrate({
        scope: GLOBAL,
        to: 3,
        step: (from, value) => ({ title: `${value.title}→${from + 1}` }),
      });
      // 一次跨两版，但走的是两步——出了错说得清停在哪儿。
      expect(receipt.steps).toEqual([2, 3]);
      expect(receipt.migrated).toBe(1);
      const back = await rows.get(GLOBAL, "x");
      expect(back?.value.title).toBe("一→2→3");
      expect(back?.shape).toBe(3);
      // 再升一次是空操作：已经在目标形状上了。
      expect((await rows.migrate({ scope: GLOBAL, to: 3, step: (_f, v) => v })).migrated).toBe(0);
    } finally {
      await runtime.shutdown();
    }
  });

  it("**比这个构建还新的行不当新行改**", async () => {
    // 拿这一版代码的假设去写一份按更新假设存下来的数据，两边都读不对。
    const { runtime, rows } = await ready();
    try {
      await rows.put({ scope: GLOBAL, id: "x", shape: 9, value: { title: "来自未来" } });
      expect(
        (await failure(() => rows.migrate({ scope: GLOBAL, to: 3, step: (_f, v) => v }))).code,
      ).toBe("REGISTRY_SHAPE_AHEAD");
      // 一个字都没改。
      expect((await rows.get(GLOBAL, "x"))?.value.title).toBe("来自未来");
    } finally {
      await runtime.shutdown();
    }
  });

  it.each(["commitBatch", "remove", "purge"] as const)("等待 App 的 %s 检查时撤权，最后一次检查挡住对应写入", async operation => {
    const { runtime, rows, host } = await ready();
    try {
      const row = { scope: GLOBAL, id: "pending", shape: 1, value: { title: "kept" } };
      const initial = await rows.put(row);
      let allowed = true;
      const calls: string[] = [];
      const scoped = new ScopedStorage(host.storage, runtime.identity, {
        async beforeWrite(ctx) {
          calls.push(ctx.operation);
          if (ctx.operation === operation) allowed = false;
        },
      });
      const store = createRegistryStore<Row>({ store: scoped, kind: "testrows" });
      const beforeCommit = async () => () => {
        if (!allowed) throw createPrologueError("MEMORY_SCOPE_DENIED", "Revoked.");
      };
      const pending = operation === "commitBatch" ? store.putBatch([
        { ...row, expectedAt: initial.at, value: { title: "changed" } },
        { ...row, id: "other", expectedAt: 0 },
      ], { beforeCommit }) : store.purge(GLOBAL, row.id, { expectedAt: initial.at, beforeCommit });
      await expect(pending).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(calls).toEqual(operation === "purge" ? ["remove", "purge"] : [operation]);
      if (operation === "purge") {
        // 撤权发生在墓碑提交之后，仍保留墓碑身份，拒绝后面的物理清除。
        expect(await rows.identity(GLOBAL, row.id)).toMatchObject({ tombstoned: true, at: initial.at + 1 });
      } else {
        expect(await rows.get(GLOBAL, row.id)).toMatchObject({ value: row.value, at: initial.at });
      }
      expect(await rows.get(GLOBAL, "other")).toBeUndefined();
    } finally {
      await runtime.shutdown();
      await host.closeStorage();
    }
  });

  it("异步准备后重新检查授权，拒绝不改变真实持久记录", async () => {
    const { runtime, rows, host } = await ready();
    const seeded = await rows.put({ scope: GLOBAL, id: "gated", shape: 1, value: { title: "保留" } });
    const scoped = new ScopedStorage(host.storage, runtime.identity);
    const originalGet = scoped.get.bind(scoped);
    let arrived!: () => void;
    let release!: () => void;
    const prepared = new Promise<void>((resolve) => { arrived = resolve; });
    const barrier = new Promise<void>((resolve) => { release = resolve; });
    scoped.get = async (query) => {
      const record = await originalGet(query);
      arrived();
      await barrier;
      return record;
    };
    const gated = createRegistryStore<Row>({ store: scoped, kind: "testrows" });
    let allowed = true;
    const beforeCommit = async () => {
      if (!allowed) throw createPrologueError("MEMORY_NOT_ACCEPTED", "The caller grant was revoked.");
    };
    const pending = failure(() => gated.put({ scope: GLOBAL, id: "gated", shape: 1,
      value: { title: "不应写入" }, expectedAt: seeded.at, beforeCommit }));
    try {
      await prepared;
      allowed = false;
      release();
      expect((await pending).code).toBe("MEMORY_NOT_ACCEPTED");
      expect(await rows.get(GLOBAL, "gated")).toMatchObject({ at: seeded.at, value: { title: "保留" } });
      await expect(rows.purge(GLOBAL, "gated", { expectedAt: seeded.at, beforeCommit })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      expect(await rows.get(GLOBAL, "gated")).toMatchObject({ at: seeded.at, value: { title: "保留" } });
      const controller = new AbortController();
      await expect(rows.put({ scope: GLOBAL, id: "gated", shape: 1,
        value: { title: "不应写入" }, expectedAt: seeded.at, signal: controller.signal,
        beforeCommit: async () => { controller.abort(); },
      })).rejects.toMatchObject({ code: "CANCELLED" });
      expect(await rows.get(GLOBAL, "gated")).toMatchObject({ at: seeded.at, value: { title: "保留" } });
    } finally {
      release();
      await runtime.shutdown();
    }
    const reopened = await ready();
    try {
      expect(await reopened.rows.get(GLOBAL, "gated")).toMatchObject({ at: seeded.at, value: { title: "保留" } });
    } finally { await reopened.runtime.shutdown(); }
  });

  it("写回执带得出「落在哪一版记录上」", async () => {
    // 崩溃之后要问得出「落没落盘」，靠的就是它。
    const { runtime, rows } = await ready();
    try {
      const one = await rows.put({ scope: GLOBAL, id: "x", shape: 1, value: { title: "a" } });
      const two = await rows.put({ scope: GLOBAL, id: "x", shape: 1, value: { title: "b" } });
      expect(one.at).toBeGreaterThan(0);
      expect(two.at).toBeGreaterThan(one.at);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("任务图跨进程还在", () => {
  const PLAN: { readonly nodes: readonly NodeProposal[] } = {
    nodes: [
      { id: "read", title: "读那三个文件", dependsOn: [], onFailure: "fail-dependents" as const },
      { id: "fix", title: "改", dependsOn: ["read"], onFailure: "fail-dependents" as const },
    ],
  };

  it("**重启之后图还在,跑到一半的进度也还在**", async () => {
    /*
     * 一张任务图上跑到第三步崩了，重启之后从第一步再来一遍——重来的
     * 那两步是**已经做过的副作用**，不是白跑。这一条守的就是它。
     */
    const first = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: root }) });
    const board = await boardOf(first.boards, PLAN);
    const moved = await first.boards.transition({
      ref: board.ref,
      expectedVersion: board.version,
      nodeId: "read",
      to: "running",
    });
    await first.boards.transition({
      ref: moved.ref,
      expectedVersion: moved.version,
      nodeId: "read",
      to: "succeeded",
    });
    await first.shutdown();

    const second = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: root }) });
    try {
      const back = second.boards.get(board.ref);
      expect(back.nodes.map((one) => one.id)).toEqual(["read", "fix"]);
      // **做完的那一步没有回到「还没做」。**
      expect(back.nodes.find((one) => one.id === "read")?.state).toBe("succeeded");
      // 依赖满足了,所以它**回来就是可调度的**——派生状态跟着一起回来了。
      expect(back.nodes.find((one) => one.id === "fix")?.state).toBe("ready");
      // 依赖也一起回来了：`fix` 仍然等着 `read`。
      expect(back.nodes.find((one) => one.id === "fix")?.dependsOn).toEqual(["read"]);
    } finally {
      await second.shutdown();
    }
  }, 30_000);

  it("**只进了图、一步还没跑,重启后图也在**", async () => {
    /*
     * 「排好了但还没开工」是这张图**最脆的一刻**：这时候崩了，重启后
     * 什么都不剩，人得把刚才那一版计划重新排一遍。
     */
    const first = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: root }) });
    const board = await boardOf(first.boards, PLAN);
    await first.shutdown();

    const second = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: root }) });
    try {
      expect(second.boards.get(board.ref).nodes.map((one) => one.id)).toEqual(["read", "fix"]);
    } finally {
      await second.shutdown();
    }
  }, 30_000);

  it("**版本一起回来**：旧的对不上,当前的接得上", async () => {
    // 版本要是从 0 重新数，一份过期的引用会在重启后突然又「对得上」。
    const first = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: root }) });
    const board = await boardOf(first.boards, PLAN);
    const moved = await first.boards.transition({
      ref: board.ref,
      expectedVersion: board.version,
      nodeId: "read",
      to: "running",
    });
    expect(moved.version).not.toBe(board.version);
    await first.shutdown();

    const second = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: root }) });
    try {
      const stale = await failure(() =>
        second.boards.transition({
          ref: board.ref,
          expectedVersion: board.version,
          nodeId: "fix",
          to: "running",
        }),
      );
      expect(stale.code).toBe("TASKBOARD_CONFLICT");
      // 而**当时那一版接得上**——不是「重启之后谁都改不动」。
      expect(second.boards.get(board.ref).version).toBe(moved.version);
      const next = await second.boards.transition({
        ref: board.ref,
        expectedVersion: moved.version,
        nodeId: "read",
        to: "succeeded",
      });
      expect(next.nodes.find((one) => one.id === "read")?.state).toBe("succeeded");
    } finally {
      await second.shutdown();
    }
  }, 30_000);

  it("**改十几次之后重启,读回来的是最新那一版**", async () => {
    /*
     * 这一条钉住的是一个真出过的 bug。
     *
     * 图的 `version` 是 CAS 计数，每改一个节点加一。原先它被当成存储
     * 那一层的「版本」递了下去——而那一层的版本是**形状指纹**：一个
     * id 的每个版本是一条独立记录。于是一张十二个节点的图跑完会在盘上
     * 留二十五条，而 `list` 是按记录 id **字典序**回来的：
     * `v1, v10, v11 … v2, v20 … v9`。读回来时后写覆盖前写，最后落定的
     * 是 `v9`——**一张跑完的图重启之后显示只做了三分之一，而调度器会
     * 把那八个已经跑过的节点再派一遍**。
     *
     * 用十二个节点是因为**九以下看不出来**：单个数字的字典序恰好等于
     * 数值序，原来那条两节点的用例就是这么一路绿着的。
     */
    const nodes = Array.from({ length: 12 }, (_, at) => ({
      id: `n${at}`,
      title: `n${at}`,
      dependsOn: [],
      onFailure: "fail-dependents" as const,
    }));
    const first = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: root }) });
    let board = await boardOf(first.boards, { nodes });
    for (const node of nodes) {
      board = await first.boards.transition({
        ref: board.ref,
        expectedVersion: board.version,
        nodeId: node.id,
        to: "running",
      });
      board = await first.boards.transition({
        ref: board.ref,
        expectedVersion: board.version,
        nodeId: node.id,
        to: "succeeded",
      });
    }
    await first.shutdown();

    const second = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: root }) });
    try {
      const back = second.boards.get(board.ref);
      // **十二个节点全都还是「做完了」。**
      expect(back.nodes.filter((one) => one.state === "succeeded")).toHaveLength(12);
      // 版本号也是最新那一个——旧版本号不该在重启之后又对得上。
      expect(back.version).toBe(board.version);
    } finally {
      await second.shutdown();
    }
  }, 30_000);

  it("**一张图在盘上是板头一行加每格一行**，改多少次都不多留；删掉的板一行不留（T5）", async () => {
    /*
     * 每改一次多留一行的话，一张两百节点的图会在盘上留下四百多条
     * 记录——而没人指得着旧的那些，它们只会越积越多。
     */
    const host = createNodeHost({ storageRoot: root });
    const runtime = await openForInspection({ app: APP, host });
    try {
      let board = await boardOf(runtime.boards, PLAN);
      for (const [nodeId, to] of [
        ["read", "running"],
        ["read", "succeeded"],
        ["fix", "running"],
      ] as const) {
        board = await runtime.boards.transition({
          ref: board.ref,
          expectedVersion: board.version,
          nodeId,
          to,
        });
      }
      const rows = createRegistryStore<{ readonly kind: string }>({
        store: new ScopedStorage(host.storage, runtime.identity),
        kind: "taskboards",
      });
      expect((await rows.list({ kind: "global" })).map((row) => row.value.kind).sort()).toEqual(["board", "cell", "cell"]);
      board = await runtime.boards.cancelBoard({ ref: board.ref, expectedVersion: board.version });
      await runtime.boards.remove(board.ref);
      expect(await rows.list({ kind: "global" })).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);

  it("**换一个握手主人看不见前一个的图**", async () => {
    const mine = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: root }) });
    const board = await boardOf(mine.boards, PLAN);
    await mine.shutdown();

    const theirs = await openForInspection({ app: OTHER, host: createNodeHost({ storageRoot: root }) });
    try {
      expect(() => theirs.boards.get(board.ref)).toThrow();
    } finally {
      await theirs.shutdown();
    }
  }, 30_000);
});

describe("Run 跑到一半改登记表,不影响这一次", () => {
  it("**这一次读到的还是它开始时那一版**", async () => {
    /*
     * 一次 Run 冻的是「这个 id 的这一版」。中途发一版新的、把旧的停用，
     * 都不该让正在跑的这一次**换一套定义继续**——那等于半程换脚本。
     */
    const { runtime, rows } = await ready();
    try {
      await rows.put({ scope: GLOBAL, id: "recipe", shape: 1, value: { title: "旧" } });
      // Run 开始：冻住 v1。
      const frozen = await rows.get(GLOBAL, "recipe");

      // 跑到一半，有人发了新的一版，还把旧的停用了。
      await rows.put({ scope: GLOBAL, id: "recipe-new", shape: 1, value: { title: "新" } });
      await rows.retire(GLOBAL, "recipe");

      // **冻住的那一份没变**：正文还在，还是开始时那一版。
      expect(frozen?.value.title).toBe("旧");
      const again = await rows.get(GLOBAL, "recipe");
      expect(again?.value.title).toBe("旧");
      // 停用改的是「还能不能再拿来用」，不是「这一次读不读得到」。
      expect(again?.state).toBe("retired");
      expect((await rows.get(GLOBAL, "recipe-new"))?.value.title).toBe("新");
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);

  it("**下一次才看得见新的那一版**", async () => {
    const { runtime, rows } = await ready();
    try {
      await rows.put({ scope: GLOBAL, id: "recipe", shape: 1, value: { title: "旧" } });
      await rows.put({ scope: GLOBAL, id: "recipe-new", shape: 1, value: { title: "新" } });
      await rows.retire(GLOBAL, "recipe");
      const usable = (await rows.list(GLOBAL)).filter((one) => one.state === "active");
      expect(usable.map((one) => one.value.title)).toEqual(["新"]);
    } finally {
      await runtime.shutdown();
    }
  }, 30_000);
});


describe("登记形状与一致读取屏障", () => {
  it("较新 shape 不能由旧 writer 降版覆盖", async () => {
    const { runtime, rows } = await ready();
    try {
      const original = await rows.put({ scope: GLOBAL, id: "ahead", shape: 7, value: { title: "future" }, expectedAt: 0 });
      await expect(rows.put({ scope: GLOBAL, id: "ahead", shape: 6, value: { title: "old writer" }, expectedAt: original.at }))
        .rejects.toMatchObject({ code: "REGISTRY_SHAPE_AHEAD" });
      expect(await rows.get(GLOBAL, "ahead")).toMatchObject({ shape: 7, at: original.at, value: { title: "future" } });
    } finally { await runtime.shutdown(); }
  });

  it("读索引和正文之间有另一 Host 提交时失败，不拼接两个版本", async () => {
    const first = await ready();
    const second = await ready();
    try {
      await first.rows.put({ scope: GLOBAL, id: "changing", shape: 1, value: { title: "before" }, expectedAt: 0 });
      const read = first.host.storage.readSecure.bind(first.host.storage);
      let change = true;
      first.host.storage.readSecure = async (request) => {
        if (change && request.kind.endsWith("~testrows")) {
          change = false;
          await second.rows.put({ scope: GLOBAL, id: "changing", shape: 2, value: { title: "after" }, expectedAt: 1 });
        }
        return read(request);
      };
      await expect(first.rows.get(GLOBAL, "changing")).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      expect(await first.rows.get(GLOBAL, "changing")).toMatchObject({ shape: 2, at: 2, value: { title: "after" } });
    } finally { await first.runtime.shutdown(); await second.runtime.shutdown(); }
  });

  it("迁移读取后另一写主人更新，迁移保留原 at 而不能覆盖对方的新内容", async () => {
    const first = await ready();
    const second = await ready();
    try {
      await first.rows.put({ scope: GLOBAL, id: "migrating", shape: 1, value: { title: "original" }, expectedAt: 0 });
      let afterStep = false;
      const get = first.host.storage.get.bind(first.host.storage);
      first.host.storage.get = async (request) => {
        if (afterStep && request.kind.endsWith("~testrows")) {
          afterStep = false;
          await second.rows.put({ scope: GLOBAL, id: "migrating", shape: 2, value: { title: "human edit" }, expectedAt: 1 });
        }
        return get(request);
      };
      await expect(first.rows.migrate({ scope: GLOBAL, to: 2, step: () => { afterStep = true; return { title: "stale migration" }; } }))
        .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      expect(await second.rows.get(GLOBAL, "migrating")).toMatchObject({ shape: 2, at: 2, value: { title: "human edit" } });
    } finally { await first.runtime.shutdown(); await second.runtime.shutdown(); }
  });
});

it.each(["remove", "update", "key", "metadata"])("isolates registry recovery under %s", async mode => {
  const { rows, host, runtime } = await ready();
  const foreign = { kind: "session" as const, id: "s1.branch" };
  try {
    for (const id of ["branch.a", "branch.b"]) await rows.put({ scope: S1, id, shape: 1, value: { title: id } });
    await rows.put({ scope: foreign, id: "a", shape: 1, value: { title: "alien" } });
    const list = host.storage.list.bind(host.storage);
    const refs = (await list({ kind: APP.appId + "~testrows" })).records;
    const first = refs.find(row => row.metadata.rowId === "branch.a")!;
    const other = refs.find(row => row.metadata.rowId === "a")!;
    if (mode === "metadata") {
      host.storage.list = async req => {
        const page = await list(req);
        return { ...page, records: page.records.filter(row => row.id !== first.id && row.id !== other.id), damaged: [first.id, other.id] };
      };
    }
    let count = 0;
    const read = host.storage.readSecure.bind(host.storage);
    host.storage.readSecure = async request => {
      if (request.id === first.id) {
        if (mode === "key") throw createPrologueError("STORAGE_ENCRYPTION_UNAVAILABLE", "temporary key access failure");
        if (++count === 1) {
          if (mode === "remove") await host.storage.remove({ ...request, expectedVersion: 1 });
          if (mode === "update") await host.storage.commit({ ...request, expectedVersion: 1, metadata: first.metadata,
            secureBody: new TextEncoder().encode(JSON.stringify({ title: "new" })) });
        }
      }
      return read(request);
    };
    const flagged: unknown[] = [];
    const recovery = rows.list(S1, { onUnreadable(id) { flagged.push(id); } });
    if (mode === "key" || mode === "update") {
      await expect(recovery).rejects.toMatchObject({ code: mode === "key" ? "STORAGE_ENCRYPTION_UNAVAILABLE" : "STORAGE_CONFLICT" });
    } else {
      expect((await recovery).map(row => row.id)).toEqual(["branch.b"]);
    }
    expect(flagged).toEqual(mode === "metadata" ? ["branch.a"] : []);
  } finally { await runtime.shutdown(); await host.closeStorage(); }
});
