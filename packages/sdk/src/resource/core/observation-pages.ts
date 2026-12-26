import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";

export interface ObservationPage {
  readonly resource: string;
  readonly offset?: number;
  readonly limit?: number;
  readonly query?: string;
}

/** `given`: a resource of the App's that its own tool read from (`readFrom`). What stands on it goes when the App takes it back. */
export type ObservationSource = string | { readonly skill: string } | { readonly resource: string }
  | { readonly check: () => void } | { readonly given: { readonly ref: ExactRef<"resource">; readonly as: "original" | "derived" } };
export interface ObservationGrant {
  readonly sources: readonly { readonly name: ObservationSource; readonly binding: object }[];
  readonly scope: string;
  /** The same readers by what survives a restart: a digest, with the folder's own identity in place of this process's grant of it. */
  readonly readers: string;
}

export interface ObservationAccess {
  remember(ref: ExactRef<"resource">, grant: ObservationGrant): void;
  /**
   * Whether what a model was given of this output still stands: the same readers, every source still theirs, and nobody took it
   * back. Its stored whole may be gone by then, past its retention window; that takes nothing back. Of one given out before a
   * restart only its readers are on record; `offered` says whether the tool it came from still is.
   */
  stands(id: string, by: Pick<ObservationGrant, "scope" | "readers">, visible: (name: ObservationSource, binding: object) => boolean,
    offered: () => boolean): boolean;
  /** Whether its stored whole can be paged through now. */
  available(id: string, scope: string, visible: (name: ObservationSource, binding: object) => boolean, nowMs: number, maxBytes?: number): boolean;
  page(request: ObservationPage, scope: string, visible: (name: ObservationSource, binding: object) => boolean, nowMs: number,
    budget: { readonly maxBytes: number }): string;
}

function invalid(): never {
  throw createPrologueError("TOOL_ARGUMENTS_INVALID", "Use a UTF-8 boundary for offset, a positive limit and a nonempty literal query for search.");
}
function tooSmall(): never {
  throw createPrologueError("RESOURCE_LIMIT_EXCEEDED", "The page budget cannot hold the cursor and one result. Increase the limit or observation budget.");
}
const encoder = new TextEncoder();
const continuation = (bytes: Uint8Array, at: number): boolean => at < bytes.length && (bytes[at]! & 0xc0) === 0x80;

/** Read only the selected byte range. JSON quoting keeps newlines and page delimiters unambiguous. */
const pageHeader = (at: number, size: number) => at < size ? `next=${at} ` : "end ";
const quotedNulSize = JSON.stringify("\0").length;

/** If a page can hold the longest cursor and any JSON scalar, even a control
 * character, it can always advance. Only smaller budgets need the actual data. */
export function canPageText(bytes: Uint8Array, maxBytes: number): boolean {
  if (bytes.length === 0) return maxBytes >= pageHeader(0, 0).length + 2;
  const space = maxBytes - pageHeader(bytes.length - 1, bytes.length).length;
  if (space >= quotedNulSize) return true;
  for (let start = 0; start < bytes.length;) {
    const end = afterScalar(bytes, start);
    const b = bytes[start]!;
    const quoted = b < 0x20 ? JSON.stringify(String.fromCharCode(b)).length
      : (b === 0x22 || b === 0x5c ? 2 : end - start) + 2;
    if (quoted > space && quoted + pageHeader(end, bytes.length).length > maxBytes) {
      // No longer non-final page could fit. EOF has a shorter header, so the
      // exact suffix may still be readable as the last page.
      const room = maxBytes - pageHeader(bytes.length, bytes.length).length;
      if (bytes.length - start + 2 > room) return false;
      const suffix = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes.subarray(start));
      return encoder.encode(JSON.stringify(suffix)).length <= room;
    }
    start = end;
  }
  return true;
}

function afterScalar(bytes: Uint8Array, start: number): number {
  let at = start + 1;
  while (continuation(bytes, at)) at++;
  return at;
}

export function renderObservationPage(bytes: Uint8Array, input: ObservationPage, maxBytes: number): string {
  const { offset = 0, query, limit = bytes.length || 1 } = input;
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > bytes.length || continuation(bytes, offset) ||
      !Number.isSafeInteger(limit) || limit <= 0) invalid();
  const cursor = (at: number) => pageHeader(at, bytes.length);
  if (query !== undefined) {
    if (!query || !query.isWellFormed()) invalid();
    const positions: number[] = [];
    let room = maxBytes - cursor(bytes.length - 1).length - 2;
    // Linear literal search, including matches across internal storage chunks. No user regular expressions.
    if (query.length <= bytes.length - offset) {
      const pattern = encoder.encode(query);
      const prefix = new Uint32Array(pattern.length);
      for (let i = 1, n = 0; i < pattern.length; i++) {
        while (n && pattern[i] !== pattern[n]) n = prefix[n - 1]!;
        if (pattern[i] === pattern[n]) n++;
        prefix[i] = n;
      }
      for (let i = offset, n = 0; i < bytes.length; i++) {
        while (n && bytes[i] !== pattern[n]) n = prefix[n - 1]!;
        if (bytes[i] === pattern[n]) n++;
        if (n !== pattern.length) continue;
        const at = i + 1 - n;
        const cost = String(at).length + (positions.length ? 1 : 0);
        if (positions.length >= limit || cost > room) {
          if (!positions.length) tooSmall();
          return cursor(at) + JSON.stringify(positions);
        }
        positions.push(at);
        room -= cost;
        n = prefix[n - 1]!;
      }
    }
    const result = cursor(bytes.length) + JSON.stringify(positions);
    if (result.length > maxBytes) tooSmall();
    return result;
  }
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  const first = offset < bytes.length ? afterScalar(bytes, offset) : offset;
  let end = Math.min(bytes.length, offset + Math.min(limit, maxBytes));
  for (;;) {
    while (end > offset && continuation(bytes, end)) end--;
    if (end === offset && offset !== bytes.length) tooSmall();
    const result = cursor(end) + JSON.stringify(decoder.decode(bytes.subarray(offset, end)));
    const size = encoder.encode(result).length;
    if (size <= maxBytes) return result;
    if (end <= first) tooSmall();
    end = Math.max(first, offset + Math.min(end - offset - 1, Math.floor((end - offset) * maxBytes / size)));
  }
}
