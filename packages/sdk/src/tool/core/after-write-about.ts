/** The identity of one after-write check, filled by the SDK and never by the model's arguments. */
export interface AfterWriteCheckAbout {
  /** The operation key of this check's command; the review resource carries the same value. */
  readonly operationKey: string;
  /** The write call that triggered it, when the write had one; its receipt is keyed by this. */
  readonly writeCallId?: string;
  /** The Session and Run the check belongs to, so the App records the checker against the run that wrote. */
  readonly session?: import("../../kernel/core/index.js").ExactRef<"session">;
  readonly run?: import("../../kernel/core/index.js").ExactRef<"run">;
}
