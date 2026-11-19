import { createPrologueError } from "../../kernel/core/index.js";

/** 受保护的元数据目录闭集。和 `workspace/` 的只读清单是同一件事的两端。 */
export const PROTECTED_SEGMENTS: readonly string[] = [".git", "node_modules", ".prologue"];

export function isProtectedSegment(segment: string): boolean {
  const lower = segment.toLowerCase();
  return PROTECTED_SEGMENTS.includes(lower);
}

export function normalizeRelativePath(relative: string | undefined): string {
  const raw = (relative ?? ".").trim() === "" ? "." : (relative ?? ".").trim();
  if (raw.startsWith("/") || raw.startsWith("\\") || (raw.length >= 2 && raw[1] === ":")) {
    throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
  }
  const parts: string[] = [];
  for (const segment of raw.replaceAll("\\", "/").split("/")) {
    if (segment === "" || segment === ".") {
      continue;
    }
    if (segment === "..") {
      throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
    }
    // 受保护的元数据：能改它们就等于能改执行本身，而 `.git/config`
    // 这类文件还可能带凭证。所以连读也不放行——但**理由要诚实**：
    // 这条路径在根里，它是被保护的，不是「越根」。
    if (isProtectedSegment(segment)) {
      throw createPrologueError(
        "ROOT_PATH_PROTECTED",
        `"${segment}" holds engine or VCS metadata and is not readable or writable through the workspace.`,
      );
    }
    parts.push(segment);
  }
  return parts.length === 0 ? "." : parts.join("/");
}

/**
 * 递归走目录时**为了不炸**跳过的那几个。
 *
 * **这不是忽略规则。** 忽略是策略（可配，外加一份配不掉的硬敏感
 * 名单），归 `context` 那一侧；这里只是一次全树遍历的自我保护——
 * 走进 `node_modules` 会让一次检索变成几十万次 stat。
 *
 * 所以它**只用在检索的递归里**，不用在列举上：列举是一层，不会炸，
 * 该不该看见由规则说。
 */
export function isSkippedDir(name: string): boolean {
  const lower = name.toLowerCase();
  return lower === ".git" || lower === ".prologue" || lower === "node_modules" || lower === "dist" || lower === "target";
}
