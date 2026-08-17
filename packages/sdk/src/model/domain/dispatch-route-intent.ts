export type ModelDispatchRouteKeyV1 =
  (typeof ROUTE_KEYS)[number];

export type ModelDispatchRouteIntentValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly phase: "prepare";
  readonly routeKey: ModelDispatchRouteKeyV1;
  readonly providerEffect: 0;
}>;

export type ModelDispatchRouteIntentResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ModelDispatchRouteIntentValueV1;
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
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function invalid(): ModelDispatchRouteIntentResultV1 {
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

function isRouteKey(value: unknown): value is ModelDispatchRouteKeyV1 {
  return typeof value === "string" && (ROUTE_KEYS as readonly string[]).includes(value);
}

export function compileModelDispatchRouteIntentV1(
  input: unknown,
): ModelDispatchRouteIntentResultV1 {
  const root = readClosed(input, ROOT_KEYS);
  if (!root) return invalid();
  if (root.get("schemaVersion") !== 1) return invalid();
  if (!isDigest(root.get("requestBodyDigest"))) return invalid();
  if (!isRouteKey(root.get("routeKey"))) return invalid();
  if (root.get("providerEffect") !== 0) return invalid();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      phase: "prepare" as const,
      routeKey: root.get("routeKey") as ModelDispatchRouteKeyV1,
      providerEffect: 0 as const,
    }),
  });
}
