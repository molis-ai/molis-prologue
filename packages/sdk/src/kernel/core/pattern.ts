import { awaitWhileActive } from "./timer.js";
import { createPrologueError } from "./error.js";

/** Syntax is checked before any file I/O. Only the worker may execute an application pattern. */
export function parsePattern(
  source: unknown,
  code: "RUNTIME_OPTIONS_INVALID" | "TOOL_ARGUMENTS_INVALID" | "WAIT_CONDITION_INVALID" = "RUNTIME_OPTIONS_INVALID",
): RegExp {
  try {
    if (typeof source === "string") {
      return new RegExp(source);
    }
  } catch { /* Never echo the source into a public error. */ }
  throw createPrologueError(code, "Expected a valid regular expression.");
}

export interface PatternMatch {
  readonly line: number;
  readonly offset: number;
  readonly width: number;
  readonly pattern: number;
  readonly text: string;
}

export interface PatternJob {
  readonly sources?: readonly string[];
  readonly flags?: string;
  readonly tail?: boolean;
  readonly text: string;
  readonly limit: number;
  /** Zero requests locations alone, as used by pre-write checks. */
  readonly excerpt: number;
}

export interface PatternExecutor {
  readonly signal: AbortSignal;
  open(sources: readonly string[], signal: AbortSignal, flags?: string): {
    match(text: string, limit: number, excerpt: number, tail?: boolean): Promise<readonly PatternMatch[]>;
    close(): Promise<void>;
  };
  close(): Promise<void>;
}

export function checkScan(signal: AbortSignal): void {
  if (signal.aborted) throw createPrologueError("CANCELLED", "Workspace scanning was cancelled.");
}

/** Reading may finish after the caller leaves. Late data must never drive another scan or plan. */
export async function scanInput<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  try { return await awaitWhileActive(work, signal); }
  finally { checkScan(signal); }
}
