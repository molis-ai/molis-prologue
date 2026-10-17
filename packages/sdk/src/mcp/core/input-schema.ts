import { createPrologueError } from "../../kernel/core/index.js";

/** Keep the raw declaration for discovery/versioning; only the Tool validation copy loses annotations. */
export function mcpToolInputSchema(schema: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const headers = new Set<string>();
  function visit(value: unknown, depth: number, rootParameter = false): unknown {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    if (depth > 64) throw createPrologueError("MCP_PROTOCOL_UNSUPPORTED", "The tool schema exceeds supported nesting.");
    const node = value as Record<string, unknown>;
    const output = Object.create(null) as Record<string, unknown>;
    for (const [key, child] of Object.entries(node)) {
      // JSON Schema default is an annotation. It never supplies a missing call argument.
      if (key === "default") continue;
      if (key === "x-mcp-header" && rootParameter) {
        if (typeof child !== "string" || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/u.test(child)
          || typeof node.type !== "string" || !["string", "integer", "boolean"].includes(node.type)
          || headers.has(child.toLowerCase())) {
          throw createPrologueError("MCP_PROTOCOL_UNSUPPORTED", "The tool parameter header annotation is invalid.");
        }
        headers.add(child.toLowerCase());
        continue;
      }
      if (key === "properties" && child && typeof child === "object" && !Array.isArray(child)) {
        output[key] = Object.fromEntries(Object.entries(child).map(([name, item]) => [name, visit(item, depth + 1, depth === 0)]));
      } else if (key === "items") output[key] = visit(child, depth + 1);
      else if (key === "anyOf" && Array.isArray(child)) output[key] = child.map(item => visit(item, depth + 1));
      else output[key] = child;
    }
    return output;
  }
  return visit(schema, 0) as Readonly<Record<string, unknown>>;
}
