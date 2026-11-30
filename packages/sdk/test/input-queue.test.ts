import { describe, expect, it } from "vitest";
import {
  createRuntime,
  isTerminalEventType,
  projectInputReceipts,
  type ModelEvent,
  type PrologueError,
  type PrologueHost,
  type Run,
  type Session,
  type SteerReceipt,
} from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

/**
 * 输入回执第二刀：会话级持久排队（[合同](../../../docs/slices/input-queue.md)）的公开入口证据，内存 Host。
 * 真实 Node Host、真实磁盘、强杀和子任务唤醒在 `input-queue-node.live.test.ts`。
 */

const APP = { appId: "prologue.input-queue", appVersion: "0.1.0" };

const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});

const HALF = 'data: {"choices":[{"index":0,"delta":{"content":"half reply"}}]}\n';

async function waitUntil(label: string, check: () => boolean, ms = 4_000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > ms) throw new Error(`timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function waitTerminal(run: Run, seen: ModelEvent[]): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (isTerminalEventType(event.type)) resolve(event);
    });
  });
}

/** 第 `at` 次生成流出半句话后挂住，直到被取消；其余照脚本走。 */
function hangGeneration(inner: PrologueHost, at: number): PrologueHost {
  let generation = 0;
  const waiters = new Map<string, () => void>();
  return {
    ...inner,
    async executeModelNetwork(input: Parameters<PrologueHost["executeModelNetwork"]>[0]) {
      const n = generation;
      generation += 1;
      if (n === at) {
        input.onFrame(HALF);
        await new Promise<void>((resolve) => { waiters.set(input.handle.id, resolve); });
        return "cancelled" as const;
      }
      return inner.executeModelNetwork(input);
    },
    async cancelModelNetwork(handle: { readonly id: string }) {
      waiters.get(handle.id)?.();
      waiters.delete(handle.id);
      return inner.cancelModelNetwork(handle);
    },
  } as PrologueHost;
}

async function boot(host: PrologueHost, config?: Parameters<typeof createRuntime>[0]["config"]) {
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    ...(config === undefined ? {} : { config }),
  });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const session = await runtime.sessions.create();
  let starts = 0;
  const start = async (
    text: string,
    options: { readonly history?: "session"; readonly queued?: "carry" | "leave" | readonly string[]; readonly on?: Session } = {},
  ) => {
    const seen: ModelEvent[] = [];
    starts += 1;
    const started = await runtime.startAgentRun({
      session: options.on ?? session,
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text }],
      },
      agent: { idempotencyKey: `queue-${String(starts)}`, mode: "plan" },
      ...(options.history === undefined ? {} : { history: options.history }),
      ...(options.queued === undefined ? {} : { queued: options.queued }),
    });
    return { seen, ended: waitTerminal(started.run, seen), ...started };
  };
  return { runtime, session, start };
}

const callIds = (events: readonly ModelEvent[]): string[] =>
  events.flatMap((event) => (event.type === "usage-recorded" ? [event.callId] : []));

/** 一次请求体里的消息正文。 */
const contentsOf = (body: string | undefined): string[] =>
  (JSON.parse(body ?? "{}") as { messages?: { content: unknown }[] }).messages?.map((one) => String(one.content)) ?? [];

/** 请求体里的历史运行时说明（`[historical runtime …]`）。 */
const runtimeFacts = (body: string | undefined): { kind: string; steerId?: string }[] =>
  contentsOf(body).filter((one) => one.startsWith("[historical runtime "))
    .map((one) => JSON.parse(one.slice(one.indexOf("\n") + 1)) as { kind: string; steerId?: string });

async function caughtAsync(act: () => Promise<unknown>): Promise<PrologueError | undefined> {
  try {
    await act();
    return undefined;
  } catch (error) {
    return error as PrologueError;
  }
}

/** 一跑：第一段说完，第二段挂住；中途收下两条补充（一条已进上下文、一条还在队里），然后停下。 */
async function leaveTwoUnread(start: Awaited<ReturnType<typeof boot>>["start"]) {
  const one = await start("go");
  let inContext: Promise<SteerReceipt> | undefined;
  one.run.subscribe((event) => {
    if (event.type === "text-delta" && event.text === "first") inContext = one.control.steer({ text: "use the new fixture" });
  });
  await waitUntil("the second generation to stream", () =>
    one.seen.some((event) => event.type === "text-delta" && event.text === "half reply"));
  const queued = await one.control.steer({ text: "also cover the signup route", key: "signup-1" });
  one.control.stop("cancelled");
  expect((await one.ended).type).toBe("cancelled");
  return { one, applied: await inContext!, queued };
}

describe("没读到的留在会话里", () => {
  it("一跑停下时没读到的两条进队列、编号不变、分得清进没进过上下文；读到的不进；默认下一跑不带，模型看不见原话", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const inner = createMemoryHost({ script: { turns: [says("first"), says("plain reply")] } }, probe);
    const { runtime, session, start } = await boot(hangGeneration(inner, 1));
    try {
      const { one, applied, queued } = await leaveTwoUnread(start);
      const view = await session.inputQueue();
      expect(view.carry).toBe("ask");
      expect(view.settled).toEqual([]);
      expect(view.queued.map((one) => [one.inputId, one.text, one.key, one.from])).toEqual([
        [applied.steerId, "use the new fixture", undefined, { run: one.run.ref.id, applied: true, endedBy: { state: "cancelled" } }],
        [queued.steerId, "also cover the signup route", "signup-1", { run: one.run.ref.id, applied: false, endedBy: { state: "cancelled" } }],
      ]);
      // 对话投影把它们如实交给 App，标着没读到。
      const user = (await session.conversation()).turns[0]?.user ?? [];
      expect(user.filter((message) => message.unread === true).map((message) => message.steerId)).toEqual([applied.steerId, queued.steerId]);

      // 历史可见不等于获准消费：续聊没说带，请求体里没有原话，只有两条不带正文的说明。
      const two = await start("what next?", { history: "session" });
      expect((await two.ended).type).toBe("completed");
      const body = probe.bodies!.at(-1);
      expect(body).not.toContain("use the new fixture");
      expect(body).not.toContain("also cover the signup route");
      expect(runtimeFacts(body).filter((fact) => fact.kind === "input-unread").map((fact) => fact.steerId))
        .toEqual([applied.steerId, queued.steerId]);
      expect(projectInputReceipts(two.seen)).toEqual([]);
      expect((await session.inputQueue()).queued.map((one) => one.inputId)).toEqual([applied.steerId, queued.steerId]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("读到的补充不进队列；带键的进键表，之后用同一个键排队回原来那一条", async () => {
    const host = createMemoryHost({ script: { turns: [says("first"), says("second")] } });
    const { runtime, session, start } = await boot(host);
    try {
      const one = await start("go");
      let read: Promise<SteerReceipt> | undefined;
      one.run.subscribe((event) => {
        if (event.type === "text-delta" && event.text === "first") read = one.control.steer({ text: "keep the tests", key: "k-read" });
      });
      expect((await one.ended).type).toBe("completed");
      const { steerId } = await read!;
      expect(projectInputReceipts(one.seen)[0]).toMatchObject({ steerId, state: "read" });
      expect((await session.inputQueue()).queued).toEqual([]);
      expect(await session.queueInput({ text: "keep the tests", key: "k-read" })).toEqual({ inputId: steerId, replayed: true });
      expect((await caughtAsync(() => session.queueInput({ text: "something else", key: "k-read" })))?.code).toBe("RUNTIME_IDEMPOTENCY_CONFLICT");
      expect((await session.inputQueue()).queued).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("获准才带", () => {
  it("说带：请求体里有原话、账上同编号标着带进来、第一段留下的回复读到；队列里成「已带走」；只带一次", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const inner = createMemoryHost({ script: { turns: [says("first"), says("on it"), says("third")] } }, probe);
    const { runtime, session, start } = await boot(hangGeneration(inner, 1));
    try {
      const { one, applied, queued } = await leaveTwoUnread(start);
      const two = await start("carry on", { history: "session", queued: "carry" });
      let withdrawn: PrologueError | undefined;
      two.run.subscribe((event) => {
        if (event.type !== "text-delta" || withdrawn !== undefined) return;
        // 带进来的开场即在上下文里：撤不回来。
        try {
          void two.control.withdrawSteer(applied.steerId);
        } catch (error) {
          withdrawn = error as PrologueError;
        }
      });
      expect((await two.ended).type).toBe("completed");
      expect(withdrawn?.code).toBe("AGENT_STEER_ALREADY_APPLIED");
      const body = probe.bodies!.at(-1);
      const contents = contentsOf(body);
      // 本轮任务在前，带进来的两条在后，人的原话原样（不是数据包裹）。
      expect(contents.indexOf("carry on")).toBeGreaterThanOrEqual(0);
      expect(contents.indexOf("use the new fixture")).toBeGreaterThan(contents.indexOf("carry on"));
      expect(contents.indexOf("also cover the signup route")).toBeGreaterThan(contents.indexOf("use the new fixture"));
      // 上一跑的历史里它们仍只是不带正文的说明：原话只出现一次。
      expect(contents.filter((one) => one.includes("use the new fixture"))).toHaveLength(1);

      const carried = two.seen.filter((event) => event.type === "prompt" && event.steerId !== undefined);
      expect(carried).toMatchObject([
        { steerId: applied.steerId, text: "use the new fixture", carried: { from: one.run.ref.id } },
        { steerId: queued.steerId, text: "also cover the signup route", key: "signup-1", carried: { from: one.run.ref.id } },
      ]);
      const call = callIds(two.seen)[0];
      expect(projectInputReceipts(two.seen).map((receipt) => [receipt.steerId, receipt.state, receipt.applied, receipt.readBy, receipt.carried]))
        .toEqual([
          [applied.steerId, "read", true, call, { from: one.run.ref.id }],
          [queued.steerId, "read", true, call, { from: one.run.ref.id }],
        ]);

      const view = await session.inputQueue();
      expect(view.queued).toEqual([]);
      expect(view.settled.map((one) => [one.inputId, one.outcome, one.run])).toEqual([
        [applied.steerId, "carried", two.run.ref.id],
        [queued.steerId, "carried", two.run.ref.id],
      ]);
      // 只带一次：再点名带它，这一次起不来、零出网。
      const before = probe.prepareCount ?? 0;
      expect((await caughtAsync(() => start("again", { queued: [applied.steerId] })))?.code).toBe("AGENT_START_INVALID");
      expect(probe.prepareCount ?? 0).toBe(before);

      // 被读到之后，它在后续历史里以原话出现，带着「带进来的」说明。
      const three = await start("and then?", { history: "session" });
      expect((await three.ended).type).toBe("completed");
      const third = probe.bodies!.at(-1);
      expect(contentsOf(third)).toContain("use the new fixture");
      // 只留短事实（种类与编号），不再每条附一段英文免责说明。
      expect(runtimeFacts(third).filter((fact) => fact.kind === "input-carried"))
        .toEqual([{ kind: "input-carried", steerId: applied.steerId }, { kind: "input-carried", steerId: queued.steerId }]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("带进来又没读到：结束时回到队列，编号不变、时刻是最初那一刻、`from` 指向这一跑", async () => {
    // 第一次生成就挂住：带进来的那条在上下文里，却没有一段被留下的回复。
    const inner = createMemoryHost({ script: { turns: [] } });
    const { runtime, session, start } = await boot(hangGeneration(inner, 0));
    try {
      const queued = await session.queueInput({ text: "write the changelog", source: "app" });
      const atMs = (await session.inputQueue()).queued[0]?.atMs;
      const one = await start("go", { queued: "carry" });
      await waitUntil("the second generation to stream", () =>
        one.seen.some((event) => event.type === "text-delta" && event.text === "half reply"));
      one.control.stop("cancelled");
      expect((await one.ended).type).toBe("cancelled");
      expect(projectInputReceipts(one.seen)).toMatchObject([
        { steerId: queued.inputId, source: "app", state: "unread", applied: true, carried: {}, endedBy: { state: "cancelled" } },
      ]);
      expect((await session.inputQueue()).queued).toEqual([{
        inputId: queued.inputId, text: "write the changelog", source: "app", atMs, acceptedAtMs: atMs,
        from: { run: one.run.ref.id, applied: true, endedBy: { state: "cancelled" } },
      }]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("点名带一部分、撤回一部分：撤回幂等，带走的撤不回、不认识的报不在队列；应用的话带进来以数据入模", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost({ script: { turns: [says("done")] } }, probe);
    const { runtime, session, start } = await boot(host);
    try {
      const submitted = { text: "first: rename the flag", key: "q-1" };
      const firstP = session.queueInput(submitted);
      submitted.text = "changed after submit";
      const first = await firstP;
      const second = await session.queueInput({ text: "second: drop the cache" });
      const third = await session.queueInput({ text: "board updated: step 2 done", source: "app" });
      await session.withdrawQueuedInput(second.inputId);
      await session.withdrawQueuedInput(second.inputId);

      const one = await start("go", { queued: [first.inputId, third.inputId] });
      expect((await one.ended).type).toBe("completed");
      const contents = contentsOf(probe.bodies![0]);
      expect(contents).toContain("first: rename the flag");
      expect(contents.join("\n")).not.toContain("changed after submit");
      expect(contents.join("\n")).not.toContain("second: drop the cache");
      expect(contents).not.toContain("board updated: step 2 done");
      expect(contents.some((one) => one.startsWith("[app note, not the person's words]")
        && one.includes(JSON.stringify({ text: "board updated: step 2 done" })))).toBe(true);

      const view = await session.inputQueue();
      expect(view.queued).toEqual([]);
      expect(view.settled.map((one) => [one.inputId, one.outcome])).toEqual([
        [second.inputId, "withdrawn"],
        [first.inputId, "carried"],
        [third.inputId, "carried"],
      ]);
      expect((await caughtAsync(() => session.withdrawQueuedInput(first.inputId)))?.code).toBe("SESSION_INPUT_NOT_QUEUED");
      expect((await caughtAsync(() => session.withdrawQueuedInput("input-nope")))?.code).toBe("SESSION_INPUT_NOT_QUEUED");
      // 键在带走之后照样去重。
      expect(await session.queueInput({ text: "first: rename the flag", key: "q-1" })).toEqual({ inputId: first.inputId, replayed: true });
    } finally {
      await runtime.shutdown();
    }
  });

  it("开跑途中被撤回的那一条不带、不进模型，开跑照常（不再 STORAGE_CONFLICT）；没撤回的照带", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost({ script: { turns: [says("done")] } }, probe);
    const { runtime, session, start } = await boot(host);
    try {
      const kept = await session.queueInput({ text: "KEPT-INPUT" });
      const pulled = await session.queueInput({ text: "PULLED-INPUT" });
      // The run has already read the queue when the prompt hook fires; the person withdraws one input right then.
      runtime.hooks.register({ id: "withdraw-mid-start", event: "prompt-submit", handler: async () => {
        await session.withdrawQueuedInput(pulled.inputId);
        return { kind: "allow" };
      } });
      const one = await start("go", { queued: [kept.inputId, pulled.inputId] });
      expect((await one.ended).type).toBe("completed");
      const contents = contentsOf(probe.bodies![0]).join("\n");
      expect(contents).toContain("KEPT-INPUT");
      expect(contents).not.toContain("PULLED-INPUT");
      // The run's own ledger carries only what it took; the withdrawn input is not reported as read.
      const receipts = projectInputReceipts(one.seen);
      expect(receipts.map((one) => one.steerId)).toEqual([kept.inputId]);
      expect(one.seen.some((event) => event.type === "steer-read" && event.steerIds.includes(pulled.inputId))).toBe(false);
      const view = await session.inputQueue();
      expect(view.queued).toEqual([]);
      expect(view.settled.map((row) => [row.inputId, row.outcome])).toEqual(expect.arrayContaining([
        [pulled.inputId, "withdrawn"],
        [kept.inputId, "carried"],
      ]));
    } finally {
      await runtime.shutdown();
    }
  });

  it("会话设成 auto：App 开的跑默认全带；设回 ask 就不带；App 明说 leave 盖过 auto", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost({ script: { turns: [says("a"), says("b"), says("c")] } }, probe);
    const { runtime, session, start } = await boot(host);
    try {
      await session.setQueuedInputCarry("auto");
      expect((await session.inputQueue()).carry).toBe("auto");
      await session.queueInput({ text: "AUTO-ONE" });
      const one = await start("go", { queued: "leave" });
      expect((await one.ended).type).toBe("completed");
      expect(probe.bodies![0]).not.toContain("AUTO-ONE");
      const two = await start("go again");
      expect((await two.ended).type).toBe("completed");
      expect(probe.bodies![1]).toContain("AUTO-ONE");

      await session.setQueuedInputCarry("ask");
      await session.queueInput({ text: "ASK-TWO" });
      const three = await start("third");
      expect((await three.ended).type).toBe("completed");
      expect(probe.bodies![2]).not.toContain("ASK-TWO");
      expect((await session.inputQueue()).queued.map((one) => one.text)).toEqual(["ASK-TWO"]);
      expect((await caughtAsync(() => session.setQueuedInputCarry("always" as never)))?.code).toBe("SESSION_INPUT_INVALID");
    } finally {
      await runtime.shutdown();
    }
  });

  it("RR-01 两跑抢同一条（同一实例、两个实例）：一跑带走，另一跑在开跑关口就被同一会话一轮的规矩拒（SESSION_RUN_ACTIVE）、零出网；模型只见一次", async () => {
    for (const across of [false, true]) {
      const probe: MemoryHostPrepareProbe = {};
      const host = createMemoryHost({ script: { turns: [says("won"), says("won")] } }, probe);
      const { runtime, session, start } = await boot(host);
      try {
        const { inputId } = await session.queueInput({ text: "ONLY-ONCE" });
        const other = across ? (await runtime.sessions.open(session.ref))! : session;
        const results = await Promise.allSettled([
          start("one", { queued: [inputId] }),
          start("two", { queued: [inputId], on: other }),
        ]);
        const won = results.filter((one) => one.status === "fulfilled");
        const lost = results.filter((one) => one.status === "rejected");
        expect(won).toHaveLength(1);
        expect(lost.map((one) => (one.reason as PrologueError).code)).toEqual(["SESSION_RUN_ACTIVE"]);
        await (won[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof start>>>).value.ended;
        expect(probe.bodies!.filter((body) => body.includes("ONLY-ONCE"))).toHaveLength(1);
        expect(probe.prepareCount).toBe(1);
        expect((await runtime.sessions.inspectRecovery(session.ref)).runs).toEqual([]);
      } finally {
        await runtime.shutdown();
      }
    }
  });
});

describe("身份与键", () => {
  it("排队同键同文回原来那条、同键异文冲突零变化；开跑后以已知的键作补充回原来那一条，不进这一跑的账", async () => {
    const host = createMemoryHost({ script: { turns: [says("first"), says("second")] } });
    const { runtime, session, start } = await boot(host);
    try {
      const queued = await session.queueInput({ text: "use pnpm", key: "pkg-1" });
      expect(queued.replayed).toBe(false);
      expect(queued.inputId).toMatch(/^input-/);
      expect(await session.queueInput({ text: "use pnpm", key: "pkg-1" })).toEqual({ inputId: queued.inputId, replayed: true });
      expect((await caughtAsync(() => session.queueInput({ text: "use npm", key: "pkg-1" })))?.code).toBe("RUNTIME_IDEMPOTENCY_CONFLICT");
      expect((await session.inputQueue()).queued).toHaveLength(1);

      const one = await start("go");
      let again: Promise<SteerReceipt> | undefined;
      let conflict: PrologueError | undefined;
      one.run.subscribe((event) => {
        if (event.type === "text-delta" && event.text === "first") {
          again = one.control.steer({ text: "use pnpm", key: "pkg-1" });
          try {
            void one.control.steer({ text: "use yarn", key: "pkg-1" });
          } catch (error) {
            conflict = error as PrologueError;
          }
        }
      });
      expect((await one.ended).type).toBe("completed");
      expect(await again).toEqual({ steerId: queued.inputId, replayed: true });
      expect(conflict?.code).toBe("RUNTIME_IDEMPOTENCY_CONFLICT");
      expect(one.seen.some((event) => event.type === "prompt" && event.steerId !== undefined)).toBe(false);
      // 它还排着，没被这一跑带走。
      expect((await session.inputQueue()).queued.map((one) => one.inputId)).toEqual([queued.inputId]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("补充落了账、回执丢了、一跑又结束了：App 用同一个键排队，回的是那条补充，队列里只有一条", async () => {
    const inner = createMemoryHost({ script: { turns: [says("first")] } });
    const { runtime, session, start } = await boot(hangGeneration(inner, 1));
    try {
      const { queued } = await leaveTwoUnread(start);
      expect(await session.queueInput({ text: "also cover the signup route", key: "signup-1" })).toEqual({ inputId: queued.steerId, replayed: true });
      expect((await session.inputQueue()).queued.filter((one) => one.key === "signup-1")).toHaveLength(1);
    } finally {
      await runtime.shutdown();
    }
  });

  it("收的时候和读回来时是同一条片段规则：收下的键和指向都读得回来，收不下的零变化、之后照常读写", async () => {
    const inner = createMemoryHost({ script: { turns: [says("first")] } });
    const { runtime, session } = await boot(inner);
    try {
      for (const bad of ["has space", "路径", "a/b", "", ".hidden"]) {
        expect((await caughtAsync(() => session.queueInput({ text: "x", key: bad })))?.code).toBe("SESSION_INPUT_INVALID");
        expect((await caughtAsync(() => session.queueInput({ text: "x", about: bad })))?.code).toBe("SESSION_INPUT_INVALID");
      }
      const accepted = await session.queueInput({ text: "keyed", key: "Signup.1~a_b-c", about: "about.2" });
      const read = await session.inputQueue();
      expect(read.queued.map((one) => [one.inputId, one.key, one.about])).toEqual([[accepted.inputId, "Signup.1~a_b-c", "about.2"]]);
      expect(await session.queueInput({ text: "keyed", key: "Signup.1~a_b-c", about: "about.2" })).toEqual({ inputId: accepted.inputId, replayed: true });
      await session.queueInput({ text: "later" });
      expect((await session.inputQueue()).queued).toHaveLength(2);
    } finally {
      await runtime.shutdown();
    }
  });

  it("交来的不合法零变化；App 直接交来的满了就拒，一跑留下的不受它挡", async () => {
    const inner = createMemoryHost({ script: { turns: [says("first")] } });
    const { runtime, session, start } = await boot(hangGeneration(inner, 1), { session: { maxQueuedInputs: 1 } });
    try {
      const codes = await Promise.all([
        caughtAsync(() => session.queueInput({ text: "  " })),
        caughtAsync(() => session.queueInput({ text: "x", key: "has space" })),
        caughtAsync(() => session.queueInput({ text: "x", about: "a/b" })),
        caughtAsync(() => session.queueInput({ text: "x", source: "robot" as never })),
      ]);
      expect(codes.map((one) => one?.code)).toEqual(Array(4).fill("SESSION_INPUT_INVALID"));
      expect((await session.inputQueue()).queued).toEqual([]);
      await session.queueInput({ text: "the only one" });
      expect((await caughtAsync(() => session.queueInput({ text: "one too many" })))?.code).toBe("SESSION_INPUT_QUEUE_FULL");
      const left = await leaveTwoUnread((text) => start(text, { queued: "leave" }));
      expect((await session.inputQueue()).queued.map((one) => one.inputId))
        .toEqual([expect.stringMatching(/^input-/), left.applied.steerId, left.queued.steerId]);
    } finally {
      await runtime.shutdown();
    }
  });
});
