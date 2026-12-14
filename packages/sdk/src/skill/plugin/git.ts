import { newInstanceId } from "../../runtime/core/index.js";
import { createPrologueError, isPrologueError, redactPublicText, type ExactRef } from "../../kernel/core/index.js";
import { normalizeRelativePath, type CommandRequest, type WorkspaceEntry } from "../../host/core/index.js";
import { assertInstallActive, assertSkillSource, installLimits, type FetchedPackage, type SkillFetcher, type SkillSource } from "../core/index.js";
import { checkedGitSource, type GitEgress } from "./git-target.js";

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
    readonly checkout?: NonNullable<CommandRequest["checkout"]>;
    readonly rootRef: ExactRef<"authorized-root">;
    readonly executable: string;
    readonly argv: readonly string[];
    readonly cwd: string;
    readonly envAllowlist: readonly string[];
    readonly commandId?: string;
    readonly timeoutMs: number;
  }): Promise<{
    readonly exitCode: number | undefined;
    readonly stdout: string;
    readonly stderr: string;
    readonly timedOut: boolean;
  }>;
  cancelCommand?(commandId: string): Promise<boolean>;
  listDir(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly path: string;
  }): Promise<{ readonly entries: readonly WorkspaceEntry[] }>;
  readFile(input: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly path: string;
    readonly maxBytes?: number;
  }): Promise<{ readonly path: string; readonly text: string; readonly range?: { readonly truncated: boolean } }>;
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

function stagingPath(directory: string): string | undefined {
  try {
    const path = normalizeRelativePath(directory);
    return path === "." || path.includes("\0") ? undefined : path;
  } catch {
    return undefined;
  }
}

async function collect(
  port: SkillFetchPort,
  rootRef: ExactRef<"authorized-root">,
  at: string,
  signal: AbortSignal | undefined,
  limits: Parameters<SkillFetcher>[1],
  exclude?: string,
): Promise<FetchedPackage> {
  const base = normalizeRelativePath(at, "read");
  if (exclude && (base === exclude || base.startsWith(exclude + "/"))) {
    throw createPrologueError("SKILL_FETCH_FAILED", "A directory source cannot use the Git staging directory.");
  }
  const prefix = base === "." ? "" : base + "/";
  const pending: WorkspaceEntry[] = [{ path: base, kind: "dir" }];
  const files: { path: string; text: string }[] = [];
  const encoder = limits.maxBytes === Infinity ? undefined : new TextEncoder();
  let bytes = 0;
  while (pending.length) {
    assertInstallActive(signal);
    const { path, kind } = pending.pop()!;
    if (kind === "dir") {
      const { entries } = await port.listDir({ rootRef, path });
      assertInstallActive(signal);
      const children = new Set<string>();
      // Only unique, canonical, direct children can advance the traversal.
      // Host order remains depth first without a fixed nesting limit.
      for (let i = entries.length - 1; i >= 0; i--) {
        const entry = entries[i]!;
        const slash = entry.path.lastIndexOf("/");
        const parent = slash < 0 ? "." : entry.path.slice(0, slash);
        const name = entry.path.slice(slash + 1);
        if (name.toLowerCase() === ".git" || entry.path === exclude) continue;
        if (parent !== path || name === "." || normalizeRelativePath(entry.path, "read") !== entry.path ||
            children.has(name) || (entry.kind !== "file" && entry.kind !== "dir")) {
          throw createPrologueError("SKILL_FETCH_FAILED", "Invalid child in the skill directory listing.");
        }
        children.add(name);
        pending.push({ path: entry.path, kind: entry.kind });
      }
      continue;
    }
    if (files.length >= limits.maxFiles) {
      throw createPrologueError("SKILL_PACKAGE_TOO_LARGE", `That package has more than ${limits.maxFiles} files.`);
    }
    let file;
    try {
      file = await port.readFile({ rootRef, path, ...(encoder && { maxBytes: limits.maxBytes - bytes }) });
    } catch (error) {
      if (encoder && isPrologueError(error) && error.code === "WORKSPACE_TOO_LARGE") {
        throw createPrologueError("SKILL_PACKAGE_TOO_LARGE", "The file exceeds the remaining package budget.");
      }
      throw error;
    }
    assertInstallActive(signal);
    if (file.path !== path || file.range?.truncated) {
      throw createPrologueError("SKILL_FETCH_FAILED", "A package read did not return the complete selected file.");
    }
    if (encoder && (bytes += encoder.encode(file.text).byteLength) > limits.maxBytes) {
      throw createPrologueError("SKILL_PACKAGE_TOO_LARGE", `That package is larger than ${limits.maxBytes} bytes.`);
    }
    files.push({ path: path.slice(prefix.length), text: file.text });
  }
  return { files: Object.freeze(files) };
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
  const { port, stagingDir, egress } = input;
  const into = stagingPath(stagingDir);
  const workRoot = Object.freeze({ ...input.workRoot });
  const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  /** 同一取包器的暂存目录串行复用，避免并发拉取互相污染 `stagingDir`。 */
  let stagingTail: Promise<void> = Promise.resolve();
  const seriallyInStaging = async <T>(signal: AbortSignal | undefined, work: () => Promise<T>): Promise<T> => {
    assertInstallActive(signal);
    const prev = stagingTail;
    let release!: () => void;
    const done = new Promise<void>(resolve => { release = resolve; });
    // Cancelling a waiter releases its own place only. Later entries still
    // wait for the previous owner of the staging directory to finish.
    stagingTail = prev.then(() => done);
    try {
      if (signal) {
        let wake!: () => void;
        const aborted = new Promise<void>(resolve => { wake = resolve; });
        signal.addEventListener("abort", wake, { once: true });
        try { await Promise.race([prev, aborted]); }
        finally { signal.removeEventListener("abort", wake); }
        assertInstallActive(signal);
      } else await prev;
      return await work();
    } finally {
      release();
    }
  };
  return async (selected: SkillSource, requested, signal): Promise<FetchedPackage> => {
    assertInstallActive(signal);
    const source = { ...selected };
    const limits = installLimits(requested);
    if (source.kind === "directory") {
      assertSkillSource(source);
      return collect(port, workRoot, source.path, signal, limits, into);
    } else {
      if (!into) throw createPrologueError("SKILL_FETCH_FAILED", "Git staging needs a dedicated subdirectory.");
      try { assertSkillSource(source); }
      catch { throw createPrologueError("SKILL_FETCH_FAILED", "The Git source is not allowed."); }
      // 地址不过闸就一次 git 都不起，也就没有一段连接错误可回显。
      const target = await checkedGitSource(source.repository, egress);
      const checkoutScope = Object.freeze({
        directory: into,
        ...(target && "localSource" in target ? target : {}),
      });
      return seriallyInStaging(signal, async () => {
        const resetDir = `${into}/.prologue-reset`;
        const dotGit = `${into}/.git`;
        const git = async (argv: readonly string[], cwd: string) => {
          assertInstallActive(signal);
          const commandId = signal && port.cancelCommand ? newInstanceId() : undefined;
          const cancel = () => {
            if (commandId) void port.cancelCommand?.(commandId).catch(() => undefined);
          };
          if (commandId) signal?.addEventListener("abort", cancel, { once: true });
          try {
            const receipt = await port.runCommand({
              rootRef: workRoot,
              executable: "git",
              // Only commands that consume the repository need a source grant.
              checkout: argv[0] === "fetch" || argv[0] === "remote" || argv[0] === "checkout"
                ? checkoutScope : { directory: into },
              argv: [...SAFE_GIT_FLAGS, ...argv],
              cwd,
              envAllowlist: GIT_ENV,
              timeoutMs,
              ...(commandId && { commandId }),
            });
            assertInstallActive(signal);
            return receipt;
          } finally {
            signal?.removeEventListener("abort", cancel);
          }
        };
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
          assertOk(await git(["remote", "add", "source", "--", source.repository], into), "adding the source remote");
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
        return collect(port, workRoot, from, signal, limits);
      });
    }
  };
}
