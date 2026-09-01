import type { ExactRef } from "../../../../kernel/identity.js";
import { decodeExactRefV1 } from "../../../../kernel/core/index.js";
import {
  classifySessionPersistenceV1,
  classifySessionStateV1,
} from "../../../core/index.js";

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

const sessionDirectorySourceRequestKeys = Object.freeze(["sessionRef"] as const);
const sessionDirectorySourceObservationKeys = Object.freeze([
  "session",
  "sessionValueDigest",
  "lastActivityAtMs",
  "operationCounts",
  "operationAggregateDigest",
  "sourceGenerationDigest",
] as const);
const sessionDirectorySourceSessionKeys = Object.freeze([
  "schemaVersion",
  "ownerNamespaceDigest",
  "ref",
  "state",
  "persistence",
  "createdAtMs",
  "updatedAtMs",
] as const);
const sessionDirectorySourceCountKeys = Object.freeze(["active", "terminal", "reconciliationRequired"] as const);
const sessionDirectorySourceFactoryKeys = Object.freeze(["schemaVersion", "get"] as const);
const sessionDirectorySourceForbidden = Object.freeze([
  "title",
  "cursor",
  "token",
  "list",
  "Date",
  "owner",
  "keyScopeRef",
] as const);
const sessionDirectorySourceDigestPattern = /^sha256:[a-f0-9]{64}$/;
const sessionDirectorySourceMaxSafe = 9007199254740991;

function sessionDirectorySourceFailRequest(): SessionDirectorySourceGetRequestResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SESSION_INVALID" as const,
  });
}

function sessionDirectorySourceFailObservation(): SessionDirectorySourceObservationResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SESSION_INVALID" as const,
  });
}

function sessionDirectorySourceFailBind(): SessionDirectorySourceBindResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RUNTIME_OPTIONS_INVALID" as const,
  });
}

function sessionDirectorySourceFailGet(
  code: SessionDirectorySourceBindErrorV1,
): SessionDirectorySourceGetResultV1 {
  return Object.freeze({
    status: "error" as const,
    code,
  });
}

function sessionDirectorySourceIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionDirectorySourceReadClosed(
  input: unknown,
  required: readonly string[],
  forbidden: readonly string[] = sessionDirectorySourceForbidden,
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
        !sessionDirectorySourceIsDataDescriptor(descriptor) ||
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

function sessionDirectorySourceIsInt(value: unknown, minimum: number, maximum: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= minimum &&
    value <= maximum
  );
}

function sessionDirectorySourceIsDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && sessionDirectorySourceDigestPattern.test(value);
}



function sessionDirectorySourceReadCounts(
  value: unknown,
): SessionDirectorySourceObservationV1["operationCounts"] | undefined {
  const root = sessionDirectorySourceReadClosed(value, sessionDirectorySourceCountKeys, []);
  if (!root) return undefined;
  const active = root.get("active");
  const terminal = root.get("terminal");
  const reconciliationRequired = root.get("reconciliationRequired");
  if (
    !sessionDirectorySourceIsInt(active, 0, sessionDirectorySourceMaxSafe) ||
    !sessionDirectorySourceIsInt(terminal, 0, sessionDirectorySourceMaxSafe) ||
    !sessionDirectorySourceIsInt(reconciliationRequired, 0, sessionDirectorySourceMaxSafe)
  ) {
    return undefined;
  }
  return Object.freeze({ active, terminal, reconciliationRequired });
}

function sessionDirectorySourceReadSession(value: unknown): SessionDirectorySourceSessionV1 | undefined {
  const root = sessionDirectorySourceReadClosed(value, sessionDirectorySourceSessionKeys);
  if (!root) return undefined;
  if (root.get("schemaVersion") !== 1) return undefined;
  const ownerNamespaceDigest = root.get("ownerNamespaceDigest");
  const ref = decodeExactRefV1(root.get("ref"), "session");
  const state = classifySessionStateV1({ state: root.get("state") });
  const persistence = classifySessionPersistenceV1({
    persistence: root.get("persistence"),
  });
  const createdAtMs = root.get("createdAtMs");
  const updatedAtMs = root.get("updatedAtMs");
  if (
    !sessionDirectorySourceIsDigest(ownerNamespaceDigest) ||
    ref.status !== "ok" ||
    state.status !== "ok" ||
    persistence.status !== "ok" ||
    !sessionDirectorySourceIsInt(createdAtMs, 0, sessionDirectorySourceMaxSafe) ||
    !sessionDirectorySourceIsInt(updatedAtMs, 0, sessionDirectorySourceMaxSafe)
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    ownerNamespaceDigest,
    ref: ref.value,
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
    const root = sessionDirectorySourceReadClosed(input, sessionDirectorySourceRequestKeys);
    if (!root) return sessionDirectorySourceFailRequest();
    const sessionRef = decodeExactRefV1(root.get("sessionRef"), "session");
    if (sessionRef.status !== "ok") return sessionDirectorySourceFailRequest();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ sessionRef: sessionRef.value }),
    });
  } catch {
    return sessionDirectorySourceFailRequest();
  }
}

export function compileSessionDirectorySourceObservationV1(
  input: unknown,
): SessionDirectorySourceObservationResultV1 {
  try {
    const root = sessionDirectorySourceReadClosed(input, sessionDirectorySourceObservationKeys);
    if (!root) return sessionDirectorySourceFailObservation();
    const session = sessionDirectorySourceReadSession(root.get("session"));
    const sessionValueDigest = root.get("sessionValueDigest");
    const lastActivityAtMs = root.get("lastActivityAtMs");
    const operationCounts = sessionDirectorySourceReadCounts(root.get("operationCounts"));
    const operationAggregateDigest = root.get("operationAggregateDigest");
    const sourceGenerationDigest = root.get("sourceGenerationDigest");
    if (
      !session ||
      !sessionDirectorySourceIsDigest(sessionValueDigest) ||
      !sessionDirectorySourceIsInt(lastActivityAtMs, 0, sessionDirectorySourceMaxSafe) ||
      !operationCounts ||
      !sessionDirectorySourceIsDigest(operationAggregateDigest) ||
      !sessionDirectorySourceIsDigest(sourceGenerationDigest)
    ) {
      return sessionDirectorySourceFailObservation();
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
    return sessionDirectorySourceFailObservation();
  }
}

export function bindSessionDirectorySourcePortV1(
  input: unknown,
): SessionDirectorySourceBindResultV1 {
  try {
    const root = sessionDirectorySourceReadClosed(input, sessionDirectorySourceFactoryKeys);
    if (!root) return sessionDirectorySourceFailBind();
    if (root.get("schemaVersion") !== 1) return sessionDirectorySourceFailBind();
    const getMethod = root.get("get");
    if (typeof getMethod !== "function") return sessionDirectorySourceFailBind();
    const captured = Function.prototype.bind.call(getMethod, input) as (
      request: SessionDirectorySourceGetRequestV1,
    ) => unknown;
    const get = async (raw: unknown): Promise<SessionDirectorySourceGetResultV1> => {
      const request = compileSessionDirectorySourceGetRequestV1(raw);
      if (request.status !== "ok") return sessionDirectorySourceFailGet(request.code);
      let planted: unknown;
      try {
        planted = await captured(
          Object.freeze({ sessionRef: request.value.sessionRef }),
        );
      } catch {
        return sessionDirectorySourceFailGet("STORAGE_CORRUPT");
      }
      if (planted === null || planted === undefined) {
        return Object.freeze({
          status: "ok" as const,
          value: null,
        });
      }
      const observation = compileSessionDirectorySourceObservationV1(planted);
      if (observation.status !== "ok") return sessionDirectorySourceFailGet("STORAGE_CORRUPT");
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
    return sessionDirectorySourceFailBind();
  }
}
