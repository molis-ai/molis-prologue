/**
 * App 装配的协作口（[统一协作合同](../../../../../docs/slices/taskboard-collaboration.md)「派出的四步」）。
 *
 * SDK 只在协作的关口问 App 一句：这一次派出，App 同不同意（身份、角色、目录、模型、预算预留都是 App 的事）。
 * SDK 不解释预算，也不替 App 记账：App 给的预留引用只作为不透明字符串记在那次尝试上。
 * 不给就是没有这一道 App 复核，只做 Runtime 自己的核对。
 */

import type { ExactRef } from "../../kernel/core/index.js";
import type { Continuation } from "./taskboard.js";
import { boundedNote } from "./taskboard-contract.js";

/** 一次派出送给 App 复核的事实：谁、在哪个步骤底下、要派给谁、带什么。全是引用与名字，没有正文。 */
export interface DispatchAdmission {
  /** 孩子的步骤：它所在的板与步骤编号。 */
  readonly board: string;
  readonly node: string;
  /** 派出方：这一跑绑的板、持着的步骤（只绑板、没持步骤时没有 `node`，孩子的步骤在板顶层），以及它的会话与 Run。 */
  readonly parent: {
    readonly board: string;
    readonly node?: string;
    readonly session: ExactRef<"session">;
    readonly run: ExactRef<"run">;
  };
  /** 孩子的会话（此刻还没有 Run）。 */
  readonly child: { readonly session: ExactRef<"session"> };
  /** 模型给的子键。 */
  readonly key: string;
  readonly character?: ExactRef<"character">;
  /** 求交之后孩子实际拿到的工具名单。 */
  readonly tools: readonly string[];
  /** 孩子选的工作区编号（冻结档位里的 id），没选就没有。 */
  readonly workspace?: string;
  readonly model: string;
}

/** App 的答复。拒绝带稳定的原因码（有界）；同意可带不透明的预算预留引用，记在那次尝试上。 */
export type DispatchVerdict =
  | { readonly admit: true; readonly reservation?: string }
  | { readonly admit: false; readonly code: string; readonly note?: string };

/**
 * 协作口里的字段上限。**标识类字段原样收**：预留引用、原因码是 App 会拿去和自己的编号比对的，超了照旧明确拒（零派出），
 * 不截短成一个 App 不认识的编号。只有给人看的说明超长截断、以 `…` 收尾，不因话多改判（113-7 `OM-O11`）。
 */
export const MAX_DISPATCH_RESERVATION_CHARS = 200;
export const MAX_DISPATCH_REFUSAL_CODE_CHARS = 64;
export const MAX_DISPATCH_REFUSAL_NOTE_CHARS = 200;

/**
 * App 对一次派出的答复按规矩读。不合规矩一律按拒绝算（`HOST_FAILED`，零派出），不当成同意：不是对象、`admit` 不是布尔、
 * 同意带的预留引用不是 1–200 字的字符串、拒绝的码不是 1–64 字的字符串。说明是给人看的：超长截断后照收，不是字符串就
 * 丢掉，都不改判（与接续的 `startContinuation` 答复同一口径）。
 */
export function readDispatchVerdict(answer: unknown): DispatchVerdict {
  const refused = (code: string): DispatchVerdict => ({ admit: false, code });
  if (typeof answer !== "object" || answer === null) return refused("HOST_FAILED");
  const held = answer as { readonly admit?: unknown; readonly reservation?: unknown; readonly code?: unknown; readonly note?: unknown };
  if (held.admit === true) {
    if (held.reservation === undefined) return { admit: true };
    return typeof held.reservation === "string" && held.reservation.length >= 1 && held.reservation.length <= MAX_DISPATCH_RESERVATION_CHARS
      ? { admit: true, reservation: held.reservation }
      : refused("HOST_FAILED");
  }
  if (held.admit !== false) return refused("HOST_FAILED");
  if (typeof held.code !== "string" || held.code.length < 1 || held.code.length > MAX_DISPATCH_REFUSAL_CODE_CHARS) return refused("HOST_FAILED");
  return { admit: false, code: held.code, ...(typeof held.note === "string" ? { note: boundedNote(held.note, MAX_DISPATCH_REFUSAL_NOTE_CHARS) } : {}) };
}

export interface CollaborationHost {
  /** Reacquire App capacity at the model boundary, including after a question or pause. No prompt crosses this port. */
  beforeChildDispatch?(child: { readonly session: ExactRef<"session">; readonly run: ExactRef<"run"> }): Promise<(() => void) | undefined>;
  /**
   * 派出前的 App 复核。拒绝：这次尝试记 `refused`、步骤原样退回、零派出；抛错或认不出是同意还是拒绝一律按拒绝算
   * （码 `HOST_FAILED`），不当成同意。预留引用与原因码原样收、超长照旧按拒绝算；只有说明超长截断后照收（`readDispatchVerdict`）。
   */
  admitDispatch(request: DispatchAdmission): Promise<DispatchVerdict>;
  /**
   * 一条接续可以自动起跑了：等待满足（或失败而 `onFailure: continue`）、`auto` 为真、这一步没有活着的跑、那个会话此刻没有一跑在跑或正在开
   * （一个会话同时只起一轮；有就先不问，等它没有了再问）。App 起一个跑——
   * `startAgentRun({ agent: { idempotencyKey: continuation.requestKey }, collaboration: { board, node } })`，等待的结果已经进了
   * 那个会话的下一轮——回 Run；不起（没权限、预算不够、模型不可用、撤权）就回拒绝和原因码，接续记 `blocked`。
   * 现在不起、过后再说（会话正忙，或这个会话由 App 的另一部分自己起跑）就回 `later`：接续回 `eligible`，不记 `blocked`；那个会话下次
   * 没有跑了再问一次，App 也可以随时用同一个请求键自己起。忙的不是这个会话（存储占用、别的请求正在路上），等不到「没有跑了」，就带
   * `again`：Runtime 自己隔一会儿再问，越问越慢（2 秒起，最长 30 秒），这期间同一会话又结束的等待等到那时一起走（开了 `continuationCoalesceMs` 就合成一次请求）。
   * 要由本人决定就回 `held`：接续停在 `eligible`、原因写在接续上（`Continuation.reason`），到点不再问；本人用请求键起跑，或那个会话
   * 又跑完一轮、App 调 `runtime.waits.askAgain`、重开之后，才再问。
   * 同一个会话一次只问一件：上一次还没答，后到的排在后面。
   * 抛错或答复不合规矩按拒绝算（码 `HOST_FAILED`）。不给这一口，接续停在 `eligible`，App 看图事件自己起同一个键。
   */
  startContinuation?(request: ContinuationStartRequest): Promise<ContinuationStartAnswer>;
}

/** 起一条接续：哪条接续、挂在哪个位置（板、步骤、此刻的代次）。 */
export interface ContinuationStartRequest {
  /** Other ready waits carried into the same wake-up. Only the primary scope authorizes this run. */
  readonly coalesced?: readonly Pick<ContinuationStartRequest, "scope" | "continuation">[];
  readonly continuation: Continuation;
  readonly scope: { readonly board: string; readonly node: string; readonly generation: number };
}

/** App 的答复：起了的那一跑，拒绝，过后再说，或留给本人（原因码有界，同派出的拒绝）。 */
export type ContinuationStartAnswer =
  | { readonly run: ExactRef<"run"> }
  | { readonly refused: { readonly code: string; readonly note?: string } }
  | { readonly later: { readonly code: string; readonly note?: string; /** Nothing in this session will tell when it is over: the Runtime asks again by itself. */ readonly again?: true } }
  /** Left to the person, with why. */
  | { readonly held: { readonly code: string; readonly note?: string } };
