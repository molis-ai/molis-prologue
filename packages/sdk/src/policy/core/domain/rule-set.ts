import type { ExactRef } from "../../../kernel/identity.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import {
  canonicalizePermissionRuleSnapshot,
  type PermissionRuleSnapshot,
} from "./rule.js";

export interface PermissionRuleSetDefinitionV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"permission-rule-set">;
  readonly rules: readonly PermissionRuleSnapshot[];
}

export interface PermissionRuleSetSnapshotV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"permission-rule-set">;
  readonly rules: readonly PermissionRuleSnapshot[];
  readonly fingerprint: `sha256:${string}`;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface PermissionRuleSetSummaryV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"permission-rule-set">;
  readonly ruleCount: number;
  readonly fingerprint: `sha256:${string}`;
  readonly updatedAtMs: number;
}

const DEFINITION_KEYS = Object.freeze(["schemaVersion", "ref", "rules"] as const);
const SNAPSHOT_KEYS = Object.freeze([
  "ref",
  "owner",
  "state",
  "fingerprint",
  "value",
  "createdAtMs",
  "updatedAtMs",
] as const);
const MAX_RULES = 1_024;
const MAX_DEFINITION_BYTES = 262_144;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const DEFINITION_PREFIX = "prologue-permission-rule-set-definition-v1\0";
const TEXT_ENCODER = new TextEncoder();

function invalid(): never {
  const error = new Error("ADMIN_INPUT_INVALID") as Error & {
    readonly code: "ADMIN_INPUT_INVALID";
    readonly retry: "never";
    readonly recovery: "fix_input";
  };
  Object.defineProperty(error, "code", {
    configurable: false,
    enumerable: true,
    value: "ADMIN_INPUT_INVALID",
    writable: false,
  });
  Object.defineProperty(error, "retry", {
    configurable: false,
    enumerable: true,
    value: "never",
    writable: false,
  });
  Object.defineProperty(error, "recovery", {
    configurable: false,
    enumerable: true,
    value: "fix_input",
    writable: false,
  });
  Object.defineProperty(error, "stack", {
    configurable: false,
    enumerable: false,
    value: undefined,
    writable: false,
  });
  throw Object.freeze(error);
}

function copyPermissionRuleSetRef(input: unknown): ExactRef<"permission-rule-set"> {
  const decoded = decodeExactRefV1(input, "permission-rule-set");
  if (decoded.status !== "ok") return invalid();
  return decoded.value;
}

function readExactValues(input: unknown, expectedKeys: readonly string[]): readonly unknown[] {
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== expectedKeys.length) return invalid();
    for (const ownKey of ownKeys) {
      if (typeof ownKey !== "string" || !expectedKeys.includes(ownKey)) return invalid();
    }
    const values: unknown[] = [];
    for (const expectedKey of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, expectedKey);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return invalid();
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return invalid();
  }
}

function readDenseRules(input: unknown): readonly unknown[] {
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return invalid();
    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (!lengthDescriptor || !("value" in lengthDescriptor) || typeof lengthDescriptor.value !== "number") {
      return invalid();
    }
    const length = lengthDescriptor.value;
    if (!Number.isInteger(length) || Object.is(length, -0) || length < 0 || length > MAX_RULES) {
      return invalid();
    }
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== length + 1) return invalid();
    const output: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const key = String(index);
      if (!ownKeys.includes(key)) return invalid();
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return invalid();
      output.push(descriptor.value);
    }
    if (ownKeys.some((key) => key !== "length" && (typeof key !== "string" || !/^(0|[1-9][0-9]*)$/.test(key)))) {
      return invalid();
    }
    return Object.freeze(output);
  } catch {
    return invalid();
  }
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function canonicalRules(
  input: unknown,
  setRef: ExactRef<"permission-rule-set">,
): readonly PermissionRuleSnapshot[] {
  const candidates = readDenseRules(input);
  const byId = new Map<string, PermissionRuleSnapshot>();
  for (const candidate of candidates) {
    let rule: PermissionRuleSnapshot;
    try {
      rule = canonicalizePermissionRuleSnapshot(candidate);
    } catch {
      return invalid();
    }
    if (!sameRef(rule.ruleSetRef, setRef) || rule.ref.revision !== setRef.revision) {
      return invalid();
    }
    const previous = byId.get(rule.ref.id);
    if (previous) {
      if (!sameRef(previous.ref, rule.ref) || previous.fingerprint !== rule.fingerprint) return invalid();
      continue;
    }
    byId.set(rule.ref.id, rule);
  }
  return Object.freeze([...byId.values()].sort((left, right) => {
    if (left.ref.id < right.ref.id) return -1;
    if (left.ref.id > right.ref.id) return 1;
    return 0;
  }));
}

export function canonicalizePermissionRuleSetDefinition(
  input: unknown,
): PermissionRuleSetDefinitionV1 {
  const values = readExactValues(input, DEFINITION_KEYS);
  if (values[0] !== 1) return invalid();
  const ref = copyPermissionRuleSetRef(values[1]);
  const rules = canonicalRules(values[2], ref);
  return Object.freeze({ schemaVersion: 1 as const, ref, rules });
}

export function canonicalPermissionRuleSetDefinitionBytes(input: unknown): Uint8Array {
  const definition = canonicalizePermissionRuleSetDefinition(input);
  const json = JSON.stringify({
    schemaVersion: 1,
    ref: { kind: definition.ref.kind, id: definition.ref.id, revision: definition.ref.revision },
    rules: definition.rules,
  });
  const encoded = TEXT_ENCODER.encode(DEFINITION_PREFIX + json);
  if (encoded.byteLength < 1 || encoded.byteLength > MAX_DEFINITION_BYTES) return invalid();
  return new Uint8Array(encoded);
}

export function digestPermissionRuleSetDefinition(input: unknown): `sha256:${string}` {
  return sha256Digest(canonicalPermissionRuleSetDefinitionBytes(input));
}

function isTimestamp(input: unknown): input is number {
  return typeof input === "number" &&
    Number.isSafeInteger(input) &&
    !Object.is(input, -0) &&
    input >= 0;
}

export function projectPermissionRuleSetSnapshot(
  input: unknown,
): PermissionRuleSetSnapshotV1 {
  const values = readExactValues(input, SNAPSHOT_KEYS);
  const ref = copyPermissionRuleSetRef(values[0]);
  let definition: PermissionRuleSetDefinitionV1;
  try {
    definition = canonicalizePermissionRuleSetDefinition(values[4]);
  } catch {
    return invalid();
  }
  const fingerprint = values[3];
  const createdAtMs = values[5];
  const updatedAtMs = values[6];
  if (
    values[2] !== "active" ||
    !sameRef(ref, definition.ref) ||
    typeof fingerprint !== "string" ||
    !DIGEST_PATTERN.test(fingerprint) ||
    !isTimestamp(createdAtMs) ||
    !isTimestamp(updatedAtMs) ||
    createdAtMs > updatedAtMs
  ) {
    return invalid();
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    ref,
    rules: definition.rules,
    fingerprint: fingerprint as `sha256:${string}`,
    createdAtMs,
    updatedAtMs,
  });
}
