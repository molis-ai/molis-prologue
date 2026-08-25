import { decodeExactRefV1 } from "../../../../kernel/core/index.js";
import type { ExactRef } from "../../../../kernel/identity.js";
import {
  decodeUsageBudgetLimitsStoredV1,
  encodeUsageBudgetLimitsStoredV1,
  type UsageBudgetLimitsLiveV1,
  type UsageBudgetLimitsStoredV1,
} from "./usage-budget-limits.js";
import { createUsageDomainError } from "../../../core/domain/usage.js";

export type UsageBudgetUnknownPolicyV1 = "fail_closed" | "allow_with_warning";

export type UsageBudgetScopeLiveV1 =
  | Readonly<{ readonly kind: "runtime" }>
  | Readonly<{ readonly kind: "session"; readonly sessionRef: ExactRef<"session"> }>;

export type UsageBudgetConfigLiveV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly budgetId: string;
  readonly scope: UsageBudgetScopeLiveV1;
  readonly revision: number;
  readonly limits: UsageBudgetLimitsLiveV1;
  readonly enabled: boolean;
  readonly unknownUsagePolicy: UsageBudgetUnknownPolicyV1;
  readonly configDigest: `sha256:${string}`;
  readonly activeIndexDigest: `sha256:${string}`;
}>;

export type UsageBudgetConfigStoredV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly budgetId: string;
  readonly scope: UsageBudgetScopeLiveV1;
  readonly revision: number;
  readonly limitsStored: UsageBudgetLimitsStoredV1;
  readonly enabled: boolean;
  readonly unknownUsagePolicy: UsageBudgetUnknownPolicyV1;
  readonly configDigest: `sha256:${string}`;
  readonly activeIndexDigest: `sha256:${string}`;
}>;

const LIVE_KEYS = Object.freeze([
  "schemaVersion",
  "budgetId",
  "scope",
  "revision",
  "limits",
  "enabled",
  "unknownUsagePolicy",
  "configDigest",
  "activeIndexDigest",
] as const);

const STORED_KEYS = Object.freeze([
  "schemaVersion",
  "budgetId",
  "scope",
  "revision",
  "limitsStored",
  "enabled",
  "unknownUsagePolicy",
  "configDigest",
  "activeIndexDigest",
] as const);

const RUNTIME_SCOPE_KEYS = Object.freeze(["kind"] as const);
const SESSION_SCOPE_KEYS = Object.freeze(["kind", "sessionRef"] as const);
const POLICIES = Object.freeze(["fail_closed", "allow_with_warning"] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const REVISION_MAX = 2147483646;
const TEXT_ENCODER = new TextEncoder();

function invalid(): never {
  throw createUsageDomainError();
}

function corrupt(): never {
  throw createUsageDomainError("STORAGE_CORRUPT");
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
  fail: () => never,
): ReadonlyMap<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return fail();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return fail();
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key)) return fail();
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return fail();
      }
      if (descriptor.value === undefined) return fail();
      values.set(key, descriptor.value);
    }
    for (const key of required) {
      if (!values.has(key)) return fail();
    }
    return values;
  } catch {
    return fail();
  }
}

function isBudgetId(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const bytes = TEXT_ENCODER.encode(value);
  if (bytes.length < 1 || bytes.length > 64 || bytes.length !== value.length) return false;
  if (bytes.length === 1) return /^[a-z0-9]$/.test(value);
  return /^[a-z0-9][a-z0-9._-]{0,62}[a-z0-9]$/.test(value);
}

function isRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= REVISION_MAX
  );
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isPolicy(value: unknown): value is UsageBudgetUnknownPolicyV1 {
  return typeof value === "string" && (POLICIES as readonly string[]).includes(value);
}

function readScope(input: unknown, fail: () => never): UsageBudgetScopeLiveV1 {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return fail();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return fail();
    const kindDescriptor = Reflect.getOwnPropertyDescriptor(input, "kind");
    if (
      kindDescriptor === undefined ||
      !isDataDescriptor(kindDescriptor) ||
      kindDescriptor.enumerable !== true
    ) {
      return fail();
    }
    if (kindDescriptor.value === "runtime") {
      readClosed(input, RUNTIME_SCOPE_KEYS, fail);
      return Object.freeze({ kind: "runtime" as const });
    }
    if (kindDescriptor.value === "session") {
      const values = readClosed(input, SESSION_SCOPE_KEYS, fail);
      const decoded = decodeExactRefV1(values.get("sessionRef"), "session");
      if (decoded.status !== "ok") return fail();
      return Object.freeze({ kind: "session" as const, sessionRef: decoded.value });
    }
    return fail();
  } catch {
    return fail();
  }
}

function freezeLive(
  budgetId: string,
  scope: UsageBudgetScopeLiveV1,
  revision: number,
  limits: UsageBudgetLimitsLiveV1,
  enabled: boolean,
  unknownUsagePolicy: UsageBudgetUnknownPolicyV1,
  configDigest: `sha256:${string}`,
  activeIndexDigest: `sha256:${string}`,
): UsageBudgetConfigLiveV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    budgetId,
    scope,
    revision,
    limits,
    enabled,
    unknownUsagePolicy,
    configDigest,
    activeIndexDigest,
  });
}

function freezeStored(
  budgetId: string,
  scope: UsageBudgetScopeLiveV1,
  revision: number,
  limitsStored: UsageBudgetLimitsStoredV1,
  enabled: boolean,
  unknownUsagePolicy: UsageBudgetUnknownPolicyV1,
  configDigest: `sha256:${string}`,
  activeIndexDigest: `sha256:${string}`,
): UsageBudgetConfigStoredV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    budgetId,
    scope,
    revision,
    limitsStored,
    enabled,
    unknownUsagePolicy,
    configDigest,
    activeIndexDigest,
  });
}

export function encodeUsageBudgetConfigStoredV1(input: unknown): UsageBudgetConfigStoredV1 {
  const values = readClosed(input, LIVE_KEYS, invalid);
  if (values.get("schemaVersion") !== 1) return invalid();
  const budgetId = values.get("budgetId");
  const revision = values.get("revision");
  const enabled = values.get("enabled");
  const unknownUsagePolicy = values.get("unknownUsagePolicy");
  const configDigest = values.get("configDigest");
  const activeIndexDigest = values.get("activeIndexDigest");
  if (
    !isBudgetId(budgetId) ||
    !isRevision(revision) ||
    typeof enabled !== "boolean" ||
    !isPolicy(unknownUsagePolicy) ||
    !isDigest(configDigest) ||
    !isDigest(activeIndexDigest)
  ) {
    return invalid();
  }
  const scope = readScope(values.get("scope"), invalid);
  const limitsStored = encodeUsageBudgetLimitsStoredV1(values.get("limits"));
  return freezeStored(
    budgetId,
    scope,
    revision,
    limitsStored,
    enabled,
    unknownUsagePolicy,
    configDigest,
    activeIndexDigest,
  );
}

export function decodeUsageBudgetConfigStoredV1(stored: unknown): UsageBudgetConfigLiveV1 {
  const values = readClosed(stored, STORED_KEYS, corrupt);
  if (values.get("schemaVersion") !== 1) return corrupt();
  const budgetId = values.get("budgetId");
  const revision = values.get("revision");
  const enabled = values.get("enabled");
  const unknownUsagePolicy = values.get("unknownUsagePolicy");
  const configDigest = values.get("configDigest");
  const activeIndexDigest = values.get("activeIndexDigest");
  if (
    !isBudgetId(budgetId) ||
    !isRevision(revision) ||
    typeof enabled !== "boolean" ||
    !isPolicy(unknownUsagePolicy) ||
    !isDigest(configDigest) ||
    !isDigest(activeIndexDigest)
  ) {
    return corrupt();
  }
  const scope = readScope(values.get("scope"), corrupt);
  const limits = decodeUsageBudgetLimitsStoredV1(values.get("limitsStored"));
  return freezeLive(
    budgetId,
    scope,
    revision,
    limits,
    enabled,
    unknownUsagePolicy,
    configDigest,
    activeIndexDigest,
  );
}
