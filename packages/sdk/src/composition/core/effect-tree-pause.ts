/**
 * **一棵会话树里有一笔结果未知的写时，整棵树暂停改写（113-7 H1，方案 A）。**
 *
 * 一笔写派出去了、回执丢了（效果链上 `reconcile-required` 的那一笔），谁也说不清它做没做成。这时这棵会话树里的每一条
 * 会话——那一笔所在的会话、它的祖先、祖先派出的其他孩子——都不许再发改写类的调用（`read` 之外的那几档）、也不许派
 * 新的孩子：换一个会话、换一个幂等键把同一件事再做一遍，就是底线 #3 说的「自动重做」。读、提问、给人的最后一段话、
 * 以及会话之间的投递（`session-send` 的回信 / 通知 / 请求、`session-inject`：只写进投递队列，不碰外部世界）照常。
 *
 * 树按**根会话**认（`sessionTreeRoot`），所以兄弟也在里面；模型经 `session-create` / `session-fork` 建出来的会话挂在
 * 建它的会话底下，同样在里面（113-7 R5）——它的未知写停建它那棵树，那棵树停着时它的写也停。App 自己建的会话、别的
 * 会话树、同一台 Runtime 上的别的空间不受影响。
 * 暂停不落盘、不是一种状态：每次过门现查效果链上还开着的未知写（`openEffects`，重启时效果链自己按 Host 派出栅栏重新
 * 分类），以及读回时读不出来、可能是未知写的那几条效果（`unreadableRecords`，113-7 R4-10：停它所在的树，说不出归属或
 * 整本账读不出时停每一棵树；App 清掉之后放行）。只认真正的未知写——一个崩掉、没有回报却也没有未知写的孩子不让整棵树停（那种没有收口入口，会永远停着）。
 * 收了口（App 经 `runtime.effects.reconcile`，或执行器事后交出它确知的结果）之后，下一次过门就放行——同一跑里当场恢复，不重启、不重派。
 *
 * App 当场知道：效果链上一出现新的未知写，就往这棵树里每一条**正在跑**的 Run 上发一条 `effect-unknown`（哪一笔、
 * 哪条会话、树根、哪一档、摘要）。没有 Run 在跑时没人收到它，App 按 `effects.readRecovery()` 看。那一笔收成
 * 已完成之后（人确认、Host 回执或晚到的结果），同一棵树里正在跑的 Run 在下一次工具结果后面读到一句提醒「已经做完，
 * 别再做」——走确定性提醒那条路（只进给模型的那一份，不落账），落盘出错也不会把那一跑弄失败。
 *
 * 说给模型的话里只有工具名（或动作类别）和副作用档，不带参数、命令行或正文；给 App 的事件照带提案摘要。
 */

import type { Effect, EffectChain, UnreadableRecord } from "../../effect-policy/core/index.js";
import { mintRef } from "../../kernel/core/index.js";
import type { ModelEvent } from "../../model/core/index.js";
import { sessionTreeView, type SessionTreeEdgeSource } from "../../orchestration/core/index.js";

/**
 * 会话之间的投递只写进投递队列（Delivery 那本账），不碰外部世界：树停写时照常，回信、通知、注入都还送得出去。
 * 新派出另由派出那一道门停住；一个被叫去「再做一遍」的兄弟，它自己的改写照样停着。
 */
const DELIVERY_TOOLS: ReadonlySet<string> = new Set(["session-send", "session-inject"]);

/** 要过门的那一下：名字、副作用档，以及它是不是内置那一份（效果链那一侧说不出时不给）。 */
export interface PausedAction {
  readonly name: string;
  readonly kind: string;
  readonly system?: boolean;
}

/** 这一下现在照常：只读的、或是内置投递那两样本来那一档。 */
function exempt(action: PausedAction): boolean {
  return action.kind === "read" ||
    (DELIVERY_TOOLS.has(action.name) && action.kind === "local_write" && action.system === true);
}

/** 这一跑在树上的出口：往它的事件账发事件。 */
interface WatchedRun {
  readonly session: string;
  readonly emit: (event: ModelEvent) => void;
}

export interface EffectTreePause {
  /**
   * 这条会话所在的树此刻暂停着（树里有结果未知的写）就回一句说给模型的话，否则 `undefined`。给了动作时：`read` 那一档
   * 不停；投递那两样只在是内置的、还是 `local_write` 那一档时不停（App 另登记一个更严档位的同名工具，就是外部写，照停）。
   * 不给动作问的是「能不能派新的孩子」。
   */
  pausedNotice(session: string | undefined, action?: PausedAction, runId?: string): string | undefined;
  /** 一跑开始驱动时登记，终态时（回来的那个函数）去掉。 */
  watchRun(runId: string, run: WatchedRun): () => void;
  /** 效果链上可能出现了新的未知写：对还没报过的那几笔，往它们那棵树里正在跑的 Run 上发 `effect-unknown`。 */
  announce(): void;
  /** 一笔收了口：告诉订阅的 App；收成 `completed` 的，给那棵树里正在跑的 Run 各留一句提醒（人确认的说明是人说的）。 */
  settled(effect: Effect): void;
  /** 读不出的那一笔被 App 按「人确认已经发生」清掉：同样给那棵树（说不出归属时每一棵）里正在跑的 Run 留一句。 */
  settledUnreadable(record: UnreadableRecord): void;
  /** 一笔未知写有了结果（收成 `completed` 或 `failed`）。 */
  subscribeSettled(listener: (effect: Effect) => void): () => void;
  /** 取走留给这一跑的提醒（确定性提醒那条路，跟着下一次工具结果交给模型）。 */
  takeNotes(runId: string): readonly string[];
}

/** 说给模型的那一笔：编号、动作（工具名或类别）和副作用档。不带参数、命令行、路径或正文。 */
function describe(effect: Effect): string {
  const subject = effect.proposal.subject;
  const action = subject.what === "tool" ? subject.name : subject.what;
  return `effect ${effect.ref.id} (${action}, ${effect.proposal.kind})`;
}

export function createEffectTreePause(input: {
  readonly effects: Pick<EffectChain, "openEffects" | "unreadableRecords"> & { readonly effectRecoveryIssue?: Error | undefined };
  /**
   * 会话树的全部边（子任务派出 + 模型新建，`orchestration/core/session-tree.ts`），每次现取。`unplaced` 的会话（读回时
   * 那一行坏了）的未知写停每一棵树。
   */
  readonly edges: SessionTreeEdgeSource;
}): EffectTreePause {
  const runs = new Map<string, WatchedRun>();
  const notes = new Map<string, string[]>();
  const announced = new Set<string>();
  const listeners = new Set<(effect: Effect) => void>();

  // 只认改外界的未知写。**这是兜底**：效果链本来就把读（`read`）的说不清收成 `failed`、不进对账；万一哪条路漏了，
  // 一笔读也不让整棵树停写。
  const unknownWrites = (): readonly Effect[] => input.effects.openEffects().filter((one) => one.proposal.kind !== "read");
  const liveIn = (tree: ReadonlySet<string>): readonly [string, WatchedRun][] => [...runs.entries()].filter(([, one]) => tree.has(one.session));

  const confirmed = (session: string | undefined, detail: string) => {
    const view = sessionTreeView(input.edges);
    const tree = session === undefined ? undefined : view.descendants(view.root(session));
    for (const [runId, run] of runs) {
      const known = tree?.has(run.session);
      if (!known && session !== undefined && !view.unplaced(session) && !view.unplaced(run.session)) continue;
      const text = known ? detail : "A previously uncertain operation was confirmed completed. Please do not redo it.";
      notes.set(runId, [...(notes.get(runId) ?? []), text]);
    }
  };

  return {
    pausedNotice(session, action, runId) {
      if (action !== undefined && exempt(action)) return undefined;
      const writes = unknownWrites();
      const ledgerLost = input.effects.effectRecoveryIssue !== undefined;
      const unreadable = ledgerLost ? [] : (input.effects.unreadableRecords?.() ?? []).filter(one => one.unknownOutcome);
      if (!writes.length && !unreadable.length && !ledgerLost) return undefined;
      if (session === undefined) {
        // No inferred relationship between distinct App operations. Exact repeats are checked by the Effect owner.
        if (ledgerLost || (runId !== undefined && writes.some(one => one.proposal.origin?.run === runId)) ||
            unreadable.some(row => row.session === undefined && (!row.run || row.run === runId))) {
          return "A related operation has no verified outcome. Inspect recovery and reconcile it before writing again.";
        }
        return undefined;
      }
      // 说不清挂在哪儿的一端可能在任何树。无来源的独立 App 写与损坏到来源不明的记录不同。
      const view = sessionTreeView(input.edges);
      const tree = view.descendants(view.root(session));
      const related = (id: string) => view.unplaced(session) || tree.has(id) || view.unplaced(id);
      const hidden = "a related operation with an unknown outcome";
      const open: string[] = [];
      for (const one of writes) {
        const owner = one.proposal.origin?.session;
        if (owner !== undefined && related(owner)) open.push(tree.has(owner) ? describe(one) : `effect ${one.ref.id}`);
      }
      if (ledgerLost) open.push("the operation ledger (it could not be read)");
      for (const record of unreadable) {
        if (record.session === undefined || related(record.session)) {
          open.push(record.session && tree.has(record.session) ? `effect ${record.id} (its stored record could not be read)` : hidden);
        }
      }
      if (open.length === 0) return undefined;
      return `Writes and new subagents in this session tree are paused until the App reconciles ${open.join("; ")}. ` +
        "It was dispatched and its result is unknown: do not redo it or work around it. Reads, questions, messages to other " +
        "sessions (session-send, session-inject) and your final answer still work; tell the person what is uncertain. Nothing was run.";
    },

    watchRun(runId, run) {
      runs.set(runId, run);
      return () => {
        if (runs.get(runId) === run) {
          runs.delete(runId);
          notes.delete(runId);
        }
      };
    },

    announce() {
      const open = unknownWrites();
      const still = new Set(open.map((one) => one.ref.id));
      for (const id of [...announced]) if (!still.has(id)) announced.delete(id);
      for (const effect of open) {
        const session = effect.proposal.origin?.session;
        if (session === undefined || announced.has(effect.ref.id)) continue;
        announced.add(effect.ref.id);
        const view = sessionTreeView(input.edges);
        const root = view.root(session);
        const event: ModelEvent = {
          type: "effect-unknown",
          effectRef: effect.ref,
          session: mintRef("session", session),
          rootSession: mintRef("session", root),
          effectKind: effect.proposal.kind,
          summary: effect.proposal.summary,
        };
        for (const [, run] of liveIn(view.descendants(root))) {
          try {
            run.emit(event);
          } catch {
            // 一跑恰好收了场：它的事件账已经关了，别的跑照发。
          }
        }
      }
    },

    settled(effect) {
      announced.delete(effect.ref.id);
      const session = effect.proposal.origin?.session;
      for (const listener of [...listeners]) { try { listener(effect); } catch { /* A reader of the news decides nothing about it. */ } }
      if (effect.state !== "completed" || session === undefined) return;
      confirmed(session, effect.confirmedBy === undefined ? `${describe(effect)} did complete: its result arrived later; do not redo it.`
        : `${describe(effect)} was confirmed completed by ${effect.confirmedBy.by === "person" ? "the person" : "the App, from its own records"}; do not redo it.`);
    },

    settledUnreadable(record) {
      confirmed(record.session, `effect ${record.id} (its stored record could not be read) was confirmed completed. Please do not redo it.`);
    },

    subscribeSettled(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    takeNotes(runId) {
      const held = notes.get(runId) ?? [];
      notes.delete(runId);
      return held;
    },
  };
}
