import { describe, expect, it } from "vitest";
import type { NodeProposal } from "../src/orchestration/core/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { boardOf } from "./support/boards.js";
import { createRunBoard } from "../src/orchestration/core/taskboard.js";

const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };
const kid = mintRef("session", "kid");

function store() {
  let n = 0;
  return createRunBoard(() => `id${String(++n)}`);
}

/**
 * `p` runs; `c` under it and `g` under `c` have both failed; `x` sits on its own (top level) and has failed too; `r`
 * under `p` is still running (another run's step, say); `dep` waits on `c`.
 */
async function failedUnder(boards: ReturnType<typeof store>) {
  const nodes: NodeProposal[] = [
    { id: "p", title: "p", ...NODE },
    { id: "c", title: "c", ...NODE, parent: "p" },
    { id: "g", title: "g", ...NODE, parent: "c" },
    { id: "x", title: "x", ...NODE },
    { id: "r", title: "r", ...NODE, parent: "p" },
    { id: "dep", title: "dep", dependsOn: ["c"], onFailure: "block-for-human", parent: "p" },
  ];
  let board = await boardOf(boards, { keepFinished: 10, nodes });
  for (const id of ["p", "c", "g", "x", "r"]) board = await boards.transition({ ref: board.ref, nodeId: id, to: "running" });
  for (const id of ["g", "c", "x"]) board = await boards.transition({ ref: board.ref, nodeId: id, to: "failed" });
  return board;
}

const step = (board: { readonly nodes: readonly { readonly id: string }[] }, id: string) => board.nodes.find((one) => one.id === id) as never as {
  readonly state: string;
  readonly generation: number;
  readonly abandoned?: { readonly atMs: number; readonly note: string; readonly app?: true; readonly session?: { readonly id: string } };
  readonly reports: readonly { readonly note: string }[];
};

describe("放下一个失败的子步骤（abandon，T3）", () => {
  it("父步骤底下有失败的报不成成功；App 放下它之后报得成。那一步还是 failed，留标记和一条说明", async () => {
    const boards = store();
    let board = await failedUnder(boards);
    board = await boards.transition({ ref: board.ref, nodeId: "r", to: "succeeded" });
    const dep = step(board, "dep").state;
    expect(dep).not.toBe("ready");
    await expect(boards.transition({ ref: board.ref, nodeId: "dep", to: "cancelled" })).resolves.toBeDefined();
    board = boards.get(board.ref);
    const refused = await boards.transition({ ref: board.ref, nodeId: "p", to: "succeeded" }).catch((error: { code: string; message: string }) => error);
    expect(refused).toMatchObject({ code: "TASKBOARD_CONFLICT" });
    // The three ways on are named: put it down, have the app retry it, or report this step failed too.
    expect((refused as { message: string }).message).toMatch(/put down.*retried.*failed too/);

    board = await boards.abandon({ ref: board.ref, expectedVersion: board.version, nodeId: "c", note: "not needed", atMs: 7, app: true });
    const c = step(board, "c");
    expect(c.state).toBe("failed");
    expect(c.abandoned).toEqual({ atMs: 7, note: "not needed", app: true });
    expect(c.reports.at(-1)?.note).toBe("not needed");
    // `g` sits under `c`, not directly under `p`: only `c` matters to `p`.
    const done = await boards.transition({ ref: board.ref, nodeId: "p", to: "succeeded" });
    expect(step(done, "p").state).toBe("succeeded");
  });

  it("放下不满足依赖：依赖它的那一步照失败策略原样留着，不变成可开工", async () => {
    const boards = store();
    let board = await failedUnder(boards);
    const before = step(board, "dep");
    expect(before.state).not.toBe("ready");
    board = await boards.abandon({ ref: board.ref, expectedVersion: board.version, nodeId: "c", note: "drop", atMs: 1, app: true });
    expect(step(board, "dep")).toEqual(before);
    expect(step(board, "dep").state).not.toBe("ready");
  });

  it("持着上面那一步的一跑只放得下它直接底下的失败步骤；孙步骤由持着它父步骤的一方放下（scope）", async () => {
    const boards = store();
    let board = await failedUnder(boards);
    await expect(boards.abandon({ ref: board.ref, expectedVersion: board.version, nodeId: "g", note: "two levels down", atMs: 1, scope: { node: "p", generation: 1 }, session: kid }))
      .rejects.toMatchObject({ code: "TASKBOARD_NOT_ASSIGNED" });
    expect(boards.get(board.ref)).toEqual(board);
    board = await boards.abandon({ ref: board.ref, expectedVersion: board.version, nodeId: "g", note: "under c", atMs: 1, scope: { node: "c", generation: 1 }, session: kid });
    expect(step(board, "g").abandoned).toEqual({ atMs: 1, note: "under c", session: kid });
    expect(step(board, "g").reports.at(-1)).toMatchObject({ note: "under c", session: { id: "kid" } });
  });

  it("每一种拒绝都一个字节不动", async () => {
    const boards = store();
    const board = await failedUnder(boards);
    const base = { ref: board.ref, expectedVersion: board.version, note: "x", atMs: 1 };
    const scope = { node: "p", generation: 1 };
    const refused = [
      [{ ...base, nodeId: "c" }, "TASKBOARD_PROPOSAL_INVALID"],
      [{ ...base, nodeId: "c", app: true as const, scope }, "TASKBOARD_PROPOSAL_INVALID"],
      [{ ...base, nodeId: "nope", app: true as const }, "TASKBOARD_NOT_FOUND"],
      [{ ...base, nodeId: "r", app: true as const }, "TASKBOARD_CONFLICT"],
      // A top-level step: no run holds a step above it, only the App puts it down.
      [{ ...base, nodeId: "x", scope }, "TASKBOARD_NOT_ASSIGNED"],
      [{ ...base, nodeId: "p", scope }, "TASKBOARD_NOT_ASSIGNED"],
      // Not directly under the held step.
      [{ ...base, nodeId: "g", scope }, "TASKBOARD_NOT_ASSIGNED"],
      // A subagent's run holding its own step `r` cannot put down its sibling `c`, someone else's.
      [{ ...base, nodeId: "c", scope: { node: "r", generation: 1 }, session: kid }, "TASKBOARD_NOT_ASSIGNED"],
      [{ ...base, nodeId: "c", scope: { node: "p", generation: 2 } }, "TASKBOARD_STALE_GENERATION"],
      [{ ...base, nodeId: "c", app: true as const, expectedVersion: 1 }, "TASKBOARD_CONFLICT"],
    ] as const;
    for (const [input, code] of refused) {
      await expect(boards.abandon(input)).rejects.toMatchObject({ code });
      expect(boards.get(board.ref)).toEqual(board);
    }
    const put = await boards.abandon({ ...base, nodeId: "c", app: true });
    await expect(boards.abandon({ ...base, expectedVersion: put.version, nodeId: "c", app: true })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    expect(boards.get(board.ref)).toEqual(put);
  });

  it("重试一个放下的步骤，标记清掉；续跑一次没开成放回去，标记跟着回来", async () => {
    const boards = store();
    let board = await failedUnder(boards);
    board = await boards.abandon({ ref: board.ref, expectedVersion: board.version, nodeId: "c", note: "drop", atMs: 1, app: true });
    board = await boards.retry({ ref: board.ref, expectedVersion: board.version, nodeId: "c", note: "again", atMs: 2 });
    expect(step(board, "c").abandoned).toBeUndefined();

    board = await boards.abandon({ ref: board.ref, expectedVersion: board.version, nodeId: "x", note: "drop", atMs: 3, app: true });
    const reopened = await boards.resume({ ref: board.ref, nodeId: "x", session: kid, note: "continued", atMs: 4 });
    expect(step(reopened, "x").abandoned).toBeUndefined();
    const back = await boards.abandonResume({ ref: board.ref, nodeId: "x", generation: step(reopened, "x").generation, note: "did not start", atMs: 5 });
    expect(step(back, "x")).toMatchObject({ state: "failed", abandoned: { atMs: 3 } });
  });
});
