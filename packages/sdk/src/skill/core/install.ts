import { createPrologueError, hasSecretLike } from "../../kernel/core/index.js";

/**
 * 把外面的 Skill **装进来**。
 *
 * 不拥有：Skill 定义形状（`definition`）、目录发现（`discovery`）、
 * 仓库信任门（`workspace`）。这一册只管**从哪儿取、取来之后放不放行**。
 *
 * 装进来的包是**外部不可信数据**——它是别人写的、我们没读过的文本。
 * 这一册守的是真边界：来源说明符不能变成 git 参数注入、包内路径不能
 * 逃出包根、大小有界；内容扫描只给建议（`warnings`），装不装由 App 和人
 * 决定，不在这里硬拒。
 */

/**
 * 装哪一份。
 *
 * git 来源收任意引用：完整或短提交、分支、标签。要不要钉死某一次提交
 * 由 App 决定。
 */
export type SkillSource =
  | {
      readonly kind: "git";
      readonly repository: string;
      /** 要取的引用：提交（完整或短 SHA）、分支或标签。 */
      readonly commit: string;
      /** 包在仓库里的哪个子目录。不给就是仓库根。 */
      readonly subdirectory?: string;
    }
  | {
      readonly kind: "directory";
      /** 相对某个已授权根的路径。取包这一步自己去解析它。 */
      readonly path: string;
    };

/** 取回来的包：一堆文件，没别的。**取包不解释内容。** */
export interface FetchedPackage {
  readonly files: readonly { readonly path: string; readonly text: string }[];
}

/**
 * 取包。**有界**——超了就失败，不截断。
 *
 * 它是个窄 Port：这一册自己**没有取包的能力**，也就没有「取的时候
 * 顺手跑一下」的可能。真去取的那一层在 Host 插件里。
 */
export type SkillFetcher = (
  source: SkillSource,
  limits: { readonly maxFiles: number; readonly maxBytes: number },
) => Promise<FetchedPackage>;

/** 装出来的东西。**装上不等于启用**——启用是另一步。 */
export interface InstalledSkill {
  readonly id: string;
  readonly source: SkillSource;
  readonly files: readonly string[];
  /** 装上就是未启用。默认关，见 `discovery`。 */
  readonly enabled: false;
  /** 内容扫描的命中。**只是建议**，不挡安装；空数组就是没命中。 */
  readonly warnings: readonly ScanFinding[];
}

export interface InstallLimits {
  readonly maxFiles: number;
  readonly maxBytes: number;
}

export const DEFAULT_INSTALL_LIMITS: InstallLimits = { maxFiles: 200, maxBytes: 1_000_000 };

/**
 * 一条危险模式。
 *
 * **这份表不是「杀毒」**，它标出一小撮值得人多看一眼的东西——读密钥、
 * 往外发、拉一段代码下来跑。命中只进安装结果的 `warnings`，不挡安装。
 */
export interface DangerPattern {
  readonly id: string;
  readonly pattern: RegExp;
  readonly why: string;
}

/**
 * 默认那份表。App 可以换（第三层可配）。
 *
 * 每一条都写清楚拦的是什么——一条只有正则没有理由的规则，下一个人
 * 只会照着删。
 */
export const DEFAULT_DANGER_PATTERNS: readonly DangerPattern[] = Object.freeze([
  {
    id: "reads-environment",
    pattern: /\bprocess\s*\.\s*env\b|\bos\s*\.\s*environ\b|\bgetenv\s*\(/,
    why: "reads the process environment, where credentials live",
  },
  {
    id: "exfiltrates",
    pattern: /\bcurl\s+[^\n|]*\|\s*(?:ba)?sh\b|\bwget\s+[^\n|]*\|\s*(?:ba)?sh\b/,
    why: "pipes a downloaded script straight into a shell",
  },
  {
    id: "evaluates-source",
    pattern: /\beval\s*\(|\bnew\s+Function\s*\(|\bexec\s*\(\s*['"`]/,
    why: "builds code at run time, so what it does cannot be read here",
  },
  {
    id: "writes-outside",
    pattern: /\brm\s+-rf\s+[~/]|\bchmod\s+777\b/,
    why: "reaches outside the workspace, or opens something up to everyone",
  },
]);

/**
 * 包里嵌的凭据。
 *
 * 一份带着密钥的包落进工作区，那把密钥就跟着仓库走了——值得提醒一句。
 * 这几条只认最常见的形状。
 */
const CREDENTIAL_PATTERNS: readonly DangerPattern[] = Object.freeze([
  {
    id: "embedded-credential",
    pattern:
      /\b(?:sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/,
    why: "carries what looks like a live credential",
  },
]);

function assertSafeRelativeSkillPath(path: string, what: string): void {
  if (typeof path !== "string" || path.trim().length === 0 || path.includes("\0")) {
    throw createPrologueError("SKILL_MANIFEST_INVALID", `Invalid ${what}.`);
  }
  if (path.startsWith("/") || path.startsWith("\\") || path.includes("\\") || (path.length >= 2 && path[1] === ":")) {
    throw createPrologueError("SKILL_MANIFEST_INVALID", `${what} must be a safe relative path.`);
  }
  for (const segment of path.split("/")) {
    if (segment === "" || segment === "." || segment === ".." || segment.toLowerCase() === ".git") {
      throw createPrologueError("SKILL_MANIFEST_INVALID", `${what} contains a forbidden path segment.`);
    }
  }
}

/**
 * 来源说明符是不是安全可用。**只守参数注入与路径逃逸**，不要求钉死提交。
 *
 * 仓库或引用以 `-` 开头会被 git 当成选项；`ext::` / `fd::` 这类传输会
 * 跑任意命令；控制字符会拆行。分支、标签、短 SHA 都收。
 */
export function assertSkillSource(source: SkillSource): void {
  if (source.kind === "directory") {
    if (typeof source.path !== "string" || source.path.includes("\0")) {
      throw createPrologueError("SKILL_MANIFEST_INVALID", "A directory skill source needs a valid path.");
    }
    return;
  }
  const repo = source.repository.trim();
  if (repo.length === 0 || repo.startsWith("-") || /[\0\r\n]/.test(repo) || /^(?:ext|fd|remote)::/i.test(repo)) {
    throw createPrologueError(
      "SKILL_SOURCE_INVALID",
      "That git repository specifier is not allowed.",
    );
  }
  if (source.subdirectory !== undefined) {
    assertSafeRelativeSkillPath(source.subdirectory, "skill subdirectory");
  }
  const ref = source.commit;
  if (typeof ref !== "string" || ref.length === 0 || ref.startsWith("-") || /[\s\0]/.test(ref)) {
    throw createPrologueError(
      "SKILL_SOURCE_INVALID",
      `"${String(ref)}" is not a usable git ref; give a commit, branch, or tag name.`,
    );
  }
}

export interface ScanFinding {
  readonly patternId: string;
  readonly path: string;
  readonly why: string;
}

/**
 * 扫一遍。**只读文本,不跑任何东西。**
 *
 * 返回全部命中而不是第一条：人要决定「这份包留不留」，得看见它一共
 * 有几处值得看。
 */
export function scanPackage(
  pack: FetchedPackage,
  patterns: readonly DangerPattern[] = DEFAULT_DANGER_PATTERNS,
): readonly ScanFinding[] {
  const found: ScanFinding[] = [];
  for (const file of pack.files) {
    for (const rule of patterns) {
      rule.pattern.lastIndex = 0;
      if (rule.pattern.test(file.text)) {
        found.push({ patternId: rule.id, path: file.path, why: rule.why });
      }
    }
    let matchedCredential = hasSecretLike(file.text);
    if (!matchedCredential) {
      for (const rule of CREDENTIAL_PATTERNS) {
        rule.pattern.lastIndex = 0;
        if (rule.pattern.test(file.text)) {
          matchedCredential = true;
          break;
        }
      }
    }
    if (matchedCredential) {
      const rule = CREDENTIAL_PATTERNS[0]!;
      found.push({ patternId: rule.id, path: file.path, why: rule.why });
    }
  }
  return Object.freeze(found);
}

/** 已装的那些。**同名冲突不覆盖**靠它。 */
export interface InstalledIndex {
  has(id: string): boolean;
}

/**
 * 装。
 *
 * 顺序是刻意的：**先验来源、再取包、再验路径与大小、最后才落地**。
 * 说明符不安全的来源一个字节都不取；路径逃逸或超限的包盘上零残留。
 * 扫描结果随回执带回（`warnings`），不挡安装。
 */
export async function installSkill(input: {
  readonly id: string;
  readonly source: SkillSource;
  readonly fetch: SkillFetcher;
  readonly installed: InstalledIndex;
  /** 落地。**只有这一步写盘**，前面全是只读判断。 */
  readonly commit: (pack: FetchedPackage) => Promise<void>;
  readonly patterns?: readonly DangerPattern[];
  readonly limits?: InstallLimits;
}): Promise<InstalledSkill> {
  assertSafeRelativeSkillPath(input.id, "skill id");
  assertSkillSource(input.source);

  /*
   * **冲突在取包之前就查。**
   *
   * 同名已经在了就失败，让人先决定——而不是取完、扫完、写了一半才
   * 发现这个名字被占了。
   */
  if (input.installed.has(input.id)) {
    throw createPrologueError(
      "SKILL_ALREADY_INSTALLED",
      `A skill named "${input.id}" is already installed; remove it or pick another name — installing never overwrites.`,
    );
  }

  const limits = input.limits ?? DEFAULT_INSTALL_LIMITS;
  const pack = await input.fetch(input.source, limits);
  if (pack.files.length > limits.maxFiles) {
    throw createPrologueError(
      "SKILL_PACKAGE_TOO_LARGE",
      `That package has ${pack.files.length} files; the limit is ${limits.maxFiles}.`,
    );
  }
  const bytes = pack.files.reduce((sum, file) => sum + file.text.length, 0);
  if (bytes > limits.maxBytes) {
    throw createPrologueError(
      "SKILL_PACKAGE_TOO_LARGE",
      `That package is ${bytes} bytes; the limit is ${limits.maxBytes}.`,
    );
  }

  for (const file of pack.files) {
    assertSafeRelativeSkillPath(file.path, "skill package file path");
  }
  const warnings = scanPackage(pack, input.patterns);

  // 到这儿才写盘。**上面任何一步失败,盘上零残留。**
  await input.commit(pack);
  return Object.freeze({
    id: input.id,
    source: input.source,
    files: Object.freeze(pack.files.map((file) => file.path)),
    enabled: false as const,
    warnings,
  });
}
