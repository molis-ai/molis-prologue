import { armBoundedTimeout, checkScan, createPrologueError, globToRegExp, isPrologueError, parsePattern, scanInput,
  type ExactRef, type PatternExecutor } from "../../kernel/core/index.js";
import type { WorkspaceEntry, WorkspaceReadPort } from "../../host/core/index.js";
import type { WorkspaceMatch, WorkspaceReader, WorkspaceReadLimits } from "./root.js";

// A scheduling batch only. No candidate is dropped, even when the scan spans many turns.
const SCAN_BATCH = 2048;
async function yieldScan(signal: AbortSignal): Promise<void> {
  await new Promise<void>(resolve => armBoundedTimeout(0, resolve, { keepAlive: true }));
  checkScan(signal);
}

/** A snippet is a view of a real line. Keep the matched span in view even at the end of a long line. */
function excerpt(text: string, hit: number, width: number, limit: number): string {
  const start = hit ? text.lastIndexOf("\n", hit - 1) + 1 : 0;
  const newline = text.indexOf("\n", hit);
  const end = newline === -1 ? text.length : newline;
  if (end - start <= limit) return text.slice(start, end);
  let left = Math.max(start, Math.min(end - limit, hit - Math.max(0, Math.floor((limit - width) / 2))));
  let right = left + limit;
  if (left > start && isLow(text.charCodeAt(left))) left++;
  if (right < end && isLow(text.charCodeAt(right))) right--;
  return (left > start ? "…" : "") + text.slice(left, right) + (right < end ? "…" : "");
}

function isLow(unit: number): boolean {
  return unit >= 0xdc00 && unit <= 0xdfff;
}

/** One hit per line. Do not allocate an array of all the lines in a file. */
async function literal(text: string, query: string, signal: AbortSignal, accept: (line: number, offset: number, width: number) => boolean): Promise<boolean> {
  if (query.includes("\n")) return true;
  let from = 0, line = 1;
  while (from < text.length) {
    const offset = text.indexOf(query, from);
    if (offset === -1) break;
    let end = text.indexOf("\n", from);
    while (end !== -1 && end < offset) {
      if (++line % SCAN_BATCH === 0) await yieldScan(signal);
      end = text.indexOf("\n", end + 1);
    }
    if (!accept(line, offset, query.length)) return false;
    if (end === -1) break;
    from = end + 1;
    if (++line % SCAN_BATCH === 0) await yieldScan(signal);
  }
  return true;
}

export function workspaceSearch(
  host: WorkspaceReadPort, rootRef: ExactRef<"authorized-root">, patterns: PatternExecutor,
  limits: WorkspaceReadLimits, at: (path?: string) => string,
  shown: (includeIgnored?: boolean) => (path: string) => boolean,
): Pick<WorkspaceReader, "find" | "search"> {
  // Both kinds of search visit exactly the same visible files in directory order.
  // A name search never opens a file. A content search does not collect the tree first.
  async function walk(
    base: string, visible: (path: string) => boolean, signal: AbortSignal, namesOnly: boolean,
    visit: (path: string, explicit: boolean) => boolean | Promise<boolean>,
  ): Promise<boolean> {
    checkScan(signal);
    if (base !== "." && !visible(base)) return false;
    let incomplete = false;
    // A wide directory or an in-memory Host can keep the microtask queue busy.
    // Give UI events a turn after a frame of continuous work.
    const frameMs = 1000 / 60;
    let lastYield = performance.now();
    let visited = 0;
    const dirs = [base];
    for (let i = 0; i < dirs.length; ++i) {
      checkScan(signal);
      if (namesOnly && i >= limits.maxFindDirs) return true;
      const path = dirs[i]!;
      let entries: readonly WorkspaceEntry[];
      try {
        ({ entries } = await scanInput(host.listDir({ rootRef, path }), signal));
      } catch (error) {
        checkScan(signal);
        if (i === 0) {
          if (!namesOnly && path !== "." && isPrologueError(error) && error.code === "ROOT_NOT_FOUND") {
            return !(await visit(path, true));
          }
          throw error;
        }
        if (!outOfScope(error)) incomplete = true;
        continue;
      }
      for (const entry of entries) {
        checkScan(signal);
        if (++visited % SCAN_BATCH === 0 || performance.now() - lastYield >= frameMs) {
          await yieldScan(signal);
          lastYield = performance.now();
        }
        if (!visible(entry.path)) continue;
        if (entry.kind === "dir") dirs.push(entry.path);
        else {
          const proceed = visit(entry.path, false);
          if (!(typeof proceed === "boolean" ? proceed : await proceed)) return true;
        }
      }
    }
    checkScan(signal);
    return incomplete;
  }

  return {
    async find({ glob, path, includeIgnored, signal }) {
      const active = signal ? AbortSignal.any([signal, patterns.signal]) : patterns.signal;
      const pattern = globToRegExp(glob);
      const paths: string[] = [];
      const truncated = await walk(at(path), shown(includeIgnored), active, true, file => {
        if (!pattern.test(file)) return true;
        if (paths.length >= limits.maxFindPaths) return false;
        paths.push(file);
        return true;
      });
      return { paths, truncated };
    },

    async search({ query, path, regex, includeIgnored, signal }) {
      const active = signal ? AbortSignal.any([signal, patterns.signal]) : patterns.signal;
      checkScan(active);
      if (regex) parsePattern(query);
      else if (typeof query !== "string" || !query.length) throw createPrologueError("RUNTIME_OPTIONS_INVALID", "query is required.");
      const worker = regex ? patterns.open([query], active, "s") : undefined;
      const matches: WorkspaceMatch[] = [];
      let files = 0;
      let incomplete = false;
      try {
        const stopped = await walk(at(path), shown(includeIgnored), active, false, async (file, explicit) => {
          if (files >= limits.maxSearchFiles) return false;
          files++;
          let text: string;
          try {
            ({ text } = await scanInput(host.readFile({ rootRef, path: file }), active));
          } catch (error) {
            checkScan(active);
            if (isPrologueError(error) && error.code === "WORKSPACE_NOT_TEXT") return true;
            if (explicit) throw error;
            if (!outOfScope(error)) incomplete = true;
            return true;
          }
          const accept = (line: number, offset: number, width: number) => {
            if (matches.length >= limits.maxSearchMatches) return false;
            matches.push({ path: file, line, text: excerpt(text, offset, width, limits.maxSearchExcerptChars ?? DEFAULT_SEARCH_EXCERPT) });
            return true;
          };
          if (!worker) return literal(text, query, active, accept);
          // One additional hit distinguishes a complete answer from a clipped answer.
          const hits = await worker.match(text, limits.maxSearchMatches - matches.length + 1, 0);
          for (const hit of hits) {
            if (!accept(hit.line, hit.offset, hit.width)) return false;
            if (matches.length % SCAN_BATCH === 0) await yieldScan(active);
          }
          return true;
        });
        incomplete ||= stopped;
      } finally { await worker?.close(); }
      checkScan(active);
      return { matches, ...(incomplete && { truncated: true }) };
    },
  };
}

export const DEFAULT_SEARCH_EXCERPT = 200;

function outOfScope(error: unknown): boolean {
  return isPrologueError(error) && (error.code === "ROOT_PATH_PROTECTED" || error.code === "ROOT_PATH_DENIED");
}
