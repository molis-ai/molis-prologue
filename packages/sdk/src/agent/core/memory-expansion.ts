import type { ExactRef } from "../../kernel/core/index.js";
import type { CountBasis } from "../../context/core/index.js";
import type { MemoryRecallReference } from "../../memory/core/index.js";

/** A queued reference is not evidence of a Provider dispatch. Never contains memory text. */
export interface AgentMemoryExpansionReceipt {
  readonly receiptId: string;
  readonly outcome: "queued" | "none" | "unavailable" | "failed" | "timeout" | "cancelled";
  readonly errorCode?: string;
  readonly queued: readonly { readonly ref: ExactRef<"memory">; readonly version: number }[];
  /** Historical candidates not newly queued, including duplicates and budget omissions.
   * Not a current-read guarantee; do not forward these identities as model-visible data. */
  readonly omitted: readonly { readonly ref: ExactRef<"memory">; readonly version: number }[];
  readonly tokens: number;
  readonly basis: CountBasis;
  readonly remainingTokens: number;
}

/** Trusted App capability bound to this Run; explicit access still requires current authority. */
export interface AgentMemoryControl {
  expand(input: { readonly references: readonly MemoryRecallReference[]; readonly signal?: AbortSignal }): Promise<AgentMemoryExpansionReceipt>;
}
