import { sessionCommands } from "../src/session/core/index.js";
import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { DatabaseSync } from "node:sqlite";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createSameModelCompactor, projectInputReceipts, type ExactRef, type ModelEvent, type Run, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { boardOf } from "./support/boards.js";
import { runBoardOf } from "../src/composition/core/runtime-handle.js";

/**
 * 等人回答的那一跑活过正常关机（[切片](../../../docs/slices/ask-user-parked-restart.md)）的真实 Host 证据：真实 Node Host、
 * 真实磁盘、本机回环的真实 HTTP 模型流；两次写之间的崩溃用写盘失败注入，崩溃孤儿用真实子进程强杀。
 */

const APP = { appId: "prologue.ask-user-parked.live", appVersion: "0.1.0" };
const CHILD = fileURLToPath(new URL("./fixtures/run-recovery-child.mjs", import.meta.url));
const QUESTION = "Should the tests run before the release?";
const ANSWER = "Yes, run them on staging first.";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const frame = (text: string) => `data: ${JSON.stringify({ model: "scripted", choices: [{ delta: { content: text } }] })}\n\n`;
const toolFrame = (id: string, name: string, args: unknown) =>
  `data: ${JSON.stringify({ model: "scripted", choices: [{ delta: { tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }] } }] })}\n\n`;

const closers: (() => Promise<void> | void)[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** 回环上的模型：第一次请求问一道题（`ask-user`），之后的请求说一句就结束。请求体都留着。 */
async function modelServer(questions?: readonly unknown[], purpose?: "information" | "person", afterAnswer?: () => string) {
  const bodies: string[] = [];
  const server: Server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const n = bodies.length;
    bodies.push(raw);
    response.writeHead(200, { "content-type": "text/event-stream" });
    const message = n === 0 ? toolFrame("ask-1", "ask-user", { why: QUESTION, ...(questions && { questions }), ...(purpose && { purpose }) })
      : n === 1 && afterAnswer ? afterAnswer() : frame("Understood.");
    response.end(`${message}data: [DONE]\n\n`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the model has no address");
  closers.push(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  return { bodies, endpoint: `http://127.0.0.1:${address.port}/chat` };
}

/** 一个 Home：真实盘。`writes` 数这个 Runtime 往盘上写了几次；`failBatch` 让下一笔多条的写失败一次（崩在两次写之间，或那一笔写到一半）。 */
function home() {
  const dir = mkdtempSync(join(tmpdir(), "prologue-ask-parked-"));
  dirs.push(dir);
  mkdirSync(join(dir, "project"));
  return { dir, storageRoot: join(dir, "store"), project: join(dir, "project") };
}

async function openRuntime(storageRoot: string, options: { readonly pendingUnavailable?: () => boolean; readonly onPark?: () => Promise<void>; readonly beforeModelDispatch?: () => Promise<void>; readonly ttlMs?: number; readonly loseWrite?: () => void; readonly maxOtherChars?: number; readonly mandatoryOnly?: boolean; readonly app?: typeof APP; readonly storageGuard?: Parameters<typeof openForInspection>[0]["storageGuard"] } = {}) {
  const actual = createNodeHost({ storageRoot, ...(options.beforeModelDispatch && { beforeModelDispatch: options.beforeModelDispatch }) });
  const probe = { writes: 0, loseAnswerReceipt: false, log: [] as string[][], failBatch: false as false | "before" | "partway" };
  const storage = actual.storage;
  const writes = new Set<PropertyKey>(["commit", "commitBatch", "remove", "purge", "discard"]);
  const counted = new Proxy(storage, {
    get(target, name) {
      const value = Reflect.get(target, name, target) as unknown;
      if (typeof value !== "function") return value;
      const bound = (value as (...args: unknown[]) => unknown).bind(target);
      if (name === "readSecure" && options.pendingUnavailable) return async (input: { kind: string }) => {
        if (input.kind.endsWith("~pendings") && options.pendingUnavailable?.()) throw new Error("pending storage temporarily unavailable");
        return bound(input);
      };
      if (options.mandatoryOnly && name === "commitGuarded") return undefined;
      if (name === "commitGuarded") {
        return async (records: readonly { kind: string }[], current: () => void) => {
          const saved = await bound(records, () => {
            current();
            probe.writes++;
            probe.log.push(records.map(one => one.kind));
          });
          if (probe.loseAnswerReceipt && records.length === 1 && records[0]?.kind.endsWith("pendings")) {
            probe.loseAnswerReceipt = false;
            throw new Error("committed but reply lost");
          }
          return saved;
        };
      }
      if (!writes.has(name)) return bound;
      return async (...args: unknown[]) => {
        if (name === "commit" && (args[0] as { metadata?: { parked?: unknown } }).metadata?.parked) await options.onPark?.();
        probe.writes += 1;
        const batch = name === "commitBatch" ? (args[0] as readonly { kind: string }[]) : [args[0] as { kind: string }];
        probe.log.push(batch.map((one) => one.kind));
        if (name === "commitBatch" && probe.failBatch !== false && (args[0] as readonly unknown[]).length > 1) {
          const mode = probe.failBatch;
          probe.failBatch = false;
          // Seed the complete queue mutation without the terminal. The original queue now spans rows and a header.
          if (mode === "partway") {
            const rows = (args[0] as Parameters<typeof target.commitBatch>[0]).filter(row =>
              row.kind.endsWith("~inputs") || row.kind.includes("~inputs."));
            expect(rows.some(row => row.kind.endsWith("~inputs"))).toBe(true);
            expect(rows.some(row => row.kind.includes("~inputs."))).toBe(true);
            await target.commitBatch(rows);
          }
          throw new Error("injected: the process went down during this write");
        }
        return bound(...args);
      };
    },
  });
  const host = { ...actual, storage: counted, ...(options.loseWrite && { applyPatch: async (patch: Parameters<typeof actual.applyPatch>[0]) => {
    await actual.applyPatch(patch);
    options.loseWrite!();
    return new Promise<never>(() => undefined);
  } }) };
  const runtime = await openForInspection({
    app: options.app ?? APP,
    host,
    preset: "local-agent",
    network: { model: true, loopback: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }, { source: "user", effect: "allow", match: { what: "path" as const, under: [] } }],
    ...(options.storageGuard && { storageGuard: options.storageGuard }),
    config: { tool: { ...(options.ttlMs === undefined ? {} : { inputWaitTtlMs: options.ttlMs }),
      ...(options.maxOtherChars === undefined ? {} : { questionnaire: { maxOtherChars: options.maxOtherChars } }) } },
  });
  let down = false;
  const shutdown = async () => {
    if (down) return;
    down = true;
    await runtime.shutdown();
  };
  closers.push(shutdown);
  return { runtime, probe, shutdown };
}

/** 凭据与目录先备好，这样「拒绝时什么都不写」数的只是开跑本身。 */
const prepared = new WeakMap<Runtime, Map<string, { credentialRef: ExactRef<"credential">; rootRef: ExactRef<"authorized-root"> }>>();
async function prepare(runtime: Runtime, project: string) {
  const mine = prepared.get(runtime) ?? new Map();
  prepared.set(runtime, mine);
  if (!mine.has(project)) {
    mine.set(project, {
      credentialRef: (await runtime.credentials.write({ label: "scripted", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref,
      rootRef: (await runtime.workspace.authorize({ path: project })).ref,
    });
  }
  return mine.get(project)!;
}

async function start(runtime: Runtime, endpoint: string, project: string, session: ExactRef<"session">, key: string, queued?: "carry", collaboration?: { board: string; node: string }) {
  const { credentialRef, rootRef } = await prepare(runtime, project);
  const opened = await runtime.sessions.open(session);
  if (opened === undefined) throw new Error("the session is not on this Runtime");
  return runtime.startAgentRun({
    session: opened, rootRef,
    ...(collaboration && { collaboration }),
    start: { protocol: "openai-compatible", endpoint, credentialRef, model: "scripted", messages: [{ role: "user", text: "Prepare the release." }] },
    agent: { idempotencyKey: key, mode: "build", toolNames: ["ask-user"] },
    ...(queued === undefined ? {} : { queued, history: "session" as const }),
  });
}

function until(run: Run, type: ModelEvent["type"]): Promise<Extract<ModelEvent, { type: typeof type }>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${type}`)), 10_000);
    run.subscribe((event) => {
      if (event.type === type) { clearTimeout(timer); resolve(event as never); }
    });
  });
}

/** 第一个 Runtime 问出一道题，然后正常关机。`onBoard` 时这一跑是板上一步的尝试（App 在开跑后把它绑上）；`losesWrite` 时关机那一刻它名下有一笔写落了盘、没等到回执。 */
async function askThenShutDown(options: { readonly losesWrite?: true; readonly ttlMs?: number; readonly onBoard?: true; readonly questions?: readonly unknown[]; readonly earlier?: string } = {}) {
  const where = home();
  const model = await modelServer(options.questions);
  const written = Promise.withResolvers<void>();
  const first = await openRuntime(where.storageRoot, { ...options, ...(options.losesWrite && { loseWrite: written.resolve }) });
  const opened = await first.runtime.sessions.create(), session = opened.ref;
  if (options.earlier !== undefined) {
    const { credentialRef } = await prepare(first.runtime, where.project);
    await until(await sessionCommands(opened).startRun({ protocol: "openai-compatible", endpoint: model.endpoint, credentialRef, model: "scripted", messages: [{ role: "user", text: "Look at the draft." }] },
      async ({ emit }) => { emit({ type: "text-delta", text: options.earlier! }); emit({ type: "completed" }); }), "completed");
  }
  const { run } = await start(first.runtime, model.endpoint, where.project, session, "ask-once");
  const asked = await until(run, "awaiting-input") as Extract<ModelEvent, { type: "awaiting-input" }>;
  let board: ExactRef<"task-board"> | undefined;
  if (options.onBoard) {
    const boards = runBoardOf(first.runtime);
    board = (await boardOf(boards, { nodes: [{ id: "release", title: "prepare the release", dependsOn: [], onFailure: "block-for-human", assignee: session }] })).ref;
    await boards.beginAttempt({ ref: board, nodeId: "release", attempt: { session, run: run.ref, requestKey: "start:release" }, atMs: Date.now() });
    await boards.transition({ ref: board, nodeId: "release", to: "running" });
  }
  if (options.losesWrite) {
    writeFileSync(join(where.project, "value.txt"), "before\n");
    const { rootRef } = await prepare(first.runtime, where.project);
    const mutator = first.runtime.createMutator({ rootRef, mode: "build", sessionId: session.id, runId: () => run.ref.id });
    void mutator.applyPatch(await mutator.preparePatch({ path: "value.txt", nextText: "after\n" }), await first.runtime.readClock()).catch(() => undefined);
    await written.promise;
  }
  const seen: ModelEvent[] = [];
  run.subscribe((event) => seen.push(event));
  await first.shutdown();
  return { ...where, model, session, run: run.ref, pending: asked.pendingRef, oldRun: run, oldSeen: seen, old: first, board };
}

const releaseStep = (runtime: Runtime, board: ExactRef<"task-board">) => runtime.boards.get(board).nodes.find((one) => one.id === "release")!;

it.each(["live", "parked", "person", "unspecified", "race", "cancel", "closed", "resume", "archive-parent", "archive-child", "reassign"] as const)("only a direct parent supplies facts, preserving answer provenance (%s)", async path => {
  const where = home();
  let host = await openRuntime(where.storageRoot);
  const parent = (await host.runtime.sessions.create()).ref, child = (await host.runtime.sessions.create()).ref;
  const other = (await host.runtime.sessions.create()).ref;
  const { ref: board } = await boardOf(host.runtime.boards, { nodes: [
    { id: "main", title: "survey", dependsOn: [], onFailure: "block-for-human", assignee: parent },
    { id: "part", parent: "main", title: "region", dependsOn: [], onFailure: "block-for-human", assignee: child },
    { id: "else", title: "independent", dependsOn: [], onFailure: "block-for-human", assignee: other },
  ] });
  const launch = async (who: typeof child, node: string, endpoint: string) => {
    const { run } = await start(host.runtime, endpoint, where.project, who, node, undefined, { board: board.id, node });
    const { pendingRef } = await until(run, "awaiting-input") as Extract<ModelEvent, { type: "awaiting-input" }>;
    return { run, pendingRef };
  };
  const model = await modelServer(undefined, path === "unspecified" ? undefined : path === "person" ? "person" : "information", path !== "resume" ? undefined : () =>
    toolFrame("report", "board-report", { board: board.id, version: host.runtime.boards.get(board).version, node: "part", state: "succeeded", note: "done" }));
  const part = await launch(child, "part", model.endpoint);
  const sent = JSON.parse(model.bodies[0]!) as { tools: { function: { name: string; parameters: unknown } }[] };
  expect(sent.tools.find(t => t.function.name === "ask-user")?.function.parameters).toMatchObject({
    required: ["why", "purpose"], properties: { purpose: { enum: ["information", "person"] } },
  });
  const cold = path === "parked" || path === "resume";
  if (cold) {
    await host.shutdown();
    host = await openRuntime(where.storageRoot);
  }
  const { runtime } = host;
  const rootModel = await modelServer();
  const main = await launch(parent, "main", rootModel.endpoint);
  const root = JSON.parse(rootModel.bodies[0]!) as typeof sent;
  expect(root.tools.find(t => t.function.name === "ask-user")?.function.parameters).toMatchObject({ required: ["why"] });
  const unrelated = await launch(other, "else", (await modelServer()).endpoint);
  const version = cold ? (await parkedView(runtime, child, part.run.ref))!.version : undefined;
  const human = { session: child, run: part.run.ref, pending: part.pendingRef, answer: { kind: "text" as const, text: ANSWER },
    ...(version !== undefined && { expectedVersion: version }) };
  const proposal = { ...human, fromParent: { run: main.run.ref, basis: "brief" }, assertCurrent: () => {} };
  if (path === "race") {
    const fromPerson = "The person specified another region.";
    const answers = await Promise.allSettled([
      runtime.answerAndContinue(proposal),
      runtime.answerAndContinue({ ...human, answer: { kind: "text", text: fromPerson } }),
    ]);
    expect(answers.filter(reply => reply.status === "fulfilled")).toHaveLength(1);
    expect(answers.find(reply => reply.status === "rejected")?.reason).toMatchObject({ code: "PENDING_ALREADY_SETTLED" });
    await until(part.run, "completed");
    const parentWon = answers[0].status === "fulfilled";
    expect(model.bodies).toHaveLength(2);
    expect(model.bodies[1]).toContain(parentWon ? ANSWER : fromPerson);
    expect(model.bodies[1]).not.toContain(parentWon ? fromPerson : ANSWER);
    expect(Boolean((await runtime.effects.pendings.read(part.pendingRef))?.answeredBy)).toBe(parentWon);
    return;
  }
  if (path === "person" || path === "unspecified") {
    await expect(runtime.answerAndContinue({ ...human, fromParent: JSON.parse("null") })).rejects.toThrow();
    expect(runtime.effects.pendings.get(part.pendingRef)?.state).toBe("open");
    await expect(runtime.answerAndContinue(proposal)).rejects.toMatchObject({ code: "PENDING_KIND_MISMATCH" });
    expect(await runtime.answerAndContinue(human)).toEqual({ status: "delivered" });
    await until(part.run, "completed");
    expect(model.bodies[1]).not.toContain("answeredBy");
    return;
  }
  await expect(runtime.answerAndContinue({ ...proposal, fromParent: { ...proposal.fromParent, run: unrelated.run.ref } }))
    .rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
  await expect(runtime.answerAndContinue({ ...proposal, assertCurrent() { throw Error("revoked"); } })).rejects.toThrow("revoked");
  expect(runtime.effects.pendings.get(part.pendingRef)?.state).toBe("open");
  if (path === "cancel" || path === "closed" || path === "archive-parent" || path === "archive-child" || path === "reassign") {
    if (path === "archive-parent" || path === "archive-child") await (await runtime.sessions.open(path === "archive-child" ? child : parent))!.archive();
    if (path === "reassign") await runtime.boards.handOver({ ref: board, nodeId: "main", from: parent, to: other, note: "reassigned", atMs: Date.now() });
    if (path === "closed") await runtime.boards.transition({ ref: board, nodeId: "part", to: "failed" });
    await expect(runtime.answerAndContinue({ ...proposal, assertCurrent() { if (path === "cancel") void main.run.cancel(); } }))
      .rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    expect(runtime.effects.pendings.get(part.pendingRef)?.state).toBe("open");
    expect(await queuedOf(runtime, child)).toEqual([]);
    expect(model.bodies).toHaveLength(1);
    return;
  }
  const { rootRef, credentialRef } = await prepare(runtime, where.project);
  const result = await runtime.answerAndContinue({ ...proposal, ...(path === "resume" && { resume: {
    rootRef, collaboration: { board: board.id, node: "part" }, agent: { mode: "build", idempotencyKey: "accept-facts", toolNames: ["board-report"] },
    start: { protocol: "openai-compatible", credentialRef, endpoint: model.endpoint, model: "scripted" },
  } }) });
  expect(result.status).toBe(path === "resume" ? "continued" : path === "parked" ? "queued" : "delivered");
  await expect(runtime.answerAndContinue(human)).rejects.toMatchObject({ code: "PENDING_ALREADY_SETTLED" });
  if (path !== "resume") expect(await runtime.answerAndContinue(proposal)).toMatchObject({ status: path === "parked" ? "queued" : "already-answered" });
  const by = { kind: "parent", session: parent.id, run: main.run.ref.id, basis: "brief" };
  if (path === "parked") {
    await host.shutdown();
    host = await openRuntime(where.storageRoot);
    expect(await queuedOf(host.runtime, child)).toMatchObject([{ source: "peer" }]);
    const resumed = await start(host.runtime, model.endpoint, where.project, child, "carry-facts", "carry", { board: board.id, node: "part" });
    await until(resumed.run, "completed");
  } else await until(result.status === "continued" ? result.started.run : part.run, "completed");
  expect(await host.runtime.effects.pendings.read(part.pendingRef)).toMatchObject({ purpose: "information", answeredBy: by });
  expect(await effectOwner(host.runtime).pendings.readSettlement(part.pendingRef)).toMatchObject({ authorized: false, value: ANSWER });
  if (path === "resume") expect(host.runtime.boards.get(board).nodes.find(node => node.id === "part")?.state).toBe("succeeded");
  expect(model.bodies).toHaveLength(path === "resume" ? 3 : 2);
  expect(model.bodies[1]).toContain(ANSWER);
  expect(model.bodies[1]).toContain("answeredBy");
  expect(model.bodies[1]).toContain(main.run.ref.id);
}, 30_000);

const parkedView = async (runtime: Runtime, session: ExactRef<"session">, run: ExactRef<"run">) =>
  (await runtime.sessions.inspectRecovery(session)).runs.find((one) => one.ref.id === run.id);

async function queuedOf(runtime: Runtime, session: ExactRef<"session">) {
  const opened = await runtime.sessions.open(session);
  return (await opened!.inputQueue()).queued;
}

describe("✅ 正常关机：等人回答的那一跑停放在题上，答案交给下一跑", () => {
  it.each(["session", "run", "envelope", "missingAnswer", "invalidAnswer"])("原题 %s 不符时不交付另一个来源的答复，检查与关闭都保留阻断", async path => {
    const parked = await askThenShutDown();
    const saved = await openRuntime(parked.storageRoot);
    await saved.runtime.effects.answer(parked.pending, { kind: "text", text: "A private reply elsewhere" });
    await saved.shutdown();
    const key = { kind: APP.appId + "~pendings", id: parked.pending.id };
    if (path === "envelope") {
      const db = new DatabaseSync(join(parked.storageRoot, "records.sqlite"));
      try { db.prepare("UPDATE records SET envelope=? WHERE kind=? AND id=?").run(Buffer.from("incomplete"), key.kind, key.id); }
      finally { db.close(); }
    } else {
      const host = createNodeHost({ storageRoot: parked.storageRoot });
      const row = (await host.storage.get(key))!;
      const body = JSON.parse(new TextDecoder().decode(await host.storage.readSecure(key))) as { origin: Record<string, string> };
      const meta = { ...row.metadata };
      if (path === "missingAnswer") Reflect.deleteProperty(body, "value");
      else if (path === "invalidAnswer") Reflect.set(body, "value", true);
      else { body.origin[path] = "different"; meta[path] = "different"; }
      await host.storage.commit({ ...key, metadata: meta, expectedVersion: row.version,
        secureBody: new TextEncoder().encode(JSON.stringify(body)) });
    }
    const next = await openRuntime(parked.storageRoot);
    try {
      const view = await parkedView(next.runtime, parked.session, parked.run);
      expect(await queuedOf(next.runtime, parked.session)).toEqual([]);
      expect(view).toMatchObject({ canAnswer: false, canClose: false });
      await expect(next.runtime.sessions.recoverRun(parked.session, parked.run, view!.version))
        .rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
      expect(await queuedOf(next.runtime, parked.session)).toEqual([]);
    } finally { await next.shutdown(); }
  });

  it.each([true, false])("名下还有一笔写说不清：题先不能答、也不自动交出，收得了口；那一步进对账，别人接不走（题已经答过：%s）", async (answered) => {
    const parked = await askThenShutDown({ onBoard: true, losesWrite: true });
    const next = await openRuntime(parked.storageRoot);
    try {
      const view = await parkedView(next.runtime, parked.session, parked.run);
      expect(view).toMatchObject({ canAnswer: false, canClose: true, blockers: [], operations: [{ outcome: "unknown" }] });
      await expect(next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: "Yes" }))
        .rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
      if (answered) await next.runtime.effects.answer(parked.pending, { kind: "text", text: "Yes, today" });
      const again = await parkedView(next.runtime, parked.session, parked.run);
      expect(await queuedOf(next.runtime, parked.session)).toEqual([]);
      expect(releaseStep(next.runtime, parked.board!).state).toBe("running");
      await next.runtime.sessions.recoverRun(parked.session, parked.run, again!.version);
      expect(await queuedOf(next.runtime, parked.session)).toMatchObject(answered ? [{ source: "person", from: { endedBy: { code: "EFFECT_RECONCILE_REQUIRED" } } }] : []);
      const step = releaseStep(next.runtime, parked.board!);
      expect([step.state, step.attempts.at(-1)?.state]).toEqual(["needs-reconciliation", "needs-reconciliation"]);
      expect((await next.runtime.effects.readRecovery({ session: parked.session.id })).effects).toMatchObject([{ state: "reconcile-required" }]);
    } finally { await next.shutdown(); }
  });

  it("停放问题重开时正文已坏，查看仍可定位阻断，不能回答或自动交付", async () => {
    const parked = await askThenShutDown();
    const host = createNodeHost({ storageRoot: parked.storageRoot });
    const key = { kind: APP.appId + "~pendings", id: parked.pending.id };
    const row = (await host.storage.get(key))!;
    await host.storage.commit({ ...key, expectedVersion: row.version, metadata: row.metadata, secureBody: new Uint8Array([1]) });
    const next = await openRuntime(parked.storageRoot);
    try {
      const view = await parkedView(next.runtime, parked.session, parked.run);
      expect(view).toMatchObject({ canAnswer: false, canClose: false });
      expect(view!.blockers.length).toBeGreaterThan(0);
      await expect(next.runtime.effects.pendings.readByOrigin({ session: parked.session.id, run: parked.run.id }))
        .rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
      expect(await queuedOf(next.runtime, parked.session)).toEqual([]);
    } finally { await next.shutdown(); }
  });

  it("封存之后不再替旧控制器确认撤回，重开仍保留已提交的转向", async () => {
    const where = home();
    const model = await modelServer();
    const parked = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const first = await openRuntime(where.storageRoot, { onPark: () => { parked.resolve(); return gate.promise; } });
    const session = (await first.runtime.sessions.create()).ref;
    const { run, control } = await start(first.runtime, model.endpoint, where.project, session, "ask-sealed");
    await until(run, "awaiting-input");
    const receipt = await control.steer({ text: "accepted before shutdown" });
    const stop = first.shutdown();
    try {
      await Promise.race([parked.promise, stop.then(() => { throw new Error("No parking write"); })]);
      await expect(control.withdrawSteer(receipt.steerId)).rejects.toMatchObject({ code: "RUN_NOT_RUNNING" });
    } finally { gate.resolve(); await stop; }
    const next = await openRuntime(where.storageRoot);
    const opened = (await next.runtime.sessions.open(session))!;
    const events = await opened.readRunProgress(run.ref);
    expect(projectInputReceipts(events).map(row => row.steerId)).toEqual([receipt.steerId]);
    expect(events.some(event => event.type === "steer-withdrawn")).toBe(false);
  });

  it("**关机不结束这道题；旧执行者之后什么都不写；重开后回答一次只排一条，下一跑的真实请求里有题和答案**", async () => {
    const parked = await askThenShutDown();
    // The old executor is sealed: its Run reports nothing more, and cancelling it after shutdown writes nothing.
    const writesAtShutdown = parked.old.probe.writes;
    await parked.oldRun.cancel();
    await sleep(100);
    expect(parked.old.probe.writes).toBe(writesAtShutdown);
    expect(parked.oldSeen.filter((one) => one.type === "cancelled" || one.type === "failed")).toEqual([]);

    const next = await openRuntime(parked.storageRoot);
    const view = await parkedView(next.runtime, parked.session, parked.run);
    expect(view).toMatchObject({ parked: { pending: { id: parked.pending.id } }, canAnswer: true, canClose: true });
    expect(view!.questions).toEqual([expect.objectContaining({ ref: expect.objectContaining({ id: parked.pending.id }), prompt: QUESTION })]);
    expect(next.runtime.effects.pendings.get(parked.pending)?.state).toBe("open");

    const report = await next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER });
    expect(report.runs.find((one) => one.ref.id === parked.run.id)).toBeUndefined();
    const queued = await queuedOf(next.runtime, parked.session);
    expect(queued).toHaveLength(1);
    expect(Number.isFinite(queued[0]!.acceptedAtMs)).toBe(true);
    expect(queued[0]).toMatchObject({ key: `answer.${parked.pending.id}`, source: "person", from: { run: parked.run.id, endedBy: { code: "RUN_INTERRUPTED" } } });
    // The answer goes over as ask-user would have returned it: the question's id under `answered`, no `pending` (BL-176).
    const [said, , data] = queued[0]!.text.split("\n");
    expect(said).toContain(`(question ${parked.pending.id})`);
    expect(JSON.parse(data!).answer).toEqual({ kind: "text", value: ANSWER, answered: parked.pending.id });

    // Answering again changes nothing.
    await expect(next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: "Something else." }))
      .rejects.toMatchObject({ code: "PENDING_ALREADY_SETTLED" });
    expect(await queuedOf(next.runtime, parked.session)).toHaveLength(1);

    const { run } = await start(next.runtime, parked.model.endpoint, parked.project, parked.session, "after-answer", "carry");
    await until(run, "completed");
    const body = parked.model.bodies.at(-1)!;
    expect(body).toContain(QUESTION);
    expect(body).toContain(ANSWER);
    expect(body).toContain("answered-after-interruption");
    const session = (await next.runtime.sessions.open(parked.session))!;
    expect(projectInputReceipts(await session.replay(run.ref))[0]!.acceptedAtMs).toBe(queued[0]!.acceptedAtMs);
  }, 30_000);
});

describe("✅ 两次写之间崩溃：重开、查看或再答时只补一次，不重复排队", () => {
  it.each(["restart", "inspect", "answer"] as const)("**%s 补做交出那一笔，排队里只有一条**", async (repairBy) => {
    const parked = await askThenShutDown();
    const crashed = await openRuntime(parked.storageRoot);
    const view = await parkedView(crashed.runtime, parked.session, parked.run);
    crashed.probe.failBatch = "before";
    // Step 1 (the question is settled) lands; step 2 (the run's close with the queued answer) does not.
    await crashed.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER });
    expect(crashed.probe.failBatch).toBe(false);
    expect((await effectOwner(crashed.runtime).pendings.readSettlement(parked.pending))?.pending.state).toBe("settled");
    expect(await queuedOf(crashed.runtime, parked.session)).toHaveLength(0);
    // Until it is handed over, the session refuses a new run, and the refusal writes nothing.
    await prepare(crashed.runtime, parked.project);
    const before = crashed.probe.writes;
    await expect(start(crashed.runtime, parked.model.endpoint, parked.project, parked.session, "too-early")).rejects.toMatchObject({ code: "SESSION_RECOVERY_BUSY" });
    expect(crashed.probe.writes).toBe(before);

    let runtime = crashed.runtime;
    if (repairBy === "restart") {
      await crashed.shutdown();
      runtime = (await openRuntime(parked.storageRoot)).runtime;
    } else if (repairBy === "inspect") {
      await runtime.sessions.inspectRecovery(parked.session);
    } else {
      await expect(runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER }))
        .rejects.toMatchObject({ code: "PENDING_ALREADY_SETTLED" });
    }
    const queued = await queuedOf(runtime, parked.session);
    expect(queued).toHaveLength(1);
    expect(queued[0]!.text).toContain(ANSWER);
    // Every later repair finds nothing to do.
    await runtime.sessions.inspectRecovery(parked.session);
    expect(await queuedOf(runtime, parked.session)).toHaveLength(1);
    expect(await parkedView(runtime, parked.session, parked.run)).toBeUndefined();
    const { run } = await start(runtime, parked.model.endpoint, parked.project, parked.session, `after-${repairBy}`, "carry");
    await until(run, "completed");
    expect(parked.model.bodies.at(-1)).toContain(ANSWER);
  }, 30_000);
});

describe("✅ 交出那一笔写到一半崩溃", () => {
  it("**答案已进排队、这一跑还停放着：重开时收场，不再排第二条**", async () => {
    const parked = await askThenShutDown();
    const crashed = await openRuntime(parked.storageRoot);
    const view = await parkedView(crashed.runtime, parked.session, parked.run);
    crashed.probe.failBatch = "partway";
    await crashed.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER });
    expect(await queuedOf(crashed.runtime, parked.session)).toHaveLength(1);
    // The run is still parked (its close did not land), so the session still refuses a new run until the repair.
    await expect(start(crashed.runtime, parked.model.endpoint, parked.project, parked.session, "too-early")).rejects.toMatchObject({ code: "SESSION_RECOVERY_BUSY" });
    await crashed.shutdown();

    const next = await openRuntime(parked.storageRoot);
    expect(await parkedView(next.runtime, parked.session, parked.run)).toBeUndefined();
    const queued = await queuedOf(next.runtime, parked.session);
    expect(queued).toHaveLength(1);
    expect(queued[0]!.text).toContain(ANSWER);
    const { run } = await start(next.runtime, parked.model.endpoint, parked.project, parked.session, "after-partway", "carry");
    await until(run, "completed");
    expect(parked.model.bodies.at(-1)).toContain(ANSWER);
  }, 30_000);
});

describe("✅ 身份与授权在回答那一刻现查；App 的最后一道核对同步、紧挨着第一笔写", () => {
  it("**`assertBeforeAnswer` 抛错：原样拒绝，题没结、没排队、什么都没写；同一道题之后照常答得了**", async () => {
    const parked = await askThenShutDown();
    const next = await openRuntime(parked.storageRoot);
    const view = await parkedView(next.runtime, parked.session, parked.run);
    const before = next.probe.writes;
    const revoked = Object.assign(new Error("this person may no longer answer here"), { code: "APP_AUTHORITY_REVOKED" });
    await expect(next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER },
      { assertBeforeAnswer: () => { throw revoked; } })).rejects.toBe(revoked);
    expect(next.probe.writes).toBe(before);
    expect(next.runtime.effects.pendings.get(parked.pending)?.state).toBe("open");
    expect(await queuedOf(next.runtime, parked.session)).toHaveLength(0);
    const still = await parkedView(next.runtime, parked.session, parked.run);
    expect(still).toMatchObject({ canAnswer: true, version: view!.version });
    await next.runtime.sessions.answerInterrupted(parked.session, parked.run, still!.version, parked.pending, { kind: "text", text: ANSWER },
      { assertBeforeAnswer: () => undefined });
    expect(await queuedOf(next.runtime, parked.session)).toHaveLength(1);
  }, 30_000);

  it("**`assertBeforeAnswer` 与第一笔写之间不让出事件循环：在它里面排下的撤权，落地时那一笔已经发出**", async () => {
    const parked = await askThenShutDown();
    const next = await openRuntime(parked.storageRoot);
    const view = await parkedView(next.runtime, parked.session, parked.run);
    let checkedAt: number | undefined;
    let revokedAt: number | undefined;
    await next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER }, {
      assertBeforeAnswer: () => {
        checkedAt = next.probe.log.length;
        // A revocation arriving from outside (an HTTP request, an IPC message) lands on a later turn of the event loop.
        setImmediate(() => { revokedAt = next.probe.log.length; });
      },
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(checkedAt).toBeDefined();
    expect(revokedAt).toBeDefined();
    // Between the check and that later turn, the first write (the question settled in the pending ledger) was already issued.
    expect(next.probe.log.slice(checkedAt, revokedAt).some((kinds) => kinds.some((kind) => kind.includes("pending")))).toBe(true);
  }, 30_000);

  it("**`assertBeforeAnswer` 返回 Promise 算违约：`RUN_NOT_REPLAYABLE`，什么都没写**", async () => {
    const parked = await askThenShutDown();
    const next = await openRuntime(parked.storageRoot);
    const view = await parkedView(next.runtime, parked.session, parked.run);
    const before = next.probe.writes;
    await expect(next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER },
      { assertBeforeAnswer: (async () => undefined) as unknown as () => void })).rejects.toMatchObject({ code: "RUN_NOT_REPLAYABLE" });
    expect(next.probe.writes).toBe(before);
    expect(next.runtime.effects.pendings.get(parked.pending)?.state).toBe("open");
    expect(await queuedOf(next.runtime, parked.session)).toHaveLength(0);
  }, 30_000);

  it("**会话已归档：`SESSION_NOT_ACTIVE`，`assertBeforeAnswer` 没被调用，什么都没写**", async () => {
    const parked = await askThenShutDown();
    const next = await openRuntime(parked.storageRoot);
    const view = await parkedView(next.runtime, parked.session, parked.run);
    await (await next.runtime.sessions.open(parked.session))!.archive();
    const before = next.probe.writes;
    let asked = false;
    await expect(next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER },
      { assertBeforeAnswer: () => { asked = true; } })).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
    expect(asked).toBe(false);
    expect(next.probe.writes).toBe(before);
    expect(next.runtime.effects.pendings.get(parked.pending)?.state).toBe("open");
  }, 30_000);
});

describe("✅ 两个拒绝码各自的情形，拒绝时什么都不写", () => {
  it("**`SESSION_RUN_PARKED`：题还开着时这条会话不开新的一跑**", async () => {
    const parked = await askThenShutDown();
    const next = await openRuntime(parked.storageRoot);
    await prepare(next.runtime, parked.project);
    const before = next.probe.writes;
    await expect(start(next.runtime, parked.model.endpoint, parked.project, parked.session, "while-parked")).rejects.toMatchObject({ code: "SESSION_RUN_PARKED" });
    expect(next.probe.writes).toBe(before);
    expect(parked.model.bodies).toHaveLength(1);
    // Another session is not held up.
    const other = (await next.runtime.sessions.create()).ref;
    const { run } = await start(next.runtime, parked.model.endpoint, parked.project, other, "other-session");
    await until(run, "completed");
  }, 30_000);

  it("**`SESSION_RECOVERY_BUSY`：两处同时回答，只有一处的答案被收下**", async () => {
    const parked = await askThenShutDown();
    const next = await openRuntime(parked.storageRoot);
    const view = await parkedView(next.runtime, parked.session, parked.run);
    const answers = await Promise.allSettled([
      next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER }),
      next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: "No." }),
    ]);
    expect(answers.map((one) => one.status)).toEqual(["fulfilled", "rejected"]);
    expect((answers[1] as PromiseRejectedResult).reason).toMatchObject({ code: "SESSION_RECOVERY_BUSY" });
    const queued = await queuedOf(next.runtime, parked.session);
    expect(queued).toHaveLength(1);
    expect(queued[0]!.text).toContain(ANSWER);
    expect(queued[0]!.text).not.toContain("\"No.\"");
  }, 30_000);
});

describe("✅ 过期", () => {
  it("**停放的题过期后回答得 `PENDING_EXPIRED`，这条会话不再被挡**", async () => {
    const parked = await askThenShutDown({ ttlMs: 1_500 });
    await sleep(1_700);
    const next = await openRuntime(parked.storageRoot, { ttlMs: 1_500 });
    const view = await parkedView(next.runtime, parked.session, parked.run);
    await expect(next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER }))
      .rejects.toMatchObject({ code: "PENDING_EXPIRED" });
    expect(await queuedOf(next.runtime, parked.session)).toHaveLength(0);
    const { run } = await start(next.runtime, parked.model.endpoint, parked.project, parked.session, "after-expiry");
    await until(run, "completed");
  }, 30_000);
});

describe("✅ 停放的跑绑着板上一步", () => {
  it("**重开后那次尝试仍是 running，不被当成崩溃对账；回答交出后收成 settled**", async () => {
    const parked = await askThenShutDown({ onBoard: true });
    const next = await openRuntime(parked.storageRoot);
    expect(releaseStep(next.runtime, parked.board!)).toMatchObject({ state: "running", attempts: [{ state: "running", run: { id: parked.run.id } }] });
    const view = await parkedView(next.runtime, parked.session, parked.run);
    // The marker names the step as it stood when the run was parked.
    expect(view!.parked).toMatchObject({ step: { board: { id: parked.board!.id }, node: "release", generation: releaseStep(next.runtime, parked.board!).generation } });
    await next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER });
    expect(releaseStep(next.runtime, parked.board!)).toMatchObject({ state: "running", attempts: [{ state: "settled" }] });
    expect(await queuedOf(next.runtime, parked.session)).toHaveLength(1);
  }, 30_000);

  it("**停机期间题过期：重开时那一步回 blocked（一道没人答的题不进对账），会话不再被挡**", async () => {
    const parked = await askThenShutDown({ onBoard: true, ttlMs: 1_500 });
    await sleep(1_700);
    const next = await openRuntime(parked.storageRoot, { ttlMs: 1_500 });
    const step = releaseStep(next.runtime, parked.board!);
    expect(step.state).toBe("blocked");
    expect(step.attempts[0]).toMatchObject({ state: "settled", reason: { code: "RUN_INTERRUPTED" }, run: { id: parked.run.id } });
    const { run } = await start(next.runtime, parked.model.endpoint, parked.project, parked.session, "after-expiry-down");
    await until(run, "completed");
  }, 30_000);

  it("**运行中题过期：下一次开跑前那一步回 blocked（一道没人答的题不进对账），会话不再被挡**", async () => {
    const parked = await askThenShutDown({ onBoard: true, ttlMs: 2_500 });
    const next = await openRuntime(parked.storageRoot, { ttlMs: 2_500 });
    // Still open right after the restart: the step is held, and the session is held up.
    expect(releaseStep(next.runtime, parked.board!)).toMatchObject({ state: "running", attempts: [{ state: "running" }] });
    await prepare(next.runtime, parked.project);
    await expect(start(next.runtime, parked.model.endpoint, parked.project, parked.session, "before-expiry")).rejects.toMatchObject({ code: "SESSION_RUN_PARKED" });
    await sleep(2_700);
    const { run } = await start(next.runtime, parked.model.endpoint, parked.project, parked.session, "after-expiry-running");
    await until(run, "completed");
    const step = releaseStep(next.runtime, parked.board!);
    expect(step.state).toBe("blocked");
    expect(step.attempts[0]).toMatchObject({ state: "settled", reason: { code: "RUN_INTERRUPTED" }, run: { id: parked.run.id } });
  }, 30_000);

  it("**那一步已经换手（代次变了）：`TASKBOARD_STALE_GENERATION`，题没结、没排队，什么都没写**", async () => {
    const parked = await askThenShutDown({ onBoard: true });
    const next = await openRuntime(parked.storageRoot);
    const other = (await next.runtime.sessions.create()).ref;
    await next.runtime.boards.handOver({ ref: parked.board!, nodeId: "release", from: parked.session, to: other, note: "taken over while the run was parked", atMs: Date.now() });
    const view = await parkedView(next.runtime, parked.session, parked.run);
    const before = next.probe.writes;
    let asked = false;
    await expect(next.runtime.sessions.answerInterrupted(parked.session, parked.run, view!.version, parked.pending, { kind: "text", text: ANSWER },
      { assertBeforeAnswer: () => { asked = true; } })).rejects.toMatchObject({ code: "TASKBOARD_STALE_GENERATION" });
    expect(asked).toBe(false);
    expect(next.probe.writes).toBe(before);
    expect(next.runtime.effects.pendings.get(parked.pending)?.state).toBe("open");
    expect(await queuedOf(next.runtime, parked.session)).toHaveLength(0);
  }, 30_000);
});

async function stop(child: ChildProcess): Promise<void> {
  if (child.exitCode === null && child.signalCode === null) {
    const exited = once(child, "exit");
    child.kill("SIGKILL");
    await exited;
  }
}

describe("✅ 没带停放标记的崩溃孤儿照旧", () => {
  it("**强杀时在等题的那一跑：不停放、不能回答、什么都不写，关掉照旧**", async () => {
    const where = home();
    const child = spawn(process.execPath, [CHILD, where.dir, "progress"], { stdio: ["ignore", "pipe", "pipe"] });
    let before: { session: ExactRef<"session">; run: ExactRef<"run"> };
    try {
      before = await new Promise((resolve, reject) => {
        let out = "";
        let err = "";
        const timer = setTimeout(() => reject(new Error("Producer did not reach its boundary: " + err.slice(-600))), 15_000);
        child.stderr?.on("data", (chunk) => { err += chunk; });
        child.stdout?.on("data", (chunk) => {
          out += chunk;
          const end = out.indexOf("\n");
          if (end >= 0) { clearTimeout(timer); resolve(JSON.parse(out.slice(0, end))); }
        });
        child.once("exit", (code) => { clearTimeout(timer); reject(new Error("Producer exited before boundary: " + code + " " + err.slice(-600))); });
      });
    } finally {
      await stop(child);
    }
    const next = await openRuntime(where.storageRoot, { app: { appId: "prologue.run-recovery.live", appVersion: "0.1.0" } });
    const view = await parkedView(next.runtime, before.session, before.run);
    expect(view).toBeDefined();
    expect(view!.parked).toBeUndefined();
    expect(view!.canAnswer).toBe(false);
    expect(view!.questions).toHaveLength(1);
    const pending = view!.questions[0]!.ref;
    const writes = next.probe.writes;
    await expect(next.runtime.sessions.answerInterrupted(before.session, before.run, view!.version, pending, { kind: "text", text: ANSWER }))
      .rejects.toMatchObject({ code: "RUN_NOT_REPLAYABLE" });
    expect(next.probe.writes).toBe(writes);
    expect(next.runtime.effects.pendings.get(pending)?.state).toBe("open");
    const closed = await next.runtime.sessions.recoverRun(before.session, before.run, view!.version);
    expect(closed.runs.find((one) => one.ref.id === before.run.id)).toBeUndefined();
    expect(next.runtime.effects.pendings.get(pending)?.state).toBe("cancelled");
    expect(await queuedOf(next.runtime, before.session)).toHaveLength(0);
  }, 30_000);
});

describe("✅ 停放之后进程自己退出", () => {
  it("**关机停放了等题的那一跑：子进程不靠强杀几秒内退出，这一跑确实停放在题上**", async () => {
    const where = home();
    // NODE_USE_SYSTEM_CA makes Node load the system certificate store on a thread that its exit then waits for (seconds
    // under load, seen in a sample of a lingering child: CleanupCachedRootCertificates → uv_thread_join). That is Node's
    // own exit, not a handle of the run; this test is about the latter, so the child runs without it.
    const { NODE_USE_SYSTEM_CA: _systemCa, ...env } = process.env;
    const child = spawn(process.execPath, [CHILD, where.dir, "park"], { stdio: ["ignore", "pipe", "pipe"], env });
    let exit: { code: number | null; afterMs: number };
    const lines: string[] = [];
    let err = "";
    try {
      // Two phases, timed apart. Reaching the question is up to machine load (up to 30 s). After it the child shuts
      // down, which parks the run, and has to end on its own; the run's wall-clock budget is the default 15 minutes,
      // so a timer left armed would keep it alive that long.
      let askedAt: number | undefined;
      let shutDownAt: number | undefined;
      let pending = "";
      child.stdout?.on("data", (chunk) => {
        pending += chunk;
        for (let end = pending.indexOf("\n"); end >= 0; end = pending.indexOf("\n")) {
          const line = pending.slice(0, end);
          pending = pending.slice(end + 1);
          lines.push(line);
          if (line === "asked") askedAt = Date.now();
          else if (askedAt !== undefined && shutDownAt === undefined) shutDownAt = Date.now();
        }
      });
      child.stderr?.on("data", (chunk) => { err += chunk; });
      exit = await new Promise((resolve, reject) => {
        const toAsk = setTimeout(() => reject(new Error(`The child did not reach its question within 30 s: ${err.slice(-600)}`)), 30_000);
        let toExit: ReturnType<typeof setTimeout> | undefined;
        const asked = setInterval(() => {
          if (askedAt === undefined) return;
          clearInterval(asked);
          clearTimeout(toAsk);
          toExit = setTimeout(() => reject(new Error(`The child reached its question but was still alive 20 s later (${shutDownAt === undefined ? "it had not finished shutting down" : "after it parked and shut down"}): ${err.slice(-600)}`)), 20_000);
        }, 10);
        child.once("exit", (code) => {
          clearInterval(asked);
          clearTimeout(toAsk);
          clearTimeout(toExit);
          resolve({ code, afterMs: shutDownAt === undefined ? Number.POSITIVE_INFINITY : Date.now() - shutDownAt });
        });
      });
    } finally {
      await stop(child);
    }
    expect(lines[0], `the child ended before it reached its question: ${err.slice(-600)}`).toBe("asked");
    expect(exit.code, `the child did not shut down cleanly: ${err.slice(-600)}`).toBe(0);
    expect(exit.afterMs, "the child lingered after it parked and shut down").toBeLessThan(5_000);
    const before: { session: ExactRef<"session">; run: ExactRef<"run"> } = JSON.parse(lines[1]!);
    const next = await openRuntime(where.storageRoot, { app: { appId: "prologue.run-recovery.live", appVersion: "0.1.0" } });
    const view = await parkedView(next.runtime, before.session, before.run);
    expect(view?.parked).toBeDefined();
    expect(view?.canAnswer).toBe(true);
  }, 60_000);
});

it.each(["start", "rejected", "withdraw", "repair", "key-collision"] as const)(
  "answers a parked question with just its input, handling %s", async path => {
    const parked = await askThenShutDown();
    const { runtime, probe } = await openRuntime(parked.storageRoot);
    const { credentialRef, rootRef } = await prepare(runtime, parked.project);
    const { session, run, pending } = parked;
    const opened = (await runtime.sessions.open(session))!;
    const view = (await runtime.sessions.inspectRecovery(session)).runs.find(one => one.ref.id === run.id)!;
    const request = { session, run, pending, expectedVersion: view.version, answer: { kind: "text", text: ANSWER } as const };
    const resume = {
      rootRef, agent: { mode: "build", idempotencyKey: "continue-parked", toolNames: ["ask-user"] },
      start: { protocol: "openai-compatible", credentialRef, endpoint: parked.model.endpoint, model: "scripted" },
    } as const;
    const ask = () => runtime.answerAndContinue({ ...request, resume });
    const unrelated = await opened.queueInput({ text: "not-for-this-model-call",
      key: path === "key-collision" ? `answer.${pending.id}` : "someday" });
    await expect(runtime.answerAndContinue({ ...request, expectedVersion: view.version + 1, resume }))
      .rejects.toMatchObject({ code: "SESSION_HISTORY_UNAVAILABLE" });
    expect(parked.model.bodies).toHaveLength(1);
    if (path === "withdraw" || path === "repair") {
      if (path === "repair") probe.failBatch = "partway";
      const result = await runtime.answerAndContinue(request);
      expect(["queued", "recovery-required"]).toContain(result.status);
      if (path === "withdraw") {
        if (result.status !== "queued") throw Error("no answer");
        await opened.withdrawQueuedInput(result.inputId);
        expect(await ask()).toEqual({ status: "withdrawn", inputId: result.inputId });
        expect(parked.model.bodies).toHaveLength(1);
        return;
      }
    }
    if (path === "rejected") {
      const refused = await runtime.answerAndContinue({ ...request, resume: { ...resume,
        rootRef: { ...rootRef, id: "no-longer-authorized" } } });
      expect(refused).toMatchObject({ status: "queued", startError: "ROOT_NOT_FOUND" });
      expect(parked.model.bodies).toHaveLength(1);
    }
    const result = await ask();
    expect(result.status).toBe("continued");
    if (result.status !== "continued") throw Error("no resumed run");
    await until(result.started.run, "completed");
    const body = parked.model.bodies.at(-1)!;
    expect(body).toContain(QUESTION);
    expect(body.split(ANSWER)).toHaveLength(2);
    expect(body).not.toContain("not-for-this-model-call");
    expect((await opened.inputQueue()).queued.map(i => i.inputId)).toEqual([unrelated.inputId]);
    expect(await ask()).toEqual({ status: "already-answered", carriedBy: result.started.run.ref });
    await expect(runtime.answerAndContinue({ ...request, resume, answer: { kind: "text", text: "different" } }))
      .rejects.toMatchObject({ code: "PENDING_ALREADY_SETTLED" });
    expect(parked.model.bodies).toHaveLength(2);
  }, 30_000);

it("rechecks answer authorization at cold summary dispatch after restart", async () => {
  // The question and its answer stay word for word. What the model said before is there to be summarized.
  const parked = await askThenShutDown({ earlier: "I looked at the draft and one thing is open." });
  let insideSummary = false, allowed = true;
  const { runtime } = await openRuntime(parked.storageRoot, {
    beforeModelDispatch: async () => { if (insideSummary) allowed = false; },
  });
  const { credentialRef, rootRef } = await prepare(runtime, parked.project);
  const { session, run, pending } = parked;
  const view = await parkedView(runtime, session, run);
  const target = { protocol: "openai-compatible", credentialRef, endpoint: parked.model.endpoint, model: "scripted" };
  const compact = createSameModelCompactor({ target, sessions: () => runtime.sessions });
  const continued = await runtime.answerAndContinue({
    session, run, pending, expectedVersion: view!.version, answer: { kind: "text", text: ANSWER },
    assertCurrent: () => { if (!allowed) throw Error("revoked"); },
    resume: {
      rootRef, agent: { mode: "build", idempotencyKey: "answer-cold", toolNames: ["ask-user"] },
      start: { ...target, promptCache: "off" },
      context: { compactAboveTokens: 1, windowTokens: 100_000, continueWhenCompactionFails: false },
      compactor: async input => {
        insideSummary = true;
        try { return await compact(input); } finally { insideSummary = false; }
      },
    },
  });
  if (continued.status !== "continued") throw Error("missing continuation");
  const events: string[] = [];
  continued.started.run.subscribe(event => events.push(event.type));
  await until(continued.started.run, "failed");
  expect(allowed).toBe(false);
  expect(parked.model.bodies.length).toBe(1);
  expect(events).not.toContain("compacted");
  expect(events).not.toContain("compaction-usage-recorded");
}, 30_000);

it.each(["revoke", "withdraw-at-opening", "cancel", "snapshot"] as const)(
  "keeps acceptance, queued ownership and launch authority consistent (%s)", async path => {
    const parked = await askThenShutDown();
    let armed = false, allowed = true;
    const { runtime } = await openRuntime(parked.storageRoot, { storageGuard: { beforeWrite: async ({ entries }) => {
      if (armed && entries.some(e => e.kind === "pendings")) { armed = false; allowed = false; }
    } } });
    const { credentialRef, rootRef } = await prepare(runtime, parked.project);
    const { session, run, pending } = parked;
    const opened = (await runtime.sessions.open(session))!;
    const view = await parkedView(runtime, session, run);
    const request = { session, run, pending, expectedVersion: view!.version, answer: { kind: "text", text: ANSWER } as const,
      assertCurrent: () => { if (!allowed) throw Error("revoked"); } };
    const toolNames = ["ask-user"];
    const resume = { rootRef, agent: { mode: "build", idempotencyKey: "answer-once", toolNames },
      start: { protocol: "openai-compatible", credentialRef, endpoint: parked.model.endpoint, model: "scripted" } } as const;
    if (path === "revoke") {
      armed = true;
      await expect(runtime.answerAndContinue({ ...request, resume })).rejects.toThrow("revoked");
      expect(allowed).toBe(false);
      expect(runtime.effects.pendings.get(pending)?.state).toBe("open");
      expect((await opened.inputQueue()).queued).toHaveLength(0);
      expect(parked.model.bodies).toHaveLength(1);
      return;
    }
    if (path === "withdraw-at-opening") {
      const queued = await runtime.answerAndContinue(request);
      if (queued.status !== "queued") throw Error("missing queued answer");
      const from = await runtime.sessions.create();
      await sessionCommands(opened).acceptInjected({ envelope: { kind: "envelope", id: "extra", revision: 1 }, from: from.ref, text: "Keep this letter" });
      const cancelled = await runtime.answerAndContinue({ ...request, resume: { ...resume, readOpening: async () => {
        await opened.withdrawQueuedInput(queued.inputId);
        return { status: "not-applicable" as const };
      } } });
      expect(cancelled).toEqual({ status: "withdrawn", inputId: queued.inputId });
      expect(parked.model.bodies).toHaveLength(1);
      expect(await sessionCommands(opened).pendingInjections()).toMatchObject([{ text: "Keep this letter" }]);
      return;
    }
    runtime.tools.register({ name: "publish", effectKind: "local_write", description: "publish-draft",
      timeoutMs: 2000, parameters: { type: "object", properties: {} } });
    const accepted: string[] = [];
    const launch = runtime.answerAndContinue({ ...request, resume: { ...resume, onAccepted: run => { accepted.push(run.id); } } });
    if (path === "snapshot") toolNames.push("publish");
    let result = await launch;
    if (result.status !== "continued") throw Error("did not start: " + result.status);
    expect(accepted).toEqual([result.started.run.ref.id]);
    if (path === "cancel") {
      await result.started.run.cancel();
      expect(parked.model.bodies).toHaveLength(1);
      expect((await opened.locateInput(result.inputId))?.state).toBe("queued");
      result = await runtime.answerAndContinue({ ...request, resume: { ...resume, agent: { ...resume.agent, idempotencyKey: "after-cancel" } } });
      if (result.status !== "continued") throw Error("did not retry: " + result.status);
    }
    await until(result.started.run, "completed");
    expect(parked.model.bodies.at(-1)).not.toContain("publish-draft");
    expect(parked.model.bodies.at(-1)).toContain(ANSWER);
    expect(parked.model.bodies).toHaveLength(2);
  }, 30_000);

it.each(["new-limit", "mandatory-only", "explicit-fence"] as const)("reopens the original queued questionnaire across %s", async which => {
  const parked = await askThenShutDown({ questions: [{ prompt: "Where?", options: ["east", "west"], allowOther: true }] });
  const { session, run, pending, storageRoot, project, model } = parked;
  const first = await openRuntime(storageRoot);
  const other = "north station, entrance A";
  const answer = { kind: "questionnaire" as const, answers: [{ question: 0, indexes: [], other }] };
  const queued = await first.runtime.answerAndContinue({ session, run, pending, answer,
    expectedVersion: (await parkedView(first.runtime, session, run))!.version });
  if (queued.status !== "queued") throw Error("answer not queued");
  await first.shutdown();
  const { runtime } = await openRuntime(storageRoot, which === "new-limit" ? { maxOtherChars: 2 } : { mandatoryOnly: true });
  const { rootRef, credentialRef } = await prepare(runtime, project);
  const resume = { rootRef, agent: { mode: "build", idempotencyKey: "from-queue", toolNames: ["ask-user"] },
    start: { protocol: "openai-compatible", credentialRef, endpoint: model.endpoint, model: "scripted" } } as const;
  const request = { session, run, pending, answer, resume };
  const outcome = await runtime.answerAndContinue({ ...request, ...(which === "explicit-fence" && { assertCurrent: () => {} }) });
  if (which === "explicit-fence") {
    expect(outcome).toMatchObject({ status: "queued", inputId: queued.inputId, startError: "STORAGE_UNAVAILABLE" });
    expect(model.bodies).toHaveLength(1);
    return;
  }
  expect(outcome.status).toBe("continued");
  if (outcome.status !== "continued") throw Error("answer not carried");
  await until(outcome.started.run, "completed");
  expect(outcome.inputId).toBe(queued.inputId);
  expect(model.bodies.at(-1)).toContain(other);
  expect(await runtime.answerAndContinue(request)).toMatchObject({ status: "already-answered", carriedBy: outcome.started.run.ref });
  await expect(runtime.answerAndContinue({ ...request, answer: { ...answer, answers: [{ question: 0, indexes: [], other: "no" }] } }))
    .rejects.toMatchObject({ code: "PENDING_ALREADY_SETTLED" });
  expect(model.bodies).toHaveLength(2);
}, 30_000);

it("distinguishes options with identical labels when replaying a parked answer", async () => {
  const parked = await askThenShutDown({ questions: [{ prompt: "Where?", options: [
    { label: "Shanghai", description: "office" }, { label: "Shanghai", description: "warehouse" }] }] });
  const { session, run, pending, storageRoot } = parked;
  const first = await openRuntime(storageRoot);
  const choose = (index: number) => ({ session, run, pending, answer: { kind: "questionnaire" as const, answers: [{ question: 0, indexes: [index] }] } });
  const result = await first.runtime.answerAndContinue({ ...choose(0), expectedVersion: (await parkedView(first.runtime, session, run))!.version });
  expect(result.status).toBe("queued");
  await first.shutdown();
  const { runtime } = await openRuntime(storageRoot);
  await expect(runtime.answerAndContinue(choose(1))).rejects.toMatchObject({ code: "PENDING_ALREADY_SETTLED" });
  expect(await runtime.answerAndContinue(choose(0))).toEqual(result);
  expect(parked.model.bodies).toHaveLength(1);
}, 30_000);

it("a lost Host receipt after writing a live answer resumes the waiter once", async () => {
  const { storageRoot, project } = home();
  const model = await modelServer();
  const { runtime, probe } = await openRuntime(storageRoot);
  const session = (await runtime.sessions.create()).ref;
  const { run } = await start(runtime, model.endpoint, project, session, "live");
  const { pendingRef } = await until(run, "awaiting-input") as Extract<ModelEvent, { type: "awaiting-input" }>;
  const request = { session, run: run.ref, pending: pendingRef, answer: { kind: "text" as const, text: ANSWER } };
  probe.loseAnswerReceipt = true;
  expect(await runtime.answerAndContinue(request)).toEqual({ status: "delivered" });
  expect(probe.loseAnswerReceipt).toBe(false);
  await until(run, "completed");
  expect(await runtime.answerAndContinue(request)).toEqual({ status: "already-answered" });
  expect(model.bodies).toHaveLength(2);
  expect(model.bodies[1]).toContain(ANSWER);
}, 30_000);

it("keeps the original board attempt parked across a temporary question read failure", async () => {
  const parked = await askThenShutDown({ onBoard: true });
  let failing = true;
  const next = await openRuntime(parked.storageRoot, { pendingUnavailable: () => failing });
  const step = () => releaseStep(next.runtime, parked.board!);
  try {
    expect(step().state).toBe("running");
    expect(step().attempts[0]?.state).toBe("running");
    await expect(start(next.runtime, parked.model.endpoint, parked.project, parked.session, "during")).rejects.toThrow();
    failing = false;
    await expect(start(next.runtime, parked.model.endpoint, parked.project, parked.session, "after")).rejects.toMatchObject({ code: "SESSION_RUN_PARKED" });
    expect(step().state).toBe("running");
    expect(parked.model.bodies).toHaveLength(1);
  } finally { await next.shutdown(); }
  const reopened = await openRuntime(parked.storageRoot);
  try {
    expect((await parkedView(reopened.runtime, parked.session, parked.run))?.canAnswer).toBe(true);
    expect(releaseStep(reopened.runtime, parked.board!).state).toBe("running");
  } finally { await reopened.shutdown(); }
});
