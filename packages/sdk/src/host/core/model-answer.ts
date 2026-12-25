import { createPrologueError } from "../../kernel/core/index.js";
import { MAX_ANSWER_FIELD_CHARS, MAX_ANSWER_FIELDS, type ModelAnswer, type ModelAnswerFields } from "./contract.js";

/** Headers that carry a key, a session or a challenge. Asking for one is refused, not ignored. */
const PRIVATE_HEADERS: ReadonlySet<string> = new Set(["authorization", "www-authenticate", "authentication-info", "set-cookie", "set-cookie2", "cookie", "x-api-key", "api-key"]);
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9a-z-]+$/;
const FIELD_PATH = /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+){0,2}$/;

/** The names a Host reads by, checked once when the App hands them over; the Rust Host applies the same rules. */
export function checkedAnswerFields(asked: ModelAnswerFields): Required<ModelAnswerFields> {
  const invalid = (message: string): never => { throw createPrologueError("RUNTIME_OPTIONS_INVALID", message); };
  const names = (list: readonly string[] | undefined, kind: string, holds: (name: string) => boolean): readonly string[] => {
    if (list === undefined) return [];
    if (!Array.isArray(list) || list.length > MAX_ANSWER_FIELDS) invalid(`An answer reader names at most ${String(MAX_ANSWER_FIELDS)} ${kind}.`);
    for (const name of list) if (typeof name !== "string" || name.length > MAX_ANSWER_FIELD_CHARS || !holds(name)) invalid(`${JSON.stringify(name)} cannot be read as one of the ${kind}.`);
    return Object.freeze([...new Set(list)]);
  };
  return Object.freeze({
    headers: names(Array.isArray(asked.headers) ? asked.headers.map(name => typeof name === "string" ? name.toLowerCase() : name) : asked.headers, "response headers",
      name => HEADER_NAME.test(name) && !PRIVATE_HEADERS.has(name) && !name.startsWith("proxy-")),
    rejection: names(asked.rejection, "rejection fields", name => FIELD_PATH.test(name)),
  });
}

/** Only what was asked for by name. `body`: the bounded start of a rejection's body, kept inside the Host. */
export function readModelAnswer(asked: ModelAnswerFields, status: number, header: (name: string) => string | null, body?: string): ModelAnswer {
  const headers: Record<string, string> = {}, rejection: Record<string, string | number | boolean> = {};
  for (const name of asked.headers ?? []) {
    const value = header(name);
    if (value !== null && value.length <= MAX_ANSWER_FIELD_CHARS) headers[name] = value;
  }
  let parsed: unknown;
  try { parsed = body === undefined || !asked.rejection?.length ? undefined : JSON.parse(body); } catch { /* Cut short, or no JSON: no field of it is known. */ }
  for (const path of asked.rejection ?? []) {
    let at: unknown = parsed;
    for (const key of path.split(".")) at = at !== null && typeof at === "object" && !Array.isArray(at) && Object.hasOwn(at, key) ? (at as Record<string, unknown>)[key] : undefined;
    if (typeof at === "boolean" || typeof at === "number" && Number.isFinite(at) || typeof at === "string" && at.length <= MAX_ANSWER_FIELD_CHARS) rejection[path] = at;
  }
  return Object.freeze({ status, headers: Object.freeze(headers), rejection: Object.freeze(rejection) });
}
