import { describe, expect, it } from "vitest";
import { MemoryPurgePreview } from "../src/memory/core/purge-preview.js";
import { createMemoryAccess, memoryAccessTarget } from "../src/memory/core/access.js";
import { decodeMemoryRow, restoreMemoryEntry, type MemoryRowStore, type MemoryScope, type MemoryStoredRow } from "../src/memory/core/memory-record.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const owner = { scope: "user" as const, owner: "person" };
const fixture = memoryFixture("preview-internal", [owner], ["delete", "manage-read"]);
const cost = { directoryEntries: 1, directoryEnumerations: 1, directoryTraversal: "bounded" as const, metadataReads: 1, bodyReads: 0 };
const decodeRow = async (row: MemoryStoredRow, scope: { scope: MemoryScope; owner: string }) => {
  const value = await decodeMemoryRow(row, scope);
  return { value, target: memoryAccessTarget(restoreMemoryEntry(value), value.deletedIdentity) };
};
// Faulty/incomplete Port assemblies are intentionally isolated from the real Node consumer tests.
const preview = (scanValidated?: MemoryRowStore["scanValidated"]) => new MemoryPurgePreview(scanValidated === undefined ? undefined : { scanValidated, get: async () => undefined },
  createMemoryAccess({ appId: fixture.binding.appId, context: fixture.binding.context, authority: fixture.memoryAuthority, now: async () => 1 }), decodeRow);

describe("purge preview bounded Port failures", () => {
  it("does not replace a missing persistent scanner with an empty complete result", async () => {
    await expect(preview().run({ ...owner, kind: "memory" }, work => work())).rejects.toMatchObject({ code: "RUNTIME_MODULE_UNAVAILABLE" });
  });
  it("does not treat an older ordinary scanner as validated coverage", async () => {
    let calls = 0;
    const store = { get: async () => undefined, scan: async () => { calls++; return { rows: [], scanned: 0, exhausted: true, cost }; } };
    const scanner = new MemoryPurgePreview(store,
      createMemoryAccess({ appId: fixture.binding.appId, context: fixture.binding.context, authority: fixture.memoryAuthority, now: async () => 1 }), decodeRow);
    await expect(scanner.run({ ...owner, kind: "memory" }, work => work())).rejects.toMatchObject({ code: "RUNTIME_MODULE_UNAVAILABLE" });
    expect(calls).toBe(0);
  });
  it("returns an empty non-exhausted page, then rejects a nonadvancing continuation", async () => {
    const scanner = preview(async () => ({ rows: [], scanned: 1, exhausted: false, cursor: "same", cost }));
    const first = await scanner.run({ ...owner, kind: "memory", limit: 1 }, work => work());
    expect(first).toMatchObject({ outcome: "completed", items: [], exhausted: false }); expect(first.cursor).toBeDefined();
    await expect(scanner.run({ ...owner, kind: "memory", limit: 1, cursor: first.cursor! }, work => work()))
      .rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });
  });
  it("rejects a scanner that exceeds the existing per-page limit", async () => {
    await expect(preview(async () => ({ rows: [], scanned: 2, exhausted: true, cost }))
      .run({ ...owner, kind: "memory", limit: 1 }, work => work())).rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });
  });
});
