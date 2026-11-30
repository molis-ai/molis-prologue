import {
  createPrologueError,
  fingerprintText,
  mintRef,
  stableStringify,
  type ExactRef,
} from "../../kernel/core/index.js";
import { DEFAULT_BOARD_LIMITS, MAX_BOARD_INPUT_REFS, originsField, type BoardChange, type BoardLimits, type BoardEvent, type BoardRowStore, type Held, type TaskBoard, type TaskBoardStore, type TaskNode } from './taskboard-contract.js';
import { draftOf, normalize, prune, staleness, stamp, validateProposal, view } from './taskboard-graph.js';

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
  admitted = new Map<string, string>();
  admitting = new Map<string, Promise<TaskBoard>>();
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
        ...(held.intake === undefined ? {} : { intake: held.intake }),
        ...(held.standing === undefined ? {} : { standing: held.standing }),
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
    if (view(held).terminal) {
      throw createPrologueError("TASKBOARD_TERMINAL", "That board reached a terminal state; it does not take further changes.");
    }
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
  hydrate: TaskBoardStore['hydrate'] = async () => {
    if (this.store === undefined) {
      return;
    }
    // **落盘那份是真相。** 不读回来，这张表只剩这个进程里发生过的。
    for (const row of await this.store.list(this.scope)) {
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
        version: row.value.version,
        nodes,
        order: row.value.nodes.map((node) => node.id),
        intake: row.value.intake,
        runs,
        ...(row.value.standing === undefined ? {} : { standing: row.value.standing }),
      });
      if (row.value.intake !== undefined) {
        this.admitted.set(row.value.intake.key, row.value.id);
      }
    }
  };
  admit: TaskBoardStore['admit'] = async (proposal, given) => {
    const limits = this.limitsOf(given);
    const fingerprint = fingerprintText(stableStringify(proposal.nodes));
    const key = proposal.idempotencyKey;
    if (key !== undefined) {
      const pending = this.admitting.get(key);
      if (pending !== undefined) await pending.catch(() => undefined);
    }
    const run = async (): Promise<TaskBoard> => {
      if (key !== undefined) {
        const already = this.admitted.get(key);
        if (already !== undefined) {
          const held = this.boards.get(already);
          if (held !== undefined) {
            if (held.intake?.fingerprint !== fingerprint) {
              throw createPrologueError("TASKBOARD_CONFLICT", `The key "${key}" was already used for a different plan; nothing changed.`);
            }
            return view(held);
          }
        }
      }
      validateProposal(proposal, limits);
      const dependsOn = (deps: readonly string[]): string[] => [...new Set(deps)];
      const held: Held = {
        ref: mintRef("task-board", this.newId()),
        version: 1,
        nodes: new Map(),
        order: [],
        intake: key === undefined ? undefined : { key, fingerprint },
        runs: new Map(),
        ...(proposal.standing === undefined ? {} : { standing: { keepFinished: proposal.standing.keepFinished } }),
      };
      for (const node of proposal.nodes) {
        held.nodes.set(node.id, {
          id: node.id, title: node.title, dependsOn: dependsOn(node.dependsOn), parent: node.parent,
          onFailure: node.onFailure, state: "not-started", assignee: node.assignee, reports: [],
          generation: 1, attempts: [], ...originsField(node.origins, `Node "${node.id}"`, limits.maxInputRefs),
        });
        held.order.push(node.id);
      }
      normalize(held);
      await this.save(held);
      this.boards.set(held.ref.id, held);
      if (held.intake !== undefined) this.admitted.set(held.intake.key, held.ref.id);
      return view(held);
    };
    if (key === undefined) return run();
    const task = run();
    this.admitting.set(key, task);
    try { return await task; } finally { if (this.admitting.get(key) === task) this.admitting.delete(key); }
  };
}
