import type { ExactRef } from "../../../kernel/identity.js";

export type ModelNetworkHostOperationV1 = "prepare" | "execute" | "inspect" | "cancel";

export type ModelNetworkRouteKeyV1 =
  | "openai.chat-completions.v1"
  | "anthropic.messages.v1";

export type ModelNetworkPreparationSnapshotV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly status: "prepared" | "revoked";
  readonly ref: ExactRef<"model-network-preparation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly routeKey: ModelNetworkRouteKeyV1;
  readonly routeProfileRef: ExactRef<"model-network-route-profile">;
  readonly networkRequestDigest: `sha256:${string}`;
  readonly guardDigest: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}>;

export type ModelNetworkOpenResultV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly status: "known_not_dispatched" | "dispatched" | "unknown";
  readonly dispatchReceiptRef?: ExactRef<"model-network-dispatch">;
  readonly frames?: AsyncIterable<unknown>;
}>;

export interface ModelNetworkHostPort {
  prepare(input: unknown): Promise<ModelNetworkPreparationSnapshotV1>;
  execute(input: unknown): Promise<ModelNetworkOpenResultV1>;
  inspect(input: unknown): Promise<ModelNetworkPreparationSnapshotV1>;
  cancel(input: unknown): Promise<ModelNetworkPreparationSnapshotV1>;
}
