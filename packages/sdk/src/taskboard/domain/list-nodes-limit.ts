import {
  validateBoardListBoardRefV1,
  type BoardListBoardRefResultV1,
  type BoardListBoardRefValueV1,
} from "./list-nodes-board-ref.js";
import {
  validateBoardQueryLimitV1,
  type BoardQueryLimitResultV1,
  type BoardQueryLimitV1,
} from "./query-limit.js";

export type BoardListLimitValueV1 = Readonly<{
  readonly states: BoardListBoardRefValueV1["states"];
  readonly boardRef: BoardListBoardRefValueV1["boardRef"];
  readonly limit: BoardQueryLimitV1["limit"];
}>;

export type BoardListLimitResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: BoardListLimitValueV1 }>
  | Extract<BoardListBoardRefResultV1, { readonly status: "error" }>
  | Extract<BoardQueryLimitResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze(["states", "boardRef", "limit"] as const);
const FORBIDDEN = Object.freeze([
  "afterCursor",
  "cursor",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);

function invalid(): BoardListLimitResultV1 {
  return Object.freeze({ status: "error" as const, code: "LIMIT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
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

export function validateBoardListLimitV1(input: unknown): BoardListLimitResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 3) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const envelope = validateBoardListBoardRefV1(
      Object.freeze({
        states: root.get("states"),
        boardRef: root.get("boardRef"),
      }),
    );
    if (envelope.status === "error") return envelope;
    const classified = validateBoardQueryLimitV1(
      Object.freeze({
        limit: root.get("limit"),
      }),
    );
    if (classified.status === "error") return classified;
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        states: envelope.value.states,
        boardRef: envelope.value.boardRef,
        limit: classified.value.limit,
      }),
    });
  } catch {
    return invalid();
  }
}
