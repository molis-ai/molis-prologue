import {
  createPrologueError,
  mintRef,
  type ExactRef,
} from "../../kernel/core/index.js";
import { BOARD_KEY_CHARS, DEFAULT_BOARD_LIMITS, MAX_BOARD_INPUT_REFS, type BoardChange, type BoardLimits, type BoardEvent, type BoardRowStore, type Held, type TaskBoard, type RunBoard, type TaskBoardStore, type TaskNode } from './taskboard-contract.js';
import { draftOf, prune, staleness, stamp, view } from './taskboard-graph.js';

/** Owns board state, persistence, CAS and the per-board write lane. */
export class BoardRepository {
  constructor(readonly newId: () => string, private readonly store?: BoardRowStore, private readonly limits: BoardLimits = DEFAULT_BOARD_LIMITS) { }
  /** 这一次用的上界：调用方给的盖过这张表建时拿到的那份，没给的栏用表上的。 */
  limitsOf = (given: BoardLimits | undefined): BoardLimits & { readonly maxInputRefs: number } => ({
    ...this.limits,
    ...given,
    maxInputRefs: given?.maxInputRefs ?? this.limits.maxInputRefs ?? MAX_BOARD_INPUT_REFS,
  });
  boards = new Map<string, Held>();
  /** The caller's key → the board it opened. */
  byKey = new Map<string, string>();
  opening = new Map<string, Promise<TaskBoard>>();
  scope = { kind: "global" } as const;
  runOwner = new Map<string, string>();
  SHAPE = 1;
  ROW_VERSION = 1;
  save = async (held: Held): Promise<void> => {
    prune(held);
    stamp(held);
    await this.persist(held);
    const live = held.source;
    if (live === undefined)
      return;
    live.version = held.version;
    live.nodes = held.nodes;
    live.order = held.order;
    live.runs = held.runs;
    live.resumed = held.resumed;
    for (const [run, board] of this.runOwner)
      if (board === live.ref.id && !live.runs.has(run))
        this.runOwner.delete(run);
    for (const run of live.runs.keys())
      this.runOwner.set(run, live.ref.id);
  };
  persist = async (held: Held): Promise<void> => {
    if (this.store === undefined) {
      return;
    }
    await this.store.put({
      scope: this.scope,
      id: held.ref.id,
      version: this.ROW_VERSION,
      shape: this.SHAPE,
      value: {
        id: held.ref.id,
        version: held.version,
        nodes: held.order.map((id) => held.nodes.get(id) as TaskNode),
        key: held.key,
        ...(held.keepFinished === undefined ? {} : { keepFinished: held.keepFinished }),
        ...(held.runs.size === 0 ? {} : { runs: [...held.runs.values()] }),
      },
    });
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
  guard = (ref: ExactRef<"task-board">, expectedVersion: number | undefined, touched?: readonly string[]): Held => {
    const held = this.heldOf(ref);
    staleness(held, expectedVersion, touched);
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
  hydrate: RunBoard['hydrate'] = async () => {
    if (this.store === undefined) {
      return;
    }
    // **落盘那份是真相。** 不读回来，这张表只剩这个进程里发生过的。
    for (const row of await this.store.list(this.scope)) {
      // A row opened by no key is not a board this version opens (rows from before boards were opened by key).
      const key = row.value.key;
      if (key === undefined) continue;
      /*
       * 读回来的先归一。**这是外面的数据进来那道边界**——盘上那份
       * 可能是「负责人」和「进展」这两栏出现之前存的，那时的行里
       * 根本没有这两个键。不归一的话，第一次翻页就会去读一个
       * `undefined` 的 `reports`。
       */
      const nodes = new Map(row.value.nodes.map((node) => [
        node.id,
        // A step stored before P2k does not say when it changed: it counts as changed at the board's version.
        { ...node, assignee: node.assignee, reports: node.reports ?? [], generation: node.generation ?? 1, attempts: node.attempts ?? [], changedAt: node.changedAt ?? row.value.version },
      ] as const));
      const runs = new Map((row.value.runs ?? []).map((entry) => [entry.run, entry] as const));
      for (const run of runs.keys())
        this.runOwner.set(run, row.value.id);
      this.boards.set(row.value.id, {
        // 引用**重新铸**：存下去的那个是上一个进程铸的。
        ref: mintRef("task-board", row.value.id),
        key,
        version: row.value.version,
        nodes,
        order: row.value.nodes.map((node) => node.id),
        runs,
        resumed: new Map(),
        ...(row.value.keepFinished === undefined ? {} : { keepFinished: row.value.keepFinished }),
      });
      this.byKey.set(key, row.value.id);
    }
  };
  open: TaskBoardStore['open'] = async (input, given) => {
    const limits = this.limitsOf(given);
    const { key, keepFinished } = input;
    if (typeof key !== "string" || key.length < 1 || key.length > BOARD_KEY_CHARS) {
      throw createPrologueError("TASKBOARD_PROPOSAL_INVALID", `A board is opened by a key of 1 to ${String(BOARD_KEY_CHARS)} characters.`);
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
      const held: Held = {
        ref: mintRef("task-board", this.newId()),
        key,
        version: 1,
        nodes: new Map(),
        order: [],
        runs: new Map(),
        resumed: new Map(),
        ...(keepFinished === undefined ? {} : { keepFinished }),
      };
      await this.save(held);
      this.boards.set(held.ref.id, held);
      this.byKey.set(key, held.ref.id);
      return view(held);
    })();
    this.opening.set(key, task);
    try { return await task; } finally { if (this.opening.get(key) === task) this.opening.delete(key); }
  };
}
