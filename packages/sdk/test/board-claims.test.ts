import { describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent } from "../src/index.js";
import { reportsFor } from "../src/orchestration/core/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { boardOf } from "./support/boards.js";
import { createRunBoard } from "../src/orchestration/core/taskboard.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

function call(id: string, name: string, args: unknown): { readonly frames: readonly string[] } {
  return {
    frames: [
      `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(args)}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  };
}

function say(text: string): { readonly frames: readonly string[] } {
  return {
    frames: [
      `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`,
      'data: {"type":"message_stop"}\n',
    ],
  };
}

function toolNamesIn(body: string): readonly string[] {
  return ((JSON.parse(body) as { readonly tools?: readonly { readonly name: string }[] }).tools ?? []).map((tool) => tool.name);
}

describe("任务的负责人可以是角色、会话或人", () => {
  it("只有负责人报得了；交接不改状态和进展，只换负责人并留一条记录", async () => {
    let n = 0;
    const boards = createRunBoard(() => `b${String(++n)}`);
    const events: Array<{ type: string; board: string }> = [];
    boards.subscribe((event) => events.push({ type: event.type, board: event.board }));
    const session = mintRef("session", "s-1");
    const other = mintRef("session", "s-2");
    const person = { kind: "human", id: "u-1" } as const;
    const held = await boardOf(boards, { nodes: [
      { id: "mine", title: "session step", dependsOn: [], onFailure: "block-for-human", assignee: session },
      { id: "theirs", title: "person step", dependsOn: [], onFailure: "block-for-human", assignee: person },
      { id: "open", title: "no one's", dependsOn: [], onFailure: "block-for-human" },
    ] });
    const report = (node: string, who: Record<string, unknown>) =>
      boards.report({ ref: held.ref, expectedVersion: boards.get(held.ref).version, nodeId: node, by: undefined, ...who, note: "n", atMs: 1, to: "running" });
    await expect(report("mine", { session: other })).rejects.toThrow(/assigned to session s-1/);
    await expect(report("mine", { human: person })).rejects.toThrow(/TASKBOARD_NOT_ASSIGNED|assigned to session/);
    await report("mine", { session });
    await expect(report("theirs", { session })).rejects.toThrow(/assigned to person u-1/);
    await report("theirs", { human: person });
    await report("open", { session: other });
    const after = boards.get(held.ref);
    expect(after.nodes.find((node) => node.id === "mine")?.reports[0]?.session?.id).toBe("s-1");
    expect(after.nodes.find((node) => node.id === "theirs")?.reports[0]?.human?.id).toBe("u-1");
    expect(reportsFor(undefined, { by: undefined })).toBe(true);

    // A handover must name who holds it now; a stale one changes nothing.
    await expect(boards.handOver({ ref: held.ref, expectedVersion: after.version, nodeId: "mine", from: other, to: other, note: "x", atMs: 2 }))
      .rejects.toThrow(/now belongs to session s-1/);
    const passed = await boards.handOver({ ref: held.ref, expectedVersion: after.version, nodeId: "mine", from: session, to: other, note: "taken on", atMs: 2 });
    const mine = passed.nodes.find((node) => node.id === "mine")!;
    expect(mine.state).toBe("running");
    expect(mine.assignee).toEqual(other);
    expect(mine.reports.map((one) => one.note)).toEqual(["n", "taken on"]);
    expect(mine.reports[1]?.handover).toEqual({ from: session, to: other });
    expect(mine.reports[1]?.human).toBeUndefined();
    // Each change says which board it happened on, so a listener can follow just one.
    expect(events.at(-1)).toEqual({ type: "handed-over", board: held.ref.id });
    // The one it came from can no longer report; the new holder can.
    await expect(report("mine", { session })).rejects.toThrow(/assigned to session s-2/);
    await boards.report({ ref: held.ref, expectedVersion: boards.get(held.ref).version, nodeId: "mine", by: undefined, session: other, note: "done", atMs: 3, to: "succeeded" });
    // A person's decision through the App passes over the assignee, and says who decided.
    await expect(boards.report({ ref: held.ref, expectedVersion: boards.get(held.ref).version, nodeId: "open", by: undefined, override: true, note: "x", atMs: 3 }))
      .rejects.toThrow(/which person decided/);
    await boards.report({ ref: held.ref, expectedVersion: boards.get(held.ref).version, nodeId: "theirs", by: undefined, human: { kind: "human", id: "u-2" }, override: true, note: "decided", atMs: 3, to: "blocked" });
    expect(boards.get(held.ref).nodes.find((node) => node.id === "theirs")?.reports.at(-1)).toMatchObject({ human: { id: "u-2" }, note: "decided" });
    // A person's handover says who made it.
    const byPerson = await boards.handOver({ ref: held.ref, expectedVersion: boards.get(held.ref).version, nodeId: "open", from: undefined, to: person, note: "mine now", atMs: 4, human: person });
    expect(byPerson.nodes.find((node) => node.id === "open")?.reports.at(-1)).toMatchObject({ human: person, handover: { from: undefined, to: person } });
    // A finished step keeps who finished it.
    await expect(boards.handOver({ ref: held.ref, expectedVersion: boards.get(held.ref).version, nodeId: "mine", from: other, to: session, note: "back", atMs: 4 }))
      .rejects.toThrow(/already succeeded/);
  });
});

/** 每次请求模型时才排这一轮：板的版本这时才知道。 */
function lazy(make: () => { readonly frames: readonly string[] }): { readonly frames: readonly string[] } {
  return { get frames() { return make().frames; } };
}

describe("派子任务时给它一个步骤（node）", () => {
  it("点名的步骤要在自己的步骤底下、就绪、归自己或没人；孩子绑自己的步骤，只有它报得了；没做完的在它结束时回到父会话；不点名就在自己底下新建一步", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const turns: { readonly frames: readonly string[] }[] = [];
    const host = createMemoryHost({ network: { model: true }, script: { turns }, files: { "src/a.ts": "a\n" } }, probe);
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    try {
      // The role reads only; the board tools come with the step it holds.
      const reviewer = runtime.characters.create({ id: "reviewer", name: "Reviewer", role: "reads", tools: ["read"] });
      const session = await runtime.sessions.create();
      const elsewhere = mintRef("session", "elsewhere");
      const board = await boardOf(runtime.boards, { keepFinished: 5, nodes: [
        { id: "root", title: "the parent's own step", dependsOn: [], onFailure: "block-for-human", assignee: session.ref },
        { id: "a", title: "fix a", dependsOn: [], onFailure: "block-for-human", parent: "root", assignee: session.ref },
        { id: "b", title: "fix b", dependsOn: [], onFailure: "block-for-human", parent: "root" },
        { id: "c", title: "someone else's", dependsOn: [], onFailure: "block-for-human", parent: "root", assignee: elsewhere },
        { id: "d", title: "not under root", dependsOn: [], onFailure: "block-for-human", assignee: session.ref },
        { id: "e", title: "waits on a", dependsOn: ["a"], onFailure: "block-for-human", parent: "root" },
      ] });
      const id = board.ref.id;
      const version = () => runtime.boards.get(board.ref).version;
      const report = (key: string, node: string, state: string) =>
        lazy(() => call(key, "board-report", { board: id, version: version(), node, note: `${node} ${state}`, state }));
      turns.push(
        // Refused whole, and no child exists: someone else's, outside the parent's step, not ready.
        call("p1", "dispatch-subagent", { instruction: "take c", tools: ["read"], idempotencyKey: "c", node: "c" }),
        call("p2", "dispatch-subagent", { instruction: "take d", tools: ["read"], idempotencyKey: "d", node: "d" }),
        call("p3", "dispatch-subagent", { instruction: "take e", tools: ["read"], idempotencyKey: "e", node: "e" }),
        call("p4", "dispatch-subagent", { instruction: "fix a", tools: ["read"], idempotencyKey: "ab", character: "reviewer", node: "a" }),
        // The child's turns: the parent waits on it, so these land on the child.
        call("c1", "board-read", { board: id }),
        report("c2", "a", "running"),
        report("c3", "a", "succeeded"),
        say("a done"),
        // A step the child leaves unfinished comes back to the parent.
        call("p5", "dispatch-subagent", { instruction: "fix b", tools: ["read"], idempotencyKey: "b1", node: "b" }),
        say("did nothing about b"),
        call("p6", "board-read", { board: id, node: "b" }),
        // It is the parent's again, but the parent holds root: it reports only on root (it dispatches b again to get b done).
        lazy(() => call("p7", "board-report", { board: id, version: version(), node: "b", note: "finished b myself", state: "running" })),
        // No node named: a new step under the parent's own, for this child.
        call("p9", "dispatch-subagent", { instruction: "look around\nand tell me", tools: ["read"], idempotencyKey: "free" }),
        say("looked"),
        call("p10", "board-read", { board: id, node: "root.free" }),
        say("all done"),
      );
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const { run } = await runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        collaboration: { board: id, node: "root" },
        start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary", credentialRef: cred.ref,
          messages: [{ role: "user", text: "split the work" }] },
        agent: { idempotencyKey: `node-${Math.random()}`, mode: "build", budget: { maxTurns: 30 } },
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
      expect(results[0]).toContain("belongs to session elsewhere");
      expect(results[1]).toMatch(/TASKBOARD_NOT_ASSIGNED/);
      expect(results[1]).toContain("not under the step this run is bound to");
      expect(results[2]).toMatch(/TASKBOARD_CONFLICT/);
      expect(results[2]).toContain("takes on a ready step");
      expect(results[6]).toMatch(/TASKBOARD_NOT_ASSIGNED: You hold "root"/);
      expect(runtime.subagents.list().map((one) => one.key)).toEqual([
        expect.stringMatching(/\.ab$/), expect.stringMatching(/\.b1$/), expect.stringMatching(/\.free$/),
      ]);

      const bodies = probe.bodies ?? [];
      const child = bodies.filter((body) => body.includes("Your task step reference") && body.includes('\\"node\\":\\"a\\"'));
      expect(child.length).toBeGreaterThan(0);
      expect(toolNamesIn(child[0]!)).toEqual(expect.arrayContaining(["read", "board-read", "board-report"]));
      expect(toolNamesIn(child[0]!)).not.toContain("write");

      const [childA, childB, childFree] = runtime.subagents.list().map((one) => one.session);
      // The child's own board read, as its next request carried it back to the model.
      const childRead = child.find((body) => body.includes("— fix a —"))!;
      // Binding a run to its step takes the step to running; it reads as the child's own.
      expect(childRead).toMatch(/a \[running\] — fix a — owner you \(this session\)/);
      expect(childRead).toMatch(/c \[ready\] — someone else's — owner session elsewhere/);
      expect(childRead).toMatch(/root \[running\] — the parent's own step — owner the session that dispatched you/);

      const final = runtime.boards.get(board.ref);
      const byId = new Map(final.nodes.map((node) => [node.id, node]));
      const a = byId.get("a")!;
      expect(a.state).toBe("succeeded");
      expect(a.assignee).toEqual(childA);
      expect(a.reports.at(-1)).toMatchObject({ note: "a succeeded", session: childA, by: { id: "reviewer" } });
      // The child's attempt is on its own step, bound to its run, and settled when it ended.
      expect(a.attempts).toHaveLength(1);
      // Handing the step over moved authority (generation 2); the child's attempt is opened on that generation.
      expect(a.attempts[0]).toMatchObject({ state: "settled", session: childA, generation: 2 });
      expect(a.attempts[0]?.run).toBeDefined();
      const b = byId.get("b")!;
      // Back as the child left it (its run had started it), the refused report changed nothing.
      expect(b.state).toBe("running");
      expect(b.assignee).toEqual(session.ref);
      expect(b.reports.map((one) => one.handover === undefined ? one.note : "handover")).toEqual(["handover", "handover"]);
      expect(b.reports[1]?.note).toMatch(/ended \(completed\) without finishing/);
      expect(b.attempts[0]).toMatchObject({ state: "settled", session: childB });
      expect(byId.get("c")!.assignee).toEqual(elsewhere);
      // The unnamed dispatch added a step under the parent's own; the child ended without finishing it, so it is back.
      const free = byId.get("root.free")!;
      expect(free).toMatchObject({ parent: "root", state: "running", title: "look around" });
      expect(free.assignee).toEqual(session.ref);
      expect(free.attempts[0]).toMatchObject({ state: "settled", session: childFree });
      // The parent reads the new step back as its own.
      expect(results.at(-1)).toContain("root.free [running] — look around — owner you (this session)");
      expect(results.at(-1)).toContain("ended (completed) without finishing this step");
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("按键开板", () => {
  it("空着开、同一个键回同一张、从不因步骤都结束而终止，只留最近几个已结束的，被等着的不丢，重启后照旧", async () => {
    const rows = new Map<string, unknown>();
    const disk = {
      put: async (row: { id: string; value: unknown }) => { rows.set(row.id, row.value); },
      list: async () => [...rows.values()].map((value) => ({ value })),
    } as never;
    let n = 0;
    const boards = createRunBoard(() => `p${String(++n)}`, disk);
    const board = await boards.open({ key: "project:1", keepFinished: 2 });
    expect(board.nodes).toEqual([]);
    expect(board.key).toBe("project:1");
    // The same key, even with another keepFinished, opens the same board and changes nothing.
    expect((await boards.open({ key: "project:1", keepFinished: 7 })).ref.id).toBe(board.ref.id);
    expect(boards.get(board.ref).version).toBe(board.version);
    for (const bad of [{ key: "x", keepFinished: 9999 }, { key: "" }, { key: "k".repeat(201) }]) {
      const error = await boards.open(bad).then(() => undefined, (failure: unknown) => failure as { code: string });
      expect(error?.code).toBe("TASKBOARD_PROPOSAL_INVALID");
    }

    const add = async (id: string, dependsOn: string[] = []) => {
      const at = boards.get(board.ref);
      await boards.add({ ref: board.ref, expectedVersion: at.version, nodes: [{ id, title: id, dependsOn, onFailure: "block-for-human" }]});
    };
    const finish = async (id: string) => {
      for (const to of ["running", "succeeded"] as const) {
        await boards.transition({ ref: board.ref, expectedVersion: boards.get(board.ref).version, nodeId: id, to });
      }
    };
    await add("a"); await finish("a");
    // "b" is finished but "w" waits on it, so it stays however many finish after it.
    await add("b"); await add("w", ["b"]); await finish("b");
    for (const id of ["c", "d", "e"]) { await add(id); await finish(id); }
    const kept = boards.get(board.ref);
    expect(kept.nodes.map((node) => [node.id, node.state])).toEqual([["b", "succeeded"], ["w", "ready"], ["d", "succeeded"], ["e", "succeeded"]]);

    // After a restart the board is still found by its key.
    const again = createRunBoard(() => `q${String(++n)}`, disk);
    await again.hydrate();
    const reopened = await again.open({ key: "project:1" });
    expect(reopened.ref.id).toBe(board.ref.id);
    await again.transition({ ref: board.ref, expectedVersion: reopened.version, nodeId: "w", to: "running" });
    await again.transition({ ref: board.ref, expectedVersion: again.get(board.ref).version, nodeId: "w", to: "succeeded" });
    const after = again.get(board.ref);
    // Nothing waits on "b" any more, so only the two finished nodes added last remain; the board still takes steps.
    expect(after.nodes.map((node) => node.id)).toEqual(["d", "e"]);
    await again.add({ ref: board.ref, expectedVersion: after.version, nodes: [{ id: "f", title: "f", dependsOn: [], onFailure: "block-for-human" }] });
    expect(again.get(board.ref).nodes.find((node) => node.id === "f")?.state).toBe("ready");
  });
});
