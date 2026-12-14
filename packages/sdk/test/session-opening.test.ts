import { sessionCommands } from "../src/session/core/index.js";
import { expect, it } from "vitest";
import { buildExport, readExport, createRuntime, type ModelEvent, type SessionOpeningReader } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { boardOf } from "./support/boards.js";

const APP = { appId: "prologue.opening", appVersion: "1.0.0" };
const runRef = { kind: "run", id: "old-run", revision: 1 } as const;
const prompt = (text: string, extra: Partial<Extract<ModelEvent, { type: "prompt" }>> = {}): ModelEvent =>
  ({ type: "prompt", role: "user", text, atMs: 1, ...extra });
async function fixture(events: readonly ModelEvent[]) {
  const runtime = await createRuntime({ app: APP, host: createMemoryHost(), preset: "local-agent" });
  const session = await runtime.sessions.create();
  await sessionCommands(session).adoptRun(runRef, events);
  return { runtime, session };
}
const original: SessionOpeningReader = async () => ({ status: "original", user: ["caller"] });

it("projects only an unambiguous raw opening and retains identified input and later event order", async () => {
  const events: ModelEvent[] = [prompt("old clock", { role: "system" }), prompt("unknown before"),
    prompt("peer report", { source: "peer" }), prompt("caller"), prompt("unknown after"),
    prompt("carried", { steerId: "carry", carried: { from: "prior" } }),
    { type: "steer-applied", steerId: "carry" }, { type: "text-delta", text: "before tool" },
    { type: "tool-call", call: { id: "tool-1", name: "read", input: { path: "a.txt" } } },
    { type: "tool-result", callId: "tool-1", name: "read", text: "tool fact" },
    prompt("later supplement", { steerId: "steer", source: "app", original: { text: "person original", source: "person" } }),
    { type: "steer-read", steerIds: ["carry", "steer"], callId: "model-2" },
    { type: "text-delta", text: "after tool" }, { type: "completed" }];
  const f = await fixture(events);
  try {
    const raw = await f.session.conversation();
    const exported = await f.session.exportPackage();
    const projected = await f.session.conversation({ readOpening: async request => {
      expect(request).toEqual({ sessionRef: f.session.ref, runRef });
      expect(Object.isFrozen(request.runRef)).toBe(true);
      return { status: "original", user: ["caller"] };
    } });
    expect(projected.omittedOpenings).toEqual([{ sourceRun: runRef, omitted: 2, reason: "unattributed-opening" }]);
    const expected = raw.turns[0]!.entries.flatMap(entry => entry.kind === "user" && ["unknown before", "unknown after"].includes(entry.text)
      ? [] : [entry.kind === "user" && entry.text === "caller" ? { ...entry, source: "app" } : entry]);
    expect(projected.turns[0]!.entries).toEqual(expected);
    expect(projected.turns[0]!.user.find(item => item.text === "caller")).not.toHaveProperty("original");
    expect(await f.session.replay(runRef)).toEqual(events);
    expect(await f.session.conversation()).toEqual(raw);
    expect(await f.session.exportPackage()).toEqual(exported);
  } finally { await f.runtime.shutdown(); }
});

it.each(["equal", "not-applicable"] as const)("%s keeps the existing projection byte-for-byte", async mode => {
  const f = await fixture([prompt("caller"), prompt("typed peer", { source: "peer" }), { type: "completed" }]);
  try {
    const raw = await f.session.conversation();
    expect(await f.session.conversation({ readOpening: mode === "equal" ? original : async () => ({ status: "not-applicable" }) })).toEqual(raw);
  } finally { await f.runtime.shutdown(); }
});

it.each([
  { name: "unavailable", texts: ["caller"], reader: async () => ({ status: "unavailable" as const }) },
  { name: "error", texts: ["caller"], reader: async () => { throw new Error("PRIVATE ORIGINAL BODY"); } },
  { name: "missing caller", texts: ["unknown"], reader: original },
  { name: "invalid original", texts: ["caller"], reader: async () => ({ status: "original" as const, user: [undefined] }) },
])("$name refuses continuation before dispatch or start-key consumption", async ({ texts, reader }) => {
  let invoked = 0;
  const runtime = await createRuntime({ app: APP, host: createMemoryHost(), preset: "local-agent",
    slots: { "agent-loop": { version: "1", impl: async loop => { invoked++; loop.run.emit({ type: "completed" }); } } } });
  try {
    const session = await runtime.sessions.create();
    const events = [...texts.map(text => prompt(text)), { type: "completed" } as const];
    await sessionCommands(session).adoptRun(runRef, events);
    const credential = await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("fixture") } });
    const input = { session, history: "session" as const,
      readOpening: reader as SessionOpeningReader,
      start: { protocol: "openai-compatible", endpoint: "https://example.com", credentialRef: credential.ref, model: "fixture", messages: [{ role: "user" as const, text: "continue" }] },
      agent: { idempotencyKey: "opening-key", mode: "plan" as const, toolNames: [], memory: { recall: false } } };
    await expect(runtime.startAgentRun(input)).rejects.toMatchObject({ code: "SESSION_HISTORY_UNAVAILABLE", safeMessage: expect.not.stringContaining("PRIVATE") });
    expect(invoked).toBe(0); expect(await session.terminalRuns()).toEqual([runRef]);
    expect(await session.replay(runRef)).toEqual(events);
    // A corrected retry can use the same key: the failed history read did not consume it.
    input.readOpening = async () => ({ status: "not-applicable" });
    const handle = await runtime.startAgentRun(input);
    const ended = await new Promise<ModelEvent>(resolve => handle.run.subscribe(event => { if (event.type === "completed" || event.type === "failed") resolve(event); }));
    expect(ended.type).toBe("completed");
    expect(invoked).toBe(1);
  } finally { await runtime.shutdown(); }
});

it("sending the same words twice is not ambiguous: the earliest matching opening is the caller's, the rest are left out", async () => {
  let recipe = "";
  const runtime = await createRuntime({ app: APP, host: createMemoryHost(), preset: "local-agent",
    slots: { "agent-loop": { version: "1", impl: async loop => { recipe = JSON.stringify(loop.recipe); loop.run.emit({ type: "completed" }); } } } });
  try {
    const session = await runtime.sessions.create();
    const events = [prompt("caller"), prompt("extra"), prompt("caller"), { type: "completed" } as const];
    await sessionCommands(session).adoptRun(runRef, events);
    const credential = await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("fixture") } });
    const handle = await runtime.startAgentRun({ session, history: "session" as const, readOpening: original,
      start: { protocol: "openai-compatible", endpoint: "https://example.com", credentialRef: credential.ref, model: "fixture", messages: [{ role: "user" as const, text: "continue" }] },
      agent: { idempotencyKey: "opening-repeat", mode: "plan" as const, toolNames: [], memory: { recall: false } } });
    const ended = await new Promise<ModelEvent>(resolve => handle.run.subscribe(event => { if (event.type === "completed" || event.type === "failed") resolve(event); }));
    expect(ended.type).toBe("completed");
    expect(await session.replay(runRef)).toEqual(events);
    expect((await session.replay(handle.run.ref)).filter(event => event.type === "history-projected"))
      .toEqual([{ type: "history-projected", sourceRun: runRef, omitted: 2, reason: "unattributed-opening" }]);
    expect(recipe).not.toContain("extra");
    expect(recipe.match(/caller/g)).toHaveLength(1);
  } finally { await runtime.shutdown(); }
});

it("freezes this invocation's reader and keeps the custom loop's packed history and omission event", async () => {
  let wire = "";
  let entered!: () => void, release!: () => void;
  const atLoop = new Promise<void>(resolve => { entered = resolve; });
  const continueLoop = new Promise<void>(resolve => { release = resolve; });
  const runtime = await createRuntime({ app: APP, host: createMemoryHost(), preset: "local-agent",
    slots: { "agent-loop": { version: "1", impl: async loop => {
      wire = JSON.stringify(loop.recipe); entered(); await continueLoop;
      loop.run.emit({ type: "completed" });
    } } } });
  const session = await runtime.sessions.create();
  try {
    await sessionCommands(session).adoptRun(runRef, [prompt("unknown old addition"), prompt("caller"), { type: "completed" }]);
    const credential = await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("fixture") } });
    const input = { session, history: "session" as const, readOpening: original,
      start: { protocol: "openai-compatible", endpoint: "https://example.com", credentialRef: credential.ref, model: "fixture", messages: [{ role: "user" as const, text: "continue" }] },
      agent: { idempotencyKey: "frozen-reader", mode: "plan" as const, toolNames: [], memory: { recall: false } } };
    const pending = runtime.startAgentRun(input);
    input.readOpening = async () => ({ status: "not-applicable" });
    const handle = await pending;
    await Promise.race([atLoop, new Promise<never>((_resolve, reject) => handle.run.subscribe(event => { if (event.type === "failed" || event.type === "cancelled") reject(new Error(JSON.stringify(event))); }))]);
    expect(await session.readRunProgress(handle.run.ref)).toContainEqual({ type: "history-projected", sourceRun: runRef, omitted: 1, reason: "unattributed-opening" });
    release();
    await new Promise<void>(resolve => handle.run.subscribe(event => { if (event.type === "completed" || event.type === "failed") resolve(); })); expect(wire).toContain("caller"); expect(wire).not.toContain("unknown old addition");
    expect(await session.replay(handle.run.ref)).toContainEqual({ type: "history-projected", sourceRun: runRef, omitted: 1, reason: "unattributed-opening" });
    const { history: _history, ...withoutHistory } = input;
    await expect(runtime.startAgentRun(withoutHistory)).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
  } finally { await runtime.shutdown(); }
});


it("the omission event round-trips through public export, ignores extension keys and rejects invalid counts", () => {
  const notice = { type: "history-projected", sourceRun: runRef, omitted: 1, reason: "unattributed-opening" } as const;
  const exported = (event: unknown) => buildExport({ sessionId: "source", runs: [{ runId: "continuation", events: [event as ModelEvent, { type: "completed" }] }] });
  expect(readExport(exported(notice)).runs[0]!.events[0]).toEqual(notice);
  for (const invalid of [
    ...[-1, 0.5, Number.MAX_SAFE_INTEGER + 1, Infinity, NaN].map(omitted => ({ ...notice, omitted })),
    { ...notice, reason: "memory-forgotten" },
  ]) expect(() => readExport(exported(invalid))).toThrowError(expect.objectContaining({ code: "SESSION_EXPORT_INVALID" }));
  expect(readExport(exported({ ...notice, extension: "x", sourceRun: { ...runRef, extension: "y" } })).runs[0]!.events[0]).toMatchObject(notice);
});


it.each(["replace-reader", "remove-reader", "remove-history", "remove-history-and-reader"] as const)(
  "freezes history and reader before a valid collaboration's first await: %s", async change => {
    let recipe = "";
    const runtime = await createRuntime({ app: APP, host: createMemoryHost(), preset: "local-agent",
      slots: { "agent-loop": { version: "1", impl: async loop => { recipe = JSON.stringify(loop.recipe); loop.run.emit({ type: "completed" }); } } } });
    try {
      const session = await runtime.sessions.create();
      await sessionCommands(session).adoptRun(runRef, [prompt("UNATTRIBUTED_DURING_COLLAB"), prompt("caller"), { type: "text-delta", text: "OLD_REPLY" }, { type: "completed" }]);
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [
        { id: "root", title: "Continue the real step", dependsOn: [], onFailure: "block-for-human", assignee: session.ref },
      ] });
      const credential = await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("fixture") } });
      const input = { session, history: "session" as const, readOpening: original,
        collaboration: { board: board.ref.id, node: "root" },
        start: { protocol: "openai-compatible", endpoint: "https://example.com", credentialRef: credential.ref, model: "fixture", messages: [{ role: "user" as const, text: "continue the step" }] },
        agent: { idempotencyKey: "collaboration-opening", mode: "plan" as const, toolNames: [], memory: { recall: false } } };
      const pending = runtime.startAgentRun(input);
      // claimAtStart is the actual production await, before admission. No private hook or fake Session.
      if (change === "replace-reader") input.readOpening = async () => ({ status: "not-applicable" });
      if (change === "remove-reader" || change === "remove-history-and-reader") Reflect.deleteProperty(input, "readOpening");
      if (change === "remove-history" || change === "remove-history-and-reader") Reflect.deleteProperty(input, "history");
      const handle = await pending;
      const ended = await new Promise<ModelEvent>(resolve => handle.run.subscribe(event => { if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event); }));
      expect(ended.type).toBe("completed");
      expect(recipe).not.toContain("UNATTRIBUTED_DURING_COLLAB");
      for (const text of ["caller", "OLD_REPLY", "continue the step"]) expect(recipe).toContain(text);
      expect(await session.replay(handle.run.ref)).toContainEqual({ type: "history-projected", sourceRun: runRef, omitted: 1, reason: "unattributed-opening" });
      expect((await session.replay(runRef))[0]).toEqual(prompt("UNATTRIBUTED_DURING_COLLAB"));
    } finally { await runtime.shutdown(); }
  });
