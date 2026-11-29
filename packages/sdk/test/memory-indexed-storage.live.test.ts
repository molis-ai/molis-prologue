import { DatabaseSync } from "node:sqlite";
import fs, { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRuntime, createMemoryStore, createRegistryStore, type StoredMemory,
  type Runtime, type MemoryAuthority, type MemoryAuthorizationRequest, type MemoryEntry } from "../src/index.js";
import { ScopedStorage, type RegistryObservation } from "../src/runtime/core/index.js";
import { createNodeHost, openNodeRecoveryInspection, openNodeRecoveryMaintenance } from "../src/node.js";
import { storeSnapshot } from "./support/node-host.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "indexed.memory", appVersion: "1.0.0" };
const OWNER = { scope: "user" as const, owner: "alice" };
const FOREIGN = { scope: "user" as const, owner: "other" };
const runtimes = new Set<Runtime>();
afterEach(async () => { vi.restoreAllMocks(); syncBuiltinESMExports(); for (const runtime of runtimes) await runtime.shutdown(); runtimes.clear(); });
async function setup(observationCache?: { readonly maxEntries: number; readonly maxBytes: number }) {
  const root = mkdtempSync(join(tmpdir(), "prologue-indexed-memory-synthetic-"));
  const fixture = memoryFixture(APP.appId, [OWNER, FOREIGN], ["save", "read", "manage-read", "delete", "propose", "accept"]);
  const control = { grant: async (_requests: readonly MemoryAuthorizationRequest[]) => true,
    current: (_requests: readonly MemoryAuthorizationRequest[]): void => {},
    purge: async () => true };
  const authority: MemoryAuthority = { ...fixture.memoryAuthority,
    authorize: requests => control.grant(requests),
    assertCurrent: requests => control.current(requests),
    authorizeRecall: async () => ({ allowed: true, storageCost: "visible" }),
    authorizeAdoption: async () => true,
    authorizePurgeInspection: async () => control.purge(),
    assertPurgeInspectionCurrent: () => {},
  };
  const config = { memory: { ...fixture.config.memory, budgets: { maxScanned: 200, maxCandidates: 200, maxItems: 8, maxChars: 10000, timeoutMs: 10000 } } };
  const host = createNodeHost({ storageRoot: root,
    ...(observationCache === undefined ? {} : { observationCache }) });
  const runtime = await createRuntime({ app: APP, host, config, memoryAuthority: authority }); runtimes.add(runtime);
  const memory = runtime.bindMemory({ consumer: "test-agent", currentScene: "coding", purpose: "task" }).memory;
  const options = { storageRoot: root, app: APP, assertCurrent: () => {}, sessionPurges: [],
    memory: { policy: config.memory, context: fixture.binding.context, authority, scopes: [OWNER, FOREIGN] } };
  return { root, host, runtime, memory, control, options };
}
const write = (f: Awaited<ReturnType<typeof setup>>, text: string) => f.runtime.memory.write({ ...OWNER, text, origin: "person" });
const isRead = (batch: readonly MemoryAuthorizationRequest[]) => batch.length > 0 && batch.every(item => item.context.purpose === "task" && item.action === "read");
function disk(root: string): Record<string, string> {
  const files: Record<string, string> = {};
  const visit = (relative: string) => { for (const entry of readdirSync(join(root, relative), { withFileTypes: true })) {
    const path = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) visit(path); else files[path] = readFileSync(join(root, path)).toString("base64");
  } };
  visit(""); return files;
}

describe("indexed public Memory: existing authorization, rounds, budget and cold owner", () => {
  it("warm lists retain only the existing immutable canonical while all grants run again", async () => {
    const f = await setup(); await write(f, "first private"); await write(f, "second private");
    const first = await f.memory.list(OWNER), before = disk(f.root), grants: string[][] = [];
    f.control.grant = async batch => { if (isRead(batch)) grants.push(batch.map(one => one.target.ref.id)); return true; };
    const warm = await f.memory.list(OWNER);
    expect(warm).toEqual(first); expect(warm.every((entry, index) => entry === first[index])).toBe(true);
    expect(grants).toEqual(Array.from({ length: 3 }, () => first.map(entry => entry.ref.id)));
    expect(disk(f.root)).toEqual(before);
    let checks = 0;
    f.control.grant = async batch => !isRead(batch) || ++checks < 3;
    await expect(f.memory.list(OWNER)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(checks).toBe(3); expect(disk(f.root)).toEqual(before);
  });

  it("capacity eviction mixes cold and retained canonical entries without changing list order or values", async () => {
    const f = await setup({ maxEntries: 2, maxBytes: 65536 });
    for (const text of ["one", "two", "three"]) await write(f, text);
    const first = await f.memory.list(OWNER), bodies: Uint8Array[] = [];
    const observe = f.host.storage.observations!.bind(f.host.storage); let retained = 0;
    f.host.storage.observations = kind => {
      const reader = observe(kind); if (reader === undefined) return undefined;
      return { ...reader, pagePrefix: async input => {
        const page = await reader.pagePrefix!(input), source = page.observation;
        return { ...page, observation: { ...source, readAuthenticatedMany: requests => {
          const result = source.readAuthenticatedMany!(requests);
          for (const one of result) { if (one.body !== undefined) bodies.push(one.body); else retained++; }
          return result;
        } } };
      } };
    };
    const second = await f.memory.list(OWNER);
    expect(second).toEqual(first);
    expect(bodies).toHaveLength(1); expect(retained).toBe(2);
    expect(bodies.every(body => body.every(byte => byte === 0))).toBe(true);
    expect((await f.memory.list(OWNER)).map(entry => entry.ref)).toEqual(first.map(entry => entry.ref));
  });

  it.each([undefined, { maxEntries: 0, maxBytes: 65536 }, { maxEntries: 1, maxBytes: 1 }])(
    "concurrent same-byte cold lists both finish without overwriting a newer business version (%j)", async limits => {
      const f = await setup(limits), entry = await write(f, "original concurrent value");
      for (const version of [1, 2]) {
        if (version === 2) await f.runtime.memory.update(entry.ref, { text: "updated concurrent value" }, { expectedVersion: 1, operationId: "before-second-race" });
        const observe = f.host.storage.observations!.bind(f.host.storage);
        let arrived = 0, release!: () => void;
        const together = new Promise<void>(resolve => { release = resolve; });
        f.host.storage.observations = kind => {
          const reader = observe(kind); if (reader === undefined) return undefined;
          return { ...reader, pagePrefix: async input => {
            const page = await reader.pagePrefix!(input);
            if (kind.endsWith("~memories") && input.retainAuthentication && arrived < 2) {
              arrived++; if (arrived === 2) release(); await together;
            }
            return page;
          } };
        };
        try {
          const results = await Promise.all([f.memory.list(OWNER), f.memory.list(OWNER)]);
          expect(arrived).toBe(2); expect(results[0]).toEqual(results[1]);
          expect(results[0]).toMatchObject([{ ref: entry.ref, version, text: version === 1 ? "original concurrent value" : "updated concurrent value" }]);
          if (limits === undefined) expect(results[0]![0]).toBe(results[1]![0]);
          expect(await f.memory.list(OWNER)).toEqual(results[0]);
        } finally { f.host.storage.observations = observe; }
      }
    });

  it("same-version damaged bytes cannot use a retained canonical, even after a successful warm list", async () => {
    const f = await setup(), written = await write(f, "canonical-private");
    const first = (await f.memory.list(OWNER))[0]!;
    expect((await f.memory.list(OWNER))[0]).toBe(first);
    const kind = APP.appId + "~memories", id = `owner.user-alice.${written.ref.id}.v1`;
    const db = new DatabaseSync(join(f.root, "records.sqlite"));
    const original = Buffer.from(db.prepare("SELECT envelope FROM records WHERE kind=? AND id=?").get(kind, id)!.envelope as Uint8Array);
    const envelope = JSON.parse(original.toString()); envelope.secure.tag = Buffer.alloc(16, 9).toString("base64");
    const damaged = Buffer.from(JSON.stringify(envelope)); expect(damaged.byteLength).toBe(original.byteLength);
    db.prepare("UPDATE records SET envelope=? WHERE kind=? AND id=?").run(damaged, kind, id); db.close();
    await expect(f.memory.list(OWNER)).rejects.toMatchObject({ code: "STORAGE_ENCRYPTION_UNAVAILABLE" });
    const repair = new DatabaseSync(join(f.root, "records.sqlite"));
    repair.prepare("UPDATE records SET envelope=? WHERE kind=? AND id=?").run(original, kind, id); repair.close();
    const observe = f.host.storage.observations!.bind(f.host.storage), delivered: Uint8Array[] = [];
    f.host.storage.observations = kind => {
      const reader = observe(kind); if (reader === undefined) return undefined;
      return { ...reader, pagePrefix: async input => {
        const page = await reader.pagePrefix!(input), source = page.observation;
        return { ...page, observation: { ...source, readAuthenticatedMany: requests => {
          const result = source.readAuthenticatedMany!(requests);
          for (const one of result) if (one.body !== undefined) delivered.push(one.body);
          return result;
        } } };
      } };
    };
    const restored = await f.memory.list(OWNER);
    expect(restored).toEqual([first]);
    // Equivalent canonical identity may be retained only after this fresh cold
    // body has actually authenticated/decoded, not as a fallback from the error.
    expect(delivered).toHaveLength(1); expect(delivered[0]!.every(byte => byte === 0)).toBe(true);
  });

  it.each([false, true])("a strict get between cold/warm discovery and delivery keeps the equivalent Held (warm=%s)", async warm => {
    const f = await setup(), written = await write(f, "same canonical during strict get");
    const first = warm ? await f.memory.list(OWNER) : [written];
    const observe = f.host.storage.observations!.bind(f.host.storage); let arrived = false;
    f.host.storage.observations = kind => {
      const reader = observe(kind); if (reader === undefined) return undefined;
      return { ...reader, pagePrefix: async input => {
        const page = await reader.pagePrefix!(input);
        if (!arrived && kind.endsWith("~memories") && input.retainAuthentication) {
          arrived = true;
          expect(await f.runtime.memory.get(written.ref)).toEqual(first[0]);
        }
        return page;
      } };
    };
    const result = await f.memory.list(OWNER);
    expect(arrived).toBe(true); expect(result).toEqual(first); expect(result[0]).toBe(first[0]);
  });

  it.each(["list", "refresh"] as const)("an in-flight %s keeps its submitted Held/proof pair when eviction reauthenticates the same value", async phase => {
    const f = await setup({ maxEntries: 1, maxBytes: 65536 });
    await write(f, "same value across proof rotation");
    await f.runtime.memory.write({ ...FOREIGN, text: "evicts the other owner's proof", origin: "person" });
    const rows = createRegistryStore<StoredMemory>({ store: new ScopedStorage(f.host.storage, f.runtime.identity), kind: "memories" });
    let armed = false, switched = 0, newest: object | undefined;
    let canonical: MemoryEntry;
    const interleave = async (source: RegistryObservation<StoredMemory>): Promise<void> => {
      if (!armed) return;
      armed = false; switched++;
      const proof = source.authenticated![0]!.proof;
      expect(proof).toBeDefined(); expect(source.authenticated![0]!.row).toBeUndefined();
      expect(source.cost.bodyReads).toBe(0);
      await memory.list(FOREIGN);
      const winner = await memory.list(OWNER);
      expect(winner[0]).toBe(canonical); expect(newest).toBeDefined(); expect(newest).not.toBe(proof);
    };
    const memory = createMemoryStore({ newId: () => "unused", binding: memoryFixture(APP.appId, [OWNER, FOREIGN], ["read", "manage-read"]).binding,
      store: { ...rows, observations: scope => {
        const reader = rows.observations!(scope);
        const wrap = (source: RegistryObservation<StoredMemory>): RegistryObservation<StoredMemory> => ({ ...source,
          refresh: async ids => {
            const current = await source.refresh(ids);
            if (scope.kind === "owner" && scope.id === "user-alice") {
              newest = current.authenticated?.[0]?.proof;
              if (phase === "refresh") await interleave(current);
            }
            return wrap(current);
          } });
        return { list: async reuse => {
          const pages = await reader.list(reuse);
          if (scope.kind === "owner" && scope.id === "user-alice") {
            newest = pages[0]?.authenticated?.[0]?.proof;
            if (phase === "list") await interleave(pages[0]!);
          }
          return pages.map(wrap);
        } };
      } } });
    canonical = (await memory.list(OWNER))[0]!;
    armed = true;
    const result = await memory.list(OWNER);
    expect(switched).toBe(1); expect(result).toEqual([canonical]); expect(result[0]).toBe(canonical);
    expect((await memory.list(OWNER))[0]).toBe(canonical);
  });

  it("a concurrent deletion after fresh discovery cannot restore an old warm Held", async () => {
    const f = await setup(), written = await write(f, "never resurrect"); await f.memory.list(OWNER);
    const observations = f.host.storage.observations!.bind(f.host.storage); let once = false;
    f.host.storage.observations = kind => {
      const reader = observations(kind); if (reader === undefined) return undefined;
      return { ...reader, pagePrefix: async input => {
        const page = await reader.pagePrefix!(input);
        if (!once && kind.endsWith("~memories") && input.retainAuthentication) {
          once = true;
          await f.runtime.memory.remove(written.ref, { expectedVersion: 1, operationId: "delete-after-discovery" });
        }
        return page;
      } };
    };
    await expect(f.memory.list(OWNER)).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect(await f.memory.list(OWNER)).toEqual([]);
    expect(await f.runtime.memory.get(written.ref)).toBeUndefined();
  });

  it("a warmed entry that expires during the final grant is still rejected", async () => {
    const f = await setup(); let now = 1_000_000;
    const clock = await f.host.readClock(); f.host.readClock = async () => ({ ...clock, wallTimeMs: now });
    const written = await f.runtime.memory.write({ ...OWNER, text: "expires while warm", origin: "person", meta: { expiresAtMs: 1_001_000 } });
    expect((await f.memory.list(OWNER)).map(entry => entry.ref)).toEqual([written.ref]);
    let checks = 0;
    f.control.grant = async batch => { if (isRead(batch) && ++checks === 3) { await Promise.resolve(); now = 1_001_001; } return true; };
    await expect(f.memory.list(OWNER)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(checks).toBe(3); expect(await f.memory.list(OWNER)).toEqual([]);
  });

  it("prefix and old-reader fallback return every exact owner's complete entry with all three authority rounds", async () => {
    const f = await setup();
    try {
      const entries: MemoryEntry[] = [];
      for (const text of ["first complete entry", "second complete entry", "third complete entry"])
        entries.push(await f.runtime.memory.write({ ...OWNER, text, origin: "person", tags: ["original"], meta: {
          classification: { scenes: ["coding"], lifecycle: "long-term" }, evidence: [{ kind: "original", text, atMs: 10 }],
        } }));
      for (const owner of ["alice.branch", "alice0", "Alice", "alice-_branch"])
        await f.runtime.memory.write({ ...OWNER, owner, text: `private ${owner}`, origin: "person" });
      const expected = entries.toSorted((a, b) => a.ref.id < b.ref.id ? -1 : a.ref.id > b.ref.id ? 1 : 0);
      const identities = expected.map(entry => ({ ref: entry.ref, version: entry.version, scope: entry.scope, owner: entry.owner }));
      const observe = f.host.storage.observations!.bind(f.host.storage);
      const read = async (prefix: boolean) => {
        const capture = (batch: readonly MemoryAuthorizationRequest[]) => batch.map(({ target }) => ({
          ref: target.ref, version: target.version, scope: target.scope, owner: target.owner,
        }));
        const grants: Array<ReturnType<typeof capture>> = [], current: Array<ReturnType<typeof capture>> = [], prefixes: string[] = [];
        let fullPages = 0;
        f.host.storage.observations = kind => {
          const reader = observe(kind); if (reader === undefined) return undefined;
          const { pagePrefix, ...legacy } = reader;
          expect(pagePrefix).toBeTypeOf("function");
          return { ...legacy, page: async input => { fullPages++; return reader.page(input); },
            ...(prefix ? { pagePrefix: async (input: Parameters<NonNullable<typeof pagePrefix>>[0]) => {
              prefixes.push(input.prefix); return pagePrefix!.call(reader, input);
            } } : {}),
          };
        };
        f.control.grant = async batch => { if (isRead(batch)) grants.push(capture(batch)); return true; };
        f.control.current = batch => { if (isRead(batch)) current.push(capture(batch)); };
        const result = await f.memory.list(OWNER);
        expect(result).toEqual(expected);
        expect(grants).toEqual([identities, identities, identities]);
        expect(current).toEqual([identities, identities, identities]);
        expect(prefixes).toEqual(prefix ? ["owner.user-alice."] : []);
        expect(fullPages).toBe(prefix ? 0 : 1);
        // A legitimate long owner could never produce a <=128-character storage address.
        // Its ordinary empty list must retain the previous full-page path, not gain a new prefix rejection.
        const before = fullPages, prefixCount = prefixes.length;
        expect(await f.memory.list({ ...OWNER, owner: "long".repeat(40) })).toEqual([]);
        expect(fullPages).toBe(before + 1); expect(prefixes).toHaveLength(prefixCount);
        const preview = await f.runtime.memory.previewScope(OWNER);
        expect(preview).toMatchObject({ ...OWNER, count: expected.length,
          entries: expected.map(entry => ({ ref: entry.ref, version: entry.version, origin: entry.origin })) });
        return { result, preview };
      };
      expect(await read(true)).toEqual(await read(false));
    } finally { await f.runtime.shutdown(); runtimes.delete(f.runtime); await f.host.closeStorage(); }
  });

  it("first-round change gets exactly one fresh second round; two changing rounds conflict", async () => {
    const f = await setup(), a = await write(f, "before"); let readCalls = 0;
    const checked: MemoryAuthorizationRequest[] = [];
    f.control.current = batch => { if (isRead(batch)) checked.push(...batch); };
    f.control.grant = async batch => {
      if (isRead(batch) && ++readCalls === 1) await f.runtime.memory.update(a.ref, { text: "after" }, { expectedVersion: 1, operationId: "edit-on-first-grant" });
      return true;
    };
    expect((await f.memory.list(OWNER)).map(entry => [entry.text, entry.version])).toEqual([["after", 2]]);
    expect(readCalls).toBe(4); // first found; second-round found/current; final entire result.
    expect(checked.map(one => one.target.version)).toEqual([1, 2, 2, 2]);
    expect(checked[0]!.target).not.toBe(checked[1]!.target);
    // The second round strictly rereads the new version; equivalent decoded
    // contents keep its canonical owner, without carrying the old version's target.
    expect(checked[1]!.target).toBe(checked[2]!.target);
    expect(checked[2]!.target).toBe(checked[3]!.target);
    readCalls = 0;
    f.control.grant = async batch => {
      if (isRead(batch) && ++readCalls <= 2) await f.runtime.memory.update(a.ref, { text: `change-${readCalls}` }, { expectedVersion: 1 + readCalls, operationId: `second-race-${readCalls}` });
      return true;
    };
    await expect(f.memory.list(OWNER)).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect(readCalls).toBe(2);
  });

  it("list shares only canonical snapshots; each authority gets independent deep mutable data", async () => {
    const f = await setup();
    const original = await f.runtime.memory.write({ ...OWNER, text: "canonical", origin: "person", meta: {
      classification: { scenes: ["coding"], lifecycle: "long-term" },
      appliesWhen: { plugins: ["editor"] }, expiresAtMs: Date.now() + 60_000,
    } });
    const memory = f.runtime.bindMemory({ consumer: "test-agent", currentScene: "coding", purpose: "task",
      facts: { plugins: ["editor"] } }).memory;
    const external: MemoryAuthorizationRequest[] = [], checked: MemoryAuthorizationRequest[] = [];
    f.control.grant = async batch => {
      if (!isRead(batch)) return true;
      const request = batch[0]!;
      expect(request.target).toMatchObject({ ref: original.ref, version: 1,
        classification: original.meta.classification, appliesWhen: { plugins: ["editor"] }, expiresAtMs: original.meta.expiresAtMs });
      expect(request.context).toMatchObject({ currentScene: "coding", facts: { plugins: ["editor"] } });
      for (const previous of external) {
        expect(request.target).not.toBe(previous.target);
        expect(request.target.classification!.scenes).not.toBe(previous.target.classification!.scenes);
        expect(request.context.facts!.plugins).not.toBe(previous.context.facts!.plugins);
      }
      external.push(request);
      await Promise.resolve();
      // All of these are authority-owned copies, including the nested arrays.
      Object.assign(request.target.ref, { id: "changed-by-authority" });
      (request.target.classification!.scenes as string[])[0] = "other-scene";
      (request.target.appliesWhen!.plugins as string[]).push("other-plugin");
      (request.context.facts!.plugins as string[])[0] = "other-plugin";
      Object.assign(request.target, { expiresAtMs: 0 });
      Object.assign(request.context, { currentScene: "other-scene" });
      return true;
    };
    f.control.current = batch => {
      if (!isRead(batch)) return;
      const request = batch[0]!;
      checked.push(request);
      expect(request.target).toMatchObject({ ref: original.ref, version: 1,
        classification: original.meta.classification, appliesWhen: { plugins: ["editor"] }, expiresAtMs: original.meta.expiresAtMs });
      expect(request.context.facts!.plugins).toEqual(["editor"]);
      expect(Object.isFrozen(request.target.classification!.scenes)).toBe(true);
      expect(Object.isFrozen(request.target.appliesWhen!.plugins)).toBe(true);
      expect(Object.isFrozen(request.context.facts!.plugins)).toBe(true);
    };
    const returned = await memory.list(OWNER);
    expect(external).toHaveLength(3);
    expect(checked).toHaveLength(3);
    expect(checked[0]!.target).toBe(checked[1]!.target);
    expect(checked[1]!.target).toBe(checked[2]!.target);
    expect(returned).toEqual([original]);
    expect((await f.runtime.memory.get(original.ref))?.meta).toEqual(original.meta);
    const previousTarget = checked[0]!.target;
    checked.length = 0;
    expect(await memory.list(OWNER)).toEqual([original]);
    expect(checked[0]!.target).not.toBe(previousTarget);
  });

  it("batch denial filters each item; final whole-result denial never falls back", async () => {
    const f = await setup(), a = await write(f, "allowed"), b = await write(f, "denied");
    const calls: string[][] = [];
    f.control.grant = async batch => { if (!isRead(batch)) return true; calls.push(batch.map(one => one.target.ref.id)); return batch.every(one => one.target.ref.id !== b.ref.id); };
    expect((await f.memory.list(OWNER)).map(entry => entry.ref.id)).toEqual([a.ref.id]);
    expect(calls[0]).toHaveLength(2); expect(calls.some(ids => ids.length === 1 && ids[0] === b.ref.id)).toBe(true);
    let readCalls = 0;
    f.control.grant = async batch => !isRead(batch) || ++readCalls < 3;
    await expect(f.memory.list(OWNER)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(readCalls).toBe(3);
  });

  it("foreign ciphertext is never authenticated; equal bytes reuse only this query's canonical", async () => {
    const f = await setup(), a = await write(f, "allowed"), foreign = await f.runtime.memory.write({ ...FOREIGN, text: "foreign", origin: "person" });
    const db = new DatabaseSync(join(f.root, "records.sqlite"));
    const row = db.prepare("SELECT id,envelope FROM records WHERE kind=? AND id LIKE ?").get(APP.appId + "~memories", `%${foreign.ref.id}.v1`)!;
    const envelope = JSON.parse(Buffer.from(row.envelope as Uint8Array).toString());
    envelope.secure.body = "A".repeat(envelope.secure.body.length - 4) + envelope.secure.body.slice(-4);
    db.prepare("UPDATE records SET envelope=? WHERE kind=? AND id=?").run(Buffer.from(JSON.stringify(envelope)), APP.appId + "~memories", row.id as string); db.close();
    expect((await f.memory.list(OWNER)).map(entry => entry.ref.id)).toEqual([a.ref.id]);
    await expect(f.memory.list(FOREIGN)).rejects.toMatchObject({ code: "STORAGE_ENCRYPTION_UNAVAILABLE" });
  });

  it("maxScanned 1/200 keeps discovery fixed, costs refresh, and never reads candidate 201", async () => {
    const f = await setup();
    for (let i = 0; i < 201; i++) await write(f, `alpha-${i}`);
    const observations = f.host.storage.observations!.bind(f.host.storage), captureIds: string[][] = [], pages: number[] = [];
    f.host.storage.observations = kind => {
      const reader = observations(kind); if (reader === undefined) return undefined;
      const wrap = (source: Awaited<ReturnType<typeof reader.capture>>): typeof source => ({ ...source,
        refresh: async ids => { captureIds.push([...ids]); return wrap(await source.refresh(ids)); } });
      return { ...reader, capture: async ids => { captureIds.push([...ids]); return wrap(await reader.capture(ids)); },
        page: async query => { pages.push(query.limit); const result = await reader.page(query); return { ...result, observation: wrap(result.observation) }; } };
    };
    const one = await f.memory.recall({ receiptId: "one", scopes: [OWNER], text: "alpha", limits: { maxScanned: 1 } });
    expect(one).toMatchObject({ outcome: "ready", cost: { recordsScanned: 1, metadataReads: 2, bodyReads: 1, complete: true } });
    expect(pages).toEqual([1]); expect(captureIds.map(ids => ids.length)).toEqual([1]);
    pages.length = 0; captureIds.length = 0;
    const full = await f.memory.recall({ receiptId: "two-hundred", scopes: [OWNER], text: "alpha" });
    expect(full).toMatchObject({ outcome: "ready", cost: { recordsScanned: 200, metadataReads: 208, bodyReads: 200, complete: true } });
    expect(full.hits).toHaveLength(8); expect(pages).toEqual([200]); expect(captureIds.map(ids => ids.length)).toEqual([8]);
    pages.length = 0; captureIds.length = 0;
    f.control.grant = async batch => !isRead(batch);
    const denied = await f.memory.recall({ receiptId: "denied-one", scopes: [OWNER], text: "alpha", limits: { maxScanned: 1 } });
    expect(denied).toMatchObject({ outcome: "none", cost: { recordsScanned: 1, metadataReads: 1, bodyReads: 1 } });
    expect(pages).toEqual([1]); expect(captureIds).toEqual([]);
  }, 30_000);

  it("fixed task canonical conflicts on selected version change and does not discover a replacement", async () => {
    const f = await setup(), original = await write(f, "alpha"); let once = false;
    // A second Memory owner shares the one Host writer; only persistent current changes in the reader.
    const writer = await createRuntime({ app: APP, host: f.host, config: { memory: f.options.memory.policy }, memoryAuthority: f.options.memory.authority });
    runtimes.add(writer); await writer.memory.list(OWNER);
    f.control.grant = async batch => {
      if (!once && isRead(batch)) { once = true; await writer.memory.update(original.ref, { text: "beta" }, { expectedVersion: 1, operationId: "race-selected" }); await write(f, "alpha replacement"); }
      return true;
    };
    await expect(f.memory.recall({ receiptId: "selected", scopes: [OWNER], text: "alpha", limits: { maxScanned: 1 } })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
  });

  it("cold maintenance purges idempotently: a repeat completes and a missing target answers already-absent", async () => {
    const f = await setup(), a = await write(f, "erase"), candidate = await f.runtime.memoryCandidates.propose({ ...OWNER, text: "candidate", origin: "person" }, { expectedVersion: 0, operationId: "candidate-create" });
    await f.runtime.shutdown();
    const maintenance = await openNodeRecoveryMaintenance(f.options);
    try {
      const target = { ref: a.ref, identity: OWNER, expectedVersion: 1, operationId: "erase-original" };
      expect(await maintenance.purgeMemory(target)).toEqual({ status: "purged" });
      expect(await maintenance.purgeMemory(target)).toEqual({ status: "purged" });
      expect(await maintenance.purgeMemory({ ref: candidate.ref, identity: OWNER, expectedVersion: 1, operationId: "erase-candidate" })).toEqual({ status: "purged" });
      expect(await maintenance.purgeMemory({ ...target, ref: { ...a.ref, id: "missing" } })).toEqual({ status: "already-absent" });
    } finally { await maintenance.close(); }
    const inspection = await openNodeRecoveryInspection(f.options);
    try { expect((await inspection.inspectMemory({ ref: a.ref, identity: OWNER })).state).toBe("cleared"); }
    finally { await inspection.close(); }
  });

  it("maintenance still rejects an empty or unselected page changed during final authorization", async () => {
    for (const initial of [false, true]) {
      const f = await setup(); let existing: MemoryEntry | undefined;
      if (initial) existing = await write(f, "unselected");
      let calls = 0;
      f.control.purge = async () => {
        if (++calls === 2) {
          if (existing) await f.runtime.memory.update(existing.ref, { text: "changed" }, { expectedVersion: 1, operationId: "page-change" });
          else await write(f, "inserted into empty page");
        }
        return true;
      };
      const view = f.runtime.bindMemory(f.options.memory.context);
      await expect(view.verifyPurgeCoverage({ operationId: "coverage", knownScopes: [OWNER], limit: 1 })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    }
  });

  it("a deletion whose commit answer is lost reports reconcile, and maintenance completes the same decision", async () => {
    const f = await setup(), a = await write(f, "erase");
    const real = DatabaseSync.prototype.exec;
    vi.spyOn(DatabaseSync.prototype, "exec").mockImplementation(function (this: DatabaseSync, sql: string) { real.call(this, sql); if (sql === "COMMIT") throw new Error("lost"); });
    await expect(f.runtime.memory.purge(a.ref, { expectedVersion: 1, operationId: "unknown-delete", identity: OWNER })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    vi.restoreAllMocks();
    await f.runtime.shutdown();
    const maintenance = await openNodeRecoveryMaintenance(f.options);
    try { expect(await maintenance.purgeMemory({ ref: a.ref, identity: OWNER, expectedVersion: 1, operationId: "unknown-delete" })).toEqual({ status: "purged" }); }
    finally { await maintenance.close(); }
    expect(readFileSync(join(f.root, "records.sqlite")).length).toBeGreaterThan(0);
  });

  it("MEM-40-I1: Session-only inspection leaves Memory untouched and Memory stays readable", async () => {
    const f = await setup(), entry = await write(f, "original");
    const session = await f.runtime.sessions.create(); await session.purge(await session.previewPurge()); await f.runtime.shutdown();
    const before = storeSnapshot(f.root);
    const inspection = await openNodeRecoveryInspection(f.options);
    try {
      const page = await inspection.sessionTerminations({ limit: 40 });
      expect(page.items.map(item => item.preview.sessionRef)).toEqual([session.ref]);
      expect((await inspection.inspectMemory({ ref: entry.ref, identity: OWNER })).state).toBe("present");
      expect(storeSnapshot(f.root)).toEqual(before);
    } finally { await inspection.close(); }
  });
});
