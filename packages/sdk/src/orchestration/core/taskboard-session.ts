import { createPrologueError } from "../../kernel/core/index.js";
import { isTerminal, LIVE_CONTINUATION, revisedBy, type Held, type SessionTransfer, type TaskNode } from "./taskboard-contract.js";
import { draftOf, handedOff, stamp } from "./taskboard-graph.js";
import type { BoardRepository } from "./taskboard-repository.js";

function busy(): never {
  throw createPrologueError("SESSION_HANDOFF_BUSY", "Settle any live attempts, waits or resumptions before handing off this Session.");
}

function blockers(held: Held, node: TaskNode) {
  const ids = new Set<string>();
  const prior = held.resumed.get(node.id);
  const next = node.continuation;
  if (next && (LIVE_CONTINUATION.includes(next.state) || next.state === "needs-reconciliation")) ids.add(next.target.session.id);
  if (prior?.assignee?.kind === "session") ids.add(prior.assignee.id);
  for (const attempt of node.attempts) {
    if (attempt.state === "running" || attempt.state === "dispatching") ids.add(attempt.session.id);
  }
  if ((ids.size || prior || node.wait || node.state === "waiting" || node.state === "needs-reconciliation") && node.assignee?.kind === "session") {
    ids.add(node.assignee.id);
  }
  return ids;
}

/** Track only live work. A Session-only handoff never scans or serializes boards. */
export class BoardSessionUse {
  private readonly busy = new Map<string, Set<TaskNode>>();
  private readonly writing = new Map<string, number>();
  private readonly transferring = new Set<string>();

  assertIdle(id: string) {
    if (this.busy.has(id) || this.writing.has(id)) busy();
  }

  acquire(id: string) {
    this.assertIdle(id);
    if (this.transferring.has(id)) busy();
    this.transferring.add(id);
    return () => { this.transferring.delete(id); };
  }

  changing(held: Held, touched: Iterable<string>) {
    const ids = new Set<string>();
    for (const key of touched) {
      const node = held.nodes.get(key)!;
      if (node.assignee?.kind === "session") ids.add(node.assignee.id);
      for (const id of blockers(held, node)) ids.add(id);
    }
    for (const id of ids) if (this.transferring.has(id)) busy();
    for (const id of ids) this.writing.set(id, (this.writing.get(id) ?? 0) + 1);
    return () => {
      for (const id of ids) {
        const n = this.writing.get(id)! - 1;
        if (n) this.writing.set(id, n);
        else this.writing.delete(id);
      }
    };
  }

  private remove(held: Held, key: string) {
    const node = held.nodes.get(key);
    if (!node) return;
    for (const id of blockers(held, node)) {
      const set = this.busy.get(id);
      set?.delete(node);
      if (!set?.size) this.busy.delete(id);
    }
  }

  drop(held: Held) { for (const key of held.order) this.remove(held, key); }

  update(held: Held, touched: Iterable<string>, dropped: readonly string[]) {
    if (held.source) for (const key of dropped) this.remove(held.source, key);
    for (const key of touched) {
      if (held.source) this.remove(held.source, key);
      const node = held.nodes.get(key)!;
      for (const id of blockers(held, node)) {
        const set = this.busy.get(id) ?? new Set<TaskNode>();
        set.add(node);
        this.busy.set(id, set);
      }
    }
  }
}

export async function transferSession(repo: BoardRepository, input: SessionTransfer) {
  const { from, to, boards, commit } = input;
  const own = (node: TaskNode) => node.assignee?.kind === "session" && node.assignee.id === from.id && !isTerminal(node.state);
  const release = repo.sessions.acquire(from.id);
  try {
    const selected = boards === "assigned"
      ? [...repo.boards.values()].filter(board => [...board.nodes.values()].some(own)).map(board => board.ref)
      : [...(boards ?? [])];
    selected.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const transfer = async () => {
      const moved: { board: string; node: string; generation: number; nextGeneration: number }[] = [];
      const drafts = selected.flatMap(ref => {
        const current = repo.heldOf(ref);
        const held = draftOf(current);
        for (const node of current.nodes.values()) {
          if (!own(node)) continue;
          const updated = { ...revisedBy(handedOff(node), undefined), assignee: to };
          held.nodes.set(node.id, updated);
          moved.push({ board: ref.id, node: node.id, generation: node.generation, nextGeneration: updated.generation });
        }
        held.version++;
        const touched = stamp(held);
        return touched.size ? [{ held, touched, batch: repo.prepareRows(held, touched) }] : [];
      });
      const receipts = await commit(drafts.flatMap(one => one.batch.rows), moved);
      let start = 0;
      for (const { held, touched, batch } of drafts) {
        batch.saved(receipts.slice(start, start += batch.rows.length));
        repo.adopt(held, touched, []);
      }
      for (const { held, touched } of drafts) {
        for (const nodeId of touched) repo.announce(held, { type: "reassigned", nodeId });
      }
    };
    const lock = (at: number): Promise<void> => at === selected.length ? transfer()
      : repo.serially(selected[at]!.id, () => lock(at + 1));
    await lock(0);
  } finally { release(); }
}
