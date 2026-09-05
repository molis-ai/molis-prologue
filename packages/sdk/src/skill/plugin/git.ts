import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { WorkspaceEntry } from "../../host/core/index.js";
import type { FetchedPackage, SkillFetcher, SkillSource } from "../core/index.js";

/**
 * 真去把一份 Skill 取回来。
 *
 * **命令是 Host 跑的，判断是 `skill/core` 做的。** 这一层只把两头接
 * 起来：起 `git`、把那一次提交取到一个临时目录、把文件读成文本。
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
 * 取包时**不给任何环境变量**。
 *
 * 一次 `git clone` 用不着它们，而名单里放什么都等于把它交到一段我们
 * 没读过的钩子手里——`git` 会跑仓库自带的 hook。
 */
const NO_ENV: readonly string[] = Object.freeze([]);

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

async function collect(
  port: SkillFetchPort,
  rootRef: ExactRef<"authorized-root">,
  at: string,
  base: string,
  limits: { readonly maxFiles: number; readonly maxBytes: number },
  into: { path: string; text: string }[],
  depth: number,
): Promise<void> {
  if (depth > MAX_DEPTH) {
    throw createPrologueError("SKILL_PACKAGE_TOO_LARGE", `That package nests deeper than ${MAX_DEPTH} directories.`);
  }
  const { entries } = await port.listDir({ rootRef, path: at });
  for (const entry of entries) {
    /*
     * `entry.path` 是**相对授权根**的，不是相对 `at` 的——所以包内路径
     * 要把 base 那一截去掉。拼 `at + name` 会在子目录里拼出重复的一段。
     */
    const name = entry.path.slice(entry.path.lastIndexOf("/") + 1);
    // `.git` 不进包：它是取包过程的残渣，不是这份 Skill 的内容。
    if (name === ".git") {
      continue;
    }
    const here = base === "" ? entry.path : entry.path.slice(base.length + 1);
    if (entry.kind === "dir") {
      await collect(port, rootRef, entry.path, base, limits, into, depth + 1);
      continue;
    }
    if (into.length >= limits.maxFiles) {
      /*
       * **边取边判上界。**
       *
       * 全取完再说「太大了」的话，那些字节已经读进内存了——上界就只是
       * 一句事后评论。
       */
      throw createPrologueError(
        "SKILL_PACKAGE_TOO_LARGE",
        `That package has more than ${limits.maxFiles} files.`,
      );
    }
    const file = await port.readFile({ rootRef, path: entry.path });
    into.push({ path: here, text: file.text });
  }
}

/**
 * 造一个取包器。
 *
 * `workRoot` 是取到哪儿去——一个**已经授权过的**根。取包本身不申请
 * 新权限：能取的地方就是人已经点过头的地方。
 */
export function createGitSkillFetcher(input: {
  readonly port: SkillFetchPort;
  readonly workRoot: ExactRef<"authorized-root">;
  /** 取到 `workRoot` 下的哪个目录。同一个 id 取两次会**先清掉上一次**。 */
  readonly stagingDir: string;
  readonly timeoutMs?: number;
}): SkillFetcher {
  const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return async (source: SkillSource, limits): Promise<FetchedPackage> => {
    const files: { path: string; text: string }[] = [];
    if (source.kind === "directory") {
      await collect(input.port, input.workRoot, source.path, source.path, limits, files, 0);
    } else {
      const into = input.stagingDir;
      /*
       * **取的是那一次提交,不是那个分支。**
       *
       * 先建空仓库再 `fetch <sha>`，而不是 `clone --branch`：后者拿到
       * 的是「此刻分支指到哪儿」，而人点头点的是那一次提交。
       *
       * `--depth 1` 是为了不把整部历史拉下来；`--no-tags` 同理。
       */
      assertOk(
        await input.port.runCommand({
          rootRef: input.workRoot,
          executable: "git",
          argv: ["init", "--quiet", into],
          cwd: ".",
          envAllowlist: NO_ENV,
          timeoutMs,
        }),
        "git init",
      );
      assertOk(
        await input.port.runCommand({
          rootRef: input.workRoot,
          executable: "git",
          argv: ["fetch", "--depth", "1", "--no-tags", "--quiet", source.repository, source.commit],
          cwd: into,
          envAllowlist: NO_ENV,
          timeoutMs,
        }),
        `fetching ${source.commit.slice(0, 12)}`,
      );
      assertOk(
        await input.port.runCommand({
          rootRef: input.workRoot,
          executable: "git",
          argv: ["checkout", "--quiet", "FETCH_HEAD"],
          cwd: into,
          envAllowlist: NO_ENV,
          timeoutMs,
        }),
        "checking out that commit",
      );
      const from = source.subdirectory === undefined ? into : `${into}/${source.subdirectory}`;
      await collect(input.port, input.workRoot, from, from, limits, files, 0);
    }

    let bytes = 0;
    for (const file of files) {
      bytes += file.text.length;
      if (bytes > limits.maxBytes) {
        throw createPrologueError(
          "SKILL_PACKAGE_TOO_LARGE",
          `That package is larger than ${limits.maxBytes} bytes.`,
        );
      }
    }
    return { files: Object.freeze(files) };
  };
}
