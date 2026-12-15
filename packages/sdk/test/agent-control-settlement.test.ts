import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import {
  isTerminalEventType,
  type ModelEvent,
  type PrologueHost,
  type Run,
} from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});

const HALF = 'data: {"choices":[{"index":0,"delta":{"content":"this half should not be replayed"}}]}\n';
const TOOL_CALL = {
  frames: [
    'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}},{"index":1,"id":"c2","function":{"name":"read","arguments":"{\\"path\\":\\"b.ts\\"}"}}]}}]}\n',
    "data: [DONE]\n",
  ],
};

async function waitUntil(label: string, check: () => boolean, ms = 4_000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > ms) {
      throw new Error(`timed out waiting for ${label}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function waitTerminal(run: Run, seen: ModelEvent[]): Promise<ModelEvent> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (isTerminalEventType(event.type)) {
        resolve(event);
      }
    });
  });
}

function hangFirstGeneration(inner: PrologueHost, prefixFrames: readonly string[] = []) {
  let generation = 0;
  const waiters = new Map<string, () => void>();
  return {
    ...inner,
    async executeModelNetwork(input: Parameters<PrologueHost["executeModelNetwork"]>[0]) {
      const n = generation;
      generation += 1;
      if (n === 0) {
        for (const frame of prefixFrames) {
          input.onFrame(frame);
        }
        await new Promise<void>((resolve) => {
          waiters.set(input.handle.id, resolve);
        });
        return "cancelled" as const;
      }
      return inner.executeModelNetwork(input);
    },
    async cancelModelNetwork(handle: { readonly id: string }) {
      waiters.get(handle.id)?.();
      waiters.delete(handle.id);
      return inner.cancelModelNetwork(handle);
    },
  } as typeof inner;
}

async function boot(input: {
  readonly host: PrologueHost;
  readonly probe?: MemoryHostPrepareProbe;
  readonly runTool?: (call: {
    readonly registration: { readonly name: string };
  }) => Promise<string>;
}) {
  const runtime = await openForInspection({
    app: APP,
    host: input.host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "path", under: ["src"] } }],
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const session = await runtime.sessions.create();
  const seen: ModelEvent[] = [];
  const started = await runtime.startAgentRun({
    session,
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "go" }],
    },
    agent: { idempotencyKey: `settle-${Math.random()}`.replace(".", "-"), mode: "plan" },
    ...(input.runTool === undefined ? {} : { runTool: input.runTool }),
  });
  const ended = waitTerminal(started.run, seen);
  return { runtime, cred, grant, session, seen, ended, probe: input.probe, ...started };
}

describe("打断：同 Run 继续，取消优先", () => {
  it("正文发布时连发两条补充不会被 completed 遗落，下一请求及持久历史均按序保留", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const inner = createMemoryHost({ script: { turns: [says("first response"), says("after both instructions")] } }, probe);
    const { runtime, session, run, control, seen, ended } = await boot({ host: inner, probe });
    const receipts: Promise<unknown>[] = [];
    run.subscribe(event => {
      if (event.type === "text-delta" && event.text === "first response") {
        receipts.push(control.steer({ text: "first: read current files" }), control.steer({ text: "second: leave tests unchanged" }));
      }
    });
    try {
      expect((await ended).type).toBe("completed");
      await Promise.all(receipts);
      expect(receipts).toHaveLength(2);
      expect(probe.bodies).toHaveLength(2);
      const messages = JSON.parse(probe.bodies![1]!).messages as Array<{ role: string; content: string }>;
      const texts = messages.map(message => message.content);
      expect(texts.indexOf("first response")).toBeLessThan(texts.indexOf("first: read current files"));
      expect(texts.indexOf("first: read current files")).toBeLessThan(texts.indexOf("second: leave tests unchanged"));
      // 编号由 Runtime 铸（跨 Run 不重复），按收下的顺序放进上下文。
      const ids = (await Promise.all(receipts) as { steerId: string }[]).map(receipt => receipt.steerId);
      expect(new Set(ids).size).toBe(2);
      expect(seen.filter(event => event.type === "steer-applied")).toEqual([
        { type: "steer-applied", steerId: ids[0] }, { type: "steer-applied", steerId: ids[1] },
      ]);
      const replay = await session.replay(run.ref);
      expect(replay).toEqual(seen);
      const conversation = await session.conversation();
      expect(conversation.turns[0]?.user.map(message => message.text)).toEqual(["go", "first: read current files", "second: leave tests unchanged"]);
      expect(() => control.steer({ text: "too late" })).toThrow();
    } finally { await runtime.shutdown(); }
  });

  it("持久提交挂起时不确认收到，停止后已保存原话仍在而不能伪称已应用", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const inner = createMemoryHost({ script: { frames: [], hang: true } }, probe);
    const { runtime, session, run, control, seen, ended } = await boot({ host: inner, probe });
    await waitUntil("provider active", () => (probe.prepareCount ?? 0) > 0);
    const gate = Promise.withResolvers<void>();
    const entered = Promise.withResolvers<void>();
    const commit = inner.storage.commit.bind(inner.storage);
    inner.storage.commit = async input => {
      if (input.kind.endsWith("~run-blocks")) { entered.resolve(); await gate.promise; }
      return commit(input);
    };
    let accepted = false;
    const receipt = control.steer({ text: "keep this saved instruction" }).then(() => { accepted = true; });
    try {
      await entered.promise;
      expect(accepted).toBe(false);
      expect(seen.some(event => event.type === "prompt" && event.steerId !== undefined)).toBe(false);
      gate.resolve();
      await receipt;
      expect((await session.readRunProgress(run.ref)).some(event => event.type === "prompt" && event.text === "keep this saved instruction")).toBe(true);
      control.stop("stopped");
      await ended;
      expect((await session.replay(run.ref)).some(event => event.type === "prompt" && event.text === "keep this saved instruction")).toBe(true);
      expect(seen.some(event => event.type === "steer-applied")).toBe(false);
    } finally { gate.resolve(); await runtime.shutdown(); }
  });

  it("补充原话保存失败则回执拒绝并停止，不调用后续模型或假称收到", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const inner = createMemoryHost({ script: { frames: [], hang: true } }, probe);
    const { runtime, control, seen, ended } = await boot({ host: inner, probe });
    await waitUntil("provider active", () => (probe.prepareCount ?? 0) > 0);
    const commit = inner.storage.commit.bind(inner.storage);
    inner.storage.commit = async input => {
      if (input.kind.endsWith("~run-blocks")) throw new Error("disk full");
      return commit(input);
    };
    try {
      await expect(control.steer({ text: "unsaved instruction" })).rejects.toMatchObject({ code: "SESSION_LEDGER_COMMIT_FAILED" });
      expect(await ended).toMatchObject({ type: "failed", error: { code: "SESSION_LEDGER_COMMIT_FAILED" } });
      expect(probe.prepareCount).toBe(1);
      expect(seen.some(event => event.type === "steer-applied")).toBe(false);
      expect(seen.some(event => event.type === "completed")).toBe(false);
    } finally { await runtime.shutdown(); }
  });

  it("静默流上打断不等下一帧，纠正进下一次请求，半句不回放", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const inner = createMemoryHost(
      { script: { turns: [says("after steer")] }, files: { "a.ts": "export const a = 1;\n" } },
      probe,
    );
    const { runtime, run, control, seen, ended, probe: held } = await boot({
      host: hangFirstGeneration(inner, [HALF]),
      probe,
    });
    await waitUntil("first generation prepared", () => (held?.prepareCount ?? 0) >= 1);
    const runId = run.ref.id;
    control.steer({ text: "go the other way", interrupt: true });
    const terminal = await ended;
    expect(terminal.type).toBe("completed");
    expect(run.ref.id).toBe(runId);
    expect(run.state).toBe("completed");
    expect(control.state).toBe("completed");
    const bodies = held?.bodies ?? [];
    expect(bodies.length).toBeGreaterThan(1);
    expect(bodies[0] ?? "").toContain("go");
    expect(bodies.slice(1).join("\n")).toContain("go the other way");
    expect(bodies.slice(1).join("\n")).not.toContain("this half should not be replayed");
    expect(seen.some((one) => one.type === "cancelled")).toBe(false);
    await runtime.shutdown();
  }, 20_000);

  it("Run.cancel 优先于打断：一次终态，零后续请求", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const inner = createMemoryHost(
      { script: { turns: [says("should not run")] }, files: { "a.ts": "export const a = 1;\n" } },
      probe,
    );
    const { runtime, run, control, ended, probe: held } = await boot({
      host: hangFirstGeneration(inner),
      probe,
    });
    await waitUntil("hanging generation", () => (held?.prepareCount ?? 0) >= 1);
    const prepared = held?.prepareCount ?? 0;
    control.steer({ text: "redirect", interrupt: true });
    await run.cancel();
    const terminal = await ended;
    expect(terminal.type).toBe("cancelled");
    expect(run.state).toBe("cancelled");
    expect(control.state === "cancelled" || control.state === "stopped").toBe(true);
    expect(held?.prepareCount).toBe(prepared);
    await runtime.shutdown();
  }, 20_000);

  it("打断后不执行当轮未提交的工具，半截不回放", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const inner = createMemoryHost(
      { script: { turns: [says("done")] }, files: { "a.ts": "export const a = 1;\n" } },
      probe,
    );
    let calls = 0;
    const { runtime, run, control, seen, ended, probe: held } = await boot({
      host: hangFirstGeneration(inner, TOOL_CALL.frames),
      probe,
      runTool: async () => {
        calls += 1;
        return "should not run";
      },
    });
    await waitUntil("tool frames hanging", () => (held?.prepareCount ?? 0) >= 1);
    control.steer({ text: "stop that tool", interrupt: true });
    const terminal = await ended;
    expect(terminal.type).toBe("completed");
    /*
     * 这条调用是只读的，流里一收完整就提前开跑了（见 loop.md「流式边收边跑」）：
     * 它可能在打断落地之前已经跑过一次，**但结果丢弃**——账上是占位，不是回执，
     * 半截正文和那次读都不回灌给模型。改世界的工具不会提前跑，这里也没有。
     */
    expect(calls).toBeLessThanOrEqual(1);
    expect(seen.some((one) => one.type === "tool-result" && one.outcome === "returned")).toBe(false);
    // Host 本身返回 cancelled，尚未收尾的第二条仍是草稿。
    expect(seen.filter(e => e.type === "tool-call").map(e => e.call.id)).toEqual(["c1"]);
    expect(seen.filter(e => e.type === "tool-result")).toMatchObject([{ callId: "c1", errorCode: "TOOL_INTERRUPTED" }]);
    expect(seen).toContainEqual(expect.objectContaining({ type: "tool-generation", callId: "c2", phase: "discarded" }));
    expect((held?.bodies ?? []).slice(1).join("\n")).not.toContain("should not run");
    expect((held?.bodies ?? []).slice(1).join("\n")).not.toContain("this half should not be replayed");
    expect(run.state).toBe("completed");
    await runtime.shutdown();
  }, 20_000);
});

describe("未知副作用：读抛这个码照普通失败；写的未知让同 Session 续跑时写停住", () => {
  it("读抛 EFFECT_RECONCILE_REQUIRED 不算未知副作用：照普通失败交回模型、原码照给，这一跑照常跑完、不进对账（R4-06，底线 #3；写的未知止步见 node 版）", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const names: string[] = [];
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost(
        { script: { turns: [TOOL_CALL, says("both reads failed")] }, files: { "a.ts": "1\n" } },
        probe,
      ),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const seen: ModelEvent[] = [];
    const { run, control } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "read both" }],
      },
      agent: { idempotencyKey: `unk-${Math.random()}`.replace(".", "-"), mode: "plan" },
      runTool: async ({ registration }) => {
        names.push(registration.name);
        const error = new Error("receipt lost") as Error & { code: string };
        error.code = "EFFECT_RECONCILE_REQUIRED";
        throw error;
      },
    });
    const terminal = await waitTerminal(run, seen);
    expect(terminal.type).toBe("completed");
    expect(control.state).not.toBe("reconcile-required");
    // 两条读都跑了，各自回失败、带原码；模型拿到结果后被再问了一次。
    expect(names).toEqual(["read", "read"]);
    expect(
      seen.filter((one) => one.type === "tool-result").map((one) => (one as Extract<ModelEvent, { type: "tool-result" }>).errorCode),
    ).toEqual(["EFFECT_RECONCILE_REQUIRED", "EFFECT_RECONCILE_REQUIRED"]);
    expect(seen.some((one) => one.type === "tool-result" && one.errorCode === "TOOL_INTERRUPTED")).toBe(false);
    expect(probe.prepareCount).toBe(2);
    expect(runtime.effects.openEffects()).toEqual([]);
    await runtime.shutdown();
  }, 20_000);

  it("同 Session 新 Run 在未对账时照常起跑（传不传 history 都一样）：读和回答照常，写停住、执行器零调用；对账后照常写", async () => {
    const call = (id: string, name: string, args: object) => ({
      frames: [
        `data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }] } }] })}\n`,
        "data: [DONE]\n",
      ],
    });
    const write = (id: string) => call(id, "write", { path: "src/a.ts", text: "2\n" });
    const runtime = await openForInspection({
      app: APP,
      host: createMemoryHost({
        files: { "src/a.ts": "1\n" },
        script: { turns: [
          // Blocked session, no history: reads, tries to write, answers.
          call("r1", "read", { path: "src/a.ts" }), write("w1"), says("uncertain, not writing"),
          // Blocked session, with history: tries to write, answers.
          write("w2"), says("still uncertain"),
          // Another session tree writes freely.
          write("w3"), says("other wrote"),
          // After reconcile the blocked session writes again.
          write("w4"), says("wrote"),
        ] },
      }),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }, { source: "user", effect: "allow", match: { what: "path", under: ["src"] } }],
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const blocked = await runtime.sessions.create();
    const other = await runtime.sessions.create();
    const now = await runtime.readClock();
    const effect = await effectOwner(runtime).prepare(
      {
        kind: "local_write",
        subject: { what: "path", segments: ["src", "a.ts"] },
        summary: "write a.ts",
        inputFingerprint: "fp-session-preflight",
        origin: { session: blocked.ref.id },
      },
      now,
    );
    try {
      await effectOwner(runtime).dispatch(effect.ref, {
        recheck: () => true,
        run: async () => {
          const error = new Error("maybe wrote") as Error & { code: string };
          error.code = "EFFECT_RECONCILE_REQUIRED";
          throw error;
        },
      });
    } catch {
      // 未知结果是预期。
    }
    expect(runtime.effects.get(effect.ref)?.state).toBe("reconcile-required");

    const executed: string[] = [];
    const runOn = async (session: typeof blocked, key: string, history?: "session") => {
      const seen: ModelEvent[] = [];
      const { run } = await runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "what happened?" }],
        },
        agent: { idempotencyKey: key, mode: "build" },
        ...(history === undefined ? {} : { history }),
        runTool: async ({ registration }) => {
          executed.push(registration.name);
          return "ok";
        },
      });
      const terminal = await waitTerminal(run, seen);
      const result = (id: string) => seen.find((one): one is Extract<ModelEvent, { type: "tool-result" }> => one.type === "tool-result" && one.callId === id);
      return { terminal, result };
    };

    const first = await runOn(blocked, "pf-new");
    expect(first.terminal.type).toBe("completed");
    expect(first.result("r1")).toMatchObject({ outcome: "returned" });
    expect(first.result("w1")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
    const withHistory = await runOn(blocked, "pf-hist", "session");
    expect(withHistory.terminal.type).toBe("completed");
    expect(withHistory.result("w2")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
    // 停住的写一次都没进执行器；那一笔未知的写也没被重做。
    expect(executed).toEqual(["read"]);
    expect(runtime.effects.get(effect.ref)?.state).toBe("reconcile-required");

    const elsewhere = await runOn(other, "pf-other", "session");
    expect(elsewhere.result("w3")).toMatchObject({ outcome: "returned" });
    expect(executed).toEqual(["read", "write"]);

    await runtime.effects.reconcile(effect.ref, {
      kind: "known-not-happened",
      why: "the file still holds the old bytes",
    });
    const resumed = await runOn(blocked, "pf-resume", "session");
    expect(resumed.terminal.type).toBe("completed");
    expect(resumed.result("w4")).toMatchObject({ outcome: "returned" });
    expect(executed).toEqual(["read", "write", "write"]);
    await runtime.shutdown();
  }, 20_000);
});
