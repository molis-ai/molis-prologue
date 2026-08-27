import type { ExactRef } from "../../../kernel/identity.js";
import {
  classifySkillExecutionKindV1,
  type SkillExecutionKindResultV1,
  type SkillExecutionKindV1,
} from "./execution-kind.js";

export type SkillInvocationStateV1 =
  | "prepared"
  | "running"
  | "waiting_child"
  | "completed"
  | "failed"
  | "cancelled"
  | "reconciliation_required";

export type SkillInvocationHandleCoreV1 = Readonly<{
  readonly invocationRef: ExactRef<"skill-invocation">;
  readonly operationRef: ExactRef<"operation">;
  readonly state: SkillInvocationStateV1;
  readonly mode: SkillExecutionKindV1;
  readonly replayed: boolean;
}>;

export type SkillInvocationHandleCoreResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillInvocationHandleCoreV1 }>
  | Extract<SkillExecutionKindResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "invocationRef",
  "operationRef",
  "state",
  "mode",
  "replayed",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "childRef",
  "resultRef",
  "kind",
  "argsHash",
  "contentHash",
  "ownerFingerprint",
  "effectivePermissionHash",
  "timeoutMs",
  "requiredSecrets",
  "allowedToolRefs",
  "content",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const STATES = Object.freeze([
  "prepared",
  "running",
  "waiting_child",
  "completed",
  "failed",
  "cancelled",
  "reconciliation_required",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const INVOCATION_KIND = "skill-invocation";
const OPERATION_KIND = "operation";

function invalid(): SkillInvocationHandleCoreResultV1 {
  return Object.freeze({ status: "error" as const, code: "SKILL_INVALID_MANIFEST" as const });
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

function isState(value: unknown): value is SkillInvocationStateV1 {
  return typeof value === "string" && (STATES as readonly string[]).includes(value);
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
  forbidden: readonly string[] = FORBIDDEN,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || forbidden.includes(key)) {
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

function readExactRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (refKind !== kind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind, id, revision });
}

export function validateSkillInvocationHandleCoreV1(
  input: unknown,
): SkillInvocationHandleCoreResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 5) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const classified = classifySkillExecutionKindV1(Object.freeze({ kind: root.get("mode") }));
    if (classified.status === "error") return classified;
    const invocationRef = readExactRef(root.get("invocationRef"), INVOCATION_KIND);
    if (!invocationRef) return invalid();
    const operationRef = readExactRef(root.get("operationRef"), OPERATION_KIND);
    if (!operationRef) return invalid();
    const state = root.get("state");
    if (!isState(state)) return invalid();
    const replayed = root.get("replayed");
    if (typeof replayed !== "boolean") return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        invocationRef,
        operationRef,
        state,
        mode: classified.value.kind,
        replayed,
      }),
    });
  } catch {
    return invalid();
  }
}
