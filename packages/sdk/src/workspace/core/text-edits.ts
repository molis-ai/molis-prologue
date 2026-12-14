import { createPrologueError } from "../../kernel/core/index.js";
import type { PatchPlan, WorkspaceMutator } from "./mutate-contract.js";

export function numberedLine(number: number, line: string): string {
  return `${number} | ${line}`;
}

function copiedWindow(file: string, find: string): boolean {
  const first = Number(find.slice(0, find.indexOf(" | ")));
  if (!Number.isSafeInteger(first) || first < 1 || !find.startsWith(`${first} | `)) return false;
  const lines = file.split("\n");
  return find.split("\n").every((part, at) => {
    const line = lines[first + at - 1];
    return line !== undefined && part === numberedLine(first + at, line);
  });
}

interface Replacement {
  readonly find: string;
  readonly replace: string;
}

export interface FileEdits {
  readonly path: string;
  readonly edits: readonly Replacement[];
  readonly replaceAll?: true;
}

function invalid(message: string): never {
  throw createPrologueError("TOOL_ARGUMENTS_INVALID", message);
}

/** Every range belongs to the original file. Earlier replacements cannot create new matches. */
export function substitute(base: string, file: FileEdits): string {
  if (!Array.isArray(file.edits) || !file.edits.length || (file.replaceAll && file.edits.length !== 1)) {
    invalid("Provide one or more literal edits. replaceAll requires a single edit.");
  }
  const ranges: { start: number; end: number; text: string }[] = [];
  for (const entry of file.edits) {
    if (!entry || typeof entry.find !== "string" || !entry.find || typeof entry.replace !== "string") {
      invalid("Each edit needs a nonempty find string and a literal replacement.");
    }
    const { find, replace } = entry;
    const start = base.indexOf(find);
    if (start < 0) {
      const hint = copiedWindow(base, find)
        ? " Omit the displayed line numbers and | separators from find. No edit was applied." : "";
      invalid("That exact text is not in the file." + hint);
    }
    if (file.replaceAll) return base.split(find).join(replace);
    if (base.indexOf(find, start + 1) !== -1) {
      let scanned = 0, line = 1;
      const lines = [];
      for (let at = start; at >= 0; at = base.indexOf(find, at + 1)) {
        for (; scanned < at; scanned++) if (base.charCodeAt(scanned) === 10) line++;
        lines.push(line);
      }
      invalid(`That exact text appears ${lines.length} times, at lines ${lines.join(", ")}. Include more context so it matches once.`);
    }
    ranges.push({ start, end: start + find.length, text: replace });
  }
  ranges.sort((a, b) => a.start - b.start);
  const output = [];
  let cursor = 0;
  for (const range of ranges) {
    if (range.start < cursor) invalid("The edit ranges overlap in the original file.");
    output.push(base.slice(cursor, range.start), range.text);
    cursor = range.end;
  }
  output.push(base.slice(cursor));
  return output.join("");
}

/** No effect preparation or approval until all the file plans have passed preflight. */
export async function prepareTextEdits(
  mutator: Pick<WorkspaceMutator, "preparePatch">,
  files: readonly FileEdits[],
  signal?: AbortSignal,
): Promise<readonly PatchPlan[]> {
  const plans = [];
  const paths = new Set<string>();
  for (const file of files) {
    if (signal?.aborted) throw createPrologueError("CANCELLED", "Stopped before applying the edits.");
    if (paths.has(file.path)) invalid("List each file only once, with all its edits.");
    paths.add(file.path);
    plans.push(await mutator.preparePatch(file, signal));
  }
  return plans;
}
