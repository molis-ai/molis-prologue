import type { ExactRef } from "../../../kernel/identity.js";
import { resolveExecutionProfileReceiptV1 } from "./resolve-execution-profile.js";
import { resolveExecutionProfileReceiptBindV1 } from "./resolve-execution-profile-bind.js";
import type { ExecutionProfileReceiptBindResultV1 } from "./resolve-execution-profile-bind.js";

const ROOT_KEYS = Object.freeze([
  "runtime",
  "character",
  "start",
  "parent",
  "host",
  "policy",
  "chosenLayer",
  "strategy",
  "resolveStrategies",
  "runtimeInstanceId",
  "runRef",
] as const);
const PROFILE_KEYS = Object.freeze([
  "runtime",
  "character",
  "start",
  "parent",
  "host",
  "policy",
  "chosenLayer",
  "strategy",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const LOCATOR_KEYS = Object.freeze(["ref", "refinementAvailable"] as const);
const FORBIDDEN = Object.freeze([
  "permissionSnapshot",
  "ownerFingerprint",
  "digest",
  "execute",
  "path",
  "owner",
  "callback",
  "grant",
  "profile",
  "latest",
  "current",
  "origin",
  "composition",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const INSTANCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();

function invalid(): ExecutionProfileReceiptBindResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "EXECUTION_PROFILE_INVALID" as const,
  });
}

function unavailable(): ExecutionProfileReceiptBindResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "REFINEMENT_STRATEGY_UNAVAILABLE" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function utf8Len(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isSafeRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= 2147483647
  );
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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
    return values;
  } catch {
    return undefined;
  }
}

function readRunRef(input: unknown): ExactRef<"agent-run"> | undefined {
  const values = readClosedOwn(input, REF_KEYS);
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (
    kind !== "agent-run" ||
    typeof id !== "string" ||
    utf8Len(id) < 1 ||
    utf8Len(id) > 256 ||
    !ID_PATTERN.test(id) ||
    !isSafeRevision(revision)
  ) {
    return undefined;
  }
  return Object.freeze({ kind: "agent-run" as const, id, revision });
}

function readLocatorRef(input: unknown): ExactRef<"strategy-resolution"> | undefined {
  const values = readClosedOwn(input, REF_KEYS);
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== "strategy-resolution" || typeof id !== "string" || revision !== 1) {
    return undefined;
  }
  if (!/^sr_[0-9a-f]{64}$/.test(id)) return undefined;
  return Object.freeze({
    kind: "strategy-resolution" as const,
    id,
    revision: 1,
  });
}

export function resolveExecutionProfileRegistryV1(
  input: unknown,
): ExecutionProfileReceiptBindResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || !root.has("runtime") || !root.has("chosenLayer")) return invalid();
    const profileInput: Record<string, unknown> = {};
    for (const key of PROFILE_KEYS) {
      if (root.has(key)) profileInput[key] = root.get(key);
    }
    const fragment = resolveExecutionProfileReceiptV1(Object.freeze(profileInput));
    if (fragment.status !== "ok") return fragment;
    if (fragment.value.refinement !== "on") {
      return Object.freeze({
        status: "ok" as const,
        value: fragment.value,
      });
    }
    const resolveStrategies = root.get("resolveStrategies");
    if (typeof resolveStrategies !== "function") return invalid();
    const runtimeInstanceId = root.get("runtimeInstanceId");
    const runRef = readRunRef(root.get("runRef"));
    if (
      typeof runtimeInstanceId !== "string" ||
      utf8Len(runtimeInstanceId) < 1 ||
      utf8Len(runtimeInstanceId) > 256 ||
      !INSTANCE_PATTERN.test(runtimeInstanceId) ||
      !runRef
    ) {
      return invalid();
    }
    const located = resolveStrategies(Object.freeze({
      runtimeInstanceId,
      runRef,
      request: Object.freeze({ preset: "standard" as const }),
    }));
    if (
      typeof located !== "object" ||
      located === null ||
      Array.isArray(located) ||
      (located as { status?: unknown }).status !== "ok"
    ) {
      return unavailable();
    }
    const locator = readClosedOwn((located as { value?: unknown }).value, LOCATOR_KEYS);
    if (!locator || locator.get("refinementAvailable") !== true) return unavailable();
    const ref = readLocatorRef(locator.get("ref"));
    if (!ref) return unavailable();
    return resolveExecutionProfileReceiptBindV1(Object.freeze({
      ...profileInput,
      strategyResolutionRef: ref,
    }));
  } catch {
    return unavailable();
  }
}
