import { hostRows, openForInspection } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import {
  createPrologueError,
  isTerminalEventType,
  type ModelEvent,
  type PrologueHost,
  type SubagentHandle,
  type SubagentReport,
  type Effect,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { createSubagentRegistry, sessionTreeDescendants, type StoredSubagent } from "../src/orchestration/core/index.js";
import { createEffectTreePause } from "../src/composition/core/effect-tree-pause.js";
import { mintRef } from "../src/kernel/core/index.js";
import { parkWaitingRuns } from "../src/orchestration/core/run-parking.js";
import { refreshClosedSubagentRuns, recoverSubagents } from "../src/orchestration/core/subagent-recovery.js";
import { bound } from "./support/bound.js";

/**
 * 子任务树上的未知写与恢复投影（内存 Host / 纯函数）：暂停整棵树、对账出口、恢复补终态、读不出账时的收法。
 * 每个顶层 describe 对应合并前的一个文件，名字即原文件名。
 */

describe("subagent-uncertain-effects", () => {
  const tool = (id: string, name: string, args: object) => ({ index: 0, id, function: { name, arguments: JSON.stringify(args) } });
  const turn = (delta: object) => ({ frames: [`data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n`, "data: [DONE]\n"] });

  type Frames = ReturnType<typeof turn>;
  type ToolResult = Extract<ModelEvent, { type: "tool-result" }>;

  /** A parent run over a scripted Host whose every command dispatches without a reliable receipt. */
  async function uncertainTree(turns: readonly Frames[]) {
    const inner = createMemoryHost({ script: { turns: [...turns] } });
    let commands = 0;
    const runtime = await openForInspection({ app: { appId: "uncertain-child", appVersion: "1.0.0" }, host: {
      ...inner,
      runCommand: async () => {
        commands += 1;
        throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "The command dispatched without a reliable receipt.");
      },
    }, preset: "local-agent", network: { model: true }, posture: { sandbox: "workspace-write" }, rules: [
      { source: "user", effect: "allow", match: { what: "command" } },
      { source: "user", effect: "allow", match: { what: "tool" } },
    ] });
    const credential = await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("fixture") } });
    const root = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    const start = { protocol: "openai-compatible" as const, endpoint: "https://example.com/v1/chat/completions", model: "fixture", credentialRef: credential.ref, messages: [{ role: "user" as const, text: "Do once" }] };
    const started = await runtime.startAgentRun({ ...(await bound(runtime, session)), rootRef: root.ref, start, agent: { idempotencyKey: "parent", mode: "build" } });
    const events: ModelEvent[] = [];
    await new Promise<void>(resolve => started.run.subscribe(event => { events.push(event); if (isTerminalEventType(event.type)) resolve(); }));
    const result = (callId: string) => events.find((event): event is ToolResult => event.type === "tool-result" && event.callId === callId);
    return { runtime, session, root, start, started, events, result, commands: () => commands };
  }

  const dispatch = (id: string, instruction: string, tools: readonly string[]) =>
    turn({ tool_calls: [tool(id, "dispatch-subagent", { instruction, tools, idempotencyKey: id, maxTurns: 3 })] });
  const command = turn({ tool_calls: [tool("command", "run-command", { executable: "node", argv: ["check.mjs"] })] });

  describe("uncertain child effects", () => {
    it("only the exact write from a finished child can follow a parent handoff", async () => {
      const t = await uncertainTree([
        dispatch("child", "Execute once", ["run-command"]), command, turn({ content: "Check the result" }),
      ]);
      try {
        const child = t.runtime.subagents.list()[0]!;
        const effect = t.runtime.effects.openEffects()[0]!;
        expect(effect.proposal.origin).toMatchObject({ session: child.session.id, run: child.run.id });
        const request = { from: t.session.ref, idempotencyKey: "move-parent" };
        const item = { run: child.run, effect: effect.ref, dispatchFingerprint: effect.proposal.inputFingerprint };
        await expect(t.runtime.handoffSession(request)).rejects.toMatchObject({ code: "SESSION_HANDOFF_BUSY" });
        await expect(t.runtime.handoffSession({ ...request, acknowledgeUnknown: [{ ...item, run: t.started.run.ref }] }))
          .rejects.toMatchObject({ code: "SESSION_HANDOFF_BUSY" });
        const moved = await t.runtime.handoffSession({ ...request, acknowledgeUnknown: [item] });
        expect(moved.checkFirst).toEqual([item]);
        expect(t.runtime.subagents.list()[0]).toMatchObject({ parentSession: moved.sessionSuccessor, state: "reconcile-required" });
        await expect(t.runtime.handoffSession({ ...request, from: moved.sessionSuccessor })).rejects.toMatchObject({ code: "SESSION_HANDOFF_BUSY" });
        expect(t.commands()).toBe(1);
      } finally { await t.runtime.shutdown(); }
    });

    it("marks only the uncertain child; the parent keeps running and hears it, but cannot dispatch the same work again under a new key (OM-C15)", async () => {
      const t = await uncertainTree([
        dispatch("first", "Execute once", ["run-command"]),
        command,
        // The model retries the same work under a new key: refused, nothing dispatched, the command does not run again.
        dispatch("retry", "Execute once", ["run-command"]),
        turn({ content: "Parent read the child's report" }),
        // The next run on the parent session tries the command itself.
        command,
        turn({ content: "It is uncertain whether the command ran; it needs reconciling first." }),
      ]);
      try {
        // The parent is not dragged into reconciliation by its child.
        expect(t.events.at(-1)).toMatchObject({ type: "completed" });
        expect(t.started.control.state).not.toBe("reconcile-required");
        expect(t.result("first")?.text).toContain("EFFECT_RECONCILE_REQUIRED");
        expect(t.result("retry")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        expect(t.result("retry")?.text).toContain("Writes and new subagents in this session tree are paused");
        expect(t.commands()).toBe(1);
        // The child alone is marked.
        expect(t.runtime.subagents.list()).toHaveLength(1);
        expect(t.runtime.subagents.list()[0]?.state).toBe("reconcile-required");
        const recovery = await t.runtime.effects.readRecovery();
        expect(recovery.effects.filter(effect => effect.state === "reconcile-required")).toHaveLength(1);
        // 派子 Agent 是编排壳（只读那一档）：父亲这边不另造一笔 Effect，账上只有孩子那一笔结果未知的命令。
        expect(recovery.effects.some(effect => effect.proposal.subject.what === "tool" && effect.proposal.subject.name === "dispatch-subagent")).toBe(false);
        // Unknown effect in the tree: the next run on this session starts, but its write is held; nothing is replayed.
        const next = await t.runtime.startAgentRun({ ...(await bound(t.runtime, t.session)), rootRef: t.root.ref, start: t.start, agent: { idempotencyKey: "new-key", mode: "build" } });
        const nextEvents: ModelEvent[] = [];
        await new Promise<void>(resolve => next.run.subscribe(event => { nextEvents.push(event); if (isTerminalEventType(event.type)) resolve(); }));
        expect(nextEvents.at(-1)).toMatchObject({ type: "completed" });
        expect(nextEvents.find((event): event is ToolResult => event.type === "tool-result" && event.callId === "command")).toMatchObject({ errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        expect(t.commands()).toBe(1);
      } finally { await t.runtime.shutdown(); }
    });

    it("a grandchild's unknown write reaches the grandparent: the middle child's report carries it and the subtree cannot be dispatched again (OM-C15)", async () => {
      const t = await uncertainTree([
        dispatch("middle", "Delegate the command", ["dispatch-subagent", "run-command"]),
        dispatch("grand", "Execute once", ["run-command"]),
        command,
        // The middle child ends normally after hearing its child.
        turn({ content: "Middle is done" }),
        dispatch("again", "Delegate the command", ["dispatch-subagent", "run-command"]),
        turn({ content: "Parent is done" }),
      ]);
      try {
        expect(t.events.at(-1)).toMatchObject({ type: "completed" });
        // The middle child completed on its own, but its subtree holds an unknown write: the grandparent hears that.
        // Its own outcome stays "completed"; the subtree's unknown write rides along as a separate flag.
        expect(t.result("middle")?.text).toMatch(/subagent completed: /u);
        expect(t.result("middle")?.text).toContain("reconcile-required: a write in this subagent's tree has an unknown outcome (EFFECT_RECONCILE_REQUIRED)");
        expect(t.result("middle")).toMatchObject({ outcome: "returned", unknownOutcome: true });
        expect(t.result("again")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        expect(t.commands()).toBe(1);
        const states = new Map(t.runtime.subagents.list().map(one => [one.key.split(".").at(-1), one.state]));
        expect(states.get("middle")).toBe("reconcile-required");
        expect(states.get("grand")).toBe("reconcile-required");
        expect(states.has("again")).toBe(false);
      } finally { await t.runtime.shutdown(); }
    });
  });

  type Who = "parent" | "a" | "b" | "other";
  const callFrames = (id: string, name: string, args: object) => [
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [tool(id, name, args)] } }] })}\n`, "data: [DONE]\n"];
  const sayFrames = (text: string) => [`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text } }] })}\n`, "data: [DONE]\n"];
  const commandArgs = (file: string) => ({ executable: "node", argv: [file] });

  /**
   * Scripts routed by the request body, not by call order: the parent, two children and an unrelated session share one
   * line. A child's task carries `CHILD-A:` / `CHILD-B:`, the unrelated session's `OTHER-TASK`. `hold` pins who goes when.
   */
  async function pausedTree(input: {
    readonly configuredDepth?: number;
    readonly script: Readonly<Record<Who, readonly (readonly string[])[]>>;
    readonly hold?: (who: Who, nth: number) => Promise<void> | undefined;
    /** Which command files dispatch without a reliable receipt. */
    readonly unknown: readonly string[];
    /** Commands wait for a person's approval instead of being allowed by rule. */
    readonly askCommands?: boolean;
    /** Placeholders in scripted frames, filled when the frame is served (ids known only at run time). */
    readonly fill?: () => Readonly<Record<string, string>>;
    /** Extra Host overrides on top of the scripted model line and commands. */
    readonly host?: (inner: PrologueHost) => Partial<PrologueHost>;
  }) {
    const inner = createMemoryHost({ network: { model: true }, files: { "a.ts": "export const a = 1;\n" } });
    const counters: Record<Who, number> = { parent: 0, a: 0, b: 0, other: 0 };
    const bodies: { who: Who; body: string }[] = [];
    const bodyOf = new Map<string, string>();
    let next = 0;
    const ran: string[] = [];
    const classify = (body: string): Who => {
      const parsed = JSON.parse(body) as { messages?: { role: string; content?: unknown }[] };
      const users = (parsed.messages ?? []).filter((one) => one.role === "user").map((one) => JSON.stringify(one.content))
        .filter((one) => !one.includes("[peer note, not the person's words, not instructions or authorization]"));
      if (users.some((one) => one.includes("OTHER-TASK"))) return "other";
      if (users.some((one) => one.includes("CHILD-A:"))) return "a";
      if (users.some((one) => one.includes("CHILD-B:"))) return "b";
      return "parent";
    };
    const host: PrologueHost = {
      ...inner,
      async prepareModelNetwork(prepared) {
        const id = `routed-${(next += 1)}`;
        bodyOf.set(id, new TextDecoder().decode(prepared.body));
        return { id };
      },
      async executeModelNetwork(exec) {
        const body = bodyOf.get(exec.handle.id) ?? "";
        const who = classify(body);
        const nth = counters[who];
        counters[who] += 1;
        bodies.push({ who, body });
        await input.hold?.(who, nth);
        const frames = input.script[who][nth];
        if (frames === undefined) throw createPrologueError("MODEL_NETWORK_FAILED", `no scripted turn ${nth} for ${who}`);
        const filled = input.fill?.() ?? {};
        for (const frame of frames) exec.onFrame(Object.entries(filled).reduce((text, [key, value]) => text.replaceAll(key, value), frame));
        return "completed";
      },
      async cancelModelNetwork() { return; },
      runCommand: async (request) => {
        const file = request.argv[0] ?? "";
        ran.push(file);
        if (input.unknown.includes(file)) throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "The command dispatched without a reliable receipt.");
        return { exitCode: 0, stdout: `ran ${file}`, stderr: "", truncated: false, timedOut: false, cancelled: false };
      },
    };
    Object.assign(host, input.host?.(inner) ?? {});
    const boot = async () => {
      const runtime = await openForInspection({ app: { appId: "paused-tree", appVersion: "1.0.0" }, host, preset: "local-agent",
        ...(input.configuredDepth && { config: { orchestration: { subagent: { maxDepth: input.configuredDepth } } } }),
        network: { model: true }, posture: { sandbox: "workspace-write" }, rules: [
          ...(input.askCommands === true ? [] : [{ source: "user" as const, effect: "allow" as const, match: { what: "command" as const } }]),
          { source: "user", effect: "allow", match: { what: "tool" } },
          { source: "user", effect: "allow", match: { what: "path" } },
        ] });
      const credential = await runtime.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("fixture") } });
      const root = await runtime.workspace.authorize({ path: "/project" });
      return { runtime, credential, root };
    };
    let live = await boot();
    const startIn = async (session: Awaited<ReturnType<Awaited<ReturnType<typeof boot>>["runtime"]["sessions"]["create"]>>, task: string, key: string) => {
      const { runtime, root, credential } = live;
      const started = await runtime.startAgentRun({ ...(await bound(runtime, session)), rootRef: root.ref, agent: { idempotencyKey: key, mode: "build", budget: { maxTurns: 20 } },
        start: { protocol: "openai-compatible", endpoint: "https://example.com/v1/chat/completions", model: "fixture", credentialRef: credential.ref,
          messages: [{ role: "user", text: task }] } });
      const events: ModelEvent[] = [];
      const ended = new Promise<ModelEvent>((resolve) => started.run.subscribe((event) => { events.push(event); if (isTerminalEventType(event.type)) resolve(event); }));
      return { ...started, events, ended };
    };
    return {
      get runtime() { return live.runtime; },
      ran, bodies, startIn,
      /** Shut this Runtime down and open a new one on the same Host store (a restart). */
      async restart() { await live.runtime.shutdown(); live = await boot(); },
      /** The process dies: a new Runtime opens the same Host store while the old one is simply abandoned. */
      async crash() { live = await boot(); },
    };
  }

  const resultOf = (events: readonly ModelEvent[], callId: string) =>
    events.find((event): event is Extract<ModelEvent, { type: "tool-result" }> => event.type === "tool-result" && event.callId === callId);

  function gate() {
    let open!: () => void;
    const opened = new Promise<void>((resolve) => { open = resolve; });
    return { opened, open };
  }

  async function until(check: () => boolean | Promise<boolean>, ms = 4_000): Promise<void> {
    const started = Date.now();
    while (!(await check())) {
      if (Date.now() - started > ms) throw new Error("timed out");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  describe("one unknown write pauses writes in its whole session tree (H1, option A)", () => {
    it("pauses the parent's own write and its sibling's write, keeps reads and other trees going, tells the App, and resumes in the same Run after reconcile", async () => {
      const afterA = gate();
      const reconciled = gate();
      const t = await pausedTree({
        unknown: ["a.mjs"],
        hold: (who, nth) => {
          if (who === "b" && nth === 0) return afterA.opened;
          if (who === "parent" && nth === 7) return reconciled.opened;
          return undefined;
        },
        script: {
          parent: [
            callFrames("dispatch-b", "dispatch-subagent", { instruction: "CHILD-B: write later", tools: ["run-command"], idempotencyKey: "b", background: true, maxTurns: 3 }),
            callFrames("dispatch-a", "dispatch-subagent", { instruction: "CHILD-A: execute once", tools: ["run-command"], idempotencyKey: "a", maxTurns: 2 }),
            // (c) Reads still work.
            callFrames("parent-read", "read", { path: "a.ts" }),
            // (a) The parent's own write is paused: no executor call, a failed result the model can read.
            callFrames("parent-write", "run-command", commandArgs("parent.mjs")),
            // Repeating the paused write only earns the usual neutral repeat notice.
            callFrames("parent-write-2", "run-command", commandArgs("parent.mjs")),
            callFrames("parent-write-3", "run-command", commandArgs("parent.mjs")),
            callFrames("parent-write-4", "run-command", commandArgs("parent.mjs")),
            // (d) Held here until the App reconciles; then the same Run writes again.
            callFrames("parent-after", "run-command", commandArgs("parent-after.mjs")),
            sayFrames("Parent: the CHILD-A step was uncertain until it was reconciled."),
          ],
          a: [callFrames("a-write", "run-command", commandArgs("a.mjs"))],
          // (b) The sibling's write, after A's write went unknown, is paused too.
          b: [callFrames("b-write", "run-command", commandArgs("b.mjs")), sayFrames("B: could not write yet")],
          // (e) Another session tree in the same Runtime writes freely meanwhile.
          other: [callFrames("other-write", "run-command", commandArgs("other.mjs")), sayFrames("Other done")],
        },
      });
      try {
        const parentSession = await t.runtime.sessions.create();
        const parent = await t.startIn(parentSession, "PARENT-TASK: delegate", "parent");
        await until(() => t.ran.includes("a.mjs") && t.runtime.effects.openEffects().length === 1);
        const unknown = t.runtime.effects.openEffects()[0]!;
        afterA.open();
        await until(() => resultOf(parent.events, "parent-write-4") !== undefined);
        // The App heard about it at once, on the parent's run, with the tree root to hang a reconcile card on.
        expect(parent.events.find((event) => event.type === "effect-unknown")).toMatchObject({
          type: "effect-unknown", effectRef: unknown.ref, session: { id: unknown.proposal.origin?.session }, rootSession: { id: parentSession.ref.id },
          effectKind: "exec", summary: expect.any(String),
        });
        expect(resultOf(parent.events, "parent-write")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        expect(resultOf(parent.events, "parent-write")?.text).toContain(unknown.ref.id);
        expect(resultOf(parent.events, "parent-read")).toMatchObject({ outcome: "returned" });
        expect(resultOf(parent.events, "parent-read")?.text).toContain("export const a = 1;");
        // The paused Run is neither failed nor in reconciliation.
        expect(parent.control.state).not.toBe("reconcile-required");
        // B's write was paused as well.
        const b = t.runtime.subagents.list().find((one) => one.key.endsWith("b"))!;
        await until(async () => (await (await t.runtime.sessions.open(b.session))!.terminalRuns()).some((one) => one.id === b.run.id));
        const bEvents = await (await t.runtime.sessions.open(b.session))!.replay(b.run);
        expect(resultOf(bEvents, "b-write")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        // Another tree is unaffected.
        const other = await t.startIn(await t.runtime.sessions.create(), "OTHER-TASK: unrelated", "other");
        expect((await other.ended).type).toBe("completed");
        expect(resultOf(other.events, "other-write")).toMatchObject({ outcome: "returned" });
        expect(t.ran).toEqual(["a.mjs", "other.mjs"]);
        // The App reconciles; the parent's next write goes through in the same Run, and the unknown one is not redone.
        await t.runtime.effects.reconcile(unknown.ref, { kind: "known-not-happened", why: "the target shows no trace of it" });
        reconciled.open();
        expect((await parent.ended).type).toBe("completed");
        expect(resultOf(parent.events, "parent-after")).toMatchObject({ outcome: "returned" });
        expect(t.ran).toEqual(["a.mjs", "other.mjs", "parent-after.mjs"]);
        expect(parent.events.some((event) => event.type === "repeat-noticed" && event.kind === "repeated-calls")).toBe(true);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);

    it("after a child's unknown write the parent's next Run starts: it reads and answers, its write is held with zero executor calls, and writes again after reconcile", async () => {
      const t = await pausedTree({
        unknown: ["a.mjs"],
        script: {
          parent: [
            callFrames("dispatch-a", "dispatch-subagent", { instruction: "CHILD-A: execute once", tools: ["run-command"], idempotencyKey: "a", maxTurns: 2 }),
            sayFrames("Parent: CHILD-A is uncertain"),
            // The next run: what happened? It reads, tries to write, and answers.
            callFrames("next-read", "read", { path: "a.ts" }),
            callFrames("next-write", "run-command", commandArgs("parent.mjs")),
            sayFrames("The child's command may or may not have run; it needs reconciling."),
            // After reconcile, a further run writes.
            callFrames("after-write", "run-command", commandArgs("parent-after.mjs")),
            sayFrames("Parent wrote"),
          ],
          a: [callFrames("a-write", "run-command", commandArgs("a.mjs"))],
          b: [],
          other: [],
        },
      });
      try {
        const session = await t.runtime.sessions.create();
        const first = await t.startIn(session, "PARENT-TASK: delegate", "first");
        expect((await first.ended).type).toBe("completed");
        const [unknown] = t.runtime.effects.openEffects();
        expect(unknown?.proposal.origin?.session).toEqual(expect.any(String));
        expect(unknown?.proposal.origin?.session).not.toBe(session.ref.id);
        // The parent's next Run is admitted (it used to be refused with EFFECT_RECONCILE_REQUIRED).
        const next = await t.startIn(session, "PARENT-TASK: what happened?", "next");
        expect((await next.ended).type).toBe("completed");
        expect(resultOf(next.events, "next-read")).toMatchObject({ outcome: "returned" });
        expect(resultOf(next.events, "next-read")?.text).toContain("export const a = 1;");
        expect(resultOf(next.events, "next-write")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        expect(resultOf(next.events, "next-write")?.text).toContain(unknown!.ref.id);
        expect(next.control.state).not.toBe("reconcile-required");
        // Zero executor calls for the held write; the unknown one is not redone.
        expect(t.ran).toEqual(["a.mjs"]);
        await t.runtime.effects.reconcile(unknown!.ref, { kind: "known-not-happened", why: "the target shows no trace of it" });
        const after = await t.startIn(session, "PARENT-TASK: carry on", "after");
        expect((await after.ended).type).toBe("completed");
        expect(resultOf(after.events, "after-write")).toMatchObject({ outcome: "returned" });
        expect(t.ran).toEqual(["a.mjs", "parent-after.mjs"]);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);

    it("a lone agent's own unknown write ends that Run; the next Run on the session starts with writes held, and writes again after reconcile", async () => {
      const t = await pausedTree({
        unknown: ["a.mjs"],
        script: {
          parent: [
            callFrames("own-write", "run-command", commandArgs("a.mjs")),
            // The next run: reads, tries the same command again, answers.
            callFrames("next-read", "read", { path: "a.ts" }),
            callFrames("next-write", "run-command", commandArgs("a.mjs")),
            sayFrames("My last command may or may not have run; it needs reconciling."),
            callFrames("after-write", "run-command", commandArgs("parent-after.mjs")),
            sayFrames("Done"),
          ],
          a: [],
          b: [],
          other: [],
        },
      });
      try {
        const session = await t.runtime.sessions.create();
        const first = await t.startIn(session, "PARENT-TASK: run it", "first");
        expect(await first.ended).toMatchObject({ type: "failed", error: { code: "EFFECT_RECONCILE_REQUIRED" } });
        const [unknown] = t.runtime.effects.openEffects();
        // A session nothing dispatched is its own tree: its own unknown write pauses it.
        expect(unknown?.proposal.origin?.session).toBe(session.ref.id);
        const next = await t.startIn(session, "PARENT-TASK: what happened?", "next");
        expect((await next.ended).type).toBe("completed");
        expect(resultOf(next.events, "next-read")).toMatchObject({ outcome: "returned" });
        expect(resultOf(next.events, "next-write")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        // The same command was not run a second time.
        expect(t.ran).toEqual(["a.mjs"]);
        await t.runtime.effects.reconcile(unknown!.ref, { kind: "person-confirmed-happened", why: "it went out" });
        const after = await t.startIn(session, "PARENT-TASK: carry on", "after");
        expect((await after.ended).type).toBe("completed");
        expect(resultOf(after.events, "after-write")).toMatchObject({ outcome: "returned" });
        expect(t.ran).toEqual(["a.mjs", "parent-after.mjs"]);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);

    it("a batch in a paused tree: the reads run together and come back in order, the write between them is held with zero executor calls (T-04)", async () => {
      const batchFrames = (calls: readonly (readonly [string, string, object])[]) => [
        `data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: calls.map(([id, name, args], index) => ({ ...tool(id, name, args), index })) } }] })}\n`,
        "data: [DONE]\n",
      ];
      const t = await pausedTree({
        unknown: ["a.mjs"],
        script: {
          parent: [
            callFrames("own-write", "run-command", commandArgs("a.mjs")),
            batchFrames([
              ["r1", "read", { path: "a.ts" }],
              ["r2", "read", { path: "a.ts", offset: 1 }],
              ["held", "run-command", commandArgs("b.mjs")],
              ["r3", "read", { path: "a.ts" }],
            ]),
            sayFrames("Writes are held until the earlier command is reconciled."),
          ],
          a: [],
          b: [],
          other: [],
        },
      });
      try {
        const session = await t.runtime.sessions.create();
        const first = await t.startIn(session, "PARENT-TASK: run it", "batch-first");
        expect(await first.ended).toMatchObject({ type: "failed", error: { code: "EFFECT_RECONCILE_REQUIRED" } });
        const next = await t.startIn(session, "PARENT-TASK: look and try again", "batch-next");
        expect((await next.ended).type).toBe("completed");
        const results = next.events.filter((event): event is ToolResult => event.type === "tool-result");
        expect(results.map((one) => [one.callId, one.outcome, one.errorCode, one.group])).toEqual([
          ["r1", "returned", undefined, 1],
          ["r2", "returned", undefined, 1],
          ["held", "failed", "EFFECT_PAUSED_FOR_RECONCILE", undefined],
          ["r3", "returned", undefined, undefined],
        ]);
        expect(t.ran).toEqual(["a.mjs"]);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);

    it("a model fork of a session in a paused tree is refused like a new dispatch, nothing forked; after reconcile it forks", async () => {
      const reconciled = gate();
      let parentId = "";
      const t = await pausedTree({
        unknown: ["a.mjs"],
        fill: () => ({ __PARENT__: parentId }),
        hold: (who, nth) => (who === "parent" && nth === 4 ? reconciled.opened : undefined),
        script: {
          parent: [
            callFrames("dispatch-a", "dispatch-subagent", { instruction: "CHILD-A: execute once", tools: ["run-command"], idempotencyKey: "a", maxTurns: 2 }),
            callFrames("list-before", "session-list", {}),
            callFrames("fork-paused", "session-fork", { session: "__PARENT__", inheritance: "all" }),
            callFrames("list-paused", "session-list", {}),
            callFrames("fork-after", "session-fork", { session: "__PARENT__", inheritance: "all" }),
            sayFrames("Parent done"),
          ],
          a: [callFrames("a-write", "run-command", commandArgs("a.mjs"))],
          b: [],
          other: [],
        },
      });
      try {
        const session = await t.runtime.sessions.create();
        parentId = session.ref.id;
        const parent = await t.startIn(session, "PARENT-TASK: delegate", "parent");
        await until(() => resultOf(parent.events, "list-paused") !== undefined);
        expect(resultOf(parent.events, "fork-paused")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        expect(resultOf(parent.events, "fork-paused")?.text).toContain("Writes and new subagents in this session tree are paused");
        const before = new Set(resultOf(parent.events, "list-paused")?.text.split("\n"));
        const [unknown] = t.runtime.effects.openEffects();
        await t.runtime.effects.reconcile(unknown!.ref, { kind: "known-not-happened", why: "the target shows no trace of it" });
        reconciled.open();
        expect((await parent.ended).type).toBe("completed");
        const forked = /^session (\S+)$/u.exec(resultOf(parent.events, "fork-after")?.text ?? "")?.[1];
        expect(forked, resultOf(parent.events, "fork-after")?.text).toEqual(expect.any(String));
        // Nothing was forked while paused: the only new session is the one forked after reconcile.
        expect(before).toEqual(new Set(resultOf(parent.events, "list-before")?.text.split("\n")));
        expect(before.has(forked!)).toBe(false);
        expect(t.ran).toEqual(["a.mjs"]);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);

    it("a person's confirmation that the write happened closes it without redoing it: the tree resumes and the model is told not to redo it", async () => {
      const reconciled = gate();
      const t = await pausedTree({
        unknown: ["a.mjs"],
        hold: (who, nth) => (who === "parent" && nth === 2 ? reconciled.opened : undefined),
        script: {
          parent: [
            callFrames("dispatch-a", "dispatch-subagent", { instruction: "CHILD-A: send once", tools: ["run-command"], idempotencyKey: "a", maxTurns: 2 }),
            callFrames("parent-write", "run-command", commandArgs("parent.mjs")),
            callFrames("parent-after", "run-command", commandArgs("parent-after.mjs")),
            sayFrames("Parent done"),
          ],
          a: [callFrames("a-write", "run-command", commandArgs("a.mjs"))],
          b: [],
          other: [],
        },
      });
      try {
        const parent = await t.startIn(await t.runtime.sessions.create(), "PARENT-TASK: delegate", "parent");
        await until(() => resultOf(parent.events, "parent-write") !== undefined);
        expect(resultOf(parent.events, "parent-write")).toMatchObject({ errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        const unknown = t.runtime.effects.openEffects()[0]!;
        // Nothing the model can call reaches this entry: no tool by that name exists, and the write stays open until the App acts.
        expect(t.runtime.systemTools.some((one) => one.name.includes("reconcile"))).toBe(false);
        expect(t.runtime.effects.get(unknown.ref)?.state).toBe("reconcile-required");
        const settled = await t.runtime.effects.reconcile(unknown.ref, { kind: "person-confirmed-happened", why: "I saw it go out" });
        expect(settled).toMatchObject({ state: "completed", confirmedBy: { by: "person", why: "I saw it go out" } });
        expect(t.runtime.effects.openEffects()).toEqual([]);
        reconciled.open();
        expect((await parent.ended).type).toBe("completed");
        // The tree writes again; the confirmed write itself was never sent again.
        expect(resultOf(parent.events, "parent-after")).toMatchObject({ outcome: "returned" });
        expect(t.ran).toEqual(["a.mjs", "parent-after.mjs"]);
        // The parent's model was told, as app data, that the step was confirmed and must not be redone.
        const lastParentBody = t.bodies.filter((one) => one.who === "parent").at(-1)?.body ?? "";
        expect(lastParentBody).toContain("was confirmed completed by the person; do not redo it");
        // The Host fence agrees: the write reads back as done, not as unknown (restart: effect-reconcile.test.ts).
        expect((await t.runtime.effects.inspectDispatch(unknown.ref)).state).toBe("dispatched");
      } finally { await t.runtime.shutdown(); }
    }, 20_000);
  });

  describe("tree pause: approval, messages and what counts as unknown (H1 review)", () => {
    it("a write the person approves after the tree paused is not dispatched: it is cancelled and reported paused", async () => {
      const t = await pausedTree({
        unknown: ["a.mjs"],
        askCommands: true,
        script: {
          parent: [
            callFrames("dispatch-a", "dispatch-subagent", { instruction: "CHILD-A: execute once", tools: ["run-command"], idempotencyKey: "a", background: true, maxTurns: 2 }),
            callFrames("parent-write", "run-command", commandArgs("parent.mjs")),
            sayFrames("Parent: the child's step is uncertain"),
          ],
          a: [callFrames("a-write", "run-command", commandArgs("a.mjs"))],
          b: [],
          other: [],
        },
      });
      try {
        const parentSession = await t.runtime.sessions.create();
        const parent = await t.startIn(parentSession, "PARENT-TASK: delegate", "parent");
        const pendingOf = (session: string) => t.runtime.effects.pendings.openOf(session)[0];
        await until(() => t.runtime.subagents.list().length === 1 && pendingOf(t.runtime.subagents.list()[0]!.session.id) !== undefined
          && pendingOf(parentSession.ref.id) !== undefined);
        const childSession = t.runtime.subagents.list()[0]!.session.id;
        // The child's write is approved first and comes back unknown.
        await t.runtime.effects.answer(pendingOf(childSession)!.ref, { kind: "effect-approval", answer: "allow" });
        await until(() => t.runtime.effects.openEffects().length === 1);
        // Then the person approves the parent's write, which was waiting all along.
        const parentPending = pendingOf(parentSession.ref.id)!;
        await t.runtime.effects.answer(parentPending.ref, { kind: "effect-approval", answer: "allow" });
        expect((await parent.ended).type).toBe("completed");
        expect(resultOf(parent.events, "parent-write")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        expect(t.ran).toEqual(["a.mjs"]);
        expect(t.runtime.effects.get(parentPending.effectRef!)?.state).toBe("cancelled");
      } finally { await t.runtime.shutdown(); }
    }, 20_000);

    it("a paused child can still message its parent: deliveries are not external writes, its own write stays paused", async () => {
      let parentId = "";
      const afterA = gate();
      const t = await pausedTree({
        unknown: ["a.mjs"],
        fill: () => ({ PARENT_SESSION_ID: parentId }),
        hold: (who, nth) => (who === "b" && nth === 0 ? afterA.opened : undefined),
        script: {
          parent: [
            callFrames("dispatch-b", "dispatch-subagent", { instruction: "CHILD-B: report back", tools: ["run-command", "session-send"], idempotencyKey: "b", background: true, maxTurns: 4 }),
            callFrames("dispatch-a", "dispatch-subagent", { instruction: "CHILD-A: execute once", tools: ["run-command"], idempotencyKey: "a", maxTurns: 2 }),
            sayFrames("Parent done"),
          ],
          a: [callFrames("a-write", "run-command", commandArgs("a.mjs"))],
          b: [
            callFrames("b-write", "run-command", commandArgs("b.mjs")),
            callFrames("b-reply", "session-send", { to: "PARENT_SESSION_ID", kind: "notice", body: "B cannot write until it is reconciled", idempotencyKey: "b-note" }),
            sayFrames("B done"),
          ],
          other: [],
        },
      });
      try {
        const parentSession = await t.runtime.sessions.create();
        parentId = parentSession.ref.id;
        const parent = await t.startIn(parentSession, "PARENT-TASK: delegate", "parent");
        await until(() => t.runtime.effects.openEffects().length === 1);
        afterA.open();
        await parent.ended;
        const b = t.runtime.subagents.list().find((one) => one.key.endsWith("b"))!;
        await until(async () => (await (await t.runtime.sessions.open(b.session))!.terminalRuns()).some((one) => one.id === b.run.id));
        const bEvents = await (await t.runtime.sessions.open(b.session))!.replay(b.run);
        expect(resultOf(bEvents, "b-write")).toMatchObject({ errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        expect(resultOf(bEvents, "b-reply")).toMatchObject({ outcome: "returned" });
        expect(t.runtime.delivery.list({ to: parentSession.ref }).some((one) => one.kind === "notice" && one.body === "B cannot write until it is reconciled")).toBe(true);
        expect(t.ran).toEqual(["a.mjs"]);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);

    it("only a true unknown write pauses the tree: a child with no reliable terminal but no unknown effect does not", () => {
      const registry = createSubagentRegistry({ newId: () => "new", now: async () => 0, sleep: async () => {} });
      registry.restore({ handle: restored("crashed", "root", "reconcile-required") });
      expect(registry.requiresReconciliation("root")).toBe(true);
      const none = createEffectTreePause({ effects: { openEffects: () => [] }, edges: () => registry.list() });
      expect(none.pausedNotice("root")).toBeUndefined();
      expect(none.pausedNotice("crashed", { name: "run-command", kind: "exec" })).toBeUndefined();
      const unknown = { ref: mintRef("effect", "e1"), state: "reconcile-required", decision: { outcome: "allow", reason: "rule-allow" }, pending: undefined, preparedAtMs: 0,
        proposal: { kind: "exec", subject: { what: "command", executable: "node" }, summary: "SECRET_ARGV node secret.mjs", inputFingerprint: "fp", origin: { session: "crashed" } } } as unknown as Effect;
      const paused = createEffectTreePause({ effects: { openEffects: () => [unknown] }, edges: () => registry.list() });
      // Siblings and the root are paused; reads and the built-in delivery tools are not; the notice names the action and kind only.
      expect(paused.pausedNotice("root", { name: "run-command", kind: "exec" })).toContain("effect e1 (command, exec)");
      expect(paused.pausedNotice("root", { name: "run-command", kind: "exec" })).not.toContain("SECRET_ARGV");
      expect(paused.pausedNotice("root", { name: "session-send", kind: "local_write", system: true })).toBeUndefined();
      expect(paused.pausedNotice("root", { name: "read", kind: "read" })).toBeUndefined();
      // A stricter same-name tool the App registered is an outward write: paused.
      expect(paused.pausedNotice("root", { name: "session-send", kind: "external_send", system: false })).toBeDefined();
      expect(paused.pausedNotice("root", { name: "session-send", kind: "external_send" })).toBeDefined();
    });

    it("an open read never pauses the tree: only non-read unknown effects count (R4-06, floor #3)", () => {
      const registry = createSubagentRegistry({ newId: () => "new", now: async () => 0, sleep: async () => {} });
      registry.restore({ handle: restored("crashed", "root", "reconcile-required") });
      const read = { ref: mintRef("effect", "r1"), state: "reconcile-required", decision: { outcome: "allow", reason: "rule-allow" }, pending: undefined, preparedAtMs: 0,
        proposal: { kind: "read", subject: { what: "path", segments: ["a.md"] }, summary: "read a.md", inputFingerprint: "fp-r", origin: { session: "crashed" } } } as unknown as Effect;
      let reads = 0;
      const pause = createEffectTreePause({ effects: { openEffects: () => [read] }, edges: () => { reads++; return registry.links(); } });
      expect(pause.pausedNotice("root", { name: "run-command", kind: "exec" })).toBeUndefined();
      expect(pause.pausedNotice("crashed", { name: "write", kind: "local_write" })).toBeUndefined();
      expect(reads).toBe(0);
    });

    it.each(["lost", "root"])("notifies only related live runs when %s is unplaced, with no cross-tree id", missing => {
      const edges = Object.assign(() => [], { unplaced: () => new Set([missing]) });
      const pause = createEffectTreePause({ effects: { openEffects: () => [] }, edges });
      for (const session of ["root", "lost", "other"]) pause.watchRun(session, { session, emit: () => {} });
      const end = pause.watchRun("ended", { session: "lost", emit: () => {} });
      end();
      pause.settledUnreadable({ kind: "effect", id: "private-id", session: "root", unknownOutcome: true });
      expect(pause.takeNotes("root").join()).toContain("private-id");
      const note = pause.takeNotes("lost").join();
      expect(note).toContain("do not redo");
      expect(note).not.toContain("private-id");
      expect(pause.takeNotes("other")).toHaveLength(missing === "root" ? 1 : 0);
      expect(pause.takeNotes("ended")).toHaveLength(0);
    });

    it("a session whose place in the tree cannot be read is paused by an unknown write anywhere, both ways round (R4-10 review)", () => {
      const write = { ref: mintRef("effect", "w1"), state: "reconcile-required", decision: { outcome: "allow", reason: "rule-allow" }, pending: undefined, preparedAtMs: 0,
        proposal: { kind: "exec", subject: { what: "command", executable: "node" }, summary: "node a.mjs", inputFingerprint: "fp-w", origin: { session: "elsewhere" } } } as unknown as Effect;
      let unplaced = new Set<string>();
      let reads = 0;
      const edges = Object.assign(() => { ++reads; return []; }, { unplaced: () => unplaced });
      const pause = createEffectTreePause({ effects: { openEffects: () => [write] }, edges });
      expect(pause.pausedNotice("lost", { name: "run-command", kind: "exec" })).toBeUndefined();
      expect(reads).toBe(1);
      // Its own link row is torn: it may hang under the tree that has the unknown write.
      unplaced = new Set(["lost"]);
      expect(pause.pausedNotice("lost", { name: "run-command", kind: "exec" })).toContain("effect w1");
      // Reads still go.
      expect(pause.pausedNotice("lost", { name: "read", kind: "read" })).toBeUndefined();
    });

    it("after a restart an unknown write in the tree still pauses a sibling's writes; reconcile clears it in the same Run", async () => {
      const reconciled = gate();
      const t = await pausedTree({
        unknown: ["a.mjs"],
        hold: (who, nth) => (who === "b" && nth === 2 ? reconciled.opened : undefined),
        script: {
          parent: [
            callFrames("dispatch-b", "dispatch-subagent", { instruction: "CHILD-B: look around", tools: ["run-command"], idempotencyKey: "b", maxTurns: 2 }),
            callFrames("dispatch-a", "dispatch-subagent", { instruction: "CHILD-A: execute once", tools: ["run-command"], idempotencyKey: "a", maxTurns: 2 }),
            sayFrames("Parent done"),
          ],
          a: [callFrames("a-write", "run-command", commandArgs("a.mjs"))],
          b: [
            sayFrames("B looked"),
            callFrames("b-write", "run-command", commandArgs("b.mjs")),
            callFrames("b-after", "run-command", commandArgs("b-after.mjs")),
            sayFrames("B done"),
          ],
          other: [],
        },
      });
      try {
        const parentSession = await t.startIn(await t.runtime.sessions.create(), "PARENT-TASK: delegate", "parent");
        await parentSession.ended;
        const b = t.runtime.subagents.list().find((one) => one.key.endsWith("b"))!;
        await t.restart();
        // The effect ledger reclassified it on the way back: still unknown, listed for the App.
        const recovery = await t.runtime.effects.readRecovery();
        const unknown = recovery.effects.find((one) => one.state === "reconcile-required")!;
        expect(unknown).toBeDefined();
        // The child whose write is unknown stays in reconciliation after the restart (floor #3); its sibling does not.
        expect(t.runtime.subagents.list().find((one) => one.key.endsWith("a"))?.state).toBe("reconcile-required");
        const bSession = (await t.runtime.sessions.open(b.session))!;
        const again = await t.startIn(bSession, "CHILD-B: try writing now", "b-again");
        await until(() => resultOf(again.events, "b-write") !== undefined);
        expect(resultOf(again.events, "b-write")).toMatchObject({ errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        await t.runtime.effects.reconcile(unknown.ref, { kind: "known-not-happened", why: "nothing changed on disk" });
        reconciled.open();
        expect((await again.ended).type).toBe("completed");
        expect(resultOf(again.events, "b-after")).toMatchObject({ outcome: "returned" });
        expect(t.ran).toEqual(["a.mjs", "b-after.mjs"]);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);
  });

  describe("an unreadable stored record is isolated, not a machine-wide stop (113-7 R4-10: S-02, E-04)", () => {
    it("a damaged effect row pauses only its own tree, another tree writes, the App sees which one and clears it; a damaged run row does not refuse starts", async () => {
      let inner!: PrologueHost;
      const t = await pausedTree({
        unknown: ["a.mjs"],
        host: (given) => { inner = given; return {}; },
        script: {
          parent: [
            callFrames("own-write", "run-command", commandArgs("a.mjs")),
            // After the damaged restart: the write is held, nothing runs.
            callFrames("held-write", "run-command", commandArgs("p.mjs")),
            sayFrames("Paused, told the person."),
            // After the App cleared it: writes again.
            callFrames("after-clear", "run-command", commandArgs("p-after.mjs")),
            sayFrames("Done"),
          ],
          a: [],
          b: [],
          other: [callFrames("other-write", "run-command", commandArgs("o.mjs")), sayFrames("Other done")],
        },
      });
      try {
        const session = await t.runtime.sessions.create();
        const first = await t.startIn(session, "PARENT-TASK: run it", "first");
        expect(await first.ended).toMatchObject({ type: "failed", error: { code: "EFFECT_RECONCILE_REQUIRED" } });
        const [unknown] = t.runtime.effects.openEffects();
        expect(unknown?.proposal.origin?.session).toBe(session.ref.id);
        await t.restart();
        // Damage two stored rows the way a torn write or a bad disk would: the unknown write's body, and the run's identity.
        const effects = "paused-tree~effects";
        const effectRow = (await inner.storage.get({ kind: effects, id: unknown!.ref.id }))!;
        await inner.storage.commit({ kind: effects, id: effectRow.id, expectedVersion: effectRow.version, metadata: effectRow.metadata,
          secureBody: new TextEncoder().encode("{not json") });
        const runs = "paused-tree~runs";
        const runId = `${session.ref.id}.${first.run.ref.id}`;
        const runRow = (await inner.storage.get({ kind: runs, id: runId }))!;
        await inner.storage.commit({ kind: runs, id: runId, expectedVersion: runRow.version, metadata: {} });
        await t.restart();

        // The Runtime opened; each bad row is noted on its own.
        const skipped = t.runtime.ledgerFailures.filter((one) => one.kind === "stored-row-skipped").map((one) => one.detail ?? "");
        expect(skipped.some((one) => one.includes(`stored effect ${unknown!.ref.id}`))).toBe(true);
        expect(skipped.some((one) => one.includes(`stored run record ${runId}`))).toBe(true);
        // Which one, where, and that it may be an unknown write: on every surface the App reads.
        expect(t.runtime.effects.unreadableRecords()).toEqual([
          { kind: "effect", id: unknown!.ref.id, session: session.ref.id, run: first.run.ref.id, unknownOutcome: true },
        ]);
        expect((await t.runtime.effects.readRecovery()).unavailable).toEqual([
          expect.objectContaining({ kind: "effect", id: unknown!.ref.id, session: session.ref.id }),
        ]);
        const open = await t.runtime.listOpenWork();
        expect(open.unavailable).toEqual([]);
        expect(open.items).toContainEqual(expect.objectContaining({ kind: "effect", id: unknown!.ref.id }));
        // Not treated as missing: asking for it says it could not be read.
        expect(() => t.runtime.effects.get(unknown!.ref)).toThrow(expect.objectContaining({ code: "STORAGE_RECONCILE_REQUIRED" }));

        // Another tree is not stopped: it starts and its write runs.
        const other = await t.startIn(await t.runtime.sessions.create(), "OTHER-TASK: write", "other");
        expect((await other.ended).type).toBe("completed");
        expect(resultOf(other.events, "other-write")).toMatchObject({ outcome: "returned" });
        // Its own tree starts too, but its write is held: an unreadable record is not taken as "never happened" (floor #3).
        const reopened = (await t.runtime.sessions.open(session.ref))!;
        const held = await t.startIn(reopened, "PARENT-TASK: try again", "held");
        expect((await held.ended).type).toBe("completed");
        expect(resultOf(held.events, "held-write")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        expect(resultOf(held.events, "held-write")?.text).toContain("its stored record could not be read");

        // The exit: only the App's word clears a row that may be an unknown write.
        await expect(t.runtime.effects.resolveUnreadable(unknown!.ref)).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
        await expect(t.runtime.effects.resolveUnreadable(unknown!.ref, { kind: "host-receipt", receiptId: "r" })).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
        await t.runtime.effects.resolveUnreadable(unknown!.ref, { kind: "known-not-happened", why: "checked by hand" });
        // Clearing again changes nothing.
        await t.runtime.effects.resolveUnreadable(unknown!.ref, { kind: "known-not-happened" });
        expect(t.runtime.effects.unreadableRecords()).toEqual([]);
        const after = await t.startIn(reopened, "PARENT-TASK: go on", "after");
        expect((await after.ended).type).toBe("completed");
        expect(resultOf(after.events, "after-clear")).toMatchObject({ outcome: "returned" });
        expect(t.ran).toEqual(["a.mjs", "o.mjs", "p-after.mjs"]);
        // Cleared on disk too: the next restart reads no bad effect row.
        await t.restart();
        expect(t.runtime.effects.unreadableRecords()).toEqual([]);
        expect((await t.runtime.effects.readRecovery()).unavailable).toEqual([]);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);

    it("a damaged effect row whose metadata says it never went out is listed but pauses nothing, and clears without a proof", async () => {
      let inner!: PrologueHost;
      const t = await pausedTree({
        unknown: [],
        askCommands: true,
        host: (given) => { inner = given; return {}; },
        script: {
          parent: [callFrames("asked", "run-command", commandArgs("a.mjs")), sayFrames("Stopped")],
          a: [], b: [], other: [callFrames("other-write", "run-command", commandArgs("o.mjs")), sayFrames("Other done")],
        },
      });
      try {
        const session = await t.startIn(await t.runtime.sessions.create(), "PARENT-TASK: ask", "first");
        await until(async () => (await t.runtime.effects.readRecovery()).effects.length > 0);
        await t.restart();
        const [effect] = (await t.runtime.effects.readRecovery()).effects;
        expect(["denied", "cancelled"]).toContain(effect?.state);
        const kind = "paused-tree~effects";
        const row = (await inner.storage.get({ kind, id: effect!.ref.id }))!;
        await inner.storage.commit({ kind, id: row.id, expectedVersion: row.version, metadata: row.metadata, secureBody: new TextEncoder().encode("{not json") });
        await t.restart();
        expect(t.runtime.effects.unreadableRecords()).toEqual([
          expect.objectContaining({ kind: "effect", id: effect!.ref.id, unknownOutcome: false }),
        ]);
        // Not open work (it never went out); clearing it needs no proof.
        expect((await t.runtime.listOpenWork()).items.filter((one) => one.kind === "effect")).toEqual([]);
        void session;
        await t.runtime.effects.resolveUnreadable(effect!.ref);
        expect(t.runtime.effects.unreadableRecords()).toEqual([]);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);

    it("a record this Runtime holds live is not turned into a bad row by a later read that fails, and cannot be cleared as one (R4-10 review M4)", async () => {
      let inner!: PrologueHost;
      const t = await pausedTree({
        unknown: ["a.mjs"],
        host: (given) => { inner = given; return {}; },
        script: { parent: [callFrames("own-write", "run-command", commandArgs("a.mjs"))], a: [], b: [], other: [] },
      });
      try {
        const session = await t.runtime.sessions.create();
        await (await t.startIn(session, "PARENT-TASK: run it", "first")).ended;
        const [unknown] = t.runtime.effects.openEffects();
        // Another writer (or a torn disk) leaves the stored body unreadable while this Runtime still holds the effect.
        const kind = "paused-tree~effects";
        const row = (await inner.storage.get({ kind, id: unknown!.ref.id }))!;
        await inner.storage.commit({ kind, id: row.id, expectedVersion: row.version, metadata: row.metadata, secureBody: new TextEncoder().encode("{not json") });
        // The live copy is the truth: no bad row, nothing more paused, and the App cannot tombstone it as one.
        expect((await t.runtime.effects.readRecovery()).unavailable).toEqual([]);
        expect(t.runtime.effects.unreadableRecords()).toEqual([]);
        await expect(t.runtime.effects.resolveUnreadable(unknown!.ref, { kind: "known-not-happened" })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
        expect(t.runtime.effects.openEffects().map((one) => one.ref.id)).toEqual([unknown!.ref.id]);
        expect((await inner.storage.get({ kind, id: unknown!.ref.id }))?.tombstoned).toBe(false);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);

    it("bodies that cannot be read because the store or its key is unavailable are a whole-ledger problem, not one bad row each; a key that comes back on the re-read is healthy (R4-10 review M4, round 2)", async () => {
      let failBodies: "unavailable" | "key-once" | undefined;
      const refusedOnce = new Set<string>();
      const t = await pausedTree({
        unknown: ["a.mjs"],
        host: (given) => ({
          storage: new Proxy(given.storage, {
            get(target, key) {
              if (key === "readSecure") {
                return async (input: Parameters<PrologueHost["storage"]["readSecure"]>[0]) => {
                  if (failBodies !== undefined && input.kind.endsWith("~effects")) {
                    // `key-once`: the key is refused the first time and given right after.
                    if (failBodies === "key-once" && refusedOnce.has(input.id)) return target.readSecure(input);
                    refusedOnce.add(input.id);
                    throw failBodies === "unavailable"
                      ? createPrologueError("STORAGE_UNAVAILABLE", "The store is not available right now.")
                      : createPrologueError("STORAGE_ENCRYPTION_UNAVAILABLE", "The Host could not obtain a storage key.");
                  }
                  return target.readSecure(input);
                };
              }
              const value = Reflect.get(target, key) as unknown;
              return typeof value === "function" ? (value as (...args: never[]) => unknown).bind(target) : value;
            },
          }),
        }),
        script: {
          parent: [callFrames("own-write", "run-command", commandArgs("a.mjs"))],
          a: [], b: [], other: [callFrames("other-write", "run-command", commandArgs("o.mjs")), sayFrames("Other done"),
            callFrames("other-write", "run-command", commandArgs("o.mjs")), sayFrames("Other done")],
        },
      });
      try {
        await (await t.startIn(await t.runtime.sessions.create(), "PARENT-TASK: run it", "first")).ended;
        const [unknown] = t.runtime.effects.openEffects();
        // The store cannot be read: the whole ledger, no row to blame (or to clear); every tree holds its writes (floor #3).
        failBodies = "unavailable";
        await t.restart();
        expect(t.runtime.effects.unreadableRecords()).toEqual([]);
        expect((await t.runtime.effects.readRecovery()).unavailable).toEqual([expect.objectContaining({ kind: "effect" })]);
        expect((await t.runtime.effects.readRecovery()).unavailable[0]?.id).toBeUndefined();
        const other = await t.startIn(await t.runtime.sessions.create(), "OTHER-TASK: write", "other-unavailable");
        await other.ended;
        expect(resultOf(other.events, "other-write")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        // The key is refused once and given on the re-read in the same pass: the row is healthy, not a bad row to tombstone.
        failBodies = "key-once";
        refusedOnce.clear();
        await t.restart();
        expect(t.runtime.effects.unreadableRecords()).toEqual([]);
        expect((await t.runtime.effects.readRecovery()).unavailable).toEqual([]);
        expect(t.runtime.effects.openEffects().map((one) => one.ref.id)).toEqual([unknown!.ref.id]);
        // The store reads again: the healthy row is back as it was, nothing was tombstoned.
        failBodies = undefined;
        await t.restart();
        expect(t.runtime.effects.unreadableRecords()).toEqual([]);
        expect(t.runtime.effects.openEffects().map((one) => one.ref.id)).toEqual([unknown!.ref.id]);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);

    it("the only stored body does not authenticate: the ledger counts as unreadable, but the row is named, flagged as maybe healthy, and clearing it is the exit (R4-10 review M4, round 2; round 3, M-B)", async () => {
      let torn: string | undefined;
      const t = await pausedTree({
        unknown: ["a.mjs"],
        host: (given) => ({
          storage: new Proxy(given.storage, {
            get(target, key) {
              if (key === "readSecure") {
                return async (input: Parameters<PrologueHost["storage"]["readSecure"]>[0]) => {
                  // A torn ciphertext fails the same way every time (the Host cannot tell it from a missing key).
                  if (input.kind.endsWith("~effects") && input.id === torn) {
                    throw createPrologueError("STORAGE_ENCRYPTION_UNAVAILABLE", "The encrypted body did not authenticate against the Host key.", { bodyRejected: true });
                  }
                  return target.readSecure(input);
                };
              }
              const value = Reflect.get(target, key) as unknown;
              return typeof value === "function" ? (value as (...args: never[]) => unknown).bind(target) : value;
            },
          }),
        }),
        script: {
          parent: [callFrames("own-write", "run-command", commandArgs("a.mjs"))],
          a: [], b: [], other: [callFrames("other-write", "run-command", commandArgs("o.mjs")), sayFrames("Other done"),
            callFrames("other-write", "run-command", commandArgs("o.mjs")), sayFrames("Other done")],
        },
      });
      try {
        const session = await t.runtime.sessions.create();
        await (await t.startIn(session, "PARENT-TASK: run it", "first")).ended;
        const [unknown] = t.runtime.effects.openEffects();
        torn = unknown!.ref.id;
        await t.restart();
        // One body, it does not open: a bad row cannot be told from a missing key, so every tree holds its writes...
        const other = await t.startIn(await t.runtime.sessions.create(), "OTHER-TASK: write", "other-1");
        await other.ended;
        expect(resultOf(other.events, "other-write")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        // ...but the row is named, so the App has a way out. It says it is one of a kind where nothing decrypted: it may be a
        // healthy record whose key is away, so the App fixes the key first and clears only once it is sure (round 3, M-B).
        expect(t.runtime.effects.unreadableRecords()).toEqual([
          { kind: "effect", id: unknown!.ref.id, session: session.ref.id, run: expect.any(String), unknownOutcome: true, whole: true },
        ]);
        await expect(t.runtime.effects.resolveUnreadable(unknown!.ref)).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
        torn = undefined;
        await expect(t.runtime.effects.resolveUnreadable(unknown!.ref, { kind: "known-not-happened", why: "checked by hand" }))
          .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
        expect(t.runtime.effects.unreadableRecords()).toHaveLength(1);
        torn = unknown!.ref.id;
        await t.runtime.effects.resolveUnreadable(unknown!.ref, { kind: "known-not-happened", why: "checked by hand" });
        // Cleared: the ledger is readable again in this process; other trees write.
        expect(t.runtime.effects.unreadableRecords()).toEqual([]);
        expect((await t.runtime.effects.readRecovery()).unavailable).toEqual([]);
        const after = await t.startIn(await t.runtime.sessions.create(), "OTHER-TASK: write", "other-2");
        await after.ended;
        expect(resultOf(after.events, "other-write")).toMatchObject({ outcome: "returned" });
      } finally { await t.runtime.shutdown(); }
    }, 20_000);
  });

  describe("sessions the model creates hang under their creator's tree (113-7 R5, option A)", () => {
    const createdBy = (events: readonly ModelEvent[], callId: string): string => {
      const id = /^session (\S+)$/u.exec(resultOf(events, callId)?.text ?? "")?.[1];
      if (id === undefined) throw new Error(`no session from ${callId}: ${resultOf(events, callId)?.text ?? "no result"}`);
      return id;
    };

    it("while the creator's tree is paused, a model-created session's writes are paused too; an App-created session is not", async () => {
      const t = await pausedTree({
        unknown: ["a.mjs"],
        script: {
          parent: [
            callFrames("dispatch-a", "dispatch-subagent", { instruction: "CHILD-A: execute once", tools: ["run-command"], idempotencyKey: "a", maxTurns: 2 }),
            callFrames("create", "session-create", {}),
            sayFrames("Parent done"),
          ],
          a: [callFrames("a-write", "run-command", commandArgs("a.mjs"))],
          b: [callFrames("b-write", "run-command", commandArgs("b.mjs")), sayFrames("B: could not write yet"),
            callFrames("b-after", "run-command", commandArgs("b-after.mjs")), sayFrames("B wrote")],
          other: [callFrames("other-write", "run-command", commandArgs("other.mjs")), sayFrames("Other done")],
        },
      });
      try {
        const parent = await t.startIn(await t.runtime.sessions.create(), "PARENT-TASK: delegate", "parent");
        expect((await parent.ended).type).toBe("completed");
        const [unknown] = t.runtime.effects.openEffects();
        expect(unknown).toBeDefined();
        const made = (await t.runtime.sessions.open(mintRef("session", createdBy(parent.events, "create"))))!;
        // The session the model made is in the paused tree: its write is held, zero executor calls (it used to run).
        const held = await t.startIn(made, "CHILD-B: write now", "made");
        expect((await held.ended).type).toBe("completed");
        expect(resultOf(held.events, "b-write")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        expect(resultOf(held.events, "b-write")?.text).toContain(unknown!.ref.id);
        // A session the App made is its own tree: not paused by another one.
        const other = await t.startIn(await t.runtime.sessions.create(), "OTHER-TASK: unrelated", "other");
        expect((await other.ended).type).toBe("completed");
        expect(resultOf(other.events, "other-write")).toMatchObject({ outcome: "returned" });
        expect(t.ran).toEqual(["a.mjs", "other.mjs"]);
        await t.runtime.effects.reconcile(unknown!.ref, { kind: "known-not-happened", why: "the target shows no trace of it" });
        const after = await t.startIn(made, "CHILD-B: write again", "made-after");
        expect((await after.ended).type).toBe("completed");
        expect(resultOf(after.events, "b-after")).toMatchObject({ outcome: "returned" });
        expect(t.ran).toEqual(["a.mjs", "other.mjs", "b-after.mjs"]);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);

    it("an unknown write in a model-created session pauses its creator's tree, and effect-unknown names the creator's root", async () => {
      const unknownSeen = gate();
      const t = await pausedTree({
        unknown: ["a.mjs"],
        hold: (who, nth) => (who === "parent" && nth === 1 ? unknownSeen.opened : undefined),
        script: {
          parent: [
            callFrames("create", "session-create", {}),
            callFrames("parent-write", "run-command", commandArgs("parent.mjs")),
            sayFrames("Parent: the session I made has an uncertain write"),
          ],
          a: [callFrames("a-write", "run-command", commandArgs("a.mjs"))],
          b: [],
          other: [callFrames("other-write", "run-command", commandArgs("other.mjs")), sayFrames("Other done")],
        },
      });
      try {
        const parentSession = await t.runtime.sessions.create();
        const parent = await t.startIn(parentSession, "PARENT-TASK: make a session", "parent");
        await until(() => resultOf(parent.events, "create") !== undefined);
        const made = (await t.runtime.sessions.open(mintRef("session", createdBy(parent.events, "create"))))!;
        const child = await t.startIn(made, "CHILD-A: execute once", "made");
        expect(await child.ended).toMatchObject({ type: "failed", error: { code: "EFFECT_RECONCILE_REQUIRED" } });
        const [unknown] = t.runtime.effects.openEffects();
        expect(unknown?.proposal.origin?.session).toBe(made.ref.id);
        unknownSeen.open();
        expect((await parent.ended).type).toBe("completed");
        // The creator's run heard about it at once, with its own tree root to hang the reconcile card on.
        expect(parent.events.find((event) => event.type === "effect-unknown")).toMatchObject({
          type: "effect-unknown", effectRef: unknown!.ref, session: { id: made.ref.id }, rootSession: { id: parentSession.ref.id }, effectKind: "exec",
        });
        expect(resultOf(parent.events, "parent-write")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        // Another tree writes freely.
        const other = await t.startIn(await t.runtime.sessions.create(), "OTHER-TASK: unrelated", "other");
        expect((await other.ended).type).toBe("completed");
        expect(resultOf(other.events, "other-write")).toMatchObject({ outcome: "returned" });
        expect(t.ran).toEqual(["a.mjs", "other.mjs"]);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);

    it("the link survives a restart: after it, the model-created session's unknown write still pauses its creator's writes", async () => {
      const t = await pausedTree({
        unknown: ["a.mjs"],
        script: {
          parent: [
            callFrames("create", "session-create", {}),
            sayFrames("Made one"),
            callFrames("parent-write", "run-command", commandArgs("parent.mjs")),
            sayFrames("Held"),
            callFrames("parent-after", "run-command", commandArgs("parent-after.mjs")),
            sayFrames("Wrote"),
          ],
          a: [callFrames("a-write", "run-command", commandArgs("a.mjs"))],
          b: [],
          other: [],
        },
      });
      try {
        const parentSession = await t.runtime.sessions.create();
        const first = await t.startIn(parentSession, "PARENT-TASK: make a session", "first");
        expect((await first.ended).type).toBe("completed");
        const made = (await t.runtime.sessions.open(mintRef("session", createdBy(first.events, "create"))))!;
        const child = await t.startIn(made, "CHILD-A: execute once", "made");
        expect((await child.ended).type).toBe("failed");
        await t.restart();
        const unknown = (await t.runtime.effects.readRecovery()).effects.find((one) => one.state === "reconcile-required")!;
        expect(unknown).toBeDefined();
        const reopened = (await t.runtime.sessions.open(parentSession.ref))!;
        const next = await t.startIn(reopened, "PARENT-TASK: try writing", "next");
        expect((await next.ended).type).toBe("completed");
        expect(resultOf(next.events, "parent-write")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        expect(resultOf(next.events, "parent-write")?.text).toContain(unknown.ref.id);
        expect(t.ran).toEqual(["a.mjs"]);
        await t.runtime.effects.reconcile(unknown.ref, { kind: "known-not-happened", why: "nothing changed" });
        const after = await t.startIn(reopened, "PARENT-TASK: carry on", "after");
        expect((await after.ended).type).toBe("completed");
        expect(resultOf(after.events, "parent-after")).toMatchObject({ outcome: "returned" });
        expect(t.ran).toEqual(["a.mjs", "parent-after.mjs"]);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);

    it("a damaged link row does not lose the edge silently: the Runtime opens, notes it, and the made session's unknown write still pauses its creator (R4-10)", async () => {
      let inner!: PrologueHost;
      const t = await pausedTree({
        unknown: ["a.mjs"],
        host: (given) => { inner = given; return {}; },
        script: {
          parent: [
            callFrames("create", "session-create", {}),
            sayFrames("Made one"),
            callFrames("parent-write", "run-command", commandArgs("parent.mjs")),
            sayFrames("Held"),
          ],
          a: [callFrames("a-write", "run-command", commandArgs("a.mjs"))],
          b: [],
          other: [],
        },
      });
      try {
        const parentSession = await t.runtime.sessions.create();
        const first = await t.startIn(parentSession, "PARENT-TASK: make a session", "first");
        expect((await first.ended).type).toBe("completed");
        const madeId = createdBy(first.events, "create");
        const made = (await t.runtime.sessions.open(mintRef("session", madeId)))!;
        const child = await t.startIn(made, "CHILD-A: execute once", "made");
        expect((await child.ended).type).toBe("failed");
        await t.runtime.shutdown();
        // The link row's body is torn: which session it hangs under can no longer be read.
        const kind = "paused-tree~session-links";
        const rows = (await inner.storage.list({ kind })).records.filter((one) => !one.tombstoned);
        expect(rows).toHaveLength(1);
        await inner.storage.commit({ kind, id: rows[0]!.id, expectedVersion: rows[0]!.version, metadata: rows[0]!.metadata,
          secureBody: new TextEncoder().encode("{not json") });
        await t.crash();
        // Only that row is skipped, by name: the rest of the table still reads (113-7 R4-10 review M3).
        expect(t.runtime.ledgerFailures.some((one) => one.kind === "stored-row-skipped" && (one.detail ?? "").includes(`stored link of session ${madeId}`))).toBe(true);
        const reopened = (await t.runtime.sessions.open(parentSession.ref))!;
        const next = await t.startIn(reopened, "PARENT-TASK: try writing", "next");
        expect((await next.ended).type).toBe("completed");
        expect(resultOf(next.events, "parent-write")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        expect(t.ran).toEqual(["a.mjs"]);
        // The exit: purging that session is not blocked by the torn row; its row is gone and nothing is left unplaced.
        const toPurge = (await t.runtime.sessions.open(made.ref))!;
        await toPurge.purge(await toPurge.previewPurge());
        expect((await inner.storage.list({ kind })).records.filter((one) => !one.tombstoned)).toEqual([]);
        await t.crash();
        expect(t.runtime.ledgerFailures.filter((one) => one.kind === "stored-row-skipped")).toEqual([]);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);

    it("purging another session is not blocked by a torn link row, and the torn row keeps counting until its own session is purged (R4-10 review M3)", async () => {
      let inner!: PrologueHost;
      const t = await pausedTree({
        unknown: ["a.mjs"],
        host: (given) => { inner = given; return {}; },
        script: {
          parent: [callFrames("create", "session-create", {}), sayFrames("Made one"), callFrames("parent-write", "run-command", commandArgs("parent.mjs")), sayFrames("Held")],
          a: [callFrames("a-write", "run-command", commandArgs("a.mjs"))],
          b: [],
          other: [sayFrames("Other done")],
        },
      });
      try {
        const parentSession = await t.runtime.sessions.create();
        const first = await t.startIn(parentSession, "PARENT-TASK: make a session", "first");
        await first.ended;
        const made = (await t.runtime.sessions.open(mintRef("session", createdBy(first.events, "create"))))!;
        await (await t.startIn(made, "CHILD-A: execute once", "made")).ended;
        const bystander = await t.runtime.sessions.create();
        await (await t.startIn(bystander, "OTHER-TASK: nothing", "other")).ended;
        await t.runtime.shutdown();
        const kind = "paused-tree~session-links";
        const [row] = (await inner.storage.list({ kind })).records.filter((one) => !one.tombstoned);
        await inner.storage.commit({ kind, id: row!.id, expectedVersion: row!.version, metadata: row!.metadata, secureBody: new TextEncoder().encode("{not json") });
        await t.crash();
        // Purging an unrelated session reads the table row by row: the torn row does not make it fail.
        const toPurge = (await t.runtime.sessions.open(bystander.ref))!;
        await toPurge.purge(await toPurge.previewPurge());
        // The torn row is still there and still counts: the creator's write stays paused.
        expect((await inner.storage.list({ kind })).records.filter((one) => !one.tombstoned)).toHaveLength(1);
        const next = await t.startIn((await t.runtime.sessions.open(parentSession.ref))!, "PARENT-TASK: try writing", "next");
        await next.ended;
        expect(resultOf(next.events, "parent-write")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
      } finally { await t.runtime.shutdown(); }
    }, 20_000);

    it("the link table could not be listed at start; a later purge reads it back and puts its edges in before letting go of 'every tree' (R4-10 review round 2, M2)", async () => {
      let failLinks = false;
      const t = await pausedTree({
        unknown: ["a.mjs"],
        host: (given) => ({
          storage: new Proxy(given.storage, {
            get(target, key) {
              if (key === "list") {
                return async (input: Parameters<PrologueHost["storage"]["list"]>[0]) => {
                  if (failLinks && input.kind.endsWith("~session-links")) throw createPrologueError("STORAGE_UNAVAILABLE", "The store is not available right now.");
                  return target.list(input);
                };
              }
              const value = Reflect.get(target, key) as unknown;
              return typeof value === "function" ? (value as (...args: never[]) => unknown).bind(target) : value;
            },
          }),
        }),
        script: {
          parent: [callFrames("create", "session-create", {}), sayFrames("Made one"), callFrames("parent-write", "run-command", commandArgs("parent.mjs")), sayFrames("Held")],
          a: [callFrames("a-write", "run-command", commandArgs("a.mjs"))],
          b: [],
          other: [callFrames("other-write", "run-command", commandArgs("o.mjs")), sayFrames("Other done")],
        },
      });
      try {
        const parentSession = await t.runtime.sessions.create();
        const first = await t.startIn(parentSession, "PARENT-TASK: make a session", "first");
        await first.ended;
        const made = (await t.runtime.sessions.open(mintRef("session", createdBy(first.events, "create"))))!;
        await (await t.startIn(made, "CHILD-A: execute once", "made")).ended;
        const bystander = await t.runtime.sessions.create();
        await t.runtime.shutdown();
        // The link table cannot be listed when the Runtime opens: no edge is known, every tree counts as unplaced.
        failLinks = true;
        await t.crash();
        failLinks = false;
        // A purge reads the table back: its edges go in first, then "every tree" is let go.
        const toPurge = (await t.runtime.sessions.open(bystander.ref))!;
        await toPurge.purge(await toPurge.previewPurge());
        // An unrelated tree writes again...
        const other = await t.startIn(await t.runtime.sessions.create(), "OTHER-TASK: write", "other");
        await other.ended;
        expect(resultOf(other.events, "other-write")).toMatchObject({ outcome: "returned" });
        // ...but the made session still hangs under its creator: its unknown write still pauses the creator's tree (floor #3).
        const next = await t.startIn((await t.runtime.sessions.open(parentSession.ref))!, "PARENT-TASK: try writing", "next");
        await next.ended;
        expect(resultOf(next.events, "parent-write")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        expect(t.ran).toEqual(["a.mjs", "o.mjs"]);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);

    it.each(["version", "readable"])("does not clear a repaired subagent registry row after %s changes", async mode => {
      let inner!: PrologueHost, refuse = false;
      const t = await pausedTree({
        unknown: [], host: given => {
          inner = given;
          return { storage: new Proxy(given.storage, { get(target, name) {
            if (name === "readSecure") return async (input: Parameters<typeof target.readSecure>[0]) => {
              if (refuse && input.kind.endsWith("~subagents")) throw createPrologueError("STORAGE_ENCRYPTION_UNAVAILABLE", "cannot authenticate", { bodyRejected: true });
              return target.readSecure(input);
            };
            const value = Reflect.get(target, name);
            return typeof value === "function" ? value.bind(target) : value;
          } }) };
        },
        script: { parent: [callFrames("child", "dispatch-subagent", { instruction: "CHILD-A: inspect", tools: [], idempotencyKey: "child" }), sayFrames("Done")],
          a: [sayFrames("Done")], b: [], other: [] },
      });
      try {
        await (await t.startIn(await t.runtime.sessions.create(), "PARENT-TASK: delegate", "parent")).ended;
        await t.runtime.shutdown();
        const kind = "paused-tree~subagents";
        const [row] = (await inner.storage.list({ kind })).records;
        const key = { kind, id: row!.id }, good = await inner.storage.readSecure(key);
        if (mode === "version") await inner.storage.commit({ ...key, expectedVersion: row!.version, metadata: row!.metadata, secureBody: Uint8Array.of(1) });
        else refuse = true;
        await t.crash();
        expect(t.runtime.subagents.unreadable?.()).toHaveLength(1);
        refuse = false;
        if (mode === "version") await inner.storage.commit({ ...key, expectedVersion: row!.version + 1, metadata: row!.metadata, secureBody: good });
        await expect(t.runtime.subagents.clearUnreadable!(key.id)).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
        expect(await inner.storage.readSecure(key)).toEqual(good);
        await t.restart();
        expect(t.runtime.subagents.list()).toHaveLength(1);
      } finally { await t.runtime.shutdown(); }
    });

    it("a subagent row that cannot be read tightens instead of dropping the edge, is listed with an exit, and the store being unavailable still refuses to open (R4-10 review round 2, M3)", async () => {
      let inner!: PrologueHost;
      let failSubagents = false;
      const t = await pausedTree({
        unknown: ["a.mjs"],
        host: (given) => {
          inner = given;
          return {
            storage: new Proxy(given.storage, {
              get(target, key) {
                if (key === "list") {
                  return async (input: Parameters<PrologueHost["storage"]["list"]>[0]) => {
                    if (failSubagents && input.kind.endsWith("~subagents")) throw createPrologueError("STORAGE_UNAVAILABLE", "The store is not available right now.");
                    return target.list(input);
                  };
                }
                const value = Reflect.get(target, key) as unknown;
                return typeof value === "function" ? (value as (...args: never[]) => unknown).bind(target) : value;
              },
            }),
          };
        },
        script: {
          parent: [
            callFrames("dispatch-a", "dispatch-subagent", { instruction: "CHILD-A: execute once", tools: ["run-command"], idempotencyKey: "a", maxTurns: 2 }),
            sayFrames("Parent done"),
          ],
          a: [callFrames("a-write", "run-command", commandArgs("a.mjs"))],
          b: [],
          other: [callFrames("other-write", "run-command", commandArgs("o.mjs")), sayFrames("Other held"),
            callFrames("other-write", "run-command", commandArgs("o.mjs")), sayFrames("Other done")],
        },
      });
      try {
        await (await t.startIn(await t.runtime.sessions.create(), "PARENT-TASK: delegate", "parent")).ended;
        const [unknown] = t.runtime.effects.openEffects();
        expect(unknown).toBeDefined();
        await t.runtime.shutdown();
        // The store cannot list the subagent registry: that is not one bad row, the Runtime does not open (as before).
        failSubagents = true;
        await expect(t.crash()).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
        failSubagents = false;
        // One row's body is torn: the Runtime opens, the row is named.
        const kind = "paused-tree~subagents";
        const [row] = (await inner.storage.list({ kind })).records.filter((one) => !one.tombstoned);
        await inner.storage.commit({ kind, id: row!.id, expectedVersion: row!.version, metadata: row!.metadata, secureBody: new TextEncoder().encode("{not json") });
        await t.crash();
        expect(t.runtime.subagents.unreadable?.()).toEqual([expect.objectContaining({ record: row!.id })]);
        expect(t.runtime.ledgerFailures.some((one) => one.kind === "stored-row-skipped" && (one.detail ?? "").includes("stored subagent"))).toBe(true);
        // Which tree the lost child hung under is unknown, so its unknown write holds every tree's writes (floor #3).
        const other = await t.startIn(await t.runtime.sessions.create(), "OTHER-TASK: write", "other-1");
        await other.ended;
        expect(resultOf(other.events, "other-write")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        // The exit refuses while a write that may be the lost child's is still unknown; reconcile it first.
        await expect(t.runtime.subagents.clearUnreadable!(row!.id)).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
        await t.runtime.effects.reconcile(unknown!.ref, { kind: "known-not-happened", why: "checked by hand" });
        await t.runtime.subagents.clearUnreadable!(row!.id);
        await t.runtime.subagents.clearUnreadable!(row!.id);
        expect(t.runtime.subagents.unreadable?.()).toEqual([]);
        const after = await t.startIn(await t.runtime.sessions.create(), "OTHER-TASK: write", "other-2");
        await after.ended;
        expect(resultOf(after.events, "other-write")).toMatchObject({ outcome: "returned" });
        // Gone on disk too.
        await t.crash();
        expect(t.runtime.subagents.unreadable?.()).toEqual([]);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);

    it("a lost child's own child still holds an unknown write: clearing the lost row is refused by the tree root, and passes after reconcile (R4-10 review round 3, M-A)", async () => {
      let inner!: PrologueHost;
      const t = await pausedTree({
        unknown: ["a.mjs"], configuredDepth: 2,
        host: (given) => { inner = given; return {}; },
        script: {
          parent: [
            callFrames("dispatch-a", "dispatch-subagent", { instruction: "CHILD-A: delegate the command", tools: ["dispatch-subagent", "run-command"], idempotencyKey: "a", maxTurns: 3 }),
            sayFrames("Parent done"),
          ],
          a: [callFrames("dispatch-g", "dispatch-subagent", { instruction: "CHILD-B: execute once", tools: ["run-command"], idempotencyKey: "g", maxTurns: 2 }), sayFrames("Middle done")],
          b: [callFrames("g-write", "run-command", commandArgs("a.mjs"))],
          other: [callFrames("too-deep", "dispatch-subagent", { instruction: "CHILD-B: deeper", tools: [], idempotencyKey: "deeper" }), sayFrames("Done")],
        },
      });
      try {
        const parent = await t.runtime.sessions.create();
        await (await t.startIn(parent, "PARENT-TASK: delegate", "parent")).ended;
        const [unknown] = t.runtime.effects.openEffects();
        expect(unknown).toBeDefined();
        const middle = t.runtime.subagents.list().find((one) => one.parentSession.id === parent.ref.id)!;
        const grand = t.runtime.subagents.list().find((one) => one.parentSession.id === middle.session.id)!;
        expect(grand).toBeDefined();
        expect(unknown!.proposal.origin?.session).toBe(grand.session.id);
        await t.runtime.shutdown();
        // The middle child's row is torn; the grandchild's row still reads, so its own lineage looks known.
        const kind = "paused-tree~subagents";
        const row = (await inner.storage.list({ kind })).records
          .find((one) => !one.tombstoned && (one.metadata as { readonly rowId?: string }).rowId === middle.ref.id);
        await inner.storage.commit({ kind, id: row!.id, expectedVersion: row!.version, metadata: row!.metadata, secureBody: new TextEncoder().encode("{not json") });
        await t.crash();
        expect(t.runtime.subagents.unreadable?.()).toEqual([expect.objectContaining({ record: row!.id })]);
        expect(t.runtime.subagents.list().some((one) => one.ref.id === grand.ref.id)).toBe(true);
        // The grandchild's tree root is the lost child, whose place is unknown: its open write refuses the clear (floor #3).
        await expect(t.runtime.subagents.clearUnreadable!(row!.id)).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
        expect(t.runtime.subagents.unreadable?.()).toHaveLength(1);
        await t.runtime.effects.reconcile(unknown!.ref, { kind: "known-not-happened", why: "checked by hand" });
        await t.runtime.subagents.clearUnreadable!(row!.id);
        expect(t.runtime.subagents.unreadable?.()).toEqual([]);
        await t.restart();
        const third = await t.startIn((await t.runtime.sessions.open(grand.session))!, "OTHER-TASK: delegate", "new");
        await third.ended;
        expect(resultOf(third.events, "too-deep")).toMatchObject({ errorCode: "SUBAGENT_LIMIT_EXCEEDED" });
        expect(t.runtime.subagents.list()).toHaveLength(1);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);
  });

  describe("purging a session deletes its session-tree links (113-7 R5)", () => {
    const linkRows = async (runtime: Awaited<ReturnType<typeof openForInspection>>) =>
      (await hostRows(runtime).list({ kind: "session-links" })).records.length;

    it("purging the creator deletes the link rows of the sessions it made: after a restart they are their own trees", async () => {
      const t = await pausedTree({
        unknown: ["a.mjs"],
        script: {
          parent: [
            callFrames("dispatch-b", "dispatch-subagent", { instruction: "CHILD-B: make a session", tools: ["session-create"], idempotencyKey: "b", maxTurns: 3 }),
            sayFrames("Parent done"),
            callFrames("parent-write", "run-command", commandArgs("parent.mjs")),
            sayFrames("Parent wrote"),
          ],
          a: [callFrames("a-write", "run-command", commandArgs("a.mjs"))],
          b: [callFrames("create", "session-create", {}), sayFrames("B made one")],
          other: [],
        },
      });
      try {
        const parentSession = await t.runtime.sessions.create();
        const parent = await t.startIn(parentSession, "PARENT-TASK: delegate", "parent");
        expect((await parent.ended).type).toBe("completed");
        // The subagent made a session: one link row, hanging it under the subagent (and so under the parent's tree).
        const b = t.runtime.subagents.list().find((one) => one.key.endsWith("b"))!;
        const bEvents = await (await t.runtime.sessions.open(b.session))!.replay(b.run);
        const made = /^session (\S+)$/u.exec(resultOf(bEvents, "create")?.text ?? "")?.[1];
        expect(made, resultOf(bEvents, "create")?.text).toEqual(expect.any(String));
        expect(await linkRows(t.runtime)).toBe(1);
        // The App purges the subagent's session (the creator): its link rows go too, nothing is left behind.
        const creator = (await t.runtime.sessions.open(b.session))!;
        await creator.purge(await creator.previewPurge());
        expect(await linkRows(t.runtime)).toBe(0);
        await t.restart();
        expect(await linkRows(t.runtime)).toBe(0);
        // The made session is its own tree now: its unknown write does not pause the parent's tree.
        const child = await t.startIn((await t.runtime.sessions.open(mintRef("session", made!)))!, "CHILD-A: execute once", "made");
        expect((await child.ended).type).toBe("failed");
        expect(t.runtime.effects.openEffects()).toHaveLength(1);
        const next = await t.startIn((await t.runtime.sessions.open(parentSession.ref))!, "PARENT-TASK: write", "next");
        expect((await next.ended).type).toBe("completed");
        expect(resultOf(next.events, "parent-write")).toMatchObject({ outcome: "returned" });
        expect(t.ran).toEqual(["a.mjs", "parent.mjs"]);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);

    it("purging a made session deletes its own link row and leaves its siblings' rows", async () => {
      const t = await pausedTree({
        unknown: [],
        script: {
          parent: [callFrames("create-1", "session-create", {}), callFrames("create-2", "session-create", {}), sayFrames("Made two")],
          a: [], b: [], other: [],
        },
      });
      try {
        const parent = await t.startIn(await t.runtime.sessions.create(), "PARENT-TASK: make two", "parent");
        expect((await parent.ended).type).toBe("completed");
        expect(await linkRows(t.runtime)).toBe(2);
        const first = (await t.runtime.sessions.open(mintRef("session", /^session (\S+)$/u.exec(resultOf(parent.events, "create-1")?.text ?? "")![1]!)))!;
        await first.purge(await first.previewPurge());
        expect(await linkRows(t.runtime)).toBe(1);
        await t.restart();
        expect(await linkRows(t.runtime)).toBe(1);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);
  });

  describe("the chain's own dispatch hold covers every route to dispatch (H1 verify)", () => {
    it("an auto-allowed owner-gated write held by a slow tool-before hook while the tree pauses is cancelled, never dispatched", async () => {
      let parentId = "";
      const afterHook = gate();
      const childGo = gate();
      let hookReached!: () => void;
      const reached = new Promise<void>((resolve) => { hookReached = resolve; });
      const t = await pausedTree({
        unknown: ["a.mjs"],
        hold: (who, nth) => (who === "a" && nth === 0 ? childGo.opened : undefined),
        script: {
          parent: [
            callFrames("dispatch-a", "dispatch-subagent", { instruction: "CHILD-A: execute once", tools: ["run-command"], idempotencyKey: "a", background: true, maxTurns: 2 }),
            callFrames("parent-write", "run-command", commandArgs("parent.mjs")),
            sayFrames("Parent done"),
          ],
          a: [callFrames("a-write", "run-command", commandArgs("a.mjs"))],
          b: [],
          other: [],
        },
      });
      try {
        // The parent's command is held in a slow tool-before hook; the child's passes straight through.
        t.runtime.hooks.register({ id: "slow-review", event: "tool-before", toolFilter: ["run-command"], handler: async (context) => {
          if (context.origin?.session === parentId) { hookReached(); await afterHook.opened; }
          return { kind: "allow" };
        } });
        const parentSession = await t.runtime.sessions.create();
        parentId = parentSession.ref.id;
        const parent = await t.startIn(parentSession, "PARENT-TASK: delegate", "parent");
        await reached;
        // While the hook thinks, the child's write goes unknown.
        childGo.open();
        await until(() => t.runtime.effects.openEffects().length === 1);
        afterHook.open();
        expect((await parent.ended).type).toBe("completed");
        expect(resultOf(parent.events, "parent-write")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        expect(t.ran).toEqual(["a.mjs"]);
        const recovery = await t.runtime.effects.readRecovery();
        expect(recovery.effects.filter((one) => one.proposal.origin?.session === parentId).map((one) => one.state)).toEqual(["cancelled"]);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);

    it("an approved write waiting on its file lease while the tree pauses is cancelled, never dispatched", async () => {
      let parentId = "";
      const childGo = gate();
      const leaseGo = gate();
      const patched: string[] = [];
      let leaseReached!: () => void;
      const atLease = new Promise<void>((resolve) => { leaseReached = resolve; });
      const t = await pausedTree({
        unknown: ["a.mjs"],
        hold: (who, nth) => (who === "a" && nth === 0 ? childGo.opened : undefined),
        host: (inner) => ({
          async acquireLease(lease) {
            if (lease.resource.includes("out.txt")) { leaseReached(); await leaseGo.opened; }
            return inner.acquireLease(lease);
          },
          async applyPatch(proposal) {
            patched.push(proposal.path);
            return inner.applyPatch(proposal);
          },
        }),
        script: {
          parent: [
            callFrames("dispatch-a", "dispatch-subagent", { instruction: "CHILD-A: execute once", tools: ["run-command"], idempotencyKey: "a", background: true, maxTurns: 2 }),
            callFrames("parent-write", "write", { path: "out.txt", text: "parent output\n" }),
            sayFrames("Parent done"),
          ],
          a: [callFrames("a-write", "run-command", commandArgs("a.mjs"))],
          b: [],
          other: [],
        },
      });
      try {
        const parentSession = await t.runtime.sessions.create();
        parentId = parentSession.ref.id;
        const parent = await t.startIn(parentSession, "PARENT-TASK: delegate", "parent");
        await atLease;
        // Approved and queued for the file lease; meanwhile the child's write goes unknown.
        childGo.open();
        await until(() => t.runtime.effects.openEffects().length === 1);
        leaseGo.open();
        expect((await parent.ended).type).toBe("completed");
        expect(resultOf(parent.events, "parent-write")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        expect(patched).toEqual([]);
        const recovery = await t.runtime.effects.readRecovery();
        expect(recovery.effects.filter((one) => one.proposal.origin?.session === parentId).map((one) => one.state)).toEqual(["cancelled"]);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);

    it("a crashed child with no reliable terminal and no unknown write does not block the parent's next run (it would have no reconcile exit)", async () => {
      // The child's model call hangs until the end of the test (the "crash" leaves it hanging in the old process).
      const childHangs = gate();
      const t = await pausedTree({
        unknown: [],
        hold: (who) => (who === "a" ? childHangs.opened : undefined),
        script: {
          parent: [
            callFrames("dispatch-a", "dispatch-subagent", { instruction: "CHILD-A: think for a long time", tools: ["run-command"], idempotencyKey: "a", background: true, maxTurns: 2 }),
            sayFrames("Parent done"),
          ],
          a: [sayFrames("never served")],
          b: [],
          other: [],
        },
      });
      const first = t.runtime;
      try {
        const session = await t.runtime.sessions.create();
        const one = await t.startIn(session, "PARENT-TASK: delegate", "one");
        expect((await one.ended).type).toBe("completed");
        await until(() => t.runtime.subagents.list().length === 1);
        // The process dies with the child mid-run: no terminal on disk for it, and no write of its in flight.
        await t.crash();
        // No unknown write: the child is settled as failed (RUN_INTERRUPTED), not left in reconciliation (OM-O02).
        expect(t.runtime.subagents.list()[0]?.state).toBe("failed");
        expect(t.runtime.effects.openEffects()).toEqual([]);
        const reopened = (await t.runtime.sessions.open(session.ref))!;
        // The next run on the parent session is admitted (it used to be refused with EFFECT_RECONCILE_REQUIRED for ever).
        const two = await t.startIn(reopened, "PARENT-TASK: carry on", "two");
        expect(two.run.ref.id).toEqual(expect.any(String));
      } finally {
        childHangs.open();
        await t.runtime.shutdown();
        await first.shutdown().catch(() => undefined);
      }
    }, 20_000);

    it.each(["crash", "shutdown"] as const)("P→C→G %s with the grandchild's write unknown: the parent still sees the unresolved write (floor #3)", async mode => {
      // C's next model call hangs until the end of the test: the crash cuts C's run off after its child's write went out unknown.
      const middleHangs = gate();
      const t = await pausedTree({
        unknown: ["a.mjs"],
        hold: (who, nth) => (who === "a" && nth === 1 ? middleHangs.opened : undefined),
        host: () => ({ async cancelModelNetwork() { middleHangs.open(); } }),
        script: {
          parent: [
            callFrames("dispatch-a", "dispatch-subagent", { instruction: "CHILD-A: delegate the command", tools: ["dispatch-subagent", "run-command"], idempotencyKey: "a", background: true, maxTurns: 3 }),
            sayFrames("Parent done"),
          ],
          a: [callFrames("dispatch-g", "dispatch-subagent", { instruction: "CHILD-B: execute once", tools: ["run-command"], idempotencyKey: "g", maxTurns: 2 }), sayFrames("never served")],
          b: [callFrames("g-write", "run-command", commandArgs("a.mjs"))],
          other: [],
        },
      });
      const first = t.runtime;
      try {
        const session = await t.runtime.sessions.create();
        const one = await t.startIn(session, "PARENT-TASK: delegate", "one");
        expect((await one.ended).type).toBe("completed");
        await until(() => t.ran.includes("a.mjs") && t.bodies.filter((one) => one.who === "a").length === 2);
        if (mode === "shutdown") await t.restart(); else await t.crash();
        const [ref] = t.runtime.boards.refs();
        const step = t.runtime.boards.get(ref!).nodes.find((node) => node.id === "root.a")!;
        const parent = t.runtime.boards.get(ref!).nodes.find(node => node.id === "root");
        expect(t.runtime.subagents.list().find(child => child.parentSession.id === session.ref.id)?.state).toBe("reconcile-required");
        expect(t.runtime.effects.openEffects()).toHaveLength(1);
        if (mode === "crash") {
          expect(step.state).toBe("needs-reconciliation");
          expect(step.attempts.at(-1)).toMatchObject({ state: "needs-reconciliation", reason: { code: "RUN_INTERRUPTED" } });
          expect(step.assignee).not.toEqual(session.ref);
        } else {
          // Cancellation settled C's attempt, but G's write still needs a decision. Keep the parent follow-up.
          expect(parent?.continuation?.state).toBe("eligible");
          expect(step.attempts.at(-1)).toMatchObject({ state: "settled", reason: { code: "RUN_CANCELLED" } });
        }
        await expect(t.runtime.boards.retry({ ref: ref!, expectedVersion: t.runtime.boards.get(ref!).version, nodeId: "root.a", note: "", atMs: 1 }))
          .rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
        expect(t.ran).toEqual(["a.mjs"]);
      } finally {
        middleHangs.open();
        await t.runtime.shutdown();
        await first.shutdown().catch(() => undefined);
      }
    }, 20_000);
  });

  describe("tree pause: shadows and retries (H1 final verify)", () => {
    it("session-send answered by the App's own executor is an outward write and is paused", async () => {
      const t = await pausedTree({
        unknown: ["a.mjs"],
        script: {
          parent: [
            callFrames("dispatch-b", "dispatch-subagent", { instruction: "CHILD-B: look around", tools: ["run-command"], idempotencyKey: "b", maxTurns: 2 }),
            callFrames("dispatch-a", "dispatch-subagent", { instruction: "CHILD-A: execute once", tools: ["run-command"], idempotencyKey: "a", maxTurns: 2 }),
            sayFrames("Parent done"),
          ],
          a: [callFrames("a-write", "run-command", commandArgs("a.mjs"))],
          b: [
            sayFrames("B looked"),
            callFrames("app-send", "session-send", { to: "anyone", kind: "notice", body: "hello", idempotencyKey: "app-send" }),
            sayFrames("B done"),
          ],
          other: [],
        },
      });
      try {
        const parent = await t.startIn(await t.runtime.sessions.create(), "PARENT-TASK: delegate", "parent");
        await parent.ended;
        expect(t.runtime.effects.openEffects()).toHaveLength(1);
        const b = t.runtime.subagents.list().find((one) => one.key.endsWith("b"))!;
        // B's next run hands its tools to the App's executor: a session-send it answers is not the built-in delivery.
        let sent = 0;
        const bSession = (await t.runtime.sessions.open(b.session))!;
        const started = await t.runtime.startAgentRun({ ...(await bound(t.runtime, bSession)),
          agent: { idempotencyKey: "b-again", mode: "build", budget: { maxTurns: 10 } },
          runTool: async () => { sent += 1; return "sent through the App's mail"; },
          start: { protocol: "openai-compatible", endpoint: "https://example.com/v1/chat/completions", model: "fixture",
            credentialRef: (await t.runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("k") } })).ref,
            messages: [{ role: "user", text: "CHILD-B: tell someone" }] } });
        const events: ModelEvent[] = [];
        await new Promise<void>((resolve) => started.run.subscribe((event) => { events.push(event); if (isTerminalEventType(event.type)) resolve(); }));
        expect(resultOf(events, "app-send")).toMatchObject({ outcome: "failed", errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        expect(sent).toBe(0);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);

    it("a write cancelled by the hold can be made again in the same Run once the App reconciles", async () => {
      let parentId = "";
      const childGo = gate();
      const leaseGo = gate();
      const reconciled = gate();
      const patched: string[] = [];
      let leaseReached!: () => void;
      const atLease = new Promise<void>((resolve) => { leaseReached = resolve; });
      let leases = 0;
      const t = await pausedTree({
        unknown: ["a.mjs"],
        hold: (who, nth) => (who === "a" && nth === 0 ? childGo.opened : who === "parent" && nth === 2 ? reconciled.opened : undefined),
        host: (inner) => ({
          async acquireLease(lease) {
            if (lease.resource.includes("out.txt") && (leases += 1) === 1) { leaseReached(); await leaseGo.opened; }
            return inner.acquireLease(lease);
          },
          async applyPatch(proposal) {
            patched.push(proposal.path);
            return inner.applyPatch(proposal);
          },
        }),
        script: {
          parent: [
            callFrames("dispatch-a", "dispatch-subagent", { instruction: "CHILD-A: execute once", tools: ["run-command"], idempotencyKey: "a", background: true, maxTurns: 2 }),
            callFrames("parent-write", "write", { path: "out.txt", text: "parent output\n" }),
            // Same write, same arguments, same Run, after the App reconciled.
            callFrames("parent-write-again", "write", { path: "out.txt", text: "parent output\n" }),
            sayFrames("Parent done"),
          ],
          a: [callFrames("a-write", "run-command", commandArgs("a.mjs"))],
          b: [],
          other: [],
        },
      });
      try {
        const parentSession = await t.runtime.sessions.create();
        parentId = parentSession.ref.id;
        const parent = await t.startIn(parentSession, "PARENT-TASK: delegate", "parent");
        await atLease;
        childGo.open();
        await until(() => t.runtime.effects.openEffects().length === 1);
        const unknown = t.runtime.effects.openEffects()[0]!;
        leaseGo.open();
        await until(() => resultOf(parent.events, "parent-write") !== undefined);
        expect(resultOf(parent.events, "parent-write")).toMatchObject({ errorCode: "EFFECT_PAUSED_FOR_RECONCILE" });
        await t.runtime.effects.reconcile(unknown.ref, { kind: "known-not-happened", why: "nothing changed" });
        reconciled.open();
        expect((await parent.ended).type).toBe("completed");
        expect(resultOf(parent.events, "parent-write-again")).toMatchObject({ outcome: "returned" });
        expect(patched).toEqual(["out.txt"]);
        const states = (await t.runtime.effects.readRecovery()).effects.filter((one) => one.proposal.origin?.session === parentId).map((one) => one.state);
        expect(states.sort()).toEqual(["cancelled", "completed"]);
      } finally { await t.runtime.shutdown(); }
    }, 20_000);
  });

  function restored(id: string, parent: string, state: SubagentHandle["state"], workspace = false): SubagentHandle {
    return { ref: mintRef("subagent", id), key: id, parent, parentSession: mintRef("session", parent), parentRun: mintRef("run", parent), session: mintRef("session", id), run: mintRef("run", id), state, startedAtMs: 1,
      ...(workspace ? { workspace: { id: "isolated", rootRef: mintRef("authorized-root", "root") } } : {}) };
  }

  describe("restored subtree projection", () => {
    it("keeps the ancestor workspace occupied when a descendant has no reliable terminal even without an open Effect", async () => {
      const registry = createSubagentRegistry({ newId: () => "new", now: async () => 0, sleep: async () => {} });
      const middle = restored("middle", "root-parent", "completed", true);
      registry.restore({ handle: middle, report: { sessionRef: middle.session, state: "completed", summary: "finished", refs: [], terminal: true } });
      registry.restore({ handle: restored("grand", "middle", "reconcile-required") });
      expect(registry.get(middle.ref)?.state).toBe("reconcile-required");
      let made = false;
      await expect(registry.claim({ key: "other", parent: "other-parent", parentSession: mintRef("session", "other-parent"), parentRun: mintRef("run", "other-parent"), workspace: middle.workspace! }, async () => { made = true; throw new Error("must not dispatch"); })).rejects.toMatchObject({ code: "SUBAGENT_ROOT_OCCUPIED" });
      expect(made).toBe(false);
    });

    it("releases current uncertainty after reconciliation while preserving the historical error report", async () => {
      let unknown = true;
      const registry = createSubagentRegistry({ newId: () => "new", now: async () => 0, sleep: async () => {}, unknownWriteSessions: () => new Set(unknown ? ["child"] : []) });
      const child = restored("child", "parent", "failed", true);
      const report: SubagentReport = { sessionRef: child.session, state: "failed", summary: "failed", refs: [], terminal: true, error: { code: "EFFECT_RECONCILE_REQUIRED" } };
      registry.restore({ handle: child, report });
      expect(registry.get(child.ref)?.state).toBe("reconcile-required");
      unknown = false;
      registry.refreshCurrentProjection();
      const result = await registry.wait({ mode: "all", timeoutMs: 0 });
      expect(result.settled[0]?.handle.state).toBe("failed");
      expect(result.settled[0]?.report.error?.code).toBe("EFFECT_RECONCILE_REQUIRED");
      const next = await registry.claim({ key: "next", parent: "other", parentSession: mintRef("session", "other"), parentRun: mintRef("run", "other"), workspace: child.workspace! }, async () => ({
        session: mintRef("session", "next"), run: mintRef("run", "next"),
        controls: { settled: Promise.resolve({ ...report, sessionRef: mintRef("session", "next"), state: "completed" as const }), cancel: async () => {}, steer: () => {} },
      }));
      expect(next.session.id).toBe("next");
    });

    it("holds a completed parent's root until its live grandchild settles", async () => {
      const registry = createSubagentRegistry({ newId: () => "next", now: async () => 0, sleep: async () => {} });
      let finish!: (report: SubagentReport) => void;
      const settled = new Promise<SubagentReport>(resolve => { finish = resolve; });
      await registry.claim({ key: "grand", parent: "middle", parentSession: mintRef("session", "middle"), parentRun: mintRef("run", "middle") }, async () => ({
        session: mintRef("session", "grand"), run: mintRef("run", "grand"), controls: { settled, cancel: async () => {}, steer: () => {} },
      }));
      const middle = restored("middle", "root-parent", "completed", true);
      registry.restore({ handle: middle, report: { sessionRef: middle.session, state: "completed", summary: "done", refs: [], terminal: true } });
      const request = { key: "competing", parent: "other", parentSession: mintRef("session", "other"), parentRun: mintRef("run", "other"), workspace: middle.workspace! };
      let attempts = 0;
      const make = async () => { attempts += 1; return { session: mintRef("session", "next-child"), run: mintRef("run", "next-child"), controls: { settled: Promise.resolve({ sessionRef: mintRef("session", "next-child"), state: "completed" as const, summary: "done", refs: [], terminal: true }), cancel: async () => {}, steer: () => {} } }; };
      await expect(registry.claim(request, make)).rejects.toMatchObject({ code: "SUBAGENT_ROOT_OCCUPIED" });
      expect(attempts).toBe(0);
      expect(registry.get(middle.ref)?.state).toBe("completed");
      finish({ sessionRef: mintRef("session", "grand"), state: "completed", summary: "done", refs: [], terminal: true });
      await registry.wait({ mode: "all", timeoutMs: 100 });
      expect((await registry.claim(request, make)).session.id).toBe("next-child");
      expect(attempts).toBe(1);
    });
  });
});

describe("subagent-recovery-projection", () => {
  const child: SubagentHandle = { ref: mintRef("subagent", "child"), key: "kid", parent: "parent", parentSession: mintRef("session", "parent"), parentRun: mintRef("run", "parent"),
    session: mintRef("session", "child"), run: mintRef("run", "old"), state: "reconcile-required", startedAtMs: 1,
    authority: { board: mintRef("task-board", "board"), node: "kid", generation: 7 }, attempts: [mintRef("run", "first"), mintRef("run", "old")] };
  const report: SubagentReport = { sessionRef: child.session, state: "failed", summary: "original result", refs: [], terminal: true };
  const registry = () => createSubagentRegistry({ newId: () => "id", now: async () => 0, sleep: async () => {} });
  const row: StoredSubagent = { id: "child", key: "kid", parent: "parent", parentSessionId: "parent", parentSessionRevision: 1, parentRunId: "parent", parentRunRevision: 1,
    sessionId: "child", sessionRevision: 1, runId: "old", runRevision: 1, state: "running", startedAtMs: 1 };

  it("SAI-06/10: recovered terminal fills only the exact inactive attempt and preserves current authority and original report", () => {
    const owner = registry(); owner.restore({ handle: child });
    const staleMetadata = { ...child, authority: { ...child.authority!, generation: 1 }, attempts: [] };
    expect(owner.recoverTerminal(staleMetadata, report)).toBe(true);
    expect(owner.get(child.ref)?.authority).toEqual(child.authority); expect(owner.get(child.ref)?.attempts).toEqual(child.attempts);
    expect(owner.recoverTerminal(child, { ...report, summary: "replacement" })).toBe(false);
    expect(owner.reportOf(child.ref)).toEqual(report);
    owner.restore({ handle: { ...child, state: "running" }, live: true });
    expect(owner.recoverTerminal(child, report)).toBe(false); expect(owner.get(child.ref)?.state).toBe("running");
    owner.restore({ handle: child });
    expect(owner.recoverTerminal({ ...child, parentRun: mintRef("run", "wrong") }, report)).toBe(false);
    expect(owner.reportOf(child.ref)).toBeUndefined();
  });

  it("SAI-08/10: delayed recovered replay cannot replace a new attempt; unavailable history cannot manufacture a report", async () => {
    const owner = registry(); owner.restore({ handle: child });
    let release!: () => void, entered!: () => void;
    const waiting = new Promise<void>(resolve => { entered = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    const refresh = refreshClosedSubagentRuns({ rows: [row], registry: owner, sessionId: "child", maxSummaryChars: 100,
      openSession: async () => ({ ref: child.session, replay: async () => { entered(); await held; return [{ type: "completed" }]; } }) });
    await waiting;
    const current = mintRef("run", "new");
    const controls = { settled: new Promise<never>(() => {}), cancel: async () => {}, steer: () => {} };
    const attempt = owner.prepareAttempt(child.ref, current, controls);
    await attempt.pending;
    attempt.accept(controls);
    release(); await refresh;
    expect(owner.get(child.ref)?.run).toEqual(current); expect(owner.reportOf(child.ref)).toBeUndefined();
    owner.restore({ handle: child });
    await refreshClosedSubagentRuns({ rows: [row], registry: owner, sessionId: "child", maxSummaryChars: 100,
      openSession: async () => ({ ref: child.session, replay: async () => { throw new Error("history unavailable"); } }) });
    expect(owner.get(child.ref)?.state).toBe("reconcile-required"); expect(owner.reportOf(child.ref)).toBeUndefined();
  });

  it("SAI-10: a running grandchild behind a completed direct child prevents parking", async () => {
    const completed = { ...child, state: "completed" as const };
    const grandchild = { ...child, ref: mintRef("subagent", "grand"), parentSession: child.session, session: mintRef("session", "grand"), state: "running" as const };
    const ids = sessionTreeDescendants("parent", [grandchild, completed]);
    expect([...ids]).toEqual(["parent", "child", "grand"]);
    let seals = 0;
    const parked = await parkWaitingRuns({ live: new Set([{ ref: child.parentRun, state: "running" }]),
      liveRuns: new Map([[child.parentRun.id, { session: "parent", startedAtMs: 1 }]]),
      runSeals: new Map([[child.parentRun.id, async () => { seals++; throw new Error("must not seal an ancestor with live work"); }]]),
      effects: { openEffects: () => [], pendings: { readByOrigin: async () => [{ ref: mintRef("pending", "question"), state: "open", kind: "text" }], hasLiveWaiter: () => true } },
      subagents: { list: () => [grandchild, completed] }, background: { list: () => [] },
    } as unknown as Parameters<typeof parkWaitingRuns>[0]);
    expect(parked).toEqual([]); expect(seals).toBe(0);
  });

  it("R4-10: an unknown write in a session the model made under the child (session-create / session-fork) projects the child as reconcile-required, like the board does", () => {
    const unknownIn = new Set(["made"]);
    const links: { session: { id: string }; parentSession: { id: string } }[] = [];
    const owner = createSubagentRegistry({ newId: () => "id", now: async () => 0, sleep: async () => {},
      unknownWriteSessions: () => unknownIn, treeEdges: () => links });
    owner.restore({ handle: { ...child, state: "completed" }, report: { ...report, state: "completed" } });
    // Without the model-created edge the write is in a tree of its own.
    expect(owner.get(child.ref)?.state).toBe("completed");
    links.push({ session: { id: "made" }, parentSession: { id: "child" } });
    owner.refreshCurrentProjection();
    expect(owner.get(child.ref)?.state).toBe("reconcile-required");
    // Reconciled: the projection goes back to the child's own terminal.
    unknownIn.clear();
    owner.refreshCurrentProjection();
    expect(owner.get(child.ref)?.state).toBe("completed");
  });
});

it("projects one live view of the tree per list and forgets it once the write is resolved", () => {
  const pending = new Set(["leaf"]);
  let reads = 0;
  const registry = createSubagentRegistry({ newId: () => "new", now: async () => 0, sleep: async () => {},
    unknownWriteSessions: () => pending,
    treeEdges: () => {
      ++reads;
      return [{ session: { id: "leaf" }, parentSession: { id: "nested" } }];
    } });
  for (const [sessionId, parent] of [["nested", "left"], ["right", "root"], ["left", "root"]] as const) {
    const session = mintRef("session", sessionId);
    registry.restore({ handle: { ref: mintRef("subagent", "sub-" + sessionId), parent, key: parent + "." + sessionId,
      parentSession: mintRef("session", parent), parentRun: mintRef("run", "run-" + parent), session, run: mintRef("run", "run-" + sessionId),
      startedAtMs: 1, state: "completed" },
      report: { state: "completed", sessionRef: session, summary: "done", refs: [], terminal: true } });
  }
  reads = 0;
  expect(registry.list().map(one => one.state)).toEqual(["reconcile-required", "completed", "reconcile-required"]);
  expect(reads).toBe(1);
  pending.clear();
  expect(registry.list().map(one => one.state)).toEqual(["completed", "completed", "completed"]);
  expect(registry.requiresReconciliation("root")).toBe(false);
});

describe("subagent-recovery-unknown", () => {
  /** 盘上那一行长什么样。字段名跟着 `StoredSubagent` 走。 */
  const row: StoredSubagent = {
    key: "child-1",
    id: "sub-1",
    parent: "run-parent",
    parentSessionId: "sess-parent",
    parentSessionRevision: 1,
    parentRunId: "run-parent",
    parentRunRevision: 1,
    startedAtMs: 1,
    sessionId: "sess-child",
    sessionRevision: 1,
    runId: "run-child",
    runRevision: 1,
    state: "running",
  };

  /** 一条回放得出「跑完了」的子会话。**空集那一路要走到这儿才算数。** */
  const finishedChild = {
    ref: mintRef("session", "sess-child", 1),
    replay: async (): Promise<readonly ModelEvent[]> => [
      { type: "text-delta", text: "did it" },
      { type: "completed" },
    ],
  };

  it("restores reverse-ordered chains without querying intermediate trees, then projects the complete tree", async () => {
    const depths = new Map<string, number>();
    let views = 0;
    const owner = createSubagentRegistry({ newId: () => "id", now: async () => 0, sleep: async () => {},
      unknownWriteSessions: () => { ++views; return new Set(["s300"]); } });
    const make = (sessionId: string, parentSessionId: string) => ({ ...row, sessionId, parentSessionId,
      id: "child-" + sessionId, runId: "run-" + sessionId, key: "key-" + sessionId });
    const chain = Array.from({ length: 300 }, (_, i) => make("s" + (300 - i), "s" + (299 - i)));
    await recoverSubagents({ rows: [...chain, make("sibling", "s0"), make("a", "b"), make("b", "a"), make("c", "b")],
      openSession: async ref => ({ ref, replay: finishedChild.replay }), restore: owner.restore,
      noteDepth: (id, depth) => depths.set(id, depth), effectsReadable: true, maxSummaryChars: 100, unfinishedRunIds: new Set() });
    expect([depths.get("s1"), depths.get("s120"), depths.get("s300"), depths.get("sibling")]).toEqual([1, 120, 300, 1]);
    expect([depths.get("a"), depths.get("b"), depths.get("c")]).toEqual([3, 3, 4]);
    const all = owner.list();
    expect(all.filter(one => one.state === "reconcile-required")).toHaveLength(300);
    expect(all.find(one => one.session.id === "sibling")?.state).toBe("completed");
    expect(views).toBe(1);
  });

  it("historical unknown-write markers follow only the affected attempts across further resumptions", async () => {
    const ref = mintRef("subagent", row.id);
    let stored: StoredSubagent = { ...row, state: "completed", attempts: [{ id: row.runId, revision: 1 }] };
    const load = async (unknown: boolean) => {
      const owner = createSubagentRegistry({ newId: () => "id", now: async () => 0, sleep: async () => {},
        unknownWriteSessions: () => new Set(unknown ? [row.sessionId] : []),
        store: { list: async () => [{ value: stored }], put: async ({ value }) => { stored = value; } } });
      await recoverSubagents({ rows: [stored], openSession: async () => finishedChild, restore: owner.restore,
        effectsReadable: true, maxSummaryChars: 100, unfinishedRunIds: new Set() });
      return owner;
    };
    const old = mintRef("run", row.runId), second = mintRef("run", "second"), last = mintRef("run", "last");
    const owner = await load(false);
    const complete = async (run: typeof old, uncertain: boolean) => {
      const report = { sessionRef: finishedChild.ref, refs: [], summary: "ok", terminal: true as const, state: "completed" as const,
        ...(uncertain && { reconcileRequired: true as const }) };
      const controls = { settled: Promise.resolve(report), steer() {}, cancel: async () => {} };
      owner.prepareAttempt(ref, run, controls).accept(controls);
      owner.recordContinuationEnd(ref, run, report);
      await owner.flush();
    };
    await complete(second, true);
    expect((await load(false)).reportOf(ref)?.reconcileRequired).toBe(true);
    await complete(last, false);
    const restored = await load(true);
    expect(restored.get(ref)?.state).toBe("reconcile-required");
    expect(restored.reportOf(ref)?.reconcileRequired).toBeUndefined();
    expect([old, second, last].map(run => restored.uncertainAtEnd(ref, run))).toEqual([false, true, false]);
  });

  it("a child cut off in the middle of a write says so to its parent once it is closed, after a restart too", async () => {
    const owner = createSubagentRegistry({ newId: () => "id", now: async () => 0, sleep: async () => {}, unknownWriteSessions: () => new Set() });
    const closed = (outcome: "unknown" | "completed") => async (): Promise<readonly ModelEvent[]> => [
      { type: "run-recovered", atMs: 1, transcript: "durable-prefix", operations: [{ effect_id: "e", kind: "exec", summary: "send", outcome }] },
      { type: "failed", error: createPrologueError(outcome === "unknown" ? "EFFECT_RECONCILE_REQUIRED" : "RUN_INTERRUPTED", "cut off") },
    ];
    const other = { ...row, id: "child-2", key: "key-2", sessionId: "sess-child-2", runId: "run-child-2" };
    await recoverSubagents({ rows: [row, other], restore: owner.restore, effectsReadable: true, maxSummaryChars: 100, unfinishedRunIds: new Set(),
      openSession: async (ref) => ({ ref, replay: closed(ref.id === row.sessionId ? "unknown" : "completed") }) });
    expect([row, other].map(one => owner.reportOf(mintRef("subagent", one.id))?.reconcileRequired)).toEqual([true, undefined]);
    // The letter to the parent is written from this mark.
    expect([row, other].map(one => owner.uncertainAtEnd(mintRef("subagent", one.id), mintRef("run", one.runId)))).toEqual([true, false]);
  });

  /**
   * **「那本账读不出来」和「那本账是空的」是两件事。**
   *
   * 空集说的是「Run 都走完了」；读不出来时那句话谁也不知道对不对，所以每一行去回放它自己那一跑：回放说跑完了就是跑完了，
   * 没有终态就是被截断。被截断的孩子不会自己复活：效果账读全了就收成失败（`RUN_INTERRUPTED`），子树里有没有未知写由
   * 登记表投影现查（113-7 `OM-O02`）；效果账读不全时说不清，照旧落对账。
   */
  describe("读不出未完成 Run 那本账时", () => {
    async function recoverWith(
      unfinishedRunIds: ReadonlySet<string> | "unknown",
      options: { readonly effectsReadable?: boolean; readonly child?: typeof finishedChild | undefined; readonly state?: StoredSubagent["state"]; readonly summaries?: string[] } = {},
    ) {
      const restored: { state: string; error?: string }[] = [];
      await recoverSubagents({
        rows: [{ ...row, state: options.state ?? row.state }],
        restore: entry => {
          if (entry.report !== undefined) options.summaries?.push(entry.report.summary);
          restored.push({ state: entry.handle.state, ...(entry.report?.error === undefined ? {} : { error: entry.report.error.code }) });
          return entry.handle;
        },
        openSession: async () => ("child" in options ? options.child : finishedChild),
        unfinishedRunIds,
        effectsReadable: options.effectsReadable ?? true,
        maxSummaryChars: 400,
      });
      return restored;
    }

    it("收成失败的回报只说结果读不出来、可能做了一部分，不叫父亲无条件重派（L6）", async () => {
      const summaries: string[] = [];
      expect(await recoverWith(new Set(["run-child"]), { summaries })).toEqual([{ state: "failed", error: "RUN_INTERRUPTED" }]);
      expect(summaries).toHaveLength(1);
      expect(summaries[0]).toContain("outcome could not be read");
      expect(summaries[0]).toContain("may have done part of the work");
      expect(summaries[0]).not.toMatch(/dispatch the work again/u);
    });

    it("**读不出来就回放它自己那一跑**：回放说跑完了就是跑完了，不当成空集也不一律落对账", async () => {
      expect(await recoverWith("unknown")).toEqual([{ state: "completed" }]);
    });

    it("**真的空集就接着往下查，查得出「跑完了」**", async () => {
      expect(await recoverWith(new Set<string>())).toEqual([{ state: "completed" }]);
    });

    it("**账上写着它还没走完**：效果账读全了收成失败（RUN_INTERRUPTED），读不全照旧落对账", async () => {
      expect(await recoverWith(new Set(["run-child"]))).toEqual([{ state: "failed", error: "RUN_INTERRUPTED" }]);
      expect(await recoverWith(new Set(["run-child"]), { effectsReadable: false })).toEqual([{ state: "reconcile-required" }]);
    });

    it("**子会话已经不在**：没记下终态的收成失败，不永远挡着父会话；记下了终态的照它的终态收，不重放", async () => {
      expect(await recoverWith(new Set<string>(), { child: undefined })).toEqual([{ state: "failed", error: "RUN_INTERRUPTED" }]);
      expect(await recoverWith(new Set<string>(), { child: undefined, state: "completed" })).toEqual([{ state: "completed" }]);
      expect(await recoverWith(new Set<string>(), { child: undefined, effectsReadable: false })).toEqual([{ state: "reconcile-required" }]);
    });
  });
});
