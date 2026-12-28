import { dialogue, pendingTools } from "./support/history-rows.js";
import { sessionCommands } from "../src/session/core/index.js";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { createServer, type Server, type ServerResponse } from "node:http";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createRuntime,
  projectInputReceipts,
  type ModelEvent,
  type PrologueHost,
  type Run,
  type Runtime,
  type PrologueError,
  type SteerReceipt,
} from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { bound } from "./support/bound.js";

/**
 * 会话在真实 Node Host 磁盘上：显式续聊、工具事实续聊、App 自有条目、注入边界跨进程、输入回执。
 * 每个顶层 describe 对应合并前的一个 `<名字>.live.test.ts`（名字即原文件名），同名的 `<名字>.test.ts` 是它在内存 Host 上的那一半。
 */

describe("agent-continuation", () => {
  const MINE = { appId: "prologue.harness", appVersion: "0.1.0" };
  const THEIRS = { appId: "someone.else", appVersion: "0.1.0" };

  function says(text: string) {
    return [
      `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
      "data: [DONE]\n",
    ];
  }

  function spoken(body: string | undefined): { role: string; content: string }[] {
    return dialogue(body).filter((row) => !row.content.startsWith("[historical "));
  }

  function terminal(run: Run): Promise<ModelEvent> {
    return new Promise((resolve) => {
      run.subscribe((event) => {
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve(event);
        }
      });
    });
  }

  function isUserPrompt(
    event: ModelEvent,
  ): event is Extract<ModelEvent, { type: "prompt" }> & { readonly role: "user" } {
    return event.type === "prompt" && event.role === "user";
  }

  function scriptedNodeHost(
    storageRoot: string,
    frames: readonly (readonly string[])[],
    probe: { bodies?: string[]; prepareCount?: number; bodyText?: string },
  ): PrologueHost {
    const node = createNodeHost({ storageRoot });
    let turn = 0;
    let next = 1;
    return {
      ...node,
      async prepareModelNetwork(input) {
        const bodyText = new TextDecoder().decode(input.body);
        probe.bodyText = bodyText;
        probe.bodies = [...(probe.bodies ?? []), bodyText];
        probe.prepareCount = (probe.prepareCount ?? 0) + 1;
        return { id: `scripted-${next++}` };
      },
      async executeModelNetwork(input) {
        const current = frames[turn] ?? [];
        turn += 1;
        for (const frame of current) {
          input.onFrame(frame);
        }
        return "completed";
      },
      async cancelModelNetwork() {
        return;
      },
      async inspectModelNetwork() {
        return { status: "completed", dispatched: true, retryable: false, retryAfterMs: undefined };
      },
    };
  }

  let store: string;
  let project: string;

  beforeEach(() => {
    store = mkdtempSync(join(tmpdir(), "prologue-cont-store-"));
    project = mkdtempSync(join(tmpdir(), "prologue-cont-proj-"));
    writeFileSync(join(project, "a.ts"), "export const a = 1;\n");
  });

  afterEach(() => {
    rmSync(store, { recursive: true, force: true });
    rmSync(project, { recursive: true, force: true });
  });

  describe("真实 Node Host 磁盘上的显式续聊", () => {
    it("关 Runtime 再打开同一 Session，前文还在且不重放执行", async () => {
      const probe: { bodies?: string[]; prepareCount?: number; bodyText?: string } = {};
      const firstHost = scriptedNodeHost(store, [says("TOKEN-BETA"), says("TOKEN-DELTA")], probe);
      const first = await createRuntime({
        app: MINE,
        host: firstHost,
        preset: "local-agent",
        network: { model: true },
      });
      const written = await first.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await first.workspace.authorize({ path: project });
      const session = await first.sessions.create();
      const started = await first.startAgentRun({
        session,
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: written.ref,
          messages: [{ role: "user", text: "TOKEN-ALPHA" }],
        },
        agent: { idempotencyKey: "live-1", mode: "plan" },
      });
      expect((await terminal(started.run)).type).toBe("completed");
      const persisted = await session.conversation();
      expect(persisted.turns[0]?.user.map((one) => one.text)).toEqual(["TOKEN-ALPHA"]);
      expect(persisted.turns[0]?.assistant).toBe("TOKEN-BETA");
      const sessionRef = session.ref;
      await first.shutdown();

      const secondProbe: { bodies?: string[]; prepareCount?: number; bodyText?: string } = {};
      const secondHost = scriptedNodeHost(store, [says("TOKEN-DELTA")], secondProbe);
      const second = await createRuntime({
        app: MINE,
        host: secondHost,
        preset: "local-agent",
        network: { model: true },
      });
      const reopened = await second.sessions.open(sessionRef);
      expect(reopened).toBeDefined();
      const again = await reopened!.conversation();
      expect(again.turns[0]?.user.map((one) => one.text)).toEqual(["TOKEN-ALPHA"]);
      expect(again.turns[0]?.assistant).toBe("TOKEN-BETA");
      const credential = await second.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const root = await second.workspace.authorize({ path: project });
      const continued = await second.startAgentRun({
        session: reopened!,
        rootRef: root.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: credential.ref,
          messages: [{ role: "user", text: "TOKEN-GAMMA" }],
        },
        agent: { idempotencyKey: "live-2", mode: "plan" },
        history: "session",
      });
      const continuedEvents: ModelEvent[] = [];
      continued.run.subscribe((event) => continuedEvents.push(event));
      expect((await terminal(continued.run)).type).toBe("completed");
      expect(spoken(secondProbe.bodies?.[0])).toEqual([
        { role: "user", content: "TOKEN-ALPHA" },
        { role: "assistant", content: "TOKEN-BETA" },
        { role: "user", content: "TOKEN-GAMMA" },
      ]);
      expect(continuedEvents.filter(isUserPrompt).map((event) => event.text)).toEqual(["TOKEN-GAMMA"]);
      expect(continuedEvents.filter((event) => event.type === "tool-call")).toEqual([]);
      await second.shutdown();
    });

    it("同一个存储根，异应用打不开，读不到对话", async () => {
      const probe: { bodies?: string[] } = {};
      const host = scriptedNodeHost(store, [says("TOKEN-BETA")], probe);
      const mine = await createRuntime({
        app: MINE,
        host,
        preset: "local-agent",
        network: { model: true },
      });
      const theirs = await createRuntime({
        app: THEIRS,
        host,
        preset: "local-agent",
        network: { model: true },
      });
      const written = await mine.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await mine.workspace.authorize({ path: project });
      const session = await mine.sessions.create();
      const started = await mine.startAgentRun({
        session,
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: written.ref,
          messages: [{ role: "user", text: "TOKEN-ALPHA" }],
        },
        agent: { idempotencyKey: "live-iso", mode: "plan" },
      });
      await terminal(started.run);
      await session.conversation();
      expect(await theirs.sessions.open(session.ref)).toBeUndefined();
      await mine.shutdown();
      await theirs.shutdown();
    });
  });
});

describe("session-tool-history", () => {
  const MINE = { appId: "prologue.harness", appVersion: "0.1.0" };

  function says(text: string) {
    return [
      `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
      "data: [DONE]\n",
    ];
  }

  function readCall(id: string, path: string) {
    return [
      `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":${JSON.stringify(id)},"function":{"name":"read","arguments":${JSON.stringify(JSON.stringify({ path }))}}}]}}]}\n`,
      "data: [DONE]\n",
    ];
  }

  function spoken(body: string | undefined): { role: string; content: string }[] {
    return dialogue(body).filter((row) => !row.content.startsWith("[historical "));
  }

  function historicalFacts(body: string | undefined): Record<string, unknown>[] {
    const out: Record<string, unknown>[] = [];
    for (const row of dialogue(body)) {
      const match = /^\[historical (\S+) (\S+)\]\n([\s\S]*)$/.exec(row.content);
      if (match?.[3] === undefined) {
        continue;
      }
      out.push(JSON.parse(match[3]) as Record<string, unknown>);
    }
    return out;
  }

  function terminal(run: Run): Promise<ModelEvent> {
    return new Promise((resolve) => {
      run.subscribe((event) => {
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve(event);
        }
      });
    });
  }

  function isUserPrompt(
    event: ModelEvent,
  ): event is Extract<ModelEvent, { type: "prompt" }> & { readonly role: "user" } {
    return event.type === "prompt" && event.role === "user";
  }

  function scriptedNodeHost(
    storageRoot: string,
    frames: readonly (readonly string[])[],
    probe: { bodies?: string[]; prepareCount?: number; bodyText?: string },
  ): PrologueHost {
    const node = createNodeHost({ storageRoot });
    let turn = 0;
    let next = 1;
    return {
      ...node,
      async prepareModelNetwork(input) {
        const bodyText = new TextDecoder().decode(input.body);
        probe.bodyText = bodyText;
        probe.bodies = [...(probe.bodies ?? []), bodyText];
        probe.prepareCount = (probe.prepareCount ?? 0) + 1;
        return { id: `scripted-${next++}` };
      },
      async executeModelNetwork(input) {
        const current = frames[turn] ?? [];
        turn += 1;
        for (const frame of current) {
          input.onFrame(frame);
        }
        return "completed";
      },
      async cancelModelNetwork() {
        return;
      },
      async inspectModelNetwork() {
        return { status: "completed", dispatched: true, retryable: false, retryAfterMs: undefined };
      },
    };
  }

  let store: string;
  let project: string;

  beforeEach(() => {
    store = mkdtempSync(join(tmpdir(), "prologue-tool-hist-store-"));
    project = mkdtempSync(join(tmpdir(), "prologue-tool-hist-proj-"));
    writeFileSync(join(project, "a.ts"), "export const a = 1;\n");
  });

  afterEach(() => {
    rmSync(store, { recursive: true, force: true });
    rmSync(project, { recursive: true, force: true });
  });

  describe("真实 Node Host 磁盘上的工具事实续聊", () => {
    it("关 Runtime 再打开同一 Session，下一请求仍含工具事实且不重放执行", async () => {
      const probe: { bodies?: string[]; prepareCount?: number; bodyText?: string } = {};
      const firstHost = scriptedNodeHost(
        store,
        [readCall("c-live", "a.ts"), says("TOKEN-BETA"), says("TOKEN-DELTA")],
        probe,
      );
      const first = await createRuntime({
        app: MINE,
        host: firstHost,
        preset: "local-agent",
        network: { model: true },
      });
      const written = await first.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await first.workspace.authorize({ path: project });
      const session = await first.sessions.create();
      const started = await first.startAgentRun({
        session,
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: written.ref,
          messages: [{ role: "user", text: "TOKEN-ALPHA" }],
        },
        agent: { idempotencyKey: "live-tool-1", mode: "plan" },
      });
      expect((await terminal(started.run)).type).toBe("completed");
      const persisted = await session.conversation();
      expect(persisted.turns[0]?.entries.some((entry) => entry.kind === "tool-call" && entry.callId === "c-live")).toBe(
        true,
      );
      const before = readFileSync(join(project, "a.ts"), "utf8");
      const sessionRef = session.ref;
      await first.shutdown();

      const secondProbe: { bodies?: string[]; prepareCount?: number; bodyText?: string } = {};
      const secondHost = scriptedNodeHost(store, [says("TOKEN-DELTA")], secondProbe);
      const second = await createRuntime({
        app: MINE,
        host: secondHost,
        preset: "local-agent",
        network: { model: true },
      });
      const reopened = await second.sessions.open(sessionRef);
      expect(reopened).toBeDefined();
      const credential = await second.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const root = await second.workspace.authorize({ path: project });
      const continuedEvents: ModelEvent[] = [];
      const continued = await second.startAgentRun({
        session: reopened!,
        rootRef: root.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: credential.ref,
          messages: [{ role: "user", text: "TOKEN-GAMMA" }],
        },
        agent: { idempotencyKey: "live-tool-2", mode: "plan" },
        history: "session",
      });
      continued.run.subscribe((event) => continuedEvents.push(event));
      expect((await terminal(continued.run)).type).toBe("completed");
      expect(secondProbe.prepareCount).toBe(1);
      expect(pendingTools(secondProbe.bodies?.[0])).toBe(false);
      expect(spoken(secondProbe.bodies?.[0])).toEqual([
        { role: "user", content: "TOKEN-ALPHA" },
        { role: "assistant", content: "TOKEN-BETA" },
        { role: "user", content: "TOKEN-GAMMA" },
      ]);
      expect(
        historicalFacts(secondProbe.bodies?.[0]).some(
          (fact) => fact.kind === "tool-call" && fact.callId === "c-live" && fact.name === "read",
        ),
      ).toBe(true);
      expect(
        historicalFacts(secondProbe.bodies?.[0]).some(
          (fact) => fact.kind === "tool-result" && fact.callId === "c-live" && String(fact.text).includes("export const a = 1"),
        ),
      ).toBe(true);
      expect(continuedEvents.filter(isUserPrompt).map((event) => event.text)).toEqual(["TOKEN-GAMMA"]);
      expect(continuedEvents.filter((event) => event.type === "tool-call")).toEqual([]);
      expect(continuedEvents.filter((event) => event.type === "tool-result")).toEqual([]);
      expect(readFileSync(join(project, "a.ts"), "utf8")).toBe(before);
      await second.shutdown();
    });
  });
});

describe("session-app-entries", () => {
  const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "entries-"));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const node = (): Promise<Runtime> =>
    createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });

  describe("App 自有条目（真实 Node Host、真实磁盘）", () => {
    it("keeps all imported app notes, long data and every objective condition unless the App chose a budget", async () => {
      const first = await node();
      const body = "source-原文".repeat(16384);
      const conditions = Array.from({ length: 13 }, (_, i) => ({
        kind: "checks-passed" as const, executable: "node", argv: ["test-" + String(i)],
      }));
      const session = await first.sessions.create();
      const ref = session.ref;
      let other: typeof ref;
      try {
        await session.appendEntry({ key: "note", data: body });
        await session.setObjective({ description: "Verify every part", conditions });
        const exported = await session.exportPackage();
        const entries = Array.from({ length: 2003 }, (_, i) => ({ atMs: i, seq: i + 1, key: "item", data: i }));
        const imported = await first.sessions.import({ ...exported, entries });
        expect((await imported.appendEntry({ key: "end", data: "last" })).seq).toBe(2004);
        other = imported.ref;
      } finally { await first.shutdown(); }
      const second = await node();
      try {
        const saved = await second.sessions.open(ref);
        expect((await saved!.entries())[0]?.data).toBe(body);
        expect((await saved!.objective())?.conditions).toEqual(conditions);
        const items = await (await second.sessions.open(other))!.entries();
        expect(items).toHaveLength(2004);
        expect(items[0]).toMatchObject({ data: 0, seq: 1 });
        expect(items.at(-1)).toMatchObject({ data: "last", seq: 2004 });
      } finally { await second.shutdown(); }
    });

    it("记一条 → 关 Runtime → 换一个 Runtime 重开：条目还在，序号和时刻不变", async () => {
      const first = await node();
      const session = await first.sessions.create();
      const held = await session.appendEntry({ key: "ui.seen", data: { turn: 1, at: "2026-09-30" } });
      await first.shutdown();

      const second = await node();
      const reopened = await second.sessions.open(session.ref);
      const back = await reopened!.entries();
      expect(back).toHaveLength(1);
      expect(back[0]).toEqual(held);
      // 重开之后接着记，序号接着数。
      const next = await reopened!.appendEntry({ key: "ui.seen", data: { turn: 2 } });
      expect(next.seq).toBe(2);
      await second.shutdown();
    });

    it("导出在一台 Runtime，导入在另一台：条目脱敏后还原得回来", async () => {
      const first = await node();
      const session = await first.sessions.create();
      await session.appendEntry({ key: "note", data: "kept at /Users/me/private/notes" });
      const pkg = JSON.parse(JSON.stringify(await session.exportPackage())) as unknown;
      await first.shutdown();

      const second = await node();
      const imported = await second.sessions.import(pkg);
      const back = await imported.entries();
      expect(back).toHaveLength(1);
      expect(back[0]?.data).toBe("kept at [path]");
      await second.shutdown();
    });

    it("清除之后重开：会话没了，条目也没了", async () => {
      const first = await node();
      const session = await first.sessions.create();
      await session.appendEntry({ key: "k", data: 1 });
      await session.purge(await session.previewPurge());
      await first.shutdown();

      const second = await node();
      const reopened = await second.sessions.open(session.ref);
      expect(reopened === undefined || (await reopened.entries().catch(() => [])).length === 0).toBe(true);
      await second.shutdown();
    });
  });
});

describe("session-injection-boundaries", () => {
  const cleanup: (() => Promise<unknown> | void)[] = [];
  afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });
  const APP = { appId: "prologue.work-injection.live", appVersion: "1.0.0" };
  const say = (text: string) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text } }] })}\n\ndata: [DONE]\n\n`;

  it("SAI-07/10: Node HTTP consumes an ordinary Work notice live; a later notice survives two hours and process reopen without an automatic Run", async () => {
    const home = mkdtempSync(join(tmpdir(), "prologue-work-notice-"));
    cleanup.push(() => rmSync(home, { recursive: true, force: true }));
    const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>(), bodies: string[] = [];
    let board = "";
    const server = createServer(async (request, response) => {
      let body = ""; for await (const chunk of request) body += chunk;
      bodies.push(body); response.writeHead(200, { "content-type": "text/event-stream" });
      if (bodies.length === 1) {
        entered.resolve(); await release.promise;
        response.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "read", function: { name: "board-read", arguments: JSON.stringify({ board }) } }] } }] })}\n\ndata: [DONE]\n\n`);
      } else response.end(say("read the Work notice"));
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    cleanup.push(async () => { release.resolve(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
    const address = server.address(); if (!address || typeof address === "string") throw new Error("No loopback endpoint");
    const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: home }), preset: "local-agent", network: { model: true, loopback: true },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }] });
    cleanup.push(() => runtime.shutdown(), () => release.resolve());
    const target = await bound(runtime); board = target.collaboration.board;
    const from = await runtime.sessions.create(), credentialRef = (await runtime.credentials.write({ label: "synthetic", secret: { plaintext: new TextEncoder().encode("test-only") } })).ref;
    const model = { protocol: "openai-compatible" as const, endpoint: `http://127.0.0.1:${address.port}/chat`, model: "scripted", credentialRef };
    const launched = await runtime.startAgentRun({ ...target, start: { ...model, messages: [{ role: "user", text: "parent working" }] },
      agent: { idempotencyKey: "parent", mode: "build", toolNames: ["board-read"] } });
    await entered.promise;
    const receive = async (key: string) => {
      const receipt = await runtime.delivery.inject({ to: target.session.ref, from: from.ref, body: `Work notice ${key}`, idempotencyKey: key });
      return runtime.delivery.get(receipt.envelope);
    };
    const live = await receive("live"); release.resolve();
    await vi.waitFor(() => expect(launched.run.state).toBe("completed"));
    expect(bodies).toHaveLength(2); expect(bodies[0]).not.toContain(live.body); expect(bodies[1]).toContain(live.body);
    expect(await sessionCommands(target.session).pendingInjections()).toEqual([]);
    const after = await receive("after-parent-end");
    expect(await target.session.terminalRuns()).toHaveLength(1);
    await runtime.shutdown();
    const count = bodies.length;
    const program = `
    import { sessionCommands } from './packages/sdk/dist/session/core/index.js';
    import { createRuntime } from './packages/sdk/dist/index.js';
    import { createNodeHost } from './packages/sdk/dist/node.js';
    const data = JSON.parse(process.argv[1]);
    const host = createNodeHost({storageRoot:data.home}), readClock = host.readClock.bind(host);
    host.readClock = async () => ({...await readClock(), wallTimeMs: Date.now() + 7200000});
    const runtime = await createRuntime({app:data.app,host,preset:'local-agent',network:{model:true,loopback:true}});
    const session = await runtime.sessions.open(data.target);
    const before = {pending:await sessionCommands(session).pendingInjections(),runs:await session.terminalRuns()};
    const credentialRef = (await runtime.credentials.write({label:'synthetic-reopened',secret:{plaintext:new TextEncoder().encode('test-only')}})).ref;
    const next = await runtime.startAgentRun({session,collaboration:data.collaboration,workspace:'app',history:'session',
      start:{...data.model,credentialRef,messages:[{role:'user',text:'explicitly continue'}]},agent:{idempotencyKey:'explicit-next',mode:'build',toolNames:[]}});
    while (!['completed','failed','cancelled'].includes(next.run.state)) await new Promise(resolve=>setTimeout(resolve,10));
    const replay = await session.replay(next.run.ref);
    await runtime.acceptInjection({envelope:data.envelope,accepted:true});
    const after = await sessionCommands(session).pendingInjections();
    await runtime.shutdown(); process.stdout.write(JSON.stringify({before,after,replay,state:next.run.state}));
  `;
    const reopened = JSON.parse((await promisify(execFile)(process.execPath, ["--input-type=module", "-e", program,
      JSON.stringify({ app: APP, home, target: target.session.ref, collaboration: target.collaboration, model, envelope: after.ref })], { cwd: process.cwd() })).stdout);
    expect(reopened.before.runs).toHaveLength(1); expect(reopened.before.pending.map((one: {text: string}) => one.text)).toEqual([after.body]);
    expect(reopened.state, JSON.stringify(reopened.replay.filter((one: {type:string}) => one.type === "failed"))).toBe("completed"); expect(reopened.after).toEqual([]);
    expect(bodies).toHaveLength(count + 1); expect(bodies.at(-1)).toContain(after.body);
    expect(reopened.replay.filter((one: {type: string; text?: string}) => one.type === "prompt" && one.text?.includes(after.body))).toHaveLength(1);
  }, 30_000);
});

describe("steer-receipts-node", () => {
  /**
   * 输入回执第一刀（[合同](../../../docs/slices/steer-receipts.md)）的真实 Host 证据：
   * 真实 Node Host、本机回环的真实 HTTP 流、真实磁盘；强杀用真实子进程（复用 Run 恢复的生产者）。
   */

  const APP = { appId: "prologue.steer-receipts.live", appVersion: "0.1.0" };
  const CHILD = fileURLToPath(new URL("./fixtures/run-recovery-child.mjs", import.meta.url));
  /** 生产者子进程的身份：Session 按 App 隔离，读它留下的会话要用同一个。 */
  const CHILD_APP = { appId: "prologue.run-recovery.live", appVersion: "0.1.0" };

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const isTerminal = (event: ModelEvent) => event.type === "completed" || event.type === "failed" || event.type === "cancelled";

  async function waitFor<T>(probe: () => T | undefined, what: string, ms = 8000): Promise<T> {
    const until = Date.now() + ms;
    for (;;) {
      const found = probe();
      if (found !== undefined) return found;
      if (Date.now() > until) throw new Error(`timed out waiting for ${what}`);
      await sleep(10);
    }
  }

  const frame = (text: string) =>
    `data: ${JSON.stringify({ model: "scripted", choices: [{ delta: { content: text } }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\n`;

  const closers: (() => Promise<void> | void)[] = [];
  const dirs: string[] = [];
  afterEach(async () => {
    for (const close of closers.splice(0).reverse()) await close();
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  for (const driver of ["session", "agent"] as const) {
    it.each(["completed", "cancelled"] as const)("shutdown joins the terminal write without delaying cancellation before dispatch (%s, " + driver + ")", async outcome => {
      const writing = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
      const checking = Promise.withResolvers<void>(), allow = Promise.withResolvers<void>();
      let armed = false;
      const f = await fixture({ beforeWrite({ entries }) {
        if (armed && entries.some(e => e.kind === "runs") && entries.some(e => e.kind === "sessions")) {
          armed = false;
          writing.resolve();
          return release.promise;
        }
      } });
      const session = await f.runtime.sessions.create();
      const run = driver === "session" ? await session.startRun(f.start)
        : (await f.runtime.startAgentRun({ session, start: f.start, agent: { idempotencyKey: "joining", toolNames: [] } })).run;
      const seen: ModelEvent[] = [];
      run.subscribe(event => seen.push(event));
      await waitFor(() => seen.find(event => event.type === "text-delta"), "a live response");
      const other = await f.runtime.sessions.create({ ephemeral: true, beforeSingleDispatch: async () => {
        checking.resolve();
        await allow.promise;
      } });
      const second = await other.startRun(f.start);
      await checking.promise;
      armed = true;
      const stop = outcome === "cancelled" ? run.cancel() : f.release();
      await writing.promise;
      try {
        expect(run.state).toBe(outcome);
        expect(seen.some(isTerminal)).toBe(false);
        const closing = f.runtime.shutdown();
        setImmediate(() => allow.resolve());
        await waitFor(() => second.state === "running" ? undefined : second.state, "the second run to stop");
        release.resolve();
        const [receipt] = await Promise.all([closing, stop]);
        expect(f.bodies).toHaveLength(1);
        expect(second.state).toBe("cancelled");
        expect(receipt).toEqual({ cancelled: 1, reconcileRequired: 0 });
      } finally { allow.resolve(); release.resolve(); }
      const next = await f.open();
      const replay = await (await next.sessions.open(session.ref))!.replay(run.ref);
      // The held stream ends without a provider finish reason. Only the raw Session exposes that fact.
      const expected = outcome === "completed" && driver === "session" ? { type: outcome, stopReason: "unknown" } : { type: outcome };
      expect(replay.filter(isTerminal)).toEqual([expected]);
      expect(seen.filter(isTerminal)).toEqual(replay.filter(isTerminal));
    }, 30_000);
  }

  async function fixture(storageGuard?: Parameters<typeof createRuntime>[0]["storageGuard"]) {
    const home = mkdtempSync(join(tmpdir(), "prologue-steer-receipts-"));
    dirs.push(home);
    const bodies: string[] = [];
    let held: ServerResponse | undefined;
    const server: Server = createServer(async (request, response) => {
      let raw = "";
      for await (const chunk of request) raw += chunk;
      const n = bodies.length;
      bodies.push(raw);
      response.writeHead(200, { "content-type": "text/event-stream" });
      if (n === 0) {
        // 第一次回复：先流出一句，然后挂住，等测试放行——补充要在这一段里送进来。
        response.write(frame("working on it"));
        held = response;
        return;
      }
      response.end(`${frame("done with your notes")}data: [DONE]\n\n`);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("the model has no address");
    closers.push(async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });
    const storageRoot = join(home, "store");
    const open = async (): Promise<Runtime> => {
      const runtime = await createRuntime({
        app: APP,
        host: createNodeHost({ storageRoot }),
        preset: "local-agent",
        ...(storageGuard && { storageGuard }),
        network: { model: true, loopback: true },
      });
      closers.push(() => runtime.shutdown().then(() => undefined));
      return runtime;
    };
    const runtime = await open();
    const credentialRef = (await runtime.credentials.write({ label: "scripted", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    return {
      runtime,
      open,
      bodies,
      release: () => held?.end("data: [DONE]\n\n"),
      start: {
        protocol: "openai-compatible" as const,
        endpoint: `http://127.0.0.1:${address.port}/chat`,
        credentialRef,
        model: "scripted",
        messages: [{ role: "user" as const, text: "go" }],
      },
    };
  }

  for (const driver of ["session", "agent"] as const) {
    it.each(["shutdown", "cancel", "cancel-then-shutdown", "shutdown-then-cancel"] as const)("only Runtime shutdown marks a cancelled attempt (%s, " + driver + ")", async mode => {
      const f = await fixture();
      const session = await f.runtime.sessions.create();
      const run = driver === "session" ? await session.startRun(f.start)
        : (await f.runtime.startAgentRun({ session, start: f.start, agent: { idempotencyKey: "close-live", toolNames: [] } })).run;
      const seen: ModelEvent[] = [];
      run.subscribe(event => seen.push(event));
      await waitFor(() => seen.find(event => event.type === "text-delta"), "a live network response");
      if (mode === "cancel") await run.cancel();
      const stopped = mode === "cancel-then-shutdown" ? run.cancel() : undefined;
      await Promise.all([stopped, f.runtime.shutdown(), mode === "shutdown-then-cancel" && run.cancel()]);
      const expected = mode === "shutdown" || mode === "shutdown-then-cancel" ? { type: "cancelled", reason: "shutdown" } : { type: "cancelled" };
      const reopened = await f.open();
      const again = (await reopened.sessions.open(session.ref))!;
      expect((await again.replay(run.ref)).filter(isTerminal)).toEqual([expected]);
      expect(seen.filter(isTerminal)).toEqual([expected]);
      expect(f.bodies).toHaveLength(1);
    }, 30_000);
  }

  describe("✅ 输入回执：真实 HTTP 流", () => {
    it("**补充有身份、撤回不入模、同键只算一次；读到点名的是真实那一次调用；重开 Runtime 后同一本账推出同样的回执**", async () => {
      const f = await fixture();
      const session = await f.runtime.sessions.create();
      const { run, control } = await f.runtime.startAgentRun({
        session,
        start: f.start,
        agent: { idempotencyKey: "steer-receipts-live", toolNames: [] },
      });
      const events: ModelEvent[] = [];
      run.subscribe((event) => events.push(event));
      await waitFor(() => events.find((e) => e.type === "text-delta" && e.text === "working on it"), "the first reply to stream");

      const kept = await control.steer({ text: "keep the existing tests", key: "note-1" });
      const again = await control.steer({ text: "keep the existing tests", key: "note-1" });
      let conflict: PrologueError | undefined;
      try {
        void control.steer({ text: "something else", key: "note-1" });
      } catch (error) {
        conflict = error as PrologueError;
      }
      const dropped = await control.steer({ text: "actually rename the module" });
      await control.withdrawSteer(dropped.steerId);
      const note = await control.steer({ text: "board updated: step 2 done", source: "app" });
      f.release();
      await waitFor(() => events.find(isTerminal), "the run to end");

      expect(events.at(-1)?.type).toBe("completed");
      expect(again).toEqual({ steerId: kept.steerId, replayed: true } satisfies SteerReceipt);
      expect(conflict?.code).toBe("RUNTIME_IDEMPOTENCY_CONFLICT");
      expect(f.bodies).toHaveLength(2);
      // 真实请求体：留下的补充在，撤回的不在，应用的通知以数据包裹。
      expect(f.bodies[1]).toContain("keep the existing tests");
      expect(f.bodies[1]).not.toContain("actually rename the module");
      expect(f.bodies[1]).toContain("[app note, not the person's words]");
      expect(events.filter((e) => e.type === "prompt" && e.steerId !== undefined)).toHaveLength(3);

      const usage = events.flatMap((e) => (e.type === "usage-recorded" ? [e.callId] : []));
      expect(usage).toHaveLength(2);
      expect(usage[0]).not.toBe(usage[1]);
      expect(events.flatMap(e => e.type === "usage" ? [e.callId] : [])).toEqual(usage);
      expect(events.filter((e) => e.type === "steer-read")).toEqual([
        { type: "steer-read", steerIds: [kept.steerId, note.steerId], callId: usage[1] },
      ]);
      const receipts = projectInputReceipts(events);
      expect(receipts.map((r) => [r.steerId, r.state, r.source])).toEqual([
        [kept.steerId, "read", "person"],
        [dropped.steerId, "withdrawn", "person"],
        [note.steerId, "read", "app"],
      ]);

      // 重开：同一块盘、新的 Runtime，账原样回放，回执推出来一样。
      await f.runtime.shutdown();
      const reopened = await f.open();
      const again2 = (await reopened.sessions.open(session.ref))!;
      const replayed = await again2.replay(run.ref);
      expect(projectInputReceipts(replayed)).toEqual(receipts);
      expect(replayed.flatMap(e => e.type === "usage" ? [e.callId] : [])).toEqual(usage);
    }, 30_000);
  });

  async function killedWithSteers(): Promise<{ temp: string; session: { kind: "session"; id: string; revision: number }; run: { kind: "run"; id: string; revision: number } }> {
    const temp = mkdtempSync(join(tmpdir(), "prologue-steer-receipts-kill-"));
    dirs.push(temp);
    mkdirSync(join(temp, "project"));
    const child: ChildProcess = spawn(process.execPath, [CHILD, temp, "steer"], { stdio: ["ignore", "pipe", "pipe"] });
    const before = await new Promise<{ session: { kind: "session"; id: string; revision: number }; run: { kind: "run"; id: string; revision: number } }>((resolve, reject) => {
      let out = "";
      let err = "";
      const timer = setTimeout(() => reject(new Error("producer did not reach its boundary: " + err.slice(-600))), 15_000);
      child.stderr?.on("data", (chunk) => { err += chunk; });
      child.stdout?.on("data", (chunk) => {
        out += chunk;
        const end = out.indexOf("\n");
        if (end >= 0) {
          clearTimeout(timer);
          resolve(JSON.parse(out.slice(0, end)) as never);
        }
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error("producer exited before its boundary: " + String(code) + " " + err.slice(-600)));
      });
    });
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill("SIGKILL");
      await exited;
    }
    return { temp, ...before };
  }

  describe("✅ 输入回执：强杀之后", () => {
    it("**真实子进程收下两条补充后被 SIGKILL；新 Runtime 收口后，两条都是「没读到」，原因带着 RUN_INTERRUPTED，零模型调用**", async () => {
      const { temp, session: sessionRef, run: runRef } = await killedWithSteers();
      let modelCalls = 0;
      const runtime = await createRuntime({
        app: CHILD_APP,
        preset: "local-agent",
        host: {
          ...createNodeHost({ storageRoot: join(temp, "store") }),
          prepareModelNetwork: async () => {
            modelCalls += 1;
            throw new Error("no model during recovery");
          },
        },
      });
      closers.push(() => runtime.shutdown().then(() => undefined));
      const session = (await runtime.sessions.open(sessionRef))!;
      const prefix = await session.readRunProgress(runRef);
      // 收口之前：账停在「收下了」——还没有终态，回执就不说「没读到」。
      expect(projectInputReceipts(prefix).map((r) => r.state)).toEqual(["accepted", "accepted"]);
      const interrupted = (await runtime.sessions.inspectRecovery(sessionRef)).runs[0]!;
      await runtime.sessions.recoverRun(sessionRef, runRef, interrupted.version);
      const closed = await (await runtime.sessions.open(sessionRef))!.replay(runRef);
      const receipts = projectInputReceipts(closed);
      expect(receipts.map((r) => [r.text, r.state, r.applied, r.endedBy])).toEqual([
        ["Keep the existing tests unchanged.", "unread", false, { state: "failed", code: "RUN_INTERRUPTED" }],
        ["This supplement is not my answer to the question.", "unread", false, { state: "failed", code: "RUN_INTERRUPTED" }],
      ]);
      expect(modelCalls).toBe(0);
    }, 30_000);
  });
});
