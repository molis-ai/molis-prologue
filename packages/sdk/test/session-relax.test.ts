import { sessionCommands } from "../src/session/core/index.js";
import { hostRows, openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import { type ContextCompactionRecord, type ModelEvent, type PrologueError } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { judgeObjective } from "../src/session/core/objective.js";

/** 113-7 R4-05: Session reads and writes that used to refuse a whole operation over one small deviation. */

const APP = { appId: "prologue.session-relax", appVersion: "0.1.0" };
const run = (id: string) => ({ kind: "run", id, revision: 1 }) as const;
const failure = (work: () => Promise<unknown>): Promise<PrologueError> =>
  work().then(() => { throw new Error("expected a failure"); }, (error: unknown) => error as PrologueError);

describe("fork summary", () => {
  it("merges consecutive text deltas into one reply and truncates a long generated summary instead of dropping it", async () => {
    let seen: readonly ContextCompactionRecord[] = [];
    const runtime = await openForInspection({ app: APP, host: createMemoryHost(), config: { session: { branchSummaryChars: 5 } },
      slots: { "context-compaction": { implementation: "test", version: "1.0.0", impl: async ({ older }) => { seen = older; return "summary-much-too-long"; } } } });
    try {
      const parent = await runtime.sessions.create();
      const events: ModelEvent[] = [{ type: "prompt", role: "user", text: "q", atMs: 1 },
        { type: "text-delta", text: "Hel" }, { type: "text-delta", text: "lo" },
        { type: "tool-result", callId: "c1", name: "read", text: "fact" },
        { type: "text-delta", text: "after" }, { type: "completed" }];
      await sessionCommands(parent).adoptRun(run("r1"), events);
      const { receipt } = await parent.fork({ inheritance: "all", summarise: true });
      expect(seen.map(one => [one.role, one.text])).toEqual([["assistant", "Hello"], ["tool", "read: fact"], ["assistant", "after"]]);
      expect(receipt.summary).toBe("summa");
    } finally { await runtime.shutdown(); }
  });
});

describe("objective", () => {
  it("uses config.session to limit the preview and condition count without losing the objective", async () => {
    const runtime = await openForInspection({ app: APP, host: createMemoryHost(), config: { session: { maxObjectiveChars: 4, maxObjectiveConditions: 1 } } });
    try {
      const session = await runtime.sessions.create();
      const check = { kind: "checks-passed", executable: "npm", argv: ["test"] } as const;
      expect((await failure(() => session.setObjective({ description: "two", conditions: [check, check] }))).code).toBe("SESSION_OBJECTIVE_INVALID");
      const description = "目标🙂说明很长";
      const saved = await session.setObjective({ description, conditions: [check] });
      expect(saved).toMatchObject({ description, descriptionPreview: { text: "目标🙂说", truncated: true } });
      expect(await session.objective()).toEqual(saved);
      const fitting = await session.setObjective({ description: "🙂🙂🙂🙂", conditions: [check] });
      expect(fitting.descriptionPreview).toBeUndefined();
      await expect(session.setObjective({ description, conditions: [{ kind: "changed-files", minimum: 0 }] }))
        .rejects.toMatchObject({ code: "SESSION_OBJECTIVE_INVALID" });
      expect(await session.objective()).toEqual(fitting);
    } finally { await runtime.shutdown(); }
  });

  it.each([true, false])("freezes nested conditions before queuing and on every read (ephemeral %s)", async ephemeral => {
    const runtime = await openForInspection({ app: APP, host: createMemoryHost() });
    try {
      const session = await runtime.sessions.create({ ephemeral });
      const paths = ["a.txt"], argv = ["test"];
      const saving = session.setObjective({ description: " verify ", conditions: [
        { kind: "changed-files", paths }, { kind: "checks-passed", executable: "npm", argv },
      ] });
      paths[0] = "other"; argv[0] = "other";
      const saved = await saving;
      for (const snapshot of [saved, await session.objective()]) {
        expect(snapshot?.description).toBe(" verify ");
        expect(snapshot?.conditions).toEqual([
          { kind: "changed-files", paths: ["a.txt"] }, { kind: "checks-passed", executable: "npm", argv: ["test"] },
        ]);
        for (const condition of snapshot!.conditions) {
          if (condition.kind === "verifier") throw Error("unexpected condition");
          const list = condition.kind === "changed-files" ? condition.paths : condition.argv;
          expect(Reflect.set(list!, "0", "other")).toBe(false);
        }
      }
      const objective = (await session.objective())!;
      const accepted = (value: string, arg: string) => judgeObjective({ objective, progressed: true, evidence: {
        changes: [{ path: value }], checks: [{ executable: "npm", argv: [arg], exitCode: 0, timedOut: false }],
      } }).mayFinish;
      expect(accepted("other", "other")).toBe(false);
      expect(accepted("a.txt", "test")).toBe(true);
    } finally { await runtime.shutdown(); }
  });

  it("an invalid count in stored data remains readable and replaceable without earning completion", async () => {
    const runtime = await openForInspection({ app: APP, host: createMemoryHost() });
    try {
      const session = await runtime.sessions.create();
      const key = { kind: "sessions", id: session.ref.id };
      const row = await hostRows(runtime).get(key);
      if (!row) throw new Error("expected persisted session");
      const objective = { description: "original", conditions: [{ kind: "changed-files", minimum: 0 }],
        state: "open", stalledTurns: 0, maxStalledTurns: 3 };
      await hostRows(runtime).commit({ ...key, expectedVersion: row.version, metadata: { ...row.metadata, objective } });
      const reopened = await runtime.sessions.open(session.ref);
      if (!reopened) throw new Error("session disappeared");
      const restored = await reopened.objective();
      expect(restored).toEqual(objective);
      if (!restored) throw new Error("missing objective");
      expect(() => judgeObjective({ objective: restored, progressed: false, evidence: { changes: [], checks: [] } }))
        .toThrowError(expect.objectContaining({ code: "SESSION_OBJECTIVE_INVALID" }));
      await reopened.closeObjective();
      expect((await reopened.objective())?.state).toBe("closed");
      await reopened.setObjective({ description: "changed", conditions: [{ kind: "changed-files" }] });
      expect((await session.objective())?.description).toBe("changed");
    } finally { await runtime.shutdown(); }
  });

  it("matches a command receipt by argv prefix only when asked, and compares arguments one by one", () => {
    const objective = (argvPrefix?: boolean) => ({ description: "d", state: "open" as const, stalledTurns: 0, maxStalledTurns: 3,
      conditions: [{ kind: "checks-passed" as const, executable: "npm", argv: ["test"], ...(argvPrefix === undefined ? {} : { argvPrefix }) }] });
    const evidence = (argv: readonly string[]) => ({ changes: [], checks: [{ executable: "npm", argv, exitCode: 0, timedOut: false }] });
    const met = (argvPrefix: boolean | undefined, argv: readonly string[]) =>
      judgeObjective({ objective: objective(argvPrefix), evidence: evidence(argv), progressed: true }).mayFinish;
    expect(met(undefined, ["test"])).toBe(true);
    expect(met(undefined, ["test", "--run"])).toBe(false);
    expect(met(true, ["test", "--run"])).toBe(true);
    expect(met(true, ["run", "test"])).toBe(false);
    // One argument containing a space is a different command from two arguments.
    expect(met(undefined, ["te st"])).toBe(false);
    expect(judgeObjective({ objective: { ...objective(), conditions: [{ kind: "checks-passed", executable: "npm", argv: ["a", "b"] }] },
      evidence: evidence(["a b"]), progressed: true }).mayFinish).toBe(false);
  });
});

describe("input queue", () => {
  it("isolates one damaged stored row: the rest queues and carries on, and the damaged row is kept on write-back", async () => {
    const runtime = await openForInspection({ app: APP, host: createMemoryHost() });
    try {
      const session = await runtime.sessions.create();
      await session.queueInput({ text: "first", key: "k1" });
      const id = session.ref.id;
      const record = (await hostRows(runtime).get({ kind: "inputs", id }))!;
      const body = JSON.parse(new TextDecoder().decode(await hostRows(runtime).readSecure({ kind: "inputs", id }))) as { inputRecords: unknown[] };
      body.inputRecords.push({ id: "damaged", state: "queued" });
      await hostRows(runtime).commit({ kind: "inputs", id, expectedVersion: record.version, metadata: record.metadata,
        secureBody: new TextEncoder().encode(JSON.stringify(body)) });

      expect((await session.inputQueue()).queued.map(one => one.text)).toEqual(["first"]);
      await session.queueInput({ text: "second" });
      expect((await session.queueInput({ text: "first", key: "k1" })).replayed).toBe(true);
      expect((await session.inputQueue()).queued.map(one => one.text)).toEqual(["first", "second"]);
      const after = JSON.parse(new TextDecoder().decode(await hostRows(runtime).readSecure({ kind: "inputs", id }))) as { inputRecords: { id: string }[] };
      expect(after.inputRecords.filter(one => one.id === "damaged")).toEqual([{ id: "damaged", state: "queued" }]);
    } finally { await runtime.shutdown(); }
  });
});

describe("deleteIfEmpty", () => {
  it("purges an unused Session in one step, repeatably; labels are not content", async () => {
    const runtime = await openForInspection({ app: APP, host: createMemoryHost() });
    try {
      for (const ephemeral of [false, true]) {
        const session = await runtime.sessions.create({ ephemeral });
        await session.updateMetadata({ title: "named but unused" });
        expect(await session.deleteIfEmpty()).toBe(true);
        expect(session.state).toBe("purged");
        expect(await session.deleteIfEmpty()).toBe(true);
        if (!ephemeral) expect(await runtime.sessions.open(session.ref)).toBeUndefined();
      }
    } finally { await runtime.shutdown(); }
  });

  it("leaves a Session with a run, an App entry or a queued input untouched", async () => {
    const runtime = await openForInspection({ app: APP, host: createMemoryHost() });
    try {
      for (const ephemeral of [false, true]) {
        const withRun = await runtime.sessions.create({ ephemeral });
        await sessionCommands(withRun).adoptRun(run("r1"), [{ type: "prompt", role: "user", text: "kept", atMs: 1 }, { type: "completed" }]);
        const withEntry = await runtime.sessions.create({ ephemeral });
        await withEntry.appendEntry({ key: "note", data: "kept" });
        const withInput = await runtime.sessions.create({ ephemeral });
        await withInput.queueInput({ text: "kept" });
        for (const session of [withRun, withEntry, withInput]) {
          expect(await session.deleteIfEmpty()).toBe(false);
          expect(session.state).toBe("active");
        }
        expect(await withRun.replay(run("r1"))).toHaveLength(2);
        expect(await withEntry.entries()).toHaveLength(1);
        expect((await withInput.inputQueue()).queued).toHaveLength(1);
      }
      const other = await runtime.sessions.create();
      const handle = (await runtime.sessions.open(other.ref))!;
      await other.purge(await other.previewPurge());
      // Another handle already purged it: the outcome is the same, so it reports success.
      expect(await handle.deleteIfEmpty()).toBe(true);
    } finally { await runtime.shutdown(); }
  });
});

describe("review follow-ups", () => {
  it("deleteIfEmpty on a non-empty Session does not invalidate a read already in flight", async () => {
    const runtime = await openForInspection({ app: APP, host: createMemoryHost() });
    try {
      for (const ephemeral of [true, false]) {
        const session = await runtime.sessions.create({ ephemeral });
        await session.appendEntry({ key: "note", data: "kept" });
        const reading = session.entries();
        expect(await session.deleteIfEmpty()).toBe(false);
        expect(await reading).toHaveLength(1);
      }
    } finally { await runtime.shutdown(); }
  });

  it("startAgentRun with session history refuses an archived Session before hooks, the loop or the idempotency commit", async () => {
    let invoked = 0, hooked = 0;
    const runtime = await openForInspection({ app: APP, host: createMemoryHost(), preset: "local-agent",
      slots: { "agent-loop": { version: "1", impl: async loop => { invoked++; loop.run.emit({ type: "completed" }); } } } });
    try {
      runtime.hooks.register({ id: "count", event: "prompt-submit", handler: () => { hooked++; return { kind: "allow" as const }; } });
      const session = await runtime.sessions.create();
      await session.archive();
      const credential = await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("fixture") } });
      const before = (await hostRows(runtime).list({ kind: "idempotency" })).records.length;
      const error = await failure(() => runtime.startAgentRun({ session, history: "session" as const,
        start: { protocol: "openai-compatible", endpoint: "https://example.com", credentialRef: credential.ref, model: "fixture", messages: [{ role: "user" as const, text: "continue" }] },
        agent: { idempotencyKey: "archived-start", mode: "plan" as const, toolNames: [], memory: { recall: false } } }));
      expect(error.code).toBe("SESSION_NOT_ACTIVE");
      expect({ invoked, hooked }).toEqual({ invoked: 0, hooked: 0 });
      expect((await hostRows(runtime).list({ kind: "idempotency" })).records).toHaveLength(before);
      // The read API stays available on the archived Session.
      expect((await session.conversation()).turns).toEqual([]);
    } finally { await runtime.shutdown(); }
  });

  it("clamps zero, negative and fractional limits instead of reusing sequence numbers or storing nothing", async () => {
    const runtime = await openForInspection({ app: APP, host: createMemoryHost(),
      config: { session: { maxEntries: 0, maxObjectiveChars: -3, maxObjectiveConditions: 0.5, branchSummaryChars: -1 } } });
    try {
      const session = await runtime.sessions.create();
      await session.appendEntry({ key: "k", data: 1 });
      const second = await session.appendEntry({ key: "k", data: 2 });
      expect(second.seq).toBe(2);
      expect((await session.entries()).map(one => one.seq)).toEqual([2]);
      const objective = await session.setObjective({ description: "目标", conditions: [{ kind: "changed-files" }] });
      expect(objective).toMatchObject({ description: "目标", descriptionPreview: { text: "目", truncated: true } });
      const { receipt } = await session.fork({ inheritance: "none", summary: "summary" });
      expect(receipt.summary).toBe("s");
    } finally { await runtime.shutdown(); }
  });
});
