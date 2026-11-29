import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type CommandReview,
  type ExactRef,
  type ModelEvent,
  type Runtime,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const WAIT_MS = 2_000;

function callTool(id: string, name: string, input: Readonly<Record<string, unknown>>) {
  return {
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(
        input,
      )}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  };
}

function say(text: string) {
  return {
    frames: [
      `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"${text}"}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  };
}

type Awaiting = Extract<ModelEvent, { type: "awaiting-approval" }>;

function terminal(seen: readonly ModelEvent[]): ModelEvent | undefined {
  return seen.find((one) => one.type === "completed" || one.type === "failed" || one.type === "cancelled");
}

async function publishedText(runtime: Runtime, ref: ExactRef<"resource">): Promise<string> {
  const handle = runtime.resources.inspect(ref);
  if (handle === undefined) {
    throw new Error("review resource unavailable");
  }
  const parts: Uint8Array[] = [];
  let offset = 0;
  for (;;) {
    const chunk = await runtime.resources.readChunk(ref, offset);
    parts.push(chunk.bytes);
    offset += chunk.bytes.byteLength;
    if (chunk.done) {
      break;
    }
  }
  const bytes = new Uint8Array(offset);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

async function readCommandReview(runtime: Runtime, ref: ExactRef<"effect">): Promise<CommandReview> {
  const effect = runtime.effects.get(ref);
  if (effect?.proposal.reviewRef === undefined) {
    throw new Error("waiting effect has no reviewRef");
  }
  return JSON.parse(await publishedText(runtime, effect.proposal.reviewRef)) as CommandReview;
}

async function waitForApproval(run: { subscribe: (fn: (event: ModelEvent) => void) => void }): Promise<{
  readonly seen: ModelEvent[];
  readonly awaiting: Promise<Awaiting>;
}> {
  const seen: ModelEvent[] = [];
  const awaiting = new Promise<Awaiting>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error(`did not reach awaiting-approval within ${WAIT_MS}ms`));
      }
    }, WAIT_MS);
    run.subscribe((event) => {
      seen.push(event);
      if (settled) {
        return;
      }
      if (event.type === "awaiting-approval") {
        settled = true;
        clearTimeout(timer);
        resolve(event);
      }
    });
  });
  return { seen, awaiting };
}

async function untilTerminal(seen: ModelEvent[]): Promise<ModelEvent> {
  const already = terminal(seen);
  if (already !== undefined) {
    return already;
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      clearInterval(poll);
      reject(new Error(`run did not reach a terminal event within ${WAIT_MS}ms`));
    }, WAIT_MS);
    const poll = setInterval(() => {
      const end = terminal(seen);
      if (end !== undefined) {
        clearInterval(poll);
        clearTimeout(timer);
        resolve(end);
      }
    }, 5);
  });
}

describe("公开系统工具待审命令审查", () => {
  it("waiting 时能读到完整 CommandReview，argv 按项保留空格", async () => {
    const inner = createMemoryHost({
      network: { model: true },
      script: {
        turns: [
          callTool("c1", "run-command", { executable: "echo", argv: ["hello world", "ok"] }),
          say("done"),
        ],
      },
      files: { "a.ts": "export const a = 1;\n" },
      commands: { echo: { exitCode: 0, stdout: "hello world ok\n" } },
    });
    const seenDispatch: { executable: string; argv: readonly string[]; cwd: string; envAllowlist: readonly string[]; timeoutMs: number }[] =
      [];
    const host = {
      ...inner,
      runCommand: async (request: Parameters<typeof inner.runCommand>[0]) => {
        seenDispatch.push({
          executable: request.executable,
          argv: [...request.argv],
          cwd: request.cwd,
          envAllowlist: [...request.envAllowlist],
          timeoutMs: request.timeoutMs,
        });
        return inner.runCommand(request);
      },
    };
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", kinds: ["exec", "external_send"] }],
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "run it" }],
      },
      agent: { idempotencyKey: `cmd-review-${Math.random()}`, mode: "build" },
    });
    const { seen, awaiting } = await waitForApproval(run);
    const event = await awaiting;
    expect(seenDispatch).toHaveLength(0);
    const review = await readCommandReview(runtime, event.effectRef);
    expect(review.kind).toBe("workspace-command");
    expect(review.version).toBe(1);
    expect(review.rootRef.id).toBe(grant.ref.id);
    expect(review.executable).toBe("echo");
    expect(review.argv).toEqual(["hello world", "ok"]);
    expect(review.cwd).toBe(".");
    expect(review.envAllowlist.length).toBeGreaterThan(0);
    expect(review.timeoutMs).toBeGreaterThan(0);
    expect(review.escalate).toBe(false);
    expect(review.operationKey).toBe("run-command:1");
    const now = await runtime.readClock();
    await runtime.effects.pendings.answer(event.pendingRef, { kind: "effect-approval", answer: "allow" }, now);
    expect((await untilTerminal(seen)).type).toBe("completed");
    expect(seenDispatch).toHaveLength(1);
    expect(seenDispatch[0]?.executable).toBe(review.executable);
    expect(seenDispatch[0]?.argv).toEqual(review.argv);
    expect(seenDispatch[0]?.cwd).toBe(review.cwd);
    expect(seenDispatch[0]?.envAllowlist).toEqual(review.envAllowlist);
    expect(seenDispatch[0]?.timeoutMs).toBe(review.timeoutMs);
    await runtime.shutdown();
  });

  it("同 Run 第二次相同命令要重新审批，取消等待零派出", async () => {
    const inner = createMemoryHost({
      network: { model: true },
      script: {
        turns: [
          callTool("c1", "run-command", { executable: "echo", argv: ["once"] }),
          callTool("c2", "run-command", { executable: "echo", argv: ["once"] }),
          say("done"),
          callTool("c3", "run-command", { executable: "echo", argv: ["once"] }),
          say("stopped"),
        ],
      },
      files: {},
      commands: { echo: { exitCode: 0, stdout: "once\n" } },
    });
    let dispatches = 0;
    const host = {
      ...inner,
      runCommand: async (request: Parameters<typeof inner.runCommand>[0]) => {
        dispatches += 1;
        return inner.runCommand(request);
      },
    };
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", kinds: ["exec", "external_send"] }],
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    const start = {
      protocol: "anthropic-compatible" as const,
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "primary",
      credentialRef: cred.ref,
      messages: [{ role: "user" as const, text: "run twice" }],
    };
    const first = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start,
      agent: { idempotencyKey: `cmd-twice-${Math.random()}`, mode: "build" },
    });
    const seen: ModelEvent[] = [];
    const pending: Awaiting[] = [];
    const waiters: ((event: Awaiting) => void)[] = [];
    first.run.subscribe((event) => {
      seen.push(event);
      if (event.type !== "awaiting-approval") {
        return;
      }
      const waiter = waiters.shift();
      if (waiter !== undefined) {
        waiter(event);
        return;
      }
      pending.push(event);
    });
    const nextAwaiting = (): Promise<Awaiting> => {
      const held = pending.shift();
      if (held !== undefined) {
        return Promise.resolve(held);
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("missing command approval")), WAIT_MS);
        waiters.push((event) => {
          clearTimeout(timer);
          resolve(event);
        });
      });
    };
    const event1 = await nextAwaiting();
    const review1 = await readCommandReview(runtime, event1.effectRef);
    expect(review1.operationKey).toBe("run-command:1");
    const now = await runtime.readClock();
    await runtime.effects.pendings.answer(event1.pendingRef, { kind: "effect-approval", answer: "allow" }, now);
    const event2 = await nextAwaiting();
    expect(event2.effectRef.id).not.toBe(event1.effectRef.id);
    const review2 = await readCommandReview(runtime, event2.effectRef);
    expect(review2.operationKey).toBe("run-command:2");
    expect(review2.executable).toBe("echo");
    await runtime.effects.pendings.answer(event2.pendingRef, { kind: "effect-approval", answer: "allow" }, now);
    expect((await untilTerminal(seen)).type).toBe("completed");
    expect(dispatches).toBe(2);

    const cancelled = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start,
      agent: { idempotencyKey: `cmd-cancel-wait-${Math.random()}`, mode: "build" },
    });
    const waiting3 = await waitForApproval(cancelled.run);
    const event3 = await waiting3.awaiting;
    await cancelled.run.cancel();
    expect(runtime.effects.get(event3.effectRef)?.state).toBe("cancelled");
    expect(dispatches).toBe(2);
    await untilTerminal(waiting3.seen);
    await runtime.shutdown();
  });
});
