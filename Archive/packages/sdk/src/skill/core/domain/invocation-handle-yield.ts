import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateSkillInvocationHandleChildV1,
  type SkillInvocationHandleChildResultV1,
  type SkillInvocationHandleChildV1,
} from "./invocation-handle-child.js";

export type SkillInvocationHandleYieldV1 = Readonly<{
  readonly invocationRef: SkillInvocationHandleChildV1["invocationRef"];
  readonly operationRef: SkillInvocationHandleChildV1["operationRef"];
  readonly state: SkillInvocationHandleChildV1["state"];
  readonly mode: SkillInvocationHandleChildV1["mode"];
  readonly replayed: SkillInvocationHandleChildV1["replayed"];
  readonly childRef: SkillInvocationHandleChildV1["childRef"];
  readonly resultRef: ExactRef<"result-resource">;
}>;

export type SkillInvocationHandleYieldResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillInvocationHandleYieldV1 }>
  | Extract<SkillInvocationHandleChildResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "invocationRef",
  "operationRef",
  "state",
  "mode",
  "replayed",
  "childRef",
  "resultRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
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
const RESOURCE_KIND = "result-resource";

function invalid(): SkillInvocationHandleYieldResultV1 {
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

export function validateSkillInvocationHandleYieldV1(
  input: unknown,
): SkillInvocationHandleYieldResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 7) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const child = validateSkillInvocationHandleChildV1(
      Object.freeze({
        invocationRef: root.get("invocationRef"),
        operationRef: root.get("operationRef"),
        state: root.get("state"),
        mode: root.get("mode"),
        replayed: root.get("replayed"),
        childRef: root.get("childRef"),
      }),
    );
    if (child.status === "error") return child;
    const resultRef = readExactRef(root.get("resultRef"), RESOURCE_KIND);
    if (!resultRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        invocationRef: child.value.invocationRef,
        operationRef: child.value.operationRef,
        state: child.value.state,
        mode: child.value.mode,
        replayed: child.value.replayed,
        childRef: child.value.childRef,
        resultRef,
      }),
    });
  } catch {
    return invalid();
  }
}
