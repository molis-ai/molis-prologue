import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type MemoryAuthority, type MemoryAuthorizationRequest, type MemoryPolicyConfig,
  type MemoryReadMode, type MemoryReadRestriction, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { createMemoryAccess } from "../src/memory/core/access.js";
import { compileMemoryPolicy } from "../src/memory/core/policy.js";

const A = { scope: "user" as const, owner: "alice" };
const roots: string[] = [], runtimes: Runtime[] = [];
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function policy(modes: readonly MemoryReadMode[] = ["task", "explicit"]): MemoryPolicyConfig {
  return { version: 1, preset: "manual", taxonomy: { version: 1,
    scenes: { values: [{ id: "coding", label: "Coding" }], default: ["coding"] },
    kinds: { values: [{ id: "habit", label: "Habit" }, { id: "health", label: "Health" }], default: "habit" },
    lifecycles: { values: [{ id: "lasting", label: "Lasting", retention: "persistent" }], default: "lasting" },
  }, matrix: { default: { actions: ["write", "read"], formation: [], read: { modes, algorithm: "keyword" } },
    // The SDK's own matrix keeps health out of task reads; an App restriction can never put it back.
    rows: [{ id: "health-named-only", selector: { kinds: ["health"] }, read: { modes: ["explicit"] } }] } };
}

/**
 * The App answers each task read with its current, user-set preferences. With `everywhere` it also attaches them to
 * every management answer, writes and deletes included, which the SDK must ignore for anything but a user-facing read.
 */
async function setup(options: { policy?: MemoryPolicyConfig } = {}) {
  const root = mkdtempSync(join(tmpdir(), "prologue-read-restrictions-"));
  roots.push(root);
  const state: { restrictions?: unknown; everywhere?: boolean } = {};
  const asked: MemoryAuthorizationRequest[] = [];
  const authority: MemoryAuthority = {
    defaultContext: { consumer: "person", currentScene: "coding", purpose: "management" },
    async authorize(request) {
      asked.push(request);
      const applies = state.everywhere === true || request.context.purpose === "task";
      return { allowed: true, ...(applies && state.restrictions !== undefined ? { restrictions: state.restrictions as readonly MemoryReadRestriction[] } : {}) };
    },
  };
  const runtime = await createRuntime({ app: { appId: "test.read-restrictions", appVersion: "0.1.0" },
    host: createNodeHost({ storageRoot: root }), config: { memory: options.policy ?? policy() }, memoryAuthority: authority });
  runtimes.push(runtime);
  const habit = await runtime.memory.write({ ...A, text: "prefers tabs", origin: "person", meta: { kind: "habit", source: "said" } });
  const imported = await runtime.memory.write({ ...A, text: "prefers short replies", origin: "person", meta: { kind: "habit", source: "imported" } });
  const health = await runtime.memory.write({ ...A, text: "prefers low sugar", origin: "person", meta: { kind: "health", source: "said" } });
  const task = () => runtime.bindMemory({ consumer: "agent", currentScene: "coding", purpose: "task" }).memory;
  return { runtime, task, state, asked, habit, imported, health };
}
const ids = (entries: readonly { readonly ref: { readonly id: string } }[]) => entries.map((one) => one.ref.id).sort();

describe("an App decision's read restrictions narrow one operation", () => {
  it("hides a class marked none from list and recall, and refuses its named read", async () => {
    const { task, state, habit, imported, health } = await setup();
    // Without restrictions the matrix alone decides: health stays out of task reads but is readable when named explicitly.
    expect(ids(await task().list({ ...A }))).toEqual(ids([habit, imported]));
    expect(await task().get(health.ref, { readMode: "explicit" })).toMatchObject({ text: "prefers low sugar" });

    state.restrictions = [{ kinds: ["health"], read: "none" }, { sources: ["imported"], read: "none" }];
    expect(ids(await task().list({ ...A }))).toEqual(ids([habit]));
    expect(ids(await task().list({ ...A, readMode: "explicit" }))).toEqual(ids([habit]));
    const recalled = await task().recall({ receiptId: "r1", scopes: [A], text: "prefers" });
    expect(ids(recalled.hits.map((hit) => hit.entry))).toEqual(ids([habit]));
    await expect(task().get(health.ref, { readMode: "explicit" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(task().getMany([habit.ref, imported.ref])).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(await task().get(habit.ref)).toMatchObject({ text: "prefers tabs" });
  });

  it("reads a class marked explicit only when the operation names it in the explicit read mode", async () => {
    const { task, state, habit, imported, health } = await setup();
    state.restrictions = [{ kinds: ["habit"], sources: ["imported"], read: "explicit" }];
    // Range reads skip it in any mode, because a range read does not name the entry (health is the matrix's explicit-only).
    expect(ids(await task().list({ ...A }))).toEqual(ids([habit]));
    expect(ids(await task().list({ ...A, readMode: "explicit" }))).toEqual(ids([habit, health]));
    expect(ids((await task().recall({ receiptId: "r2", scopes: [A], text: "prefers" })).hits.map((hit) => hit.entry))).toEqual(ids([habit]));
    // A named read in task mode is refused; named and explicit is read.
    await expect(task().get(imported.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(await task().get(imported.ref, { readMode: "explicit" })).toMatchObject({ text: "prefers short replies" });
    const named = await task().recall({ receiptId: "r3", scopes: [A], readMode: "explicit",
      references: [{ ...A, ref: imported.ref }] });
    expect(ids(named.hits.map((hit) => hit.entry))).toEqual(ids([imported]));
  });

  it("ignores anything that would widen: the stricter of the SDK matrix and the restriction wins", async () => {
    const { task, state, habit, imported, health } = await setup({ policy: policy(["task"]) });
    // The matrix allows only task reads for habit and explicit-only for health; "explicit" adds no explicit read to habit.
    state.restrictions = [{ kinds: ["habit"], read: "explicit" }, { kinds: ["health"], read: "explicit", allow: ["task", "resident"] }];
    expect(await task().list({ ...A })).toEqual([]);
    await expect(task().get(habit.ref, { readMode: "explicit" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    // An unknown key is dropped; the rest still narrows health. A restriction for a kind the matrix hides adds nothing.
    await expect(task().get(health.ref)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    state.restrictions = [{ kinds: ["health"], read: "explicit" }];
    expect(ids(await task().list({ ...A }))).toEqual(ids([habit, imported]));
  });

  it("refuses the whole operation when the restrictions are malformed, without asking twice or crashing", async () => {
    const { task, state, asked } = await setup();
    const sparse: unknown[] = [];
    sparse[1] = { kinds: ["health"], read: "none" };
    for (const malformed of [{ kinds: ["health"], read: "none" }, [{ kinds: ["health"], read: "task" }], [{ read: "none", kinds: "health" }],
      [null], [{ read: "explicit", extra: ["x"] }], sparse]) {
      state.restrictions = malformed;
      const before = asked.length;
      await expect(task().list({ ...A })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      expect(asked.length - before).toBe(1);
    }
  });

  it("never narrows a write, delete or scope removal, even when the App attaches restrictions to every answer", async () => {
    const { runtime, state, habit, imported, health } = await setup();
    state.everywhere = true;
    state.restrictions = [{ kinds: ["health"], read: "none" }];
    // A management read is the App's choice: told so, the person's own list hides health too.
    expect(ids(await runtime.memory.list({ ...A }))).toEqual(ids([habit, imported]));
    // Writes and their own pre-reads are not narrowed: disable, resume, edit and remove the restricted entry.
    const paused = await runtime.memory.disable(health.ref, "user paused", { expectedVersion: health.version, operationId: "pause-health" });
    const resumed = await runtime.memory.resume(health.ref, { expectedVersion: paused.version, operationId: "resume-health" });
    const edited = await runtime.memory.update(health.ref, { text: "prefers no sugar" }, { expectedVersion: resumed.version, operationId: "edit-health" });
    expect(edited.text).toBe("prefers no sugar");
    // A scope removal previews and removes every entry, the restricted one included.
    const preview = await runtime.memory.previewScope({ ...A });
    expect(preview.count).toBe(3);
    expect(await runtime.memory.removeScope({ ...A, fingerprint: preview.fingerprint, operationId: "clear-alice" })).toHaveLength(3);
    state.restrictions = undefined;
    expect(await runtime.memory.list({ ...A })).toEqual([]);
    expect(await runtime.memory.get(health.ref)).toBeUndefined();
  });

  it("applies each operation's restrictions only to its own requests in a mixed batch", async () => {
    const appId = "test.read-restrictions";
    const asked: string[] = [];
    const access = createMemoryAccess({ appId, policy: compileMemoryPolicy(policy(), { appId, recallAlgorithms: ["keyword"] }), now: async () => 10,
      context: { consumer: "person", currentScene: "coding", purpose: "management" },
      authority: { authorize: async (request) => {
        asked.push(request.operation);
        // Only the management read carries a preference; the named explicit read carries none.
        return { allowed: true, ...(request.operation === "manage-read" ? { restrictions: [{ kinds: ["health"], read: "none" as const }] } : {}) };
      } } });
    const target = (id: string, kind: string) => ({ ref: { kind: "memory" as const, id, revision: 1 as const }, version: 1, status: "active" as const, ...A, kind,
      classification: { scenes: ["coding"], lifecycle: "lasting" }, createdAtMs: 1, identityKnown: true });
    const policies = await access.checkMany([{ action: "read", target: target("health-1", "health"), readMode: "explicit" },
      { action: "manage-read", target: target("habit-1", "habit") }]);
    expect(policies).toHaveLength(2);
    expect(asked.sort()).toEqual(["manage-read", "read"]);
    await expect(access.checkMany([{ action: "read", target: target("habit-2", "habit"), readMode: "explicit" },
      { action: "manage-read", target: target("health-2", "health") }])).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
  });

  it("keeps floor #5: a model's formal write or approval is refused before the App is asked", async () => {
    const { runtime, state, asked, habit } = await setup();
    state.restrictions = [];
    const view = runtime.bindMemory({ consumer: "agent", currentScene: "coding", purpose: "task" }).memory;
    const before = asked.length;
    await expect(view.write({ ...A, text: "model write", origin: "model" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(view.remove(habit.ref, { expectedVersion: habit.version, operationId: "model-remove" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(asked.length).toBe(before);
  });
});
