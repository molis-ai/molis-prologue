import { createPrologueError } from "../../kernel/core/index.js";
/**
 * **会话树：一条会话挂在哪条会话底下。**
 *
 * 树只由两种边连起来，别的都不算：
 *
 * 1. 派出——一个子任务的会话挂在派它的那条会话底下（子任务登记表的那一行）；
 * 2. 模型新建——模型经系统工具 `session-create` / `session-fork` 建出来的会话挂在建它的那条会话（这一跑所在的会话）
 *    底下（113-7 R5，方案 A）。
 *
 * App 自己建的会话（`runtime.sessions.create`）和 App 直接分叉出来的（`session.fork()`）不挂在任何会话底下，各自是
 * 一棵树的根。树按根认：同一个根底下的全部会话（祖先、子孙、兄弟）是同一作用域（寄信、注入、等信、归档、分叉够得着），
 * 也一起停写（`composition/core/effect-tree-pause.ts`）。
 *
 * 模型新建那一种边随子任务登记一起落在同一个 Host 存储里，重启后读回来。没有这条边的会话（包括这一刀之前建的）就是
 * 自己一棵树的根，不做旧行映射。会话被清除时，它两头的边都删掉（`purge`），盘上不留。边只在这台 Runtime 里记：建它的会话是这一跑自己的，新会话也是这台 Runtime 刚建的，
 * 所以一条边永远连不到别的应用、别的账户或别的空间的会话（C-11）。
 */

/** 树上的一条边：这条会话，挂在哪条会话底下。子任务登记的把手按结构就是一条边。 */
export interface SessionTreeEdge {
  readonly session: { readonly id: string };
  readonly parentSession: { readonly id: string };
}

/**
 * 会话树的边，每次现取。`unplaced`：重启读回时那一行坏了、不知道挂在谁底下的会话（`"any"`：坏到连是哪条会话都读不出）。
 * **只给收紧用**——停写与「子树里有没有未知写」把它们算进每一棵树；作用域（寄信、注入、分叉够得着谁）不认它，不因一行
 * 坏了把谁放进别的树（C-11）。
 */
export type SessionTreeEdgeSource = (() => readonly SessionTreeEdge[]) & {
  readonly unplaced?: () => ReadonlySet<string> | "any";
  /** Predecessors count only for write safety. Never extend delivery, fork or read authority. */
  readonly writeHandoffs?: ReadonlyMap<string, SessionTreeEdge>;
};

/**
 * 这条会话（按已知的边找到它的根）是不是落在一棵说不清挂在哪儿的子树里：它的根正是一条读回时坏了那一行的会话，或者有
 * 一行坏到连会话都读不出。是的话，它可能在任何一棵树里。
 */
export function sessionTreeView(source: SessionTreeEdgeSource) {
  let snapshot: readonly SessionTreeEdge[] | undefined;
  let parents: ReadonlyMap<string, string> | undefined;
  const edges = () => snapshot ??= source.writeHandoffs?.size ? [...source.writeHandoffs.values(), ...source()] : source();
  const root = (id: string) => rootOf(id, parents ??= parentIndex(edges()));
  const lost = source.unplaced?.();
  return {
    root,
    unplaced: (id: string) => lost === "any" || (lost !== undefined && lost.size > 0 && (lost.has(id) || lost.has(root(id)))),
    descendants: (id: string) => sessionTreeDescendants(id, edges()),
  };
}

/** 从这个根往下的全部会话（含根自己）。 */
export function sessionTreeDescendants(rootSessionId: string, edges: readonly SessionTreeEdge[]): Set<string> {
  const children = new Map<string, string[]>();
  for (const { session, parentSession } of edges) {
    const existing = children.get(parentSession.id);
    if (existing) existing.push(session.id);
    else children.set(parentSession.id, [session.id]);
  }
  const ids = new Set([rootSessionId]);
  for (const id of ids) for (const next of children.get(id) ?? []) ids.add(next);
  return ids;
}

/** 这条会话所在那棵树的根（它不挂在谁底下时就是它自己）。 */
export function sessionTreeRoot(sessionId: string, edges: readonly SessionTreeEdge[]): string {
  return rootOf(sessionId, parentIndex(edges));
}

function parentIndex(edges: readonly SessionTreeEdge[]): ReadonlyMap<string, string> {
  const parents = new Map<string, string>();
  for (const { session, parentSession } of edges) {
    if (!parents.has(session.id)) parents.set(session.id, parentSession.id);
  }
  return parents;
}

function rootOf(id: string, parents: ReadonlyMap<string, string>): string {
  const seen = new Set([id]);
  let parent = parents.get(id);
  while (parent !== undefined && !seen.has(parent)) {
    seen.add(parent);
    id = parent;
    parent = parents.get(id);
  }
  return id;
}

/** 两条会话是不是同一棵树（同一个根）。会话本身不带项目字段：这棵树就是结构上的作用域。 */
export function sameSessionTree(a: string, b: string, edges: readonly SessionTreeEdge[]): boolean {
  if (a === b) return true;
  const parents = parentIndex(edges);
  return rootOf(a, parents) === rootOf(b, parents);
}

/** 落盘那一行：模型建出来的会话，和建它的会话。只存两个引用。 */
export interface StoredSessionLink {
  readonly session: string;
  readonly creator: string;
}

/** 这张表落盘要用到的那三件事（装配根把真的那一份传进来；从这里 import `runtime/` 会成环）。 */
export interface SessionLinkRowStore {
  put(input: {
    readonly scope: { readonly kind: "global" };
    readonly id: string;
    readonly shape: number;
    readonly value: StoredSessionLink;
  }): Promise<unknown>;
  /** 给了 `onUnreadable` 就逐行容错：读不出的那一行不列、交给它（行编号就是被建的那条会话，读不出是 `undefined`）。 */
  list(scope: { readonly kind: "global" }, options?: { readonly onUnreadable?: (rowId: string | undefined, recordId: string, at: number | "damaged") => void }):
    Promise<readonly { readonly id: string; readonly at: number; readonly value: StoredSessionLink }[]>;
  /** 删掉这一行（不留墓碑）；没有这一行时什么都不做。 */
  purge(scope: { readonly kind: "global" }, id: string, options?: {
    readonly expectedAt?: number;
    readonly unreadableAt?: number | "damaged";
    readonly beforeCommit?: () => Promise<void | (() => void)>;
  }): Promise<void>;
}

/** 模型新建的那一种边：记下、读回、交给树、随会话清除一起删。 */
export interface SessionCreatorLinks {
  /**
   * 记下「`creator` 里的模型建了 `session`」。先进本进程（树当场就认它），再落盘；落盘失败把错交回去——模型这时
   * 还没拿到新会话的编号，不会把一条重启后就脱离这棵树的会话当成树里的用。
   */
  prepareHandoff(from: string, to: string): {
    readonly rows: readonly Parameters<SessionLinkRowStore["put"]>[0][];
    assertCurrent(): void;
    apply(): void;
  };
  record(session: string, creator: string): Promise<void>;
  /** 现有的全部模型新建边。 */
  edges(): readonly SessionTreeEdge[];
  /**
   * 重启时读回来。读到形状不对的那一行跳过、交给 `onSkipped` 留痕；那条会话（读得出的话）记进 `unplaced`：它自成一棵树，
   * 但停写和未知写判定把它算进每一棵树（读不全按有处理，底线 #3）。
   */
  hydrate(onSkipped?: (session: string | undefined) => void): Promise<void>;
  /** 读回时坏了那一行的会话（`"any"`：有一行连会话都读不出）。清除那条会话时一起去掉。 */
  unplaced(): ReadonlySet<string> | "any";
  /**
   * 这条会话被清除：它作为「被建的」和作为「建它的」那几行都删掉，盘上和本进程里都不留。它建过的会话从此各自
   * 一棵树。可重入：清除中途失败重来时，已经删掉的那几行什么都不做。`current` 是清除那一道的现查（Runtime 关了就停）。
   */
  purge(session: string, current: () => void): Promise<void>;
}

const SCOPE = { kind: "global" } as const;

const ROW_SHAPE = 1;
const wellFormed = (value: StoredSessionLink | undefined): value is StoredSessionLink =>
  typeof value?.session === "string" && value.session.length > 0 && typeof value.creator === "string" && value.creator.length > 0;

/**
 * 逐行容错地读一遍这张表：读得出、形状对的那几行，读不出或形状不对的那几条会话（`bad`），以及连是哪条会话都读不出的
 * （`badAny`）。整张表列不出来时启动收紧归属，清除保留原决定。
 */
async function readRows(store: SessionLinkRowStore): Promise<{
  readonly rows: readonly (StoredSessionLink & { at: number })[];
  readonly bad: Map<string, number | "damaged">;
  readonly badAny: boolean;
}> {
  const bad = new Map<string, number | "damaged">();
  let badAny = false;
  const listed = await store.list(SCOPE, { onUnreadable: (rowId, _record, at) => {
    if (rowId === undefined) badAny = true;
    else bad.set(rowId, at);
  } });
  const rows: (StoredSessionLink & { at: number })[] = [];
  for (const { id, at, value } of listed) {
    if (wellFormed(value) && value.session === id) rows.push({ ...value, at });
    else bad.set(id, at);
  }
  return { rows, bad, badAny };
}

export function createSessionCreatorLinks(input: { readonly store?: SessionLinkRowStore }): SessionCreatorLinks {
  const creators = new Map<string, string>();
  const unplaced = new Set<string>();
  let unplacedAny = false;
  let edges: readonly SessionTreeEdge[] | undefined;
  const currentEdges = () => edges ??= Object.freeze(Array.from(creators, ([session, creator]) =>
    Object.freeze({ session: Object.freeze({ id: session }), parentSession: Object.freeze({ id: creator }) })));
  const set = (session: string, creator: string): void => {
    if (session === creator || creators.has(session)) return;
    creators.set(session, creator);
    edges = undefined;
  };
  return {
    prepareHandoff(from, to) {
      const previous = creators.get(from);
      const rows = [...creators].filter(([, owner]) => owner === from).map(([session]) => ({ session, creator: to }));
      if (previous) rows.push({ session: to, creator: previous });
      return {
        rows: rows.map(value => ({ scope: SCOPE, id: value.session, shape: ROW_SHAPE, value })),
        assertCurrent() {
          if (creators.get(from) !== previous || rows.some(({ session }) => session !== to && creators.get(session) !== from))
            throw createPrologueError("SESSION_HANDOFF_BUSY", "A related Session changed during handoff.");
        },
        apply() {
          if (!rows.length) return;
          for (const { session, creator } of rows) creators.set(session, creator);
          edges = undefined;
        },
      };
    },
    async record(session, creator) {
      set(session, creator);
      await input.store?.put({ scope: SCOPE, id: session, shape: ROW_SHAPE, value: { session, creator } });
    },
    edges: currentEdges,
    unplaced: () => (unplacedAny ? "any" : unplaced),
    async hydrate(onSkipped) {
      if (input.store === undefined) return;
      const read = await readRows(input.store).catch(() => undefined);
      if (read === undefined) {
        // 整张表列不出：一条边都不知道，每一条会话都说不清挂在谁底下。不拦住启动。
        unplacedAny = true;
        onSkipped?.(undefined);
        return;
      }
      for (const value of read.rows) set(value.session, value.creator);
      for (const session of read.bad.keys()) unplaced.add(session);
      if (read.badAny) unplacedAny = true;
      for (const session of read.bad.keys()) onSkipped?.(session);
      if (read.badAny) onSkipped?.(undefined);
    },
    async purge(session, current) {
      current();
      const read = input.store && await readRows(input.store);
      const owned = new Map<string, number>([[session, 0]]);
      if (read && input.store) {
        for (const row of read.rows) {
          if (row.session === session || row.creator === session) owned.set(row.session, row.at);
        }
        for (const [id, at] of owned) {
          current();
          const unreadableAt = read.bad.get(id);
          await input.store.purge(SCOPE, id, {
            ...(unreadableAt !== undefined ? { unreadableAt } : { expectedAt: at }),
            beforeCommit: async () => { current(); return current; },
          });
        }
        current();
        for (const row of read.rows) if (!owned.has(row.session)) set(row.session, row.creator);
        unplaced.clear();
        for (const id of read.bad.keys()) if (!owned.has(id)) unplaced.add(id);
        unplacedAny = read.badAny;
      }
      for (const [id, creator] of creators) if (id === session || creator === session) creators.delete(id);
      unplaced.delete(session);
      edges = undefined;
    },
  };
}
