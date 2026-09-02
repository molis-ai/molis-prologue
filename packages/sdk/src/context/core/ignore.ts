/**
 * 忽略规则：哪些路径**默认**不进搜索和读取集合。写法类似 gitignore。
 *
 * 被忽略不等于「磁盘上没有」，只是默认看不见。
 */
export interface IgnoreRules {
  /** 这条路径默认可见吗。 */
  isVisible(relativePath: string): boolean;
  /** 为什么不可见。可见时 `undefined`。 */
  hiddenBecause(relativePath: string): string | undefined;
}

/**
 * 硬敏感路径。**即使被误写进允许名单也不进默认集合**——
 * 一份写错的配置不该让 `.env` 或私钥进模型上下文。
 */
export const HARD_SENSITIVE = [
  ".env",
  ".env.local",
  ".npmrc",
  "id_rsa",
  "id_ed25519",
  ".pem",
  ".p12",
  "credentials",
  ".aws",
  ".ssh",
] as const;

const DEFAULT_IGNORED = [
  "node_modules",
  "dist",
  "build",
  "target",
  ".git",
  "coverage",
  ".next",
  ".turbo",
  "__pycache__",
] as const;

function segments(relativePath: string): readonly string[] {
  return relativePath.replace(/^\.\//, "").split("/").filter((part) => part !== "" && part !== ".");
}

function hitsHardSensitive(relativePath: string): boolean {
  const parts = segments(relativePath);
  return parts.some((part) =>
    HARD_SENSITIVE.some((pattern) =>
      pattern.startsWith(".") && !pattern.includes("/")
        ? part === pattern || part.endsWith(pattern)
        : part === pattern,
    ),
  );
}

/** 一行 gitignore 式规则。只支持目录名、后缀和 `*` 通配——不做完整 glob。 */
function lineMatches(pattern: string, relativePath: string): boolean {
  const clean = pattern.trim().replace(/\/+$/, "");
  if (clean === "" || clean.startsWith("#")) {
    return false;
  }
  const parts = segments(relativePath);
  if (!clean.includes("/") && !clean.includes("*")) {
    return parts.includes(clean);
  }
  const escaped = clean.replaceAll(".", "\\.").replaceAll("*", "[^/]*");
  const anchored = clean.startsWith("/") ? `^${escaped.slice(1)}` : `(^|/)${escaped}`;
  return new RegExp(`${anchored}($|/)`).test(parts.join("/"));
}

export function createIgnoreRules(input: {
  /** 忽略文件里的行。 */
  readonly patterns?: readonly string[];
  /** 用户或开始输入显式点名的路径。**盖不过硬敏感。** */
  readonly explicitlyAllowed?: readonly string[];
} = {}): IgnoreRules {
  const patterns = [...DEFAULT_IGNORED, ...(input.patterns ?? [])];
  const allowed = input.explicitlyAllowed ?? [];

  const reason = (relativePath: string): string | undefined => {
    // 硬敏感先判，且**在允许名单之前**——写错的名单盖不过它。
    if (hitsHardSensitive(relativePath)) {
      return "this path is always excluded as hard-sensitive";
    }
    if (allowed.some((name) => relativePath === name || relativePath.startsWith(`${name}/`))) {
      return undefined;
    }
    const hit = patterns.find((pattern) => lineMatches(pattern, relativePath));
    return hit === undefined ? undefined : `ignored by rule "${hit}"`;
  };

  return {
    isVisible: (relativePath) => reason(relativePath) === undefined,
    hiddenBecause: reason,
  };
}
