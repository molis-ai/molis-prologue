import { createRuntimeHostError } from "../../kernel/runtime-error.js";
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

export interface ModelNetworkHostPort {
  prepare(input: unknown): ModelNetworkHostPrepareResultV1 | Promise<ModelNetworkHostPrepareResultV1>;
  execute(input: unknown): ModelNetworkHostExecuteResultV1 | Promise<ModelNetworkHostExecuteResultV1>;
}

const FACTORY_KEYS = Object.freeze(["profilePrepare"] as const);
const INPUT_KEYS = Object.freeze([
  "schemaVersion",
  "requestBodyDigest",
  "routeKey",
  "providerEffect",
] as const);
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
const ROUTE_KEYS = Object.freeze([
  "openai.chat-completions.v1",
  "anthropic.messages.v1",
] as const);
const AUTH_SCHEMES = Object.freeze([
  "bearer",
  "x-api-key",
] as const);
const PROFILE_BY_ROUTE = Object.freeze({
  "openai.chat-completions.v1": Object.freeze({
    kind: "model-network-route-profile" as const,
    id: "mnrp:openai.chat-completions.v1" as const,
    revision: 1 as const,
  }),
  "anthropic.messages.v1": Object.freeze({
    kind: "model-network-route-profile" as const,
    id: "mnrp:anthropic.messages.v1" as const,
    revision: 1 as const,
  }),
} as const);

function invalid(): ModelNetworkHostPrepareResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "MODEL_INPUT_INVALID" as const,
  });
}

function executeUnavailable(): ModelNetworkHostExecuteResultV1 {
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

function isRouteKey(value: unknown): value is ModelDispatchRouteProfileKeyV1 {
  return typeof value === "string" && (ROUTE_KEYS as readonly string[]).includes(value);
}

function isAuthScheme(value: unknown): value is ModelDispatchRouteProfileAuthSchemeV1 {
  return typeof value === "string" && (AUTH_SCHEMES as readonly string[]).includes(value);
}

function readProfileRef(
  input: unknown,
  routeKey: ModelDispatchRouteProfileKeyV1,
): ModelDispatchRouteProfileRefV1 | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const expected = PROFILE_BY_ROUTE[routeKey];
  const kind = ownValue(input, "kind");
  const id = ownValue(input, "id");
  const revision = ownValue(input, "revision");
  if (kind !== expected.kind || id !== expected.id || revision !== expected.revision) {
    return undefined;
  }
  return expected;
}

export function createModelNetworkHostPrepare(
  input: unknown,
): ModelNetworkHostPort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const profilePrepare = factory?.get("profilePrepare");
  const prepareHost = ownMethod(profilePrepare, "prepare");
  if (
    !factory ||
    typeof profilePrepare !== "object" ||
    profilePrepare === null ||
    !prepareHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }

  const prepare = (raw: unknown): ModelNetworkHostPrepareResultV1 | Promise<ModelNetworkHostPrepareResultV1> => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalid();
    if (root.get("schemaVersion") !== 1) return invalid();
    if (root.get("providerEffect") !== 0) return invalid();
    if (typeof root.get("requestBodyDigest") !== "string") return invalid();
    if (!isRouteKey(root.get("routeKey"))) return invalid();
    let prepared: unknown;
    try {
      prepared = prepareHost.call(profilePrepare, Object.freeze({
        schemaVersion: 1,
        requestBodyDigest: root.get("requestBodyDigest"),
        routeKey: root.get("routeKey"),
        providerEffect: 0,
      }));
    } catch {
      return invalid();
    }
    const finish = (compiled: unknown): ModelNetworkHostPrepareResultV1 => {
      if (typeof compiled !== "object" || compiled === null) return invalid();
      if (ownValue(compiled, "status") === "error") return invalid();
      const value = ownValue(compiled, "status") === "ok" ? ownValue(compiled, "value") : compiled;
      if (typeof value !== "object" || value === null) return invalid();
      const routeKey = ownValue(value, "routeKey");
      const authScheme = ownValue(value, "authScheme");
      if (
        ownValue(value, "schemaVersion") !== 1 ||
        ownValue(value, "phase") !== "prepare" ||
        ownValue(value, "providerEffect") !== 0 ||
        ownValue(value, "method") !== "POST" ||
        ownValue(value, "headerName") !== "content-type" ||
        ownValue(value, "headerValue") !== "application/json" ||
        !isRouteKey(routeKey) ||
        !isAuthScheme(authScheme)
      ) {
        return invalid();
      }
      const profileRef = readProfileRef(ownValue(value, "profileRef"), routeKey);
      if (profileRef === undefined) return invalid();
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({
          schemaVersion: 1 as const,
          phase: "prepare" as const,
          routeKey,
          method: "POST" as const,
          authScheme,
          headerName: "content-type" as const,
          headerValue: "application/json" as const,
          profileRef,
          providerEffect: 0 as const,
        }),
      });
    };
    if (prepared !== null && typeof prepared === "object" && typeof (prepared as Promise<unknown>).then === "function") {
      return Promise.resolve(prepared).then(finish, () => invalid());
    }
    return finish(prepared);
  };

  const execute = (_raw: unknown): ModelNetworkHostExecuteResultV1 => executeUnavailable();

  return Object.freeze({ prepare, execute });
}
