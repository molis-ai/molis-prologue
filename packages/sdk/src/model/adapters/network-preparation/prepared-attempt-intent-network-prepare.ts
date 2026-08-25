import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import {
  validateProviderWireRequest,
  type ProviderWireRequest,
} from "../../core/index.js";
import { compilePreparedAttemptModelCallIntentV1 } from "../../core/domain/prepared-attempt-model-call.js";
import type { ModelDispatchRouteProfileRefV1 } from "../../core/domain/dispatch-route-profile-intent.js";

export type PreparedAttemptIntentNetworkPrepareResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: PreparedAttemptIntentNetworkPrepareValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "MODEL_INPUT_INVALID";
    }>;

export type PreparedAttemptIntentNetworkPrepareIntentV1 = Readonly<{
  readonly disposition: "existing_attempt";
  readonly newOperationCount: 0;
  readonly newAttemptCount: 0;
}>;

export type PreparedAttemptIntentNetworkPrepareValueV1 = Readonly<{
  readonly intent: PreparedAttemptIntentNetworkPrepareIntentV1;
  readonly request: ProviderWireRequest;
  readonly requestBodyDigest: `sha256:${string}`;
  readonly profileRef: ModelDispatchRouteProfileRefV1;
  readonly providerEffect: 0;
}>;

export type PreparedAttemptIntentNetworkExecuteResultV1 = Readonly<{
  readonly status: "error";
  readonly code: "MODEL_INPUT_INVALID";
}>;

export interface PreparedAttemptIntentNetworkPreparePort {
  prepare(
    input: unknown,
  ): PreparedAttemptIntentNetworkPrepareResultV1 | Promise<PreparedAttemptIntentNetworkPrepareResultV1>;
  execute(
    input: unknown,
  ): PreparedAttemptIntentNetworkExecuteResultV1 | Promise<PreparedAttemptIntentNetworkExecuteResultV1>;
}

const FACTORY_KEYS = Object.freeze(["requestNetworkPrepare"] as const);
const INPUT_KEYS = Object.freeze([
  "schemaVersion",
  "operationRef",
  "attemptRef",
  "sessionRef",
  "promptContentDigest",
  "messageIntentFingerprint",
  "messagesFingerprint",
  "policy",
  "request",
  "routeKey",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "dispatch",
  "fetch",
  "Date",
  "prepareOrReplay",
  "prepare",
  "operationId",
  "attemptId",
  "callback",
  "adapter",
  "origin",
  "path",
  "url",
  "authorization",
] as const);

function invalid(): PreparedAttemptIntentNetworkPrepareResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "MODEL_INPUT_INVALID" as const,
  });
}

function executeUnavailable(): PreparedAttemptIntentNetworkExecuteResultV1 {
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

function ownValue(input: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(input, key);
  if (descriptor === undefined || !isDataDescriptor(descriptor)) return undefined;
  return descriptor.value;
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

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && value.startsWith("sha256:");
}

function readProfileRef(
  input: unknown,
  routeKey: unknown,
): ModelDispatchRouteProfileRefV1 | undefined {
  if (typeof input !== "object" || input === null || typeof routeKey !== "string") {
    return undefined;
  }
  const kind = ownValue(input, "kind");
  const id = ownValue(input, "id");
  const revision = ownValue(input, "revision");
  const expectedId = `mnrp:${routeKey}`;
  if (
    kind !== "model-network-route-profile" ||
    id !== expectedId ||
    revision !== 1
  ) {
    return undefined;
  }
  return Object.freeze({
    kind: "model-network-route-profile" as const,
    id: expectedId as ModelDispatchRouteProfileRefV1["id"],
    revision: 1 as const,
  });
}

export function createPreparedAttemptIntentNetworkPrepare(
  input: unknown,
): PreparedAttemptIntentNetworkPreparePort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const requestNetworkPrepare = factory?.get("requestNetworkPrepare");
  const prepareHost = ownMethod(requestNetworkPrepare, "prepare");
  if (
    !factory ||
    typeof requestNetworkPrepare !== "object" ||
    requestNetworkPrepare === null ||
    !prepareHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }

  const prepare = (
    raw: unknown,
  ): PreparedAttemptIntentNetworkPrepareResultV1 | Promise<PreparedAttemptIntentNetworkPrepareResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalid();
    const compiled = compilePreparedAttemptModelCallIntentV1(Object.freeze({
      schemaVersion: root.get("schemaVersion"),
      operationRef: root.get("operationRef"),
      attemptRef: root.get("attemptRef"),
      sessionRef: root.get("sessionRef"),
      promptContentDigest: root.get("promptContentDigest"),
      messageIntentFingerprint: root.get("messageIntentFingerprint"),
      messagesFingerprint: root.get("messagesFingerprint"),
      policy: root.get("policy"),
    }));
    if (compiled.status !== "ok") return invalid();
    const intent = Object.freeze({
      disposition: compiled.value.disposition,
      newOperationCount: compiled.value.newOperationCount,
      newAttemptCount: compiled.value.newAttemptCount,
    });
    let prepared: unknown;
    try {
      prepared = prepareHost.call(requestNetworkPrepare, Object.freeze({
        intent,
        request: root.get("request"),
        routeKey: root.get("routeKey"),
      }));
    } catch {
      return invalid();
    }
    const finish = (compiledHost: unknown): PreparedAttemptIntentNetworkPrepareResultV1 => {
      if (typeof compiledHost !== "object" || compiledHost === null) return invalid();
      if (ownValue(compiledHost, "status") === "error") return invalid();
      const value = ownValue(compiledHost, "status") === "ok"
        ? ownValue(compiledHost, "value")
        : compiledHost;
      if (typeof value !== "object" || value === null) return invalid();
      if (ownValue(value, "providerEffect") !== 0) return invalid();
      let request: ProviderWireRequest;
      try {
        request = validateProviderWireRequest(ownValue(value, "request"));
      } catch {
        return invalid();
      }
      const requestBodyDigest = ownValue(value, "requestBodyDigest");
      const profileRef = readProfileRef(ownValue(value, "profileRef"), root.get("routeKey"));
      if (
        !isDigest(requestBodyDigest) ||
        request.bodyDigest !== requestBodyDigest ||
        profileRef === undefined
      ) {
        return invalid();
      }
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({
          intent,
          request,
          requestBodyDigest,
          profileRef,
          providerEffect: 0 as const,
        }),
      });
    };
    if (
      prepared !== null &&
      typeof prepared === "object" &&
      typeof (prepared as Promise<unknown>).then === "function"
    ) {
      return Promise.resolve(prepared).then(finish, () => invalid());
    }
    return finish(prepared);
  };

  const execute = (_raw: unknown): PreparedAttemptIntentNetworkExecuteResultV1 => executeUnavailable();

  return Object.freeze({ prepare, execute });
}
