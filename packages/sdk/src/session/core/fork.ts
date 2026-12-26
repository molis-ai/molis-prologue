import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import {
  asContextCompactionResult,
  boundedCompactionOrigin,
  projectSnapshotPart,
  utf8ByteLength,
  renderContextCompactionResult,
  type ContextCompactionRecord,
  type ContextCompactor,
  isResourceSource,
  TAKEN_BACK_RESULT,
} from "../../context/core/index.js";
import type { ModelEvent } from "../../model/core/index.js";
import { boundLimit, type SessionEntry } from "./entries.js";

/**
 * 新线怎么看父线的历史。
 *
 * - `none`：**禁止隐式携带父讨论**。父线聊天不会悄悄出现。
 * - `all`：全部已提交历史。
 * - `anchored`：从某个已提交的锚点起。
 */
export type ContextInheritance = "none" | "all" | "anchored";

export interface ForkInput {
  readonly inheritance: ContextInheritance;
  /** `anchored` 时必填，且**必须是已提交历史**。正在跑的回合不能当锚点。 */
  readonly anchor?: ExactRef<"run">;
  /**
   * 可选的分支摘要。**不装摘要能力时分叉仍可进行**，回执标明没有摘要。
   * 摘要是数据，进新线第一包时按不可信来源处理，不得提权。
   */
  readonly summary?: string;
  /**
   * 让引擎**生成**一份父线摘要，而不是自己给一段。
   *
   * 装了摘要器才生成；没装就是没有摘要——回执里标明，分叉照常进行。
   * 生成失败也一样：**不带着半份父对话冒充摘要**。
   */
  readonly summarise?: boolean;
}

export interface ForkReceipt {
  readonly session: ExactRef<"session">;
  readonly parent: ExactRef<"session">;
  readonly inheritance: ContextInheritance;
  /** 新线带过来的已提交 Run。`none` 时是空的。 */
  readonly inherited: readonly ExactRef<"run">[];
  /** 有没有分支摘要。**没有就是没有**，不拿半份父对话冒充。 */
  readonly summary: string | undefined;
}

/**
 * 算出新线该继承哪些 Run。
 *
 * **这里只做选择，不做复制**——打开中的批准、密钥、授权根能力、正在跑的
 * 回合根本不在这份名单的候选里：候选只有「已终态的 Run」。
 */
export function selectInheritedRuns(input: {
  readonly committed: readonly ExactRef<"run">[];
  readonly fork: ForkInput;
}): readonly ExactRef<"run">[] {
  if (input.fork.inheritance === "none") {
    // 明确要求不继承。**一条也不带**——带一条就是「悄悄出现」。
    return [];
  }
  if (input.fork.inheritance === "all") {
    return [...input.committed];
  }
  const anchor = input.fork.anchor;
  if (input.fork.inheritance !== "anchored" || anchor?.kind !== "run" || anchor.revision !== 1) {
    throw createPrologueError(
      "SESSION_FORK_INVALID",
      "An anchored fork needs an anchor; without one there is nothing to anchor to.",
    );
  }
  const at = input.committed.findIndex((ref) => ref.id === anchor.id);
  if (at < 0) {
    // 锚点不在已提交历史里：可能还在跑，也可能根本不是这条线的。
    // 两种都不能当锚点。
    throw createPrologueError(
      "SESSION_FORK_INVALID",
      "That anchor is not part of this session's committed history.",
    );
  }
  return input.committed.slice(0, at + 1);
}

/**
 * 一条给新线看的、有界的父线摘要。
 *
 * 生成摘要**可以调模型**，但那是装配根的事。这里只负责「拿到的东西
 * 能不能进新线」——拿不到就是没有摘要，**不带半份父对话冒充**。
 */
export type BranchSummarizer = (input: {
  readonly parent: ExactRef<"session">;
  readonly inherited: readonly ExactRef<"run">[];
  readonly events: readonly ModelEvent[];
}) => Promise<string | undefined>;

/** A separate character allowance only applies when requested by the App or Session pack. */
export const DEFAULT_BRANCH_SUMMARY_CHARS = Infinity;

export function boundSummary(summary: string, maxChars: number): string {
  const limit = boundLimit(maxChars, DEFAULT_BRANCH_SUMMARY_CHARS);
  if (summary.length <= limit) return summary;
  let end = 0;
  let count = 0;
  for (const char of summary) {
    if (count++ >= limit) break;
    end += char.length;
  }
  return summary.slice(0, end);
}

/**
 * 分叉要从父线拿的几样：引用、已提交的 Run、回放和条目、开一条新线，以及摘要那一头。
 *
 * 都是父线自己递过来的**取值的方法**，不是父线的内部状态——分叉的规则（继承什么、摘要怎么生成怎么设界、
 * 条目怎么带）在这里，Session 只负责「它有哪些已提交的账」。
 */
interface ForkSource<Child extends ForkChild> {
  readonly ref: ExactRef<"session">;
  /** 父线现在能不能开新线。不能就在这里失败（`SESSION_NOT_ACTIVE`）。 */
  assertActive(): void;
  /** 父线已提交的 Run，按发生顺序。**每次现取**，不是开头捕获的一份。 */
  committedRuns(): readonly ExactRef<"run">[];
  replay(runRef: ExactRef<"run">): Promise<readonly ModelEvent[]>;
  entries(): Promise<readonly SessionEntry[]>;
  /** 开一条新线，和父线同样临时与否。 */
  createChild(content: SessionContent): Promise<Child>;
  readonly maxSummaryBytes?: number;
  readonly maxOriginChars?: number;
  readonly summariseBranch: ContextCompactor | undefined;
  readonly branchSummaryChars: number;
  /** Whether one of these sources of a result is gone, by the time it is now: what it read is not shown to the summariser either. */
  readonly takenBack?: (() => Promise<(sources: readonly string[]) => boolean>) | undefined;
}

interface ForkChild {
  readonly ref: ExactRef<"session">;
}

export function inheritedEntries(entries: readonly SessionEntry[], ids: ReadonlySet<string>, includeSession = true) {
  return entries.filter(one => one.about === undefined ? includeSession : ids.has(one.about.run.id));
}

export interface SessionContent {
  readonly runs: readonly { readonly runId: string; readonly events: readonly ModelEvent[] }[];
  readonly entries: readonly SessionEntry[];
}

/**
 * 从已提交历史选继承范围、生成或接收分支摘要，收齐后一次创建。
 */
export async function forkSession<Child extends ForkChild>(
  source: ForkSource<Child>,
  input: ForkInput,
): Promise<{ readonly session: Child; readonly receipt: ForkReceipt }> {
  source.assertActive();
  const { ref, summariseBranch, branchSummaryChars } = source;
  const committed = source.committedRuns();
  const inherited = selectInheritedRuns({ committed, fork: input });
  /*
   * 摘要有两种来源：调用方自己给一段，或者**让引擎生成**。
   *
   * 生成要有摘要器。没装、或者生成挂了，都是「这一次没有摘要」
   * ——**不带着半份父对话冒充摘要**：半份对话看起来像摘要，而
   * 新线会照着它干活。
   */
  let summary = input.summary === undefined ? undefined : boundSummary(input.summary, branchSummaryChars);
  const replayedRuns = new Map<string, readonly ModelEvent[]>();
  if (summary === undefined && input.summarise === true && summariseBranch !== undefined) {
    const older: ContextCompactionRecord[] = [];
    const instructions: string[] = [];
    const seenSteerIds = new Set<string>();
    const seenInstructions = new Set<string>();
    const gone = await source.takenBack?.(), shown = new Set<string>();
    const pushInstruction = (text: string): void => {
      if (seenInstructions.has(text)) return;
      seenInstructions.add(text);
      instructions.push(text);
    };
    // 只扫新线实际继承的那几轮：锚点之后的未来 Run、`none` 的父讨论都绝不泄进分支摘要。
    for (const runRef of inherited) {
      const events = await source.replay(runRef);
      replayedRuns.set(runRef.id, events);
      const withdrawn = new Set<string>();
      const applied = new Set<string>();
      for (const event of events) {
        if (event.type === "steer-withdrawn") withdrawn.add(event.steerId);
        if (event.type === "steer-applied") applied.add(event.steerId);
      }
      // 连续的 text-delta 是同一段回答，合成一条再交给摘要器；一个 delta 一条会把回答切成碎片。
      let reply: string | undefined;
      const flush = () => {
        if (reply !== undefined) older.push({ role: "assistant", text: reply, source: "assistant" });
        reply = undefined;
      };
      for (const event of events) {
        if (event.type === "prompt" && event.role === "user") {
          if (event.steerId !== undefined) {
            // 只纳入未撤回且在本轮已生效的 steer，按 steerId 去重，避免未读带入重复进 instructions。
            if (withdrawn.has(event.steerId) || !applied.has(event.steerId)) continue;
            flush();
            if (seenSteerIds.has(event.steerId)) continue;
            seenSteerIds.add(event.steerId);
          } else {
            flush();
          }
          if (event.source === undefined || event.source === "person") {
            pushInstruction(event.text);
          }
          continue;
        }
        if (event.type === "steer-applied") {
          flush();
          continue;
        }
        if (event.type === "text-delta") {
          reply = (reply ?? "") + event.text;
          continue;
        }
        if (event.type === "tool-result") {
          flush();
          const origin = boundedCompactionOrigin(event.name, source.maxOriginChars);
          const without = gone?.(event.observationIds ?? []) === true;
          if (!without) for (const id of event.observationIds?.filter(isResourceSource) ?? []) shown.add(id);
          older.push({
            role: "tool",
            text: `${event.name}: ${without ? TAKEN_BACK_RESULT : event.text}`,
            source: "tool-result",
            ...(origin === undefined ? {} : { origin }),
          });
        }
      }
      flush();
    }
    // Asked again as its request goes out, and once it is written: what it was shown may have been taken back since.
    const assertSources = async () => {
      const lost = await source.takenBack?.();
      const current = () => { if (lost?.([...shown])) throw createPrologueError("RESOURCE_NOT_PUBLISHED", "Something the branch summary was made from was taken back."); };
      current();
      return current;
    };
    if (older.length > 0) {
      try {
        /*
         * excerpts 返回复用同一份选择校验 / 来源包装，收成文字；不把对象强转成字符串，也不记住跨轮摘录。
         * 生成出来的超了上界就截断。
         */
        const raw = await summariseBranch({
          ...(source.maxSummaryBytes === undefined ? {} : { maxSummaryBytes: source.maxSummaryBytes }),
          older,
          ...(instructions.length === 0 ? {} : { instructions }),
          ...(shown.size > 0 && { assertSources }),
        });
        await assertSources();
        const result = asContextCompactionResult(raw);
        if (result === undefined) {
          throw new Error("branch summariser returned neither text nor excerpts");
        }
        const text = renderContextCompactionResult(older, result);
        if (text.trim() && (source.maxSummaryBytes === undefined ||
            utf8ByteLength(projectSnapshotPart({ kind: "summary", text }).visible) <= source.maxSummaryBytes)) {
          summary = boundSummary(text, branchSummaryChars);
        }
      } catch {
        // 生成挂了是「这一次没有摘要」。**不编一段，也不带着半份父对话冒充摘要。**
        summary = undefined;
      }
    }
  }

  const runs: SessionContent["runs"][number][] = [];
  // **只搬已提交的事件账。** 打开中的批准、密钥、授权根能力和正在跑的
  // 回合根本不在候选里——候选只有已终态的 Run。
  for (const runRef of inherited) {
    const events = replayedRuns.get(runRef.id) ?? await source.replay(runRef);
    runs.push({ runId: runRef.id, events });
  }
  /*
   * App 的条目跟着继承规则走：`all` 全带；`anchored` 只带指向已继承
   * Run 的那些——一条指着没带过去的 Run 的条目，在新线上是悬空的；
   * `none` 一条不带，带一条就是「悄悄出现」。
   */
  let entries: readonly SessionEntry[] = [];
  if (input.inheritance !== "none") {
    const inheritedIds = new Set(inherited.map((one) => one.id));
    entries = inheritedEntries(await source.entries(), inheritedIds, input.inheritance === "all");
  }
  const child = await source.createChild({ runs, entries });
  return {
    session: child,
    receipt: {
      session: child.ref,
      parent: ref,
      inheritance: input.inheritance,
      inherited,
      summary,
    },
  };
}
