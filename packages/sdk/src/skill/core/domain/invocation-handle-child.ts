import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateSkillInvocationHandleCoreV1,
  type SkillInvocationHandleCoreResultV1,
  type SkillInvocationHandleCoreV1,
} from "./invocation-handle.js";

export type SkillInvocationHandleChildV1 = Readonly<{
  readonly invocationRef: SkillInvocationHandleCoreV1["invocationRef"];
  readonly operationRef: SkillInvocationHandleCoreV1["operationRef"];
  readonly state: SkillInvocationHandleCoreV1["state"];
  readonly mode: SkillInvocationHandleCoreV1["mode"];
  readonly replayed: SkillInvocationHandleCoreV1["replayed"];
  readonly childRef: ExactRef<"subagent-run">;
}>;

export type SkillInvocationHandleChildResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillInvocationHandleChildV1 }>
  | Extract<SkillInvocationHandleCoreResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "invocationRef",
  "operationRef",
  "state",
  "mode",
  "replayed",
  "childRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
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
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const CHILD_KIND = "subagent-run";

function invalid(): SkillInvocationHandleChildResultV1 {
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

export function validateSkillInvocationHandleChildV1(
  input: unknown,
): SkillInvocationHandleChildResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 6) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const invoked = validateSkillInvocationHandleCoreV1(
      Object.freeze({
        invocationRef: root.get("invocationRef"),
        operationRef: root.get("operationRef"),
        state: root.get("state"),
        mode: root.get("mode"),
        replayed: root.get("replayed"),
      }),
    );
    if (invoked.status === "error") return invoked;
    const childRef = readExactRef(root.get("childRef"), CHILD_KIND);
    if (!childRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        invocationRef: invoked.value.invocationRef,
        operationRef: invoked.value.operationRef,
        state: invoked.value.state,
        mode: invoked.value.mode,
        replayed: invoked.value.replayed,
        childRef,
      }),
    });
  } catch {
    return invalid();
  }
}
