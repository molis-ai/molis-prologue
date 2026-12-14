import { createRegistryStore } from "../src/runtime/core/index.js";
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { collectRun, createRuntime, type PermissionCheck, type ModelEvent, type Runtime, type InputRef } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { ScopedStorage } from "../src/runtime/core/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import type { ConditionCheckers, JsonValue } from "../src/orchestration/core/index.js";
import { boardOf } from "./support/boards.js";
import { runBoardOf } from "../src/composition/core/runtime-handle.js";

/**
 * 任务板在真实 Node Host 磁盘上：绑定的跑、代次与尝试、输入引用、按节点判冲突、外部检查器跨重启。
 * 每个顶层 describe 对应合并前的一个 `<名字>.live.test.ts`（名字即原文件名），同名的 `<名字>.test.ts` 是它在内存 Host 上的那一半。
 */

describe("agent-collaboration", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
  const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };

  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "agent-collaboration-"));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([false, true])("首次开板已落盘后丢回执，核对读取失败 %s，同键重试和重启都只有一张", async readAlsoFails => {
    const host = createNodeHost({ storageRoot: root });
    const commit = host.storage.commitBatch.bind(host.storage);
    const observe = host.storage.observations!.bind(host.storage);
    let lose = true, miss = false;
    host.storage.commitBatch = async (rows, ...rest) => {
      const result = await commit(rows, ...rest);
      if (lose && rows.some(row => row.kind.endsWith("~taskboards"))) {
        lose = false;
        miss = readAlsoFails;
        throw new Error("reply lost");
      }
      return result;
    };
    host.storage.observations = kind => {
      if (miss && kind.endsWith("~taskboards")) { miss = false; throw new Error("read interrupted"); }
      return observe(kind);
    };
    const runtime = await createRuntime({ app: APP, host });
    let id: string;
    try {
      const first = runtime.boards.open({ key: "same", keepFinished: 4 });
      const next = runtime.boards.open({ key: "same" });
      if (readAlsoFails) await expect(first).rejects.toThrow();
      else expect((await first).ref).toEqual((await next).ref);
      id = (await next).ref.id;
      expect(lose).toBe(false);
      expect(miss).toBe(false);
      const rows = createRegistryStore<unknown>({ store: new ScopedStorage(host.storage, runtime.identity), kind: "taskboards" });
      expect((await rows.list({ kind: "global" })).map(row => row.id)).toEqual([id]);
    } finally { await runtime.shutdown(); }
    const reopened = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
    try { expect((await reopened.boards.open({ key: "same" })).ref.id).toBe(id); }
    finally { await reopened.shutdown(); }
  });

  it("应用未给额度时保留长键、超过两百步、完整来源与报告，重启仍可按原键读取", async () => {
    const key = "工作/".repeat(300), note = "进展".repeat(3000);
    const origins = Array.from({ length: 40 }, (_, i) => ({ session: key, input: key + i }));
    origins.push({ session: "a\0b", input: "c" }, { session: "a", input: "b\0c" });
    const first = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
    try {
      let board = await boardOf(first.boards, { key, nodes: Array.from({ length: 220 }, (_, i) => ({
        id: String(i), title: String(i), ...NODE, ...(i === 0 && { origins }),
      })) });
      for (let i = 0; i < 22; i++) board = await first.boards.report({
        ref: board.ref, expectedVersion: board.version, nodeId: "0", by: undefined, atMs: i, note, inputs: origins,
      });
    } finally { await first.shutdown(); }
    const next = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
    try {
      const board = await next.boards.open({ key });
      expect(board.nodes).toHaveLength(220);
      const node = board.nodes[0]!;
      expect(node.origins).toEqual(origins);
      expect(node.reports).toHaveLength(22);
      expect(node.reports[0]).toMatchObject({ note, inputs: origins });
    } finally { await next.shutdown(); }
  });

  function say(response: ServerResponse, text: string): void {
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(`data: ${JSON.stringify({ model: "m", choices: [{ delta: { content: text } }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\ndata: [DONE]\n\n`);
  }

  async function modelServer(calls: readonly [name: string, args: object][] = []) {
    const requests: unknown[] = [];
    const server = createServer(async (request, response) => {
      let raw = "";
      for await (const chunk of request) raw += chunk;
      requests.push(JSON.parse(raw));
      const call = calls[requests.length - 1];
      if (!call) return say(response, "done");
      const [name, args] = call;
      const delta = { tool_calls: [{ index: 0, id: "c" + requests.length, function: { name, arguments: JSON.stringify(args) } }] };
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end("data: " + JSON.stringify({ choices: [{ delta, finish_reason: "tool_calls" }] }) + "\n\ndata: [DONE]\n\n");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("missing endpoint");
    return {
      requests,
      endpoint: `http://127.0.0.1:${String(address.port)}/chat`,
      async close() {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      },
    };
  }

  async function open(storageRoot = root): Promise<Runtime> {
    return createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot }),
      preset: "local-agent",
      network: { model: true, loopback: true },
      posture: { sandbox: "workspace-write" },
      approvalPolicy: { tier: "ask-all" },
    });
  }

  async function runBound(runtime: Runtime, endpoint: string, session: Awaited<ReturnType<Runtime["sessions"]["create"]>>, key: string, collaboration: { board: string; node: string }) {
    const cred = await runtime.credentials.write({ label: `k-${key}`, secret: { plaintext: new TextEncoder().encode("synthetic") } });
    const { run } = await runtime.startAgentRun({
      session,
      collaboration,
      start: { protocol: "openai-compatible", endpoint, credentialRef: cred.ref, model: "m", messages: [{ role: "user", text: "do the step" }] },
      agent: { idempotencyKey: key, mode: "build", toolNames: [] },
    });
    const events: ModelEvent[] = [];
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        events.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
      });
    });
    for (let tries = 0; tries < 300; tries += 1) {
      const live = runtime.boards.get(runtime.boards.attemptOf(run.ref)!.board).nodes.some((node) => node.attempts.some((one) => one.state === "running" || one.state === "dispatching"));
      if (!live) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    return { run, last: events.at(-1)?.type };
  }


  it("T4 denied mutations leave the board and subtree unchanged on disk, T6 records one completed start", async () => {
    const read = { board: "" };
    const model = await modelServer([
      ["board-open", { node: "ready" }],
      ["dispatch-subagent", { instruction: "do it", idempotencyKey: "child" }],
      ["board-plan", { nodes: [{ id: "more", title: "more", ...NODE }] }],
      ["board-read", read],
    ]);
    const host = createNodeHost({ storageRoot: join(root, "store") });
    const commit = host.storage.commit.bind(host.storage), starts: unknown[] = [];
    host.storage.commit = async row => {
      const result = await commit(row);
      if (row.kind.endsWith("~idempotency")) starts.push(result.metadata);
      return result;
    };
    const first = await createRuntime({ app: APP, host, network: { model: true, loopback: true }, preset: "local-agent",
      posture: { sandbox: "workspace-write" }, rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      boardAccess: (_who, _board, action) => action !== "write" });
    try {
      const board = await boardOf(first.boards, { nodes: [{ id: "ready", title: "ready", ...NODE }] });
      read.board = board.ref.id;
      const credential = await first.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("fixture") } });
      const project = join(root, "project");
      mkdirSync(project);
      const grant = await first.workspace.authorize({ path: project });
      const session = await first.sessions.create();
      const { run } = await first.startAgentRun({ session, rootRef: grant.ref, collaboration: { board: board.ref.id },
        start: { protocol: "openai-compatible", endpoint: model.endpoint, model: "m", credentialRef: credential.ref,
          messages: [{ role: "user", text: "Work on the board" }] }, agent: { mode: "build", idempotencyKey: "one" } });
      await collectRun(run, { maxEvents: 200, maxTextChars: 4000, signal: AbortSignal.timeout(10000) });
      const results = (await session.replay(run.ref)).filter(e => e.type === "tool-result");
      expect(results.map(e => e.name)).toEqual(["board-open", "dispatch-subagent", "board-plan", "board-read"]);
      for (const result of results.slice(0, 3)) expect(result.text).toContain("TASKBOARD_ACCESS_DENIED");
      expect(results[3]?.text).toContain("ready");
      expect(starts).toMatchObject([{ state: "completed" }]);
      expect(model.requests).toHaveLength(5);
      await first.shutdown();
      const reopened = await open(join(root, "store"));
      try {
        expect(reopened.boards.get(board.ref)).toEqual(board);
        expect(reopened.subagents.list()).toHaveLength(0);
        const recovered = await reopened.sessions.open(session.ref);
        expect((await recovered!.replay(run.ref)).filter(e => e.type === "tool-result")).toEqual(results);
      } finally { await reopened.shutdown(); }
    } finally {
      await first.shutdown();
      await model.close();
    }
  });

  it("T6 a reopened fork without its own identity asks before writing, the parent still uses App identity", async () => {
    const project = join(root, "files");
    mkdirSync(project);
    const path = join(project, "note.txt");
    writeFileSync(path, "before");
    const first = await open(join(root, "store"));
    const parent = await first.sessions.create();
    const { session: fork } = await parent.fork({ inheritance: "none" });
    await first.shutdown();
    const calls: [string, object][] = [["read", { path: "note.txt" }], ["write", { path: "note.txt", text: "after" }]];
    const model = await modelServer([...calls, ...calls]);
    const checks: PermissionCheck[] = [];
    const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: join(root, "store") }), preset: "local-agent",
      network: { model: true, loopback: true }, posture: { sandbox: "workspace-write" },
      permissions: { identity: { scope: "space", principal: "person" }, port: {
        check: request => { checks.push(request); return undefined; },
        recordGrant: () => ({ grantId: "g" }), onRevoked: () => () => undefined,
      } } });
    try {
      const credential = await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("fixture") } });
      const grant = await runtime.workspace.authorize({ path: project });
      const start = async (ref: typeof parent.ref) => {
        const session = await runtime.sessions.open(ref);
        const { run } = await runtime.startAgentRun({ session: session!, rootRef: grant.ref,
          start: { protocol: "openai-compatible", endpoint: model.endpoint, model: "m", credentialRef: credential.ref,
            messages: [{ role: "user", text: "update" }] }, agent: { mode: "build", idempotencyKey: ref.id, toolNames: ["read", "write"] } });
        return run;
      };
      const child = await start(fork.ref);
      await vi.waitFor(async () => expect((await runtime.restorePendings()).some(one => one.origin?.run === child.ref.id)).toBe(true));
      expect(checks).toEqual([]);
      await child.cancel();
      expect(readFileSync(path, "utf8")).toBe("before");
      const plain = await start(parent.ref);
      await collectRun(plain, { maxEvents: 200, maxTextChars: 4000, signal: AbortSignal.timeout(10000) });
      expect([...new Set(checks.map(one => one.identity.principal))]).toEqual(["person"]);
      expect(checks.every(one => one.origin?.run === plain.ref.id)).toBe(true);
      expect(readFileSync(path, "utf8")).toBe("after");
      expect(model.requests).toHaveLength(5);
    } finally { await runtime.shutdown(); await model.close(); }
  }, 20000);

  describe("COLLAB-05 绑定的跑落在真盘上：尝试、代次、Run 索引重开后原样读回，并能接着开下一跑（真实 Node Host）", () => {
    it("跑完收场的尝试在新 Runtime 里一模一样；同一节点用新键再开一跑，尝试累加、代次不变", async () => {
      const model = await modelServer();
      try {
        const first = await open();
        const session = await first.sessions.create();
        const board = await boardOf(first.boards, { keepFinished: 5, key: "project:1", nodes: [
          { id: "root", title: "root", ...NODE, assignee: session.ref },
        ] });
        const one = await runBound(first, model.endpoint, session, "run-1", { board: board.ref.id, node: "root" });
        expect(one.last).toBe("completed");
        const written = first.boards.get(board.ref);
        const sessionId = session.ref.id;
        const runId = one.run.ref.id;
        await first.shutdown();

        const second = await open();
        try {
          const back = second.boards.get(board.ref);
          expect(back.version).toBe(written.version);
          const node = back.nodes[0]!;
          expect(node).toMatchObject({ state: "running", generation: 1 });
          expect(node.attempts).toEqual(written.nodes[0]?.attempts);
          expect(node.attempts[0]).toMatchObject({ state: "settled", generation: 1, run: { id: runId }, session: { id: sessionId }, requestKey: "start:run-1" });
          expect(second.boards.attemptOf({ kind: "run", id: runId, revision: 1 })).toEqual({ board: board.ref, node: "root", attempt: node.attempts[0]?.id, generation: 1 });

          // 重开之后接着走：同一个会话在同一个节点上新键再开一跑。
          const again = (await second.sessions.open(session.ref))!;
          const two = await runBound(second, model.endpoint, again, "run-2", { board: board.ref.id, node: "root" });
          expect(two.last).toBe("completed");
          const after = second.boards.get(board.ref).nodes[0]!;
          expect(after.attempts.map((one) => [one.requestKey, one.state, one.generation])).toEqual([
            ["start:run-1", "settled", 1],
            ["start:run-2", "settled", 1],
          ]);
          // 同一个键再用一次：拒绝，不出网。
          const requests = model.requests.length;
          await expect(runBound(second, model.endpoint, again, "run-2", { board: board.ref.id, node: "root" })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
          expect(model.requests.length).toBe(requests);
        } finally {
          await second.shutdown();
        }
      } finally {
        await model.close();
      }
    }, 30_000);
  });
});

describe("taskboard-generation", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
  const NODE = { dependsOn: [] as string[], onFailure: "fail-dependents" as const };

  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "board-generation-"));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  describe("代次、尝试和 Run 索引随板落盘，重开后原样读回（真实 Node Host）", () => {
    it("代次、尝试（含被裁掉之后）、Run → 尝试、重试，在新 Runtime 打开同一块盘后一模一样，并能接着往下走", async () => {
      const first = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
      const me = mintRef("session", "s-1");
      const other = mintRef("session", "s-2");
      let board = await boardOf(first.boards, { keepFinished: 5, nodes: [
        { id: "a", title: "a", ...NODE, assignee: me },
        { id: "b", title: "b", ...NODE },
      ] });
      board = await runBoardOf(first).beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "a",
        attempt: { session: me, requestKey: "dispatch-a", origin: { session: other, run: mintRef("run", "r-parent") }, reservation: "res-1" }, atMs: 10 });
      const attemptId = board.nodes[0]?.attempts[0]?.id as string;
      board = await runBoardOf(first).bindAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "a", attemptId, run: mintRef("run", "r-1") });
      board = await first.boards.handOver({ ref: board.ref, expectedVersion: board.version, nodeId: "a",
        from: me, to: other, note: "交给 s-2", atMs: 20 });
      board = await runBoardOf(first).settleAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "a", attemptId,
        state: "needs-reconciliation", reason: { code: "RUN_INTERRUPTED" }, atMs: 30 });
      board = await first.boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "b", to: "running" });
      board = await first.boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "b", to: "failed" });
      board = await first.boards.retry({ ref: board.ref, expectedVersion: board.version, nodeId: "b", note: "再来一次", atMs: 40 });
      const written = first.boards.get(board.ref);
      await first.shutdown();

      const second = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
      try {
        const back = second.boards.get(board.ref);
        expect(back.version).toBe(written.version);
        const byId = new Map(back.nodes.map((node) => [node.id, node]));
        expect(byId.get("a")?.generation).toBe(2);
        expect(byId.get("a")?.attempts).toEqual(written.nodes[0]?.attempts);
        expect(byId.get("a")?.attempts[0]).toMatchObject({ state: "needs-reconciliation", generation: 1, reservation: "res-1",
          run: { id: "r-1" }, origin: { run: { id: "r-parent" } }, reason: { code: "RUN_INTERRUPTED" } });
        expect(byId.get("b")).toMatchObject({ state: "ready", generation: 2 });
        expect(second.boards.attemptOf(mintRef("run", "r-1"))).toMatchObject({ node: "a", attempt: attemptId, generation: 1 });
        expect(second.boards.attemptOf(mintRef("run", "r-nope"))).toBeUndefined();
        // 重开后还能接着走：旧持有者的位置已经过期，新持有者的位置有效，同一个 Run 不能再当别的尝试。
        await expect(second.boards.report({ ref: back.ref, expectedVersion: back.version, nodeId: "b", by: undefined, note: "旧的", atMs: 50,
          scope: { node: "a", generation: 1 } })).rejects.toMatchObject({ code: "TASKBOARD_STALE_GENERATION" });
        const ok = await second.boards.report({ ref: back.ref, expectedVersion: back.version, nodeId: "a", by: undefined, session: other, note: "新的", atMs: 51,
          scope: { node: "a", generation: 2 } });
        await expect(runBoardOf(second).beginAttempt({ ref: ok.ref, expectedVersion: ok.version, nodeId: "b",
          attempt: { session: other, run: mintRef("run", "r-1"), requestKey: "dispatch-b" }, atMs: 60 })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
      } finally {
        await second.shutdown();
      }
    }, 30_000);

    it("每格一行之前（整板一行）存下的板读回来时不认、不迁移，那一行删掉：Runtime 照常起来，同一个键开出一张新的空板（T5）", async () => {
      const seed = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
      const rowsOf = () => createRegistryStore<unknown>({ store: new ScopedStorage(createNodeHost({ storageRoot: root }).storage, seed.identity), kind: "taskboards" });
      try {
        const rows = rowsOf();
        await rows.put({ scope: { kind: "global" }, id: "old-board", shape: 1, value: {
          id: "old-board", key: "old-board", version: 3,
          nodes: [{ id: "x", title: "x", dependsOn: [], parent: undefined, onFailure: "block-for-human", state: "ready", assignee: undefined, reports: [],
            generation: 1, attempts: [] }],
        } });
        expect((await rows.list({ kind: "global" })).map((row) => row.id)).toContain("old-board");
      } finally {
        await seed.shutdown();
      }
      const reopened = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
      try {
        expect(() => reopened.boards.get(mintRef("task-board", "old-board"))).toThrow(expect.objectContaining({ code: "TASKBOARD_NOT_FOUND" }));
        const opened = await reopened.boards.open({ key: "old-board" });
        expect(opened.ref.id).not.toBe("old-board");
        expect(opened).toMatchObject({ version: 1, nodes: [] });
        expect(reopened.ledgerFailures).toEqual([]);
      } finally {
        await reopened.shutdown();
      }
      // 读回时那一行旧格式删掉了，不留在盘上。
      expect((await rowsOf().list({ kind: "global" })).map((row) => row.id)).not.toContain("old-board");
    }, 30_000);

    it("损坏的板头编号不会影响同盘好板，两次重开都保留待修行", async () => {
      const seed = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
      const good = await seed.boards.open({ key: "healthy" });
      await seed.shutdown();
      const scope = { kind: "global" } as const;
      const host = createNodeHost({ storageRoot: root });
      const store = createRegistryStore<Record<string, unknown>>({ store: new ScopedStorage(host.storage, seed.identity), kind: "taskboards" });
      const original = (await store.list(scope))[0]!;
      await store.put({ scope, id: "_bad", shape: original.shape, value: { ...original.value, id: "_bad", key: "broken" } });
      for (let i = 0; i < 2; i++) {
        const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
        try {
          expect(runtime.boards.refs()).toEqual([good.ref]);
          expect((await runtime.boards.open({ key: "healthy" })).ref).toEqual(good.ref);
          expect(runtime.ledgerFailures).toEqual([expect.objectContaining({ kind: "stored-row-skipped" })]);
          expect((await store.list(scope)).map(r => r.id)).toContain("_bad");
        } finally { await runtime.shutdown(); }
      }
    });

    it.each(["body", "identity", "cells", "cell"])("retains healthy cells across two restarts with a damaged %s", async mode => {
      const host = createNodeHost({ storageRoot: root });
      const seed = await createRuntime({ app: APP, host });
      const good = (await boardOf(seed.boards, { key: "intact", nodes: [{ id: "g", title: "good", ...NODE }] })).ref;
      const bad = (await boardOf(seed.boards, { key: "to-fix", nodes: [{ id: "x", title: "keep", ...NODE }] })).ref;
      await seed.shutdown();
      const storage = createNodeHost({ storageRoot: root }).storage;
      const scope = { kind: "global" } as const;
      const store = createRegistryStore<Record<string, unknown>>({ store: new ScopedStorage(storage, seed.identity), kind: "taskboards" });
      const id = mode === "cell" ? bad.id + ".1" : bad.id;
      const original = (await store.get(scope, id))!;
      const change = { scope, id, shape: original.shape, expectedAt: original.at };
      if (mode === "body") {
        const key = { kind: APP.appId + "~taskboards", id: "global." + id };
        const meta = (await storage.get(key))!;
        await storage.commit({ ...key, expectedVersion: meta.version, metadata: meta.metadata, secureBody: new Uint8Array([1]) });
      } else {
        const damage = mode === "identity" ? { id: good.id } : mode === "cells" ? { cells: null } : { node: null };
        await store.put({ ...change, value: { ...original.value, ...damage } });
      }
      for (const repaired of [false, false, true]) {
        if (repaired) await store.put({ ...change, expectedAt: original.at + 1, value: original.value });
        const next = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
        try {
          expect(next.boards.get(good).nodes.map(node => node.title)).toEqual(["good"]);
          if (!repaired) {
            expect(next.boards.refs().map(ref => ref.id)).not.toContain(bad.id);
            expect(next.ledgerFailures.some(entry => entry.kind === "stored-row-skipped")).toBe(true);
          } else {
            expect(next.boards.get(bad).nodes.map(node => node.title)).toEqual(["keep"]);
          }
        } finally { await next.shutdown(); }
      }
    });

    it("一张板的格缺了行：Runtime 照常起来，好板读回，坏板不读回、行原样留在盘上、记一条 stored-row-skipped，同一个键再开是新板；再重开一样（T5）", async () => {
      const seed = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
      const rowsOf = () => createRegistryStore<{ readonly kind?: string }>({ store: new ScopedStorage(createNodeHost({ storageRoot: root }).storage, seed.identity), kind: "taskboards" });
      let good: string;
      let bad: string;
      try {
        good = (await boardOf(seed.boards, { key: "good", nodes: [{ id: "g", title: "g", ...NODE }] })).ref.id;
        bad = (await boardOf(seed.boards, { key: "bad", nodes: [{ id: "a", title: "a", ...NODE }, { id: "b", title: "b", ...NODE }] })).ref.id;
      } finally {
        await seed.shutdown();
      }
      // 存储被外部改坏：坏板列着的第一格那一行没了。
      const lost = (await rowsOf().list({ kind: "global" })).find((row) => row.id === `${bad}.1`)!;
      await rowsOf().purge({ kind: "global" }, lost.id, { expectedAt: lost.at });
      const onDisk = async () => (await rowsOf().list({ kind: "global" })).map((row) => row.id).filter((id) => id.startsWith(bad)).sort();
      expect(await onDisk()).toEqual([bad, `${bad}.2`]);

      const reopenAndLook = async (): Promise<string> => {
        const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
        try {
          expect(runtime.boards.get(mintRef("task-board", good)).nodes.map((node) => node.id)).toEqual(["g"]);
          expect(runtime.boards.refs().map((ref) => ref.id)).not.toContain(bad);
          expect(() => runtime.boards.get(mintRef("task-board", bad))).toThrow(expect.objectContaining({ code: "TASKBOARD_NOT_FOUND" }));
          expect(runtime.ledgerFailures).toEqual([expect.objectContaining({ kind: "stored-row-skipped",
            detail: expect.stringContaining(`stored task board ${bad} lists step row 1, which is not stored`) })]);
          const fresh = await runtime.boards.open({ key: "bad" });
          expect(fresh.ref.id).not.toBe(bad);
          expect(fresh.nodes).toEqual([]);
          return fresh.ref.id;
        } finally {
          await runtime.shutdown();
        }
      };
      const fresh = await reopenAndLook();
      expect(await onDisk()).toEqual([bad, `${bad}.2`]);
      // 再重开一次：结果不变，同一个键回的是上一次新开的那张。
      expect(await reopenAndLook()).toBe(fresh);
      expect(await onDisk()).toEqual([bad, `${bad}.2`]);
    }, 30_000);
  });
});

describe("taskboard-input-refs", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
  const ref = (n: number): InputRef => ({ session: "s-1", input: `steer-${String(n)}` });

  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "board-input-refs-"));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  describe("节点的 origins 与进展的 inputs 落盘，重开后原样读回（真实 Node Host）", () => {
    it("origins、report.inputs 在新 Runtime 打开同一块盘后一模一样；被拒的 9 条没有留下任何东西", async () => {
      const first = await createRuntime({ app: APP, config: { orchestration: { board: { maxInputRefs: 8 } } }, host: createNodeHost({ storageRoot: root }) });
      const session = mintRef("session", "s-1");
      let board = await boardOf(first.boards, { keepFinished: 4, nodes: [
        { id: "plan", title: "plan", dependsOn: [], onFailure: "block-for-human", assignee: session, origins: [ref(1), ref(2)] },
        { id: "plain", title: "plain", dependsOn: [], onFailure: "block-for-human" },
      ] });
      board = await first.boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "plan", by: undefined, session,
        note: "按补充 #2 改了范围", atMs: 5, to: "running", inputs: [ref(2)] });
      board = await first.boards.add({ ref: board.ref, expectedVersion: board.version,
        nodes: [{ id: "later", title: "later", dependsOn: ["plan"], onFailure: "fail-dependents", origins: [ref(3)] }]});
      // 被拒的：9 条。
      await expect(first.boards.add({ ref: board.ref, expectedVersion: board.version,
        nodes: [{ id: "too-many", title: "x", dependsOn: [], onFailure: "fail-dependents", origins: Array.from({ length: 9 }, (_, at) => ref(at + 1)) }]}))
        .rejects.toMatchObject({ code: "TASKBOARD_PROPOSAL_INVALID" });
      const written = first.boards.get(board.ref);
      await first.shutdown();

      const second = await createRuntime({ app: APP, config: { orchestration: { board: { maxInputRefs: 8 } } }, host: createNodeHost({ storageRoot: root }) });
      try {
        const back = second.boards.get(board.ref);
        expect(back.version).toBe(written.version);
        const byId = new Map(back.nodes.map((node) => [node.id, node]));
        expect(byId.get("plan")?.origins).toEqual([ref(1), ref(2)]);
        expect(byId.get("plan")?.reports.at(-1)?.inputs).toEqual([ref(2)]);
        expect(byId.get("later")?.origins).toEqual([ref(3)]);
        expect("origins" in (byId.get("plain") ?? {})).toBe(false);
        expect(byId.has("too-many")).toBe(false);
        // 重开之后继续累计：4 条已有 + ... 仍受同一个上限约束。
        const more = await second.boards.reassign({ ref: back.ref, expectedVersion: back.version, nodeId: "later", assignee: session,
          origins: [ref(4), ref(5), ref(6), ref(7), ref(8)] });
        expect(more.nodes.find((node) => node.id === "later")?.origins).toHaveLength(6);
        await expect(second.boards.reassign({ ref: more.ref, expectedVersion: more.version, nodeId: "later", assignee: undefined,
          origins: [ref(9), ref(10), ref(11)] })).rejects.toMatchObject({ code: "TASKBOARD_PROPOSAL_INVALID" });
      } finally {
        await second.shutdown();
      }
    }, 30_000);
  });
});

describe("taskboard-node-conflicts", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
  const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };

  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "board-node-conflicts-"));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  describe("P2k 每一步最后被改时的版本落盘，重开后照样按节点判冲突（真实 Node Host）", () => {
    it("重开之后：拿着旧版本，那一步没变就落下，被改过就冲突、说出是哪一步", async () => {
      const one = mintRef("session", "s-1"), two = mintRef("session", "s-2");
      const first = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
      const board = await boardOf(first.boards, { keepFinished: 10, nodes: [
        { id: "project", title: "project", ...NODE },
        { id: "a", title: "a", ...NODE, parent: "project", assignee: one },
        { id: "b", title: "b", ...NODE, parent: "project", assignee: two },
      ] });
      const seen = board.version;
      const moved = await first.boards.report({ ref: board.ref, expectedVersion: seen, nodeId: "b", by: undefined, session: two, note: "b 动了", atMs: 1 });
      const written = first.boards.get(board.ref);
      await first.shutdown();

      const second = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
      try {
        const back = second.boards.get(board.ref);
        expect(back.nodes.map((node) => [node.id, node.changedAt])).toEqual(written.nodes.map((node) => [node.id, node.changedAt]));
        expect(back.nodes.find((node) => node.id === "b")!.changedAt).toBe(moved.version);
        // a did not move since `seen`: its holder reports from that version and it lands, after the reopen too.
        await second.boards.report({ ref: board.ref, expectedVersion: seen, nodeId: "a", by: undefined, session: one, note: "a 接着做", atMs: 2 });
        // b moved after `seen`: refused, naming it; nothing written.
        const before = second.boards.get(board.ref);
        await expect(second.boards.report({ ref: board.ref, expectedVersion: seen, nodeId: "b", by: undefined, session: two, note: "旧版本", atMs: 3 }))
          .rejects.toMatchObject({ code: "TASKBOARD_CONFLICT", message: expect.stringMatching(/Step "b" changed after version/) });
        expect(second.boards.get(board.ref)).toEqual(before);
      } finally {
        await second.shutdown();
      }
    }, 30_000);
  });
});

describe("taskboard-external-checks", () => {
  /**
   * A real Node Host, a real file, a real restart (docs/slices/taskboard-collaboration.md, 外部条件 and 重启): the App's
   * checker reads a file it may read (read-only, bounded); the looks run in the Runtime's own queue lane on disk; after a
   * restart the looks move to a new generation and the wait gets one look now.
   */
  const dirs: string[] = [];
  afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

  function fileChecker(root: string, looked: string[]): ConditionCheckers {
    const inside = (path: unknown): string | undefined => {
      if (typeof path !== "string") return undefined;
      const full = resolve(root, path);
      return full.startsWith(root + sep) ? full : undefined;
    };
    return {
      describe: (id) => (id === "file" ? {
        readOnly: true,
        checkParams: (params: JsonValue) => {
          const one = params as { path?: unknown; contains?: unknown } | null;
          if (inside(one?.path) === undefined) return "path is a file inside the watched folder";
          return typeof one?.contains === "string" && one.contains.length > 0 ? undefined : "contains is the text to wait for";
        },
      } : undefined),
      check: async ({ check }) => {
        const { path, contains } = check.params as { path: string; contains: string };
        looked.push(path);
        let text: string;
        try {
          text = (await readFile(inside(path) as string, "utf8")).slice(0, 4_096);
        } catch (error) {
          if ((error as { code?: string }).code === "ENOENT") return { status: "pending", note: "not there yet" };
          throw error;
        }
        return text.includes(contains) ? { status: "satisfied", source: { ref: path } } : { status: "pending", note: "not ready yet" };
      },
    };
  }

  describe("真实 Node Host：文件检查器、本机队列的检查道、重启只补一次", () => {
    it("等文件里出现 READY：重启前几次 pending；重启后代次 +1、当下补看一次，满足后接续 eligible", async () => {
      const home = mkdtempSync(join(tmpdir(), "prologue-external-"));
      dirs.push(home);
      const watched = join(home, "watched");
      const { mkdirSync } = await import("node:fs");
      mkdirSync(watched);
      const looked: string[] = [];
      const open = () => createRuntime({
        app: { appId: "prologue.external.live", appVersion: "1.0.0" }, host: createNodeHost({ storageRoot: join(home, "store") }), preset: "local-agent", network: { model: true },
        config: { waits: { external: { minFirstMs: 20, maxIntervalMs: 60 } } },
        conditionCheckers: fileChecker(watched, looked),
      });
      let runtime: Runtime = await open();
      const me = (await runtime.sessions.create()).ref;
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [{ id: "p", title: "waits on a file", dependsOn: [], onFailure: "block-for-human", assignee: me }] });
      await runtime.boards.transition({ ref: board.ref, nodeId: "p", to: "running" });
      const { wait } = await runtime.waits.arm({ session: me, by: "app", reason: "the build writes READY", arrangement: {
        scope: { kind: "board-step" as const, board: board.ref.id, node: "p", generation: 1 },
        on: [{ kind: "external", check: { checker: { id: "file" }, params: { path: "status.txt", contains: "READY" }, source: { kind: "file", id: "status.txt" } } }],
        mode: "all", until: "success", onFailure: "block", onEarlyContinue: "keep", deadlineMs: Date.now() + 60_000, autoContinue: true } });
      await runtime.boards.transition({ ref: board.ref, nodeId: "p", to: "waiting" });
      for (const deadline = Date.now() + 5_000; looked.length < 2;) {
        if (Date.now() > deadline) throw new Error("the checker never looked");
        await new Promise((done) => setTimeout(done, 10));
      }
      expect(runtime.waits.get(wait.ref.id)?.state).toBe("waiting");
      await runtime.shutdown();

      writeFileSync(join(watched, "status.txt"), "build: READY\n");
      const before = looked.length;
      runtime = await open();
      try {
        for (const deadline = Date.now() + 5_000; runtime.waits.get(wait.ref.id)?.state === "waiting";) {
          if (Date.now() > deadline) throw new Error("the wait never settled after the restart");
          await new Promise((done) => setTimeout(done, 10));
        }
        const back = runtime.waits.get(wait.ref.id)!;
        expect([back.state, back.checks?.generation, back.observations[0]?.status]).toEqual(["satisfied", 2, "satisfied"]);
        // One look after the restart, not the ones missed while it was down.
        expect(looked.length - before).toBe(1);
        const step = runtime.boards.get(board.ref).nodes.find((one) => one.id === "p");
        expect(step?.continuation?.state).toBe("eligible");
        expect(runtime.ledgerFailures).toEqual([]);
      } finally {
        await runtime.shutdown();
      }
    }, 30_000);
  });
});
