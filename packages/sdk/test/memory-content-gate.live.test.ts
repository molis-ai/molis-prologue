import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type MemoryInput, type MemoryMeta, type MemoryPackage, type MemoryPolicyLimits, type Runtime } from "../src/index.js";
import { importMemories } from "../src/experimental.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "memory.content-gate", appVersion: "0.1.0" };
const OWNER = { scope: "project" as const, owner: "project" };
const SECRET = "sk-proj-" + "s".repeat(24); // Synthetic pattern, never a credential.
const KEY = { domain: "tools", key: "package-manager" };
const roots: string[] = [], runtimes: Runtime[] = [];
const clean = () => ({ ...OWNER, text: "Use pnpm", origin: "person", tags: ["tooling"] });
const condition = (operationId = "edit") => ({ expectedVersion: 1, operationId });
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
async function ready(limits: Partial<MemoryPolicyLimits> = {}, root = mkdtempSync(join(tmpdir(), "memory-content-"))) {
  if (!roots.includes(root)) roots.push(root);
  const fixture = memoryFixture(APP.appId, [OWNER], ["save", "propose", "accept", "read", "manage-read", "delete"]);
  const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }),
    memoryAuthority: fixture.memoryAuthority, config: { memory: { ...fixture.config.memory, limits,
      keyDomains: [KEY.domain], matrix: { default: { ...fixture.config.memory.matrix.default,
        write: { keyDomains: [KEY.domain], modes: ["append", "reject", "replace"] } } } } } });
  runtimes.push(runtime);
  return { root, runtime };
}
function disk(root: string): Record<string, Buffer> {
  const files: Record<string, Buffer> = {};
  const visit = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) visit(path); else files[relative(root, path)] = readFileSync(path);
    }
  };
  visit(root); return files;
}
async function zeroWrite(root: string, action: () => Promise<unknown>) {
  const before = disk(root);
  const error: unknown = await action().then(() => undefined, (error: unknown) => error);
  expect(error).toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
  expect(JSON.stringify(error)).not.toContain(SECRET);
  expect(disk(root)).toEqual(before);
}
function pack(entries: MemoryPackage["entries"]): MemoryPackage {
  return { version: 2, scopes: [OWNER.scope], entries, ownerMapping: {}, redactions: [] };
}

// MEM-01: public Runtime and actual encrypted Node storage; no model or real Home.
describe("Memory pre-serialization content gate", () => {
  it.each([
    "-----BEGIN PRIVATE KEY-----", "AKIA" + "A".repeat(16), "ghp_" + "g".repeat(36),
    "xoxb-" + "s".repeat(12), SECRET, "AIza" + "g".repeat(35), "sk_live_" + "s".repeat(20),
  ])("keeps each shared high-precision secret family blocked", async (text) => {
    const { runtime, root } = await ready();
    await zeroWrite(root, () => runtime.memory.write({ ...clean(), text }));
  });
  it.each([
    ["body", { text: SECRET }], ["origin", { origin: SECRET }], ["tags", { tags: [SECRET] }],
    ["evidence", { meta: { evidence: [{ kind: "quote", text: SECRET }] } }],
    ["nested key", { meta: { classification: { scenes: ["coding"], lifecycle: "long-term", extra: { [SECRET]: "value" } } } }],
    ["owner", { owner: SECRET }], ["idempotency identity", { idempotencyKey: SECRET }],
  ])("rejects %s before formal or candidate persistence", async (_label, poison) => {
    const { runtime, root } = await ready();
    await zeroWrite(root, () => runtime.memory.write({ ...clean(), ...poison } as MemoryInput));
    await zeroWrite(root, () => runtime.memoryCandidates.propose({ ...clean(), ...poison }, { expectedVersion: 0, operationId: "propose-69" }));
    expect(await runtime.memory.list(OWNER)).toEqual([]);
    expect(await runtime.memoryCandidates.list(OWNER)).toEqual([]);
  });

  it("checks edits, metadata, key replace, reasons and operation IDs without changing the old record", async () => {
    const { runtime, root } = await ready();
    const entry = await runtime.memory.write({ ...clean(), mode: "reject", key: KEY, expectedVersion: 0, operationId: "create" });
    const actions = [
      () => runtime.memory.update(entry.ref, { text: SECRET }, condition()),
      () => runtime.memory.setMeta(entry.ref, { ...entry.meta, evidence: [{ kind: "quote", ref: SECRET }] }, condition()),
      () => runtime.memory.write({ ...clean(), mode: "replace" as const, key: KEY, ref: entry.ref, meta: entry.meta,
        expectedVersion: 1, operationId: "replace", tags: [SECRET] }),
      () => runtime.memory.pause(entry.ref, SECRET, condition()),
      () => runtime.memory.disable(entry.ref, SECRET, condition()),
      () => runtime.memory.resume(entry.ref, condition(SECRET)),
      () => runtime.memory.remove(entry.ref, condition(SECRET)),
      () => runtime.memory.purge(entry.ref, condition(SECRET)),
    ];
    for (const action of actions) await zeroWrite(root, action);
    expect(await runtime.memory.get(entry.ref)).toEqual(entry);
    const reopened = await ready({}, root);
    expect(await reopened.runtime.memory.list(OWNER)).toEqual([entry]);
  });

  it("rejects candidate acceptance, policy approval and settleInto before reserving the decision", async () => {
    const { runtime, root } = await ready();
    const candidate = await runtime.memoryCandidates.propose(clean(), { expectedVersion: 0, operationId: "propose-96" });
    const entry = await runtime.memory.write({ ...clean(), text: "Use npm" });
    for (const action of [
      () => runtime.memoryCandidates.accept(candidate.ref, condition(), { text: SECRET }),
      () => runtime.memoryCandidates.accept(candidate.ref, condition(), { origin: SECRET }),
      () => runtime.memoryCandidates.promote(candidate.ref, { policy: SECRET, version: 1 }, condition()),
      () => runtime.memoryCandidates.promote(candidate.ref, { policy: "policy", version: 1 }, condition(), { meta: { source: SECRET } }),
      () => runtime.memoryCandidates.settleInto(candidate.ref, { ref: entry.ref, expectedVersion: 1,
        change: { text: "Use bun", meta: { ...entry.meta, appliesWhen: { goals: [SECRET] } } } }, { by: "person" }, condition()),
      () => runtime.memoryCandidates.discard(candidate.ref, condition(SECRET)),
    ]) await zeroWrite(root, action);
    expect(await runtime.memoryCandidates.get(candidate.ref)).toEqual(candidate);
    expect(await runtime.memory.get(entry.ref)).toEqual(entry);
    const accepted = await runtime.memoryCandidates.accept(candidate.ref, condition("safe"));
    expect(accepted.text).toBe(clean().text);
  });

  it("checks scope removal before reading accessors or dispatching any deletion", async () => {
    const { runtime, root } = await ready();
    const entry = await runtime.memory.write(clean());
    const preview = await runtime.memory.previewScope(OWNER);
    const request = { ...OWNER, fingerprint: preview.fingerprint, operationId: "remove-scope" };
    let invoked = 0;
    const accessor = Object.defineProperty({ ...request }, "operationId", {
      enumerable: true, get() { invoked++; return "remove-scope"; },
    });
    await zeroWrite(root, () => runtime.memory.removeScope(accessor));
    await zeroWrite(root, () => runtime.memory.removeScope({ ...request, operationId: SECRET }));
    expect(invoked).toBe(0);
    expect(await runtime.memory.get(entry.ref)).toEqual(entry);
    expect(await runtime.memory.removeScope(request)).toEqual([entry.ref]);
    expect(await runtime.memory.list(OWNER)).toEqual([]);
  });

  it("rejects a later secret in an import before writing any earlier entry; normal multi-entry packages still import", async () => {
    const { runtime, root } = await ready();
    await zeroWrite(root, () => importMemories({ store: runtime.memory,
      pack: pack([clean(), { ...clean(), text: SECRET }]), operationId: "import" }));
    const bulk = pack(Array.from({ length: 8 }, (_, at) => ({ ...clean(), text: `${at} ${"a".repeat(5000)}` })));
    expect(await importMemories({ store: runtime.memory, pack: bulk, operationId: "safe-import" }))
      .toMatchObject({ written: 8, cancelled: false });
  });

  it("does not invoke getters or toJSON at create, edit, candidate, import or batch envelopes", async () => {
    const { runtime, root } = await ready();
    const entry = await runtime.memory.write(clean());
    const candidate = await runtime.memoryCandidates.propose(clean(), { expectedVersion: 0, operationId: "propose-142" });
    let invoked = 0;
    const trap = Object.defineProperty({}, "source", { enumerable: true, get() { invoked++; return "unsafe"; } }) as MemoryMeta;
    const hook = { source: "manual", toJSON() { invoked++; return {}; } } as MemoryMeta;
    const importInput = Object.defineProperty({ store: runtime.memory, operationId: "import" }, "pack",
      { enumerable: true, get() { invoked++; return pack([]); } });
    const closingOptions = Object.defineProperty({ expectedVersion: candidate.version }, "operationId",
      { enumerable: true, get() { invoked++; return "close"; } }) as ReturnType<typeof condition>;
    const actions = [
      () => runtime.memoryCandidates.discard(candidate.ref, closingOptions),
      () => runtime.memoryCandidates.expire(candidate.ref, closingOptions),
      () => runtime.memory.write({ ...clean(), meta: trap }),
      () => runtime.memory.setMeta(entry.ref, hook, condition()),
      () => runtime.memory.update(entry.ref, { text: "safe", meta: trap }, condition()),
      () => runtime.memoryCandidates.propose({ ...clean(), meta: hook }, { expectedVersion: 0, operationId: "propose-156" }),
      () => runtime.memoryCandidates.accept(candidate.ref, condition(), { meta: trap }),
      () => runtime.memoryCandidates.promote(candidate.ref, { policy: "safe", version: 1 }, condition(), { meta: trap }),
      () => runtime.memoryCandidates.settleInto(candidate.ref, { ref: entry.ref, expectedVersion: 1,
        change: { text: "safe", meta: trap } }, { by: "person" }, condition()),
      () => importMemories(importInput as Parameters<typeof importMemories>[0]),
      () => importMemories({ store: runtime.memory, operationId: "import", pack: pack([{ ...clean(), tags: hook as never }]) }),
      () => runtime.memory.preview({ ...OWNER, items: [{ ref: entry.ref, ...condition(), mutation: { kind: "setMeta", meta: trap } }] }),
    ];
    for (const action of actions) await zeroWrite(root, action);
    expect(invoked).toBe(0);
    const preview = await runtime.memory.preview({ ...OWNER,
      items: [{ ref: entry.ref, ...condition(), mutation: { kind: "update", change: { text: "safe" } } }] });
    await zeroWrite(root, () => runtime.memory.mutateBatch({ preview: { ...preview,
      items: [{ ...preview.items[0]!, mutation: { kind: "setMeta", meta: trap } }] } }));
    expect(invoked).toBe(0);
  });

  it("rejects cycles, non-JSON data, deep and wide input without serializing it", async () => {
    const { runtime, root } = await ready();
    const cycle: Record<string, unknown> = {}; cycle.next = cycle;
    let deep: unknown = "safe"; for (let at = 0; at < 1000; at++) deep = { next: deep };
    for (const meta of [cycle, deep, new Date(), { evidence: Array(5000).fill(null) }]) {
      await zeroWrite(root, () => runtime.memory.write({ ...clean(), meta: meta as MemoryMeta }));
    }
    await zeroWrite(root, () => runtime.memory.write({ ...clean(), text: "a".repeat(32769) }));
    await zeroWrite(root, () => runtime.memory.write({ ...clean(), text: "\ud800".repeat(6000) }));
  });

  it("honors configured content bounds independently of recall budgets and retains the metadata limit", async () => {
    const strict = await ready({ maxContentChars: 600, maxContentDepth: 8, maxContentNodes: 50 });
    await strict.runtime.memory.write(clean());
    await zeroWrite(strict.root, () => strict.runtime.memory.write({ ...clean(), text: "a".repeat(601) }));
    await zeroWrite(strict.root, () => strict.runtime.memory.write({ ...clean(), tags: Array(60).fill("x") }));
    const roomy = await ready({ maxContentChars: 70000 });
    const large = await roomy.runtime.memory.write({ ...clean(), text: "a".repeat(40000) });
    expect(large.text.length).toBe(40000);
    await zeroWrite(roomy.root, () => roomy.runtime.memory.write({ ...clean(), text: SECRET }));
    const before = disk(roomy.root);
    await expect(roomy.runtime.memory.setMeta(large.ref, { ...large.meta,
      evidence: Array.from({ length: 6 }, () => ({ kind: "quote", text: "a".repeat(200), ref: "b".repeat(200) })),
      appliesWhen: { goals: Array(20).fill("c".repeat(200)) } }, condition())).rejects.toMatchObject({ code: "MEMORY_META_INVALID" });
    expect(disk(roomy.root)).toEqual(before);
  });

  it("replays an accepted candidate without charging its encoded decision a second time", async () => {
    const { runtime, root } = await ready();
    const text = '"'.repeat(9000);
    const candidate = await runtime.memoryCandidates.propose({ ...clean(), text }, { expectedVersion: 0, operationId: "propose-204" });
    const options = condition("quoted-accept");
    const accepted = await runtime.memoryCandidates.accept(candidate.ref, options);
    const before = disk(root);
    expect(await runtime.memoryCandidates.accept(candidate.ref, options)).toEqual(accepted);
    expect(disk(root)).toEqual(before);
    const fresh = await ready({}, root);
    await fresh.runtime.memoryCandidates.hydrate([OWNER]);
    expect(await fresh.runtime.memoryCandidates.accept(candidate.ref, options)).toEqual(accepted);
    expect(await fresh.runtime.memory.list(OWNER)).toEqual([accepted]);
    expect((await fresh.runtime.memoryCandidates.get(candidate.ref))?.state).toBe("accepted");
  });

  it("edits an idempotent creation without charging its encoded input a second time", async () => {
    const { runtime, root } = await ready();
    const entry = await runtime.memory.write({ ...clean(), text: '"'.repeat(9000), idempotencyKey: "quoted-create" });
    const edited = await runtime.memory.update(entry.ref, { text: "A safe correction" }, condition("quoted-edit"));
    expect(edited).toMatchObject({ ref: entry.ref, version: 2, text: "A safe correction" });
    const before = disk(root);
    expect(await runtime.memory.update(entry.ref, { text: "A safe correction" }, condition("quoted-edit"))).toEqual(edited);
    expect(disk(root)).toEqual(before);
    const fresh = await ready({}, root);
    expect(await fresh.runtime.memory.list(OWNER)).toEqual([edited]);
  });

  it.each([
    ["invalid JSON", "{\"text\":"],
    ["escaped secret", JSON.stringify({ ...clean(), text: SECRET }).replace("sk-", "\\u0073k-")],
    ["oversized encoding", JSON.stringify({ text: "a".repeat(32768) })],
  ])("rejects stored %s before copying creation input into another write", async (_label, encoded) => {
    const { runtime, root } = await ready();
    const entry = await runtime.memory.write({ ...clean(), idempotencyKey: "encoded-fixture" });
    const record = (await runtime.store.list({ kind: "memories" })).records[0]!;
    const body = JSON.parse(new TextDecoder().decode(await runtime.store.readSecure({ kind: "memories", id: record.id })));
    body.creationInput = encoded;
    await runtime.store.commit({ kind: "memories", id: record.id, expectedVersion: record.version,
      metadata: record.metadata, secureBody: new TextEncoder().encode(JSON.stringify(body)) });
    const fresh = await ready({}, root);
    expect(await fresh.runtime.memory.list(OWNER)).toEqual([entry]);
    await zeroWrite(root, () => fresh.runtime.memory.update(entry.ref, { text: "A safe correction" }, condition()));
    await fresh.runtime.memory.remove(entry.ref, condition("forget"));
    expect(await fresh.runtime.memory.list(OWNER)).toEqual([]);
  });

  it("keeps legacy secret-bearing data readable and deletable without copying it into a new operation", async () => {
    const { runtime, root } = await ready();
    const entry = await runtime.memory.write(clean());
    const record = (await runtime.store.list({ kind: "memories" })).records[0]!;
    const body = JSON.parse(new TextDecoder().decode(await runtime.store.readSecure({ kind: "memories", id: record.id })));
    body.text = SECRET;
    // Public storage seeds an older-format fixture, not a second Memory writer in production.
    await runtime.store.commit({ kind: "memories", id: record.id, expectedVersion: record.version,
      metadata: record.metadata, secureBody: new TextEncoder().encode(JSON.stringify(body)) });
    const fresh = await ready({}, root);
    expect((await fresh.runtime.memory.list(OWNER))[0]!.text).toBe(SECRET);
    await zeroWrite(root, () => fresh.runtime.memory.setMeta(entry.ref, entry.meta, condition()));
    await zeroWrite(root, () => fresh.runtime.memory.pause(entry.ref, "unused", condition()));
    await fresh.runtime.memory.remove(entry.ref, condition("forget"));
    const erased = new TextDecoder().decode(await fresh.runtime.store.readSecure({ kind: "memories", id: record.id }));
    expect(erased).not.toContain(SECRET);
  });

  it("does not copy legacy creation input or candidate content into a new non-clearing write", async () => {
    const { runtime, root } = await ready();
    const entry = await runtime.memory.write({ ...clean(), mode: "reject", key: KEY, expectedVersion: 0, operationId: "create" });
    const candidate = await runtime.memoryCandidates.propose(clean(), { expectedVersion: 0, operationId: "propose-269" });
    for (const kind of ["memories", "memory-candidates"] as const) {
      const record = (await runtime.store.list({ kind })).records[0]!;
      const body = JSON.parse(new TextDecoder().decode(await runtime.store.readSecure({ kind, id: record.id })));
      if (kind === "memories") body.creationInput = JSON.stringify({ ...clean(), text: SECRET });
      else body.text = SECRET;
      await runtime.store.commit({ kind, id: record.id, expectedVersion: record.version,
        metadata: record.metadata, secureBody: new TextEncoder().encode(JSON.stringify(body)) });
    }
    const fresh = await ready({}, root);
    await fresh.runtime.memory.list(OWNER);
    await fresh.runtime.memoryCandidates.list(OWNER);
    await zeroWrite(root, () => fresh.runtime.memory.update(entry.ref, { text: "A safe correction" }, condition()));
    await zeroWrite(root, () => fresh.runtime.memoryCandidates.accept(candidate.ref, condition(), { text: "A safe correction" }));
    await zeroWrite(root, () => fresh.runtime.memoryCandidates.settleInto(candidate.ref,
      { ref: entry.ref, expectedVersion: 1, change: { text: "A safe correction" } }, { by: "person" }, condition()));
    await fresh.runtime.memory.remove(entry.ref, condition("forget"));
    const closed = await fresh.runtime.memoryCandidates.discard(candidate.ref, condition("discard"));
    expect(closed.state).toBe("discarded");
    await fresh.runtime.memoryCandidates.purge(candidate.ref, { expectedVersion: closed.version, operationId: "purge" });
    expect(await fresh.runtime.memoryCandidates.list(OWNER)).toEqual([]);
    const record = (await fresh.runtime.store.list({ kind: "memories" })).records[0]!;
    expect(new TextDecoder().decode(await fresh.runtime.store.readSecure({ kind: "memories", id: record.id }))).not.toContain(SECRET);
  });
});
