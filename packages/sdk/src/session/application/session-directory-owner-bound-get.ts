import { deriveOwnerNamespaceDigest } from "../../kernel/identity.js";
import {
  bindSessionDirectoryGetV1,
  type SessionDirectoryGetApiV1,
} from "./session-directory-get.js";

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

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "runtimeIdentity",
  "source",
] as const);
const IDENTITY_KEYS = Object.freeze([
  "app",
  "ownerSubjectId",
  "runtimeInstanceId",
  "namespaceDigest",
] as const);
const APP_KEYS = Object.freeze([
  "appId",
  "appVersion",
  "dataCompatibilityVersion",
] as const);
const SOURCE_KEYS = Object.freeze(["get"] as const);
const FORBIDDEN = Object.freeze([
  "list",
  "sessions",
  "title",
  "Date",
  "cursor",
  "token",
] as const);
const OWNER_MISS = Object.freeze({
  status: "ok" as const,
  value: null,
});

function failBind(): SessionDirectoryOwnerBoundGetBindResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RUNTIME_OPTIONS_INVALID" as const,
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

function readCapturedDigest(identityInput: unknown): string | undefined {
  const identity = readClosed(identityInput, IDENTITY_KEYS);
  if (!identity) return undefined;
  const app = readClosed(identity.get("app"), APP_KEYS);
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

function readOkObservation(value: unknown): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
    const statusDescriptor = Object.getOwnPropertyDescriptor(value, "status");
    if (
      statusDescriptor === undefined ||
      !isDataDescriptor(statusDescriptor) ||
      statusDescriptor.enumerable !== true ||
      statusDescriptor.value !== "ok"
    ) {
      return undefined;
    }
    const valueDescriptor = Object.getOwnPropertyDescriptor(value, "value");
    if (valueDescriptor === undefined || !isDataDescriptor(valueDescriptor)) {
      return undefined;
    }
    if (valueDescriptor.value === null) return undefined;
    return valueDescriptor.value;
  } catch {
    return undefined;
  }
}

function readObservedDigest(observation: unknown): unknown {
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
      !isDataDescriptor(sessionDescriptor)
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
      !isDataDescriptor(digestDescriptor)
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
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return failBind();
    if (root.get("schemaVersion") !== 1) return failBind();
    const capturedDigest = readCapturedDigest(root.get("runtimeIdentity"));
    if (capturedDigest === undefined) return failBind();
    const source = readClosed(root.get("source"), SOURCE_KEYS);
    if (!source) return failBind();
    const getMethod = source.get("get");
    if (typeof getMethod !== "function") return failBind();
    const sourceObject = root.get("source");
    const capturedGet = Function.prototype.bind.call(getMethod, sourceObject) as (
      request: unknown,
    ) => unknown;
    const wrappedGet = async (raw: unknown): Promise<unknown> => {
      const portRaw = await capturedGet(raw);
      const observation = readOkObservation(portRaw);
      if (observation === undefined) return portRaw;
      if (readObservedDigest(observation) !== capturedDigest) return OWNER_MISS;
      return portRaw;
    };
    const getBind = bindSessionDirectoryGetV1({
      schemaVersion: 1,
      source: { get: wrappedGet },
    });
    if (getBind.status !== "ok") return failBind();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        getDirectoryEntry: getBind.value.getDirectoryEntry,
      }),
    });
  } catch {
    return failBind();
  }
}
