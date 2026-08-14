import type { PolicyReceiptSnapshotV1 } from "../domain/policy-receipt.js";

export interface PolicyReceiptPort {
  issue(input: unknown): Promise<PolicyReceiptSnapshotV1>;
  inspect(ref: unknown): Promise<PolicyReceiptSnapshotV1>;
  revoke(input: unknown): Promise<PolicyReceiptSnapshotV1>;
}
