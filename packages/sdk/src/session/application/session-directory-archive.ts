import type { ExactRef } from "../../kernel/identity.js";

export type SessionDirectoryArchiveErrorV1 =
  | "SESSION_INVALID"
  | "RUNTIME_OPTIONS_INVALID"
  | "INVALID_TRANSITION"
  | "REVISION_CONFLICT"
  | "IDEMPOTENCY_CONFLICT";

export type SessionDirectoryArchiveInputV1 = Readonly<{
  readonly ref: ExactRef<"session">;
  readonly expectedRevision: number;
  readonly targetState: "active" | "archived";
  readonly idempotencyKey: string;
}>;

export type SessionDirectoryArchiveResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: object;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: SessionDirectoryArchiveErrorV1;
    }>;

export type SessionDirectoryArchiveApiV1 = Readonly<{
  readonly setArchiveState: (input: unknown) => Promise<SessionDirectoryArchiveResultV1>;
}>;

export type SessionDirectoryArchiveBindResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryArchiveApiV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "RUNTIME_OPTIONS_INVALID";
    }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "sessions"] as const);
const SESSIONS_KEYS = Object.freeze(["setArchiveState"] as const);
const INPUT_KEYS = Object.freeze([
  "ref",
  "expectedRevision",
  "targetState",
  "idempotencyKey",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze(["get", "list", "source", "title", "Date", "cursor"] as const);
const SERVICE_ERROR = Object.freeze([
  "SESSION_INVALID",
  "INVALID_TRANSITION",
  "REVISION_CONFLICT",
  "IDEMPOTENCY_CONFLICT",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();

function failBind(): SessionDirectoryArchiveBindResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RUNTIME_OPTIONS_INVALID" as const,
  });
}

function failCall(code: SessionDirectoryArchiveErrorV1): SessionDirectoryArchiveResultV1 {
  return Object.freeze({
    status: "error" as const,
    code,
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
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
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

function isInt(value: unknown, minimum: number, maximum: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= minimum &&
    value <= maximum
  );
}

function isSessionId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    ID_PATTERN.test(value) &&
    TEXT_ENCODER.encode(value).byteLength >= 1 &&
    TEXT_ENCODER.encode(value).byteLength <= 256
  );
}

function readSessionRef(value: unknown): ExactRef<"session"> | undefined {
  const root = readClosed(value, REF_KEYS, []);
  if (!root) return undefined;
  const kind = root.get("kind");
  const id = root.get("id");
  const revision = root.get("revision");
  if (kind !== "session" || !isSessionId(id) || !isInt(revision, 1, 2147483647)) {
    return undefined;
  }
  return Object.freeze({ kind: "session" as const, id, revision });
}

function isServiceError(code: unknown): code is (typeof SERVICE_ERROR)[number] {
  return typeof code === "string" && (SERVICE_ERROR as readonly string[]).includes(code);
}

function readServiceError(value: unknown): SessionDirectoryArchiveErrorV1 | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
    const status = Object.getOwnPropertyDescriptor(value, "status");
    const code = Object.getOwnPropertyDescriptor(value, "code");
    if (
      status === undefined ||
      code === undefined ||
      !isDataDescriptor(status) ||
      !isDataDescriptor(code) ||
      status.value !== "error" ||
      !isServiceError(code.value)
    ) {
      return undefined;
    }
    return code.value;
  } catch {
    return undefined;
  }
}

function freezeCopy(value: object): object {
  const copy: Record<string, unknown> = {};
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string") continue;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (
      descriptor === undefined ||
      !isDataDescriptor(descriptor) ||
      descriptor.enumerable !== true
    ) {
      continue;
    }
    copy[key] = descriptor.value;
  }
  return Object.freeze(copy);
}

export function bindSessionDirectoryArchiveV1(
  input: unknown,
): SessionDirectoryArchiveBindResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return failBind();
    if (root.get("schemaVersion") !== 1) return failBind();
    const sessions = readClosed(root.get("sessions"), SESSIONS_KEYS);
    if (!sessions) return failBind();
    const method = sessions.get("setArchiveState");
    if (typeof method !== "function") return failBind();
    const sessionsObject = root.get("sessions");
    const captured = Function.prototype.bind.call(method, sessionsObject) as (
      request: SessionDirectoryArchiveInputV1,
    ) => unknown;
    const setArchiveState = async (
      raw: unknown,
    ): Promise<SessionDirectoryArchiveResultV1> => {
      const request = readClosed(raw, INPUT_KEYS);
      if (!request) return failCall("SESSION_INVALID");
      const ref = readSessionRef(request.get("ref"));
      const expectedRevision = request.get("expectedRevision");
      const targetState = request.get("targetState");
      const idempotencyKey = request.get("idempotencyKey");
      if (
        !ref ||
        !isInt(expectedRevision, 1, 2147483647) ||
        (targetState !== "active" && targetState !== "archived") ||
        typeof idempotencyKey !== "string"
      ) {
        return failCall("SESSION_INVALID");
      }
      const snapshot = Object.freeze({
        ref,
        expectedRevision,
        targetState,
        idempotencyKey,
      });
      let rawResult: unknown;
      try {
        rawResult = await captured(snapshot);
      } catch {
        return failCall("SESSION_INVALID");
      }
      const serviceError = readServiceError(rawResult);
      if (serviceError !== undefined) return failCall(serviceError);
      if (typeof rawResult !== "object" || rawResult === null || Array.isArray(rawResult)) {
        return failCall("SESSION_INVALID");
      }
      return Object.freeze({
        status: "ok" as const,
        value: freezeCopy(rawResult),
      });
    };
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ setArchiveState }),
    });
  } catch {
    return failBind();
  }
}
