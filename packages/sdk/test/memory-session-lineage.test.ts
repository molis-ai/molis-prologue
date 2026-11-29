import { describe, expect, it } from "vitest";
import { mintRef } from "../src/kernel/core/index.js";
import { createMemoryAccess } from "../src/memory/core/access.js";
import { createMemoryStoreOwner } from "../src/memory/core/memory.js";
import { compileMemoryPolicy } from "../src/memory/core/policy.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = "memory.session-lineage", OWNER = { scope: "session" as const, owner: "parent" };
const parent = mintRef("session", "parent"), child = mintRef("session", "child"), stranger = mintRef("session", "stranger");

/** XC-P21: a same-lineage subagent reads its parent Session's memory; it never writes it and other Sessions stay closed. */
describe("Session memory across one subagent lineage", () => {
  const fixture = memoryFixture(APP, [OWNER], ["save", "read", "manage-read"]);
  const policy = compileMemoryPolicy(fixture.binding.policy, { appId: APP });
  const owner = createMemoryStoreOwner({ newId: () => "remembered", now: async () => 1000 });
  const access = (sessionRef: typeof parent, purpose: "management" | "task", sessionLineage?: readonly string[]) => createMemoryAccess({
    appId: APP, policy, now: async () => 1000, sessionState: async () => "active",
    authority: { async authorize(requests) {
      return requests.every((request) => request.appId === APP && (request.action === "read" || request.context.purpose === "management"));
    } },
    context: { consumer: purpose === "task" ? "test-agent" : "test-person", currentScene: "coding", purpose, sessionRef },
    ...(sessionLineage === undefined ? {} : { sessionLineage }),
  });

  it("reads the parent Session entry only through the Runtime-bound lineage", async () => {
    const entry = await owner.bind(access(parent, "management")).write({ ...OWNER, text: "parent fact", origin: "person", meta: { sessionRef: parent } });
    expect(await owner.bind(access(child, "task", [parent.id])).get(entry.ref, { readMode: "explicit" })).toMatchObject({ text: "parent fact" });
    await expect(owner.bind(access(child, "task")).get(entry.ref, { readMode: "explicit" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(owner.bind(access(stranger, "task", [child.id])).get(entry.ref, { readMode: "explicit" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  });

  it("never lets the child write into its parent Session", async () => {
    await expect(owner.bind(access(child, "management", [parent.id])).write({ ...OWNER, text: "child claim", origin: "person", meta: { sessionRef: parent } }))
      .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  });
});
