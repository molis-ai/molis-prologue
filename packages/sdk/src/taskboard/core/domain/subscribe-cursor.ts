import {
  validateBoardSubscribeBoardRefV1,
  type BoardSubscribeBoardRefResultV1,
  type BoardSubscribeBoardRefValueV1,
} from "./subscribe-board-ref.js";

export type BoardSubscribeCursorValueV1 = Readonly<{
  readonly bufferSize: BoardSubscribeBoardRefValueV1["bufferSize"];
  readonly boardRef: BoardSubscribeBoardRefValueV1["boardRef"];
  readonly afterCursor: string;
}>;

export type BoardSubscribeCursorResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: BoardSubscribeCursorValueV1 }>
  | Extract<BoardSubscribeBoardRefResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze(["bufferSize", "boardRef", "afterCursor"] as const);
const FORBIDDEN = Object.freeze([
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
const TEXT_ENCODER = new TextEncoder();

function invalid(): BoardSubscribeCursorResultV1 {
  return Object.freeze({ status: "error" as const, code: "SUBSCRIPTION_INVALID" as const });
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

export function validateBoardSubscribeCursorV1(input: unknown): BoardSubscribeCursorResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 3) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const boarded = validateBoardSubscribeBoardRefV1(
      Object.freeze({
        bufferSize: root.get("bufferSize"),
        boardRef: root.get("boardRef"),
      }),
    );
    if (boarded.status === "error") return boarded;
    const afterCursor = root.get("afterCursor");
    if (!isBoundedText(afterCursor, 1, 256)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        bufferSize: boarded.value.bufferSize,
        boardRef: boarded.value.boardRef,
        afterCursor,
      }),
    });
  } catch {
    return invalid();
  }
}
