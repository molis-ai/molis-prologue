import { describe, expect, it } from "vitest";
import {
  createRuntime,
  isTerminalEventType,
  type ModelEvent,
  type PolicyRule,
  type PrologueHost,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { boardOf } from "./support/boards.js";

/**
 * 任务板修改的事实归因：`board-plan` / `board-revise` / `board-report` 落盘时由引擎盖上「哪一跑、哪次模型回复」
 * （`addedIn` / `revisedIn` / `madeIn`），只来自调用归属，模型给不了。App 拿那一跑账上 `steer-read.callId` 对上
 * `modelCall`，就知道读到某条补充的那次回复改了哪几格。内存 Host；模型是脚本函数。
 */

const APP = { appId: "prologue.board-attribution", appVersion: "0.1.0" };
const ALLOW_TOOLS: PolicyRule = { source: "user", effect: "allow", match: { what: "tool" } };
const BOARD_TOOLS = ["board-plan", "board-revise", "board-report"];

const says = (text: string): readonly string[] => [
  `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
  "data: [DONE]\n",
];
const calls = (...uses: readonly { readonly id: string; readonly name: string; readonly args: unknown }[]): readonly string[] => [
  ...uses.map((use, index) =>
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":${String(index)},"id":"${use.id}","function":{"name":"${use.name}","arguments":${JSON.stringify(JSON.stringify(use.args))}}}]}}]}\n`),
  "data: [DONE]\n",
];
const node = (id: string) => ({ id, title: id, dependsOn: [] as string[], onFailure: "block-for-human" as const });

function scripted(script: (n: number) => readonly string[]): PrologueHost {
  const inner = createMemoryHost({ network: { model: true } });
  let next = 0, n = 0;
  return {
    ...inner,
    async prepareModelNetwork() { return { id: `scripted-${String((next += 1))}` }; },
    async executeModelNetwork(exec) {
      for (const frame of script(n++)) exec.onFrame(frame);
      return "completed";
    },
  };
}

/** The script gets the board's id and current version, read when it answers. */
async function boot(script: (n: number, board: { readonly id: () => string; readonly version: () => number }) => readonly string[], failedUnderRoot = false) {
  let id = "", version = (): number => 0;
  const host = scripted((n) => script(n, { id: () => id, version: () => version() }));
  const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true }, rules: [ALLOW_TOOLS] });
  const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
  const session = await runtime.sessions.create();
  const held = await boardOf(runtime.boards, { keepFinished: 5, nodes: [{ ...node("root"), assignee: session.ref },
    ...(failedUnderRoot ? [{ ...node("f"), parent: "root", assignee: session.ref }] : [])] });
  if (failedUnderRoot) {
    // A failed step right under the one the run holds, for the run to put down (`abandon`): the App moves it there.
    for (const to of ["running", "failed"] as const) {
      await runtime.boards.report({ ref: held.ref, expectedVersion: runtime.boards.get(held.ref).version, nodeId: "f", by: undefined, app: true, note: to, atMs: 1, to });
    }
  }
  id = held.ref.id;
  version = () => runtime.boards.get(held.ref).version;
  const seen: ModelEvent[] = [];
  const started = await runtime.startAgentRun({
    session,
    collaboration: { board: held.ref.id, node: "root" },
    start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: cred.ref,
      messages: [{ role: "user", text: "plan the work" }] },
    agent: { idempotencyKey: "attribution", mode: "build", toolNames: BOARD_TOOLS },
  });
  const ended = new Promise<ModelEvent>((resolve) => started.run.subscribe((event) => {
    seen.push(event);
    if (isTerminalEventType(event.type)) resolve(event);
  }));
  return { runtime, host, board: held.ref, started, seen, ended };
}

const modelCalls = (events: readonly ModelEvent[]) => events.flatMap((event) => event.type === "usage-recorded" ? [event.callId] : []);
const stepOf = (runtime: Awaited<ReturnType<typeof boot>>["runtime"], board: Awaited<ReturnType<typeof boot>>["board"], id: string) =>
  runtime.boards.get(board).nodes.find((one) => one.id === id)!;

describe("board-attribution", () => {
  it("读到补充的那次回复新增、改动、报告的格，都盖着这一跑和那次回复；App 自己的改动去掉 revisedIn", async () => {
    let steered = false;
    const f = await boot((n, board) => n === 0
      ? calls({ id: "plan-a", name: "board-plan", args: { nodes: [node("a")] } })
      : n === 1
        ? calls(
          { id: "add-b", name: "board-revise", args: { board: board.id(), version: board.version(), node: "b", change: "add", title: "b", onFailure: "block-for-human" } },
        )
        : n === 2
          ? calls({ id: "rewire-a", name: "board-revise", args: { board: board.id(), version: board.version(), node: "a", change: "depends-on", dependsOn: ["b"] } })
          : n === 3
            ? calls({ id: "report-root", name: "board-report", args: { board: board.id(), version: board.version(), node: "root", note: "split into a and b" } })
            : n === 4
              ? calls({ id: "reassign-b", name: "board-revise", args: { board: board.id(), version: board.version(), node: "b", change: "assignee" } })
              : n === 5
                ? calls({ id: "abandon-f", name: "board-revise", args: { board: board.id(), version: board.version(), node: "f", change: "abandon", note: "not needed" } })
                : says("done"), true);
    try {
      f.started.run.subscribe((event) => {
        // Steer once the first reply's board-plan has run: the next kept reply (n = 1) is the one that reads it.
        if (event.type === "tool-result" && event.callId === "plan-a" && !steered) {
          steered = true;
          void f.started.control.steer({ text: "also add a step b" });
        }
      });
      expect((await f.ended).type).toBe("completed");
      const runId = f.started.run.ref.id;
      const replies = modelCalls(f.seen);
      const read = f.seen.find((event) => event.type === "steer-read") as Extract<ModelEvent, { type: "steer-read" }>;
      expect(read).toBeDefined();
      expect(read.callId).toBe(replies[1]);

      expect(stepOf(f.runtime, f.board, "a").addedIn).toEqual({ run: runId, modelCall: replies[0] });
      // 读到补充的那次回复（steer-read.callId）新增了 b。
      expect(stepOf(f.runtime, f.board, "b").addedIn).toEqual({ run: runId, modelCall: read.callId });
      expect(stepOf(f.runtime, f.board, "a").revisedIn).toEqual({ run: runId, modelCall: replies[2] });
      expect(stepOf(f.runtime, f.board, "root").reports.at(-1)?.madeIn).toEqual({ run: runId, modelCall: replies[3] });
      expect(stepOf(f.runtime, f.board, "root").addedIn).toBeUndefined();
      expect(stepOf(f.runtime, f.board, "b").revisedIn).toEqual({ run: runId, modelCall: replies[4] });
      const putDown = stepOf(f.runtime, f.board, "f");
      expect(putDown.abandoned).toBeDefined();
      expect(putDown.revisedIn).toEqual({ run: runId, modelCall: replies[5] });
      expect(putDown.reports.at(-1)?.madeIn).toEqual({ run: runId, modelCall: replies[5] });

      // App 自己改：没有盖章，最近一次是 App 的，revisedIn 去掉，不留上一次的。
      const now = f.runtime.boards.get(f.board);
      await f.runtime.boards.rewire({ ref: f.board, expectedVersion: now.version, nodeId: "a", dependsOn: [] });
      expect(stepOf(f.runtime, f.board, "a").revisedIn).toBeUndefined();
      expect(stepOf(f.runtime, f.board, "a").addedIn).toEqual({ run: runId, modelCall: replies[0] });

      // 落盘：同一个 Host 上重开，板读回来时盖章还在。
      await f.runtime.shutdown();
      const reopened = await createRuntime({ app: APP, host: f.host, preset: "local-agent", network: { model: true }, rules: [ALLOW_TOOLS] });
      try {
        expect(stepOf(reopened, f.board, "b").addedIn).toEqual({ run: runId, modelCall: read.callId });
        expect(stepOf(reopened, f.board, "root").reports.at(-1)?.madeIn).toEqual({ run: runId, modelCall: replies[3] });
      } finally {
        await reopened.shutdown();
      }
    } finally {
      await f.runtime.shutdown();
    }
  });

  it("模型在参数里写 madeIn / addedIn 不被读：盖的仍是这一跑和那次回复", async () => {
    const f = await boot((n) => n === 0
      ? calls({ id: "forge", name: "board-plan", args: {
        madeIn: { run: "forged-run", modelCall: "forged-call" },
        nodes: [{ ...node("x"), addedIn: { run: "forged-run" }, madeIn: { run: "forged-run" } }],
      } })
      : says("done"));
    try {
      expect((await f.ended).type).toBe("completed");
      expect(stepOf(f.runtime, f.board, "x").addedIn).toEqual({ run: f.started.run.ref.id, modelCall: modelCalls(f.seen)[0] });
    } finally {
      await f.runtime.shutdown();
    }
  });
});

