import type { ExactRef } from "../../kernel/identity.js";
import { classifySessionPersistenceV1 } from "../domain/session-persistence.js";
import { classifySessionStateV1 } from "../domain/session-state.js";

export type SessionDirectorySourceSessionV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ownerNamespaceDigest: `sha256:${string}`;
  readonly ref: ExactRef<"session">;
  readonly state: "active" | "archived" | "purging" | "purged";
  readonly persistence: "ephemeral" | "encrypted";
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}>;

export type SessionDirectorySourceObservationV1 = Readonly<{
  readonly session: SessionDirectorySourceSessionV1;
  readonly sessionValueDigest: `sha256:${string}`;
  readonly lastActivityAtMs: number;
  readonly operationCounts: Readonly<{
    readonly active: number;
    readonly terminal: number;
    readonly reconciliationRequired: number;
  }>;
  readonly operationAggregateDigest: `sha256:${string}`;
  readonly sourceGenerationDigest: `sha256:${string}`;
}>;

export type SessionDirectorySourceGetRequestV1 = Readonly<{
  readonly sessionRef: ExactRef<"session">;
}>;

export type SessionDirectorySourceGetRequestResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectorySourceGetRequestV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "SESSION_INVALID" }>;

export type SessionDirectorySourceObservationResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectorySourceObservationV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "SESSION_INVALID" }>;

export type SessionDirectorySourceBindErrorV1 =
  | "SESSION_INVALID"
  | "RUNTIME_OPTIONS_INVALID"
  | "STORAGE_CORRUPT";

export type SessionDirectorySourceGetResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectorySourceObservationV1 | null;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: SessionDirectorySourceBindErrorV1;
    }>;

export type SessionDirectorySourcePortV1 = Readonly<{
  readonly get: (input: unknown) => Promise<SessionDirectorySourceGetResultV1>;
}>;

export type SessionDirectorySourceBindResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectorySourcePortV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "RUNTIME_OPTIONS_INVALID";
    }>;

const REQUEST_KEYS = Object.freeze(["sessionRef"] as const);
const OBSERVATION_KEYS = Object.freeze([
  "session",
  "sessionValueDigest",
  "lastActivityAtMs",
  "operationCounts",
  "operationAggregateDigest",
  "sourceGenerationDigest",
] as const);
const SESSION_KEYS = Object.freeze([
  "schemaVersion",
  "ownerNamespaceDigest",
  "ref",
  "state",
  "persistence",
  "createdAtMs",
  "updatedAtMs",
] as const);
const COUNT_KEYS = Object.freeze(["active", "terminal", "reconciliationRequired"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FACTORY_KEYS = Object.freeze(["schemaVersion", "get"] as const);
const FORBIDDEN = Object.freeze([
  "title",
  "cursor",
  "token",
  "list",
  "Date",
  "owner",
  "keyScopeRef",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const TEXT_ENCODER = new TextEncoder();
const MAX_SAFE = 9007199254740991;

function failRequest(): SessionDirectorySourceGetRequestResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SESSION_INVALID" as const,
  });
}

function failObservation(): SessionDirectorySourceObservationResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SESSION_INVALID" as const,
  });
}

function failBind(): SessionDirectorySourceBindResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RUNTIME_OPTIONS_INVALID" as const,
  });
}

function failGet(
  code: SessionDirectorySourceBindErrorV1,
): SessionDirectorySourceGetResultV1 {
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

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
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

function readCounts(
  value: unknown,
): SessionDirectorySourceObservationV1["operationCounts"] | undefined {
  const root = readClosed(value, COUNT_KEYS, []);
  if (!root) return undefined;
  const active = root.get("active");
  const terminal = root.get("terminal");
  const reconciliationRequired = root.get("reconciliationRequired");
  if (
    !isInt(active, 0, MAX_SAFE) ||
    !isInt(terminal, 0, MAX_SAFE) ||
    !isInt(reconciliationRequired, 0, MAX_SAFE)
  ) {
    return undefined;
  }
  return Object.freeze({ active, terminal, reconciliationRequired });
}

function readSession(value: unknown): SessionDirectorySourceSessionV1 | undefined {
  const root = readClosed(value, SESSION_KEYS);
  if (!root) return undefined;
  if (root.get("schemaVersion") !== 1) return undefined;
  const ownerNamespaceDigest = root.get("ownerNamespaceDigest");
  const ref = readSessionRef(root.get("ref"));
  const state = classifySessionStateV1({ state: root.get("state") });
  const persistence = classifySessionPersistenceV1({
    persistence: root.get("persistence"),
  });
  const createdAtMs = root.get("createdAtMs");
  const updatedAtMs = root.get("updatedAtMs");
  if (
    !isDigest(ownerNamespaceDigest) ||
    !ref ||
    state.status !== "ok" ||
    persistence.status !== "ok" ||
    !isInt(createdAtMs, 0, MAX_SAFE) ||
    !isInt(updatedAtMs, 0, MAX_SAFE)
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    ownerNamespaceDigest,
    ref,
    state: state.value.state,
    persistence: persistence.value.persistence,
    createdAtMs,
    updatedAtMs,
  });
}

export function compileSessionDirectorySourceGetRequestV1(
  input: unknown,
): SessionDirectorySourceGetRequestResultV1 {
  try {
    const root = readClosed(input, REQUEST_KEYS);
    if (!root) return failRequest();
    const sessionRef = readSessionRef(root.get("sessionRef"));
    if (!sessionRef) return failRequest();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ sessionRef }),
    });
  } catch {
    return failRequest();
  }
}

export function compileSessionDirectorySourceObservationV1(
  input: unknown,
): SessionDirectorySourceObservationResultV1 {
  try {
    const root = readClosed(input, OBSERVATION_KEYS);
    if (!root) return failObservation();
    const session = readSession(root.get("session"));
    const sessionValueDigest = root.get("sessionValueDigest");
    const lastActivityAtMs = root.get("lastActivityAtMs");
    const operationCounts = readCounts(root.get("operationCounts"));
    const operationAggregateDigest = root.get("operationAggregateDigest");
    const sourceGenerationDigest = root.get("sourceGenerationDigest");
    if (
      !session ||
      !isDigest(sessionValueDigest) ||
      !isInt(lastActivityAtMs, 0, MAX_SAFE) ||
      !operationCounts ||
      !isDigest(operationAggregateDigest) ||
      !isDigest(sourceGenerationDigest)
    ) {
      return failObservation();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        session,
        sessionValueDigest,
        lastActivityAtMs,
        operationCounts,
        operationAggregateDigest,
        sourceGenerationDigest,
      }),
    });
  } catch {
    return failObservation();
  }
}

export function bindSessionDirectorySourcePortV1(
  input: unknown,
): SessionDirectorySourceBindResultV1 {
  try {
    const root = readClosed(input, FACTORY_KEYS);
    if (!root) return failBind();
    if (root.get("schemaVersion") !== 1) return failBind();
    const getMethod = root.get("get");
    if (typeof getMethod !== "function") return failBind();
    const captured = Function.prototype.bind.call(getMethod, input) as (
      request: SessionDirectorySourceGetRequestV1,
    ) => unknown;
    const get = async (raw: unknown): Promise<SessionDirectorySourceGetResultV1> => {
      const request = compileSessionDirectorySourceGetRequestV1(raw);
      if (request.status !== "ok") return failGet(request.code);
      let planted: unknown;
      try {
        planted = await captured(
          Object.freeze({ sessionRef: request.value.sessionRef }),
        );
      } catch {
        return failGet("STORAGE_CORRUPT");
      }
      if (planted === null || planted === undefined) {
        return Object.freeze({
          status: "ok" as const,
          value: null,
        });
      }
      const observation = compileSessionDirectorySourceObservationV1(planted);
      if (observation.status !== "ok") return failGet("STORAGE_CORRUPT");
      return Object.freeze({
        status: "ok" as const,
        value: observation.value,
      });
    };
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ get }),
    });
  } catch {
    return failBind();
  }
}
