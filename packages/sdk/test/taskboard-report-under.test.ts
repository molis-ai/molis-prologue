import { describe, expect, it } from "vitest";
import type { NodeProposal, TaskBoard } from "../src/orchestration/core/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { boardOf } from "./support/boards.js";
import { createRunBoard } from "../src/orchestration/core/taskboard.js";

const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };
const mine = mintRef("session", "mine");
const other = mintRef("session", "other");

/**
 * This session holds `p`. Under it: `b` is back with this session (a child left it), `g` sits under `b`, `o` is
 * another session's, `u` has no assignee, `l` is this session's but an attempt runs on it.
 */
async function held() {
  let n = 0;
  const boards = createRunBoard(() => `id${String(++n)}`);
  const nodes: NodeProposal[] = [
    { id: "p", title: "p", ...NODE, assignee: mine },
    { id: "b", title: "b", ...NODE, parent: "p", assignee: mine },
    { id: "g", title: "g", ...NODE, parent: "b", assignee: mine },
    { id: "o", title: "o", ...NODE, parent: "p", assignee: other },
    { id: "u", title: "u", ...NODE, parent: "p" },
    { id: "l", title: "l", ...NODE, parent: "p", assignee: mine },
  ];
  let board = await boardOf(boards, { keepFinished: 10, nodes });
  board = await boards.transition({ ref: board.ref, nodeId: "p", to: "running" });
  board = await boards.beginAttempt({ ref: board.ref, nodeId: "l", attempt: { session: mine, run: mintRef("run", "r-l"), requestKey: "l" }, atMs: 1 });
  return { boards, board };
}

const generationOf = (board: TaskBoard, id: string): number => board.nodes.find((one) => one.id === id)?.generation as number;

describe("持着一步的跑，报它直接底下交回自己的一步（T3a）", () => {
  it("交回本会话、没人在做的子步骤报得了，做得完；报持着的那一步照旧", async () => {
    const { boards, board: seeded } = await held();
    // `g` under `b` is out of the way (the app cancels it), so `b` can finish.
    const start = await boards.report({ ref: seeded.ref, expectedVersion: seeded.version, nodeId: "g", by: undefined, app: true, note: "not needed", atMs: 2, to: "cancelled" });
    const scope = { node: "p", generation: generationOf(start, "p") };
    let board = await boards.report({ ref: start.ref, expectedVersion: start.version, nodeId: "b", by: undefined, session: mine, note: "on it", atMs: 2, to: "running", scope });
    board = await boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "b", by: undefined, session: mine, note: "done", atMs: 3, to: "succeeded", scope });
    expect(board.nodes.find((one) => one.id === "b")).toMatchObject({ state: "succeeded", reports: [{ note: "on it" }, { note: "done" }] });
    board = await boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "p", by: undefined, session: mine, note: "p goes on", atMs: 4, scope });
    expect(board.nodes.find((one) => one.id === "p")?.reports.at(-1)).toMatchObject({ note: "p goes on" });
  });

  it("孙步骤、别人名下、没定负责人、有尝试在跑的都拒，一个字节不动；App 的报（不带 scope）不受这条限", async () => {
    const { boards, board } = await held();
    const scope = { node: "p", generation: generationOf(board, "p") };
    const base = { ref: board.ref, expectedVersion: board.version, by: undefined, session: mine, note: "x", atMs: 2, to: "running" as const, scope };
    const refused = [
      ["g", /not right under "p"/],
      ["o", /assigned to session other, not your session/],
      ["u", /not your session/],
      ["l", /attempt under way/],
    ] as const;
    for (const [nodeId, message] of refused) {
      const error = await boards.report({ ...base, nodeId }).catch((caught: { code: string; message: string }) => caught);
      expect(error).toMatchObject({ code: "TASKBOARD_NOT_ASSIGNED" });
      expect((error as { message: string }).message).toMatch(message);
      expect(boards.get(board.ref)).toEqual(board);
    }
    // The app reports on any step, scope or not.
    const app = await boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "g", by: undefined, app: true, note: "app", atMs: 3, to: "running" });
    expect(app.nodes.find((one) => one.id === "g")?.state).toBe("running");
  });
});
