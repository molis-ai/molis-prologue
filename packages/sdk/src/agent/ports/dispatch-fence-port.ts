import type { DispatchFenceSnapshotV1 } from "../domain/dispatch-fence-intent.js";

export type { DispatchFenceSnapshotV1 } from "../domain/dispatch-fence-intent.js";

export type DispatchFenceOperationV1 = "issue" | "inspect" | "revoke";

export interface DispatchFencePort {
  issue(input: unknown): Promise<DispatchFenceSnapshotV1>;
  inspect(input: unknown): Promise<DispatchFenceSnapshotV1>;
  revoke(input: unknown): Promise<DispatchFenceSnapshotV1>;
}
