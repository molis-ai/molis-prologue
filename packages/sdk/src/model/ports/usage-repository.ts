import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import type { AtomicStorePort } from "../../kernel/store.js";
import type { UsageReceiptV2 } from "../domain/usage.js";

export const USAGE_RECEIPT_STORE_KIND = "model.usage-receipt";
export const USAGE_RECEIPT_CODEC_ID = "prologue.model.usage-receipt";
export const USAGE_RECEIPT_CODEC_VERSION = 2;

export type UsageReceiptPersistInputV2 = Readonly<{
  readonly schemaVersion: 1;
  readonly receipt: UsageReceiptV2;
  readonly idempotencyKey: string;
}>;

export type UsageReceiptReadInputV2 = Readonly<{
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"usage-receipt">;
}>;

export type UsageReceiptInspectResultV2 =
  | Readonly<{ readonly state: "absent" }>
  | Readonly<{ readonly state: "present"; readonly receipt: UsageReceiptV2 }>;

export type BindUsageReceiptStoreInputV2 = Readonly<{
  readonly schemaVersion: 1;
  readonly store: Readonly<{
    readonly get: AtomicStorePort["get"];
    readonly commit: AtomicStorePort["commit"];
  }>;
  readonly owner: OwnerScope;
}>;

export interface UsageReceiptRepositoryV2 {
  persist(input: UsageReceiptPersistInputV2): Promise<UsageReceiptV2>;
  get(input: UsageReceiptReadInputV2): Promise<UsageReceiptV2>;
  inspect(input: UsageReceiptReadInputV2): Promise<UsageReceiptInspectResultV2>;
}

export type UsageReceiptCommitApplicationV2 = Readonly<{
  commit(input: UsageReceiptPersistInputV2): Promise<UsageReceiptV2>;
  get(input: UsageReceiptReadInputV2): Promise<UsageReceiptV2>;
  inspect(input: UsageReceiptReadInputV2): Promise<UsageReceiptInspectResultV2>;
}>;
