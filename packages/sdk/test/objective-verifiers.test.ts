import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { expect, it } from "vitest";
import { projectInputReceipts, type ModelEvent, type ObjectiveVerifier, type ObjectiveVerifierInput, type Run,
  type CreateRuntimeInput, type Runtime } from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { boardOf } from "./support/boards.js";

const app = { appId: "independent.catalog", appVersion: "1.0.0" };
const check = { kind: "verifier", verifierId: "published" } as const;
const task = { description: "Publish a catalogue item", conditions: [check] };
function result(run: Run, events: ModelEvent[] = []) {
  return new Promise<ModelEvent>(resolve => run.subscribe(event => {
    events.push(event);
    if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event);
  }));
}
function gate() {
  let release!: () => void;
  const wait = new Promise<void>(r => { release = r; });
  return { wait, release };
}
async function catalog(input: {
  verifiers?: Record<string, ObjectiveVerifier>;
  boardAccess?: CreateRuntimeInput["boardAccess"];
  storageGuard?: CreateRuntimeInput["storageGuard"];
  first?: object;
  /** Why the first reply stopped. */
  finish?: string;
  onRequest?: (n: number) => Promise<void>;
} = {}) {
  const probe: MemoryHostPrepareProbe = {};
  const turns = Array.from({ length: 9 }, (_, i) => {
    const delta = i === 0 && input.first ? input.first : { content: "I am done" };
    const finish = i === 0 && input.finish ? { finish_reason: input.finish } : {};
    return { frames: [`data: ${JSON.stringify({ choices: [{ index: 0, delta, ...finish }] })}\n`, "data: [DONE]\n"] };
  });
  const host = createMemoryHost({ script: { turns } }, probe);
  const execute = host.executeModelNetwork.bind(host);
  if (input.onRequest) host.executeModelNetwork = async request => {
    await input.onRequest!(probe.prepareCount!);
    return execute(request);
  };
  const runtime = await openForInspection({ app, host, preset: "local-agent", network: { model: true },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    ...(input.verifiers && { objectiveVerifiers: input.verifiers }),
    ...(input.storageGuard && { storageGuard: input.storageGuard }),
    ...(input.boardAccess && { boardAccess: input.boardAccess }),
  });
  const credentialRef = (await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("sample") } })).ref;
  const session = await runtime.sessions.create();
  let sequence = 0;
  const start = (extra: Partial<Parameters<Runtime["startAgentRun"]>[0]> = {}) =>
    runtime.startAgentRun({ session,
      agent: { mode: "build", idempotencyKey: `publish-${++sequence}`, budget: { maxTurns: 8 } },
      start: { protocol: "openai-compatible", endpoint: "https://api.example.com/chat", model: "local", credentialRef,
        messages: [{ role: "user", text: "Publish the draft." }] }, ...extra });
  return { runtime, session, probe, start };
}

it("checks an actual application tool receipt without a root or board and cannot mutate the evidence", async () => {
  const first = { tool_calls: [{ index: 0, id: "publish-1", type: "function", function: { name: "publish", arguments: "{}" } }] };
  const seen: ObjectiveVerifierInput[] = [];
  let published = 0;
  const verifiers: Record<string, ObjectiveVerifier> = { published: input => {
    seen.push(input);
    return { status: published === 1 && input.evidence.writes.length === 1 ? "met" : "continue" };
  } };
  const { runtime, session, start } = await catalog({ verifiers, first });
  try {
    verifiers.published = () => ({ status: "stalled" });
    runtime.tools.register({ name: "publish", description: "Publish draft", effectKind: "local_write", timeoutMs: 2000,
      parameters: { type: "object", properties: {}, additionalProperties: false } });
    const params = { items: [{ id: 42 }] };
    const storing = session.setObjective({ ...task, conditions: [{ ...check, params, label: "published receipt" }] });
    params.items[0]!.id = 84;
    expect((await storing).conditions[0]).toMatchObject({ params: { items: [{ id: 42 }] } });
    const { run } = await start({ runTool: async () => { published++; return "recorded"; } });
    expect(await result(run)).toMatchObject({ type: "completed" });
    expect(seen).toHaveLength(1);
    const input = seen[0]!;
    expect(input).toMatchObject({ session: session.ref, run: run.ref, evidence: { changes: [], checks: [],
      writes: [{ kind: "local_write", toolCall: "publish-1", ref: { kind: "effect" } }] } });
    expect(input.board).toBeUndefined();
    expect(input.boundNode).toBeUndefined();
    for (const frozen of [(input.params as typeof params).items[0], input.run, input.session, input.evidence.writes[0]!.ref])
      expect(Object.isFrozen(frozen)).toBe(true);
    expect((await session.objective())?.state).toBe("met");
    expect(await result((await start({ session: await runtime.sessions.create() })).run)).toMatchObject({ type: "completed" });
    expect(seen).toHaveLength(1);
  } finally { await runtime.shutdown(); }
});

it.each(["missing", "throws", "invalid", "inherited"] as const)("keeps the objective open for %s checks", async mode => {
  const { runtime, session, start } = await catalog({ verifiers: mode === "missing" ? {} : {
    published: () => { if (mode === "throws") throw Error("private-user-data"); return { status: "bad" as "met" }; },
  } });
  try {
    const configured = mode === "inherited" ? { ...check, verifierId: "toString" } : check;
    await session.setObjective({ ...task, conditions: [configured] });
    const terminal = await result((await start()).run);
    expect(terminal).toMatchObject({ type: "failed", error: { code: "SESSION_OBJECTIVE_INVALID" } });
    expect(JSON.stringify(terminal)).not.toContain("private-user-data");
    expect(await session.objective()).toMatchObject({ state: "open", stalledTurns: 0 });
    for (const bad of [NaN, () => 1, { key: undefined }, new Date()]) {
      await expect(session.setObjective({ ...task, conditions: [{ ...check, params: bad as unknown as string }] }))
        .rejects.toMatchObject({ code: "SESSION_OBJECTIVE_INVALID" });
    }
  } finally { await runtime.shutdown(); }
});

it.each(["park", "stalled", "continue", "met"] as const)("prioritizes %s in mixed decisions", async status => {
  let count = 0;
  const statuses = ["met", "continue", "stalled", "park"] as const;
  const checks = statuses.slice(0, statuses.indexOf(status) + 1);
  const { runtime, session, start, probe } = await catalog({ verifiers: {
    published: ({ params }) => ({ status: ++count <= checks.length ? params as typeof status : "met" }),
  } });
  try {
    await session.setObjective({ ...task, conditions: checks.map(params => ({ ...check, params })) });
    const events: ModelEvent[] = [];
    expect(await result((await start()).run, events)).toMatchObject({ type: status === "stalled" ? "failed" : "completed" });
    expect(events.find(e => e.type === "objective-checked")).toMatchObject({ status });
    expect(probe.prepareCount).toBe(status === "continue" ? 2 : 1);
    expect(await session.objective()).toMatchObject({
      state: status === "park" ? "open" : status === "stalled" ? "stalled" : "met",
      ...(status === "park" && { stalledTurns: 0 }),
    });
  } finally { await runtime.shutdown(); }
});

it.each(["cancel", "close", "replace", "identical", "stop"] as const)("cannot write over %s", async action => {
  const entered = gate(), leave = gate();
  let signal: AbortSignal | undefined;
  const { runtime, session, start } = await catalog({ verifiers: { published: async input => {
    signal = input.signal; entered.release(); await leave.wait; return { status: "met" };
  } } });
  try {
    await session.setObjective(task);
    const other = (await runtime.sessions.open(session.ref))!;
    const { run, control } = await start();
    const finished = result(run);
    await Promise.race([finished, entered.wait]);
    expect(signal).toBeDefined();
    if (action === "cancel") await run.cancel();
    if (action === "stop") control.stop("stopped");
    if (action === "cancel" || action === "stop") {
      expect(await finished).toMatchObject({ type: "cancelled" });
      expect(signal!.aborted).toBe(true);
    }
    if (action === "close") await other.closeObjective();
    if (action === "replace" || action === "identical") await other.setObjective({ ...task, description: action === "identical" ? task.description : "New task" });
    leave.release();
    await finished;
    expect(await session.objective()).toMatchObject({ state: action === "close" ? "closed" : "open", stalledTurns: 0,
      description: action === "replace" ? "New task" : task.description });
  } finally { leave.release(); await runtime.shutdown(); }
});

it("parks before verification when input is pending, without billing another request", async () => {
  let called = 0;
  const { runtime, session, start, probe } = await catalog({ verifiers: { published: () => { called++; return { status: "met" }; } } });
  try {
    await session.setObjective({ ...task, maxStalledTurns: 1 });
    const held = await effectOwner(runtime).pendings.open({ kind: "text", why: "Which catalogue?", origin: { session: session.ref.id } }, await runtime.readClock());
    const events: ModelEvent[] = [];
    expect(await result((await start()).run, events)).toMatchObject({ type: "completed" });
    expect(events).toContainEqual({ type: "objective-checked", status: "park" });
    expect(await session.objective()).toMatchObject({ state: "open", stalledTurns: 0 });
    expect(called).toBe(0); expect(probe.prepareCount).toBe(1);
    await effectOwner(runtime).pendings.cancel(held.ref);
    expect(await result((await start()).run)).toMatchObject({ type: "completed" });
    expect(called).toBe(1);
  } finally { await runtime.shutdown(); }
});

it("advances only on changed verifier evidence", async () => {
  let n = 0;
  const { runtime, session, probe, start } = await catalog({ verifiers: { published: () => ({
    status: "continue", progressDigest: ++n === 1 ? "initial" : "progress",
  }) } });
  try {
    await session.setObjective({ ...task, maxStalledTurns: 2 });
    expect(await result((await start()).run)).toMatchObject({ type: "failed", error: { code: "SESSION_OBJECTIVE_STALLED" } });
    expect(probe.prepareCount).toBe(4);
    expect(await session.objective()).toMatchObject({ state: "stalled", stalledTurns: 2 });
  } finally { await runtime.shutdown(); }
});

it.each(["related", "unrelated", "other-assigned"] as const)("tracks only associated node updates (%s)", async which => {
  let update!: () => Promise<void>;
  const received: ObjectiveVerifierInput[] = [];
  const { runtime, session, probe, start } = await catalog({ verifiers: { published: input => {
    received.push(input);
    return { status: "continue" };
  } }, onRequest: async n => { if (n === 1) await update(); } });
  try {
    const node = { dependsOn: [], onFailure: "block-for-human" as const };
    const board = await boardOf(runtime.boards, { nodes: [
      { id: "mine", title: "Current", ...node, assignee: session.ref },
      { id: "other", title: "Elsewhere", ...node, ...(which === "other-assigned" && { assignee: session.ref }) },
    ] });
    update = async () => {
      const held = runtime.boards.get(board.ref);
      await runtime.boards.report({ ref: board.ref, expectedVersion: held.version, by: undefined,
        nodeId: which === "related" ? "mine" : "other", session: session.ref, note: "progress", atMs: 10, to: "running" });
    };
    await session.setObjective({ ...task, maxStalledTurns: 1 });
    const { run } = await start({ collaboration: { board: board.ref.id, node: "mine" } });
    expect(await result(run)).toMatchObject({ type: "failed", error: { code: "SESSION_OBJECTIVE_STALLED" } });
    expect(received[0]!.boundNode?.id).toBe("mine");
    expect(Object.isFrozen(received[0]!.boundNode?.reports)).toBe(true);
    expect(probe.prepareCount).toBe(which === "related" ? 2 : 1);
  } finally { await runtime.shutdown(); }
});

it("starts objective observation when another handle registers it during a run", async () => {
  let register!: () => Promise<unknown>;
  let calls = 0;
  const { runtime, session, start } = await catalog({ onRequest: async n => { if (n === 1) await register(); },
    verifiers: { published: () => { calls++; return { status: "met" }; } } });
  try {
    const other = (await runtime.sessions.open(session.ref))!;
    register = () => other.setObjective(task);
    expect(await result((await start()).run)).toMatchObject({ type: "completed" });
    expect(calls).toBe(1);
    expect((await session.objective())?.state).toBe("met");
  } finally { await runtime.shutdown(); }
});

it("accepts a new steer while a verifier is checking and resets accumulated stalls", async () => {
  const entered = gate(), leave = gate();
  let count = 0;
  const { runtime, session, start, probe } = await catalog({ verifiers: { published: async () => {
    if (++count === 2) { entered.release(); await leave.wait; }
    return { status: count === 2 ? "met" : "continue" };
  } } });
  try {
    await session.setObjective({ ...task, maxStalledTurns: 2 });
    const { run, control } = await start();
    const ended = result(run);
    await Promise.race([ended, entered.wait]);
    expect((await session.objective())?.stalledTurns).toBe(1);
    await control.steer({ text: "Please use the new title", key: "retitle" });
    leave.release();
    expect(await ended).toMatchObject({ type: "failed", error: { code: "SESSION_OBJECTIVE_STALLED" } });
    expect(probe.prepareCount).toBe(5);
  } finally { leave.release(); await runtime.shutdown(); }
});

it.each(["before", "in-flight"] as const)("honours revoked board access %s", async when => {
  let allow = true, checked = 0;
  const { runtime, session, start } = await catalog({ boardAccess: () => allow,
    onRequest: async () => { if (when === "before") allow = false; },
    verifiers: { published: () => {
      checked++;
      allow = false;
      return { status: "met" };
    } } });
  try {
    const board = await boardOf(runtime.boards, { nodes: [
      { id: "mine", title: "Current", dependsOn: [], onFailure: "block-for-human", assignee: session.ref },
    ] });
    await session.setObjective(task);
    const { run } = await start({ collaboration: { board: board.ref.id } });
    expect(await result(run)).toMatchObject({ type: "failed", error: { code: "TASKBOARD_ACCESS_DENIED" } });
    expect(checked).toBe(when === "before" ? 0 : 1);
    expect(await session.objective()).toMatchObject({ state: "open", stalledTurns: 0 });
  } finally { await runtime.shutdown(); }
});

it("cancels during the storage guard without writing the verdict", async () => {
  let assigned = false;
  const entering = gate(), leave = gate();
  const { runtime, session, start } = await catalog({ storageGuard: { beforeWrite: async ({ entries }) => {
    if (assigned && entries.some(entry => entry.kind === "sessions")) { entering.release(); await leave.wait; }
  } }, verifiers: { published: () => { assigned = true; return { status: "met" }; } } });
  try {
    await session.setObjective(task);
    const { run } = await start();
    const ended = result(run);
    expect(await Promise.race([entering.wait.then(() => "guard"), ended])).toBe("guard");
    const cancelled = run.cancel();
    leave.release();
    await cancelled;
    expect(await ended).toMatchObject({ type: "cancelled" });
    expect(await session.objective()).toMatchObject({ state: "open", stalledTurns: 0 });
  } finally { leave.release(); await runtime.shutdown(); }
});

it.each([true, false])("persists a steer reset before a verifier parks (interrupt=%s)", async interrupt => {
  const entered = gate(), leave = gate();
  let calls = 0;
  const { runtime, session, start } = await catalog({ verifiers: { published: async () => {
    if (++calls === 2) { entered.release(); await leave.wait; }
    return { status: calls === 3 ? "park" : "continue" };
  } } });
  try {
    await session.setObjective({ ...task, maxStalledTurns: 2 });
    const { run, control } = await start();
    const ended = result(run);
    expect(await Promise.race([entered.wait, ended])).toBeUndefined();
    await control.steer({ text: "Use a different title", key: "retitle", mode: interrupt ? "interrupt" : "next-boundary" });
    leave.release();
    expect(await ended).toMatchObject({ type: "completed" });
    const other = (await runtime.sessions.open(session.ref))!;
    expect(await other.objective()).toMatchObject({ state: "open", stalledTurns: 0 });
  } finally { leave.release(); await runtime.shutdown(); }
});

it("counts completed writes from this run when its objective is registered later", async () => {
  const first = { tool_calls: [{ index: 0, id: "before", type: "function", function: { name: "publish", arguments: "{}" } }] };
  let writes = 0;
  let register!: () => Promise<unknown>;
  const { runtime, session, start } = await catalog({ first, onRequest: async n => { if (n === 2) await register(); },
    verifiers: { published: input => ({ status: input.evidence.writes[0]?.toolCall === "before" ? "met" : "continue" }) } });
  try {
    runtime.tools.register({ name: "publish", description: "Publish", effectKind: "local_write", timeoutMs: 2000,
      parameters: { type: "object", properties: {}, additionalProperties: false } });
    const other = (await runtime.sessions.open(session.ref))!;
    register = () => other.setObjective({ ...task, maxStalledTurns: 1 });
    const { run } = await start({ runTool: async () => { writes++; return "ok"; } });
    expect(await result(run)).toMatchObject({ type: "completed" });
    expect((await session.objective())?.state).toBe("met");
    expect(writes).toBe(1);
  } finally { await runtime.shutdown(); }
});

it.each(["builtin", "verifier"] as const)("unrelated board writes during %s assessment cannot park this run", async kind => {
  let once = true, armed = false;
  let update!: () => Promise<unknown>;
  const { runtime, session, start } = await catalog({ verifiers: { published: async () => {
    if (once) { once = false; await update(); }
    return { status: "met" };
  } }, onRequest: async () => { armed = true; },
  storageGuard: { beforeWrite: async ({ entries }) => {
    if (armed && once && kind === "builtin" && entries.some(e => e.kind === "sessions")) { once = false; await update(); }
  } } });
  try {
    const node = { dependsOn: [], onFailure: "block-for-human" as const };
    const board = await boardOf(runtime.boards, { nodes: [
      { id: "mine", title: "Current", ...node, assignee: session.ref },
      { id: "other", title: "Elsewhere", ...node },
    ] });
    update = () => runtime.boards.report({ ref: board.ref, expectedVersion: runtime.boards.get(board.ref).version,
      by: undefined, session: session.ref, nodeId: "other", note: "progress", atMs: 10, to: "running" });
    await session.setObjective({ ...task, maxStalledTurns: 1, conditions: kind === "builtin" ? [{ kind: "changed-files" }] : [check] });
    const { run } = await start({ collaboration: { board: board.ref.id, node: "mine" } });
    expect(await result(run)).toMatchObject({ type: kind === "builtin" ? "failed" : "completed" });
    expect(once).toBe(false);
    expect((await session.objective())?.state).toBe(kind === "builtin" ? "stalled" : "met");
  } finally { await runtime.shutdown(); }
});

it.each(["close", "identical", "metadata"] as const)("rechecks only the goal owner between app checks (%s)", async edit => {
  let update!: () => Promise<unknown>;
  const seen: number[] = [];
  const { runtime, session, start } = await catalog({ verifiers: { published: async ({ params }) => {
    seen.push(params as number);
    if (params === 1) await update();
    return { status: "met" };
  } } });
  try {
    const value = { ...task, conditions: [1, 2].map(params => ({ ...check, params })) };
    await session.setObjective(value);
    const other = (await runtime.sessions.open(session.ref))!;
    update = () => edit === "close" ? other.closeObjective() :
      edit === "identical" ? other.setObjective(value) : other.updateMetadata({ favorite: true });
    const { run } = await start();
    expect(await result(run)).toMatchObject({ type: "completed" });
    expect(seen).toEqual(edit === "metadata" ? [1, 2] : [1]);
    expect(await session.objective()).toMatchObject({ state: edit === "metadata" ? "met" : edit === "close" ? "closed" : "open" });
    if (edit === "metadata") expect((await session.metadata()).favorite).toBe(true);
  } finally { await runtime.shutdown(); }
});

it.each(["park", "digest"] as const)("uses only the refreshed board verdict (%s)", async scenario => {
  let update!: () => Promise<unknown>;
  let calls = 0;
  const { runtime, session, start, probe } = await catalog({ verifiers: { published: async ({ board }) => {
    const current = board!.nodes.find(node => node.id === "other")!.state;
    if (++calls === (scenario === "park" ? 1 : 2)) await update();
    return scenario === "park"
      ? { status: current === "running" ? "met" : "park" }
      : { status: "continue", progressDigest: calls === 2 ? "stale" : "same" };
  } } });
  try {
    const node = { dependsOn: [], onFailure: "block-for-human" as const };
    const board = await boardOf(runtime.boards, { nodes: [
      { id: "mine", title: "Current", ...node, assignee: session.ref },
      { id: "other", title: "Elsewhere", ...node },
    ] });
    update = () => runtime.boards.report({ ref: board.ref, expectedVersion: runtime.boards.get(board.ref).version,
      by: undefined, session: session.ref, nodeId: "other", note: "progress", atMs: 10, to: "running" });
    await session.setObjective({ ...task, maxStalledTurns: 2 });
    const { run } = await start({ collaboration: { board: board.ref.id, node: "mine" } });
    expect(await result(run)).toMatchObject({ type: scenario === "park" ? "completed" : "failed" });
    expect((await session.objective())?.state).toBe(scenario === "park" ? "met" : "stalled");
    expect(probe.prepareCount).toBe(scenario === "park" ? 1 : 2);
    expect(calls).toBe(scenario === "park" ? 2 : 3);
  } finally { await runtime.shutdown(); }
});

it.each(["waiting", "park", "stalled", "stalled-late"] as const)("reads and answers what was said before it ends, exactly once (%s)", async how => {
  const started = gate();
  let say!: () => Promise<unknown>;
  const { runtime, session, start, probe } = await catalog({
    onRequest: async n => { if (n === 1 && how !== "stalled-late") { await started.wait; await say(); } },
    verifiers: { published: () => ({ status: how === "park" ? "park" : "stalled" }) } });
  try {
    await session.setObjective(task);
    // A question of this session is still open: the run parks by itself, before the application is asked.
    if (how === "waiting") await effectOwner(runtime).pendings.open({ kind: "text", why: "Which catalogue?", origin: { session: session.ref.id } }, await runtime.readClock());
    const carried = await session.queueInput({ text: "Said before the run" });
    const { run, control } = await start({ queued: "carry" });
    say = () => control.steer({ text: "Said during the last reply" });
    const events: ModelEvent[] = [];
    // After the verdict was stored, before the run is over.
    if (how === "stalled-late") run.subscribe(event => { if (event.type === "objective-checked") void say(); });
    const ended = result(run, events);
    started.release();
    expect(await ended).toMatchObject({ type: how === "stalled" ? "failed" : "completed",
      ...(how === "stalled" && { error: { code: "SESSION_OBJECTIVE_STALLED" } }) });
    expect(probe.prepareCount).toBe(2);
    expect(probe.bodies![1]).toContain("Said during the last reply");
    const receipts = projectInputReceipts(events);
    expect(receipts.map(one => [one.text, one.state])).toEqual([["Said before the run", "read"], ["Said during the last reply", "read"]]);
    expect(events.flatMap(event => event.type === "steer-read" ? event.steerIds : [])).toEqual([carried.inputId, receipts[1]!.steerId]);
    expect((await session.inputQueue()).queued).toEqual([]);
    expect(await result((await start({ queued: "carry", history: "session" })).run)).toMatchObject({ type: "completed" });
    for (const words of ["Said before the run", "Said during the last reply"]) expect(probe.bodies![2]!.split(words)).toHaveLength(2);
    if (how.startsWith("stalled")) expect((await session.objective())?.state).toBe("stalled");
  } finally { started.release(); await runtime.shutdown(); }
});

it.each(["park", "stalled"] as const)("leaves what came late in the queue when no turn is left to answer it (%s)", async status => {
  const started = gate();
  let say!: () => Promise<unknown>;
  const { runtime, session, start, probe } = await catalog({
    onRequest: async n => { if (n === 1 && status === "park") { await started.wait; await say(); } }, verifiers: { published: () => ({ status }) } });
  try {
    await session.setObjective(task);
    const { run, control } = await start({ agent: { mode: "build", idempotencyKey: "last-turn", budget: { maxTurns: 1 } } });
    say = () => control.steer({ text: "Said during the last reply" });
    const events: ModelEvent[] = [];
    // A stalled verdict is only reached with nothing queued: the words come right behind it.
    if (status === "stalled") run.subscribe(event => { if (event.type === "objective-checked") void say(); });
    const ended = result(run, events);
    started.release();
    expect(await ended).toMatchObject(status === "park" ? { type: "completed" } : { type: "failed", error: { code: "SESSION_OBJECTIVE_STALLED" } });
    expect(probe.prepareCount).toBe(1);
    expect((await session.inputQueue()).queued.map(one => one.text)).toEqual(["Said during the last reply"]);
  } finally { started.release(); await runtime.shutdown(); }
});

it.each(["held", "cut off"] as const)("the person's words come last: nothing the runtime had to say follows them (%s)", async why => {
  const started = gate();
  let say!: () => Promise<unknown>;
  let checks = 0;
  const { runtime, session, start, probe } = await catalog({
    ...(why === "cut off" && { finish: "length" }),
    onRequest: async n => { if (n === 1) { await started.wait; await say(); } },
    verifiers: { published: () => ({ status: ++checks > 2 ? "met" : "continue" }) } });
  try {
    if (why === "held") await session.setObjective(task);
    const { run, control } = await start();
    say = () => control.steer({ text: "Never mind that. What time is it?" });
    const ended = result(run);
    started.release();
    expect(await ended).toMatchObject({ type: "completed" });
    const { messages } = JSON.parse(probe.bodies![1]!) as { messages: { role: string; content: string }[] };
    expect(messages.at(-1)).toEqual({ role: "user", content: "Never mind that. What time is it?" });
    // It still has to be done: the check says so again after the reply to them.
    if (why === "held") expect(probe.bodies![2]).toContain("The objective still needs");
  } finally { started.release(); await runtime.shutdown(); }
});
