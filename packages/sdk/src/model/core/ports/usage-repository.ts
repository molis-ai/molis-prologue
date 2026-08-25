import type { ExactRef } from "../../../kernel/identity.js";
import type { UsageReceiptV2 } from "../domain/usage.js";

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

export interface UsageReceiptRepositoryV2 {
  persist(input: UsageReceiptPersistInputV2): Promise<UsageReceiptV2>;
  get(input: UsageReceiptReadInputV2): Promise<UsageReceiptV2>;
  inspect(input: UsageReceiptReadInputV2): Promise<UsageReceiptInspectResultV2>;
}
