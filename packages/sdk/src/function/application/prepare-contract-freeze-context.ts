import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import { canonicalExactRefBytes } from "../../kernel/admin/exact-ref.js";
import { canonicalSafeIntegerDecimalBytes } from "../../kernel/canonical-integer.js";
import type { FrozenResourceReceipt } from "../../kernel/admin/freeze-service.js";

export interface ProductFunctionPrepareContractFreezeFromContextPort<Definition> {
  freezeContractsFromContext(input: unknown): Promise<FrozenResourceReceipt<"contract", Definition>>;
}

type ExactRef<K extends "session" | "operation" | "attempt" | "contract"> = Readonly<{
  readonly kind: K;
  readonly id: string;
  readonly revision: number;
}>;

type ContractResource = Readonly<{
  readonly ref: ExactRef<"contract">;
  readonly expectedFingerprint: `sha256:${string}`;
}>;

const FACTORY_KEYS = Object.freeze(["contractFreeze", "capabilityContextDigest"] as const);
const INPUT_KEYS = Object.freeze([
  "sessionRef",
  "operationRef",
  "attemptRef",
  "deadline",
  "signal",
  "inputContractRef",
  "inputContractFingerprint",
  "outputContractRef",
  "outputContractFingerprint",
  "idempotencyKey",
] as const);
const DEADLINE_KEYS = Object.freeze([
  "schemaVersion",
  "startedAtMonotonicMs",
  "expiresAtMonotonicMs",
  "clockFingerprint",
  "deadlineDigest",
] as const);
const FORBIDDEN = Object.freeze([
  "capabilityContextDigest",
  "owner",
  "callback",
  "execute",
  "functionRef",
  "Date",
  "binding",
  "schemaVersion",
  "currentStage",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const CLOCK_FINGERPRINT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();
const MIN_TOTAL_MS = 1;
const MAX_TOTAL_MS = 900000;

function invalid(): never {
  throw Object.freeze({
    code: "FUNCTION_PREPARE_INPUT_INVALID" as const,
    retry: "never" as const,
    recovery: "fix_input" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(
  input: unknown,
  required: readonly string[],
  forbidden: readonly string[] = FORBIDDEN,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || forbidden.includes(key)) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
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

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isIdempotencyKey(value: unknown): value is string {
  if (typeof value !== "string" || !KEY_PATTERN.test(value)) return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 256;
}

function isClockFingerprint(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 256 && CLOCK_FINGERPRINT_PATTERN.test(value);
}

function isTotalMs(value: unknown): value is number {
  if (canonicalSafeIntegerDecimalBytes(value) === undefined) return false;
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= MIN_TOTAL_MS &&
    value <= MAX_TOTAL_MS;
}

function ownMethod(input: unknown, key: string): ((payload: unknown) => Promise<unknown>) | undefined {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    return undefined;
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return descriptor && "value" in descriptor && typeof descriptor.value === "function"
      ? descriptor.value as (payload: unknown) => Promise<unknown>
      : undefined;
  } catch {
    return undefined;
  }
}

function copyRef<K extends "session" | "operation" | "attempt" | "contract">(
  input: unknown,
  kind: K,
): ExactRef<K> {
  try {
    canonicalExactRefBytes(input as never, kind);
  } catch {
    invalid();
  }
  const snapshot = input as ExactRef<K>;
  return Object.freeze({
    kind,
    id: snapshot.id,
    revision: snapshot.revision,
  });
}

function sameRef(left: ExactRef<"contract">, right: ExactRef<"contract">): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function compareContract(left: ContractResource, right: ContractResource): number {
  if (left.ref.id < right.ref.id) return -1;
  if (left.ref.id > right.ref.id) return 1;
  if (left.ref.revision < right.ref.revision) return -1;
  if (left.ref.revision > right.ref.revision) return 1;
  return 0;
}

function copyDeadline(deadline: unknown): void {
  const root = readClosed(deadline, DEADLINE_KEYS, Object.freeze([]));
  if (!root) invalid();
  if (root.get("schemaVersion") !== 1) invalid();
  if (!isDigest(root.get("deadlineDigest"))) invalid();
  if (!isClockFingerprint(root.get("clockFingerprint"))) invalid();
  const started = root.get("startedAtMonotonicMs");
  const expires = root.get("expiresAtMonotonicMs");
  if (
    canonicalSafeIntegerDecimalBytes(started) === undefined ||
    canonicalSafeIntegerDecimalBytes(expires) === undefined
  ) {
    invalid();
  }
  const total = (expires as number) - (started as number);
  if (!isTotalMs(total)) invalid();
}

export function createProductFunctionPrepareContractFreezeFromContext<Definition>(
  input: unknown,
): ProductFunctionPrepareContractFreezeFromContextPort<Definition> {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const contractHost = factory?.get("contractFreeze");
  const capabilityContextDigest = factory?.get("capabilityContextDigest");
  const contractFreeze = ownMethod(contractHost, "freeze");
  if (!factory || !contractFreeze || !isDigest(capabilityContextDigest)) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const freezeContractsFromContext = async (
    raw: unknown,
  ): Promise<FrozenResourceReceipt<"contract", Definition>> => {
    try {
      const root = readClosed(raw, INPUT_KEYS);
      if (!root) invalid();
      copyRef(root.get("attemptRef"), "attempt");
      copyDeadline(root.get("deadline"));
      const idempotencyKey = root.get("idempotencyKey");
      const inputContractFingerprint = root.get("inputContractFingerprint");
      const outputContractFingerprint = root.get("outputContractFingerprint");
      if (
        !isIdempotencyKey(idempotencyKey) ||
        !isDigest(inputContractFingerprint) ||
        !isDigest(outputContractFingerprint)
      ) {
        invalid();
      }
      const sessionRef = copyRef(root.get("sessionRef"), "session");
      const operationRef = copyRef(root.get("operationRef"), "operation");
      const inputContractRef = copyRef(root.get("inputContractRef"), "contract");
      const outputContractRef = copyRef(root.get("outputContractRef"), "contract");
      if (sameRef(inputContractRef, outputContractRef)) invalid();
      const inputEntry = Object.freeze({
        ref: inputContractRef,
        expectedFingerprint: inputContractFingerprint,
      });
      const outputEntry = Object.freeze({
        ref: outputContractRef,
        expectedFingerprint: outputContractFingerprint,
      });
      const ordered =
        compareContract(inputEntry, outputEntry) <= 0
          ? [inputEntry, outputEntry]
          : [outputEntry, inputEntry];
      return await contractFreeze.call(contractHost, Object.freeze({
        sessionRef,
        operationRef,
        resources: Object.freeze(ordered),
        capabilityContextDigest,
        idempotencyKey,
      })) as FrozenResourceReceipt<"contract", Definition>;
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        Object.prototype.hasOwnProperty.call(error, "code")
      ) {
        throw error;
      }
      invalid();
    }
  };
  return Object.freeze({ freezeContractsFromContext });
}
