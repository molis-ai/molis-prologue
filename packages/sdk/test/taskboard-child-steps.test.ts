import { describe, expect, it } from "vitest";
import { createRuntime, type DispatchAdmission, type ModelEvent } from "../src/index.js";
import { assertSubagentAuthority, assertChildInputAuthority, createSubagentRegistry } from "../src/orchestration/core/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { boardOf } from "./support/boards.js";
import { createRunBoard } from "../src/orchestration/core/taskboard.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };

function call(id: string, name: string, args: unknown): { readonly frames: readonly string[] } {
  return {
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(args)}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  };
}
function say(text: string): { readonly frames: readonly string[] } {
  return { frames: [`data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`, 'data: {"type":"message_stop"}\n'] };
}
/** The board's version is known only when the model is asked. */
function lazy(make: () => { readonly frames: readonly string[] }): { readonly frames: readonly string[] } {
  return { get frames() { return make().frames; } };
}

describe("派出者没持步骤：孩子的步骤开在板顶层，权威从板核起（T3b）", () => {
  it("只绑板的跑派子任务：新步骤在顶层、App 复核看见的派出方没有 node；点名只收顶层的；孩子拿到开场一行，在自己那一步底下拆步骤，出了自己那一步一律 TASKBOARD_NOT_ASSIGNED、零写入", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const turns: { readonly frames: readonly string[] }[] = [];
    const admitted: DispatchAdmission[] = [];
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ network: { model: true }, script: { turns }, files: { "a.ts": "a\n" } }, probe),
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
      collaborationHost: { admitDispatch: async (admission) => { admitted.push(admission); return { admit: true }; } },
    });
    try {
      const session = await runtime.sessions.create();
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [
        { id: "top", title: "a top-level step", ...NODE },
        { id: "inner", title: "under top", ...NODE, parent: "top" },
      ] });
      const id = board.ref.id;
      const version = () => runtime.boards.get(board.ref).version;
      const add = (key: string, node: Record<string, unknown>) => lazy(() => call(key, "board-plan", { version: version(), nodes: [{ ...NODE, ...node }] }));
      turns.push(
        // Holding no step, a named step must be on the top level.
        call("p1", "dispatch-subagent", { instruction: "take inner", idempotencyKey: "in", node: "inner" }),
        // A new step for the child, on the top level.
        call("p2", "dispatch-subagent", { instruction: "split k1\nand do it", idempotencyKey: "k1" }),
        // The child's turns: it splits its own step, and nothing outside it.
        add("c1", { id: "k1.a", title: "first half", parent: "k1" }),
        add("c2", { id: "k1.a.x", title: "deeper", parent: "k1.a" }),
        add("c3", { id: "stray", title: "on the top level" }),
        add("c4", { id: "under-top", title: "under someone else's", parent: "top" }),
        lazy(() => call("c5", "board-revise", { board: id, version: version(), node: "top", change: "depends-on", dependsOn: [] })),
        lazy(() => call("c6", "board-revise", { board: id, version: version(), change: "add", node: "loose", title: "loose", onFailure: "block-for-human", dependsOn: [] })),
        call("c7", "board-open", { node: "top" }),
        lazy(() => call("c8", "board-open", { id: "own-top", title: "a top-level step of its own", onFailure: "block-for-human", version: version() })),
        say("split"),
        call("p3", "board-read", { board: id, node: "k1" }),
        say("done"),
      );
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const { run } = await runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        collaboration: { board: id },
        start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref,
          messages: [{ role: "user", text: "get it done" }] },
        agent: { idempotencyKey: `board-only-${Math.random()}`, mode: "build", budget: { maxTurns: 30 } },
      });
      const results: string[] = [];
      const seen: ModelEvent[] = [];
      await new Promise<void>((resolve) => {
        run.subscribe((event) => {
          seen.push(event);
          if (event.type === "tool-result") results.push(event.text);
          if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
        });
      });
      expect(seen.at(-1)?.type, JSON.stringify(results)).toBe("completed");
      expect(results[0]).toMatch(/TASKBOARD_NOT_ASSIGNED/);
      expect(results[0]).toContain("holding no step, a run hands a subagent only a top-level step");
      const child = runtime.subagents.list()[0]!;
      const childSession = (await runtime.sessions.open(child.session))!;
      const childResults = (await childSession.replay(child.run))
        .filter((event): event is Extract<ModelEvent, { type: "tool-result" }> => event.type === "tool-result").map((event) => event.text);
      expect(childResults).toHaveLength(8);
      // The child's own split: two levels under its step, both written.
      expect(childResults[0]).not.toMatch(/TASKBOARD_/);
      expect(childResults[1]).not.toMatch(/TASKBOARD_/);
      // Out of its step: each refused, the same way.
      for (const at of [2, 3, 4, 5, 6, 7]) {
        expect(childResults[at], String(at)).toMatch(/TASKBOARD_NOT_ASSIGNED: "[^"]+" is not under "k1", the step you were given/);
      }

      const final = runtime.boards.get(board.ref);
      const byId = new Map(final.nodes.map((node) => [node.id, node]));
      const k1 = byId.get("k1")!;
      expect(k1.parent).toBeUndefined();
      expect(byId.get("k1.a")).toMatchObject({ parent: "k1" });
      expect(byId.get("k1.a.x")).toMatchObject({ parent: "k1.a" });
      for (const absent of ["stray", "under-top", "loose", "own-top"]) expect(byId.has(absent), absent).toBe(false);
      expect(byId.get("top")).toMatchObject({ state: "ready", dependsOn: [] });
      expect(byId.get("top")?.reports).toEqual([]);
      // The child ended without finishing its step: it is back with the dispatching session.
      expect(k1.assignee).toEqual(session.ref);
      expect(results.at(-1)).toContain("k1 [");

      // The App was asked with the dispatcher's board and no step: it held none.
      expect(admitted).toHaveLength(1);
      expect(admitted[0]).toMatchObject({ board: id, node: "k1", parent: { board: id, session: session.ref } });
      expect(admitted[0]?.parent).not.toHaveProperty("node");
      // Its authority is rooted at the board.
      expect(child.authority).toMatchObject({ board: { id }, node: "k1", fromBoard: true });

      // The child is told which board and step it holds, as a top-level run is.
      const childBodies = (probe.bodies ?? []).filter((body) => body.includes("split k1"));
      expect(childBodies.length).toBeGreaterThan(0);
      expect(childBodies[0]).toContain(`Task board \\"${id}\\"; you hold step \\"k1\\".`);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("孩子的权威根（T3b）", () => {
  const handle = (authority: Record<string, unknown>) => ({
    ref: mintRef("subagent", "c"), session: mintRef("session", "child"), run: mintRef("run", "child-run"),
    parentSession: mintRef("session", "parent"), parentRun: mintRef("run", "parent-run"), authority,
  }) as never;
  const none = { linkForSession: () => undefined };

  it("checks only the exact child attempt, including a recovered handle and its successor", async () => {
    let inspected = 0;
    const registry = createSubagentRegistry({ newId: () => "child", now: async () => 0, sleep: async () => {},
      unknownWriteSessions: () => { inspected++; return new Set(); } });
    const boards = createRunBoard(() => "board");
    const child = mintRef("session", "child");
    const board = await boardOf(boards, { nodes: [{ id: "k1", title: "k1", ...NODE, assignee: child }] });
    for (let index = 0; index < 20; ++index) {
      const id = index === 0 ? "child" : "other-" + index;
      const session = mintRef("session", id);
      registry.restore({ handle: { ref: mintRef("subagent", "sub-" + id), parent: "p", key: "p." + id,
        parentSession: mintRef("session", "parent"), parentRun: mintRef("run", "parent-run"), session, run: mintRef("run", "run-" + id),
        startedAtMs: 1, state: "completed", authority: { board: board.ref, node: "k1", generation: 1, fromBoard: true } },
        report: { state: "completed", sessionRef: session, summary: "done", refs: [], terminal: true } });
    }
    inspected = 0;
    assertChildInputAuthority(boards, registry, "child", "run-child");
    assertChildInputAuthority(boards, registry, "other-1", "run-child");
    expect(() => assertChildInputAuthority(boards, registry, "other-1", "run-other-1")).toThrow();
    expect(inspected).toBe(0);
    const successor = mintRef("session", "new-child");
    const transfer = await registry.prepareHandoff("child", successor, []);
    expect(registry.linkForSession("new-child")).toBeUndefined();
    expect(registry.linkForSession("child", "run-child")?.ref.id).toBe("sub-child");
    transfer.apply();
    expect(registry.linkForSession("child")).toBeUndefined();
    expect(registry.linkForSession("new-child", "run-child")?.ref.id).toBe("sub-child");
    expect(registry.linkForSession("new-child", "other")).toBeUndefined();
    expect(() => assertChildInputAuthority(boards, registry, "new-child", "run-child")).toThrow();
  });

  it("从板派出的：父那一跑没有尝试也核得过——板在、孩子那一步还归它、代次没变；换了手、代次变了照拒", async () => {
    let n = 0;
    const boards = createRunBoard(() => `b${String(++n)}`);
    const child = mintRef("session", "child");
    let board = await boardOf(boards, { nodes: [{ id: "k1", title: "k1", ...NODE, assignee: child }] });
    const fromBoard = { board: board.ref, node: "k1", generation: 1, fromBoard: true };
    expect(() => assertSubagentAuthority(boards, handle(fromBoard), none)).not.toThrow();
    // Without the mark, the root is the dispatching run's attempt, and there is none.
    const code = (run: () => void): string | undefined => { try { run(); return undefined; } catch (error) { return (error as { code?: string }).code; } };
    expect(code(() => assertSubagentAuthority(boards, handle({ board: board.ref, node: "k1", generation: 1 }), none))).toBe("TASKBOARD_NOT_BOUND");
    // The step changed hands: its generation moved on, the old authority is stale.
    board = await boards.handOver({ ref: board.ref, expectedVersion: board.version, nodeId: "k1", from: child, to: mintRef("session", "someone"), note: "x", atMs: 1 });
    expect(code(() => assertSubagentAuthority(boards, handle(fromBoard), none))).toBe("TASKBOARD_STALE_GENERATION");
    expect(code(() => assertSubagentAuthority(boards, handle({ ...fromBoard, generation: 2 }), none))).toBe("TASKBOARD_NOT_ASSIGNED");
  });
});
