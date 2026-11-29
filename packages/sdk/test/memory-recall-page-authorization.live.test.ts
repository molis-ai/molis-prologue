import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type ExactRef, type MemoryAuthority, type MemoryAuthorizationRequest, type MemoryPolicyConfig, type RecallQuery, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { withoutObservations } from "./support/node-host.js";
import { createMemoryAccess, memoryAccessTarget } from "../src/memory/core/access.js";
import { compileMemoryPolicy } from "../src/memory/core/policy.js";

// An Authority that answers each request on its own decides a scanned page in one call. Every entry is still
// presented to it, to the policy, to the lifecycle checks and to its Session proof; a refusal removes only that entry.
// An Authority without that method is asked one entry at a time, exactly as before, with the same Host calls.
const A = { scope: "user" as const, owner: "alice" };
const roots: string[] = [], runtimes: Runtime[] = [];
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function policy(): MemoryPolicyConfig {
  return { version: 1, preset: "manual", taxonomy: { version: 1,
    scenes: { values: [{ id: "coding", label: "Coding" }], default: ["coding"] },
    kinds: { values: [{ id: "fact", label: "Fact" }], default: "fact" },
    lifecycles: { values: [{ id: "lasting", label: "Lasting", retention: "persistent" },
      { id: "temporary", label: "Temporary", retention: "expiry" }, { id: "conversation", label: "Conversation", retention: "session" }], default: "lasting" },
  }, budgets: { maxScanned: 100, maxCandidates: 20, maxItems: 20, maxChars: 4000, timeoutMs: 5000 },
  matrix: { default: { actions: ["save", "read", "manage-read", "delete"], formation: [], read: { modes: ["task", "explicit"], algorithm: "keyword" } } } };
}
/** The same policy, compiled for a bare MemoryAccess with the reader wiring the Runtime would declare. */
const accessPolicy = () => compileMemoryPolicy(policy(), { appId: "test.app", recallAlgorithms: ["keyword"],
  enforcedBudgets: ["maxScanned", "maxCandidates", "maxItems", "maxChars", "timeoutMs"] });
type Batch = readonly MemoryAuthorizationRequest[];
const ids = (batch: Batch) => batch.map((one) => one.target.ref.id);
const sorted = (values: readonly string[]) => [...values].sort();
const isRead = (batch: Batch) => batch.length > 0 && batch.every((one) => one.action === "read" || one.action === "manage-read");
async function setup(options: { each?: boolean; indexed?: boolean; answer?: (batch: Batch) => unknown; during?: () => Promise<void> } = {}) {
  const root = mkdtempSync(join(tmpdir(), "prologue-recall-page-authorization-"));
  roots.push(root);
  const host = options.indexed ? createNodeHost({ storageRoot: root }) : withoutObservations(createNodeHost({ storageRoot: root }));
  const control = { denied: [] as string[], failWith: undefined as Error | undefined, refuseRecheck: 0, now: undefined as number | undefined };
  const calls = { single: [] as string[][], each: [] as string[][], current: [] as string[][], clock: 0 };
  const clock = host.readClock.bind(host);
  host.readClock = async () => { calls.clock += 1; const value = await clock(); return control.now === undefined ? value : { ...value, wallTimeMs: control.now }; };
  const allowed = (one: MemoryAuthorizationRequest) => one.target.scope === A.scope && one.target.owner === A.owner && !control.denied.includes(one.target.ref.id);
  const authority: MemoryAuthority = {
    defaultContext: { consumer: "person", currentScene: "coding", purpose: "management" },
    async authorize(batch) {
      if (isRead(batch)) { calls.single.push(ids(batch)); if (control.failWith) throw control.failWith; }
      return batch.every(allowed);
    },
    assertCurrent(batch) {
      if (!isRead(batch)) return;
      calls.current.push(ids(batch));
      // A non-undefined answer is a synchronous refusal of the whole recheck.
      if (control.refuseRecheck > 0 && batch.length > 1) { control.refuseRecheck -= 1; return false as unknown as void; }
    },
    async authorizeRecall() { return { allowed: true, storageCost: "visible" as const }; },
    ...(options.each ? { async authorizeEach(batch: Batch) {
      calls.each.push(ids(batch));
      await options.during?.();
      if (control.failWith) throw control.failWith;
      return (options.answer === undefined ? batch.map(allowed) : options.answer(batch)) as readonly boolean[];
    } } : {}),
  };
  const runtime = await createRuntime({ app: { appId: "test.recall-page-authorization", appVersion: "0.1.0" }, host,
    config: { memory: policy() }, memoryAuthority: authority });
  runtimes.push(runtime);
  const written: { ref: Awaited<ReturnType<Runtime["memory"]["write"]>>["ref"]; version: number }[] = [];
  for (let at = 0; at < 6; at += 1) {
    const entry = await runtime.memory.write({ ...A, text: `amber fact ${at}`, origin: "person" });
    written.push({ ref: entry.ref, version: entry.version });
  }
  const reset = () => { calls.single.length = 0; calls.each.length = 0; calls.current.length = 0; calls.clock = 0; };
  reset();
  const task = (sessionRef?: ExactRef<"session">) =>
    runtime.bindMemory({ consumer: "agent", currentScene: "coding", purpose: "task", ...(sessionRef === undefined ? {} : { sessionRef }) }).memory;
  const query = (changes: Partial<RecallQuery> = {}): RecallQuery => ({ receiptId: "page-grant", scopes: [A], text: "amber", ...changes });
  return { runtime, host, task, query, ids: written.map((one) => one.ref.id), written, calls, control, reset };
}
const hitIds = (result: { readonly hits: readonly { readonly entry: { readonly ref: { readonly id: string } } }[] }) => sorted(result.hits.map((hit) => hit.entry.ref.id));

describe("an Authority that answers each request decides a recall page in one call", () => {
  it("presents the whole scanned page once, needs no per-entry grant for candidates, and recalls the same entries", async () => {
    const { task, query, ids, calls } = await setup({ each: true });
    const result = await task().recall(query());
    expect(hitIds(result)).toEqual(sorted(ids));
    expect(calls.each.map(sorted), "one per-request call carries every scanned entry").toEqual([sorted(ids)]);
    expect(calls.single.filter((batch) => batch.length === 1), "no candidate needs a grant of its own").toEqual([]);
  });

  it("skips a refused entry alone, still in one call, and the combined recheck covers exactly the granted entries", async () => {
    const { task, query, ids, calls, control } = await setup({ each: true });
    control.denied.push(ids[2]!);
    const result = await task().recall(query());
    const granted = sorted(ids.filter((id) => id !== ids[2]));
    expect(hitIds(result)).toEqual(granted);
    expect(calls.each.map(sorted)).toEqual([sorted(ids)]);
    expect(calls.single.filter((batch) => batch.length === 1)).toEqual([]);
    expect(sorted(calls.current[0]!), "the page's one synchronous recheck carries the granted entries only").toEqual(granted);
    expect(calls.current.some((batch) => batch.includes(ids[2]!)), "a refused entry is never rechecked or delivered").toBe(false);
  });

  it("keeps entries aligned when a lifecycle refusal and an Authority refusal fall on different entries of one page", async () => {
    const f = await setup({ each: true });
    const wall = (await f.host.readClock()).wallTimeMs;
    const expiring = await f.runtime.memory.write({ ...A, text: "amber expiring", origin: "person",
      meta: { classification: { scenes: ["coding"], lifecycle: "temporary" }, expiresAtMs: wall + 10_000 } });
    f.reset();
    f.control.now = wall + 20_000;
    f.control.denied.push(f.ids[3]!);
    const result = await f.task().recall(f.query());
    expect(hitIds(result)).toEqual(sorted(f.ids.filter((id) => id !== f.ids[3])));
    expect(f.calls.each.map(sorted), "the expired entry is refused before the Authority is asked").toEqual([sorted(f.ids)]);
    expect(f.calls.each[0]).not.toContain(expiring.ref.id);
  });

  it("removes an entry whose lifetime ends while the Authority answers", async () => {
    let wall = 0, expire = false;
    const f = await setup({ each: true, during: async () => { if (expire) f.control.now = wall + 20_000; } });
    wall = (await f.host.readClock()).wallTimeMs;
    const expiring = await f.runtime.memory.write({ ...A, text: "amber expiring", origin: "person",
      meta: { classification: { scenes: ["coding"], lifecycle: "temporary" }, expiresAtMs: wall + 10_000 } });
    f.reset(); f.control.now = wall; expire = true;
    const result = await f.task().recall(f.query());
    expect(f.calls.each[0], "it was valid when asked").toContain(expiring.ref.id);
    expect(hitIds(result), "the second lifecycle check removes it alone").toEqual(sorted(f.ids));
  });

  it("removes a Session entry whose Session is archived while the Authority answers", async () => {
    let archive: (() => Promise<void>) | undefined;
    const f = await setup({ each: true, during: async () => { const change = archive; archive = undefined; await change?.(); } });
    const session = await f.runtime.sessions.create();
    const manager = f.runtime.bindMemory({ consumer: "manager", currentScene: "coding", purpose: "management", sessionRef: session.ref });
    const bound = await manager.memory.write({ ...A, text: "amber session note", origin: "person", meta: { classification: { scenes: ["coding"], lifecycle: "conversation" } } });
    f.reset();
    archive = () => session.archive();
    const result = await f.task(session.ref).recall(f.query());
    expect(f.calls.each[0], "it was valid when asked").toContain(bound.ref.id);
    expect((await f.runtime.sessions.open(session.ref))?.state).toBe("archived");
    expect(hitIds(result), "the archived Session's entry is not delivered; the rest are").toEqual(sorted(f.ids));
  });

  it("captures each Session proof before the first wait, so a Session changed during the answer is refused even if its state read is stale", async () => {
    let generation = 0;
    const session = { kind: "session", id: "s-1", revision: 1 } as const;
    const access = createMemoryAccess({ appId: "test.app", context: { consumer: "agent", currentScene: "coding", purpose: "task", sessionRef: session },
      policy: accessPolicy(), now: async () => 1000,
      sessionState: async () => "active", // A stale observation: archive already began and finished.
      captureSession: () => { const seen = generation; return () => seen === generation; },
      authority: { async authorize() { return true; },
        async authorizeEach(batch) { generation += 2; return batch.map(() => true); } } });
    const target = (id: string, bound: boolean) => memoryAccessTarget({ ref: { kind: "memory", id, revision: 1 }, version: 1, ...A, createdAtMs: 0,
      meta: { kind: "fact", classification: { scenes: ["coding"], lifecycle: bound ? "conversation" : "lasting" }, ...(bound ? { sessionRef: session } : {}) } });
    const answer = await access.checkEach!([{ action: "read", target: target("bound", true), readMode: "task" },
      { action: "read", target: target("plain", false), readMode: "task" }]);
    expect(answer.map((one) => one !== undefined), "only the Session-bound entry is refused").toEqual([false, true]);
  });

  it("keeps each answer at its own request when local, lifecycle and Authority refusals fall on different positions", async () => {
    const wall = 1_000_000;
    const access = createMemoryAccess({ appId: "test.app", context: { consumer: "agent", currentScene: "coding", purpose: "task" },
      policy: accessPolicy(), now: async () => wall,
      authority: { async authorize() { return true; },
        async authorizeEach(batch) { return batch.map((one) => one.target.ref.id !== "refused-by-authority"); } } });
    const target = (id: string, changes: { expiresAtMs?: number; scenes?: string[] } = {}) => memoryAccessTarget({ ref: { kind: "memory", id, revision: 1 },
      version: 1, ...A, createdAtMs: 0, meta: { kind: "fact", classification: { scenes: changes.scenes ?? ["coding"], lifecycle: changes.expiresAtMs === undefined ? "lasting" : "temporary" },
        ...(changes.expiresAtMs === undefined ? {} : { expiresAtMs: changes.expiresAtMs }) } });
    const request = (one: ReturnType<typeof target>) => ({ action: "read" as const, target: one, readMode: "task" as const });
    const answer = await access.checkEach!([request(target("expired", { expiresAtMs: wall - 1 })), request(target("kept-1")),
      request(target("refused-by-authority")), request(target("kept-2")), request(target("other-scene", { scenes: ["elsewhere"] }))]);
    expect(answer.map((one) => one !== undefined), "lifecycle, kept, Authority, kept, local policy").toEqual([false, true, false, true, false]);
  });

  it("exposes no per-request check when the Authority cannot answer per request", () => {
    const access = createMemoryAccess({ appId: "test.app", context: { consumer: "agent", currentScene: "coding", purpose: "task" },
      policy: accessPolicy(), now: async () => 1000, authority: { async authorize() { return true; } } });
    expect(access.checkEach).toBeUndefined();
  });

  it("falls back to one decision per entry when the combined synchronous recheck refuses", async () => {
    const { task, query, ids, calls, control } = await setup({ each: true });
    control.refuseRecheck = 1;
    const result = await task().recall(query());
    expect(hitIds(result)).toEqual(sorted(ids));
    expect(calls.each).toHaveLength(1);
    expect(sorted(calls.single.filter((batch) => batch.length === 1).map(([id]) => id!)), "every entry is then asked on its own").toEqual(sorted(ids));
  });

  it("asks one entry at a time when a page has a single eligible entry", async () => {
    const { task, query, ids, written, calls } = await setup({ each: true });
    const result = await task().recall(query({ exclude: written.slice(1) }));
    expect(hitIds(result)).toEqual([ids[0]]);
    expect(calls.each).toEqual([]);
    expect(calls.single.filter((batch) => batch.length === 1)).toContainEqual([ids[0]]);
  });

  it("refuses an answer that is not one boolean per request, and the recall fails without exposing anything", async () => {
    const answers: ((batch: Batch) => unknown)[] = [
      (batch) => batch.slice(1).map(() => true),
      (batch) => batch.map(() => "yes"),
      (batch) => new Array(batch.length),
      (batch) => Object.fromEntries(batch.map((_, at) => [at, true])),
      () => undefined,
    ];
    for (const answer of answers) {
      const { task, query } = await setup({ each: true, answer });
      expect(await task().recall(query())).toMatchObject({ outcome: "failed", hits: [], errorCode: "HOST_RESPONSE_INVALID" });
    }
  });

  it("does not turn an Authority failure into a skipped entry: the recall fails as with one grant per entry", async () => {
    for (const each of [true, false]) {
      const { task, query, control } = await setup({ each });
      control.failWith = new Error("authority unavailable");
      const result = await task().recall(query());
      expect(result).toMatchObject({ outcome: "failed", hits: [], attempts: [], errorCode: "MEMORY_RECALL_FAILED" });
      expect(JSON.stringify(result)).not.toContain("authority unavailable");
    }
  });

  it("is cancelled while the Authority answers: nothing is recalled", async () => {
    const controller = new AbortController();
    const { task, query, calls } = await setup({ each: true, during: async () => { controller.abort(); } });
    const result = await task().recall(query({ signal: controller.signal }));
    expect(calls.each).toHaveLength(1);
    expect(result).toMatchObject({ outcome: "cancelled", hits: [] });
  });

  it("an Authority without authorizeEach is asked one entry at a time, with the Host calls it made before", async () => {
    const { task, query, ids, calls, control } = await setup();
    control.denied.push(ids[4]!);
    const result = await task().recall(query());
    expect(hitIds(result)).toEqual(sorted(ids.filter((id) => id !== ids[4])));
    expect(sorted(calls.single.filter((batch) => batch.length === 1).map(([id]) => id!)), "each entry is asked on its own").toEqual(sorted(ids));
    // Pinned on main 1128126d with this same fixture: the old path's clock reads and Authority calls, unchanged.
    // If the recall path later changes its Host calls on purpose, re-measure on that main: copy this file into a checkout
    // of it, run this one test, and take the numbers from the failure's "Received".
    expect({ clock: calls.clock, authorize: calls.single.length, rechecks: calls.current.length }).toEqual(BEFORE_WITHOUT_EACH);
  });

  it("a management list on indexed storage decides each page in one call and drops only the refused entry", async () => {
    const { runtime, ids, calls, control } = await setup({ each: true, indexed: true });
    control.denied.push(ids[1]!);
    const listed = await runtime.memory.list({ ...A });
    expect(sorted(listed.map((entry) => entry.ref.id))).toEqual(sorted(ids.filter((id) => id !== ids[1])));
    expect(calls.each.length).toBeGreaterThan(0);
    expect(calls.single.filter((batch) => batch.length === 1), "no entry falls back to a grant of its own").toEqual([]);
  });
});
const BEFORE_WITHOUT_EACH = { clock: 39, authorize: 8, rechecks: 7 };
