import type { ExactRef } from "../../../kernel/identity.js";
import {
  classifyBoardFailurePolicyV1,
  type BoardFailurePolicyV1,
} from "./failure-policy.js";

export type BoardCreateErrorCodeV1 = "FAILURE_POLICY_INVALID" | "DEPENDENCY_INVALID";

export type BoardCreateValueV1 = Readonly<{
  readonly runRef: ExactRef<"agent-run">;
  readonly failurePolicy: BoardFailurePolicyV1;
  readonly idempotencyKey: string;
  readonly revision: 1;
  readonly boardState: "created";
  readonly titleSummary?: string;
}>;

export type BoardCreateResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: BoardCreateValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: BoardCreateErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze([
  "runRef",
  "failurePolicy",
  "idempotencyKey",
  "titleSummary",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "cursor",
  "fingerprint",
  "callback",
  "grant",
  "nodes",
  "dependencies",
  "latest",
  "owner",
  "boardRef",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const TEXT_ENCODER = new TextEncoder();
const RUN_KIND = "agent-run";

function invalid(): BoardCreateResultV1 {
  return Object.freeze({ status: "error" as const, code: "DEPENDENCY_INVALID" as const });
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

function isBoundedText(
  value: unknown,
  minimum: number,
  maximum: number,
): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= minimum &&
    utf8Length(value) <= maximum
  );
}

function isExactId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= 256 &&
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

function readExactRef<K extends string>(input: unknown, expectedKind: K): ExactRef<K> | undefined {
  const values = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== expectedKind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: expectedKind, id, revision });
}

export function prepareBoardCreateV1(input: unknown): BoardCreateResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root) return invalid();
    if (!root.has("runRef") || !root.has("idempotencyKey")) return invalid();
    if (!root.has("failurePolicy")) return invalid();

    const classified = classifyBoardFailurePolicyV1(
      Object.freeze({ failurePolicy: root.get("failurePolicy") }),
    );
    if (classified.status !== "ok") {
      return Object.freeze({ status: "error" as const, code: classified.code });
    }

    const runRef = readExactRef(root.get("runRef"), RUN_KIND);
    if (!runRef) return invalid();
    const idempotencyKey = root.get("idempotencyKey");
    if (!isBoundedText(idempotencyKey, 1, 256)) return invalid();

    const value: {
      runRef: ExactRef<"agent-run">;
      failurePolicy: BoardFailurePolicyV1;
      idempotencyKey: string;
      revision: 1;
      boardState: "created";
      titleSummary?: string;
    } = {
      runRef,
      failurePolicy: classified.value.failurePolicy,
      idempotencyKey,
      revision: 1,
      boardState: "created",
    };
    if (root.has("titleSummary")) {
      const titleSummary = root.get("titleSummary");
      if (!isBoundedText(titleSummary, 1, 1024)) return invalid();
      value.titleSummary = titleSummary;
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze(value) as BoardCreateValueV1,
    });
  } catch {
    return invalid();
  }
}
