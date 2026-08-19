import type { UsageReceiptV1 } from "../domain/usage.js";

export const USAGE_RECEIPT_STORE_KIND = "model.usage-receipt";
export const USAGE_RECEIPT_CODEC_ID = "prologue.model.usage-receipt";
export const USAGE_RECEIPT_CODEC_VERSION = 1;

export type UsageReceiptStoreResultV1 = UsageReceiptV1;

export interface UsageReceiptRepository {
  persist(input: unknown): Promise<UsageReceiptStoreResultV1>;
  get(input: unknown): Promise<UsageReceiptStoreResultV1>;
}
