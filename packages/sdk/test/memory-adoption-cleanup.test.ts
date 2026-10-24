import { describe, expect, it } from "vitest";
import { createMemoryAccess } from "../src/memory/core/access.js";
import { MemoryAdoptionCleanup } from "../src/memory/core/adoption-cleanup.js";
import { legacyMemoryRow } from "../src/memory/core/legacy-memory.js";

// The public Runtime always wires Session observation; this exercises an incomplete internal assembly.
describe("offline cleanup assembly", () => {
  it("requires Session observation even for an empty store, before scanning", async () => {
    let scans = 0, reads = 0;
    const access = createMemoryAccess({ appId: "cleanup-test", now: async () => 0,
      context: { consumer: "maintainer", currentScene: "legacy", purpose: "management" },
      authority: { authorize: async () => true, authorizeManagement: async () => ({ allowed: true }) },
    });
    const preview = new MemoryAdoptionCleanup({
      get: async () => { reads++; return undefined; },
      scan: async () => {
        scans++;
        return { rows: [], exhausted: true, scanned: 0, cost: { directoryEntries: 0, directoryEnumerations: 0,
          directoryTraversal: "bounded", metadataReads: 0, bodyReads: 0 } };
      },
    }, access, legacyMemoryRow);
    await expect(preview.run({ kind: "memory", scope: "user", owner: "alice" }, work => work()))
      .rejects.toMatchObject({ code: "RUNTIME_MODULE_UNAVAILABLE" });
    expect(scans).toBe(0); expect(reads).toBe(0);
  });
});
