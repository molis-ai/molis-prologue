import type { ExactRef } from "../../../kernel/identity.js";
import {
  resolveExecutionProfileReceiptV1,
  type AgentExecutionResolutionReceiptV1,
  type ExecutionProfileReceiptResultV1,
} from "./resolve-execution-profile.js";

export type AgentExecutionResolutionReceiptBindV1 = AgentExecutionResolutionReceiptV1 &
  Readonly<{
    readonly strategyResolutionRef?: ExactRef<"strategy-resolution">;
  }>;

export type ExecutionProfileReceiptBindResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: AgentExecutionResolutionReceiptBindV1 }>
  | ExecutionProfileReceiptResultV1;

const ROOT_KEYS = Object.freeze([
  "runtime",
  "character",
  "start",
  "parent",
  "host",
  "policy",
  "chosenLayer",
  "strategy",
  "strategyResolutionRef",
] as const);
const FORWARD_KEYS = Object.freeze([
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
const ID_PATTERN = /^sr_[0-9a-f]{64}$/;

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

function isSafeRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value === 1
  );
}

function readResolutionRef(
  input: unknown,
): ExactRef<"strategy-resolution"> | "invalid" | "unavailable" {
  const values = readClosedOwn(input, REF_KEYS);
  if (!values || values.size !== 3 || !values.has("kind") || !values.has("id") || !values.has("revision")) {
    return "invalid";
  }
  if (!isSafeRevision(values.get("revision"))) return "invalid";
  const kind = values.get("kind");
  const id = values.get("id");
  if (typeof kind !== "string" || typeof id !== "string") return "invalid";
  if (kind !== "strategy-resolution" || !ID_PATTERN.test(id)) return "unavailable";
  return Object.freeze({
    kind: "strategy-resolution" as const,
    id,
    revision: 1,
  });
}

export function resolveExecutionProfileReceiptBindV1(
  input: unknown,
): ExecutionProfileReceiptBindResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || !root.has("runtime") || !root.has("chosenLayer")) return invalid();
    const forwarded: Record<string, unknown> = {};
    for (const key of FORWARD_KEYS) {
      if (root.has(key)) forwarded[key] = root.get(key);
    }
    const fragment = resolveExecutionProfileReceiptV1(Object.freeze(forwarded));
    if (fragment.status !== "ok") return fragment;
    if (!root.has("strategyResolutionRef")) {
      return Object.freeze({
        status: "ok" as const,
        value: fragment.value,
      });
    }
    const ref = readResolutionRef(root.get("strategyResolutionRef"));
    if (ref === "invalid") return invalid();
    if (ref === "unavailable") return unavailable();
    if (fragment.value.refinement !== "on") {
      return Object.freeze({
        status: "ok" as const,
        value: fragment.value,
      });
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ...fragment.value,
        strategyResolutionRef: ref,
      }),
    });
  } catch {
    return invalid();
  }
}
