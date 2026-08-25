import type {
  ModelDispatchRouteProfileAuthSchemeV1,
  ModelDispatchRouteProfileKeyV1,
  ModelDispatchRouteProfileRefV1,
} from "../domain/dispatch-route-profile-intent.js";

export type ModelNetworkHostPrepareResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ModelNetworkHostPrepareValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "MODEL_INPUT_INVALID";
    }>;

export type ModelNetworkHostPrepareValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly phase: "prepare";
  readonly routeKey: ModelDispatchRouteProfileKeyV1;
  readonly method: "POST";
  readonly authScheme: ModelDispatchRouteProfileAuthSchemeV1;
  readonly headerName: "content-type";
  readonly headerValue: "application/json";
  readonly profileRef: ModelDispatchRouteProfileRefV1;
  readonly providerEffect: 0;
}>;

export type ModelNetworkHostExecuteResultV1 = Readonly<{
  readonly status: "error";
  readonly code: "MODEL_INPUT_INVALID";
}>;

export interface ModelNetworkPreparationPort {
  prepare(input: unknown): ModelNetworkHostPrepareResultV1 | Promise<ModelNetworkHostPrepareResultV1>;
  execute(input: unknown): ModelNetworkHostExecuteResultV1 | Promise<ModelNetworkHostExecuteResultV1>;
}

export type ModelNetworkInspectStatusV1 =
  | "known_not_dispatched"
  | "active"
  | "dispatched_terminal"
  | "unknown";

export type ModelNetworkInspectTerminalV1 = "ended" | "failed" | "cancelled";

export type ModelNetworkInspectReasonV1 =
  | "HOST_RESPONSE_LOST"
  | "HOST_RESTARTED"
  | "DISPATCH_STATE_AMBIGUOUS"
  | "STREAM_STATE_LOST"
  | "HOST_CONTRACT_VIOLATION";

export type ModelNetworkInspectValueV1 = Readonly<
  | {
      readonly schemaVersion: 1;
      readonly status: "known_not_dispatched";
      readonly receiptDigest: `sha256:${string}`;
    }
  | {
      readonly schemaVersion: 1;
      readonly status: "active";
      readonly dispatchReceiptRef: Readonly<{
        readonly kind: "model-network-dispatch";
        readonly id: string;
        readonly revision: number;
      }>;
      readonly receiptDigest: `sha256:${string}`;
    }
  | {
      readonly schemaVersion: 1;
      readonly status: "dispatched_terminal";
      readonly dispatchReceiptRef: Readonly<{
        readonly kind: "model-network-dispatch";
        readonly id: string;
        readonly revision: number;
      }>;
      readonly terminal: ModelNetworkInspectTerminalV1;
      readonly receiptDigest: `sha256:${string}`;
    }
  | {
      readonly schemaVersion: 1;
      readonly status: "unknown";
      readonly reasonCode: ModelNetworkInspectReasonV1;
      readonly receiptDigest?: `sha256:${string}`;
    }
>;

export type ModelNetworkInspectResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ModelNetworkInspectValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MODEL_INPUT_INVALID" }>;

export interface ModelNetworkHostInspectPort {
  prepare(input: unknown): ModelNetworkHostPrepareResultV1 | Promise<ModelNetworkHostPrepareResultV1>;
  execute(input: unknown): ModelNetworkHostExecuteResultV1 | Promise<ModelNetworkHostExecuteResultV1>;
  inspect(input: unknown): ModelNetworkInspectResultV1;
}

export type ModelNetworkCancelOutcomeV1 =
  | "cancelled_before_dispatch"
  | "cancel_requested_after_dispatch"
  | "already_terminal"
  | "unknown";

export type ModelNetworkCancelReasonV1 =
  | "caller"
  | "connect_timeout"
  | "idle_timeout"
  | "total_timeout";

export type ModelNetworkCancelValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly outcome: ModelNetworkCancelOutcomeV1;
  readonly dispatchKnown: boolean;
  readonly receiptDigest: `sha256:${string}`;
}>;

export type ModelNetworkCancelResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ModelNetworkCancelValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MODEL_INPUT_INVALID" }>;

export interface ModelNetworkHostCancelPort {
  prepare(input: unknown): ModelNetworkHostPrepareResultV1 | Promise<ModelNetworkHostPrepareResultV1>;
  execute(input: unknown): ModelNetworkHostExecuteResultV1 | Promise<ModelNetworkHostExecuteResultV1>;
  inspect(input: unknown): ModelNetworkInspectResultV1;
  cancel(input: unknown): ModelNetworkCancelResultV1;
}
