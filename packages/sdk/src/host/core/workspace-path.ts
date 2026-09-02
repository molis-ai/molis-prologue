import { createPrologueError } from "../../kernel/core/index.js";

/** 受保护的元数据目录闭集。和 `workspace/` 的只读清单是同一件事的两端。 */
export const PROTECTED_SEGMENTS: readonly string[] = [".git", "node_modules", ".prologue"];

export function normalizeRelativePath(relative: string | undefined): string {
  const raw = (relative ?? ".").trim() === "" ? "." : (relative ?? ".").trim();
  if (raw.startsWith("/") || raw.startsWith("\\") || /^[A-Za-z]:[\\/]/.test(raw)) {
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
    if (PROTECTED_SEGMENTS.includes(segment)) {
      throw createPrologueError(
        "ROOT_PATH_PROTECTED",
        `"${segment}" holds engine or VCS metadata and is not readable or writable through the workspace.`,
      );
    }
    parts.push(segment);
  }
  return parts.length === 0 ? "." : parts.join("/");
}

export function isSkippedDir(name: string): boolean {
  return name === ".git" || name === "node_modules" || name === "dist" || name === "target";
}
