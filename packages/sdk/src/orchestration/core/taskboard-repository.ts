import {
  createPrologueError,
  mintRef,
  isWireIdentifier,
  type ExactRef,
} from "../../kernel/core/index.js";
import { LIVE_CONTINUATION, DEFAULT_BOARD_LIMITS, MAX_BOARD_INPUT_REFS, type BoardChange, type BoardLimits, type BoardEvent, type BoardRowStore, type Held, type RunEntry, type StoredBoardCell, type StoredBoardHead, type TaskBoard, type RunBoard, type TaskBoardStore, type TaskNode } from './taskboard-contract.js';
import { BoardSessionUse } from './taskboard-session.js';
import { assertRemovable, draftOf, prune, snapshotNode, staleness, stamp, view } from './taskboard-graph.js';

/** Owns board state, persistence, CAS and the per-board write lane. */
export class BoardRepository {
  /** `watched`: the steps on a board that a waiting wait watches through a step condition; pruning leaves them. */
  constructor(readonly newId: () => string, private readonly store?: BoardRowStore, private readonly limits: BoardLimits = DEFAULT_BOARD_LIMITS,
    private readonly watched?: (board: string) => ReadonlySet<string>) { }
  /** 这一次用的上界：调用方给的盖过这张表建时拿到的那份，没给的栏用表上的。 */
  limitsOf = (given: BoardLimits | undefined): BoardLimits & { readonly maxInputRefs: number } => ({
    ...this.limits,
    ...given,
    maxInputRefs: given?.maxInputRefs ?? this.limits.maxInputRefs ?? MAX_BOARD_INPUT_REFS,
  });
  readonly sessions = new BoardSessionUse();
  boards = new Map<string, Held>();
  /** The caller's key → the board it opened. */
  byKey = new Map<string, string>();
  opening = new Map<string, Promise<TaskBoard>>();
  scope = { kind: "global" } as const;
  runOwner = new Map<string, string>();
  SHAPE = 2;

  save = async (held: Held): Promise<void> => {
    const dropped = prune(held, this.watched?.(held.ref.id));
    const touched = stamp(held);
    const done = this.sessions.changing(held, touched);
    try {
      await this.persist(held, touched, dropped);
      this.adopt(held, touched, dropped);
    } finally { done(); }
  };

  adopt(held: Held, touched: Iterable<string>, dropped: readonly string[]) {
    this.sessions.update(held, touched, dropped);
    const live = held.source;
    if (live === undefined)
      return;
    live.version = held.version;
    live.nodes = held.nodes;
    live.order = held.order;
    live.runs = held.runs;
    live.resumed = held.resumed;
    live.stored = held.stored;
    for (const [run, board] of this.runOwner)
      if (board === live.ref.id && !live.runs.has(run))
        this.runOwner.delete(run);
    for (const run of live.runs.keys())
      this.runOwner.set(run, live.ref.id);
  };
  /**
   * 落盘：板头一行加变了的那几格，**一次提交**（全成或全不成，每行按自己的存储版本 CAS）；裁掉的格在提交之后删它那一行。
   * 新的格在这里拿号（号不复用）。没有存储时只记号。
   */
  persist = async (held: Held, touched: ReadonlySet<string>, dropped: readonly string[]): Promise<void> => {
    const { stored } = held;
    const gone = dropped.flatMap((id) => {
      const row = stored.cells.get(id);
      stored.cells.delete(id);
      return row === undefined ? [] : [row];
    });
    for (const id of touched) {
      if (stored.cells.has(id)) continue;
      stored.cells.set(id, { cell: stored.nextCell, at: 0 });
      stored.nextCell += 1;
    }
    if (this.store === undefined) return;
    const batch = this.prepareRows(held, touched);
    batch.saved(await this.store.putBatch(batch.rows));
    for (const row of gone) await this.forget(held.ref.id, row);
  };

  prepareRows(held: Held, touched: ReadonlySet<string>) {
    const { stored } = held;
    const runsOf = new Map<string, RunEntry[]>();
    for (const entry of held.runs.values()) if (touched.has(entry.node)) runsOf.set(entry.node, [...(runsOf.get(entry.node) ?? []), entry]);
    const written = [...touched];
    const head: StoredBoardHead = {
      kind: "board", id: held.ref.id, key: held.key, version: held.version,
      ...(held.keepFinished === undefined ? {} : { keepFinished: held.keepFinished }),
      cells: held.order.map((id) => (stored.cells.get(id) as { readonly cell: number }).cell),
      nextCell: stored.nextCell,
    };
    const cells = written.map((id): { readonly at: number; readonly value: StoredBoardCell } => {
      const { cell, at } = stored.cells.get(id) as { readonly cell: number; readonly at: number };
      const runs = runsOf.get(id);
      const resumed = held.resumed.get(id);
      return {
        at,
        value: {
          kind: "cell", board: held.ref.id, cell, node: held.nodes.get(id) as TaskNode,
          ...(runs === undefined ? {} : { runs }), ...(resumed === undefined ? {} : { resumed }),
        },
      };
    });
    const rows: Parameters<BoardRowStore['putBatch']>[0] = [
      { scope: this.scope, id: head.id, shape: this.SHAPE, value: head, expectedAt: stored.head },
      ...cells.map(({ at, value }) => ({ scope: this.scope, id: cellRowId(value.board, value.cell), shape: this.SHAPE, value, expectedAt: at })),
    ];
    return { rows, saved(receipts: readonly { readonly at: number }[]) {
      stored.head = (receipts[0] as { readonly at: number }).at;
      cells.forEach(({ value }, at) => stored.cells.set(written[at] as string, { cell: value.cell, at: (receipts[at + 1] as { readonly at: number }).at }));
    } };
  };
  /**
   * 删一格那一行。**删不掉不算这次改动失败**：板头里已经不列它，读回时不认、补删（`hydrate`），它的号也不会再给别的格。
   */
  forget = async (board: string, row: { readonly cell: number; readonly at: number }): Promise<void> => {
    await this.drop({ id: cellRowId(board, row.cell), at: row.at });
  };
  /** 删一行，删不掉留到下次读回再删（同上，不算失败）。 */
  drop = async (row: { readonly id: string; readonly at: number }): Promise<void> => {
    await this.store?.purge(this.scope, row.id, { expectedAt: row.at }).catch(() => undefined);
  };
  heldOf = (ref: ExactRef<"task-board">): Held => {
    const board = this.boards.get(ref.id);
    if (board === undefined) {
      throw createPrologueError("TASKBOARD_NOT_FOUND", "That task board does not exist.");
    }
    return board;
  };
  listeners = new Set<(event: BoardEvent) => void>();
  announce = (held: Held, change: BoardChange): void => {
    const event: BoardEvent = { ...change, board: held.ref.id };
    for (const listener of this.listeners) {
      try {
        listener(event);
      }
      catch {
        // **一个坏掉的订阅者不该把改图搞失败。** 图是执行真相，
        // 而订阅只是有人想知道。
      }
    }
  };
  /** `run`：这次改动是哪一跑写的（引擎盖的归属）；它自己记的回执不拦它。 */
  guard = (ref: ExactRef<"task-board">, expectedVersion: number | undefined, touched?: readonly string[], run?: string): Held => {
    const held = this.heldOf(ref);
    staleness(held, expectedVersion, touched, run);
    return draftOf(held);
  };
  queues = new Map<string, Promise<unknown>>();
  serially = <T>(boardId: string, work: () => Promise<T>): Promise<T> => {
    const turn = (this.queues.get(boardId) ?? Promise.resolve()).then(work, work);
    const settled = turn.then(() => undefined, () => undefined);
    this.queues.set(boardId, settled);
    void settled.then(() => {
      if (this.queues.get(boardId) === settled)
        this.queues.delete(boardId);
    });
    return turn;
  };
  /** Called in the board write lane. A stable head brackets the cell reads. */
  async reload(live: Held): Promise<boolean> {
    const store = this.store;
    if (!store?.get) return false;
    const head = await store.get(this.scope, live.ref.id);
    if (!head || head.at <= live.stored.head || head.value?.kind !== "board" ||
        head.value.id !== live.ref.id || head.value.key !== live.key || !Array.isArray(head.value.cells)) return false;
    const rows = [head];
    for (const cell of head.value.cells) {
      if (!Number.isSafeInteger(cell)) return false;
      const found = await store.get(this.scope, cellRowId(live.ref.id, cell));
      if (found?.value?.kind !== "cell") return false;
      rows.push(found);
    }
    if ((await store.get(this.scope, live.ref.id))?.at !== head.at) return false;
    const [current] = decodeBoards(rows, new Set(), () => {});
    if (!current) return false;
    this.adopt({ ...current, source: live }, current.order, live.order.filter(id => !current.nodes.has(id)));
    return true;
  }

  hydrate: RunBoard['hydrate'] = async (onUnreadable) => {
    if (this.store === undefined) {
      return;
    }
    // **落盘那份是真相。** 不读回来，这张表只剩这个进程里发生过的。
    let complete = true;
    const skipped = (id?: string, cell?: number) => {
      complete = false;
      onUnreadable?.(id ? { board: id, ...(cell === undefined ? {} : { cell }) } : undefined);
    };
    const rows = await this.store.list(this.scope, { onUnreadable: skipped });
    const claimed = new Set<string>();
    for (const held of decodeBoards(rows, claimed, skipped)) {
      for (const run of held.runs.keys())
        this.runOwner.set(run, held.ref.id);
      this.sessions.update(held, held.order, []);
      this.boards.set(held.ref.id, held);
      this.byKey.set(held.key, held.ref.id);
    }
    // A damaged head may own any of the apparently orphaned cells.
    if (!complete) return;
    // 读完删掉的两种行，删不掉留到下次：没有板头列着的格（裁掉或删板之后那几笔删除没落下，见 `forget`）；不是板头也不是
    // 格的行（每格一行之前的整板一行），不认、不迁移，也不留在盘上——它不在内存里，别的口都够不着它。
    for (const row of rows) {
      if (row.value?.kind === "board" || (row.value?.kind === "cell" && claimed.has(row.id))) continue;
      if (row.value?.kind === "cell" && this.store.get) {
        // A later page may already contain a new cell for a head read on an earlier page.
        const { board, cell } = row.value;
        try {
          const owner = await this.store.get(this.scope, board);
          if (owner && (owner.value?.kind !== "board" || owner.value.id !== board ||
              !Array.isArray(owner.value.cells) || owner.value.cells.includes(cell))) continue;
        } catch { continue; }
      }
      await this.drop(row);
    }
  };
  // A key without a live board still names an opening whose commit could not be confirmed.
  private async readOpening(key: string, id: string): Promise<TaskBoard | undefined> {
    if (!this.store?.get) throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The previous board opening needs a readback.");
    const row = await this.store.get(this.scope, id);
    if (!row) {
      this.byKey.delete(key);
      return undefined;
    }
    const [held] = decodeBoards([row], new Set(), () => {});
    if (!held || held.ref.id !== id || held.key !== key || held.version !== 1 || held.order.length) {
      throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The task board opening could not be confirmed.");
    }
    this.boards.set(id, held);
    return view(held);
  }

  open: TaskBoardStore['open'] = async (input, given) => {
    const limits = this.limitsOf(given);
    const { key, keepFinished } = input;
    if (typeof key !== "string" || key.length < 1) {
      throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", "A board needs a nonempty key.");
    }
    if (keepFinished !== undefined && (!Number.isSafeInteger(keepFinished) || keepFinished < 0 || keepFinished >= limits.maxNodes)) {
      throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", `A board keeps 0 to ${String(limits.maxNodes - 1)} finished steps.`);
    }
    /*
     * Opens of one new key at once make one board: each waits for the open in flight. One that failed (its write did not
     * land) leaves no board, so the waiters look again; the first to find no open in flight starts the next, the others
     * wait for that one. No `await` between the last look and starting an open, so two cannot both start.
     */
    for (let pending = this.opening.get(key); pending !== undefined; pending = this.opening.get(key)) {
      await pending.catch(() => undefined);
    }
    const known = this.byKey.get(key);
    const already = known === undefined ? undefined : this.boards.get(known);
    if (already !== undefined) return view(already);
    const task = (async (): Promise<TaskBoard> => {
      if (known !== undefined) {
        const recovered = await this.readOpening(key, known);
        if (recovered) return recovered;
      }
      const held: Held = {
        ref: Object.freeze(mintRef("task-board", this.newId())),
        key,
        version: 1,
        nodes: new Map(),
        order: [],
        runs: new Map(),
        resumed: new Map(),
        stored: { head: 0, nextCell: 1, cells: new Map() },
        ...(keepFinished === undefined ? {} : { keepFinished }),
      };
      try {
        await this.save(held);
      } catch (error) {
        if (!this.store?.get) throw error;
        this.byKey.set(key, held.ref.id);
        const recovered = await this.readOpening(key, held.ref.id);
        if (recovered) return recovered;
        throw error;
      }
      this.boards.set(held.ref.id, held);
      this.byKey.set(key, held.ref.id);
      return view(held);
    })();
    this.opening.set(key, task);
    try { return await task; } finally { if (this.opening.get(key) === task) this.opening.delete(key); }
  };
  /**
   * 删掉一张板：板头那一行先删（删掉它，板就不在了，读回时它的格没有人认领），再从这个进程里拿掉，最后删它的每一格。
   * 已经不在的照样成功。还有人在干的不删（`assertRemovable`）。
   */
  private exclusive(held: Held, sessions: ReadonlySet<string>): boolean {
    if (!held.nodes.size || held.resumed.size || this.watched?.(held.ref.id).size) return false;
    for (const node of held.nodes.values()) {
      if (node.assignee?.kind !== "session" || !sessions.has(node.assignee.id) || node.wait ||
          node.state === "waiting" || node.state === "needs-reconciliation" ||
          node.continuation && (LIVE_CONTINUATION.includes(node.continuation.state) || node.continuation.state === "needs-reconciliation") ||
          node.attempts.some(one => !sessions.has(one.session.id) || one.state === "running" || one.state === "dispatching") ||
          node.reports.some(one => one.app || one.human || one.session && !sessions.has(one.session.id) ||
            one.handover && [one.handover.from, one.handover.to].some(owner => owner?.kind !== "session" || !sessions.has(owner.id)))) return false;
    }
    return true;
  }
  exclusiveBoards: RunBoard['exclusiveBoards'] = sessions => [...this.boards.values()]
    .filter(board => this.exclusive(board, sessions)).map(({ ref, version }) => ({ ref, version }))
    .sort((a, b) => a.ref.id < b.ref.id ? -1 : a.ref.id > b.ref.id ? 1 : 0);
  removeExclusive: RunBoard['removeExclusive'] = (sessions, { ref, version }) =>
    this.removeWhen(ref, held => held.version === version && this.exclusive(held, sessions));

  remove: TaskBoardStore['remove'] = ref => this.removeWhen(ref, () => true);
  private removeWhen = (ref: ExactRef<"task-board">, eligible: (held: Held) => boolean) => this.serially(ref.id, async () => {
    const held = this.boards.get(ref.id);
    if (held === undefined || !eligible(held)) return;
    assertRemovable(held, this.watched?.(held.ref.id));
    await this.store?.purge(this.scope, held.ref.id, { expectedAt: held.stored.head });
    this.sessions.drop(held);
    this.boards.delete(held.ref.id);
    this.byKey.delete(held.key);
    for (const run of held.runs.keys()) this.runOwner.delete(run);
    this.announce(held, { type: "board-removed" });
    for (const row of held.stored.cells.values()) await this.forget(held.ref.id, row);
  });
}

/** 一格那一行的编号：`<板>.<号>`。步骤的名字不进编号——它可以是任何字，存储编号不行。 */
const cellRowId = (board: string, cell: number): string => `${board}.${String(cell)}`;

/** Bootstrap and conflict recovery share the same row decoder. */
function* decodeBoards(rows: Awaited<ReturnType<BoardRowStore["list"]>>, claimed: Set<string>,
  skipped: (id?: string, cell?: number) => void): Generator<Held> {
  const cells = new Map<string, { readonly at: number; readonly value: StoredBoardCell }>();
  for (const row of rows) {
    const value = row.value;
    if (value?.kind !== "cell") {
      const old = value as unknown as { id?: unknown; nodes?: unknown; kind?: unknown };
      const retired = old?.kind === undefined && old?.id === row.id && Array.isArray(old.nodes) &&
        (row.shape === undefined || row.shape === 1);
      if (value?.kind !== "board" && !retired) skipped(row.id);
      continue;
    }
    const { board, cell, node, runs } = value;
    if (typeof board !== "string" || !Number.isSafeInteger(cell) || cell < 1 || row.id !== cellRowId(board, cell) ||
        typeof node?.id !== "string" || !Array.isArray(node.attempts) || !Array.isArray(node.dependsOn) || !Array.isArray(node.reports) ||
        node.attempts.some(attempt => typeof attempt?.state !== "string" || typeof attempt.session?.id !== "string") ||
        (node.wait !== undefined && !node.wait?.ref?.id) ||
        (node.continuation !== undefined && (!node.continuation?.target?.session?.id || !node.continuation.wait?.ref?.id)) ||
        (runs !== undefined && (!Array.isArray(runs) || runs.some(entry => entry?.node !== node.id || typeof entry.run !== "string")))) {
      skipped(row.id);
      continue;
    }
    cells.set(row.id, { at: row.at, value });
  }
  /** 有板头列着的格（读进来的板和读不了的板都算）；没人列着的读完删掉（见下）。 */
  for (const row of rows) {
    if (row.value?.kind !== "board") continue;
    const head = row.value;
    if (!isWireIdentifier(head.id) || head.id !== row.id || typeof head.key !== "string" || !Number.isSafeInteger(head.version) ||
        !Number.isSafeInteger(head.nextCell) || head.nextCell < 1 || !Array.isArray(head.cells) ||
        head.cells.some(cell => !Number.isSafeInteger(cell) || cell < 1 || cell >= head.nextCell) ||
        new Set(head.cells).size !== head.cells.length) {
      skipped(row.id);
      continue;
    }
    for (const cell of head.cells) claimed.add(cellRowId(head.id, cell));
    // 板头和它的格是同一次提交落下的：板头列着、盘上却没有（或对不上），是存储坏了，不是删到一半。这张板不读进来、
    // 不补空格，它的行原样留在盘上；别的板照常读回（113-7 R4-10）。它的键不进 `byKey`，同一个键再开是一张新板。
    const listed: { readonly cell: number; readonly at: number; readonly value: StoredBoardCell }[] = [];
    let missing: number | undefined;
    for (const cell of head.cells) {
      const found = cells.get(cellRowId(head.id, cell));
      if (found === undefined || found.value.board !== head.id || found.value.cell !== cell) { missing = cell; break; }
      listed.push({ cell, ...found });
    }
    if (missing !== undefined) {
      skipped(head.id, missing);
      continue;
    }
    const held: Held = {
      // 引用**重新铸**：存下去的那个是上一个进程铸的。
      ref: Object.freeze(mintRef("task-board", head.id)),
      key: head.key,
      version: head.version,
      nodes: new Map(),
      order: [],
      runs: new Map(),
      resumed: new Map(),
      stored: { head: row.at, nextCell: head.nextCell, cells: new Map() },
      ...(head.keepFinished === undefined ? {} : { keepFinished: head.keepFinished }),
    };
    for (const { cell, at, value } of listed) {
      const { node, runs, resumed } = value;
      held.nodes.set(node.id, snapshotNode(node));
      held.order.push(node.id);
      held.stored.cells.set(node.id, { cell, at });
      for (const entry of runs ?? []) held.runs.set(entry.run, entry);
      if (resumed !== undefined) held.resumed.set(node.id, resumed);
    }
    yield held;
  }
}
