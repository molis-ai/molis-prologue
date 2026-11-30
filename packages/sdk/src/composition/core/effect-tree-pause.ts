/**
 * **一棵会话树里有一笔结果未知的写时，整棵树暂停改写（113-7 H1，方案 A）。**
 *
 * 一笔写派出去了、回执丢了（`reconcile-required`），谁也说不清它做没做成。这时这棵会话树里的每一条会话——那一笔所在
 * 的会话、它的祖先、祖先派出的其他孩子——都不许再发改写类的调用（`read` 之外的那几档）、也不许派新的孩子：换一个
 * 会话、换一个幂等键把同一件事再做一遍，就是底线 #3 说的「自动重做」。读、提问、回信、给人的最后一段话照常。
 *
 * 树按**根会话**认（`subagentTreeRoot`），所以兄弟也在里面；别的会话树、同一台 Runtime 上的别的空间不受影响。
 * 暂停不落盘、不是一种状态：每次过门现查效果链上还开着的未知写（`openEffects`）和子任务登记的投影
 * （`requiresReconciliation`）。App 经 `runtime.effects.reconcile` 收口之后，下一次过门就放行——同一跑里当场恢复，
 * 不重启、不重派。
 *
 * App 当场知道：效果链上一出现新的未知写，就往这棵树里每一条正在跑的 Run 上发一条 `effect-unknown`（哪一笔、哪条会话、
 * 树根、哪一档、摘要）。人确认那一笔已经发生（`person-confirmed-happened`）之后，同一棵树里正在跑的 Run 在下一个
 * 模型边界读到一句「那一步人确认已经做完了，别再做」。
 */

import type { Effect, EffectChain } from "../../effect-policy/core/index.js";
import { mintRef } from "../../kernel/core/index.js";
import type { ModelEvent } from "../../model/core/index.js";
import { subagentSessionDescendants, subagentTreeRoot, type SubagentRegistry } from "../../orchestration/core/index.js";

/** 这一跑在树上的出口：往它的事件账发事件，或在下一个模型边界给模型留一句话。 */
interface WatchedRun {
  readonly session: string;
  readonly emit: (event: ModelEvent) => void;
  readonly note: (text: string) => void;
}

export interface EffectTreePause {
  /** 这条会话所在的树此刻暂停着就回一句说给模型的话（哪几笔、读照常）；没暂停是 `undefined`。 */
  pausedNotice(session: string): string | undefined;
  /** 一跑开始驱动时登记，终态时（回来的那个函数）去掉。 */
  watchRun(runId: string, run: WatchedRun): () => void;
  /** 效果链上可能出现了新的未知写：对还没报过的那几笔，往它们那棵树里正在跑的 Run 上发 `effect-unknown`。 */
  announce(): void;
  /** 一笔收了口：人确认已经发生的，告诉那棵树里正在跑的 Run 别再做。 */
  settled(effect: Effect): void;
}

export function createEffectTreePause(input: {
  readonly effects: Pick<EffectChain, "openEffects">;
  readonly registry: Pick<SubagentRegistry, "list" | "requiresReconciliation">;
}): EffectTreePause {
  const runs = new Map<string, WatchedRun>();
  const announced = new Set<string>();

  const rootOf = (session: string): string => subagentTreeRoot(session, input.registry.list());
  const treeOf = (root: string): ReadonlySet<string> => subagentSessionDescendants(root, input.registry.list());
  const unknownIn = (tree: ReadonlySet<string>): readonly Effect[] =>
    input.effects.openEffects().filter((one) => one.proposal.origin?.session !== undefined && tree.has(one.proposal.origin.session));
  const liveIn = (tree: ReadonlySet<string>): readonly WatchedRun[] => [...runs.values()].filter((one) => tree.has(one.session));

  return {
    pausedNotice(session) {
      const root = rootOf(session);
      if (!input.registry.requiresReconciliation(root)) return undefined;
      const open = unknownIn(treeOf(root));
      const which = open.length === 0
        ? "a subagent in this session tree ended without a reliable result"
        : open.map((one) => `effect ${one.ref.id} (${one.proposal.kind}, session ${one.proposal.origin?.session ?? "?"}: ${one.proposal.summary})`).join("; ");
      return `Writes in this session tree are paused until the App reconciles ${which}. ` +
        "It was dispatched and its result is unknown: do not redo it or work around it. Reads, questions, replies and " +
        "your final answer still work; tell the person what is uncertain. Nothing was run.";
    },

    watchRun(runId, run) {
      runs.set(runId, run);
      return () => {
        if (runs.get(runId) === run) runs.delete(runId);
      };
    },

    announce() {
      const open = input.effects.openEffects();
      const still = new Set(open.map((one) => one.ref.id));
      for (const id of [...announced]) if (!still.has(id)) announced.delete(id);
      for (const effect of open) {
        const session = effect.proposal.origin?.session;
        if (session === undefined || announced.has(effect.ref.id)) continue;
        announced.add(effect.ref.id);
        const root = rootOf(session);
        const event: ModelEvent = {
          type: "effect-unknown",
          effectRef: effect.ref,
          session: mintRef("session", session),
          rootSession: mintRef("session", root),
          effectKind: effect.proposal.kind,
          summary: effect.proposal.summary,
        };
        for (const run of liveIn(treeOf(root))) {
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
      if (effect.confirmedBy === undefined || session === undefined) return;
      const text = `Effect ${effect.ref.id} (${effect.proposal.kind}: ${effect.proposal.summary}) was confirmed completed by the person; ` +
        "do not redo it.";
      for (const run of liveIn(treeOf(rootOf(session)))) {
        try {
          run.note(text);
        } catch {
          // 那一跑已经不收话了。
        }
      }
    },
  };
}
