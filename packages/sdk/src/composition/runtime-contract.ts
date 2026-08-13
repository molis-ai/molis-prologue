import type {
  ClockReading,
  HostCapabilityManifest,
  HostCapabilityRequest,
  PrologueHost,
} from "../host/contract.js";
import type { ExactRef, RuntimeIdentity } from "../kernel/identity.js";
import type { RuntimeModuleId } from "./capability-presets.js";
import type { RuntimeCapabilityTruthReceipt } from "./capability-truth.js";

export type RuntimeState = "starting" | "ready" | "stopping" | "stopped" | "failed";

export interface Runtime {
  readonly identity: RuntimeIdentity;
  readonly state: RuntimeState;
  readonly hostCapabilities: HostCapabilityManifest;
  readonly capabilityTruth: RuntimeCapabilityTruthReceipt;
  shutdown(input: { readonly deadlineMs: number }): Promise<ShutdownReceipt>;
}

export interface RuntimeAdapter {
  readonly module: RuntimeModuleId;
  readonly adapterId: string;
  readonly version: string;
  readonly fingerprint: string;
  readonly requiredCapabilities: readonly HostCapabilityRequest[];
  attach(input: Readonly<{
    identity: RuntimeIdentity;
    host: PrologueHost;
    operations: RuntimeOperationGate;
  }>): Promise<RuntimeAdapterAttachment>;
}

export interface RuntimeOperationGate {
  begin(ref: ExactRef<"operation">): Readonly<{ complete(): void }>;
}

export interface RuntimeAdapterAttachment {
  readonly module: RuntimeModuleId;
  readonly adapterId: string;
  readonly fingerprint: string;
  detach(): Promise<void>;
}

export type ShutdownReceipt = Readonly<{
  readonly schemaVersion: 1;
  readonly storageFlushed: boolean;
  readonly unfinishedOperationRefs: readonly ExactRef<"operation">[];
  readonly incompleteAdapterIds: readonly string[];
  readonly completedAt: ClockReading;
} & (
  | { readonly state: "stopped"; readonly errorCode?: never }
  | {
      readonly state: "failed";
      readonly errorCode: "SHUTDOWN_TIMEOUT" | "SHUTDOWN_INCOMPLETE";
    }
)>;
