import { createPrologueError, hitsHardSensitive } from "../../kernel/core/index.js";

/**
 * 受保护的元数据目录闭集。和 `workspace/` 的只读清单（`READ_ONLY_METADATA`）是同一件事的两端。
 * `.prologue`、`.claude`、`.husky` 是项目自己的配置，不在此列（`W-02`）。
 */
export const PROTECTED_SEGMENTS: readonly string[] = [".git", "node_modules"];

/** 这一次是读、写，还是隔离命令点名要删改的路径（`rm` / `rmdir` / `chmod` 的操作数）。写的规则最严。 */
export type PathAccess = "read" | "write" | "command";

/**
 * 路径里第一段被保护的元数据；没有就是 `undefined`。
 *
 * **写**：两样一律不碰——能改 `.git` 就等于能改版本库本身和下一次 git 跑什么。
 * **读**另放开两处：`node_modules/` 里的东西（`.d.ts`、`package.json`，看依赖的真实签名要它），
 * 和 `.git/HEAD`（当前分支）。`.git` 里别的（`config` 可能带凭证、`objects/` 是对象库）照旧连读也不行（`HP-17`）。
 * **命令**能改工作区自己的 `node_modules`（重装依赖先删它），`.git` 照旧不碰。
 */
export function protectedSegmentOf(parts: readonly string[], access: PathAccess): string | undefined {
  for (let index = 0; index < parts.length; index += 1) {
    const segment = parts[index] as string;
    const lower = segment.toLowerCase();
    if (!PROTECTED_SEGMENTS.includes(lower)) continue;
    if (access !== "write" && lower === "node_modules") continue;
    if (access === "read") {
      if (lower === ".git" && index === parts.length - 2 && parts[index + 1] === "HEAD") continue;
    }
    return segment;
  }
  return undefined;
}

export function protectedPathError(segment: string, access: PathAccess) {
  return createPrologueError(
    "ROOT_PATH_PROTECTED",
    access === "read"
      ? `"${segment}" holds engine or VCS metadata and is not readable through the workspace.`
      : `"${segment}" holds engine or VCS metadata and is not writable through the workspace.`,
  );
}

/** Win32 device aliases, streams and ignored suffixes cannot name ordinary workspace files. */
export function windowsFileSegment(segment: string): boolean {
  const stem = segment.split(".", 1)[0]!.trimEnd();
  return !/[<>:"|?*\u0000-\u001f]|[. ]$/.test(segment)
    && !/^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[1-9¹²³])$/i.test(stem);
}

export function normalizeRelativePath(relative: string | undefined, access: PathAccess = "write"): string {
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
    parts.push(segment);
  }
  // 受保护的元数据（见 `protectedSegmentOf`）。**理由要诚实**：这条路径在根里，它是被保护的，不是「越根」。
  const held = protectedSegmentOf(parts, access);
  if (held !== undefined) throw protectedPathError(held, access);
  const joined = parts.join("/");
  // Removing dot and empty segments can expose a drive or whitespace at the root.
  // The canonical path must not change when handed to the Host for resolution.
  if (joined[1] === ":" || joined.trim() !== joined) {
    throw createPrologueError("ROOT_PATH_DENIED", "This path does not name a stable location inside the authorized root.");
  }
  // 硬敏感路径在规范化阶段即拦截（`C-03`），避免新建尚不存在的 `.env` / `.ssh/id_rsa` 绕过 `realpath` 检查。
  if (parts.length > 0 && hitsHardSensitive(joined)) {
    throw createPrologueError(
      "ROOT_PATH_PROTECTED",
      "That path resolves to a credential file and is not reachable through the workspace.",
    );
  }
  return parts.length === 0 ? "." : joined;
}
