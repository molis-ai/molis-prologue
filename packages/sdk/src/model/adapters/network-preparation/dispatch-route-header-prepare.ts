import { createRuntimeHostError } from "../../../kernel/runtime-error.js";
import type {
  ModelDispatchRouteHeaderAuthSchemeV1,
  ModelDispatchRouteHeaderKeyV1,
} from "../../core/domain/dispatch-route-header-intent.js";

export type ModelDispatchRouteHeaderPrepareResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ModelDispatchRouteHeaderPrepareValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "MODEL_INPUT_INVALID";
    }>;

export type ModelDispatchRouteHeaderPrepareValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly phase: "prepare";
  readonly routeKey: ModelDispatchRouteHeaderKeyV1;
  readonly method: "POST";
  readonly authScheme: ModelDispatchRouteHeaderAuthSchemeV1;
  readonly headerName: "content-type";
  readonly headerValue: "application/json";
  readonly providerEffect: 0;
}>;

export interface ModelDispatchRouteHeaderPreparePort {
  prepare(input: unknown): ModelDispatchRouteHeaderPrepareResultV1 | Promise<ModelDispatchRouteHeaderPrepareResultV1>;
}

const FACTORY_KEYS = Object.freeze(["compile"] as const);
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
] as const);
const ROUTE_KEYS = Object.freeze([
  "openai.chat-completions.v1",
  "anthropic.messages.v1",
] as const);
const AUTH_SCHEMES = Object.freeze([
  "bearer",
  "x-api-key",
] as const);

function invalid(): ModelDispatchRouteHeaderPrepareResultV1 {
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

function isRouteKey(value: unknown): value is ModelDispatchRouteHeaderKeyV1 {
  return typeof value === "string" && (ROUTE_KEYS as readonly string[]).includes(value);
}

function isAuthScheme(value: unknown): value is ModelDispatchRouteHeaderAuthSchemeV1 {
  return typeof value === "string" && (AUTH_SCHEMES as readonly string[]).includes(value);
}

export function createModelDispatchRouteHeaderPrepare(
  input: unknown,
): ModelDispatchRouteHeaderPreparePort {
  const factory = readClosed(input, FACTORY_KEYS, Object.freeze([]));
  const compile = factory?.get("compile");
  const compileHost = ownMethod(compile, "compileModelDispatchRouteHeader");
  if (
    !factory ||
    typeof compile !== "object" ||
    compile === null ||
    !compileHost
  ) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }

  const prepare = (raw: unknown): ModelDispatchRouteHeaderPrepareResultV1 => {
    const root = readClosed(raw, INPUT_KEYS);
    if (!root) return invalid();
    if (root.get("schemaVersion") !== 1) return invalid();
    if (root.get("providerEffect") !== 0) return invalid();
    if (typeof root.get("requestBodyDigest") !== "string") return invalid();
    if (!isRouteKey(root.get("routeKey"))) return invalid();
    let compiled: unknown;
    try {
      compiled = compileHost.call(compile, Object.freeze({
        schemaVersion: 1,
        requestBodyDigest: root.get("requestBodyDigest"),
        routeKey: root.get("routeKey"),
        providerEffect: 0,
      }));
    } catch {
      return invalid();
    }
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
        providerEffect: 0 as const,
      }),
    });
  };

  return Object.freeze({ prepare });
}
