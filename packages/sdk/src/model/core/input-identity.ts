import { createPrologueError, fingerprintJson, type PrologueErrorCode } from "../../kernel/core/index.js";
import type { InputOriginal, ModelEvent, SteerSource } from "./types.js";

/** Ordinary openings have no input identity; a pre-field carried event proves no original time. */
export function inputAcceptedAt(prompt: Extract<ModelEvent, { type: "prompt" }>): number | undefined {
  if (prompt.steerId === undefined) return undefined;
  return prompt.acceptedAtMs ?? (prompt.carried === undefined ? prompt.atMs : undefined);
}

/**
 * 一条输入的内容指纹：同一个键下「是不是同一条」只看它。
 *
 * 控制面的键表（一跑之内）和 Session 的键表（跨 Run、落盘）**用同一个算法**——算法写两份，
 * 迟早一边改了另一边没改，同一句话就会在一处算「同一条」、在另一处算「冲突」。
 * 落盘的是指纹不是正文：键表要留得比正文久。
 */
export function inputFingerprint(text: string, source: SteerSource, about: string | undefined, original?: InputOriginal): string {
  const identity: unknown[] = ["input", text, source, about ?? null];
  if (original !== undefined) identity.push(original);
  return fingerprintJson(identity);
}

/** Default for new original admission only; persisted accepted inputs are not truncated on reconfiguration. */
export const DEFAULT_INPUT_ORIGINAL_CHARS = 100_000;

/** Read own data properties without invoking caller getters or toJSON. */
function inputDataFields<T extends object>(value: T, code: PrologueErrorCode): T;
function inputDataFields(value: unknown, code: PrologueErrorCode): Record<string, unknown>;
function inputDataFields(value: unknown, code: PrologueErrorCode): Record<string, unknown> {
  if (value === null || typeof value !== "object" || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw createPrologueError(code, "An input must contain plain data.");
  }
  const fields = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(value).length !== Object.keys(fields).length || Object.values(fields).some(field => !("value" in field))) {
    throw createPrologueError(code, "An input must contain plain data.");
  }
  return Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.value]));
}

/** One validation owner for public admission, persisted payloads and external event imports. */
export function snapshotInputOriginal(value: unknown, source: unknown, code: PrologueErrorCode,
  maxChars = Number.MAX_SAFE_INTEGER): InputOriginal | undefined {
  if (value === undefined) return undefined;
  const fields = inputDataFields(value, code);
  if (source !== "app" || fields.source !== "person" || typeof fields.text !== "string" ||
    fields.text.trim().length === 0 || fields.text.length > maxChars ||
    Object.keys(fields).some(key => key !== "text" && key !== "source")) {
    throw createPrologueError(code, "An original needs bounded person text attached to an app input.");
  }
  return Object.freeze({ text: fields.text, source: "person" });
}

export function validInputOriginal(value: unknown, source: unknown): boolean {
  try { snapshotInputOriginal(value, source, "MODEL_REQUEST_INVALID"); return true; }
  catch { return false; }
}

/** The shared input admission boundary; Agent alone owns interrupt semantics. */
export function snapshotInput<T extends { readonly text: string; readonly source?: SteerSource;
  readonly original?: InputOriginal; readonly key?: string; readonly about?: string }>(submitted: T,
  code: PrologueErrorCode, maxOriginalChars = DEFAULT_INPUT_ORIGINAL_CHARS): T & { readonly source: SteerSource } {
  const input = inputDataFields(submitted, code);
  if (typeof input.text !== "string" || input.text.trim() === "") throw createPrologueError(code, "An input needs something to say.");
  const source = input.source ?? "person";
  if (!["person", "app", "peer"].includes(source)) throw createPrologueError(code, "An input comes from a person, an app or a peer.");
  for (const value of [input.key, input.about]) {
    if (value !== undefined && (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/.test(value))) {
      throw createPrologueError(code, "An input key or about must be one addressable segment.");
    }
  }
  const original = snapshotInputOriginal(input.original, source, code, maxOriginalChars);
  return Object.freeze({ ...input, source, ...(original === undefined ? {} : { original }) });
}
