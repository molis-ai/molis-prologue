import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type ExactRef,
  type ModelEvent,
  type PatchReview,
  type Runtime,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const OLD = "export const sample = 1;\n";
const NEW = "export const sample = 2;\n";
/** 内存脚本应毫秒级结束；挂住就是回归。 */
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

async function publishedText(
  runtime: Runtime,
  ref: ExactRef<"resource">,
): Promise<string> {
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
    if (offset > handle.byteLength) {
      throw new Error("review read exceeded declared length");
    }
  }
  if (offset !== handle.byteLength) {
    throw new Error(`incomplete review: got ${offset}, declared ${handle.byteLength}`);
  }
  const bytes = new Uint8Array(offset);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

async function readReview(runtime: Runtime, ref: ExactRef<"effect">): Promise<PatchReview> {
  const effect = runtime.effects.get(ref);
  if (effect?.proposal.reviewRef === undefined) {
    throw new Error("waiting effect has no reviewRef");
  }
  const text = await publishedText(runtime, effect.proposal.reviewRef);
  return JSON.parse(text) as PatchReview;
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
        return;
      }
      const end = terminal([event]);
      if (end !== undefined) {
        settled = true;
        clearTimeout(timer);
        const detail =
          end.type === "failed" ? `${end.type} ${end.error.code}: ${end.error.safeMessage}` : end.type;
        reject(new Error(`run ended as ${detail} before awaiting approval`));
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

async function waitForEnd(
  run: { subscribe: (fn: (event: ModelEvent) => void) => void },
  runtime: Runtime,
): Promise<{
  readonly seen: ModelEvent[];
  readonly end: ModelEvent;
}> {
  const seen: ModelEvent[] = [];
  const end = await new Promise<ModelEvent>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error(`run did not end within ${WAIT_MS}ms`));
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
        void runtime.effects.cancel(event.effectRef);
        reject(new Error("invalid arguments reached awaiting-approval; nothing should have been proposed"));
        return;
      }
      const held = terminal([event]);
      if (held !== undefined) {
        settled = true;
        clearTimeout(timer);
        resolve(held);
      }
    });
  });
  return { seen, end };
}

async function agentRuntime(files: Record<string, string>, turns: readonly { readonly frames: readonly string[] }[]) {
  const host = createMemoryHost({
    network: { model: true },
    script: { turns },
    files,
  });
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "ask", match: { what: "path", under: [] } }],
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  return { host, runtime, cred, grant };
}

async function startRun(
  files: Record<string, string>,
  turns: readonly { readonly frames: readonly string[] }[],
  key: string,
) {
  const ctx = await agentRuntime(files, turns);
  const { run } = await ctx.runtime.startAgentRun({
    session: await ctx.runtime.sessions.create(),
    rootRef: ctx.grant.ref,
    start: {
      protocol: "anthropic-compatible",
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "primary",
      credentialRef: ctx.cred.ref,
      messages: [{ role: "user", text: "change" }],
    },
    agent: { idempotencyKey: `${key}-${Math.random()}`, mode: "build" },
  });
  return { ...ctx, run };
}

async function startAsked(
  files: Record<string, string>,
  turns: readonly { readonly frames: readonly string[] }[],
  key: string,
) {
  const ctx = await startRun(files, turns, key);
  try {
    const waiting = await waitForApproval(ctx.run);
    return { ...ctx, seen: waiting.seen, event: await waiting.awaiting };
  } catch (error) {
    await ctx.runtime.shutdown();
    throw error;
  }
}

async function answer(
  runtime: Runtime,
  event: Awaiting,
  choice: "allow" | "deny",
  seen: ModelEvent[],
): Promise<ModelEvent> {
  const now = await runtime.readClock();
  await runtime.effects.pendings.answer(
    event.pendingRef,
    { kind: "effect-approval", answer: choice },
    now,
  );
  return untilTerminal(seen);
}

describe("公开系统工具待审补丁预览", () => {
  it("waiting 时能读到准备时冻住的完整 old/new，批准后盘上就是那份 new", async () => {
    const { runtime, host, cred, grant } = await agentRuntime(
      { "sample.ts": OLD },
      [
        callTool("c1", "read", { path: "sample.ts" }),
        callTool("c2", "write", { path: "sample.ts", text: NEW }),
        say("done"),
      ],
    );
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "change sample" }],
      },
      agent: { idempotencyKey: `review-allow-${Math.random()}`, mode: "build" },
    });
    const { seen, awaiting } = await waitForApproval(run);
    const event = await awaiting;
    expect(event.why).not.toContain(NEW);
    expect(event.why).not.toContain(OLD);

    const held = runtime.effects.get(event.effectRef);
    expect(held?.state).toBe("awaiting-approval");
    expect(held?.proposal.summary).toContain("sample.ts");
    expect(held?.proposal.summary).not.toContain(NEW);

    const review = await readReview(runtime, event.effectRef);
    expect(review.kind).toBe("workspace-patch");
    expect(review.version).toBe(1);
    expect(review.path).toBe("sample.ts");
    expect(review.baseExists).toBe(true);
    expect(review.baseText).toBe(OLD);
    expect(review.nextText).toBe(NEW);
    expect(review.rootRef.id).toBe(grant.ref.id);
    expect(review.preview.path).toBe("sample.ts");
    expect(review.preview.text).toContain("-export const sample = 1;");
    expect(review.preview.text).toContain("+export const sample = 2;");

    const now = await runtime.readClock();
    await runtime.effects.pendings.answer(
      event.pendingRef,
      { kind: "effect-approval", answer: "allow" },
      now,
    );
    expect((await untilTerminal(seen)).type).toBe("completed");
    expect((await host.readFile({ rootRef: grant.ref, path: "sample.ts" })).text).toBe(NEW);
    const after = await readReview(runtime, event.effectRef);
    expect(after.baseText).toBe(OLD);
    expect(after.nextText).toBe(NEW);
    await runtime.shutdown();
  });

  it("拒绝和取消都零写入；预览不跟盘上的后续改动走", async () => {
    const { runtime, host, cred, grant } = await agentRuntime(
      { "sample.ts": OLD },
      [
        callTool("c1", "read", { path: "sample.ts" }),
        callTool("c2", "write", { path: "sample.ts", text: NEW }),
        say("done"),
      ],
    );
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "change sample" }],
      },
      agent: { idempotencyKey: `review-deny-${Math.random()}`, mode: "build" },
    });
    const { seen, awaiting } = await waitForApproval(run);
    const event = await awaiting;
    const review = await readReview(runtime, event.effectRef);
    expect(review.baseText).toBe(OLD);
    expect(review.nextText).toBe(NEW);

    await host.applyPatch({
      rootRef: grant.ref,
      path: "sample.ts",
      baseExists: true,
      baseText: OLD,
      nextText: "hand-edited\n",
    });
    const still = await readReview(runtime, event.effectRef);
    expect(still.baseText).toBe(OLD);
    expect(still.nextText).toBe(NEW);
    expect((await host.readFile({ rootRef: grant.ref, path: "sample.ts" })).text).toBe("hand-edited\n");

    const now = await runtime.readClock();
    await runtime.effects.pendings.answer(
      event.pendingRef,
      { kind: "effect-approval", answer: "deny" },
      now,
    );
    expect((await untilTerminal(seen)).type).toBe("completed");
    expect((await host.readFile({ rootRef: grant.ref, path: "sample.ts" })).text).toBe("hand-edited\n");
    await runtime.shutdown();
  });

  it("取消零写入", async () => {
    const { runtime, host, cred, grant } = await agentRuntime(
      { "sample.ts": OLD },
      [
        callTool("c1", "read", { path: "sample.ts" }),
        callTool("c2", "write", { path: "sample.ts", text: NEW }),
        say("done"),
      ],
    );
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "change sample" }],
      },
      agent: { idempotencyKey: `review-cancel-${Math.random()}`, mode: "build" },
    });
    const { seen, awaiting } = await waitForApproval(run);
    const event = await awaiting;
    const review = await readReview(runtime, event.effectRef);
    expect(review.nextText).toBe(NEW);
    const cancelled = await runtime.effects.cancel(event.effectRef);
    expect(cancelled.state).toBe("cancelled");
    expect(runtime.effects.get(event.effectRef)?.state).toBe("cancelled");
    expect((await runtime.effects.cancel(event.effectRef)).state).toBe("cancelled");
    let settleCode: string | undefined;
    try {
      await runtime.effects.pendings.answer(
        event.pendingRef,
        { kind: "effect-approval", answer: "allow" },
        await runtime.readClock(),
      );
    } catch (error) {
      settleCode = (error as { code?: string }).code;
    }
    expect(settleCode).toBe("PENDING_ALREADY_SETTLED");
    expect(runtime.effects.get(event.effectRef)?.state).toBe("cancelled");
    expect((await untilTerminal(seen)).type).not.toBe("cancelled");
    expect((await host.readFile({ rootRef: grant.ref, path: "sample.ts" })).text).toBe(OLD);
    await runtime.shutdown();
  });

  it("拒绝之后新的 Run 不能复用旧决定，再批可以写入", async () => {
    const { runtime, host, cred, grant } = await agentRuntime(
      { "sample.ts": OLD },
      [
        callTool("c1", "read", { path: "sample.ts" }),
        callTool("c2", "write", { path: "sample.ts", text: NEW }),
        say("stopped"),
        callTool("c3", "read", { path: "sample.ts" }),
        callTool("c4", "write", { path: "sample.ts", text: NEW }),
        say("done"),
      ],
    );
    const session = await runtime.sessions.create();
    const start = {
      protocol: "anthropic-compatible" as const,
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "primary",
      credentialRef: cred.ref,
      messages: [{ role: "user" as const, text: "change sample" }],
    };
    const first = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start,
      agent: { idempotencyKey: `review-run1-${Math.random()}`, mode: "build" },
    });
    const waiting1 = await waitForApproval(first.run);
    const event1 = await waiting1.awaiting;
    const now = await runtime.readClock();
    await runtime.effects.pendings.answer(event1.pendingRef, { kind: "effect-approval", answer: "deny" }, now);
    expect((await untilTerminal(waiting1.seen)).type).toBe("completed");
    expect((await host.readFile({ rootRef: grant.ref, path: "sample.ts" })).text).toBe(OLD);

    const second = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start,
      agent: { idempotencyKey: `review-run2-${Math.random()}`, mode: "build" },
    });
    const waiting2 = await waitForApproval(second.run);
    const event2 = await waiting2.awaiting;
    expect(event2.effectRef.id).not.toBe(event1.effectRef.id);
    const review2 = await readReview(runtime, event2.effectRef);
    expect(review2.baseText).toBe(OLD);
    expect(review2.nextText).toBe(NEW);
    const now2 = await runtime.readClock();
    await runtime.effects.pendings.answer(event2.pendingRef, { kind: "effect-approval", answer: "allow" }, now2);
    expect((await untilTerminal(waiting2.seen)).type).toBe("completed");
    expect((await host.readFile({ rootRef: grant.ref, path: "sample.ts" })).text).toBe(NEW);
    await runtime.shutdown();
  });

  it("空文件可以改成非空；资源缺失时不能拿当前磁盘冒充原预览", async () => {
    const host = createMemoryHost({
      network: { model: true },
      files: { "empty.txt": "" },
    });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "path", under: [] } }],
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const mutator = runtime.createMutator({ rootRef: grant.ref, mode: "build" });
    const plan = await mutator.preparePatch({ path: "empty.txt", nextText: "filled\n" });
    expect(plan.baseExists).toBe(true);
    expect(plan.baseText).toBe("");
    await mutator.applyPatch(plan, await runtime.readClock());
    expect((await host.readFile({ rootRef: grant.ref, path: "empty.txt" })).text).toBe("filled\n");

    const waitingHost = createMemoryHost({
      network: { model: true },
      script: {
        turns: [
          callTool("c1", "read", { path: "sample.ts" }),
          callTool("c2", "write", { path: "sample.ts", text: NEW }),
          say("done"),
        ],
      },
      files: { "sample.ts": OLD },
    });
    const waiting = await createRuntime({
      app: APP,
      host: waitingHost,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "ask", match: { what: "path", under: [] } }],
    });
    const cred = await waiting.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const root = await waiting.workspace.authorize({ path: "/project" });
    const started = await waiting.startAgentRun({
      session: await waiting.sessions.create(),
      rootRef: root.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "change" }],
      },
      agent: { idempotencyKey: `review-missing-${Math.random()}`, mode: "build" },
    });
    const { awaiting } = await waitForApproval(started.run);
    const event = await awaiting;
    const reviewRef = waiting.effects.get(event.effectRef)?.proposal.reviewRef;
    if (reviewRef === undefined) {
      throw new Error("missing reviewRef");
    }
    waiting.resources.revoke(reviewRef);
    expect(waiting.resources.inspect(reviewRef)).toBeUndefined();
    await expect(waiting.resources.readChunk(reviewRef, 0)).rejects.toMatchObject({
      code: "RESOURCE_NOT_PUBLISHED",
    });
    expect((await waitingHost.readFile({ rootRef: root.ref, path: "sample.ts" })).text).toBe(OLD);
    await waiting.effects.cancel(event.effectRef);
    expect(waiting.effects.get(event.effectRef)?.state).toBe("cancelled");
    await waiting.shutdown();
    await runtime.shutdown();
  });

  it("公开 get 的 reviewRef.id 改不了下一次读到的真实提案关联", async () => {
    const { runtime, host, cred, grant } = await agentRuntime(
      { "sample.ts": OLD },
      [
        callTool("c1", "read", { path: "sample.ts" }),
        callTool("c2", "write", { path: "sample.ts", text: NEW }),
        say("done"),
      ],
    );
    const { run } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "change sample" }],
      },
      agent: { idempotencyKey: `review-ref-isolate-${Math.random()}`, mode: "build" },
    });
    const { seen, awaiting } = await waitForApproval(run);
    const event = await awaiting;
    const first = runtime.effects.get(event.effectRef);
    const attached = first?.proposal.reviewRef;
    if (attached === undefined) {
      throw new Error("waiting effect has no reviewRef");
    }
    const originalId = attached.id;
    const originalRevision = attached.revision;
    (attached as { id: string }).id = "forged-review-ref";

    const second = runtime.effects.get(event.effectRef);
    expect(second?.proposal.reviewRef).not.toBe(attached);
    expect(second?.proposal.reviewRef?.id).toBe(originalId);
    expect(second?.proposal.reviewRef?.id).not.toBe("forged-review-ref");
    expect(second?.proposal.reviewRef?.revision).toBe(originalRevision);

    const review = await readReview(runtime, event.effectRef);
    expect(review.baseText).toBe(OLD);
    expect(review.nextText).toBe(NEW);
    expect(review.path).toBe("sample.ts");

    await runtime.effects.cancel(event.effectRef);
    await untilTerminal(seen);
    expect((await host.readFile({ rootRef: grant.ref, path: "sample.ts" })).text).toBe(OLD);
    await runtime.shutdown();
  });
});

describe("系统工具空正文", () => {
  it("write 空串清空已有文件：waiting 预览是空，批准后盘上就是空", async () => {
    const { runtime, host, grant, seen, event } = await startAsked(
      { "sample.ts": OLD },
      [
        callTool("c1", "read", { path: "sample.ts" }),
        callTool("c2", "write", { path: "sample.ts", text: "" }),
        say("done"),
      ],
      "empty-write-clear",
    );
    try {
      expect((await host.readFile({ rootRef: grant.ref, path: "sample.ts" })).text).toBe(OLD);
      const review = await readReview(runtime, event.effectRef);
      expect(review.path).toBe("sample.ts");
      expect(review.baseExists).toBe(true);
      expect(review.baseText).toBe(OLD);
      expect(review.nextText).toBe("");
      expect((await host.readFile({ rootRef: grant.ref, path: "sample.ts" })).text).toBe(OLD);

      expect((await answer(runtime, event, "allow", seen)).type).toBe("completed");
      expect((await host.readFile({ rootRef: grant.ref, path: "sample.ts" })).text).toBe("");
      const after = await readReview(runtime, event.effectRef);
      expect(after.baseText).toBe(OLD);
      expect(after.nextText).toBe("");
    } finally {
      await runtime.shutdown();
    }
  });

  it("write 空串创建不存在的文件", async () => {
    const { runtime, host, grant, seen, event } = await startAsked(
      {},
      [callTool("c1", "write", { path: "empty.txt", text: "" }), say("done")],
      "empty-write-create",
    );
    try {
      await expect(host.readFile({ rootRef: grant.ref, path: "empty.txt" })).rejects.toMatchObject({
        code: "ROOT_NOT_FOUND",
      });
      const review = await readReview(runtime, event.effectRef);
      expect(review.path).toBe("empty.txt");
      expect(review.baseExists).toBe(false);
      expect(review.baseText).toBe("");
      expect(review.nextText).toBe("");
      await expect(host.readFile({ rootRef: grant.ref, path: "empty.txt" })).rejects.toMatchObject({
        code: "ROOT_NOT_FOUND",
      });

      expect((await answer(runtime, event, "allow", seen)).type).toBe("completed");
      expect((await host.readFile({ rootRef: grant.ref, path: "empty.txt" })).text).toBe("");
    } finally {
      await runtime.shutdown();
    }
  });

  it("edit.replace 空串删掉整段正文", async () => {
    const { runtime, host, grant, seen, event } = await startAsked(
      { "sample.ts": OLD },
      [
        callTool("c1", "read", { path: "sample.ts" }),
        callTool("c2", "edit", { path: "sample.ts", find: OLD, replace: "" }),
        say("done"),
      ],
      "empty-edit-clear",
    );
    try {
      const review = await readReview(runtime, event.effectRef);
      expect(review.path).toBe("sample.ts");
      expect(review.baseExists).toBe(true);
      expect(review.baseText).toBe(OLD);
      expect(review.nextText).toBe("");
      expect((await host.readFile({ rootRef: grant.ref, path: "sample.ts" })).text).toBe(OLD);

      expect((await answer(runtime, event, "allow", seen)).type).toBe("completed");
      expect((await host.readFile({ rootRef: grant.ref, path: "sample.ts" })).text).toBe("");
    } finally {
      await runtime.shutdown();
    }
  });

  it("拒绝和取消空提案都零写入，原文还在", async () => {
    const denied = await startAsked(
      { "sample.ts": OLD },
      [
        callTool("c1", "read", { path: "sample.ts" }),
        callTool("c2", "write", { path: "sample.ts", text: "" }),
        say("done"),
      ],
      "empty-deny",
    );
    try {
      const deniedReview = await readReview(denied.runtime, denied.event.effectRef);
      expect(deniedReview.nextText).toBe("");
      expect((await denied.host.readFile({ rootRef: denied.grant.ref, path: "sample.ts" })).text).toBe(OLD);
      expect((await answer(denied.runtime, denied.event, "deny", denied.seen)).type).toBe("completed");
      expect((await denied.host.readFile({ rootRef: denied.grant.ref, path: "sample.ts" })).text).toBe(OLD);
    } finally {
      await denied.runtime.shutdown();
    }

    const cancelled = await startAsked(
      { "sample.ts": OLD },
      [
        callTool("c1", "read", { path: "sample.ts" }),
        callTool("c2", "edit", { path: "sample.ts", find: OLD, replace: "" }),
        say("done"),
      ],
      "empty-cancel",
    );
    try {
      const cancelledReview = await readReview(cancelled.runtime, cancelled.event.effectRef);
      expect(cancelledReview.nextText).toBe("");
      expect((await cancelled.host.readFile({ rootRef: cancelled.grant.ref, path: "sample.ts" })).text).toBe(OLD);
      const held = await cancelled.runtime.effects.cancel(cancelled.event.effectRef);
      expect(held.state).toBe("cancelled");
      expect(cancelled.runtime.effects.get(cancelled.event.effectRef)?.state).toBe("cancelled");
      await untilTerminal(cancelled.seen);
      expect((await cancelled.host.readFile({ rootRef: cancelled.grant.ref, path: "sample.ts" })).text).toBe(OLD);
    } finally {
      await cancelled.runtime.shutdown();
    }
  });

  it("缺字段、非字符串、空 path/find 仍拒绝，零写入", async () => {
    const { runtime, host, grant, run } = await startRun(
      { "sample.ts": OLD },
      [
        callTool("c1", "write", { path: "sample.ts" }),
        callTool("c2", "write", { path: "sample.ts", text: 1 }),
        callTool("c3", "write", { path: "", text: "" }),
        callTool("c4", "read", { path: "sample.ts" }),
        callTool("c5", "edit", { path: "sample.ts", find: "", replace: "x" }),
        callTool("c6", "edit", { path: "sample.ts", find: OLD }),
        callTool("c7", "edit", { path: "sample.ts", find: OLD, replace: false }),
        say("done"),
      ],
      "empty-invalid",
    );
    try {
      const { seen, end } = await waitForEnd(run, runtime);
      expect(end.type).toBe("completed");
      expect(seen.some((one) => one.type === "awaiting-approval")).toBe(false);
      const results = seen.filter(
        (one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result",
      );
      const failed = results.filter((one) => one.text.startsWith("TOOL_ARGUMENTS_INVALID:"));
      expect(failed).toHaveLength(6);
      expect(results.some((one) => one.name === "read" && one.text === OLD)).toBe(true);
      expect((await host.readFile({ rootRef: grant.ref, path: "sample.ts" })).text).toBe(OLD);
    } finally {
      await runtime.shutdown();
    }
  });
});
