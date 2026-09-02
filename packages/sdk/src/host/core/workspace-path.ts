import { createPrologueError } from "../../kernel/core/index.js";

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
    if (segment === ".git" || segment === "node_modules") {
      throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
    }
    parts.push(segment);
  }
  return parts.length === 0 ? "." : parts.join("/");
}

export function isSkippedDir(name: string): boolean {
  return name === ".git" || name === "node_modules" || name === "dist" || name === "target";
}
