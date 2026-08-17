import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import {
  validateCanonicalModelRequest,
  validateProviderWireRequest,
} from "../domain/canonical-model.js";
import type { ProviderWireRequest } from "../domain/canonical-model.js";

export type PreparedAttemptRequestPrepareResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: PreparedAttemptRequestPrepareValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "MODEL_INPUT_INVALID";
    }>;

export interface PreparedAttemptRequestPrepareValueV1 {
  readonly request: ProviderWireRequest;
  readonly requestBodyDigest: `sha256:${string}`;
  readonly providerEffect: 0;
}

export interface PreparedAttemptRequestPreparePort {
  prepare(input: unknown): PreparedAttemptRequestPrepareResultV1;
}

const FACTORY_KEYS = Object.freeze(["adapter"] as const);
const INPUT_KEYS = Object.freeze(["intent", "request"] as const);
const INTENT_KEYS = Object.freeze([
  "disposition",
  "newOperationCount",
  "newAttemptCount",
] as const);
const FORBIDDEN = Object.freeze([
  "prepare",
  "prepareOrReplay",
  "operationId",
  "execute",
  "dispatch",
  "fetch",
  "Date",
] as const);

function invalid(): PreparedAttemptRequestPrepareResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "MODEL_INPUT_INVALID" as const,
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

function ownMethod(input: unknown, key: string): ((payload: unknown) => unknown) | undefined {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    return undefined;
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return descriptor && "value" in descriptor && typeof descriptor.value === "function"
      ? descriptor.value as (payload: unknown) => unknown
      : undefined;
  } catch {
    return undefined;
  }
}

export function createPreparedAttemptRequestPrepare(
  input: unknown,
): PreparedAttemptRequestPreparePort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const adapter = factory?.get("adapter");
  const prepareHost = ownMethod(adapter, "prepare");
  if (!factory || typeof adapter !== "object" || adapter === null || !prepareHost) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }

  const prepare = (raw: unknown): PreparedAttemptRequestPrepareResultV1 => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalid();
    const intent = readClosed(root.get("intent"), INTENT_KEYS);
    if (
      !intent ||
      intent.get("disposition") !== "existing_attempt" ||
      intent.get("newOperationCount") !== 0 ||
      intent.get("newAttemptCount") !== 0
    ) {
      return invalid();
    }
    let request: ReturnType<typeof validateCanonicalModelRequest>;
    try {
      request = validateCanonicalModelRequest(root.get("request"));
    } catch {
      return invalid();
    }
    let prepared: unknown;
    try {
      prepared = prepareHost.call(adapter, request);
    } catch {
      return invalid();
    }
    if (typeof prepared !== "object" || prepared === null) return invalid();
    const descriptor = Object.getOwnPropertyDescriptor(prepared, "request");
    if (descriptor === undefined || !isDataDescriptor(descriptor)) return invalid();
    try {
      const wire = validateProviderWireRequest(descriptor.value);
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({
          request: wire,
          requestBodyDigest: wire.bodyDigest,
          providerEffect: 0 as const,
        }),
      });
    } catch {
      return invalid();
    }
  };

  return Object.freeze({ prepare });
}
