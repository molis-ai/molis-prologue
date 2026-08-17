export type ModelDispatchRouteProfileKeyV1 =
  (typeof ROUTE_KEYS)[number];

export type ModelDispatchRouteProfileAuthSchemeV1 =
  (typeof AUTH_SCHEMES)[number];

export type ModelDispatchRouteProfileRefV1 = Readonly<{
  readonly kind: "model-network-route-profile";
  readonly id: (typeof PROFILE_IDS)[number];
  readonly revision: 1;
}>;

export type ModelDispatchRouteProfileIntentValueV1 = Readonly<{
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

export type ModelDispatchRouteProfileIntentResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ModelDispatchRouteProfileIntentValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "MODEL_INPUT_INVALID";
    }>;

const ROOT_KEYS = Object.freeze([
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
const PROFILE_IDS = Object.freeze([
  "mnrp:openai.chat-completions.v1",
  "mnrp:anthropic.messages.v1",
] as const);
const AUTH_BY_ROUTE = Object.freeze({
  "openai.chat-completions.v1": "bearer",
  "anthropic.messages.v1": "x-api-key",
} as const);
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
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function invalid(): ModelDispatchRouteProfileIntentResultV1 {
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
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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

function isRouteKey(value: unknown): value is ModelDispatchRouteProfileKeyV1 {
  return typeof value === "string" && (ROUTE_KEYS as readonly string[]).includes(value);
}

export function compileModelDispatchRouteProfileIntentV1(
  input: unknown,
): ModelDispatchRouteProfileIntentResultV1 {
  const root = readClosed(input, ROOT_KEYS);
  if (!root) return invalid();
  if (root.get("schemaVersion") !== 1) return invalid();
  if (!isDigest(root.get("requestBodyDigest"))) return invalid();
  const routeKey = root.get("routeKey");
  if (!isRouteKey(routeKey)) return invalid();
  if (root.get("providerEffect") !== 0) return invalid();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      phase: "prepare" as const,
      routeKey,
      method: "POST" as const,
      authScheme: AUTH_BY_ROUTE[routeKey],
      headerName: "content-type" as const,
      headerValue: "application/json" as const,
      profileRef: PROFILE_BY_ROUTE[routeKey],
      providerEffect: 0 as const,
    }),
  });
}
