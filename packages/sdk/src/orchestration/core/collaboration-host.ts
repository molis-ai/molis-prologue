/**
 * App 装配的协作口（[统一协作合同](../../../../../docs/slices/taskboard-collaboration.md)「派出的四步」）。
 *
 * SDK 只在协作的关口问 App 一句：这一次派出，App 同不同意（身份、角色、目录、模型、预算预留都是 App 的事）。
 * SDK 不解释预算，也不替 App 记账：App 给的预留引用只作为不透明字符串记在那次尝试上。
 * 不给就是没有这一道 App 复核，只做 Runtime 自己的核对。
 */

import type { ExactRef } from "../../kernel/core/index.js";

/** 一次派出送给 App 复核的事实：谁、在哪个步骤底下、要派给谁、带什么。全是引用与名字，没有正文。 */
export interface DispatchAdmission {
  /** 孩子的步骤：它所在的板与步骤编号。 */
  readonly board: string;
  readonly node: string;
  /** 派出方：这一跑绑定的步骤，以及它的会话与 Run。 */
  readonly parent: {
    readonly board: string;
    readonly node: string;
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

/** 协作口里的字段上限。超了按拒绝算，不截断。 */
export const MAX_DISPATCH_RESERVATION_CHARS = 200;
export const MAX_DISPATCH_REFUSAL_CODE_CHARS = 64;
export const MAX_DISPATCH_REFUSAL_NOTE_CHARS = 200;

export interface CollaborationHost {
  /**
   * 派出前的 App 复核。拒绝：这次尝试记 `refused`、步骤原样退回、零派出；抛错或答复不合规矩一律按拒绝算
   * （码 `HOST_FAILED`），不当成同意。
   */
  admitDispatch(request: DispatchAdmission): Promise<DispatchVerdict>;
}
