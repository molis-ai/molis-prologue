/**
 * The read-only part of a fork's candidate tools, sorted: what a cache-safe fork may hold. A non-read tool is left out
 * rather than failing the fork — asking for more than a read-only fork can have is ordinary, it just does not get it.
 */
export function readOnlyForkTools(tools: readonly { readonly name: string; readonly effectKind: string }[]): readonly string[] {
  return [...new Set(tools.filter((tool) => tool.effectKind === "read").map((tool) => tool.name))]
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
