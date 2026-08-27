import type { ExactRef } from "../../../kernel/identity.js";
import {
  classifyWorkerLeaseStateV1,
  type WorkerLeaseStateResultV1,
  type WorkerLeaseStateV1,
} from "./lease-state.js";

export type WorkerLeaseReceiptCoreV1 = Readonly<{
  readonly leaseRef: ExactRef<"worker-lease">;
  readonly childRef: ExactRef<"subagent-run">;
  readonly workerRef: ExactRef<"worker">;
  readonly fence: number;
  readonly expiresAt: string;
  readonly state: WorkerLeaseStateV1;
  readonly replayed: boolean;
}>;

export type WorkerLeaseReceiptCoreResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: WorkerLeaseReceiptCoreV1 }>
  | Extract<WorkerLeaseStateResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "leaseRef",
  "childRef",
  "workerRef",
  "fence",
  "expiresAt",
  "state",
  "replayed",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "leaseMs",
  "reservedUsage",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
  "assignmentRef",
  "eventCursor",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const COUNT_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const LEASE_KIND = "worker-lease";
const CHILD_KIND = "subagent-run";
const WORKER_KIND = "worker";

function invalid(): WorkerLeaseReceiptCoreResultV1 {
  return Object.freeze({ status: "error" as const, code: "SUBAGENT_ASSIGNMENT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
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

function isFence(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= COUNT_MAX
  );
}

function isIdentityString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT
  );
}

function isReplayed(value: unknown): value is boolean {
  return typeof value === "boolean";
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

export function validateWorkerLeaseReceiptCoreV1(
  input: unknown,
): WorkerLeaseReceiptCoreResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 7) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const classified = classifyWorkerLeaseStateV1(Object.freeze({ state: root.get("state") }));
    if (classified.status === "error") return classified;
    const leaseRef = readExactRef(root.get("leaseRef"), LEASE_KIND);
    const childRef = readExactRef(root.get("childRef"), CHILD_KIND);
    const workerRef = readExactRef(root.get("workerRef"), WORKER_KIND);
    const fence = root.get("fence");
    const expiresAt = root.get("expiresAt");
    const replayed = root.get("replayed");
    if (
      !leaseRef ||
      !childRef ||
      !workerRef ||
      !isFence(fence) ||
      !isIdentityString(expiresAt) ||
      !isReplayed(replayed)
    ) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        leaseRef,
        childRef,
        workerRef,
        fence,
        expiresAt,
        state: classified.value.state,
        replayed,
      }),
    });
  } catch {
    return invalid();
  }
}
