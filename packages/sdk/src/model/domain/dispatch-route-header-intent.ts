export type ModelDispatchRouteHeaderKeyV1 =
  (typeof ROUTE_KEYS)[number];

export type ModelDispatchRouteHeaderAuthSchemeV1 =
  (typeof AUTH_SCHEMES)[number];

export type ModelDispatchRouteHeaderIntentValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly phase: "prepare";
  readonly routeKey: ModelDispatchRouteHeaderKeyV1;
  readonly method: "POST";
  readonly authScheme: ModelDispatchRouteHeaderAuthSchemeV1;
  readonly headerName: "content-type";
  readonly headerValue: "application/json";
  readonly providerEffect: 0;
}>;

export type ModelDispatchRouteHeaderIntentResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ModelDispatchRouteHeaderIntentValueV1;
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
] as const);
const ROUTE_KEYS = Object.freeze([
  "openai.chat-completions.v1",
  "anthropic.messages.v1",
] as const);
const AUTH_SCHEMES = Object.freeze([
  "bearer",
  "x-api-key",
] as const);
const AUTH_BY_ROUTE = Object.freeze({
  "openai.chat-completions.v1": "bearer",
  "anthropic.messages.v1": "x-api-key",
} as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function invalid(): ModelDispatchRouteHeaderIntentResultV1 {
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

function isRouteKey(value: unknown): value is ModelDispatchRouteHeaderKeyV1 {
  return typeof value === "string" && (ROUTE_KEYS as readonly string[]).includes(value);
}

export function compileModelDispatchRouteHeaderIntentV1(
  input: unknown,
): ModelDispatchRouteHeaderIntentResultV1 {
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
      providerEffect: 0 as const,
    }),
  });
}
