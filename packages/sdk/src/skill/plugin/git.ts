import { createPrologueError, redactPublicText, type ExactRef } from "../../kernel/core/index.js";
import type { WorkspaceEntry } from "../../host/core/index.js";
import type { FetchedPackage, SkillFetcher, SkillSource } from "../core/index.js";
import { assertGitTargetPublic, type GitEgress } from "./git-target.js";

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
 * 取包时透传的环境变量：找得到 `git`（`PATH`）、走得通企业代理。**只透传
 * 这几个名字**——不给 `HOME`（用户的 git 配置与凭据助手不进来），也不给
 * 任何 `GIT_*`（`GIT_SSH_COMMAND`、`GIT_CONFIG_*` 之类能改执行方式的变量）。
 * Host 那一侧还会按硬名单再剥一遍（`LD_*` / `DYLD_*` / `NODE_OPTIONS` /
 * `SSH_AUTH_SOCK` / `GITHUB_*` / 各种 `*_TOKEN` 等），所以经 SSH agent 的
 * 私有仓库认证目前不支持。仓库自带的 hook 由 `SAFE_GIT_FLAGS` 关掉。
 */
const GIT_ENV: readonly string[] = Object.freeze([
  "PATH",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "http_proxy",
  "https_proxy",
  "no_proxy",
]);

/** 看起来像一个短提交号。 */
const SHORT_SHA = /^[0-9a-f]{4,39}$/i;

/** 服务端不认这个 want（短 SHA 浅取不到）时 git 说的话。网络、认证失败不在其中。 */
const WANT_REFUSED = /couldn't find remote ref|no such remote ref|not our ref|unadvertised object/i;

const DEFAULT_TIMEOUT_MS = 120_000;

function assertOk(
  receipt: { readonly exitCode: number | undefined; readonly stderr: string; readonly timedOut: boolean },
  what: string,
): void {
  if (receipt.timedOut) {
    throw createPrologueError("SKILL_FETCH_FAILED", `${what} timed out.`);
  }
  if (receipt.exitCode !== 0) {
    // 先全量脱敏再截断：避免含凭据 URL 或本机路径跨 400 字边界漏出半截明文。
    const safeStderr = redactPublicText(receipt.stderr).slice(0, 400);
    throw createPrologueError(
      "SKILL_FETCH_FAILED",
      `${what} failed (exit ${receipt.exitCode ?? "none"}): ${safeStderr}${
        NEEDS_AUTH.test(receipt.stderr) ? ` ${PRIVATE_REPO_HINT}` : ""
      }`,
    );
  }
}

/** git 说「要认证 / 认证没过」时的几种说法。 */
const NEEDS_AUTH = /permission denied|authentication failed|could not read (?:username|password)|terminal prompts disabled|host key verification failed|repository not found/i;

/** 私有仓库怎么办：说给人听的那一句。 */
const PRIVATE_REPO_HINT =
  "Private skill repositories must be fetched over HTTPS with a credential the app provides; SSH-agent authentication is not supported.";

/**
 * 一份包最深挖到几层。
 *
 * 不是为了防谁——是因为**没有底的递归会把一个符号链接环走成死循环**，
 * 而那看起来和「取包很慢」一模一样。
 */
const MAX_DEPTH = 8;

/**
 * 每一条 git 命令都带：仓库自带 hook、fsmonitor、符号链接、子模块和 LFS
 * 过滤器都不跑；传输只开 https / ssh，本地路径（`file`）只在人点名的那
 * 一层可用（`user`：子模块之类引出的不算），`ext::` / `foo::addr` 这类会
 * 跑命令的远端助手一律不开。
 *
 * 外面的 git 配置也进不来：不透传 `HOME` / `XDG_CONFIG_HOME`，用户级
 * 配置（`~/.gitconfig` 里的 `url.*.insteadOf`、`core.sshCommand`、
 * `credential.helper`）git 根本找不到；系统级配置里的凭据助手与
 * `core.sshCommand` 由下面两条覆盖成空 / 默认。
 */
const SAFE_GIT_FLAGS: readonly string[] = Object.freeze([
  "-c", "core.hooksPath=/dev/null",
  "-c", "core.fsmonitor=false",
  "-c", "core.symlinks=false",
  "-c", "submodule.recurse=false",
  "-c", "filter.lfs.smudge=",
  "-c", "filter.lfs.process=",
  "-c", "filter.lfs.required=false",
  "-c", "protocol.allow=never",
  "-c", "protocol.https.allow=always",
  "-c", "protocol.ssh.allow=always",
  "-c", "protocol.file.allow=user",
  "-c", "credential.helper=",
  "-c", "core.sshCommand=ssh",
  // 重定向一跳都不跟：跳到哪儿这里核不了，干脆不跳。
  "-c", "http.followRedirects=false",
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
  /**
   * git 自己连网、不经 Host 出网通道，所以连之前要核地址（见 `git-target`）。
   * **必填**：没有它就无从判断要连的主机是不是内网。
   */
  readonly egress: GitEgress;
}): SkillFetcher {
  /*
   * **本机来源（绝对 / 相对路径、`file://`）由 git 直接读，不过 Host 的路径闸。**
   * 只传 App 自己选定的本机路径；绝不转发从不可信处拿到的本机路径（目录
   * 列表、场景包声明、模型输出）。需要按授权根读的，用 `kind: "directory"`。
   */
  const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  /** 同一取包器的暂存目录串行复用，避免并发拉取互相污染 `stagingDir`。 */
  let stagingTail: Promise<void> = Promise.resolve();
  const seriallyInStaging = async <T>(work: () => Promise<T>): Promise<T> => {
    const prev = stagingTail;
    let release!: () => void;
    stagingTail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      return await work();
    } finally {
      release();
    }
  };
  return async (source: SkillSource, limits): Promise<FetchedPackage> => {
    const files: { path: string; text: string }[] = [];
    const bytes = { total: 0 };
    if (source.kind === "directory") {
      await collect(input.port, input.workRoot, source.path, source.path, limits, files, 0, bytes);
    } else {
      assertSafeGitSource(source.repository, source.subdirectory);
      // 地址不过闸就一次 git 都不起，也就没有一段连接错误可回显。
      await assertGitTargetPublic(source.repository, input.egress);
      await seriallyInStaging(async () => {
        const into = input.stagingDir.replace(/\/+$/, "") || ".";
        const resetDir = `${into}/.prologue-reset`;
        const dotGit = `${into}/.git`;
        const git = (argv: readonly string[], cwd: string) =>
          input.port.runCommand({
            rootRef: input.workRoot,
            executable: "git",
            argv: [...SAFE_GIT_FLAGS, ...argv],
            cwd,
            envAllowlist: GIT_ENV,
            timeoutMs,
          });
        // 每次拉取前彻底清空旧 `.git`（含 objects / promisor 配置 / 残留 .lock）与工作树，杜绝 Repo A 污染 Repo B。
        assertOk(await git(["init", "--bare", "--quiet", "--", resetDir], "."), "preparing staging reset");
        const wipeGit = await git([`--git-dir=${resetDir}`, `--work-tree=${dotGit}`, "clean", "-ffdx", "--quiet"], ".");
        if (wipeGit.timedOut) {
          assertOk(wipeGit, "cleaning previous staging metadata");
        } else if (
          wipeGit.exitCode !== 0 &&
          !/not a work tree|must be run in a work tree|no such file|does not exist/i.test(wipeGit.stderr)
        ) {
          assertOk(wipeGit, "cleaning previous staging metadata");
        }
        assertOk(
          await git([`--git-dir=${resetDir}`, `--work-tree=${into}`, "clean", "-ffdx", "--quiet"], "."),
          "cleaning the staging directory",
        );
        assertOk(await git(["init", "--quiet", "--", into], "."), "git init");
        assertOk(await git(["clean", "-ffdx", "--quiet"], into), "cleaning the staging directory");
        // 先按引用浅取：提交、分支、标签都走这一条。
        const shallow = await git(["fetch", "--depth", "1", "--no-tags", "--quiet", "--", source.repository, source.commit], into);
        let checkout = "FETCH_HEAD";
        if (shallow.exitCode !== 0 && !shallow.timedOut && SHORT_SHA.test(source.commit) && WANT_REFUSED.test(shallow.stderr)) {
          /*
           * 服务端不许按短 SHA 浅取：在全新隔离仓库中登记远端，按分支取回提交树（不带文件
           * 内容，`blob:none`），再按短号检出——检出时只补那一份的文件。
           */
          assertOk(await git(["remote", "add", "source", source.repository], into), "adding the source remote");
          assertOk(
            await git(["fetch", "--prune", "--filter=blob:none", "--no-tags", "--quiet", "source", "+refs/heads/*:refs/remotes/source/*"], into),
            `fetching ${source.commit}`,
          );
          checkout = source.commit;
        } else {
          assertOk(shallow, `fetching ${source.commit.slice(0, 40)}`);
        }
        assertOk(await git(["checkout", "--quiet", "--force", checkout], into), "checking out that ref");
        assertOk(await git(["clean", "-ffdx", "--quiet"], into), "cleaning the staging directory");
        const from = source.subdirectory === undefined ? into : `${into}/${source.subdirectory}`;
        await collect(input.port, input.workRoot, from, from, limits, files, 0, bytes);
      });
    }
    return { files: Object.freeze(files) };
  };
}
