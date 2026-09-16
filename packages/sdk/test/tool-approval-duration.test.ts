import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type Effect,
  type PrologueError,
  type Runtime,
  type ToolObservation,
  type ToolRegistration,
  type ToolRunner,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
/** 登记的执行时限。旧代码把它当成审批 TTL，等人超过它就会 Expired。 */
const EXEC_MS = 80;
/** 必须比执行时限长，且远短于链的默认审批期限。 */
const PAST_EXEC_MS = 250;
const EXPLICIT_TTL_MS = 50;

const BROKER: ToolRegistration = {
  name: "brokered",
  version: "1",
  description: "broker-gated mutating tool",
  parameters: { type: "object", properties: {}, additionalProperties: true },
  effectKind: "mutate-local",
  timeoutMs: EXEC_MS,
  idempotency: "none",
  gate: "broker",
};

const OWN: ToolRegistration = {
  name: "own",
  version: "1",
  description: "owner-gated mutating tool",
  parameters: { type: "object", properties: {}, additionalProperties: true },
  effectKind: "mutate-local",
  timeoutMs: EXEC_MS,
  idempotency: "none",
  gate: "owner",
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function asyncFailure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

function failure(run: () => unknown): PrologueError {
  try {
    run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

async function asking() {
  const host = createMemoryHost();
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    rules: [
      { source: "user", effect: "ask", match: { what: "tool" } },
      { source: "user", effect: "ask", match: { what: "path" } },
    ],
  });
  return { host, runtime };
}

/**
 * 主人过门：和正式工作区一样，自己准备一笔、把 gate 上的审批期限
 * 和「怎么等」递进链。执行次数只在派出之后才加。
 */
function ownerRunner(
  runtime: Runtime,
  executions: { n: number },
  observation: string,
  options: { hang?: boolean; approvalTtlMs?: number } = {},
): ToolRunner {
  const run: ToolRunner = async ({ args, gate }) => {
    const now = await runtime.readClock();
    const prepared = await runtime.effects.prepare(
      {
        kind: "mutate-local",
        subject: { what: "path", segments: ["notes.md"] },
        summary: "write notes.md",
        inputFingerprint: `own:${JSON.stringify(Object.entries(args).sort())}`,
        ...(gate?.origin === undefined ? {} : { origin: gate.origin }),
        ...(gate?.approvalTtlMs === undefined ? {} : { approvalTtlMs: gate.approvalTtlMs }),
        ...(options.approvalTtlMs === undefined ? {} : { approvalTtlMs: options.approvalTtlMs }),
      },
      now,
      gate?.restrict,
    );
    const effect =
      prepared.state === "awaiting-approval" && gate?.awaitApproval !== undefined
        ? await gate.awaitApproval(prepared, now)
        : prepared;
    let body = "";
    await runtime.effects.dispatch(effect.ref, {
      recheck: () => true,
      run: async () => {
        executions.n += 1;
        if (options.hang === true) {
          await new Promise<void>(() => {});
        }
        body = observation;
      },
    });
    return body;
  };
  return Object.assign(run, { ownedTools: ["own"] });
}

async function startWaiting(
  runtime: Runtime,
  input: {
    readonly request: { readonly name: string; readonly args: Readonly<Record<string, unknown>> };
    readonly run: ToolRunner;
  },
): Promise<{
  invoked: Promise<ToolObservation>;
  effect: Effect;
  finished: () => boolean;
}> {
  let seen!: (value: Effect) => void;
  const waiting = new Promise<Effect>((resolve) => {
    seen = resolve;
  });
  let done = false;
  const invoked = runtime.createToolInvoker().invoke({
    request: input.request,
    run: input.run,
    recheck: () => true,
    now: await runtime.readClock(),
    onAwaiting: (effect) => {
      seen(effect);
    },
  });
  void invoked.then(
    () => {
      done = true;
    },
    () => {
      done = true;
    },
  );
  return { invoked, effect: await waiting, finished: () => done };
}

async function reply(runtime: Runtime, effect: Effect, answer: "allow" | "deny"): Promise<void> {
  const pending = runtime.effects.get(effect.ref)?.pending;
  if (pending === undefined) {
    throw new Error("expected a pending approval");
  }
  await runtime.effects.pendings.answer(
    pending.ref,
    { kind: "effect-approval", answer },
    await runtime.readClock(),
  );
}

async function stillOpen(
  runtime: Runtime,
  effect: Effect,
  executions: { n: number },
  finished: () => boolean,
): Promise<Effect> {
  await sleep(PAST_EXEC_MS);
  const held = runtime.effects.get(effect.ref);
  expect(finished()).toBe(false);
  expect(executions.n).toBe(0);
  expect(held?.state).toBe("awaiting-approval");
  expect(held?.pending?.state).toBe("open");
  expect((held?.pending?.expiresAtMs ?? 0) - (await runtime.readClock()).monotonicMs).toBeGreaterThan(
    EXEC_MS,
  );
  return held as Effect;
}

async function abandon(runtime: Runtime, effect: Effect, invoked: Promise<unknown>): Promise<void> {
  const held = runtime.effects.get(effect.ref);
  if (held?.state === "awaiting-approval") {
    await runtime.effects.cancel(held.ref);
  }
  await invoked.catch(() => undefined);
}

/**
 * **登记的超时不算等人那一段。**
 *
 * 旧代码把 `timeoutMs` 赋给 `approvalTtlMs`，Pending 自己会在执行时限
 * 到点时过期。这里走公开 Runtime / ToolInvoker：等人超过执行时限必须
 * 仍 open、执行零次；允许之后才执行一次。
 */
describe("审批期限不是执行超时", () => {
  it("经纪人过门：等人超过执行时限仍 open，允许后执行一次", async () => {
    const { runtime } = await asking();
    runtime.tools.register(BROKER);
    const executions = { n: 0 };
    const started = startWaiting(runtime, {
      request: { name: "brokered", args: { note: "allow" } },
      run: async () => {
        executions.n += 1;
        return "broker-wrote";
      },
    });
    const { invoked, effect, finished } = await started;
    try {
      expect(effect.proposal.subject).toMatchObject({ what: "tool", name: "brokered" });
      await stillOpen(runtime, effect, executions, finished);
      await reply(runtime, effect, "allow");
      const observed = await invoked;
      expect(executions.n).toBe(1);
      expect(observed.text).toBe("broker-wrote");
      expect(runtime.effects.get(effect.ref)?.state).toBe("completed");
    } finally {
      await abandon(runtime, effect, invoked);
    }
  });

  it("主人过门：等人超过执行时限仍 open，允许后执行一次", async () => {
    const { runtime } = await asking();
    runtime.tools.register(OWN);
    const executions = { n: 0 };
    const started = startWaiting(runtime, {
      request: { name: "own", args: { note: "allow" } },
      run: ownerRunner(runtime, executions, "owner-wrote"),
    });
    const { invoked, effect, finished } = await started;
    try {
      expect(effect.proposal.subject).toMatchObject({ what: "path", segments: ["notes.md"] });
      await stillOpen(runtime, effect, executions, finished);
      await reply(runtime, effect, "allow");
      const observed = await invoked;
      expect(executions.n).toBe(1);
      expect(observed.text).toBe("owner-wrote");
      expect(runtime.effects.get(effect.ref)?.state).toBe("completed");
    } finally {
      await abandon(runtime, effect, invoked);
    }
  });

  it("经纪人过门：拒绝零执行", async () => {
    const { runtime } = await asking();
    runtime.tools.register(BROKER);
    const executions = { n: 0 };
    const { invoked, effect, finished } = await startWaiting(runtime, {
      request: { name: "brokered", args: { note: "deny" } },
      run: async () => {
        executions.n += 1;
        return "should-not-run";
      },
    });
    try {
      await stillOpen(runtime, effect, executions, finished);
      await reply(runtime, effect, "deny");
      const error = await asyncFailure(() => invoked);
      expect(error.code).toBe("EFFECT_NOT_AUTHORIZED");
      expect(executions.n).toBe(0);
      expect(runtime.effects.get(effect.ref)?.state).toBe("denied");
      expect(runtime.effects.get(effect.ref)?.pending?.state).toBe("settled");
    } finally {
      await abandon(runtime, effect, invoked);
    }
  });

  it("主人过门：取消零执行", async () => {
    const { runtime } = await asking();
    runtime.tools.register(OWN);
    const executions = { n: 0 };
    const { invoked, effect, finished } = await startWaiting(runtime, {
      request: { name: "own", args: { note: "cancel" } },
      run: ownerRunner(runtime, executions, "should-not-run"),
    });
    try {
      await stillOpen(runtime, effect, executions, finished);
      await runtime.effects.cancel(effect.ref);
      const error = await asyncFailure(() => invoked);
      expect(error.code).toBe("EFFECT_NOT_AUTHORIZED");
      expect(executions.n).toBe(0);
      expect(runtime.effects.get(effect.ref)?.state).toBe("cancelled");
      expect(runtime.effects.get(effect.ref)?.pending?.state).toBe("cancelled");
    } finally {
      await abandon(runtime, effect, invoked);
    }
  });

  it("主人显式短审批期限到期拒绝，且不能再批准", async () => {
    const { runtime } = await asking();
    runtime.tools.register({ ...OWN, timeoutMs: 400 });
    const executions = { n: 0 };
    const { invoked, effect } = await startWaiting(runtime, {
      request: { name: "own", args: { note: "explicit" } },
      run: ownerRunner(runtime, executions, "should-not-run", { approvalTtlMs: EXPLICIT_TTL_MS }),
    });
    try {
      expect(effect.proposal.approvalTtlMs).toBe(EXPLICIT_TTL_MS);
      const raced = await Promise.race([
        invoked.then(
          () => "resolved" as const,
          (error) => error as PrologueError,
        ),
        sleep(PAST_EXEC_MS).then(() => "hung" as const),
      ]);
      expect(raced).not.toBe("resolved");
      expect(raced).not.toBe("hung");
      expect((raced as PrologueError).code).toBe("EFFECT_NOT_AUTHORIZED");
      expect(executions.n).toBe(0);
      expect(runtime.effects.get(effect.ref)?.pending?.state).toBe("expired");
      expect(
        (
          await asyncFailure(() =>
            runtime.effects.pendings.answer(
              effect.pending!.ref,
              { kind: "effect-approval", answer: "allow" },
              { wallTimeMs: 0, monotonicMs: EXPLICIT_TTL_MS + 1 },
            ),
          )
        ).code,
      ).toBe("PENDING_EXPIRED");
    } finally {
      await abandon(runtime, effect, invoked);
    }
  });

  it("直接 EffectProposal 的短审批期限到期后不能再批准", async () => {
    const { host, runtime } = await asking();
    const now = await runtime.readClock();
    const effect = await runtime.effects.prepare(
      {
        kind: "mutate-local",
        subject: { what: "path", segments: ["a.ts"] },
        summary: "write",
        inputFingerprint: "explicit-proposal",
        approvalTtlMs: EXPLICIT_TTL_MS,
      },
      now,
    );
    expect(effect.state).toBe("awaiting-approval");
    expect(effect.pending?.state).toBe("open");
    host.clock.advance(EXPLICIT_TTL_MS + 1);
    const later = await runtime.readClock();
    expect((await runtime.effects.pendings.sweep(later)).map((pending) => pending.ref.id)).toContain(
      effect.pending?.ref.id,
    );
    expect(
      (
        await asyncFailure(() =>
          runtime.effects.pendings.answer(
            effect.pending!.ref,
            { kind: "effect-approval", answer: "allow" },
            later,
          ),
        )
      ).code,
    ).toBe("PENDING_EXPIRED");
    const ran = { n: 0 };
    const error = await asyncFailure(() =>
      runtime.effects.dispatch(effect.ref, {
        recheck: () => true,
        run: async () => {
          ran.n += 1;
        },
      }),
    );
    expect(error.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(ran.n).toBe(0);
  });

  it("等人之后真正执行卡住仍 TOOL_TIMEOUT", async () => {
    const { runtime } = await asking();
    runtime.tools.register(BROKER);
    const executions = { n: 0 };
    const { invoked, effect, finished } = await startWaiting(runtime, {
      request: { name: "brokered", args: { note: "hang" } },
      run: async () => {
        executions.n += 1;
        return new Promise<string>(() => {});
      },
    });
    try {
      await stillOpen(runtime, effect, executions, finished);
      const started = Date.now();
      await reply(runtime, effect, "allow");
      const error = await asyncFailure(() => invoked);
      expect(error.code).toBe("TOOL_TIMEOUT");
      expect(error.safeMessage).toContain(`${EXEC_MS}ms`);
      expect(executions.n).toBe(1);
      expect(Date.now() - started).toBeLessThan(2000);
    } finally {
      await abandon(runtime, effect, invoked);
    }
  });
});
