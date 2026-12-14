import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type PrologueHost, type Run, type Runtime } from "../src/index.js";
import {
  createWaitRegistry,
  DEFAULT_EXTERNAL_LIMITS,
  type CheckerResult,
  type CheckRequest,
  type CheckSchedule,
  type ConditionCheckers,
  type JsonValue,
  type WaitArrangement,
  type WaitCondition,
} from "../src/orchestration/core/index.js";
import { createPrologueError, mintRef } from "../src/kernel/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { boardOf } from "./support/boards.js";

/**
 * External conditions (docs/slices/taskboard-collaboration.md, 外部条件：检查器口): a wait may rest on something the App
 * owns, looked at by the App's read-only checker on a bounded schedule, in the Runtime's own queue lane, never by a model.
 */
const me = mintRef("session", "s-1");
const LIMITS = { maxDeadlineMs: 600_000, maxConditions: 3, maxReasonChars: 200, autoContinue: true,
  external: { ...DEFAULT_EXTERNAL_LIMITS, minFirstMs: 100, maxIntervalMs: 1_000, maxTimeoutMs: 50, maxErrors: 3 } };

/** A checker the test drives: what each look answers, and the requests it was asked. */
function checkerWorld(options: { readOnly?: boolean; takes?: (params: JsonValue) => string | undefined } = {}) {
  const answers: (CheckerResult | "throw" | "hang")[] = [];
  const asked: CheckRequest[] = [];
  const signals: AbortSignal[] = [];
  const checkers: ConditionCheckers = {
    describe: (id, version) => (id === "file" && version === "1"
      ? { readOnly: options.readOnly ?? true, checkParams: options.takes ?? ((params) => (typeof (params as { path?: unknown } | null)?.path === "string" ? undefined : "needs a path")) }
      : undefined),
    check: async (request, signal) => {
      asked.push(request);
      signals.push(signal);
      const next = answers.shift() ?? { status: "pending" };
      if (next === "throw") throw new Error("disk unreadable");
      if (next === "hang") return new Promise<CheckerResult>(() => undefined);
      return next;
    },
  };
  return { checkers, answers, asked, signals };
}

function registryWorld(checkers?: ConditionCheckers, options: { maxParamsChars?: number; maxNoteChars?: number; maxTimeoutMs?: number } = {}, replyTo: () => Promise<undefined> = async () => undefined) {
  let clock = 1_000;
  const board: string[] = [];
  const jobs: { key: string; dueAtMs: number; wait: string; generation: number }[] = [];
  const rows = new Map<string, unknown>();
  let holds = true;
  let n = 0;
  const make = () => createWaitRegistry({
    newId: () => `w${String(++n)}`, now: async () => clock, limits: { ...LIMITS, external: { ...LIMITS.external, ...options } },
    store: { put: async (row: { id: string; value: unknown }) => { rows.set(row.id, row.value); return { at: 1 }; }, list: async () => [...rows.values()].map((value) => ({ value, at: 1 })) } as never,
    ...(checkers === undefined ? {} : { checkers }),
    checkLane: { enqueue: async (job) => { jobs.push({ key: job.key, dueAtMs: job.dueAtMs, wait: job.wait, generation: job.generation }); } },
    board: {
      arm: async ({ wait }) => { board.push(`arm ${wait.id}`); },
      settle: async ({ wait, outcome }) => { board.push(`settle ${wait.id} ${outcome}`); },
      prepareStepCancellation: () => async () => undefined,
    },
    sources: {
      command: () => undefined, commandOutput: async () => undefined, envelope: () => ({ state: "sent", from: me.id, to: "other" }), replyTo,
      node: () => undefined, pending: () => undefined, holds: () => holds,
    },
  });
  const external = (params: JsonValue = { path: "/tmp/ready" }, schedule?: Partial<CheckSchedule>): WaitCondition =>
    ({ kind: "external", check: { checker: { id: "file", version: "1" }, params, source: { kind: "file", id: "ready" }, ...(schedule === undefined ? {} : { schedule }) } });
  const arrangement = (on: WaitCondition[], extra: Partial<WaitArrangement> = {}): WaitArrangement => ({
    scope: { board: "p", node: "step", generation: 1 }, on, mode: "all", until: "success", onFailure: "block", onEarlyContinue: "keep",
    deadlineMs: clock + 60_000, autoContinue: true, ...extra,
  });
  return {
    make, board, jobs, rows, external, arrangement,
    tick: (ms: number) => { clock += ms; return clock; },
    at: () => clock,
    drop: () => { holds = false; },
  };
}

describe("登记外部条件：检查器在、版本对、只读、参数合规矩，否则零等待", () => {
  it.each([{}, { maxNoteChars: 5 }, { maxNoteChars: Infinity }])("应用决定说明长度，长来源标识和参数完整往返 %o", async options => {
    const checker = checkerWorld();
    const params = { path: "资料/".repeat(3200) + "report" };
    const source = { ref: "r".repeat(300) + "A", version: "v".repeat(300) + "B" };
    const note = "abc🦋" + "n".repeat(800);
    checker.answers.push({ status: "satisfied", source, note });
    const world = registryWorld(checker.checkers, options);
    const waits = world.make();
    try {
      const armed = await waits.arm({ session: me, reason: "结果", arrangement: world.arrangement([world.external(params)]) }, world.at());
      world.tick(100);
      await waits.runCheck({ wait: armed.wait.ref.id, generation: 1 });
      expect(checker.asked[0]?.check.params).toEqual(params);
      expect(waits.get(armed.wait.ref.id)?.observations[0]).toMatchObject({ status: "satisfied", source,
        note: options.maxNoteChars === 5 ? "abc…" : options.maxNoteChars === Infinity ? note : note.slice(0,399) + "…" });
      expect(JSON.stringify([...world.rows.values()])).toContain(source.version);
    } finally { waits.close(); }
  });

  it.each(["describe", "checkParams"])("检查器 %s 抛错不暴露原文，零登记", async where => {
    const fail = (): never => { throw new Error("private installation error"); };
    const world = registryWorld({ describe: () => where === "describe" ? fail() : { readOnly: true, checkParams: fail }, check: fail });
    const waits = world.make();
    try {
      const result = waits.arm({ session: me, reason: "查询", arrangement: world.arrangement([world.external()]) }, world.at());
      await expect(result).rejects.toMatchObject({ code: "WAIT_CONDITION_INVALID" });
      await expect(result).rejects.not.toThrow("private installation error");
      expect([world.board, world.jobs, waits.list()]).toEqual([[], [], []]);
    } finally { waits.close(); }
  });

  it("场景配置随登记生效，参数只做一次准入，展示范围随等待在重启保留", async () => {
    const checker = checkerWorld();
    const describe = checker.checkers.describe;
    let calls = 0;
    const world = registryWorld({ ...checker.checkers, describe: (id, v) => { calls++; return describe(id, v); } });
    const waits = world.make();
    const request = { session: me, reason: "状态", arrangement: world.arrangement([world.external()]) };
    const external = { ...LIMITS.external, maxParamsChars: 4, maxNoteChars: 0, minFirstMs: 320, maxTimeoutMs: 20 };
    await expect(waits.arm(request, world.at(), { ...LIMITS, external })).rejects.toMatchObject({ code: "WAIT_CONDITION_INVALID" });
    expect(world.jobs).toEqual([]);
    calls = 0;
    const armed = await waits.arm(request, world.at(), { ...LIMITS, external: { ...external, maxParamsChars: Infinity } });
    expect(calls).toBe(1);
    expect(world.jobs.at(-1)?.dueAtMs).toBe(1320);
    waits.close();
    const restored = world.make();
    try {
      await restored.hydrate();
      checker.answers.push({ status: "satisfied", note: "large message" });
      await restored.runCheck({ wait: armed.wait.ref.id, generation: 2 });
      expect(restored.get(armed.wait.ref.id)?.observations[0]).toMatchObject({ status: "satisfied", note: "" });
    } finally { restored.close(); }
  });

  it("没有检查器口、没登记的检查器、版本不对、不是只读、参数不合、参数太长，各自被拒，板上不留一步", async () => {
    const cases: [ConditionCheckers | undefined, WaitCondition, string][] = [];
    const plain = checkerWorld();
    const base = registryWorld();
    cases.push([undefined, base.external(), "WAIT_CONDITION_INVALID"]);
    cases.push([plain.checkers, { kind: "external", check: { checker: { id: "nope", version: "1" }, params: { path: "x" } } }, "WAIT_CHECKER_UNKNOWN"]);
    cases.push([plain.checkers, { kind: "external", check: { checker: { id: "file", version: "2" }, params: { path: "x" } } }, "WAIT_CHECKER_UNKNOWN"]);
    cases.push([checkerWorld({ readOnly: false }).checkers, base.external(), "WAIT_CONDITION_INVALID"]);
    cases.push([plain.checkers, base.external({ nopath: true }), "WAIT_CONDITION_INVALID"]);
    cases.push([plain.checkers, base.external({ path: "x".repeat(5_000) }), "WAIT_CONDITION_INVALID"]);
    for (const [checkers, condition, code] of cases) {
      const world = registryWorld(checkers, { maxParamsChars: 4_000 });
      const waits = world.make();
      await expect(waits.arm({ session: me, reason: "等文件", arrangement: world.arrangement([condition]) }, world.at())).rejects.toMatchObject({ code });
      expect([world.board, waits.list(), world.jobs]).toEqual([[], [], []]);
      waits.close();
    }
  });
});

describe("检查的节奏：首查、退避、上限都由 App 夹住；一个等待一次只查一回", () => {
  it("首查在 firstMs 之后（低于下限按下限）；每次 pending 之后加倍，到 maxIntervalMs 为止；请求带位置、等待与代次、第几次", async () => {
    const checker = checkerWorld();
    const world = registryWorld(checker.checkers);
    const waits = world.make();
    const armed = await waits.arm({ session: me, reason: "等文件", arrangement: world.arrangement([world.external(undefined, { firstMs: 1, maxIntervalMs: 999_999, timeoutMs: 999_999, maxErrors: 99 })]) }, world.at());
    expect(world.jobs).toEqual([{ key: `${armed.wait.ref.id}.1.1`, dueAtMs: 1_100, wait: armed.wait.ref.id, generation: 1 }]);
    const due: number[] = [];
    for (let look = 1; look <= 5; look += 1) {
      world.tick(world.jobs.at(-1)!.dueAtMs - world.at());
      await waits.runCheck({ wait: armed.wait.ref.id, generation: 1 });
      due.push(world.jobs.at(-1)!.dueAtMs - world.at());
    }
    expect(due).toEqual([200, 400, 800, 1_000, 1_000]);
    expect(checker.asked.map((one) => one.attempt)).toEqual([1, 2, 3, 4, 5]);
    expect(checker.asked[0]).toMatchObject({ scope: { board: "p", node: "step", generation: 1 }, wait: { ref: armed.wait.ref, checkGeneration: 1 } });
    expect(waits.get(armed.wait.ref.id)?.state).toBe("waiting");
    waits.close();
  });

  it("一回还在路上时又到点：不另起一回", async () => {
    const checker = checkerWorld();
    checker.answers.push("hang");
    const world = registryWorld(checker.checkers);
    const waits = world.make();
    const armed = await waits.arm({ session: me, reason: "等文件", arrangement: world.arrangement([world.external()]) }, world.at());
    world.tick(100);
    const first = waits.runCheck({ wait: armed.wait.ref.id, generation: 1 });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await waits.runCheck({ wait: armed.wait.ref.id, generation: 1 });
    expect(checker.asked).toHaveLength(1);
    await first;
    waits.close();
  });
});

describe("四态：检查器说了算，出错是 unknown 并写明；被 App 拒绝或一连串 unknown 就停查交人", () => {
  const lookOnce = async (answers: (CheckerResult | "throw" | "hang")[], extra: Partial<WaitArrangement> = {}) => {
    const checker = checkerWorld();
    checker.answers.push(...answers);
    const world = registryWorld(checker.checkers);
    const waits = world.make();
    const armed = await waits.arm({ session: me, reason: "等文件", arrangement: world.arrangement([world.external()], extra) }, world.at());
    for (let i = 0; i < answers.length && waits.get(armed.wait.ref.id)?.state === "waiting"; i += 1) {
      world.tick(Math.max(0, world.jobs.at(-1)!.dueAtMs - world.at()));
      await waits.runCheck({ wait: armed.wait.ref.id, generation: 1 });
    }
    const wait = waits.get(armed.wait.ref.id)!;
    waits.close();
    return { wait, board: world.board };
  };

  it("satisfied → 等待满足；failed → 失败按 onFailure 走；pending → 还在等", async () => {
    expect((await lookOnce([{ status: "satisfied", factAtMs: 1_050, source: { ref: "ready", version: "7" } }])).wait).toMatchObject({ state: "satisfied",
      observations: [{ status: "satisfied", factAtMs: 1_050, source: { ref: "ready", version: "7" } }] });
    const failed = await lookOnce([{ status: "failed", note: "the build broke" }], { onFailure: "continue" });
    expect([failed.wait.state, failed.board.at(-1)]).toEqual(["failed", `settle ${failed.wait.ref.id} failed`]);
    expect((await lookOnce([{ status: "pending" }])).wait.state).toBe("waiting");
  });

  it.each([
    ["any", "satisfied", "satisfied"],
    ["all", "failed", "failed"],
    ["any", "refused", "needs-reconciliation"],
    ["all", "refused", "needs-reconciliation"],
  ] as const)("按时返回的 %s / %s 不被另一项悬挂拖到过期", async (mode, status, end) => {
    const checker = checkerWorld();
    checker.answers.push("hang", status === "refused" ? { status: "unknown", refused: { code: "NO_ACCESS" } } : { status });
    const world = registryWorld(checker.checkers, { maxTimeoutMs: 60_000 });
    const waits = world.make();
    try {
      const armed = await waits.arm({ session: me, reason: "实时", arrangement: world.arrangement(
        [world.external(), world.external({ path: "fast" })], { mode, deadlineMs: world.at() + 150 }) }, world.at());
      world.tick(100);
      const turn = waits.runCheck({ wait: armed.wait.ref.id, generation: 1 });
      await new Promise<void>(resolve => setImmediate(resolve));
      world.tick(100);
      await waits.check(world.at());
      await turn;
      expect(waits.get(armed.wait.ref.id)?.state).toBe(end);
      expect(checker.signals[0]?.aborted).toBe(true);
      expect(world.board.filter(one => one.startsWith("settle "))).toHaveLength(1);
    } finally { waits.close(); }
  });

  it.each(["refused", "failed", "pending"] as const)("外部 %s 后慢收件不占写队列，另一等待仍可取消", async status => {
    const checker = checkerWorld();
    checker.answers.push(status === "refused" ? { status: "unknown", refused: { code: "REVOKED" } } : { status });
    const gate = Promise.withResolvers<undefined>();
    let calls = 0;
    const world = registryWorld(checker.checkers, {}, async () => ++calls === 1 ? undefined : gate.promise);
    const waits = world.make();
    try {
      const { deadlineMs: _deadline, ...arrangement } = world.arrangement([
        world.external(), { kind: "envelope", envelope: mintRef("envelope", "msg") },
      ]);
      const first = await waits.arm({ session: me, reason: "混合", arrangement }, world.at());
      const other = await waits.arm({ session: me, reason: "独立", arrangement: world.arrangement([world.external()], {
        scope: { board: "p", node: "other", generation: 1 },
      }) }, world.at());
      world.tick(100);
      const running = waits.runCheck({ wait: first.wait.ref.id, generation: 1 });
      await new Promise<void>(resolve => setImmediate(resolve));
      const cancel = waits.cancel(other.wait.ref.id, world.at(), "stop");
      await new Promise<void>(resolve => setImmediate(resolve));
      const read = waits.get(first.wait.ref.id)?.state, cancelled = waits.get(other.wait.ref.id)?.state;
      const reads = calls;
      gate.resolve(undefined);
      await Promise.all([running, cancel]);
      expect([read, cancelled]).toEqual([
        status === "refused" ? "needs-reconciliation" : status === "failed" ? "failed" : "waiting", "cancelled",
      ]);
      if (status !== "pending") expect(reads).toBe(1);
    } finally { gate.resolve(undefined); waits.close(); }
  });

  it("收件阻塞时下次检查仍可复核授权并停止等待", async () => {
    const checker = checkerWorld();
    checker.answers.push({ status: "pending" }, { status: "unknown", refused: { code: "REVOKED" } });
    const gate = Promise.withResolvers<undefined>(), reading = Promise.withResolvers<void>();
    let calls = 0;
    const world = registryWorld(checker.checkers, {}, async () => {
      if (++calls === 1) return undefined;
      reading.resolve();
      return gate.promise;
    });
    const waits = world.make();
    try {
      const armed = await waits.arm({ session: me, reason: "计划", arrangement: world.arrangement([
        world.external(), { kind: "envelope", envelope: mintRef("envelope", "msg") },
      ]) }, world.at());
      const job = { wait: armed.wait.ref.id, generation: 1 };
      world.tick(100);
      const first = waits.runCheck(job);
      await reading.promise;
      world.tick(world.jobs.at(-1)!.dueAtMs - world.at());
      await waits.runCheck(job);
      const state = waits.get(job.wait)?.state;
      gate.resolve(undefined);
      await first;
      expect(checker.asked.map(call => call.attempt)).toEqual([1, 2]);
      expect(state).toBe("needs-reconciliation");
      expect(waits.get(job.wait)?.state).toBe(state);
    } finally { gate.resolve(undefined); waits.close(); }
  });

  it.each([false, true])("同轮已看到的拒绝先于普通满足，拒绝在前 %s", async first => {
    const refused: CheckerResult = { status: "unknown", refused: { code: "REVOKED" } };
    const yes: CheckerResult = { status: "satisfied" };
    const checker = checkerWorld();
    checker.answers.push(...(first ? [refused, yes] : [yes, refused]));
    const world = registryWorld(checker.checkers);
    const waits = world.make();
    try {
      const armed = await waits.arm({ session: me, reason: "等待", arrangement: world.arrangement([world.external(), world.external()], { mode: "any" }) }, world.at());
      world.tick(100);
      await waits.runCheck({ wait: armed.wait.ref.id, generation: 1 });
      expect(waits.get(armed.wait.ref.id)?.state).toBe("needs-reconciliation");
      expect(waits.get(armed.wait.ref.id)?.observations[first ? 0 : 1]?.checkerError?.code).toBe("REVOKED");
    } finally { waits.close(); }
  });

  it("保留完整拒绝码，不把外来异常正文或普通字段当作调度结果", async () => {
    const code = "SOURCE_WITHDRAWN_".repeat(6) + "A";
    const refusal = await lookOnce([{ status: "unknown", refused: { code } }]);
    expect(refusal.wait.observations[0]?.checkerError?.code).toBe(code);
    expect(JSON.stringify((await lookOnce(["throw"])).wait)).not.toContain("disk unreadable");
    expect((await lookOnce([{ status: "satisfied", thrown: "ordinary metadata" } as CheckerResult])).wait.state).toBe("satisfied");
  });

  it("抛错、超时、答非所问、明说 unknown 都是 unknown + checkerError；连着 maxErrors 次就停查、这一项算失败（只读，不进对账）", async () => {
    const { wait, board } = await lookOnce(["throw", "hang", { status: "maybe" } as never]);
    expect([wait.state, board.at(-1)]).toEqual(["failed", `settle ${wait.ref.id} failed`]);
    expect(wait.observations[0]).toMatchObject({ status: "failed", checkerError: { code: "CHECKER_INVALID" }, note: expect.stringContaining("no answer after 3 looks in a row") });
    expect(wait.checks?.progress[0]).toMatchObject({ errors: 3, stopped: { code: "CHECKER_TOO_MANY_UNKNOWNS" } });
    // any：一项查不出来不拖垮整组，另一项照样能让它满足。
    const checker = checkerWorld();
    checker.answers.push("throw", "throw", "throw");
    const world = registryWorld(checker.checkers);
    const waits = world.make();
    const armed = await waits.arm({ session: me, reason: "等文件", arrangement: world.arrangement([world.external(), world.external({ path: "/tmp/other" }, { firstMs: 999_999 })], { mode: "any" }) }, world.at());
    for (let i = 0; i < 3; i += 1) {
      world.tick(Math.max(0, world.jobs.at(-1)!.dueAtMs - world.at()));
      await waits.runCheck({ wait: armed.wait.ref.id, generation: 1 });
    }
    expect(waits.get(armed.wait.ref.id)).toMatchObject({ state: "waiting", observations: [{ status: "failed" }, { status: "pending" }] });
    waits.close();
    const one = await lookOnce(["throw", { status: "pending" }]);
    expect([one.wait.state, one.wait.checks?.progress[0]?.errors]).toEqual(["waiting", 0]);
    const timedOut = await lookOnce(["hang"]);
    expect(timedOut.wait.observations[0]).toMatchObject({ status: "unknown", checkerError: { code: "CHECKER_TIMEOUT" } });
  });

  it("到期时外部条件最后一眼还是 unknown：到期（expired），不进对账", async () => {
    const checker = checkerWorld();
    checker.answers.push("throw");
    const world = registryWorld(checker.checkers);
    const waits = world.make();
    const armed = await waits.arm({ session: me, reason: "等文件", arrangement: world.arrangement([world.external()], { deadlineMs: world.at() + 150 }) }, world.at());
    world.tick(100);
    await waits.runCheck({ wait: armed.wait.ref.id, generation: 1 });
    expect(waits.get(armed.wait.ref.id)?.observations[0]?.status).toBe("unknown");
    await waits.check(world.tick(100));
    expect([waits.get(armed.wait.ref.id)?.state, world.board.at(-1)]).toEqual(["expired", `settle ${armed.wait.ref.id} expired`]);
    waits.close();
  });

  it("App 复核不通过（refused）：unknown + 原样的码，停查，立刻要对账", async () => {
    const { wait } = await lookOnce([{ status: "pending", refused: { code: "GRANT_REVOKED" } }]);
    expect([wait.state, wait.observations[0]?.checkerError?.code, wait.checks?.progress[0]?.stopped?.code]).toEqual(["needs-reconciliation", "GRANT_REVOKED", "GRANT_REVOKED"]);
  });
});

describe("作废的结果：代次过了、等待已结束（在途的被中止）、步骤不再持有、过了截止", () => {
  it("每一种都不改观察；取消时在途的那一回收到中止", async () => {
    const checker = checkerWorld();
    const world = registryWorld(checker.checkers, { maxTimeoutMs: 60_000 });
    const waits = world.make();
    const armed = await waits.arm({ session: me, reason: "等文件", arrangement: world.arrangement([world.external()]) }, world.at());
    world.tick(100);
    // A job of another generation does nothing.
    await waits.runCheck({ wait: armed.wait.ref.id, generation: 9 });
    expect(checker.asked).toHaveLength(0);
    // Cancelled while a look is out: the look is aborted and its answer counts for nothing.
    checker.answers.push("hang");
    const out = waits.runCheck({ wait: armed.wait.ref.id, generation: 1 });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await waits.cancel(armed.wait.ref.id, world.at(), "enough");
    expect(checker.signals[0]?.aborted).toBe(true);
    expect(await Promise.race([out.then(() => "released"), new Promise(resolve => setImmediate(() => resolve("blocked")))])).toBe("released");
    expect(waits.get(armed.wait.ref.id)?.observations[0]?.status).toBe("pending");
    waits.close();

    // The step no longer holds the wait, or the deadline passed: the answer is dropped.
    for (const spoil of ["drop", "deadline"] as const) {
      const again = checkerWorld();
      again.answers.push({ status: "satisfied" });
      const w2 = registryWorld(again.checkers);
      const r2 = w2.make();
      const a2 = await r2.arm({ session: me, reason: "等文件", arrangement: w2.arrangement([w2.external()], { deadlineMs: w2.at() + 150 }) }, w2.at());
      if (spoil === "drop") { w2.tick(100); w2.drop(); } else w2.tick(200);
      await r2.runCheck({ wait: a2.wait.ref.id, generation: 1 });
      expect(again.asked).toHaveLength(0);
      expect([spoil, r2.get(a2.wait.ref.id)?.state, r2.get(a2.wait.ref.id)?.observations[0]?.status]).toEqual([spoil, "waiting", "pending"]);
      r2.close();
    }
  });
});

describe("重开：在途的一律作废（代次加一），还在等的只补一次当前检查", () => {
  it("读回之后代次 +1、当下就排一次；旧代次的作业来了什么都不做", async () => {
    const checker = checkerWorld();
    const world = registryWorld(checker.checkers);
    const first = world.make();
    const armed = await first.arm({ session: me, reason: "等文件", arrangement: world.arrangement([world.external()]) }, world.at());
    first.close();
    world.tick(5_000);
    const again = world.make();
    await again.hydrate();
    const back = again.get(armed.wait.ref.id)!;
    expect(back.checks?.generation).toBe(2);
    expect(world.jobs.at(-1)).toEqual({ key: `${armed.wait.ref.id}.2.1`, dueAtMs: world.at(), wait: armed.wait.ref.id, generation: 2 });
    await again.runCheck({ wait: armed.wait.ref.id, generation: 1 });
    expect(checker.asked).toHaveLength(0);
    checker.answers.push({ status: "satisfied" });
    await again.runCheck({ wait: armed.wait.ref.id, generation: 2 });
    expect([checker.asked.length, again.get(armed.wait.ref.id)?.state]).toEqual([1, "satisfied"]);
    again.close();
  });
});

// ── Runtime: the lane, the App's queue, and no model spent while it waits.

const says = (text: string) => [`data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`, "data: [DONE]\n"];
const calls = (id: string, name: string, args: unknown) => [
  `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"${id}","function":{"name":"${name}","arguments":${JSON.stringify(JSON.stringify(args))}}}]}}]}\n`,
  "data: [DONE]\n",
];
function countedHost(turnAt: (nth: number) => readonly string[] | undefined) {
  const inner = createMemoryHost({ network: { model: true }, files: { "a.ts": "a\n" } });
  const bodyOf = new Map<string, string>();
  const bodies: string[] = [];
  let next = 0;
  // This integration test uses real timers. Move the virtual Host clock by the same elapsed time.
  const started = performance.now();
  const host: PrologueHost = {
    ...inner,
    async readClock() {
      inner.clock.advance(Math.max(0, Math.floor(performance.now() - started) - inner.clock.read().monotonicMs));
      return inner.readClock();
    },
    async prepareModelNetwork(input) { const id = `c-${(next += 1)}`; bodyOf.set(id, new TextDecoder().decode(input.body)); return { id }; },
    async executeModelNetwork(exec) {
      const nth = bodies.length;
      bodies.push(bodyOf.get(exec.handle.id) ?? "");
      const frames = turnAt(nth);
      if (frames === undefined) throw createPrologueError("MODEL_NETWORK_FAILED", `no scripted turn ${String(nth)}`);
      for (const frame of frames) exec.onFrame(frame);
      return "completed";
    },
    async cancelModelNetwork() { return; },
  };
  return { host, bodies };
}
const terminal = (run: Run): Promise<ModelEvent> => new Promise((resolve) => {
  run.subscribe((event) => { if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event); });
});
async function until(what: () => boolean, label: string, ms = 5_000): Promise<void> {
  for (const deadline = Date.now() + ms; !what();) {
    if (Date.now() > deadline) throw new Error(`${label} never happened`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe("Runtime：检查走自己的一道，等的时候一次模型都不调；App 的队列不收 Runtime 的种类", () => {
  it("模型用 board-wait 等外部条件、让出；检查器几次 pending 期间模型请求增量为 0；满足后恰好一轮接续", async () => {
    const { host, bodies } = countedHost((nth) => [
      calls("t1", "board-wait", { on: [{ kind: "external", checker: "file@1", params: { path: "/build/ready" } }], reason: "构建产物出来" }),
      says("waiting for the build"),
      says("the build is ready; going on"),
    ][nth]);
    const looks: string[] = [];
    let ready = false;
    let runtime!: Runtime;
    runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" }, host, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
      config: { waits: { external: { minFirstMs: 20, maxIntervalMs: 40 } } },
      conditionCheckers: {
        describe: (id, version) => (id === "file" && version === "1" ? { readOnly: true, checkParams: () => undefined } : undefined),
        check: async () => { looks.push(ready ? "ready" : "not yet"); return ready ? { status: "satisfied" } : { status: "pending" }; },
      },
      collaborationHost: {
        admitDispatch: async () => ({ admit: true }),
        startContinuation: async ({ continuation, scope }) => {
          const target = await runtime.sessions.open(continuation.target.session);
          const next = await runtime.startAgentRun({ session: target!, rootRef: (await runtime.workspace.authorize({ path: "/project" })).ref, history: "session",
            collaboration: { board: scope.board, node: scope.node }, agent: { idempotencyKey: continuation.requestKey, mode: "build" },
            start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m",
              credentialRef: (await runtime.credentials.write({ label: "k2", secret: { plaintext: new TextEncoder().encode("sk-x") } })).ref, messages: [{ role: "user", text: "go on" }] } });
          return { run: next.run.ref };
        },
      },
    });
    try {
      const session = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [{ id: "root", title: "root", dependsOn: [], onFailure: "block-for-human", assignee: session.ref }] });
      const { run } = await runtime.startAgentRun({ session, rootRef: (await runtime.workspace.authorize({ path: "/project" })).ref, collaboration: { board: board.ref.id, node: "root" },
        start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m",
          credentialRef: (await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } })).ref, messages: [{ role: "user", text: "do the step" }] },
        agent: { idempotencyKey: "k-ext", mode: "build" } });
      expect((await terminal(run)).type).toBe("completed");
      const before = bodies.length;
      expect(before).toBe(2);
      await until(() => looks.length >= 3, "three looks");
      expect(bodies.length).toBe(before);
      // Real timers must still obey the backoff while the Host clock advances.
      const paced = looks.length;
      await new Promise((resolve) => setTimeout(resolve, 120));
      expect(looks.length - paced).toBeLessThanOrEqual(4);
      ready = true;
      const step = () => runtime.boards.get(board.ref).nodes.find((one) => one.id === "root")!;
      await until(() => step().continuation?.state === "started", "the continuation starting");
      await until(() => bodies.length === before + 1, "one continuation round");
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(bodies.length).toBe(before + 1);
      expect(bodies.at(-1)).toContain("the wait on your step is over");
      expect(runtime.ledgerFailures).toEqual([]);
      // The App's queue keeps to the App's kinds.
      await expect(runtime.queue.enqueue({ key: "mine", sessionRef: session.ref, work: { kind: "prologue:wait-check", payload: {} }, dueAtMs: Date.now() }))
        .rejects.toMatchObject({ code: "QUEUE_KIND_RESERVED" });
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("检查器说出参数形状：board-wait 照它写类型，登记时先按它核", () => {
  /** Two checkers that each say what they take, as an App lists them. */
  const shaped = (looked: string[]): ConditionCheckers => ({
    list: () => [{ id: "file", version: "1" }, { id: "job", version: "2" }],
    describe: (id, version) => id === "file" && version === "1"
      ? { readOnly: true, params: { type: "object", properties: { path: { type: "string" }, non_empty: { type: "boolean" } }, required: ["path"], additionalProperties: false },
        checkParams: () => { looked.push("file"); return undefined; } }
      : id === "job" && version === "2"
        ? { readOnly: true, params: { type: "object", properties: { status: { type: "array", items: { type: "string" } } }, required: ["status"], additionalProperties: false },
          checkParams: () => { looked.push("job"); return undefined; } }
        : undefined,
    check: async () => ({ status: "pending" }),
  });
  const open = (host: PrologueHost, conditionCheckers: ConditionCheckers) => createRuntime({
    app: { appId: "prologue.harness", appVersion: "0.1.0" }, host, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }], conditionCheckers,
    collaborationHost: { admitDispatch: async () => ({ admit: true }), startContinuation: async () => { throw new Error("nothing goes on in these cases"); } },
  });
  const step = async (runtime: Runtime) => {
    const session = await runtime.sessions.create();
    const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [{ id: "root", title: "root", dependsOn: [], onFailure: "block-for-human", assignee: session.ref }] });
    const { run } = await runtime.startAgentRun({ session, rootRef: (await runtime.workspace.authorize({ path: "/project" })).ref, collaboration: { board: board.ref.id, node: "root" },
      start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m",
        credentialRef: (await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } })).ref, messages: [{ role: "user", text: "do the step" }] },
      agent: { idempotencyKey: `k-${Math.random()}`, mode: "build" } });
    return terminal(run);
  };
  const paramsOf = (body: string) => (JSON.parse(body) as { tools: { function: { name: string; parameters: { properties: { on: { items: { properties: { params: Record<string, unknown> } } } } } } }[] })
    .tools.find((one) => one.function.name === "board-wait")?.function.parameters.properties.on.items.properties.params;

  it("board-wait 的 params 是各检查器的 schema，一项一个、标题写 id@version；都是对象时外层也写 object", async () => {
    const { host, bodies } = countedHost((nth) => [says("nothing to wait for")][nth]);
    const runtime = await open(host, shaped([]));
    try {
      expect((await step(runtime)).type).toBe("completed");
      const params = paramsOf(bodies[0]!);
      expect(params?.["type"]).toBe("object");
      expect((params?.["anyOf"] as { title: string }[]).map((one) => one.title)).toEqual(["file@1", "job@2"]);
      expect((params?.["anyOf"] as Array<{ properties?: Record<string, unknown> }>)[1]?.properties?.status).toEqual({
        type: "array",
        items: { type: "string" },
      });
    } finally {
      await runtime.shutdown();
    }
  });

  it("不合 schema 的参数在登记时就被拒、说出哪一项，检查器自己的规则不看，也不等；合了才轮到它", async () => {
    const looked: string[] = [];
    const { host, bodies } = countedHost((nth) => [
      calls("t1", "board-wait", { on: [{ kind: "external", checker: "job@2", params: { status: { item: "done" } } }], reason: "等作业" }),
      says("refused; stopping"),
    ][nth]);
    const runtime = await open(host, shaped(looked));
    try {
      expect((await step(runtime)).type).toBe("completed");
      expect(bodies[1]).toContain("does not take these parameters");
      expect(bodies[1]).toContain("$.status");
      expect(looked).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("没列出检查器的 App：params 和原来一样不带类型；schema 带模型子集之外的关键字也照样开得起 Runtime、原样交给 board-wait", async () => {
    const { host, bodies } = countedHost((nth) => [says("nothing to wait for")][nth]);
    const listed = shaped([]);
    const runtime = await open(host, { describe: listed.describe, check: listed.check });
    try {
      expect((await step(runtime)).type).toBe("completed");
      expect(paramsOf(bodies[0]!)).toEqual({ description: "external: what the checker should look at, in the shape that checker takes." });
    } finally {
      await runtime.shutdown();
    }
    const odd = shaped([]);
    const counted = countedHost((nth) => [says("nothing to wait for")][nth]);
    const lenient = await open(counted.host, { ...odd, describe: (id, version) => {
      const one = odd.describe(id, version);
      return one && { ...one, params: { type: "string", pattern: "^/" } };
    } });
    try {
      expect((await step(lenient)).type).toBe("completed");
      expect((paramsOf(counted.bodies[0]!)?.["anyOf"] as Array<Record<string, unknown>>)[0]).toMatchObject({ type: "string", pattern: "^/" });
    } finally {
      await lenient.shutdown();
    }
  });
});

describe("检查器参数和工具参数同一条白名单：闭合 schema 只留声明了的键", () => {
  it("闭合 schema 剥掉没声明的键再交给检查器；开放的照收", async () => {
    for (const [additionalProperties, expected] of [
      [undefined, { path: "/tmp/ready" }],
      [true, { path: "/tmp/ready", extra: 1 }],
    ] as const) {
      const checker = checkerWorld();
      const describe = checker.checkers.describe;
      const checkers: ConditionCheckers = { ...checker.checkers, describe: (id, version) => {
        const one = describe(id, version);
        return one && { ...one, params: { type: "object", properties: { path: { type: "string" } }, ...(additionalProperties === undefined ? {} : { additionalProperties }) } };
      } };
      const world = registryWorld(checkers);
      const waits = world.make();
      const armed = await waits.arm({ session: me, reason: "等文件", arrangement: world.arrangement([world.external({ path: "/tmp/ready", extra: 1 })]) }, world.at());
      world.tick(world.jobs.at(-1)!.dueAtMs - world.at());
      await waits.runCheck({ wait: armed.wait.ref.id, generation: 1 });
      expect(checker.asked[0]?.check.params).toEqual(expected);
      waits.close();
    }
  });
});
