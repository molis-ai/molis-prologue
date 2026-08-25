import type { ExactRef } from "../../../kernel/identity.js";

import {
  validateDataSourceDefinitionCoreV1,
  type DataSourceDefinitionCoreV1,
} from "./definition-core.js";

export type DataSourceDefinitionPolicyV1 = Readonly<{
  readonly id: DataSourceDefinitionCoreV1["id"];
  readonly enabled: DataSourceDefinitionCoreV1["enabled"];
  readonly driverRef: DataSourceDefinitionCoreV1["driverRef"];
  readonly policyProfileRef: ExactRef<"permission-snapshot">;
}>;

export type DataSourceDefinitionPolicyResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DataSourceDefinitionPolicyV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "DATA_SOURCE_INVALID" }>;

const ROOT_KEYS = Object.freeze(["id", "enabled", "driverRef", "policyProfileRef"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "connectionRef",
  "credentialRef",
  "limits",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const POLICY_KIND = "permission-snapshot";

function invalid(): DataSourceDefinitionPolicyResultV1 {
  return Object.freeze({ status: "error" as const, code: "DATA_SOURCE_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isExactId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT &&
    ID_PATTERN.test(value)
  );
}

function isExactRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= REVISION_MAX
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

export function validateDataSourceDefinitionPolicyV1(
  input: unknown,
): DataSourceDefinitionPolicyResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 4) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const core = validateDataSourceDefinitionCoreV1(
      Object.freeze({
        id: root.get("id"),
        enabled: root.get("enabled"),
        driverRef: root.get("driverRef"),
      }),
    );
    if (core.status === "error") return core;
    const policyRef = readClosedOwn(root.get("policyProfileRef"), REF_KEYS);
    if (!policyRef || policyRef.size !== 3) return invalid();
    const kind = policyRef.get("kind");
    const id = policyRef.get("id");
    const revision = policyRef.get("revision");
    if (kind !== POLICY_KIND || !isExactId(id) || !isExactRevision(revision)) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        id: core.value.id,
        enabled: core.value.enabled,
        driverRef: core.value.driverRef,
        policyProfileRef: Object.freeze({
          kind: POLICY_KIND,
          id,
          revision,
        }),
      }),
    });
  } catch {
    return invalid();
  }
}
