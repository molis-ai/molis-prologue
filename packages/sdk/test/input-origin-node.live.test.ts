import { sessionCommands } from "../src/session/core/index.js";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createRuntime, isTerminalEventType, projectInputReceipts, type ModelEvent, type Run, type Runtime,
  type Session, type QueuedInputRequest, type SteerInput,
} from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { fingerprintText } from "../src/kernel/core/index.js";
import { boardOf } from "./support/boards.js";

describe("input-origin-node", () => {
  const closers: (() => Promise<void> | void)[] = [];
  afterEach(async () => { for (const close of closers.splice(0).reverse()) await close(); });
  const says = (text: string) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text } }] })}\n\ndata: [DONE]\n\n`;
  const call = (name: string, args: unknown) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: {
    tool_calls: [{ index: 0, id: name, function: { name, arguments: JSON.stringify(args) } }],
  } }] })}\n\ndata: [DONE]\n\n`;
  function terminal(run: Run): Promise<ModelEvent[]> {
    return new Promise(resolve => {
      const events: ModelEvent[] = [];
      run.subscribe(event => { events.push(event); if (isTerminalEventType(event.type)) resolve(events); });
    });
  }
  async function server(reply: (body: { model: string; messages: { role: string; content: unknown }[] }, response: ServerResponse) => void) {
    const held: ServerResponse[] = [];
    const http = createServer(async (request, response) => {
      let raw = ""; for await (const chunk of request) raw += chunk;
      held.push(response);
      response.writeHead(200, { "content-type": "text/event-stream" });
      reply(JSON.parse(raw), response);
    });
    await new Promise<void>(resolve => http.listen(0, "127.0.0.1", resolve));
    closers.push(async () => { for (const response of held) response.destroy(); http.closeAllConnections(); await new Promise<void>(resolve => http.close(() => resolve())); });
    const address = http.address();
    if (!address || typeof address === "string") throw new Error("No loopback address");
    return `http://127.0.0.1:${address.port}/chat`;
  }
  async function disk(maxInputRecords = 1000, maxSteerChars?: number) {
    const home = mkdtempSync(join(tmpdir(), "prologue-input-origin-"));
    closers.push(() => rmSync(home, { recursive: true, force: true }));
    let atMs = 1000;
    const open = async () => {
      const host = createNodeHost({ storageRoot: join(home, "store") });
      const realClock = host.readClock.bind(host);
      host.readClock = async () => ({ ...await realClock(), wallTimeMs: atMs });
      const runtime = await createRuntime({ app: { appId: "prologue.input-origin", appVersion: "1.0.0" }, host,
        preset: "local-agent", network: { model: true, loopback: true }, config: { session: { maxInputRecords },
          ...(maxSteerChars === undefined ? {} : { orchestration: { subagent: { maxSteerChars } } }) },
        posture: { sandbox: "workspace-write" }, rules: [{ source: "user", effect: "allow", kinds: ["local_write", "exec", "external_send"] }] });
      closers.push(async () => { await runtime.shutdown(); });
      const credentialRef = (await runtime.credentials.write({ label: "probe", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
      return { runtime, credentialRef, host };
    };
    return { home, open, clock: (value: number) => { atMs = value; } };
  }

  describe("original input identity and Host time (real Node + HTTP)", () => {
    it.each([1000, 1].flatMap(limit => ["queued", "steer"].map(mode => ({ limit, mode }))))(
      "$mode survives carry, cancellation, restart and a $limit-record retention window", async ({ limit, mode }) => {
        let reached = Promise.withResolvers<void>();
        const endpoint = await server((body, response) => {
          reached.resolve();
          if (body.model === "hold") response.flushHeaders(); else response.end(says("done"));
        });
        const rig = await disk(limit);
        let opened = await rig.open();
        let session: Session = await opened.runtime.sessions.create();
        const sessionRef = session.ref;
        const start = async (key: string, model: string, carry = false) => {
          reached = Promise.withResolvers<void>();
          const launched = await opened.runtime.startAgentRun({ session,
            start: { protocol: "openai-compatible", endpoint, credentialRef: opened.credentialRef, model, messages: [{ role: "user", text: "continue" }] },
            agent: { idempotencyKey: key, toolNames: [] }, ...(carry ? { queued: "carry" as const } : {}) });
          const ended = terminal(launched.run);
          await Promise.race([reached.promise, ended.then(events => { throw new Error(`No HTTP: ${events.at(-1)?.type}`); })]);
          return { ...launched, ended };
        };
        const sources = ["person", "app", "peer"] as const;
        if (mode === "queued") {
          for (const source of sources) await session.queueInput({ text: `Original ${source}`, source, key: source });
        } else {
          const original = await start("original", "hold"); rig.clock(1100);
          for (const source of sources) await original.control.steer({ text: `Original ${source}`, source, key: source });
          original.control.stop("cancelled");
          expect(projectInputReceipts(await original.ended).map(row => row.acceptedAtMs)).toEqual([1100, 1100, 1100]);
        }
        const original = (await session.inputQueue()).queued;
        const originalTime = mode === "queued" ? 1000 : 1100;
        expect(original.map(row => row.acceptedAtMs)).toEqual(sources.map(() => originalTime));
        rig.clock(1500);
        expect(await session.queueInput({ text: "Original person", source: "person", key: "person" })).toEqual({ inputId: original[0]!.inputId, replayed: true });
        await opened.runtime.shutdown(); rig.clock(2000); opened = await rig.open();
        session = (await opened.runtime.sessions.open(sessionRef))!;
        const carried = await start("carry-one", "hold", true);
        carried.control.stop("cancelled");
        const first = projectInputReceipts(await carried.ended);
        expect(first.map(row => row.atMs)).toEqual([2000, 2000, 2000]);
        expect(first.map(row => row.acceptedAtMs)).toEqual(sources.map(() => originalTime));
        const returned = (await session.inputQueue()).queued;
        expect(returned.map(row => row.atMs)).toEqual(sources.map(() => originalTime));
        expect(returned.map(row => row.acceptedAtMs)).toEqual(sources.map(() => originalTime));
        await opened.runtime.shutdown(); rig.clock(3000); opened = await rig.open();
        session = (await opened.runtime.sessions.open(sessionRef))!;
        const final = await start("carry-two", "complete", true);
        const receipts = projectInputReceipts(await final.ended);
        expect(receipts.map(row => [row.steerId, row.source, row.state, row.acceptedAtMs])).toEqual(original.map(row => [row.inputId, row.source, "read", originalTime]));
        expect(receipts.map(row => row.atMs)).toEqual([3000, 3000, 3000]);
        const after = await session.inputQueue();
        expect(after.queued).toEqual([]);
        if (limit === 1000) expect(after.settled).toHaveLength(3);
        expect(after.settled.length).toBeLessThanOrEqual(limit);
        for (const row of after.settled) expect([row.atMs, row.acceptedAtMs]).toEqual([3000, originalTime]);
        const conversation = await session.conversation();
        expect(conversation.turns.at(-1)!.user.filter(row => row.steerId).map(row => row.acceptedAtMs)).toEqual(sources.map(() => originalTime));
      }, 20_000,
    );

    it("withdrawal retains its original acceptance time and does not carry it again", async () => {
      const rig = await disk(); const { runtime } = await rig.open(); const session = await runtime.sessions.create();
      const queued = await session.queueInput({ text: "Withdraw this original", key: "withdraw" });
      rig.clock(2000); await session.withdrawQueuedInput(queued.inputId); await session.withdrawQueuedInput(queued.inputId);
      const view = await session.inputQueue();
      expect(view.queued).toEqual([]);
      expect(view.settled).toEqual([{ inputId: queued.inputId, outcome: "withdrawn", atMs: 2000, acceptedAtMs: 1000 }]);
      await runtime.shutdown(); const reopened = await rig.open();
      expect(await (await reopened.runtime.sessions.open(session.ref))!.inputQueue()).toEqual(view);
    });

    it.each([
      { app: undefined, pack: undefined, limit: undefined },
      { app: undefined, pack: 3500, limit: 3500 },
      { app: 4000, pack: 20, limit: 4000 },
      { app: Infinity, pack: 20, limit: undefined },
    ])("a real parent model steer stays peer in the child ledger and queue (app $app pack $pack)", async ({ app, pack, limit }) => {
      const message = "  Peer generated nudge" + "长".repeat(4100) + "end  ";
      const expected = limit ? message.slice(0, limit - 1) + "…" : message;
      const rig = await disk(1000, app); let runtime: Runtime; let parentCalls = 0;
      const steered = Promise.withResolvers<unknown>();
      const endpoint = await server((body, response) => {
        if (body.messages.some(row => row.role === "user" && JSON.stringify(row.content).includes("CHILD_ORIGINAL"))) {
          response.flushHeaders(); return;
        }
        parentCalls += 1;
        if (parentCalls === 1) response.end(call("dispatch-subagent", { instruction: "CHILD_ORIGINAL", tools: [], idempotencyKey: "child", background: true }));
        else if (parentCalls === 2) response.end(call("steer-subagent", { ref: runtime.subagents.list()[0]!.ref.id, text: message, when: "next" }));
        else { steered.resolve(body.messages.findLast(row => row.role === 'tool')?.content); response.flushHeaders(); }
      });
      const opened = await rig.open(); runtime = opened.runtime;
      const session = await runtime.sessions.create(pack === undefined ? {} :
        { pack: { id: "steers", config: { orchestration: { subagent: { maxSteerChars: pack } } } } });
      const rootRef = (await runtime.workspace.authorize({ path: rig.home })).ref;
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [{ id: "root", title: "root", dependsOn: [], onFailure: "block-for-human", assignee: session.ref }] });
      const parent = await runtime.startAgentRun({ session, rootRef, collaboration: { board: board.ref.id, node: "root" },
        start: { protocol: "openai-compatible", endpoint, model: "test", credentialRef: opened.credentialRef, messages: [{ role: "user", text: "Parent task" }] },
        agent: { idempotencyKey: "parent", mode: "build" } });
      const ended = terminal(parent.run);
      const feedback = await Promise.race([steered.promise, ended.then(events => { throw new Error(`No peer steer: ${events.at(-1)?.type}`); })]);
      expect(String(feedback)).toContain("accepted the message");
      expect(String(feedback).includes("preview")).toBe(limit !== undefined);
      const child = runtime.subagents.list()[0]!;
      const childSession = (await runtime.sessions.open(child.session))!;
      const receipt = projectInputReceipts(await childSession.readRunProgress(child.run!))[0]!;
      expect(receipt).toMatchObject({ source: "peer", acceptedAtMs: 1000 });
      await runtime.subagents.cancel(child.ref);
      expect((await childSession.inputQueue()).queued[0]).toMatchObject({ inputId: receipt.steerId, source: "peer", acceptedAtMs: 1000 });
      expect((await childSession.inputQueue()).queued[0]?.text === expected).toBe(true);
      parent.control.stop("cancelled"); await ended;
    }, 20_000);

    it.each(["refused", "lost-receipt", "withdraw-refused", "withdraw-lost"] as const)("peer steer commit %s agrees with replay and reopen", async failure => {
      const rig = await disk();
      const { runtime, credentialRef, host } = await rig.open();
      const session = await runtime.sessions.create();
      const reached = Promise.withResolvers<void>();
      const endpoint = await server((_body, response) => { response.flushHeaders(); reached.resolve(); });
      const started = await runtime.startAgentRun({ session,
        start: { protocol: "openai-compatible", endpoint, credentialRef, model: "hold", messages: [{ role: "user", text: "begin" }] },
        agent: { idempotencyKey: "steer-save", toolNames: [] } });
      const ended = terminal(started.run);
      await reached.promise;
      const previous = await started.control.steer({ text: "save me first" });
      const withdraw = failure.startsWith("withdraw");
      const lost = failure === "lost-receipt" || failure === "withdraw-lost";
      const commit = host.storage.commit.bind(host.storage);
      let attempts = 0;
      host.storage.commit = async input => {
        if (input.kind.endsWith("~run-blocks") && new TextDecoder().decode(input.secureBody).includes(withdraw ? "steer-withdrawn" : "second steer")) {
          attempts++;
          if (lost) await commit(input);
          throw new Error("storage unavailable");
        }
        return commit(input);
      };
      const receipt = withdraw ? started.control.withdrawSteer(previous.steerId)
        : started.control.steer({ text: "second steer", source: "peer" });
      const expected = [previous.steerId];
      if (!lost) {
        await expect(receipt).rejects.toMatchObject({ code: "SESSION_LEDGER_COMMIT_FAILED" });
        expect((await ended).at(-1)?.type).toBe("failed");
      } else {
        if (withdraw) await expect(receipt).resolves.toMatchObject({ outcome: "withdrawn" });
        else expected.push((await receipt).steerId);
        started.control.stop("cancelled");
        await ended;
      }
      expect(attempts).toBe(1);
      for (const current of [session, undefined]) {
        if (!current) await runtime.shutdown();
        const held = current ?? (await (await rig.open()).runtime.sessions.open(session.ref))!;
        const replay = await held.replay(started.run.ref);
        expect(projectInputReceipts(replay).map(row => row.steerId)).toEqual(expected);
        expect(replay.some(event => event.type === "steer-withdrawn")).toBe(lost && withdraw);
        expect((await held.inputQueue()).queued.map(row => row.inputId)).toEqual(lost && withdraw ? [] : expected);
      }
    });

    it.each(["withdraw", "steer"] as const)("an unreadable %s commit survives recovery exactly once", async operation => {
      const rig = await disk();
      const { runtime, credentialRef, host } = await rig.open();
      const session = await runtime.sessions.create();
      const reached = Promise.withResolvers<void>();
      const endpoint = await server((_body, response) => { response.flushHeaders(); reached.resolve(); });
      const started = await runtime.startAgentRun({ session,
        start: { protocol: "openai-compatible", endpoint, credentialRef, model: "hold", messages: [{ role: "user", text: "begin" }] },
        agent: { idempotencyKey: "lost-commit", toolNames: [] } });
      const ended = terminal(started.run);
      await reached.promise;
      const previous = await started.control.steer({ text: "first submission" });
      const commit = host.storage.commit.bind(host.storage);
      host.storage.commit = async input => {
        const saved = await commit(input);
        if (input.kind.endsWith("~run-blocks")) {
          const get = host.storage.get.bind(host.storage);
          host.storage.get = async key => {
            if (key.id === input.id) {
              host.storage.get = get;
              throw new Error("cannot confirm");
            }
            return get(key);
          };
          throw new Error("commit receipt lost");
        }
        return saved;
      };
      const result = operation === "withdraw" ? started.control.withdrawSteer(previous.steerId)
        : started.control.steer({ text: "second submission" });
      await expect(result).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
      expect((await ended).at(-1)).toMatchObject({ type: "failed", error: { code: "STORAGE_RECONCILE_REQUIRED" } });
      await runtime.shutdown();
      const resumed = (await rig.open()).runtime;
      const interrupted = (await resumed.sessions.inspectRecovery(session.ref)).runs.find(row => row.ref.id === started.run.ref.id)!;
      await resumed.sessions.recoverRun(session.ref, started.run.ref, interrupted.version);
      const reopened = (await resumed.sessions.open(session.ref))!;
      expect((await reopened.inputQueue()).queued.map(row => row.text)).toEqual(operation === "withdraw" ? [] : ["first submission", "second submission"]);
      expect((await reopened.replay(started.run.ref)).filter(event => event.type === "steer-withdrawn")).toHaveLength(operation === "withdraw" ? 1 : 0);
    });

    it("old direct prompts prove their acceptance time; old carried prompts do not", () => {
      const events: ModelEvent[] = [
        { type: "prompt", role: "user", text: "ordinary opening", atMs: 2000 },
        { type: "prompt", role: "user", text: "direct", steerId: "direct", atMs: 1000 },
        { type: "prompt", role: "user", text: "carried", steerId: "carried", atMs: 2000, carried: { from: "old-run" } },
        { type: "prompt", role: "user", text: "queued carry", steerId: "queued", atMs: 2000, carried: {} },
        { type: "cancelled" },
      ];
      expect(projectInputReceipts(events).map(row => [row.steerId, row.acceptedAtMs])).toEqual([["direct", 1000], ["carried", undefined], ["queued", undefined]]);
    });

    it.each([false, true])("old queued data after a prior carry=%s remains honest across another cancel/restart", async returned => {
      const reached = Promise.withResolvers<void>();
      const endpoint = await server((_body, response) => { response.flushHeaders(); reached.resolve(); });
      const rig = await disk(1); const first = await rig.open(); const session = await first.runtime.sessions.create();
      let inputKey: { kind: string; id: string } | undefined;
      const commit = first.host.storage.commit.bind(first.host.storage);
      first.host.storage.commit = input => {
        if (input.metadata.sessionId === session.ref.id && input.metadata.carry === "ask") inputKey = { kind: input.kind, id: input.id };
        return commit(input);
      };
      const receipt = await session.queueInput({ text: "Old queued original" });
      await first.runtime.shutdown();
      if (!inputKey) throw new Error("No input-owner commit observed");
      const row = (await first.host.storage.get(inputKey))!;
      const body = JSON.parse(new TextDecoder().decode(await first.host.storage.readSecure(inputKey)));
      delete body.inputRecords[0].acceptedAtMs;
      if (returned) body.inputRecords[0].from = { run: "old-carried-run", applied: true, endedBy: { state: "cancelled" } };
      await first.host.storage.commit({ ...inputKey, expectedVersion: row.version, metadata: row.metadata, secureBody: new TextEncoder().encode(JSON.stringify(body)) });
      rig.clock(2000); const second = await rig.open(); const reopened = (await second.runtime.sessions.open(session.ref))!;
      expect((await reopened.inputQueue()).queued[0]!.acceptedAtMs).toBe(returned ? undefined : 1000);
      const started = await second.runtime.startAgentRun({ session: reopened, queued: "carry",
        start: { protocol: "openai-compatible", endpoint, credentialRef: second.credentialRef, model: "hold", messages: [{ role: "user", text: "continue" }] },
        agent: { idempotencyKey: "old-carry", toolNames: [] } });
      const ended = terminal(started.run); await reached.promise; started.control.stop("cancelled");
      expect(projectInputReceipts(await ended)[0]).toMatchObject({ steerId: receipt.inputId, atMs: 2000 });
      expect(projectInputReceipts(await ended)[0]!.acceptedAtMs).toBe(returned ? undefined : 1000);
      await second.runtime.shutdown(); const third = await rig.open();
      const queue = await (await third.runtime.sessions.open(session.ref))!.inputQueue();
      expect(queue.queued[0]!.inputId).toBe(receipt.inputId);
      expect(queue.queued[0]!.acceptedAtMs).toBe(returned ? undefined : 1000);
    });

    it("the public Session export/import preserves original time and leaves old carried time unknown", async () => {
      const rig = await disk(); const { runtime } = await rig.open(); const session = await runtime.sessions.create();
      const ref = { kind: "run", id: "imported-inputs", revision: 1 } as const;
      const events: ModelEvent[] = [
        { type: "prompt", role: "user", text: "direct", steerId: "direct", atMs: 1000 },
        { type: "prompt", role: "user", text: "old carried", steerId: "old", atMs: 2000, carried: {} },
        { type: "prompt", role: "user", text: "current carried", steerId: "current", source: "app", atMs: 2000, acceptedAtMs: 1000, carried: {} },
        { type: "cancelled" },
      ];
      await sessionCommands(session).adoptRun(ref, events);
      const pack = await session.exportPackage(); await runtime.shutdown();
      const reopened = await rig.open(); const imported = await reopened.runtime.sessions.import(pack);
      expect(projectInputReceipts(await imported.replay(ref)).map(row => [row.steerId, row.source, row.atMs, row.acceptedAtMs])).toEqual([
        ["direct", "person", 1000, 1000], ["old", "person", 2000, undefined], ["current", "app", 2000, 1000],
      ]);
      expect((await imported.conversation()).turns[0]!.user.map(row => row.acceptedAtMs)).toEqual([1000, undefined, 1000]);
    });
  });
});

describe("input-original-payload-node", () => {
  const closers: (() => Promise<void> | void)[] = [];
  afterEach(async () => { for (const close of closers.splice(0).reverse()) await close(); });
  const original = Object.freeze({ text: "PERSON_RAW_ONLY", source: "person" as const });
  const mixed = { text: "APP_RENDERED_WITH_MATERIALS", source: "app" as const, key: "mixed", original };
  const answer = 'data: {"choices":[{"index":0,"delta":{"content":"finished"}}]}\n\ndata: [DONE]\n\n';
  function terminal(run: Run): Promise<ModelEvent[]> {
    return new Promise(resolve => {
      const events: ModelEvent[] = [];
      run.subscribe(event => { events.push(event); if (isTerminalEventType(event.type)) resolve(events); });
    });
  }
  async function model() {
    let reached = Promise.withResolvers<ServerResponse>();
    const requests: string[] = [], responses: ServerResponse[] = [];
    const server = createServer(async (request, response) => {
      let body = ""; for await (const chunk of request) body += chunk;
      requests.push(body); responses.push(response);
      response.writeHead(200, { "content-type": "text/event-stream" });
      if (JSON.parse(body).model === "hold") { response.flushHeaders(); reached.resolve(response); }
      else response.end(answer);
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    closers.push(async () => { for (const response of responses) response.destroy(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("No loopback address");
    return { endpoint: `http://127.0.0.1:${address.port}/chat`, requests,
      next: () => { reached = Promise.withResolvers<ServerResponse>(); return reached.promise; } };
  }
  async function disk(maxInputRecords = 1) {
    const home = mkdtempSync(join(tmpdir(), "prologue-input-original-"));
    closers.push(() => rmSync(home, { recursive: true, force: true }));
    let atMs = 1000;
    const open = async (maxInputOriginalChars = 100_000) => {
      const host = createNodeHost({ storageRoot: home });
      const readClock = host.readClock.bind(host);
      host.readClock = async () => ({ ...await readClock(), wallTimeMs: atMs });
      const runtime = await createRuntime({ app: { appId: "prologue.input-original", appVersion: "1.0.0" }, host,
        preset: "local-agent", network: { model: true, loopback: true }, config: { session: { maxInputRecords, maxInputOriginalChars } } });
      closers.push(async () => { await runtime.shutdown(); });
      const credentialRef = (await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
      return { runtime, host, credentialRef };
    };
    return { open, clock: (value: number) => { atMs = value; } };
  }

  describe("mixed input originals (public Runtime, real Node and HTTP)", () => {
    it.each(["queue", "steer"])("%s keeps the original through trim, two carries, cancellation and restart without adding model text", async mode => {
      const rig = await disk(), peer = await model();
      let opened = await rig.open(), session: Session = await opened.runtime.sessions.create();
      const sessionRef = session.ref;
      const start = async (key: string, hold: boolean, carry = false) => {
        const reached = peer.next();
        const result = await opened.runtime.startAgentRun({ session, ...(carry ? { queued: "carry" as const } : {}),
          start: { protocol: "openai-compatible", endpoint: peer.endpoint, credentialRef: opened.credentialRef, model: hold ? "hold" : "complete", messages: [{ role: "user", text: "continue" }] },
          agent: { idempotencyKey: key, toolNames: [] } });
        const ended = terminal(result.run);
        if (hold) await Promise.race([reached, ended.then(() => { throw new Error("No held HTTP request"); })]);
        return { ...result, ended };
      };
      if (mode === "queue") await session.queueInput(mixed);
      else {
        const run = await start("direct", true); await run.control.steer(mixed);
        run.control.stop("cancelled"); expect(projectInputReceipts(await run.ended)[0]?.original).toEqual(original);
      }
      // Carrying these after mixed trims its body-free carried locator; recovery must use the Run prompt.
      await session.queueInput({ text: "second", key: "second" });
      await session.queueInput({ text: "third", key: "third" });
      const first = (await session.inputQueue()).queued[0]!;
      expect(first.original).toEqual(original);
      expect(await session.queueInput(mixed)).toEqual({ inputId: first.inputId, replayed: true });
      await expect(session.queueInput({ ...mixed, original: { ...original, text: "changed" } })).rejects.toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
      await opened.runtime.shutdown(); rig.clock(2000); opened = await rig.open(1);
      session = (await opened.runtime.sessions.open(sessionRef))!;
      const carried = await start("carry-one", true, true);
      expect(await session.locateInput(first.inputId)).toBeUndefined();
      carried.control.stop("cancelled");
      expect(projectInputReceipts(await carried.ended)[0]).toMatchObject({ original, acceptedAtMs: 1000, atMs: 2000 });
      expect((await session.inputQueue()).queued[0]).toMatchObject({ original, inputId: first.inputId, acceptedAtMs: 1000 });
      await opened.runtime.shutdown(); rig.clock(3000); opened = await rig.open(1);
      session = (await opened.runtime.sessions.open(sessionRef))!;
      const final = await start("carry-two", false, true);
      expect((await final.ended).at(-1)?.type).toBe("completed");
      expect(projectInputReceipts(await session.replay(final.run.ref))[0]).toMatchObject({ original, steerId: first.inputId, state: "read", acceptedAtMs: 1000 });
      expect((await session.conversation()).turns.at(-1)?.user.find(row => row.steerId === first.inputId)?.original).toEqual(original);
      expect(peer.requests.at(-1)).toContain(mixed.text);
      expect(peer.requests.every(body => !body.includes(original.text))).toBe(true);
      const pack = await session.exportPackage(); expect(pack.formatVersion).toBe(2);
      const imported = await opened.runtime.sessions.import(pack);
      expect(projectInputReceipts(await imported.replay(final.run.ref))[0]?.original).toEqual(original);
      expect((await session.inputQueue()).settled.every(row => !("original" in row))).toBe(true);
    }, 20_000);

    it("takes a deep data snapshot before Host waits and exposes immutable originals", async () => {
      const rig = await disk(), { runtime, host } = await rig.open(); const session = await runtime.sessions.create();
      const clock = host.readClock.bind(host), entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
      host.readClock = async () => { entered.resolve(); await release.promise; return clock(); };
      const submitted = { ...mixed, original: { text: String(original.text), source: "person" as const } };
      const accepted = session.queueInput(submitted); await entered.promise;
      submitted.original.text = "CHANGED_AFTER_CALL"; release.resolve(); await accepted;
      const view = (await session.inputQueue()).queued[0]!;
      expect(view.original).toEqual(original); expect(Object.isFrozen(view.original)).toBe(true);
    });

    it("rejects invalid, peer and over-limit originals before any input write; extension keys are ignored", async () => {
      const rig = await disk(), peer = await model(), { runtime, host, credentialRef } = await rig.open(20);
      const session = await runtime.sessions.create(), reached = peer.next();
      const run = await runtime.startAgentRun({ session,
        start: { protocol: "openai-compatible", endpoint: peer.endpoint, credentialRef, model: "hold", messages: [{ role: "user", text: "begin" }] },
        agent: { idempotencyKey: "invalid", toolNames: [] } });
      const ended = terminal(run.run); await reached;
      const commit = host.storage.commit.bind(host.storage); let writes = 0;
      host.storage.commit = input => { writes += 1; return commit(input); };
      const bad = [
        { ...mixed, source: "person" }, { ...mixed, source: "peer" }, { ...mixed, source: undefined },
        { ...mixed, original: { text: "x", source: "peer" } }, { ...mixed, original: { ...original, text: "x".repeat(21) } },
      ];
      for (const value of bad) {
        await expect(session.queueInput(value as QueuedInputRequest)).rejects.toMatchObject({ code: "SESSION_INPUT_INVALID" });
        await expect(async () => run.control.steer(value as SteerInput)).rejects.toMatchObject({ code: "AGENT_CONTROL_INVALID" });
      }
      expect(writes).toBe(0);
      expect(await session.inputQueue()).toMatchObject({ queued: [] });
      const extended = await session.queueInput({ ...mixed, original: { ...original, extra: true } } as QueuedInputRequest);
      expect((await session.inputQueue()).queued.find((one) => one.inputId === extended.inputId)?.original).toEqual(original);
      expect(projectInputReceipts(await session.readRunProgress(run.run.ref))).toEqual([]);
      run.control.stop("cancelled"); await ended;
    });

    it("withdraws without leaving a second body and does not invent originals for old inputs", async () => {
      const rig = await disk(), opened = await rig.open(); const session = await opened.runtime.sessions.create();
      const accepted = await session.queueInput(mixed); await session.withdrawQueuedInput(accepted.inputId);
      await session.queueInput({ text: "plain person", key: "old" });
      const view = await session.inputQueue();
      expect(view.queued[0]?.original).toBeUndefined(); expect(view.settled[0]).not.toHaveProperty("original");
      await opened.runtime.shutdown(); const next = await rig.open();
      const restored = (await next.runtime.sessions.open(session.ref))!;
      expect(await restored.locateInput(accepted.inputId)).toEqual({ state: "withdrawn", inputId: accepted.inputId });
      expect(await restored.inputQueue()).toEqual(view);
    });

    it("rejects invalid original declarations in imports without creating a Session", async () => {
      const rig = await disk(), { runtime, host } = await rig.open(); let commits = 0;
      const commit = host.storage.commit.bind(host.storage);
      host.storage.commit = input => { commits++; return commit(input); };
      for (const [formatVersion, source, steerId] of [[2, "peer", "one"], [2, "app", undefined]] as const) {
        const body = { formatVersion, sessionId: "old-import", runs: [{ runId: "run", events: [
          { type: "prompt", role: "user", text: mixed.text, source, original, atMs: 1000, ...(steerId ? { steerId } : {}) }, { type: "completed" },
        ] }] };
        await expect(runtime.sessions.import({ ...body, digest: fingerprintText(JSON.stringify(body)) })).rejects.toMatchObject({ code: "SESSION_EXPORT_INVALID" });
      }
      expect(commits).toBe(0);
    });
  });
});
