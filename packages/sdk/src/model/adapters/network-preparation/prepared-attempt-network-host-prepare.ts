import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import {
  validateProviderWireRequest,
  type ProviderWireRequest,
} from "../../core/index.js";
import type { ModelDispatchRouteProfileRefV1 } from "../../core/domain/dispatch-route-profile-intent.js";

export type PreparedAttemptNetworkHostPrepareResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: PreparedAttemptNetworkHostPrepareValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "MODEL_INPUT_INVALID";
    }>;

export type PreparedAttemptNetworkHostPrepareValueV1 = Readonly<{
  readonly request: ProviderWireRequest;
  readonly requestBodyDigest: `sha256:${string}`;
  readonly profileRef: ModelDispatchRouteProfileRefV1;
  readonly providerEffect: 0;
}>;

export type PreparedAttemptNetworkHostExecuteResultV1 = Readonly<{
  readonly status: "error";
  readonly code: "MODEL_INPUT_INVALID";
}>;

export interface PreparedAttemptNetworkHostPreparePort {
  prepare(
    input: unknown,
  ): PreparedAttemptNetworkHostPrepareResultV1 | Promise<PreparedAttemptNetworkHostPrepareResultV1>;
  execute(
    input: unknown,
  ): PreparedAttemptNetworkHostExecuteResultV1 | Promise<PreparedAttemptNetworkHostExecuteResultV1>;
}

const FACTORY_KEYS = Object.freeze(["requestPrepare", "networkHost"] as const);
const INPUT_KEYS = Object.freeze(["intent", "request", "routeKey"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "dispatch",
  "fetch",
  "Date",
  "prepareOrReplay",
  "adapter",
  "origin",
  "path",
  "url",
  "authorization",
  "endpoint",
  "header",
  "anthropic-version",
] as const);

function invalid(): PreparedAttemptNetworkHostPrepareResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "MODEL_INPUT_INVALID" as const,
  });
}

function executeUnavailable(): PreparedAttemptNetworkHostExecuteResultV1 {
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

function readWireRequest(input: unknown): ProviderWireRequest | undefined {
  try {
    return validateProviderWireRequest(input);
  } catch {
    return undefined;
  }
}

export function createPreparedAttemptNetworkHostPrepare(
  input: unknown,
): PreparedAttemptNetworkHostPreparePort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const requestPrepare = factory?.get("requestPrepare");
  const networkHost = factory?.get("networkHost");
  const prepareRequest = ownMethod(requestPrepare, "prepare");
  const prepareHost = ownMethod(networkHost, "prepare");
  if (
    !factory ||
    typeof requestPrepare !== "object" ||
    requestPrepare === null ||
    typeof networkHost !== "object" ||
    networkHost === null ||
    !prepareRequest ||
    !prepareHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }

  const prepare = (
    raw: unknown,
  ): PreparedAttemptNetworkHostPrepareResultV1 | Promise<PreparedAttemptNetworkHostPrepareResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalid();
    let requested: unknown;
    try {
      requested = prepareRequest.call(requestPrepare, Object.freeze({
        intent: root.get("intent"),
        request: root.get("request"),
      }));
    } catch {
      return invalid();
    }
    const finishRequest = (
      preparedRequest: unknown,
    ): PreparedAttemptNetworkHostPrepareResultV1 | Promise<PreparedAttemptNetworkHostPrepareResultV1> => {
      if (typeof preparedRequest !== "object" || preparedRequest === null) return invalid();
      if (ownValue(preparedRequest, "status") === "error") return invalid();
      const requestValue = ownValue(preparedRequest, "status") === "ok"
        ? ownValue(preparedRequest, "value")
        : preparedRequest;
      if (typeof requestValue !== "object" || requestValue === null) return invalid();
      if (ownValue(requestValue, "providerEffect") !== 0) return invalid();
      const request = readWireRequest(ownValue(requestValue, "request"));
      const requestBodyDigest = ownValue(requestValue, "requestBodyDigest");
      if (request === undefined || !isDigest(requestBodyDigest)) return invalid();
      if (request.bodyDigest !== requestBodyDigest) return invalid();
      let preparedHost: unknown;
      try {
        preparedHost = prepareHost.call(networkHost, Object.freeze({
          schemaVersion: 1,
          requestBodyDigest,
          routeKey: root.get("routeKey"),
          providerEffect: 0,
        }));
      } catch {
        return invalid();
      }
      const finishHost = (compiled: unknown): PreparedAttemptNetworkHostPrepareResultV1 => {
        if (typeof compiled !== "object" || compiled === null) return invalid();
        if (ownValue(compiled, "status") === "error") return invalid();
        const hostValue = ownValue(compiled, "status") === "ok"
          ? ownValue(compiled, "value")
          : compiled;
        if (typeof hostValue !== "object" || hostValue === null) return invalid();
        if (ownValue(hostValue, "providerEffect") !== 0) return invalid();
        const profileRef = readProfileRef(ownValue(hostValue, "profileRef"), root.get("routeKey"));
        if (profileRef === undefined) return invalid();
        return Object.freeze({
          status: "ok" as const,
          value: Object.freeze({
            request,
            requestBodyDigest,
            profileRef,
            providerEffect: 0 as const,
          }),
        });
      };
      if (
        preparedHost !== null &&
        typeof preparedHost === "object" &&
        typeof (preparedHost as Promise<unknown>).then === "function"
      ) {
        return Promise.resolve(preparedHost).then(finishHost, () => invalid());
      }
      return finishHost(preparedHost);
    };
    if (
      requested !== null &&
      typeof requested === "object" &&
      typeof (requested as Promise<unknown>).then === "function"
    ) {
      return Promise.resolve(requested).then(finishRequest, () => invalid());
    }
    return finishRequest(requested);
  };

  const execute = (_raw: unknown): PreparedAttemptNetworkHostExecuteResultV1 => executeUnavailable();

  return Object.freeze({ prepare, execute });
}
