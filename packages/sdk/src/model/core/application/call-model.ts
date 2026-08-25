import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import type { ExactRef } from "../../../kernel/identity.js";
import type {
  ModelCallOperationPort,
  ModelCallProviderTransitionPort,
  ModelCallResultResourcePort,
  ModelCallStructuredOutputPort,
  ModelCallUsageCommitRuntimePort,
  ModelCallNetworkPort,
} from "../ports/model-call.js";

export type ModelCallDispatchErrorCode = "MODEL_INPUT_INVALID";

export type ModelCallDispatchError = Readonly<{
  readonly name: "ModelDomainError";
  readonly code: ModelCallDispatchErrorCode;
  readonly retry: "never";
  readonly recovery: "fix_input";
}>;

export type ModelCallOpenV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly status: "known_not_dispatched" | "dispatched" | "unknown";
  readonly dispatchReceiptRef?: ExactRef<"model-network-dispatch">;
}>;

export type ModelCallStartResultV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly open?: ModelCallOpenV1;
  readonly resultRef?: ExactRef<"result-resource">;
}>;

export interface ModelCallV1 {
  start(input: unknown): Promise<ModelCallStartResultV1>;
}

const FACTORY_KEYS = Object.freeze(["operations", "modelNetwork", "resources", "adapter", "usage", "structuredOutput"] as const);
const START_KEYS = Object.freeze([
  "schemaVersion",
  "sessionRef",
  "operationId",
  "attemptId",
  "inputFingerprint",
  "idempotencyKey",
  "dispatchFingerprint",
  "execute",
  "state",
  "terminalFingerprint",
] as const);
const OPEN_KEYS = Object.freeze(["schemaVersion", "status", "dispatchReceiptRef", "frames"] as const);
const OPERATION_METHODS = Object.freeze([
  "prepare",
  "prepareAttempt",
  "markDispatched",
  "settleAttempt",
  "markAttemptUnknown",
] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const OPERATION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const OPEN_STATUSES = Object.freeze(["known_not_dispatched", "dispatched", "unknown"] as const);

type ClosedValues = ReadonlyMap<string, unknown>;

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(input: unknown, required: readonly string[]): ClosedValues | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key)) return undefined;
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of required) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

export function createModelCallDispatchError(
  code: ModelCallDispatchErrorCode = "MODEL_INPUT_INVALID",
): ModelCallDispatchError {
  return Object.freeze({
    name: "ModelDomainError",
    code,
    retry: "never",
    recovery: "fix_input",
  });
}

function invalid(): never {
  throw createModelCallDispatchError();
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> {
  const decoded = decodeExactRefV1(input, kind);
  if (decoded.status !== "ok") return invalid();
  return decoded.value;
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function ownValue(input: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(input, key);
  if (descriptor === undefined || !isDataDescriptor(descriptor)) return undefined;
  return descriptor.value;
}

function isOperations(value: unknown): value is ModelCallOperationPort {
  if (typeof value !== "object" || value === null) return false;
  for (const name of OPERATION_METHODS) {
    try {
      if (typeof Reflect.get(value, name) !== "function") return false;
    } catch {
      return false;
    }
  }
  return true;
}

function isHostPort(value: unknown): value is ModelCallNetworkPort {
  if (typeof value !== "object" || value === null) return false;
  try {
    return typeof Reflect.get(value, "execute") === "function";
  } catch {
    return false;
  }
}

function isResourcePort(value: unknown): value is ModelCallResultResourcePort {
  if (typeof value !== "object" || value === null) return false;
  try {
    return typeof Reflect.get(value, "create") === "function";
  } catch {
    return false;
  }
}

function isAdapter(value: unknown): value is ModelCallProviderTransitionPort {
  if (typeof value !== "object" || value === null) return false;
  try {
    return typeof Reflect.get(value, "consume") === "function"
      && typeof Reflect.get(value, "finalize") === "function";
  } catch {
    return false;
  }
}

function isUsage(value: unknown): value is ModelCallUsageCommitRuntimePort {
  if (typeof value !== "object" || value === null) return false;
  try {
    return typeof Reflect.get(value, "commit") === "function";
  } catch {
    return false;
  }
}

function isStructuredOutput(value: unknown): value is ModelCallStructuredOutputPort {
  if (typeof value !== "object" || value === null) return false;
  try {
    return typeof Reflect.get(value, "finalize") === "function";
  } catch {
    return false;
  }
}

function readTransitionState(input: unknown): unknown {
  if (typeof input !== "object" || input === null) return invalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
  } catch {
    return invalid();
  }
  if (!Object.prototype.hasOwnProperty.call(input, "state")) return invalid();
  return ownValue(input, "state");
}

async function consumeFrames(
  adapter: ModelCallProviderTransitionPort,
  frames: unknown,
  initial: unknown,
): Promise<unknown> {
  if (frames === undefined) return initial;
  if (typeof frames !== "object" || frames === null) return invalid();
  const asyncIterator = Reflect.get(frames, Symbol.asyncIterator);
  const iterator = Reflect.get(frames, Symbol.iterator);
  let current = initial;
  if (typeof asyncIterator === "function") {
    for await (const frame of frames as AsyncIterable<unknown>) {
      current = readTransitionState(adapter.consume(frame, current));
    }
    return current;
  }
  if (typeof iterator === "function") {
    for (const frame of frames as Iterable<unknown>) {
      current = readTransitionState(adapter.consume(frame, current));
    }
    return current;
  }
  return invalid();
}

function publicOpen(open: ModelCallOpenV1): ModelCallOpenV1 {
  if (open.status === "dispatched" && open.dispatchReceiptRef !== undefined) {
    return Object.freeze({
      schemaVersion: 1 as const,
      status: "dispatched" as const,
      dispatchReceiptRef: open.dispatchReceiptRef,
    });
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    status: open.status,
  });
}

function readSnapshotRef(input: unknown): ExactRef<"result-resource"> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const decoded = decodeExactRefV1(ownValue(input, "ref"), "result-resource");
    return decoded.status === "ok" ? decoded.value : undefined;
  } catch {
    return undefined;
  }
}

function readUsageRef(input: unknown): ExactRef<"usage-receipt"> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const decoded = decodeExactRefV1(ownValue(input, "ref"), "usage-receipt");
    return decoded.status === "ok" ? decoded.value : undefined;
  } catch {
    return undefined;
  }
}

function readUsageDigest(input: unknown): `sha256:${string}` | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const digest = ownValue(input, "receiptDigest");
    if (!isDigest(digest)) return undefined;
    return digest;
  } catch {
    return undefined;
  }
}

function readDisposition(input: unknown): "applied" | "replayed" | "no_change" | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
  } catch {
    return undefined;
  }
  const disposition = ownValue(input, "disposition");
  if (disposition === "applied" || disposition === "replayed" || disposition === "no_change") {
    return disposition;
  }
  return undefined;
}

function readCommitted(input: unknown): ExactRef<"operation"> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const decoded = decodeExactRefV1(ownValue(input, "committedOperationRef"), "operation");
    return decoded.status === "ok" ? decoded.value : undefined;
  } catch {
    return undefined;
  }
}

function readAttempt(input: unknown): ExactRef<"attempt"> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const decoded = decodeExactRefV1(ownValue(input, "changedAttemptRef"), "attempt");
    return decoded.status === "ok" ? decoded.value : undefined;
  } catch {
    return undefined;
  }
}

type InternalOpen = ModelCallOpenV1 & Readonly<{ readonly frames?: unknown }>;

function copyOpen(input: unknown): InternalOpen {
  if (typeof input !== "object" || input === null) return invalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
  } catch {
    return invalid();
  }
  const allow = new Set<string>(OPEN_KEYS);
  for (const key of Reflect.ownKeys(input)) {
    if (typeof key !== "string" || !allow.has(key)) return invalid();
  }
  const schemaVersion = ownValue(input, "schemaVersion");
  const status = ownValue(input, "status");
  if (schemaVersion !== 1 || typeof status !== "string" || !(OPEN_STATUSES as readonly string[]).includes(status)) {
    return invalid();
  }
  const hasReceipt = Object.prototype.hasOwnProperty.call(input, "dispatchReceiptRef");
  const hasFrames = Object.prototype.hasOwnProperty.call(input, "frames");
  if (status !== "dispatched" && (hasReceipt || hasFrames)) return invalid();
  const typedStatus = status as ModelCallOpenV1["status"];
  if (typedStatus !== "dispatched") {
    return Object.freeze({
      schemaVersion: 1 as const,
      status: typedStatus,
    });
  }
  const frames = hasFrames ? ownValue(input, "frames") : undefined;
  if (hasFrames && (typeof frames !== "object" || frames === null)) return invalid();
  if (hasReceipt && hasFrames) {
    return Object.freeze({
      schemaVersion: 1 as const,
      status: "dispatched" as const,
      dispatchReceiptRef: copyRef(ownValue(input, "dispatchReceiptRef"), "model-network-dispatch"),
      frames,
    });
  }
  if (hasReceipt) {
    return Object.freeze({
      schemaVersion: 1 as const,
      status: "dispatched" as const,
      dispatchReceiptRef: copyRef(ownValue(input, "dispatchReceiptRef"), "model-network-dispatch"),
    });
  }
  if (hasFrames) {
    return Object.freeze({
      schemaVersion: 1 as const,
      status: "dispatched" as const,
      frames,
    });
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    status: "dispatched" as const,
  });
}

export function createModelCallV1(input: unknown): ModelCallV1 {
  const factory = readClosed(input, FACTORY_KEYS);
  if (!factory) return invalid();
  const operations = factory.get("operations");
  const modelNetwork = factory.get("modelNetwork");
  const resources = factory.get("resources");
  const adapter = factory.get("adapter");
  const usage = factory.get("usage");
  const structuredOutput = factory.get("structuredOutput");
  if (
    !isOperations(operations)
    || !isHostPort(modelNetwork)
    || !isResourcePort(resources)
    || !isAdapter(adapter)
    || !isUsage(usage)
    || !isStructuredOutput(structuredOutput)
  ) {
    return invalid();
  }
  return Object.freeze({
    async start(raw: unknown): Promise<ModelCallStartResultV1> {
      const root = readClosed(raw, START_KEYS);
      if (!root || root.get("schemaVersion") !== 1) return invalid();
      const sessionRef = copyRef(root.get("sessionRef"), "session");
      const operationId = root.get("operationId");
      const attemptId = root.get("attemptId");
      const inputFingerprint = root.get("inputFingerprint");
      const idempotencyKey = root.get("idempotencyKey");
      const dispatchFingerprint = root.get("dispatchFingerprint");
      const terminalFingerprint = root.get("terminalFingerprint");
      if (typeof operationId !== "string" || !OPERATION_ID_PATTERN.test(operationId)) return invalid();
      if (typeof attemptId !== "string" || !OPERATION_ID_PATTERN.test(attemptId)) return invalid();
      if (!isDigest(inputFingerprint) || !isDigest(dispatchFingerprint) || !isDigest(terminalFingerprint)) {
        return invalid();
      }
      if (typeof idempotencyKey !== "string" || idempotencyKey.length < 1 || idempotencyKey.length > 128) {
        return invalid();
      }
      const prepared = await operations.prepare(Object.freeze({
        kind: "model_call",
        sessionRef,
        operationId,
        inputFingerprint,
        idempotencyKey,
      }));
      const prepareDisposition = readDisposition(prepared);
      const operationRef = readCommitted(prepared);
      if (!prepareDisposition || !operationRef) return invalid();
      if (prepareDisposition !== "applied") {
        return Object.freeze({
          schemaVersion: 1 as const,
          operationRef,
        });
      }
      const attempted = await operations.prepareAttempt(Object.freeze({
        operationRef,
        attemptId,
        idempotencyKey,
      }));
      const attemptRef = readAttempt(attempted);
      if (!attemptRef) return invalid();
      const dispatched = await operations.markDispatched(Object.freeze({
        operationRef,
        attemptRef,
        dispatchFingerprint,
        idempotencyKey,
      }));
      if (readDisposition(dispatched) !== "applied") {
        return Object.freeze({
          schemaVersion: 1 as const,
          operationRef,
          attemptRef,
        });
      }
      const open = copyOpen(await modelNetwork.execute(root.get("execute")));
      const published = publicOpen(open);
      if (open.status === "unknown") {
        await operations.markAttemptUnknown(Object.freeze({
          operationRef,
          attemptRef,
          evidenceDigest: terminalFingerprint,
          reasonCode: "unknown",
          idempotencyKey,
        }));
        return Object.freeze({
          schemaVersion: 1 as const,
          operationRef,
          attemptRef,
          open: published,
        });
      }
      if (open.status === "known_not_dispatched") {
        await operations.settleAttempt(Object.freeze({
          operationRef,
          attemptRef,
          outcome: Object.freeze({
            kind: "failed" as const,
            errorCode: "MODEL_NETWORK_NOT_DISPATCHED" as const,
            retryEligible: false as const,
            final: true as const,
          }),
          usageReceiptRefs: Object.freeze([]),
          resultResourceRefs: Object.freeze([]),
          terminalFingerprint,
          idempotencyKey,
        }));
        return Object.freeze({
          schemaVersion: 1 as const,
          operationRef,
          attemptRef,
          open: published,
        });
      }
      const current = await consumeFrames(
        adapter,
        Object.prototype.hasOwnProperty.call(open, "frames") ? open.frames : undefined,
        root.get("state"),
      );
      const snapshot = await resources.create(adapter.finalize(current));
      const resultRef = readSnapshotRef(snapshot);
      if (!resultRef) return invalid();
      try {
        await structuredOutput.finalize(Object.freeze({
          schemaVersion: 1 as const,
          resultRef: Object.freeze({
            kind: resultRef.kind,
            id: resultRef.id,
            revision: resultRef.revision,
          }),
        }));
      } catch {
        return invalid();
      }
      let committed: unknown;
      try {
        committed = await usage.commit(Object.freeze({
          schemaVersion: 1 as const,
          kind: "usage-receipt" as const,
          attemptRef: Object.freeze({
            kind: attemptRef.kind,
            id: attemptRef.id,
            revision: attemptRef.revision,
          }),
        }));
      } catch {
        return invalid();
      }
      const usageRef = readUsageRef(committed);
      const usageDigest = readUsageDigest(committed);
      if (!usageRef || !usageDigest) return invalid();
      await operations.settleAttempt(Object.freeze({
        operationRef,
        attemptRef,
        outcome: Object.freeze({
          kind: "completed" as const,
          terminalResultRef: resultRef,
        }),
        usageReceiptRefs: Object.freeze([usageRef]),
        usageReceiptDigests: Object.freeze([usageDigest]),
        resultResourceRefs: Object.freeze([resultRef]),
        terminalFingerprint,
        idempotencyKey,
      }));
      return Object.freeze({
        schemaVersion: 1 as const,
        operationRef,
        attemptRef,
        open: published,
        resultRef,
      });
    },
  });
}
