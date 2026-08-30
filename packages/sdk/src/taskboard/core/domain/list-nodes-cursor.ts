import {
  validateBoardListLimitV1,
  type BoardListLimitResultV1,
  type BoardListLimitValueV1,
} from "./list-nodes-limit.js";

export type BoardListCursorValueV1 = Readonly<{
  readonly states: BoardListLimitValueV1["states"];
  readonly boardRef: BoardListLimitValueV1["boardRef"];
  readonly limit: BoardListLimitValueV1["limit"];
  readonly afterCursor: string;
}>;

export type BoardListCursorResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: BoardListCursorValueV1 }>
  | Extract<BoardListLimitResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze(["states", "boardRef", "limit", "afterCursor"] as const);
const FORBIDDEN = Object.freeze([
  "persist",
  "cursor",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const TEXT_ENCODER = new TextEncoder();

function invalid(): BoardListCursorResultV1 {
  return Object.freeze({ status: "error" as const, code: "LIMIT_INVALID" as const });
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

export function validateBoardListCursorV1(input: unknown): BoardListCursorResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 4) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const limited = validateBoardListLimitV1(
      Object.freeze({
        states: root.get("states"),
        boardRef: root.get("boardRef"),
        limit: root.get("limit"),
      }),
    );
    if (limited.status === "error") return limited;
    const afterCursor = root.get("afterCursor");
    if (!isBoundedText(afterCursor, 1, 256)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        states: limited.value.states,
        boardRef: limited.value.boardRef,
        limit: limited.value.limit,
        afterCursor,
      }),
    });
  } catch {
    return invalid();
  }
}
