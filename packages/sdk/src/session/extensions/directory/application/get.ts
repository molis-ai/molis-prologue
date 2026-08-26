import type { ExactRef } from "../../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../../kernel/identity.js";
import { decodeExactRefV1 } from "../../../../kernel/core/index.js";
import type { SessionDirectoryEntryValueV1 } from "../domain/entry.js";
import {
  bindSessionDirectorySourcePortV1,
  compileSessionDirectorySourceObservationV1,
  type SessionDirectorySourceGetResultV1,
} from "../ports/source.js";

export type SessionDirectorySourceEntryResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryEntryValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "SESSION_INVALID" | "SESSION_NOT_FOUND";
    }>;

const sessionDirectorySourceEntryRootKeys = Object.freeze(["schemaVersion", "ref", "observation"] as const);
const sessionDirectorySourceEntryForbidden = Object.freeze(["title", "cursor", "Date"] as const);

function sessionDirectorySourceEntryFail(
  code: "SESSION_INVALID" | "SESSION_NOT_FOUND",
): SessionDirectorySourceEntryResultV1 {
  return Object.freeze({
    status: "error" as const,
    code,
  });
}

function sessionDirectorySourceEntryIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionDirectorySourceEntryReadClosed(
  input: unknown,
  required: readonly string[],
  forbidden: readonly string[] = sessionDirectorySourceEntryForbidden,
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
        !sessionDirectorySourceEntryIsDataDescriptor(descriptor) ||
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




function sessionDirectorySourceEntrySameRef(left: ExactRef<"session">, right: ExactRef<"session">): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

export function compileSessionDirectorySourceEntryV1(
  input: unknown,
): SessionDirectorySourceEntryResultV1 {
  try {
    const root = sessionDirectorySourceEntryReadClosed(input, sessionDirectorySourceEntryRootKeys);
    if (!root) return sessionDirectorySourceEntryFail("SESSION_INVALID");
    if (root.get("schemaVersion") !== 1) return sessionDirectorySourceEntryFail("SESSION_INVALID");
    const observation = compileSessionDirectorySourceObservationV1(root.get("observation"));
    if (observation.status !== "ok") return sessionDirectorySourceEntryFail("SESSION_INVALID");
    const ref = decodeExactRefV1(root.get("ref"), "session");
    if (ref.status !== "ok") return sessionDirectorySourceEntryFail("SESSION_INVALID");
    const session = observation.value.session;
    if (session.state === "purged" || !sessionDirectorySourceEntrySameRef(ref.value, session.ref)) {
      return sessionDirectorySourceEntryFail("SESSION_NOT_FOUND");
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ref: session.ref,
        state: session.state,
        persistence: session.persistence,
        tags: Object.freeze([]) as readonly [],
        favorite: false as const,
        createdAtMs: session.createdAtMs,
        updatedAtMs: session.updatedAtMs,
        lastActivityAtMs: observation.value.lastActivityAtMs,
        operationCounts: observation.value.operationCounts,
      }),
    });
  } catch {
    return sessionDirectorySourceEntryFail("SESSION_INVALID");
  }
}

export type SessionDirectoryGetErrorV1 =
  | "SESSION_INVALID"
  | "SESSION_NOT_FOUND"
  | "RUNTIME_OPTIONS_INVALID"
  | "STORAGE_CORRUPT";

export type SessionDirectoryGetResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryEntryValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: SessionDirectoryGetErrorV1;
    }>;

export type SessionDirectoryGetApiV1 = Readonly<{
  readonly getDirectoryEntry: (input: unknown) => Promise<SessionDirectoryGetResultV1>;
}>;

export type SessionDirectoryGetBindResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryGetApiV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "RUNTIME_OPTIONS_INVALID";
    }>;

const sessionDirectoryGetRootKeys = Object.freeze(["schemaVersion", "source"] as const);
const sessionDirectoryGetSourceKeys = Object.freeze(["get"] as const);
const sessionDirectoryGetGetKeys = Object.freeze(["ref"] as const);
const sessionDirectoryGetForbidden = Object.freeze(["list", "sessions", "title", "Date", "cursor", "token"] as const);
const sessionDirectoryGetPortError = Object.freeze([
  "SESSION_INVALID",
  "RUNTIME_OPTIONS_INVALID",
  "STORAGE_CORRUPT",
] as const);

function sessionDirectoryGetFailBind(): SessionDirectoryGetBindResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RUNTIME_OPTIONS_INVALID" as const,
  });
}

function sessionDirectoryGetFailGet(code: SessionDirectoryGetErrorV1): SessionDirectoryGetResultV1 {
  return Object.freeze({
    status: "error" as const,
    code,
  });
}

function sessionDirectoryGetIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionDirectoryGetReadClosed(
  input: unknown,
  required: readonly string[],
  forbidden: readonly string[] = sessionDirectoryGetForbidden,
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
        !sessionDirectoryGetIsDataDescriptor(descriptor) ||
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

function sessionDirectoryGetIsPortError(
  code: unknown,
): code is (typeof sessionDirectoryGetPortError)[number] {
  return (
    typeof code === "string" && (sessionDirectoryGetPortError as readonly string[]).includes(code)
  );
}

function sessionDirectoryGetReadPortResult(value: unknown): SessionDirectorySourceGetResultV1 | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
    const statusDescriptor = Object.getOwnPropertyDescriptor(value, "status");
    if (
      statusDescriptor === undefined ||
      !sessionDirectoryGetIsDataDescriptor(statusDescriptor) ||
      statusDescriptor.enumerable !== true
    ) {
      return undefined;
    }
    if (statusDescriptor.value === "error") {
      const codeDescriptor = Object.getOwnPropertyDescriptor(value, "code");
      if (
        codeDescriptor === undefined ||
        !sessionDirectoryGetIsDataDescriptor(codeDescriptor) ||
        !sessionDirectoryGetIsPortError(codeDescriptor.value)
      ) {
        return undefined;
      }
      return Object.freeze({
        status: "error" as const,
        code: codeDescriptor.value,
      });
    }
    if (statusDescriptor.value !== "ok") return undefined;
    const valueDescriptor = Object.getOwnPropertyDescriptor(value, "value");
    if (valueDescriptor === undefined || !sessionDirectoryGetIsDataDescriptor(valueDescriptor)) {
      return undefined;
    }
    return Object.freeze({
      status: "ok" as const,
      value: valueDescriptor.value,
    }) as SessionDirectorySourceGetResultV1;
  } catch {
    return undefined;
  }
}

export function bindSessionDirectoryGetV1(
  input: unknown,
): SessionDirectoryGetBindResultV1 {
  try {
    const root = sessionDirectoryGetReadClosed(input, sessionDirectoryGetRootKeys);
    if (!root) return sessionDirectoryGetFailBind();
    if (root.get("schemaVersion") !== 1) return sessionDirectoryGetFailBind();
    const source = sessionDirectoryGetReadClosed(root.get("source"), sessionDirectoryGetSourceKeys);
    if (!source) return sessionDirectoryGetFailBind();
    const getMethod = source.get("get");
    if (typeof getMethod !== "function") return sessionDirectoryGetFailBind();
    const sourceObject = root.get("source");
    const capturedGet = Function.prototype.bind.call(getMethod, sourceObject) as (
      request: unknown,
    ) => unknown;
    const getDirectoryEntry = async (
      raw: unknown,
    ): Promise<SessionDirectoryGetResultV1> => {
      const request = sessionDirectoryGetReadClosed(raw, sessionDirectoryGetGetKeys);
      if (!request) return sessionDirectoryGetFailGet("SESSION_INVALID");
      const ref = request.get("ref");
      let portRaw: unknown;
      try {
        portRaw = await capturedGet(Object.freeze({ sessionRef: ref }));
      } catch {
        return sessionDirectoryGetFailGet("STORAGE_CORRUPT");
      }
      const portResult = sessionDirectoryGetReadPortResult(portRaw);
      if (!portResult) return sessionDirectoryGetFailGet("STORAGE_CORRUPT");
      if (portResult.status === "error") return sessionDirectoryGetFailGet(portResult.code);
      if (portResult.value === null) return sessionDirectoryGetFailGet("SESSION_NOT_FOUND");
      return compileSessionDirectorySourceEntryV1({
        schemaVersion: 1,
        ref,
        observation: portResult.value,
      });
    };
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ getDirectoryEntry }),
    });
  } catch {
    return sessionDirectoryGetFailBind();
  }
}

export type SessionDirectoryOwnerBoundGetApiV1 = Readonly<{
  readonly getDirectoryEntry: SessionDirectoryGetApiV1["getDirectoryEntry"];
}>;

export type SessionDirectoryOwnerBoundGetBindResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryOwnerBoundGetApiV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "RUNTIME_OPTIONS_INVALID";
    }>;

const sessionDirectoryOwnerBoundGetRootKeys = Object.freeze([
  "schemaVersion",
  "runtimeIdentity",
  "source",
] as const);
const sessionDirectoryOwnerBoundGetIdentityKeys = Object.freeze([
  "app",
  "ownerSubjectId",
  "runtimeInstanceId",
  "namespaceDigest",
] as const);
const sessionDirectoryOwnerBoundGetAppKeys = Object.freeze([
  "appId",
  "appVersion",
  "dataCompatibilityVersion",
] as const);
const sessionDirectoryOwnerBoundGetSourceKeys = Object.freeze(["get"] as const);
const sessionDirectoryOwnerBoundGetForbidden = Object.freeze([
  "list",
  "sessions",
  "title",
  "Date",
  "cursor",
  "token",
] as const);
const sessionDirectoryOwnerBoundGetOwnerMiss = Object.freeze({
  status: "ok" as const,
  value: null,
});

function sessionDirectoryOwnerBoundGetFailBind(): SessionDirectoryOwnerBoundGetBindResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RUNTIME_OPTIONS_INVALID" as const,
  });
}

function sessionDirectoryOwnerBoundGetIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionDirectoryOwnerBoundGetReadClosed(
  input: unknown,
  required: readonly string[],
  forbidden: readonly string[] = sessionDirectoryOwnerBoundGetForbidden,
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
        !sessionDirectoryOwnerBoundGetIsDataDescriptor(descriptor) ||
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

function sessionDirectoryOwnerBoundGetReadCapturedDigest(identityInput: unknown): string | undefined {
  const identity = sessionDirectoryOwnerBoundGetReadClosed(identityInput, sessionDirectoryOwnerBoundGetIdentityKeys);
  if (!identity) return undefined;
  const app = sessionDirectoryOwnerBoundGetReadClosed(identity.get("app"), sessionDirectoryOwnerBoundGetAppKeys);
  if (!app) return undefined;
  const appId = app.get("appId");
  const appVersion = app.get("appVersion");
  const dataCompatibilityVersion = app.get("dataCompatibilityVersion");
  const ownerSubjectId = identity.get("ownerSubjectId");
  const runtimeInstanceId = identity.get("runtimeInstanceId");
  const namespaceDigest = identity.get("namespaceDigest");
  if (
    typeof appId !== "string" ||
    typeof appVersion !== "string" ||
    typeof dataCompatibilityVersion !== "number" ||
    typeof ownerSubjectId !== "string" ||
    typeof runtimeInstanceId !== "string" ||
    typeof namespaceDigest !== "string"
  ) {
    return undefined;
  }
  try {
    const derived = deriveOwnerNamespaceDigest({ appId, ownerSubjectId });
    return derived === namespaceDigest ? derived : undefined;
  } catch {
    return undefined;
  }
}

function sessionDirectoryOwnerBoundGetReadOkObservation(value: unknown): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
    const statusDescriptor = Object.getOwnPropertyDescriptor(value, "status");
    if (
      statusDescriptor === undefined ||
      !sessionDirectoryOwnerBoundGetIsDataDescriptor(statusDescriptor) ||
      statusDescriptor.enumerable !== true ||
      statusDescriptor.value !== "ok"
    ) {
      return undefined;
    }
    const valueDescriptor = Object.getOwnPropertyDescriptor(value, "value");
    if (valueDescriptor === undefined || !sessionDirectoryOwnerBoundGetIsDataDescriptor(valueDescriptor)) {
      return undefined;
    }
    if (valueDescriptor.value === null) return undefined;
    return valueDescriptor.value;
  } catch {
    return undefined;
  }
}

function sessionDirectoryOwnerBoundGetReadObservedDigest(observation: unknown): unknown {
  if (
    typeof observation !== "object" ||
    observation === null ||
    Array.isArray(observation)
  ) {
    return undefined;
  }
  try {
    const sessionDescriptor = Object.getOwnPropertyDescriptor(
      observation,
      "session",
    );
    if (
      sessionDescriptor === undefined ||
      !sessionDirectoryOwnerBoundGetIsDataDescriptor(sessionDescriptor)
    ) {
      return undefined;
    }
    const session = sessionDescriptor.value;
    if (typeof session !== "object" || session === null || Array.isArray(session)) {
      return undefined;
    }
    const digestDescriptor = Object.getOwnPropertyDescriptor(
      session,
      "ownerNamespaceDigest",
    );
    if (
      digestDescriptor === undefined ||
      !sessionDirectoryOwnerBoundGetIsDataDescriptor(digestDescriptor)
    ) {
      return undefined;
    }
    return digestDescriptor.value;
  } catch {
    return undefined;
  }
}

export function bindSessionDirectoryOwnerBoundGetV1(
  input: unknown,
): SessionDirectoryOwnerBoundGetBindResultV1 {
  try {
    const root = sessionDirectoryOwnerBoundGetReadClosed(input, sessionDirectoryOwnerBoundGetRootKeys);
    if (!root) return sessionDirectoryOwnerBoundGetFailBind();
    if (root.get("schemaVersion") !== 1) return sessionDirectoryOwnerBoundGetFailBind();
    const capturedDigest = sessionDirectoryOwnerBoundGetReadCapturedDigest(root.get("runtimeIdentity"));
    if (capturedDigest === undefined) return sessionDirectoryOwnerBoundGetFailBind();
    const source = sessionDirectoryOwnerBoundGetReadClosed(root.get("source"), sessionDirectoryOwnerBoundGetSourceKeys);
    if (!source) return sessionDirectoryOwnerBoundGetFailBind();
    const getMethod = source.get("get");
    if (typeof getMethod !== "function") return sessionDirectoryOwnerBoundGetFailBind();
    const sourceObject = root.get("source");
    const capturedGet = Function.prototype.bind.call(getMethod, sourceObject) as (
      request: unknown,
    ) => unknown;
    const wrappedGet = async (raw: unknown): Promise<unknown> => {
      const portRaw = await capturedGet(raw);
      const observation = sessionDirectoryOwnerBoundGetReadOkObservation(portRaw);
      if (observation === undefined) return portRaw;
      if (sessionDirectoryOwnerBoundGetReadObservedDigest(observation) !== capturedDigest) return sessionDirectoryOwnerBoundGetOwnerMiss;
      return portRaw;
    };
    const getBind = bindSessionDirectoryGetV1({
      schemaVersion: 1,
      source: { get: wrappedGet },
    });
    if (getBind.status !== "ok") return sessionDirectoryOwnerBoundGetFailBind();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        getDirectoryEntry: getBind.value.getDirectoryEntry,
      }),
    });
  } catch {
    return sessionDirectoryOwnerBoundGetFailBind();
  }
}
