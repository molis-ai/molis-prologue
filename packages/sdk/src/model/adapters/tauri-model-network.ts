import { createRuntimeHostError } from "../../host/errors.js";
import type { RuntimeHostError } from "../../host/errors.js";
import { decodeExactRefV1 } from "../../kernel/core/index.js";
import type { ExactRef } from "../../kernel/identity.js";
import type {
  ModelNetworkHostOperationV1,
  ModelNetworkHostPort,
  ModelNetworkOpenResultV1,
  ModelNetworkPreparationSnapshotV1,
  ModelNetworkRouteKeyV1,
} from "../core/index.js";

export type ModelNetworkBridge = Readonly<{
  modelNetworkPrepare(input: unknown): Promise<unknown>;
  modelNetworkExecute(input: unknown, frames?: unknown): Promise<unknown>;
  modelNetworkInspect(input: unknown): Promise<unknown>;
  modelNetworkCancel(input: unknown): Promise<unknown>;
}>;

type Dependencies = Readonly<{
  getBridge(): ModelNetworkBridge;
}>;

export type ModelNetworkPortErrorCodeV1 =
  | "MODEL_INPUT_INVALID"
  | "MODEL_NETWORK_IDEMPOTENCY_CONFLICT"
  | "MODEL_NETWORK_NOT_FOUND"
  | "MODEL_NETWORK_MISMATCH"
  | "MODEL_NETWORK_REVOKED"
  | "MODEL_NETWORK_AUTHORITY_INVALID"
  | "MODEL_NETWORK_UNAVAILABLE"
  | "MODEL_NETWORK_SEND_CLOSED"
  | "MODEL_NETWORK_TIMEOUT"
  | "MODEL_NETWORK_CANCELLED";

export type ModelNetworkPortErrorV1 = Readonly<{
  readonly code: ModelNetworkPortErrorCodeV1;
  readonly retry: "never" | "after_restart";
  readonly recovery: "fix_input" | "reopen_runtime";
  readonly operation: ModelNetworkHostOperationV1;
}>;

export type M2ModelNetworkAuthorityBindingSnapshotV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly kind: "binding";
  readonly authorityBindingRef: ExactRef<"model-network-authority-binding">;
  readonly authorityBindingDigest: `sha256:${string}`;
  readonly attemptRef: ExactRef<"attempt">;
  readonly sandboxLeaseRef: ExactRef<"sandbox-lease">;
  readonly policyReceiptRef: ExactRef<"policy-receipt">;
  readonly originalPreparedEffectRef: ExactRef<"effect">;
  readonly dispatchFenceRef: ExactRef<"dispatch-fence">;
  readonly dispatchFingerprint: `sha256:${string}`;
  readonly phase: "bound" | "claimed" | "dispatching_ambiguous" | "known_not_dispatched" | "active" | "terminal" | "unknown";
  readonly receiptDigest: `sha256:${string}`;
  readonly storeRevision: number;
}>;

export type M2ModelNetworkDispatchInspectionV1 =
  | Readonly<{ readonly schemaVersion: 1; readonly status: "known_not_dispatched"; readonly receiptDigest: `sha256:${string}`; readonly storeRevision: number }>
  | Readonly<{ readonly schemaVersion: 1; readonly status: "active"; readonly dispatchReceiptRef: ExactRef<"model-network-dispatch">; readonly receiptDigest: `sha256:${string}`; readonly storeRevision: number }>
  | Readonly<{ readonly schemaVersion: 1; readonly status: "dispatched_terminal"; readonly dispatchReceiptRef: ExactRef<"model-network-dispatch">; readonly terminal: "ended" | "failed" | "cancelled"; readonly receiptDigest: `sha256:${string}`; readonly storeRevision: number }>
  | Readonly<{ readonly schemaVersion: 1; readonly status: "unknown"; readonly reasonCode: "HOST_RESTARTED" | "DISPATCH_STATE_AMBIGUOUS" | "STREAM_STATE_LOST" | "HOST_CONTRACT_VIOLATION"; readonly receiptDigest: `sha256:${string}`; readonly storeRevision: number }>;

export interface M2ModelNetworkDurableDispatchAuthorityPortV1 {
  bindPrepared(input: unknown): Promise<M2ModelNetworkAuthorityBindingSnapshotV1>;
  inspectBinding(input: unknown): Promise<M2ModelNetworkAuthorityBindingSnapshotV1>;
  inspect(input: unknown): Promise<M2ModelNetworkDispatchInspectionV1>;
}

const SNAPSHOT_KEYS = Object.freeze([
  "schemaVersion",
  "status",
  "ref",
  "attemptRef",
  "routeKey",
  "routeProfileRef",
  "networkRequestDigest",
  "guardDigest",
  "receiptDigest",
] as const);

const PREPARE_KEYS = Object.freeze([
  "schemaVersion",
  "attemptRef",
  "routeKey",
  "profileRef",
  "networkRequestDigest",
  "guardDigest",
  "receiptDigest",
] as const);
const M2_PREPARE_KEYS = Object.freeze([
  ...PREPARE_KEYS,
  "authorityBindingRef",
  "authorityBindingDigest",
  "dispatchFingerprint",
] as const);

const INSPECT_KEYS = Object.freeze(["schemaVersion", "ref"] as const);

const CANCEL_KEYS = Object.freeze(["schemaVersion", "ref", "idempotencyKey"] as const);

const EXECUTE_KEYS = Object.freeze([
  "schemaVersion",
  "attemptRef",
  "ref",
  "networkRequestDigest",
  "guardDigest",
  "receiptDigest",
  "dispatchFingerprint",
  "authorityBindingRef",
  "authorityBindingDigest",
  "useTokenRef",
  "credentialRef",
  "sandboxLeaseRef",
  "policyReceiptRef",
  "effectRef",
  "dispatchFenceRef",
  "targetFingerprint",
  "connectTimeoutMs",
  "idleTimeoutMs",
  "totalTimeoutMs",
  "requestBodyDigest",
  "body",
] as const);

const BIND_AUTHORITY_KEYS = Object.freeze([
  "schemaVersion",
  "authorityBindingRef",
  "attemptRef",
  "sandboxLeaseRef",
  "policyReceiptRef",
  "originalPreparedEffectRef",
  "dispatchFenceRef",
  "dispatchFingerprint",
] as const);
const INSPECT_BINDING_KEYS = Object.freeze(["schemaVersion", "authorityBindingRef"] as const);
const INSPECT_DISPATCH_KEYS = Object.freeze([
  "schemaVersion",
  "authorityBindingRef",
  "authorityBindingDigest",
] as const);

const MODEL_NETWORK_POLICY = Object.freeze({
  MODEL_INPUT_INVALID: Object.freeze({ retry: "never", recovery: "fix_input" }),
  MODEL_NETWORK_IDEMPOTENCY_CONFLICT: Object.freeze({ retry: "never", recovery: "fix_input" }),
  MODEL_NETWORK_NOT_FOUND: Object.freeze({ retry: "never", recovery: "fix_input" }),
  MODEL_NETWORK_MISMATCH: Object.freeze({ retry: "never", recovery: "fix_input" }),
  MODEL_NETWORK_REVOKED: Object.freeze({ retry: "never", recovery: "fix_input" }),
  MODEL_NETWORK_AUTHORITY_INVALID: Object.freeze({ retry: "never", recovery: "reopen_runtime" }),
  MODEL_NETWORK_UNAVAILABLE: Object.freeze({ retry: "after_restart", recovery: "reopen_runtime" }),
  MODEL_NETWORK_SEND_CLOSED: Object.freeze({ retry: "never", recovery: "fix_input" }),
  MODEL_NETWORK_TIMEOUT: Object.freeze({ retry: "never", recovery: "fix_input" }),
  MODEL_NETWORK_CANCELLED: Object.freeze({ retry: "never", recovery: "fix_input" }),
} as const);

const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const PREP_PREFIX = "mnprep:";
const PROFILE_PREFIX = "mnrp:";

function isPlainObject(input: unknown): input is object {
  if (typeof input !== "object" || input === null) return false;
  try {
    return Object.getPrototypeOf(input) === Object.prototype;
  } catch {
    return false;
  }
}

function readExact(input: unknown, keys: readonly string[]): readonly unknown[] | undefined {
  if (!isPlainObject(input)) return undefined;
  try {
    const ownKeys = Reflect.ownKeys(input);
    if (
      ownKeys.length !== keys.length
      || ownKeys.some((key) => typeof key !== "string" || !keys.includes(key))
    ) {
      return undefined;
    }
    const values: unknown[] = [];
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function isNetworkCode(code: unknown): code is ModelNetworkPortErrorCodeV1 {
  return typeof code === "string" && Object.prototype.hasOwnProperty.call(MODEL_NETWORK_POLICY, code);
}

function isRuntimeHostError(input: unknown): input is RuntimeHostError {
  try {
    if (typeof input !== "object" || input === null) return false;
    const descriptor = Object.getOwnPropertyDescriptor(input, "code");
    if (!descriptor || !("value" in descriptor) || typeof descriptor.value !== "string") {
      return false;
    }
    return descriptor.value.startsWith("HOST_")
      || descriptor.value.startsWith("RUNTIME_");
  } catch {
    return false;
  }
}

function createNetworkError(
  code: ModelNetworkPortErrorCodeV1,
  operation: ModelNetworkHostOperationV1,
): ModelNetworkPortErrorV1 {
  const policy = MODEL_NETWORK_POLICY[code];
  return Object.freeze({
    code,
    retry: policy.retry,
    recovery: policy.recovery,
    operation,
  });
}

function parseHostNetworkError(input: unknown): RuntimeHostError | undefined {
  const values = readExact(input, ["code", "retry", "recovery"]);
  if (!values || typeof values[0] !== "string") return undefined;
  const code = values[0];
  if (
    code !== "HOST_RESPONSE_INVALID"
    && code !== "HOST_TRANSPORT_UNAVAILABLE"
    && code !== "HOST_CAPABILITY_MISSING"
    && code !== "HOST_COMMAND_MISSING"
  ) {
    return undefined;
  }
  const expected = createRuntimeHostError(code);
  if (values[1] !== expected.retry || values[2] !== expected.recovery) return undefined;
  return expected;
}

function parseDomainWireError(
  input: unknown,
  operation: ModelNetworkHostOperationV1,
): ModelNetworkPortErrorV1 | undefined {
  const values = readExact(input, ["code", "retry", "recovery"]);
  if (!values || !isNetworkCode(values[0])) return undefined;
  const expected = createNetworkError(values[0], operation);
  if (values[1] !== expected.retry || values[2] !== expected.recovery) return undefined;
  return expected;
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const result = decodeExactRefV1(input, kind);
  return result.status === "ok" ? result.value : undefined;
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isRouteKey(value: unknown): value is ModelNetworkRouteKeyV1 {
  return value === "openai.chat-completions.v1" || value === "anthropic.messages.v1";
}

function isSafeAscii(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const bytes = new TextEncoder().encode(value);
  if (bytes.byteLength < 1 || bytes.byteLength > 256) return false;
  return bytes.every((byte, index) => {
    if (
      (byte >= 65 && byte <= 90)
      || (byte >= 97 && byte <= 122)
      || (byte >= 48 && byte <= 57)
    ) {
      return true;
    }
    if (
      byte === 46
      || byte === 95
      || byte === 58
      || byte === 64
      || byte === 47
      || byte === 45
    ) {
      return index > 0;
    }
    return false;
  });
}

function isSafeIdentifier(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const bytes = new TextEncoder().encode(value);
  if (bytes.byteLength < 1 || bytes.byteLength > 256) return false;
  const first = bytes[0];
  if (first === undefined) return false;
  if (
    !((first >= 65 && first <= 90)
      || (first >= 97 && first <= 122)
      || (first >= 48 && first <= 57))
  ) {
    return false;
  }
  return bytes.every((byte, index) => {
    if (
      (byte >= 65 && byte <= 90)
      || (byte >= 97 && byte <= 122)
      || (byte >= 48 && byte <= 57)
    ) {
      return true;
    }
    if (
      byte === 46
      || byte === 95
      || byte === 58
      || byte === 64
      || byte === 45
    ) {
      return index > 0;
    }
    return false;
  });
}

function copySnapshot(
  input: unknown,
  operation: ModelNetworkHostOperationV1,
): ModelNetworkPreparationSnapshotV1 {
  const values = readExact(input, SNAPSHOT_KEYS);
  const ref = values ? copyRef(values[2], "model-network-preparation") : undefined;
  const attemptRef = values ? copyRef(values[3], "attempt") : undefined;
  const routeProfileRef = values ? copyRef(values[5], "model-network-route-profile") : undefined;
  if (
    !values
    || values[0] !== 1
    || (values[1] !== "prepared" && values[1] !== "revoked")
    || !ref
    || !attemptRef
    || !isRouteKey(values[4])
    || !routeProfileRef
    || routeProfileRef.revision !== 1
    || routeProfileRef.id !== `${PROFILE_PREFIX}${values[4]}`
    || !isDigest(values[6])
    || !isDigest(values[7])
    || !isDigest(values[8])
  ) {
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    status: values[1],
    ref,
    attemptRef,
    routeKey: values[4],
    routeProfileRef,
    networkRequestDigest: values[6],
    guardDigest: values[7],
    receiptDigest: values[8],
  });
}

export async function decodeModelNetworkTransport(
  result: Promise<unknown>,
  operation: ModelNetworkHostOperationV1,
): Promise<unknown> {
  let envelope: unknown;
  try {
    envelope = await result;
  } catch (error) {
    if (isRuntimeHostError(error) || isNetworkPortError(error)) throw error;
    throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
  }
  const success = readExact(envelope, ["schemaVersion", "status", "value"]);
  if (success && success[0] === 1 && success[1] === "ok") return success[2];
  const failure = readExact(envelope, ["schemaVersion", "status", "error"]);
  if (failure && failure[0] === 1 && failure[1] === "error") {
    const hostError = parseHostNetworkError(failure[2]);
    if (hostError) throw hostError;
    const domainError = parseDomainWireError(failure[2], operation);
    if (domainError) throw domainError;
    throw createRuntimeHostError("HOST_RESPONSE_INVALID");
  }
  throw createRuntimeHostError("HOST_RESPONSE_INVALID");
}

function isNetworkPortError(input: unknown): input is ModelNetworkPortErrorV1 {
  const values = readExact(input, ["code", "retry", "recovery", "operation"]);
  if (!values || !isNetworkCode(values[0])) return false;
  const expected = createNetworkError(values[0], values[3] as ModelNetworkHostOperationV1);
  return values[1] === expected.retry
    && values[2] === expected.recovery
    && (
      values[3] === "prepare"
      || values[3] === "execute"
      || values[3] === "inspect"
      || values[3] === "cancel"
    );
}

function safeDependencies(input: unknown): Dependencies {
  const values = readExact(input, ["getBridge"]);
  if (!values || typeof values[0] !== "function") {
    throw createNetworkError("MODEL_INPUT_INVALID", "prepare");
  }
  return Object.freeze({ getBridge: values[0] as Dependencies["getBridge"] });
}

function compilePrepare(input: unknown): unknown {
  const m2Values = readExact(input, M2_PREPARE_KEYS);
  const values = m2Values ?? readExact(input, PREPARE_KEYS);
  const attemptRef = values ? copyRef(values[1], "attempt") : undefined;
  const routeKey = values && isRouteKey(values[2]) ? values[2] : undefined;
  const profileRef = values ? copyRef(values[3], "model-network-route-profile") : undefined;
  if (
    !values
    || values[0] !== 1
    || !attemptRef
    || !routeKey
    || !profileRef
    || profileRef.revision !== 1
    || profileRef.id !== `${PROFILE_PREFIX}${routeKey}`
    || !isDigest(values[4])
    || !isDigest(values[5])
    || !isDigest(values[6])
    || (m2Values !== undefined && (
      !copyRef(values[7], "model-network-authority-binding")
      || copyRef(values[7], "model-network-authority-binding")?.revision !== 1
      || !/^m2authority\.[0-9a-f]{64}$/.test(copyRef(values[7], "model-network-authority-binding")?.id ?? "")
      || !isDigest(values[8])
      || !isDigest(values[9])
    ))
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    attemptRef,
    routeKey,
    profileRef,
    networkRequestDigest: values[4],
    guardDigest: values[5],
    receiptDigest: values[6],
    ...(m2Values !== undefined ? {
      authorityBindingRef: copyRef(values[7], "model-network-authority-binding")!,
      authorityBindingDigest: values[8],
      dispatchFingerprint: values[9],
    } : {}),
  });
}

function compileInspect(input: unknown): unknown {
  const values = readExact(input, INSPECT_KEYS);
  const ref = values ? copyRef(values[1], "model-network-preparation") : undefined;
  if (!values || values[0] !== 1 || !ref || ref.revision !== 1) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    ref,
  });
}

function isTimeout(value: unknown, min: number, max: number): value is number {
  return typeof value === "number"
    && Number.isInteger(value)
    && !Object.is(value, -0)
    && value >= min
    && value <= max;
}

function compileExecute(input: unknown): unknown {
  const values = readExact(input, EXECUTE_KEYS);
  const attemptRef = values ? copyRef(values[1], "attempt") : undefined;
  const ref = values ? copyRef(values[2], "model-network-preparation") : undefined;
  const authorityBindingRef = values ? copyRef(values[7], "model-network-authority-binding") : undefined;
  const credentialRef = values ? copyRef(values[10], "credential") : undefined;
  const sandboxLeaseRef = values ? copyRef(values[11], "sandbox-lease") : undefined;
  const policyReceiptRef = values ? copyRef(values[12], "policy-receipt") : undefined;
  const effectRef = values ? copyRef(values[13], "effect") : undefined;
  const dispatchFenceRef = values ? copyRef(values[14], "dispatch-fence") : undefined;
  if (
    !values
    || values[0] !== 1
    || !attemptRef
    || !ref
    || ref.revision !== 1
    || !ref.id.startsWith(PREP_PREFIX)
    || !isDigest(values[3])
    || !isDigest(values[4])
    || !isDigest(values[5])
    || !isDigest(values[6])
    || !authorityBindingRef
    || authorityBindingRef.revision !== 1
    || !/^m2authority\.[0-9a-f]{64}$/.test(authorityBindingRef.id)
    || !isDigest(values[8])
    || !isSafeIdentifier(values[9])
    || !credentialRef
    || !sandboxLeaseRef
    || !policyReceiptRef
    || !effectRef
    || !dispatchFenceRef
    || !isDigest(values[15])
    || !isTimeout(values[16], 100, 120000)
    || !isTimeout(values[17], 100, 300000)
    || !isTimeout(values[18], 100, 1800000)
    || values[16] > values[18]
    || values[17] > values[18]
    || !isDigest(values[19])
    || typeof values[20] !== "string"
    || values[20].length < 1
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    attemptRef,
    ref,
    networkRequestDigest: values[3],
    guardDigest: values[4],
    receiptDigest: values[5],
    dispatchFingerprint: values[6],
    authorityBindingRef,
    authorityBindingDigest: values[8],
    useTokenRef: values[9],
    credentialRef,
    sandboxLeaseRef,
    policyReceiptRef,
    effectRef,
    dispatchFenceRef,
    targetFingerprint: values[15],
    connectTimeoutMs: values[16],
    idleTimeoutMs: values[17],
    totalTimeoutMs: values[18],
    requestBodyDigest: values[19],
    body: values[20],
  });
}

function ownData(input: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(input, key);
  if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return undefined;
  return descriptor.value;
}

function isEndMessage(input: unknown): boolean {
  if (typeof input !== "object" || input === null) return false;
  return ownData(input, "end") === true;
}

function copyHeader(input: unknown): Readonly<{ name: string; value: string }> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const name = ownData(input, "name");
  const value = ownData(input, "value");
  if (typeof name !== "string" || typeof value !== "string") return undefined;
  return Object.freeze({ name, value });
}

function copyBodyBytes(input: unknown): Uint8Array | undefined {
  if (input instanceof Uint8Array) {
    if (input.byteLength < 1 || input.byteLength > 65536) return undefined;
    return input;
  }
  if (!Array.isArray(input) || input.length < 1 || input.length > 65536) return undefined;
  const bytes = new Uint8Array(input.length);
  for (let index = 0; index < input.length; index += 1) {
    const item = input[index];
    if (typeof item !== "number" || !Number.isInteger(item) || item < 0 || item > 255) {
      return undefined;
    }
    bytes[index] = item;
  }
  return bytes;
}

function decodeWireFrame(sequence: number, frame: unknown): unknown {
  if (typeof frame !== "object" || frame === null) return undefined;
  const kind = ownData(frame, "kind");
  if (kind === "response_start") {
    const status = ownData(frame, "status");
    const headers = ownData(frame, "publicHeaders");
    if (typeof status !== "number" || !Number.isInteger(status) || status < 100 || status > 599) {
      return undefined;
    }
    if (!Array.isArray(headers)) return undefined;
    const publicHeaders = [];
    for (const header of headers) {
      const copied = copyHeader(header);
      if (!copied) return undefined;
      publicHeaders.push(copied);
    }
    return Object.freeze({
      sequence,
      kind: "response_start" as const,
      status,
      publicHeaders: Object.freeze(publicHeaders),
    });
  }
  if (kind === "body") {
    const bytes = copyBodyBytes(ownData(frame, "bytes"));
    if (!bytes) return undefined;
    return Object.freeze({
      sequence,
      kind: "body" as const,
      bytes,
    });
  }
  if (kind === "response_end") {
    return Object.freeze({
      sequence,
      kind: "response_end" as const,
    });
  }
  return undefined;
}

function decodeChannelValue(input: unknown): Readonly<{ sequence: number; wire: unknown }> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const status = ownData(input, "status");
  const nested = status === "ok" ? ownData(input, "value") : input;
  if (typeof nested !== "object" || nested === null) return undefined;
  const sequence = ownData(nested, "sequence");
  const frame = ownData(nested, "frame");
  if (typeof sequence !== "number" || !Number.isInteger(sequence) || sequence < 0) return undefined;
  const wire = decodeWireFrame(sequence, frame);
  if (wire === undefined) return undefined;
  return Object.freeze({ sequence, wire });
}

function bindChannel(): Readonly<{
  channel: { onmessage(message: unknown): void };
  frames: AsyncIterable<unknown>;
}> {
  const buffer: unknown[] = [];
  const waiters: Array<{
    resolve: (result: IteratorResult<unknown>) => void;
    reject: (error: unknown) => void;
  }> = [];
  let nextSequence = 0;
  let closed = false;
  let failed: unknown;

  function settle(result: IteratorResult<unknown>): void {
    const waiter = waiters.shift();
    if (waiter) {
      waiter.resolve(result);
      return;
    }
    if (!result.done) buffer.push(result.value);
  }

  function fail(): void {
    failed = Object.freeze({ code: "MODEL_NETWORK_UNAVAILABLE" as const });
    closed = true;
    while (waiters.length > 0) {
      const waiter = waiters.shift();
      if (waiter) waiter.reject(failed);
    }
  }

  const channel = {
    onmessage(message: unknown): void {
      if (closed) return;
      if (isEndMessage(message)) {
        closed = true;
        settle(Object.freeze({ done: true, value: undefined }));
        return;
      }
      const decoded = decodeChannelValue(message);
      if (!decoded || decoded.sequence !== nextSequence) {
        fail();
        return;
      }
      nextSequence += 1;
      settle(Object.freeze({ done: false, value: decoded.wire }));
    },
  };

  const frames = {
    [Symbol.asyncIterator](): AsyncIterator<unknown> {
      return {
        next(): Promise<IteratorResult<unknown>> {
          if (buffer.length > 0) {
            return Promise.resolve(Object.freeze({ done: false, value: buffer.shift() }));
          }
          if (failed !== undefined) {
            return Promise.reject(failed);
          }
          if (closed) {
            return Promise.resolve(Object.freeze({ done: true, value: undefined }));
          }
          return new Promise((resolve, reject) => {
            waiters.push({ resolve, reject });
          });
        },
      };
    },
  };

  return Object.freeze({ channel, frames });
}

function attachFrames(
  opened: ModelNetworkOpenResultV1,
  frames: AsyncIterable<unknown>,
): ModelNetworkOpenResultV1 {
  if (opened.status !== "dispatched") return opened;
  if (opened.dispatchReceiptRef !== undefined) {
    return Object.freeze({
      schemaVersion: 1 as const,
      status: "dispatched" as const,
      dispatchReceiptRef: opened.dispatchReceiptRef,
      frames,
    });
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    status: "dispatched" as const,
    frames,
  });
}

function copyOpenResult(input: unknown): ModelNetworkOpenResultV1 | undefined {
  const dispatched = readExact(input, ["schemaVersion", "status", "dispatchReceiptRef"]);
  if (dispatched && dispatched[0] === 1 && dispatched[1] === "dispatched") {
    const receipt = copyRef(dispatched[2], "model-network-dispatch");
    if (!receipt || !receipt.id.startsWith("mndisp:")) return undefined;
    return Object.freeze({
      schemaVersion: 1 as const,
      status: "dispatched" as const,
      dispatchReceiptRef: receipt,
    });
  }
  const values = readExact(input, ["schemaVersion", "status"]);
  if (
    !values
    || values[0] !== 1
    || (values[1] !== "known_not_dispatched" && values[1] !== "unknown")
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    status: values[1] as "known_not_dispatched" | "unknown",
  });
}

function compileCancel(input: unknown): unknown {
  const values = readExact(input, CANCEL_KEYS);
  const ref = values ? copyRef(values[1], "model-network-preparation") : undefined;
  if (
    !values
    || values[0] !== 1
    || !ref
    || ref.revision !== 1
    || !ref.id.startsWith(PREP_PREFIX)
    || !isSafeAscii(values[2])
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    ref,
    idempotencyKey: values[2],
  });
}

function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === "number"
    && Number.isSafeInteger(value)
    && value > 0;
}

function compileAuthorityRef(input: unknown): ExactRef<"model-network-authority-binding"> | undefined {
  const reference = copyRef(input, "model-network-authority-binding");
  if (
    !reference
    || reference.revision !== 1
    || !/^m2authority\.[0-9a-f]{64}$/.test(reference.id)
  ) {
    return undefined;
  }
  return reference;
}

function compileBindPrepared(input: unknown): unknown {
  const values = readExact(input, BIND_AUTHORITY_KEYS);
  const authorityBindingRef = values ? compileAuthorityRef(values[1]) : undefined;
  const attemptRef = values ? copyRef(values[2], "attempt") : undefined;
  const sandboxLeaseRef = values ? copyRef(values[3], "sandbox-lease") : undefined;
  const policyReceiptRef = values ? copyRef(values[4], "policy-receipt") : undefined;
  const originalPreparedEffectRef = values ? copyRef(values[5], "effect") : undefined;
  const dispatchFenceRef = values ? copyRef(values[6], "dispatch-fence") : undefined;
  if (
    !values
    || values[0] !== 1
    || !authorityBindingRef
    || !attemptRef
    || !sandboxLeaseRef
    || !policyReceiptRef
    || !originalPreparedEffectRef
    || originalPreparedEffectRef.revision !== 1
    || !dispatchFenceRef
    || !isDigest(values[7])
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    operation: "bind_prepared_authority" as const,
    authorityBindingRef,
    attemptRef,
    sandboxLeaseRef,
    policyReceiptRef,
    originalPreparedEffectRef,
    dispatchFenceRef,
    dispatchFingerprint: values[7],
  });
}

function compileInspectBinding(input: unknown): unknown {
  const values = readExact(input, INSPECT_BINDING_KEYS);
  const authorityBindingRef = values ? compileAuthorityRef(values[1]) : undefined;
  if (!values || values[0] !== 1 || !authorityBindingRef) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    operation: "inspect_authority_binding" as const,
    authorityBindingRef,
  });
}

function compileInspectDispatch(input: unknown): unknown {
  const values = readExact(input, INSPECT_DISPATCH_KEYS);
  const authorityBindingRef = values ? compileAuthorityRef(values[1]) : undefined;
  if (!values || values[0] !== 1 || !authorityBindingRef || !isDigest(values[2])) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    operation: "inspect_dispatch" as const,
    authorityBindingRef,
    authorityBindingDigest: values[2],
  });
}

function copyBindingSnapshot(input: unknown): M2ModelNetworkAuthorityBindingSnapshotV1 | undefined {
  const values = readExact(input, [
    "schemaVersion",
    "kind",
    "authorityBindingRef",
    "authorityBindingDigest",
    "attemptRef",
    "sandboxLeaseRef",
    "policyReceiptRef",
    "originalPreparedEffectRef",
    "dispatchFenceRef",
    "dispatchFingerprint",
    "phase",
    "receiptDigest",
    "storeRevision",
  ]);
  const authorityBindingRef = values ? compileAuthorityRef(values[2]) : undefined;
  const attemptRef = values ? copyRef(values[4], "attempt") : undefined;
  const sandboxLeaseRef = values ? copyRef(values[5], "sandbox-lease") : undefined;
  const policyReceiptRef = values ? copyRef(values[6], "policy-receipt") : undefined;
  const originalPreparedEffectRef = values ? copyRef(values[7], "effect") : undefined;
  const dispatchFenceRef = values ? copyRef(values[8], "dispatch-fence") : undefined;
  const phases = ["bound", "claimed", "dispatching_ambiguous", "known_not_dispatched", "active", "terminal", "unknown"] as const;
  if (
    !values
    || values[0] !== 1
    || values[1] !== "binding"
    || !authorityBindingRef
    || !isDigest(values[3])
    || !attemptRef
    || !sandboxLeaseRef
    || !policyReceiptRef
    || !originalPreparedEffectRef
    || originalPreparedEffectRef.revision !== 1
    || !dispatchFenceRef
    || !isDigest(values[9])
    || !phases.includes(values[10] as typeof phases[number])
    || !isDigest(values[11])
    || !isPositiveSafeInteger(values[12])
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    kind: "binding" as const,
    authorityBindingRef,
    authorityBindingDigest: values[3],
    attemptRef,
    sandboxLeaseRef,
    policyReceiptRef,
    originalPreparedEffectRef,
    dispatchFenceRef,
    dispatchFingerprint: values[9],
    phase: values[10] as M2ModelNetworkAuthorityBindingSnapshotV1["phase"],
    receiptDigest: values[11],
    storeRevision: values[12],
  });
}

function copyDispatchInspection(input: unknown): M2ModelNetworkDispatchInspectionV1 | undefined {
  const known = readExact(input, ["schemaVersion", "status", "receiptDigest", "storeRevision"]);
  if (
    known
    && known[0] === 1
    && known[1] === "known_not_dispatched"
    && isDigest(known[2])
    && isPositiveSafeInteger(known[3])
  ) {
    return Object.freeze({ schemaVersion: 1 as const, status: "known_not_dispatched" as const, receiptDigest: known[2], storeRevision: known[3] });
  }
  const active = readExact(input, ["schemaVersion", "status", "dispatchReceiptRef", "receiptDigest", "storeRevision"]);
  const activeRef = active ? copyRef(active[2], "model-network-dispatch") : undefined;
  if (
    active
    && active[0] === 1
    && active[1] === "active"
    && activeRef
    && isDigest(active[3])
    && isPositiveSafeInteger(active[4])
  ) {
    return Object.freeze({ schemaVersion: 1 as const, status: "active" as const, dispatchReceiptRef: activeRef, receiptDigest: active[3], storeRevision: active[4] });
  }
  const terminal = readExact(input, ["schemaVersion", "status", "dispatchReceiptRef", "terminal", "receiptDigest", "storeRevision"]);
  const terminalRef = terminal ? copyRef(terminal[2], "model-network-dispatch") : undefined;
  if (
    terminal
    && terminal[0] === 1
    && terminal[1] === "dispatched_terminal"
    && terminalRef
    && (terminal[3] === "ended" || terminal[3] === "failed" || terminal[3] === "cancelled")
    && isDigest(terminal[4])
    && isPositiveSafeInteger(terminal[5])
  ) {
    return Object.freeze({ schemaVersion: 1 as const, status: "dispatched_terminal" as const, dispatchReceiptRef: terminalRef, terminal: terminal[3], receiptDigest: terminal[4], storeRevision: terminal[5] });
  }
  const unknown = readExact(input, ["schemaVersion", "status", "reasonCode", "receiptDigest", "storeRevision"]);
  const reasons = ["HOST_RESTARTED", "DISPATCH_STATE_AMBIGUOUS", "STREAM_STATE_LOST", "HOST_CONTRACT_VIOLATION"] as const;
  if (
    unknown
    && unknown[0] === 1
    && unknown[1] === "unknown"
    && reasons.includes(unknown[2] as typeof reasons[number])
    && isDigest(unknown[3])
    && isPositiveSafeInteger(unknown[4])
  ) {
    return Object.freeze({ schemaVersion: 1 as const, status: "unknown" as const, reasonCode: unknown[2] as typeof reasons[number], receiptDigest: unknown[3], storeRevision: unknown[4] });
  }
  return undefined;
}

export function createTauriModelNetworkDurableDispatchAuthorityPortV1(
  input: unknown,
): M2ModelNetworkDurableDispatchAuthorityPortV1 {
  const dependencies = safeDependencies(input);
  async function invoke(request: unknown): Promise<unknown> {
    const bridge = dependencies.getBridge();
    return decodeModelNetworkTransport(bridge.modelNetworkInspect(request), "inspect");
  }
  return Object.freeze({
    async bindPrepared(rawInput: unknown) {
      const request = compileBindPrepared(rawInput);
      if (!request) throw createNetworkError("MODEL_INPUT_INVALID", "inspect");
      const snapshot = copyBindingSnapshot(await invoke(request));
      if (!snapshot) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
      return snapshot;
    },
    async inspectBinding(rawInput: unknown) {
      const request = compileInspectBinding(rawInput);
      if (!request) throw createNetworkError("MODEL_INPUT_INVALID", "inspect");
      const snapshot = copyBindingSnapshot(await invoke(request));
      if (!snapshot) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
      return snapshot;
    },
    async inspect(rawInput: unknown) {
      const request = compileInspectDispatch(rawInput);
      if (!request) throw createNetworkError("MODEL_INPUT_INVALID", "inspect");
      const inspected = copyDispatchInspection(await invoke(request));
      if (!inspected) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
      return inspected;
    },
  });
}

export function createTauriModelNetworkHostPort(input: unknown): ModelNetworkHostPort {
  const dependencies = safeDependencies(input);

  function project(error: unknown, operation: ModelNetworkHostOperationV1): never {
    if (isRuntimeHostError(error)) throw error;
    if (isNetworkPortError(error)) {
      if (error.operation === operation) throw error;
      throw createNetworkError(error.code, operation);
    }
    throw createNetworkError("MODEL_NETWORK_UNAVAILABLE", operation);
  }

  async function invoke(
    operation: Exclude<ModelNetworkHostOperationV1, "execute">,
    call: (bridge: ModelNetworkBridge) => Promise<unknown>,
  ): Promise<ModelNetworkPreparationSnapshotV1> {
    try {
      const bridge = dependencies.getBridge();
      return copySnapshot(await call(bridge), operation);
    } catch (error) {
      return project(error, operation);
    }
  }

  return Object.freeze({
    async prepare(rawInput: unknown): Promise<ModelNetworkPreparationSnapshotV1> {
      const compiled = compilePrepare(rawInput);
      if (!compiled) throw createNetworkError("MODEL_INPUT_INVALID", "prepare");
      return invoke("prepare", (bridge) => bridge.modelNetworkPrepare(compiled));
    },
    async execute(rawInput: unknown): Promise<ModelNetworkOpenResultV1> {
      const compiled = compileExecute(rawInput);
      if (!compiled) throw createNetworkError("MODEL_INPUT_INVALID", "execute");
      const bound = bindChannel();
      try {
        const bridge = dependencies.getBridge();
        const raw = await bridge.modelNetworkExecute(compiled, bound.channel);
        const opened = copyOpenResult(raw);
        if (opened) return opened.status === "dispatched" ? attachFrames(opened, bound.frames) : opened;
        const decoded = await decodeModelNetworkTransport(Promise.resolve(raw), "execute");
        const nested = copyOpenResult(decoded);
        if (nested) return nested.status === "dispatched" ? attachFrames(nested, bound.frames) : nested;
        throw createNetworkError("MODEL_NETWORK_UNAVAILABLE", "execute");
      } catch (error) {
        return project(error, "execute");
      }
    },
    async inspect(rawInput: unknown): Promise<ModelNetworkPreparationSnapshotV1> {
      const compiled = compileInspect(rawInput);
      if (!compiled) throw createNetworkError("MODEL_INPUT_INVALID", "inspect");
      return invoke("inspect", (bridge) => bridge.modelNetworkInspect(compiled));
    },
    async cancel(rawInput: unknown): Promise<ModelNetworkPreparationSnapshotV1> {
      const compiled = compileCancel(rawInput);
      if (!compiled) throw createNetworkError("MODEL_INPUT_INVALID", "cancel");
      return invoke("cancel", (bridge) => bridge.modelNetworkCancel(compiled));
    },
  });
}
