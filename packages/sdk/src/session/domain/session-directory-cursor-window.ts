import {
  compileSessionDirectoryCursorLogicalV1,
  type SessionDirectoryCursorLogicalValueV1,
} from "./session-directory-cursor-logical.js";

export type SessionDirectoryCursorWindowResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryCursorLogicalValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "CURSOR_INVALID" }>;

function invalid(): SessionDirectoryCursorWindowResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "CURSOR_INVALID" as const,
  });
}

export function compileSessionDirectoryCursorWindowV1(
  input: unknown,
): SessionDirectoryCursorWindowResultV1 {
  try {
    const logical = compileSessionDirectoryCursorLogicalV1(input);
    if (logical.status !== "ok") return invalid();
    if (logical.value.lastPrimaryAtMs > logical.value.snapshotUpperBoundAtMs) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: logical.value,
    });
  } catch {
    return invalid();
  }
}
