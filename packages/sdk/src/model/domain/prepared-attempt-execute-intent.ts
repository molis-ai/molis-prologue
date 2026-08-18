export type PreparedAttemptExecuteIntentProfileV1 = Readonly<{
  readonly phase: "prepare";
  readonly routeKey: "openai.chat-completions.v1" | "anthropic.messages.v1";
  readonly method: "POST";
  readonly authScheme: "bearer" | "x-api-key";
  readonly headerName: "content-type";
  readonly headerValue: "application/json";
  readonly providerEffect: 0;
}>;

export type PreparedAttemptExecuteIntentValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly disposition: "existing_attempt";
  readonly newOperationCount: 0;
  readonly newAttemptCount: 0;
  readonly phase: "execute";
  readonly providerEffect: 0;
  readonly requestBodyDigest: `sha256:${string}`;
  readonly profile: PreparedAttemptExecuteIntentProfileV1;
}>;

export type PreparedAttemptExecuteIntentResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: PreparedAttemptExecuteIntentValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "MODEL_INPUT_INVALID";
    }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "requestBodyDigest",
  "profile",
] as const);
const PROFILE_KEYS = Object.freeze([
  "phase",
  "routeKey",
  "method",
  "authScheme",
  "headerName",
  "headerValue",
  "providerEffect",
] as const);
const FORBIDDEN = Object.freeze([
  "origin",
  "path",
  "url",
  "authorization",
  "profileRef",
  "execute",
  "dispatch",
  "fetch",
  "Date",
  "prepareOrReplay",
] as const);
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function invalid(): PreparedAttemptExecuteIntentResultV1 {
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

function isRouteKey(value: unknown): value is "openai.chat-completions.v1" | "anthropic.messages.v1" {
  return value === "openai.chat-completions.v1" || value === "anthropic.messages.v1";
}

function isAuthScheme(value: unknown): value is "bearer" | "x-api-key" {
  return value === "bearer" || value === "x-api-key";
}

export function compilePreparedAttemptExecuteIntentV1(
  input: unknown,
): PreparedAttemptExecuteIntentResultV1 {
  const root = readClosed(input, ROOT_KEYS);
  if (!root) return invalid();
  if (root.get("schemaVersion") !== 1) return invalid();
  const requestBodyDigest = root.get("requestBodyDigest");
  if (!isDigest(requestBodyDigest)) return invalid();
  const profile = readClosed(root.get("profile"), PROFILE_KEYS);
  if (!profile) return invalid();
  const routeKey = profile.get("routeKey");
  const authScheme = profile.get("authScheme");
  if (
    profile.get("phase") !== "prepare" ||
    !isRouteKey(routeKey) ||
    profile.get("method") !== "POST" ||
    !isAuthScheme(authScheme) ||
    profile.get("headerName") !== "content-type" ||
    profile.get("headerValue") !== "application/json" ||
    profile.get("providerEffect") !== 0
  ) {
    return invalid();
  }
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      disposition: "existing_attempt" as const,
      newOperationCount: 0 as const,
      newAttemptCount: 0 as const,
      phase: "execute" as const,
      providerEffect: 0 as const,
      requestBodyDigest,
      profile: Object.freeze({
        phase: "prepare" as const,
        routeKey,
        method: "POST" as const,
        authScheme,
        headerName: "content-type" as const,
        headerValue: "application/json" as const,
        providerEffect: 0 as const,
      }),
    }),
  });
}
