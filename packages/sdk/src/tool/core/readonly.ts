import { createPrologueError } from "../../kernel/core/index.js";
import type { ExactRef } from "../../kernel/core/index.js";
import type { PrologueHost, WorkspaceEntry, WorkspaceMatch } from "../../host/core/index.js";
import type { ToolSpec } from "../../model/core/index.js";

export const READONLY_TOOLS: readonly ToolSpec[] = [
  {
    name: "list",
    description: "List files and directories under a relative path in the authorized project.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Relative directory path. Defaults to the project root." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "search",
    description: "Search file contents for a query string. Returns matching lines.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Substring to find." },
        path: { type: "string", description: "Optional relative directory to search in." },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "read",
    description: "Read a UTF-8 text file at a relative path.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Relative file path." },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
];

export async function executeReadonlyTool(input: {
  host: PrologueHost;
  rootRef: ExactRef<"authorized-root">;
  name: string;
  args: Readonly<Record<string, unknown>>;
}): Promise<string> {
  if (input.name === "list") {
    const listed = await input.host.listDir({
      rootRef: input.rootRef,
      path: optionalString(input.args.path) ?? ".",
    });
    return formatEntries(listed.entries);
  }
  if (input.name === "search") {
    const query = requiredString(input.args.query, "query");
    const found = await input.host.searchFiles({
      rootRef: input.rootRef,
      query,
      path: optionalString(input.args.path) ?? ".",
    });
    return formatMatches(found.matches);
  }
  if (input.name === "read") {
    const path = requiredString(input.args.path, "path");
    const file = await input.host.readFile({ rootRef: input.rootRef, path });
    return file.text;
  }
  throw createPrologueError("TOOL_UNKNOWN", `Unknown tool: ${input.name}`);
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length < 1) {
    throw createPrologueError("TOOL_FAILED", `${field} is required.`);
  }
  return value;
}

function formatEntries(entries: readonly WorkspaceEntry[]): string {
  if (entries.length < 1) {
    return "(empty)";
  }
  return entries.map((entry) => `${entry.kind}\t${entry.path}`).join("\n");
}

function formatMatches(matches: readonly WorkspaceMatch[]): string {
  if (matches.length < 1) {
    return "(no matches)";
  }
  return matches.map((match) => `${match.path}:${match.line}:${match.text}`).join("\n");
}
