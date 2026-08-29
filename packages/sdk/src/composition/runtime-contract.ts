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

export type RuntimeModuleProjectionV1 =
  | Readonly<{
      schemaVersion: 1;
      module: RuntimeModuleId;
      status: "unavailable";
      reasonCode: "MODULE_IMPLEMENTATION_UNAVAILABLE" | "HOST_CAPABILITY_MISSING";
    }>
  | Readonly<{
      schemaVersion: 1;
      module: RuntimeModuleId;
      status: "disabled";
    }>
  | Readonly<{
      schemaVersion: 1;
      module: RuntimeModuleId;
      status: "ready";
      facadeBound: boolean;
    }>;

export interface Runtime {
  readonly identity: RuntimeIdentity;
  readonly state: RuntimeState;
  readonly hostCapabilities: HostCapabilityManifest;
  readonly capabilityTruth: RuntimeCapabilityTruthReceipt;
  readonly model?: unknown;
  readonly session?: unknown;
  readonly functions?: unknown;
  readonly appData?: unknown;
  readonly agent?: unknown;
  readonly tool?: unknown;
  readonly policy?: unknown;
  readonly checkpoint?: unknown;
  readonly effect?: unknown;
  readonly root?: unknown;
  readonly skill?: unknown;
  projectModule(input: {
    readonly schemaVersion: 1;
    readonly module: RuntimeModuleId;
  }): RuntimeModuleProjectionV1;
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
