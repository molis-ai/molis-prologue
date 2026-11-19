
import { redactPublicText } from "../../kernel/core/index.js";

/**
 * 崩溃或重启之后，**列出还开着的东西**。
 *
 * 它**只分类，不自动接着派**：要不要接着是人的决定，而重启那一刻
 * 恰恰是最不该替人做决定的时候——上一次为什么崩，这里一无所知。
 */
export type OpenWorkKind =
  /** 没走到终态的 Run。 */
  | "run"
  /** 打开着的等待（等人点头、等回答）。 */
  | "pending"
  /** 已经派出、结果未知的副作用。**这一类要对账。** */
  | "effect";

export interface OpenWorkItem {
  readonly kind: OpenWorkKind;
  readonly id: string;
  /**
   * 出处：哪条会话、哪个指纹、什么时候开始的。
   *
   * **不带出处的一条等于没列出来**：人拿着一个 id 无从下手。
   */
  readonly origin: {
    readonly session: string | undefined;
    readonly fingerprint: string | undefined;
    readonly startedAtMs: number | undefined;
    /**
     * 哪一次 Run 要的（等待才有）。**重启之后拿它去认那几笔待批**。
     */
    readonly run?: string | undefined;
    /**
     * 那一刻哪个角色在跑（等待才有），精确到 `id@version`。
     *
     * 重启后剩下一排「有个东西想写文件」的时候，人要的正是这个名字。
     * 没绑档案就没有，**不编一个**。
     */
    readonly character?: string | undefined;
  };
  /** 给人看的一句话。不含密钥和不必需正文。 */
  readonly why: string;
}

/**
 * 一次盘点的结果。
 *
 * **「查不到」和「没有打开的」分得开**：前者是这一类根本查不了
 * （落盘坏了、Host 不支持），后者是查过了、确实一个都没有。
 * 混成一个空列表，人会以为一切干净。
 */
export interface OpenWorkReport {
  readonly items: readonly OpenWorkItem[];
  /**
   * 这几类没查成。**列在这里而不是当成空的。**
   */
  readonly unavailable: readonly { readonly kind: OpenWorkKind; readonly why: string }[];
}

export interface OpenWorkSources {
  /**
   * 没走到终态的 Run。查不了就抛——**抛出来会被归进 `unavailable`**。
   *
   * 来源由 Session 主人提供（持久未结束记录和本次进程的活 Run）。
   * 这一册只分类，查询时不改终态。
   */
  runs(): Promise<readonly OpenWorkItem[]>;
  /** 打开着的等待。 */
  pendings(): Promise<readonly OpenWorkItem[]>;
  /**
   * 结果未知的副作用。
   *
   * **状态来自 Host**（见 `host/dispatch`），不由 JS 猜：JS 这一侧只
   * 知道「我发出去了」，知不知道对方收没收到只有 Host 说得清。
   */
  effects(): Promise<readonly OpenWorkItem[]>;
}

/**
 * 盘点一次。
 *
 * 三类各查各的，**一类查不成不影响另外两类**——一次落盘损坏不该让
 * 整个恢复入口失灵，而那正是最需要它的时候。
 */
export async function listOpenWork(sources: OpenWorkSources): Promise<OpenWorkReport> {
  const items: OpenWorkItem[] = [];
  const unavailable: { kind: OpenWorkKind; why: string }[] = [];

  const collect = async (kind: OpenWorkKind, from: () => Promise<readonly OpenWorkItem[]>) => {
    try {
      items.push(...(await from()));
    } catch (error) {
      const rawWhy =
        typeof error === "object" && error !== null
          ? typeof (error as { safeMessage?: unknown }).safeMessage === "string"
            ? (error as { safeMessage: string }).safeMessage
            : typeof (error as { message?: unknown }).message === "string"
              ? (error as { message: string }).message
              : undefined
          : typeof error === "string" && error.length > 0
            ? error
            : undefined;
      unavailable.push({
        kind,
        why: rawWhy === undefined ? "that source could not be read" : redactPublicText(rawWhy),
      });
    }
  };

  await collect("run", () => sources.runs());
  await collect("pending", () => sources.pendings());
  await collect("effect", () => sources.effects());

  return Object.freeze({ items: Object.freeze(items), unavailable: Object.freeze(unavailable) });
}
