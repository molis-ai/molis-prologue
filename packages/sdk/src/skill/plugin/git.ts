import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { WorkspaceEntry } from "../../host/core/index.js";
import type { FetchedPackage, SkillFetcher, SkillSource } from "../core/index.js";

/**
 * 真去把一份 Skill 取回来。
 *
 * **命令是 Host 跑的，判断是 `skill/core` 做的。** 这一层只把两头接
 * 起来：起 `git`、把那一个引用取到一个临时目录、把文件读成文本。
 * 域代码不碰 `child_process`——那是 Host 那一侧的事。
 *
 * 和 MCP 的 stdio 传输同一个道理：**它要一份授权根**。取一份包会在
 * 这台机器上落文件、会走网络，本来就该先有人授权过。另开一条不过门
 * 的取包路径会好用得多，也正是这套东西不许有的那种路径。
 */

/** 这一层要 Host 的哪几件事。**只要这三样。** */
export interface SkillFetchPort {
  runCommand(request: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly executable: string;
    readonly argv: readonly string[];
    readonly cwd: string;
    readonly envAllowlist: readonly string[];
    readonly timeoutMs: number;
  }): Promise<{
    readonly exitCode: number | undefined;
    readonly stdout: string;
    readonly stderr: string;
    readonly timedOut: boolean;
  }>;
  listDir(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly path: string;
  }): Promise<{ readonly entries: readonly WorkspaceEntry[] }>;
  readFile(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly path: string;
  }): Promise<{ readonly path: string; readonly text: string }>;
}

/**
 * 取包时透传的环境变量：找得到 `git`、读得到用户配置、走得通企业代理
 * 与 SSH agent。**只透传这几个名字**；动态库注入（`LD_*` / `DYLD_*`）、
 * `NODE_OPTIONS` 与 `GIT_*` 执行钩子一律不在名单里，Host 那一侧还会
 * 再按硬名单剥一遍。仓库自带的 hook 由 `SAFE_GIT_FLAGS` 关掉。
 */
const GIT_ENV: readonly string[] = Object.freeze([
  "PATH",
  "HOME",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "http_proxy",
  "https_proxy",
  "no_proxy",
  "SSH_AUTH_SOCK",
]);

/** 看起来像一个短提交号：服务端一般不许按短 SHA 浅取，要先取全再检出。 */
const SHORT_SHA = /^[0-9a-f]{4,39}$/i;

const DEFAULT_TIMEOUT_MS = 120_000;

function assertOk(
  receipt: { readonly exitCode: number | undefined; readonly stderr: string; readonly timedOut: boolean },
  what: string,
): void {
  if (receipt.timedOut) {
    throw createPrologueError("SKILL_FETCH_FAILED", `${what} timed out.`);
  }
  if (receipt.exitCode !== 0) {
    throw createPrologueError(
      "SKILL_FETCH_FAILED",
      `${what} failed (exit ${receipt.exitCode ?? "none"}): ${receipt.stderr.slice(0, 400)}`,
    );
  }
}

/**
 * 一份包最深挖到几层。
 *
 * 不是为了防谁——是因为**没有底的递归会把一个符号链接环走成死循环**，
 * 而那看起来和「取包很慢」一模一样。
 */
const MAX_DEPTH = 8;

const SAFE_GIT_FLAGS: readonly string[] = Object.freeze([
  "-c", "core.hooksPath=/dev/null",
  "-c", "core.fsmonitor=false",
  "-c", "core.symlinks=false",
  "-c", "protocol.ext.allow=never",
]);

function assertSafeGitSource(repository: string, subdirectory: string | undefined): void {
  const repo = repository.trim();
  if (repo.length === 0 || repo.startsWith("-") || /[\0\r\n]/.test(repo) || /^(?:ext|fd|remote)::/i.test(repo)) {
    throw createPrologueError("SKILL_FETCH_FAILED", "That git repository specifier is not allowed.");
  }
  if (subdirectory !== undefined) {
    if (
      subdirectory.trim().length === 0 ||
      subdirectory.startsWith("/") ||
      subdirectory.startsWith("\\") ||
      subdirectory.includes("\\") ||
      subdirectory.includes("\0") ||
      (subdirectory.length >= 2 && subdirectory[1] === ":") ||
      subdirectory.split("/").some((part) => part === "" || part === "." || part === ".." || part.toLowerCase() === ".git")
    ) {
      throw createPrologueError("SKILL_FETCH_FAILED", "That skill subdirectory is invalid.");
    }
  }
}

async function collect(
  port: SkillFetchPort,
  rootRef: ExactRef<"authorized-root">,
  at: string,
  base: string,
  limits: { readonly maxFiles: number; readonly maxBytes: number },
  into: { path: string; text: string }[],
  depth: number,
  bytes: { total: number },
): Promise<void> {
  if (depth > MAX_DEPTH) {
    throw createPrologueError("SKILL_PACKAGE_TOO_LARGE", `That package nests deeper than ${MAX_DEPTH} directories.`);
  }
  const { entries } = await port.listDir({ rootRef, path: at });
  for (const entry of entries) {
    const name = entry.path.slice(entry.path.lastIndexOf("/") + 1);
    if (name.toLowerCase() === ".git") {
      continue;
    }
    const here = base === "" ? entry.path : entry.path.slice(base.length + 1);
    if (entry.kind === "dir") {
      await collect(port, rootRef, entry.path, base, limits, into, depth + 1, bytes);
      continue;
    }
    if (into.length >= limits.maxFiles) {
      throw createPrologueError(
        "SKILL_PACKAGE_TOO_LARGE",
        `That package has more than ${limits.maxFiles} files.`,
      );
    }
    const file = await port.readFile({ rootRef, path: entry.path });
    bytes.total += new TextEncoder().encode(file.text).byteLength;
    if (bytes.total > limits.maxBytes) {
      throw createPrologueError(
        "SKILL_PACKAGE_TOO_LARGE",
        `That package is larger than ${limits.maxBytes} bytes.`,
      );
    }
    into.push({ path: here, text: file.text });
  }
}

export function createGitSkillFetcher(input: {
  readonly port: SkillFetchPort;
  readonly workRoot: ExactRef<"authorized-root">;
  readonly stagingDir: string;
  readonly timeoutMs?: number;
}): SkillFetcher {
  const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return async (source: SkillSource, limits): Promise<FetchedPackage> => {
    const files: { path: string; text: string }[] = [];
    const bytes = { total: 0 };
    if (source.kind === "directory") {
      await collect(input.port, input.workRoot, source.path, source.path, limits, files, 0, bytes);
    } else {
      assertSafeGitSource(source.repository, source.subdirectory);
      const into = input.stagingDir;
      const git = (argv: readonly string[], cwd: string) =>
        input.port.runCommand({
          rootRef: input.workRoot,
          executable: "git",
          argv: [...SAFE_GIT_FLAGS, ...argv],
          cwd,
          envAllowlist: GIT_ENV,
          timeoutMs,
        });
      assertOk(await git(["init", "--quiet", "--", into], "."), "git init");
      // 先按引用浅取：提交、分支、标签都走这一条。
      const shallow = await git(["fetch", "--depth", "1", "--no-tags", "--quiet", "--", source.repository, source.commit], into);
      let checkout = "FETCH_HEAD";
      if (shallow.exitCode !== 0 && !shallow.timedOut && SHORT_SHA.test(source.commit)) {
        // 短 SHA 浅取不到：取回全部分支，再按短号检出。
        assertOk(
          await git(["fetch", "--no-tags", "--quiet", "--", source.repository, "+refs/heads/*:refs/remotes/source/*"], into),
          `fetching ${source.commit}`,
        );
        checkout = source.commit;
      } else {
        assertOk(shallow, `fetching ${source.commit.slice(0, 40)}`);
      }
      assertOk(await git(["checkout", "--quiet", "--force", checkout], into), "checking out that ref");
      const from = source.subdirectory === undefined ? into : `${into}/${source.subdirectory}`;
      await collect(input.port, input.workRoot, from, from, limits, files, 0, bytes);
    }
    return { files: Object.freeze(files) };
  };
}
