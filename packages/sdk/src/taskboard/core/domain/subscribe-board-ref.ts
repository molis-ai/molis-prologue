import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateBoardSubscribeBufferV1,
  type BoardSubscribeBufferResultV1,
} from "./subscribe-buffer.js";

export type BoardSubscribeBoardRefValueV1 = Readonly<{
  readonly bufferSize: number;
  readonly boardRef: ExactRef<"task-board">;
}>;

export type BoardSubscribeBoardRefResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: BoardSubscribeBoardRefValueV1 }>
  | Extract<BoardSubscribeBufferResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze(["bufferSize", "boardRef"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "afterCursor",
  "signal",
  "persist",
  "cursor",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "limit",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const BOARD_KIND = "task-board";

function invalid(): BoardSubscribeBoardRefResultV1 {
  return Object.freeze({ status: "error" as const, code: "SUBSCRIPTION_INVALID" as const });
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

export function validateBoardSubscribeBoardRefV1(
  input: unknown,
): BoardSubscribeBoardRefResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 2) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const buffered = validateBoardSubscribeBufferV1(
      Object.freeze({
        bufferSize: root.get("bufferSize"),
      }),
    );
    if (buffered.status === "error") return buffered;
    const boardRef = readExactRef(root.get("boardRef"), BOARD_KIND);
    if (!boardRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        bufferSize: buffered.value.bufferSize,
        boardRef,
      }),
    });
  } catch {
    return invalid();
  }
}
