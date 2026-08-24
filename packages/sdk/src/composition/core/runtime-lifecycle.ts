import type {
  ClockReading,
  HostCapabilityManifest,
  PrologueHost,
} from "../../host/contract.js";
import type { ExactRef, RuntimeIdentity } from "../../kernel/identity.js";
import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import type {
  RuntimeLifecycleScheduler,
} from "../../kernel/lifecycle-scheduler.js";
import type {
  Runtime,
  RuntimeAdapter,
  RuntimeAdapterAttachment,
  RuntimeModuleProjectionV1,
  RuntimeOperationGate,
  RuntimeState,
  ShutdownReceipt,
} from "../runtime-contract.js";
import type { RuntimeModuleId } from "../capability-presets.js";
import type { RuntimeCapabilityTruthReceipt } from "../capability-truth.js";
import type { validateClockReading as validateClockReadingAuthority } from "../../kernel/clock.js";
import type { assertClockContinuity as assertClockContinuityAuthority } from "../../kernel/clock.js";
import type { validateOperationRef as validateOperationRefAuthority } from "../../session/domain/operation-ref.js";

type RuntimeLifecycleController = Readonly<{
  readonly state: RuntimeState;
  readonly operations: RuntimeOperationGate;
  attachAdapter(input: Readonly<{
    adapter: RuntimeAdapter;
    identity: RuntimeIdentity;
  }>): Promise<void>;
  failStartup(): void;
  publishReady(input: Readonly<{
    identity: RuntimeIdentity;
    hostCapabilities: HostCapabilityManifest;
    capabilityTruth: RuntimeCapabilityTruthReceipt;
    clockBaseline: ClockReading;
    readyAt: ClockReading;
  }>): Runtime;
}>;

type AttachmentEntry = {
  readonly module: RuntimeAdapter["module"];
  readonly adapterId: string;
  readonly fingerprint: string;
  readonly detach: RuntimeAdapterAttachment["detach"];
  detachCalled: boolean;
  detachPromise?: Promise<unknown>;
  shutdownStatus: "pending" | "success" | "failed";
};

const CONTROLLER_INPUT_KEYS = [
  "host",
  "expectedAdapters",
  "lifecycleScheduler",
  "validateClockReading",
  "assertClockContinuity",
  "validateOperationRef",
] as const;
const ATTACH_INPUT_KEYS = ["adapter", "identity"] as const;
const ADAPTER_KEYS = [
  "module",
  "adapterId",
  "version",
  "fingerprint",
  "requiredCapabilities",
  "attach",
] as const;
const ATTACHMENT_KEYS = ["module", "adapterId", "fingerprint", "detach"] as const;
const PUBLISH_KEYS = [
  "identity",
  "hostCapabilities",
  "capabilityTruth",
  "clockBaseline",
  "readyAt",
] as const;
const SHUTDOWN_KEYS = ["deadlineMs"] as const;
const PROJECT_MODULE_KEYS = ["schemaVersion", "module"] as const;
const MODULE_IDS = Object.freeze([
  "agent",
  "app-data",
  "artifact",
  "character",
  "function",
  "hooks",
  "mcp",
  "memory",
  "model",
  "permissions",
  "plugin",
  "session",
  "skill",
  "tool",
  "ui-control",
] as const satisfies readonly RuntimeModuleId[]);

function rejectOptions(): never {
  throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
}

function rejectRuntime(): never {
  throw createRuntimeHostError("RUNTIME_FAILED");
}

function readExactDataValues(
  input: unknown,
  expectedKeys: readonly string[],
): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    if (
      ownKeys.length !== expectedKeys.length ||
      ownKeys.some((key) => typeof key !== "string" || !expectedKeys.includes(key))
    ) {
      return undefined;
    }
    const values: unknown[] = [];
    for (const key of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function readDenseArrayValues(input: unknown): readonly unknown[] | undefined {
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) {
      return undefined;
    }
    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (
      !lengthDescriptor ||
      !("value" in lengthDescriptor) ||
      lengthDescriptor.enumerable !== false ||
      !Number.isSafeInteger(lengthDescriptor.value) ||
      lengthDescriptor.value < 0
    ) {
      return undefined;
    }
    const length = lengthDescriptor.value as number;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== length + 1) {
      return undefined;
    }
    const values: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    for (const ownKey of ownKeys) {
      if (ownKey === "length") {
        continue;
      }
      if (
        typeof ownKey !== "string" ||
        !/^(?:0|[1-9][0-9]*)$/.test(ownKey) ||
        Number(ownKey) >= length
      ) {
        return undefined;
      }
    }
    return values;
  } catch {
    return undefined;
  }
}

function readProperty(input: unknown, key: string): unknown {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    return undefined;
  }
  try {
    return Reflect.get(input, key);
  } catch {
    return undefined;
  }
}

function isDeadlineMs(input: unknown): input is number {
  return typeof input === "number" &&
    Number.isInteger(input) &&
    !Object.is(input, -0) &&
    input >= 1 &&
    input <= 300_000;
}

function compareCodeUnits(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

function cloneFrozenData<T>(input: T, seen = new Map<object, unknown>()): T {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    return input;
  }
  if (typeof input === "function") {
    return rejectRuntime();
  }
  const previous = seen.get(input);
  if (previous !== undefined) {
    return previous as T;
  }
  const arrayValues = readDenseArrayValues(input);
  if (arrayValues) {
    const output: unknown[] = [];
    seen.set(input, output);
    for (const value of arrayValues) {
      output.push(cloneFrozenData(value, seen));
    }
    return Object.freeze(output) as T;
  }
  let keys: readonly PropertyKey[];
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return rejectRuntime();
    }
    keys = Reflect.ownKeys(input);
  } catch {
    return rejectRuntime();
  }
  const output: Record<string, unknown> = {};
  seen.set(input, output);
  for (const key of keys) {
    if (typeof key !== "string") {
      return rejectRuntime();
    }
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      return rejectRuntime();
    }
    Object.defineProperty(output, key, {
      configurable: false,
      enumerable: true,
      value: cloneFrozenData(descriptor.value, seen),
      writable: false,
    });
  }
  return Object.freeze(output) as T;
}

function copyOperationRef(input: ExactRef<"operation">): ExactRef<"operation"> {
  return Object.freeze({
    kind: "operation" as const,
    id: input.id,
    revision: input.revision,
  });
}

function validateExpectedAdapter(input: unknown): RuntimeAdapter {
  const values = readExactDataValues(input, ADAPTER_KEYS);
  if (!values || typeof values[5] !== "function") {
    return rejectOptions();
  }
  return input as RuntimeAdapter;
}

function validateAttachment(
  input: unknown,
  expected: RuntimeAdapter,
): AttachmentEntry {
  const values = readExactDataValues(input, ATTACHMENT_KEYS);
  if (
    !values ||
    values[0] !== expected.module ||
    values[1] !== expected.adapterId ||
    values[2] !== expected.fingerprint ||
    typeof values[3] !== "function"
  ) {
    return rejectRuntime();
  }
  let detach: RuntimeAdapterAttachment["detach"];
  try {
    detach = Function.prototype.bind.call(
      values[3] as RuntimeAdapterAttachment["detach"],
      input,
    ) as RuntimeAdapterAttachment["detach"];
  } catch {
    return rejectRuntime();
  }
  return {
    module: expected.module,
    adapterId: expected.adapterId,
    fingerprint: expected.fingerprint,
    detach,
    detachCalled: false,
    shutdownStatus: "pending",
  };
}

function invokeDetachOnce(entry: AttachmentEntry): Promise<unknown> {
  if (entry.detachCalled) {
    return entry.detachPromise ?? Promise.resolve(undefined);
  }
  entry.detachCalled = true;
  let promise: Promise<unknown>;
  try {
    promise = Promise.resolve(entry.detach());
  } catch (error: unknown) {
    promise = Promise.reject(error);
  }
  entry.detachPromise = promise;
  return promise;
}

function snapshotOperationRefs(
  active: ReadonlyMap<string, ReadonlyMap<number, ExactRef<"operation">>>,
): readonly ExactRef<"operation">[] {
  const refs: ExactRef<"operation">[] = [];
  for (const revisions of active.values()) {
    for (const ref of revisions.values()) {
      refs.push(copyOperationRef(ref));
    }
  }
  refs.sort((left, right) => (
    compareCodeUnits(left.kind, right.kind) ||
    compareCodeUnits(left.id, right.id) ||
    left.revision - right.revision
  ));
  return Object.freeze(refs);
}

export function createRuntimeLifecycleController(input: Readonly<{
  host: PrologueHost;
  expectedAdapters: readonly RuntimeAdapter[];
  lifecycleScheduler: RuntimeLifecycleScheduler;
  validateClockReading: typeof validateClockReadingAuthority;
  assertClockContinuity: typeof assertClockContinuityAuthority;
  validateOperationRef: typeof validateOperationRefAuthority;
}>): RuntimeLifecycleController {
  const values = readExactDataValues(input, CONTROLLER_INPUT_KEYS);
  const adapterValues = values ? readDenseArrayValues(values[1]) : undefined;
  if (
    !values ||
    !adapterValues ||
    typeof values[3] !== "function" ||
    typeof values[4] !== "function" ||
    typeof values[5] !== "function"
  ) {
    return rejectOptions();
  }

  const host = values[0] as PrologueHost;
  const expectedAdapters = Object.freeze(adapterValues.map(validateExpectedAdapter));
  const scheduler = values[2] as RuntimeLifecycleScheduler;
  const schedulerRaceValue = readProperty(scheduler, "race");
  const clock = readProperty(host, "clock");
  const clockNowValue = readProperty(clock, "now");
  if (typeof schedulerRaceValue !== "function" || typeof clockNowValue !== "function") {
    return rejectOptions();
  }

  let schedulerRace: RuntimeLifecycleScheduler["race"];
  let clockNow: PrologueHost["clock"]["now"];
  try {
    schedulerRace = Function.prototype.bind.call(
      schedulerRaceValue as RuntimeLifecycleScheduler["race"],
      scheduler,
    ) as RuntimeLifecycleScheduler["race"];
    clockNow = Function.prototype.bind.call(
      clockNowValue as PrologueHost["clock"]["now"],
      clock,
    ) as PrologueHost["clock"]["now"];
  } catch {
    return rejectOptions();
  }

  const validateClockReading = values[3] as typeof validateClockReadingAuthority;
  const assertClockContinuity = values[4] as typeof assertClockContinuityAuthority;
  const validateOperationRef = values[5] as typeof validateOperationRefAuthority;
  let state: RuntimeState = "starting";
  let publicationAllowed = true;
  let nextAdapterIndex = 0;
  const attachments: AttachmentEntry[] = [];
  const activeOperations = new Map<string, Map<number, ExactRef<"operation">>>();
  let drainPromise: Promise<void> | undefined;
  let resolveDrain: (() => void) | undefined;
  let lastAcceptedClock: ClockReading | undefined;
  let shutdownDeadlineMs: number | undefined;
  let shutdownPromise: Promise<ShutdownReceipt> | undefined;

  const operationCount = (): number => {
    let count = 0;
    for (const revisions of activeOperations.values()) {
      count += revisions.size;
    }
    return count;
  };

  const signalDrainIfEmpty = (): void => {
    if (operationCount() !== 0 || !resolveDrain) {
      return;
    }
    const resolve = resolveDrain;
    resolveDrain = undefined;
    drainPromise = undefined;
    resolve();
  };

  const waitForDrain = (): Promise<void> => {
    if (operationCount() === 0) {
      return Promise.resolve();
    }
    if (!drainPromise) {
      drainPromise = new Promise<void>((resolve) => {
        resolveDrain = resolve;
      });
    }
    return drainPromise;
  };

  const operations: RuntimeOperationGate = Object.freeze({
    begin(inputRef: ExactRef<"operation">): Readonly<{ complete(): void }> {
      if (state !== "ready") {
        throw createRuntimeHostError("RUNTIME_NOT_READY");
      }
      let verdict: ReturnType<typeof validateOperationRefAuthority>;
      try {
        verdict = validateOperationRef(inputRef);
      } catch {
        return rejectOptions();
      }
      if (verdict.status !== "valid") {
        return rejectOptions();
      }
      const ref = copyOperationRef(verdict.ref);
      let revisions = activeOperations.get(ref.id);
      if (!revisions) {
        revisions = new Map<number, ExactRef<"operation">>();
        activeOperations.set(ref.id, revisions);
      }
      if (revisions.has(ref.revision)) {
        throw createRuntimeHostError("IDEMPOTENCY_CONFLICT");
      }
      revisions.set(ref.revision, ref);
      let completed = false;
      return Object.freeze({
        complete(): void {
          if (completed) {
            throw createRuntimeHostError("RUNTIME_FAILED");
          }
          completed = true;
          const current = activeOperations.get(ref.id);
          current?.delete(ref.revision);
          if (current?.size === 0) {
            activeOperations.delete(ref.id);
          }
          signalDrainIfEmpty();
        },
      });
    },
  });

  const acceptClockSample = (): boolean => {
    if (!lastAcceptedClock) {
      return false;
    }
    try {
      const validated = validateClockReading(clockNow());
      const continuous = assertClockContinuity({
        previous: lastAcceptedClock,
        current: validated,
      });
      lastAcceptedClock = cloneFrozenData(continuous);
      return true;
    } catch {
      return false;
    }
  };

  const incompleteAdapterIds = (): readonly string[] => Object.freeze(
    attachments
      .filter((entry) => entry.shutdownStatus !== "success")
      .map((entry) => entry.adapterId)
      .sort(compareCodeUnits),
  );

  const buildShutdownReceipt = (
    stateValue: "stopped" | "failed",
    errorCode: "SHUTDOWN_TIMEOUT" | "SHUTDOWN_INCOMPLETE" | undefined,
    storageFlushed: boolean,
    unfinishedOperationRefs: readonly ExactRef<"operation">[],
  ): ShutdownReceipt => {
    if (!lastAcceptedClock) {
      return rejectRuntime();
    }
    const common = {
      schemaVersion: 1 as const,
      storageFlushed,
      unfinishedOperationRefs: Object.freeze(unfinishedOperationRefs.map(copyOperationRef)),
      incompleteAdapterIds: incompleteAdapterIds(),
      completedAt: cloneFrozenData(lastAcceptedClock),
    };
    return stateValue === "stopped"
      ? Object.freeze({ ...common, state: "stopped" as const })
      : Object.freeze({
          ...common,
          state: "failed" as const,
          errorCode: errorCode ?? "SHUTDOWN_INCOMPLETE",
        });
  };

  const performShutdown = async (deadlineMs: number): Promise<ShutdownReceipt> => {
    let clockIncomplete = !acceptClockSample();
    let drainCompleted = false;
    let chainCompleted = false;
    let cut = false;
    let phase: "drain" | "detach" | "final-clock" = "drain";
    for (const attachment of attachments) {
      attachment.shutdownStatus = "pending";
    }

    const chain = async (): Promise<void> => {
      await waitForDrain();
      if (cut) {
        return;
      }
      drainCompleted = true;
      phase = "detach";
      for (let index = attachments.length - 1; index >= 0; index -= 1) {
        const attachment = attachments[index];
        if (!attachment) {
          continue;
        }
        let value: unknown;
        let failed = false;
        try {
          value = await invokeDetachOnce(attachment);
        } catch {
          failed = true;
        }
        if (cut) {
          return;
        }
        attachment.shutdownStatus = failed || value !== undefined ? "failed" : "success";
      }
      phase = "final-clock";
      if (cut) {
        return;
      }
      if (!acceptClockSample()) {
        clockIncomplete = true;
      }
      chainCompleted = true;
    };

    const outcome = await schedulerRace({
      phase: "shutdown",
      deadlineMs,
      operation: chain,
    });
    const completedNormally = outcome.status === "completed" && chainCompleted;
    if (!completedNormally) {
      cut = true;
    }

    const unfinished = drainCompleted
      ? Object.freeze([] as ExactRef<"operation">[])
      : snapshotOperationRefs(activeOperations);
    const storageFlushed = drainCompleted && unfinished.length === 0;
    const detachIncomplete = incompleteAdapterIds().length > 0;
    if (
      outcome.status === "deadline" &&
      !drainCompleted &&
      phase === "drain"
    ) {
      state = "failed";
      return buildShutdownReceipt(
        "failed",
        "SHUTDOWN_TIMEOUT",
        false,
        unfinished,
      );
    }
    if (!completedNormally || clockIncomplete || detachIncomplete) {
      state = "failed";
      return buildShutdownReceipt(
        "failed",
        "SHUTDOWN_INCOMPLETE",
        storageFlushed,
        unfinished,
      );
    }
    state = "stopped";
    return buildShutdownReceipt("stopped", undefined, true, Object.freeze([]));
  };

  const shutdownRuntime = (shutdownInput: Readonly<{ deadlineMs: number }>): Promise<ShutdownReceipt> => {
    const shutdownValues = readExactDataValues(shutdownInput, SHUTDOWN_KEYS);
    if (!shutdownValues || !isDeadlineMs(shutdownValues[0])) {
      return Promise.reject(createRuntimeHostError("RUNTIME_OPTIONS_INVALID"));
    }
    const deadlineMs = shutdownValues[0];
    if (shutdownPromise) {
      return deadlineMs === shutdownDeadlineMs
        ? shutdownPromise
        : Promise.reject(createRuntimeHostError("IDEMPOTENCY_CONFLICT"));
    }
    if (state !== "ready") {
      return Promise.reject(createRuntimeHostError("RUNTIME_NOT_READY"));
    }
    state = "stopping";
    shutdownDeadlineMs = deadlineMs;
    let resolveShutdown!: (receipt: ShutdownReceipt) => void;
    let rejectShutdown!: (reason: unknown) => void;
    shutdownPromise = new Promise<ShutdownReceipt>((resolve, reject) => {
      resolveShutdown = resolve;
      rejectShutdown = reject;
    });
    void performShutdown(deadlineMs).then(resolveShutdown, rejectShutdown);
    return shutdownPromise;
  };

  const controller: RuntimeLifecycleController = Object.freeze({
    get state(): RuntimeState {
      return state;
    },
    operations,
    async attachAdapter(attachInput: Readonly<{
      adapter: RuntimeAdapter;
      identity: RuntimeIdentity;
    }>): Promise<void> {
      const attachValues = readExactDataValues(attachInput, ATTACH_INPUT_KEYS);
      if (!attachValues || state !== "starting" || !publicationAllowed) {
        return rejectRuntime();
      }
      const adapter = attachValues[0];
      const identity = attachValues[1] as RuntimeIdentity;
      const expected = expectedAdapters[nextAdapterIndex];
      if (!expected || adapter !== expected) {
        return rejectRuntime();
      }
      const attachment = await expected.attach(Object.freeze({
        identity,
        host,
        operations,
      }));
      const entry = validateAttachment(attachment, expected);
      if (state !== "starting" || !publicationAllowed) {
        void invokeDetachOnce(entry).catch(() => undefined);
        return rejectRuntime();
      }
      attachments.push(entry);
      nextAdapterIndex += 1;
    },
    failStartup(): void {
      if (state !== "starting") {
        return;
      }
      publicationAllowed = false;
      state = "failed";
      for (let index = attachments.length - 1; index >= 0; index -= 1) {
        const attachment = attachments[index];
        if (attachment) {
          void invokeDetachOnce(attachment).catch(() => undefined);
        }
      }
    },
    publishReady(publishInput: Readonly<{
      identity: RuntimeIdentity;
      hostCapabilities: HostCapabilityManifest;
      capabilityTruth: RuntimeCapabilityTruthReceipt;
      clockBaseline: ClockReading;
      readyAt: ClockReading;
    }>): Runtime {
      const publishValues = readExactDataValues(publishInput, PUBLISH_KEYS);
      if (
        !publishValues ||
        state !== "starting" ||
        !publicationAllowed ||
        nextAdapterIndex !== expectedAdapters.length
      ) {
        return rejectRuntime();
      }
      const readyAt = validateClockReading(publishValues[4]);
      const continuous = assertClockContinuity({
        previous: publishValues[3] as ClockReading,
        current: readyAt,
      });
      const identity = cloneFrozenData(publishValues[0] as RuntimeIdentity);
      const hostCapabilities = cloneFrozenData(publishValues[1] as HostCapabilityManifest);
      const capabilityTruth = cloneFrozenData(publishValues[2] as RuntimeCapabilityTruthReceipt);
      lastAcceptedClock = cloneFrozenData(continuous);
      state = "ready";
      const projectModule = (projectInput: unknown): RuntimeModuleProjectionV1 => {
        if (state !== "ready") {
          throw createRuntimeHostError("RUNTIME_NOT_READY");
        }
        const projectValues = readExactDataValues(projectInput, PROJECT_MODULE_KEYS);
        const moduleId = projectValues?.[1];
        if (
          !projectValues ||
          projectValues[0] !== 1 ||
          typeof moduleId !== "string" ||
          !MODULE_IDS.some((id) => id === moduleId)
        ) {
          throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
        }
        const module = moduleId as RuntimeModuleId;
        const row = capabilityTruth.effectiveModules.find((item) => item.module === module);
        if (!row) {
          throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
        }
        if (row.state === "disabled") {
          return Object.freeze({
            schemaVersion: 1 as const,
            module,
            status: "disabled" as const,
          });
        }
        if (row.state === "unavailable") {
          return Object.freeze({
            schemaVersion: 1 as const,
            module,
            status: "unavailable" as const,
            reasonCode: row.reasonCode,
          });
        }
        return Object.freeze({
          schemaVersion: 1 as const,
          module,
          status: "ready" as const,
          facadeBound: false as const,
        });
      };
      const runtime: Runtime = Object.freeze({
        identity,
        get state(): RuntimeState {
          return state;
        },
        hostCapabilities,
        capabilityTruth,
        projectModule,
        shutdown: shutdownRuntime,
      });
      return runtime;
    },
  });

  return controller;
}
