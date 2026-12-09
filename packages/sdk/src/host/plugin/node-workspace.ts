import type { WorkspaceChange, WorkspaceWatch } from "../core/index.js";
import {
  closeSync,
  constants as fsConstants,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  watch,
  type FSWatcher,
  statSync,
} from "node:fs";
import { constants as bufferConstants } from "node:buffer";
import { open as openAsync, type FileHandle } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { armBoundedTimeout, createPrologueError, hitsHardSensitive, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { isSkippedDir, normalizeRelativePath, protectedPathError, protectedSegmentOf, type PathAccess } from "../core/workspace-path.js";
import type { WorkspaceEntry, WorkspaceGrant, WorkspaceMatch } from "../core/contract.js";

const MAX_SEARCH = 50;
// 一次搜索最多走过的文件数。原来 1024：中等仓库（几千个文件）搜到一半就停，还答成「没找到」。
const MAX_WALK = 20_000;
const MAX_READ = 64 * 1024;
// 搜索读的单个文件上限，和整份读取（MAX_READ）分开：原来超过 64KB 的文件在搜索里被悄悄跳过，
// 76KB 的样式文件里明明有，却答「没找到」。更大的文件仍跳过，并计入「没搜全」。
const MAX_SEARCH_FILE = 2 * 1024 * 1024;
const EXCERPT = 200;
/** 流式算摘要时一次从句柄读多少。只是读的步子，不是上限。 */
const STREAM_CHUNK = 1024 * 1024;

const SAFE_ROOT_ID = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/;

function stableRootId(canonical: string, explicitId?: string): string {
  if (explicitId !== undefined) {
    if (!SAFE_ROOT_ID.test(explicitId)) {
      throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Root id must be a non-empty safe identifier.");
    }
    return explicitId;
  }
  return `root-${createHash("sha256").update(canonical).digest("hex").slice(0, 32)}`;
}

function authorizedDirectory(path: string, requireCanonical: boolean): string {
  if (typeof path !== "string" || path.trim().length < 1) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "path is required.");
  }
  let canonical: string;
  try {
    canonical = realpathSync(resolve(path.trim()));
  } catch {
    throw createPrologueError("ROOT_NOT_FOUND", "The folder does not exist.");
  }
  if (requireCanonical && canonical !== path) {
    throw createPrologueError("ROOT_PATH_DENIED", "The folder no longer resolves to its original canonical path.");
  }
  if (!statSync(canonical).isDirectory()) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "path must be a directory.");
  }
  return canonical;
}

export class NodeWorkspace {
  private readonly roots = new Map<string, string>();
  /**
   * Host 自己的目录（存储根：会话、检查点、租约、日志）。**单一写主人**：不管它叫什么、落在哪一份授权根里，
   * 工作区的读、写、命令工作目录、检索都进不去，按真实路径判（符号链接绕不过）。授权它或它里面的目录也拒。
   */
  private readonly hostDirs: readonly string[];

  constructor(hostDirs: readonly string[] = []) {
    this.hostDirs = hostDirs.map((dir) => resolve(dir));
  }

  /** 这条路径落在 Host 自己的目录里吗。两边都按 `comparableKey` 比：真实路径、大小写不敏感。 */
  private insideHostDir(path: string): boolean {
    const key = comparableKey(path);
    return this.hostDirs.some((dir) => inside(comparableKey(dir), key));
  }

  /** Host 自己的目录落在这条路径里面吗（这条路径是它的上级）。只给会删、会挪、会改权限的入口用。 */
  private holdsHostDir(path: string): boolean {
    const key = comparableKey(path);
    return this.hostDirs.some((dir) => inside(key, comparableKey(dir)));
  }

  private assertNotHostDir(path: string): void {
    if (this.insideHostDir(path)) {
      throw createPrologueError(
        "ROOT_PATH_PROTECTED",
        "That path is inside this Host's own store and is not reachable through the workspace.",
      );
    }
  }

  authorize(path: string, requireCanonical = false, id?: string): WorkspaceGrant {
    const canonical = authorizedDirectory(path, requireCanonical);
    this.assertNotHostDir(canonical);
    const handleId = `root-${randomBytes(16).toString("hex")}`;
    const durableKey = stableRootId(canonical, id);
    this.roots.set(handleId, canonical);
    return {
      ref: mintRef("authorized-root", handleId),
      displayName: safeName(canonical),
      durableKey,
    };
  }

  list(rootRef: ExactRef<"authorized-root">, path: string): { entries: WorkspaceEntry[] } {
    const root = this.rootPath(rootRef);
    const target = this.resolvePath(root, path);
    let names: string[];
    try {
      names = readdirSync(target);
    } catch {
      throw createPrologueError("ROOT_NOT_FOUND", "Directory was not found.");
    }
    const entries: WorkspaceEntry[] = [];
    for (const name of names) {
      /*
       * **列举不替域层决定什么该忽略。**
       *
       * 忽略是策略（可配，外加一份配不掉的硬敏感名单），归 `context`
       * 那一侧；Host 管的是「不许越出授权根」。Host 硬编码几个目录名
       * 的话，App 配的忽略规则永远轮不上，而模型看到的清单是哪来的
       * 也说不清。
       *
       * **条数也不封顶**（`HP-24`）：原来只给前 256 条、不说没给全，模型据此断定文件不存在。
       * 条数交给工具观察那一层按配置收口（它会说清截了多少）。
       */
      const full = join(target, name);
      let kind: "file" | "dir" = "file";
      try {
        // 用 lstat：链接本身是什么就报什么，不跟过去。
        kind = lstatSync(full).isDirectory() ? "dir" : "file";
      } catch {
        continue;
      }
      entries.push({ path: posixRel(root, full), kind });
    }
    // 按名字排序：同一目录每次列出来一样。
    entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    return { entries };
  }

  search(
    rootRef: ExactRef<"authorized-root">,
    query: string,
    path: string,
  ): { matches: WorkspaceMatch[]; truncated: boolean } {
    if (query.length < 1) {
      throw createPrologueError("RUNTIME_OPTIONS_INVALID", "query is required.");
    }
    const root = this.rootPath(rootRef);
    const start = this.resolvePath(root, path);
    const matches: WorkspaceMatch[] = [];
    // 路径可以是目录，也可以是单个文件：把文件当目录去列举会拿到 ENOTDIR，原来被吞掉后答成「没找到」，
    // 模型据此断定文件里没有这段代码。路径不存在时如实报错，不答「没找到」。
    let kind: "file" | "dir";
    try {
      const stat = statSync(start);
      kind = stat.isFile() ? "file" : "dir";
    } catch {
      throw createPrologueError("ROOT_NOT_FOUND", "Path was not found.");
    }
    let skippedLarge = 0;
    const visitFile = (file: string): boolean => {
      if (matches.length >= MAX_SEARCH) {
        return false;
      }
      const rel = posixRel(root, file);
      if (hitsHardSensitive(rel)) {
        return true;
      }
      let text: string;
      try {
        let buf: Buffer;
        try {
          buf = readWholeFile(file, MAX_SEARCH_FILE);
        } catch (error) {
          if ((error as { code?: string } | undefined)?.code === "WORKSPACE_TOO_LARGE") skippedLarge += 1;
          return true;
        }
        if (buf.includes(0)) {
          return true;
        }
        text = buf.toString("utf8");
      } catch {
        return true;
      }
      const lines = text.split("\n");
      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index] ?? "";
        if (!line.includes(query)) {
          continue;
        }
        matches.push({
          path: rel,
          line: index + 1,
          text: line.length > EXCERPT ? `${line.slice(0, EXCERPT)}…` : line,
        });
        if (matches.length >= MAX_SEARCH) {
          return false;
        }
      }
      return true;
    };
    // 没走完（文件数到上界）或结果条数到上界，都如实说「没搜全」，不让「没找到」被读成「不存在」。
    let walked = 0;
    if (kind === "file") {
      visitFile(start);
    } else {
      walked = this.walk(root, start, 0, visitFile);
    }
    return { matches, truncated: matches.length >= MAX_SEARCH || walked >= MAX_WALK || skippedLarge > 0 };
  }

  read(
    rootRef: ExactRef<"authorized-root">,
    path: string,
    maxBytes: number = MAX_READ,
  ): { path: string; text: string; digest: string } {
    const root = this.rootPath(rootRef);
    const target = this.resolvePath(root, path);
    // 打开一次，之后只认这个句柄。原来是「校验一条路径，再按路径重新
    // 打开」——两次解析之间最后一段可以被换成指向根外的符号链接，
    // 检查过的和读到的就不是同一个东西了。
    const safeMax = Number.isFinite(maxBytes) ? Math.floor(maxBytes) : MAX_READ;
    const buf = readWholeFile(target, Math.min(Math.max(safeMax, MAX_READ), MAX_SEARCH_FILE));
    // **按字节算**，再解码。顺序反了就变成对解码结果的断言。
    const digest = createHash("sha256").update(buf).digest("hex");
    /*
     * **「这不是文本」和「读不了」分开报。**
     *
     * 前者调用方该换一条路走——按资源吸入、或者走 `read-image`；后者是
     * 真出了事（权限、坏盘、路径不对）。混成一个码，调用方只能把一次
     * 「换个工具就行」当成故障。
     *
     * **两道判据缺一不可。** 空字节挡的是二进制，而它**是合法的 UTF-8**
     * ——只靠解码判，一份带空字节的文件会被当成文本交出去。解码失败挡
     * 的是另一头：一段 Latin-1、一个被截断的多字节序列里都没有空字节，
     * 而 `toString("utf8")` 会把每个坏字节换成 U+FFFD 然后若无其事地交
     * 出去——**改坏的字节没法被发现**，模型照着一份被悄悄改过的内容去
     * 改文件。（这句话本来就写在下面按字节读那一段的注释里。）
     */
    const notText = (): never => {
      throw createPrologueError(
        "WORKSPACE_NOT_TEXT",
        "That file is not text; read it as a resource instead.",
      );
    };
    if (buf.includes(0)) {
      notText();
    }
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
    } catch {
      return notText();
    }
    return { path: posixRel(root, target), text, digest };
  }

  /**
   * 按**字节**读一块。图片和二进制没有「文本」这回事——硬解成 UTF-8
   * 会把字节改坏，而改坏的字节没法被发现。
   *
   * **不再整份读进内存**（`HP-18`）：摘要从同一个句柄流式算完整份，只把 `[offset, offset+length)`
   * 那一块留下。没有业务上限——这一块多大由调用方的 `length` 说（它按自己的配置分块），
   * Host 只把它夹到文件剩下的字节和一块 `Buffer` 的物理上限（`L5`）之内。
   */
  async readBytes(
    rootRef: ExactRef<"authorized-root">,
    path: string,
    offset: number,
    length: number,
  ): Promise<{ bytes: Uint8Array; totalBytes: number; digest: string; mediaType: string | undefined }> {
    if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(length) || length < 1) {
      throw createPrologueError("WORKSPACE_READ_FAILED", "A byte read needs a non-negative offset and a positive length.");
    }
    const root = this.rootPath(rootRef);
    const target = this.resolvePath(root, path);
    // 和文本那条同一个理由：打开一次，之后只认这个句柄。
    const { handle, size } = await openRegularFileAsync(target);
    try {
      /*
       * **只读到打开那一刻量出来的大小**：一份一直有人往后追加的文件，读到 EOF 就永远读不完。
       * 这一块先夹到剩下的字节之内再分配；每读一块都让出事件循环，整台 Host 不会被一份大文件卡住。
       */
      const start = Math.min(offset, size);
      const window = Buffer.alloc(Math.min(length, size - start, bufferConstants.MAX_LENGTH));
      // **摘要按整份算**，不是这一块——它是整份内容的身份。
      const hash = createHash("sha256");
      const scratch = Buffer.alloc(Math.min(STREAM_CHUNK, Math.max(size, 1)));
      let at = 0;
      while (at < size) {
        const { bytesRead: got } = await handle.read(scratch, 0, Math.min(scratch.byteLength, size - at), at);
        if (got <= 0) break;
        const chunk = scratch.subarray(0, got);
        hash.update(chunk);
        // 这一段和要的那一块重叠的部分抄进去。
        const from = Math.max(start, at);
        const to = Math.min(start + window.byteLength, at + got);
        if (from < to) chunk.copy(window, from - start, from - at, to - at);
        at += got;
      }
      // 读的过程中文件变短了：只交真读到的那部分，不交补零的尾巴。
      const filled = Math.max(0, Math.min(window.byteLength, at - start));
      return {
        bytes: new Uint8Array(window.buffer, window.byteOffset, filled),
        totalBytes: at,
        digest: hash.digest("hex"),
        mediaType: mediaTypeOf(target),
      };
    } finally {
      await handle.close();
    }
  }

  /**
   * 给吸入侧用的入口：**走同一套根内校验，然后只交出句柄**。
   * 交路径出去就等于让调用方再解析一次——那正是我们在读取侧堵掉的洞。
   */
  openForIntake(
    rootRef: ExactRef<"authorized-root">,
    path: string,
  ): { readonly handle: number; readonly byteLength: number } {
    const root = this.rootPath(rootRef);
    const target = this.resolvePath(root, path);
    let handle: number;
    try {
      handle = openSync(target, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
    } catch (error) {
      if ((error as { code?: string } | undefined)?.code === "ELOOP") {
        // 最后一段是符号链接：逃逸尝试，不是找不到。
        throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
      }
      throw createPrologueError("ROOT_NOT_FOUND", "File was not found.");
    }
    try {
      const stat = fstatSync(handle);
      if (!stat.isFile()) {
        throw createPrologueError("WORKSPACE_READ_FAILED", "Only regular files can be taken in.");
      }
      return { handle, byteLength: stat.size };
    } catch (error) {
      closeSync(handle);
      throw error;
    }
  }

  /** 这一份根在盘上的绝对路径。**只给 Host 自己用**，不出这一层。 */
  absolutePathOf(rootRef: ExactRef<"authorized-root">): string {
    return this.rootPath(rootRef);
  }

  private rootPath(rootRef: ExactRef<"authorized-root">): string {
    if (rootRef.kind !== "authorized-root") {
      throw createPrologueError("RUNTIME_OPTIONS_INVALID", "rootRef is invalid.");
    }
    const root = this.roots.get(rootRef.id);
    if (root === undefined) {
      throw createPrologueError("ROOT_NOT_FOUND", "Authorized root is not available.");
    }
    return root;
  }

  /**
   * 给写入侧用的解析入口。**走同一套根内校验**——写入不能有自己
   * 一套宽一点的路径规则，否则读挡住的地方写就漏了。
   */
  resolveForWrite(
    rootId: string,
    relativePath: string,
    /**
     * 这一笔会删、会挪、会改权限（`changePath` 的两头，`rm` / `rmdir` / `chmod` 的操作数）：目标是 Host 自己目录的
     * **上级**时也拒——删掉 `.prologue` 就删掉了里面整个 Host 存储。读、列举、写一个文件、当工作目录不受这条管。
     */
    options?: { readonly removal?: boolean },
  ): string {
    const target = this.resolveInsideForWrite(rootId, relativePath);
    if (options?.removal === true && this.holdsHostDir(target)) {
      throw createPrologueError(
        "ROOT_PATH_PROTECTED",
        "That path holds this Host's own store; removing or moving it through the workspace is refused.",
      );
    }
    return target;
  }

  /**
   * 逐段向前走（`lstatSync`），而不是先 `existsSync` 再向上回溯：
   * 只要路径中间任何一段是**悬空符号链接**或**指向根外的符号链接**，在这一步立刻被 `lstatSync` 抓住并拒掉，
   * 绝不会因为 `existsSync` 跟随链接返回 `false` 而绕过中间链接检查（`V-P0-03`）。
   */
  private walkComponents(root: string, normalized: string, access: PathAccess): string {
    if (normalized === ".") {
      let canonicalRoot: string;
      try {
        canonicalRoot = realpathSync(root);
      } catch {
        throw createPrologueError("ROOT_PATH_DENIED", "Authorized root is no longer accessible.");
      }
      assertInsideAndUnprotected(root, canonicalRoot, access);
      this.assertNotHostDir(canonicalRoot);
      return canonicalRoot;
    }
    const segments = normalized.split("/");
    const joined = resolve(root, ...segments);
    let cur = root;
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i]!;
      const next = join(cur, seg);
      let st;
      try {
        st = lstatSync(next);
      } catch (error) {
        const code = (error as { code?: string } | undefined)?.code;
        if (code === "ENOENT") {
          const remaining = segments.slice(i);
          const finalPath = join(cur, ...remaining);
          // 读路径遇到不存在的目标，先确认未越根、未触及 Host 自身目录，再如实报 `ROOT_NOT_FOUND`。
          assertInsideAndUnprotected(root, finalPath, access);
          this.assertNotHostDir(finalPath);
          this.assertNotHostDir(joined);
          if (access === "read") {
            throw createPrologueError("ROOT_NOT_FOUND", "Path was not found.");
          }
          return finalPath;
        }
        if (code === "ENOTDIR") {
          throw createPrologueError(
            access === "read" ? "ROOT_NOT_FOUND" : "ROOT_PATH_DENIED",
            access === "read" ? "Path was not found." : "Path is outside the authorized root.",
          );
        }
        throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
      }
      if (st.isSymbolicLink()) {
        let target: string;
        try {
          target = realpathSync(next);
        } catch {
          // 悬空或循环符号链接（含中间悬空链接）一律按越根拒，绝不当作不存在继续创建。
          throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
        }
        if (target !== root && !inside(root, target)) {
          throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
        }
        this.assertNotHostDir(target);
        const projected = i + 1 < segments.length ? join(target, ...segments.slice(i + 1)) : target;
        assertInsideAndUnprotected(root, projected, access);
        this.assertNotHostDir(projected);
        // 写路径保留末段符号链接路径本身（不替成目标路径），让 `node-mutation.ts` 的 `O_NOFOLLOW` / `lstatSync`
        // 能够把对末段符号链接的写入明确拒为 `ROOT_PATH_DENIED`。
        cur = access === "write" && i + 1 === segments.length ? next : target;
      } else {
        this.assertNotHostDir(next);
        cur = next;
      }
    }
    if (access === "read" || !lstatSync(cur).isSymbolicLink()) {
      assertInsideAndUnprotected(root, cur, access);
      this.assertNotHostDir(cur);
    }
    return cur;
  }

  private resolveInsideForWrite(rootId: string, relativePath: string): string {
    const root = this.rootPath({ kind: "authorized-root", id: rootId, revision: 1 });
    const normalized = normalizeRelativePath(relativePath, "write");
    if (normalized === ".") {
      return root;
    }
    return this.walkComponents(root, normalized, "write");
  }

  /**
   * 给命令用的本地脚本解析（`./scripts/test.sh`、`node_modules/.bin/tsc`）：**按读的规则**在根里找、
   * 必须已存在、必须是普通文件，交出真实路径——指到根外的符号链接在这里就拒。
   */
  resolveScript(rootId: string, relativePath: string): string {
    const target = this.resolvePath(this.rootPath({ kind: "authorized-root", id: rootId, revision: 1 }), relativePath);
    closeSync(openRegularFile(target));
    return target;
  }

  /** 读侧的解析：和写同一套逐段 `lstatSync` 根内校验，只是受保护元数据按读的规则判（`protectedSegmentOf`）。 */
  private resolvePath(root: string, relative: string): string {
    const normalized = normalizeRelativePath(relative, "read");
    return this.walkComponents(root, normalized, "read");
  }

  private walk(root: string, dir: string, seen: number, visit: (file: string) => boolean): number {
    if (seen >= MAX_WALK) {
      return seen;
    }
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return seen;
    }
    for (const name of names) {
      if (seen >= MAX_WALK) {
        return seen;
      }
      if (isSkippedDir(name)) {
        continue;
      }
      const full = join(dir, name);
      if (hitsHardSensitive(posixRel(root, full))) {
        continue;
      }
      let stat;
      try {
        stat = lstatSync(full);
      } catch {
        continue;
      }
      if (stat.isSymbolicLink()) continue;
      if (stat.isDirectory()) {
        let canonical = full;
        try {
          canonical = realpathSync(full);
        } catch {
          continue;
        }
        if (!inside(root, canonical) || this.insideHostDir(canonical) || hitsHardSensitive(posixRel(root, canonical))) {
          continue;
        }
        seen = this.walk(root, canonical, seen, visit);
        continue;
      }
      if (!stat.isFile()) {
        continue;
      }
      seen += 1;
      if (!visit(full)) {
        return seen;
      }
    }
    return seen;
  }
}

function inside(root: string, target: string): boolean {
  const prefix = root.endsWith(sep) ? root : `${root}${sep}`;
  return target === root || target.startsWith(prefix);
}

function assertInsideAndUnprotected(root: string, canonical: string, access: PathAccess): void {
  if (canonical !== root && !inside(root, canonical)) {
    throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
  }
  const rel = relative(root, canonical);
  if (rel === "" || rel === ".") return;
  // 按**真实路径**再判一次：`.git/HEAD` 是链到 `.git/config` 的符号链接时，这里拦得住。
  const held = protectedSegmentOf(rel.replaceAll("\\", "/").split("/"), access);
  if (held !== undefined) throw protectedPathError(held, access);
  // 硬敏感也按真实路径再判（`C-03`）：域那一侧只看得见点名的路径，`dist/cfg` 链到 `../.env` 时它看不出来。
  if (hitsHardSensitive(rel)) {
    throw createPrologueError(
      "ROOT_PATH_PROTECTED",
      "That path resolves to a credential file and is not reachable through the workspace.",
    );
  }
}

/**
 * 只信句柄，不信路径。`O_NOFOLLOW` 让最后一段是符号链接时直接失败，
 * `fstat` 在同一个句柄上判类型和大小——不再有第二次按路径解析。
 */
/**
 * 只信句柄，不信路径。`O_NOFOLLOW` 让最后一段是符号链接时直接失败，
 * `fstat` 在同一个句柄上判类型——不再有第二次按路径解析。返回的句柄由调用方关。
 */
function openRegularFile(target: string): number {
  let handle: number;
  try {
    handle = openSync(target, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  } catch (error) {
    // ELOOP 专指「最后一段是符号链接」，那是逃逸尝试而不是找不到。
    if ((error as { code?: string } | undefined)?.code === "ELOOP") {
      throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
    }
    throw createPrologueError("ROOT_NOT_FOUND", "File was not found.");
  }
  try {
    const stat = fstatSync(handle);
    if (stat.isDirectory()) {
      // **换 `list`，不是这条路径坏了。**
      throw createPrologueError(
        "WORKSPACE_IS_DIRECTORY",
        "That path is a directory; list it instead of reading it.",
      );
    }
    if (!stat.isFile()) {
      throw createPrologueError("WORKSPACE_READ_FAILED", "Only regular files can be read.");
    }
    return handle;
  } catch (error) {
    closeSync(handle);
    throw error;
  }
}

/** 同 `openRegularFile`，异步：按字节读要在块与块之间让出事件循环。 */
async function openRegularFileAsync(target: string): Promise<{ handle: FileHandle; size: number }> {
  let handle: FileHandle;
  try {
    handle = await openAsync(target, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  } catch (error) {
    // ELOOP 专指「最后一段是符号链接」，那是逃逸尝试而不是找不到。
    if ((error as { code?: string } | undefined)?.code === "ELOOP") {
      throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
    }
    throw createPrologueError("ROOT_NOT_FOUND", "File was not found.");
  }
  try {
    const stat = await handle.stat();
    if (stat.isDirectory()) {
      throw createPrologueError("WORKSPACE_IS_DIRECTORY", "That path is a directory; list it instead of reading it.");
    }
    if (!stat.isFile()) {
      throw createPrologueError("WORKSPACE_READ_FAILED", "Only regular files can be read.");
    }
    return { handle, size: stat.size };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

/** 整份读（文本与搜索）。上限由调用方给；超了说清上限，好让调用方改按行窗读。 */
function readWholeFile(target: string, max: number): Buffer {
  const handle = openRegularFile(target);
  try {
    const size = fstatSync(handle).size;
    if (size > max) {
      /*
       * **换行窗或按字节读，不是这份文件坏了。**
       *
       * 上限写进消息里：不说的话调用方不知道该切多大，只能一次次试。
       */
      throw createPrologueError(
        "WORKSPACE_TOO_LARGE",
        `That file is ${size} bytes, over the ${max}-byte limit for one whole read; ` +
          "read a line window instead (the read tool's offset and limit).",
      );
    }
    const buf = Buffer.alloc(size);
    let filled = 0;
    while (filled < buf.byteLength) {
      const got = readSync(handle, buf, filled, buf.byteLength - filled, filled);
      if (got <= 0) {
        break;
      }
      filled += got;
    }
    return filled === buf.byteLength ? buf : buf.subarray(0, filled);
  } finally {
    closeSync(handle);
  }
}

function posixRel(root: string, full: string): string {
  return relative(root, full).split(sep).join("/");
}

function safeName(path: string): string {
  const name = basename(path);
  if (name.length < 1 || name.includes("/") || name.includes("\\")) {
    return "project";
  }
  return name;
}

/**
 * 按后缀认媒体类型。**认不出就是 `undefined`，不猜。**
 *
 * 猜错了下游会按错的类型编码，而一张认不出的图片比一张被当成 PNG 的
 * JPEG 好处理——前者能被发现，后者只会在很远的地方炸。
 */
function mediaTypeOf(path: string): string | undefined {
  const at = path.lastIndexOf(".");
  const ext = at < 0 ? "" : path.slice(at + 1).toLowerCase();
  const known: Readonly<Record<string, string>> = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    pdf: "application/pdf",
  };
  return known[ext];
}

/**
 * 监视一棵授权根。
 *
 * 用 `fs.watch` 的递归模式。**起不来就抛**——静默退化成「不发事件」
 * 会让上层以为「没有人动过」，而那正好是最危险的误会（它正准备
 * 覆盖一份已经被别人改过的文件）。
 */
export function watchRoot(input: {
  readonly absolute: string;
  readonly onChange: (event: WorkspaceChange) => void;
  /** 合并窗口：这段时间内同一条路径的多次改动算一条。 */
  readonly coalesceMs?: number;
  /**
   * Host 自己的目录（存储根）。落在根里时，它里面的变动是 Host 自己在写，不是工作区的改动——不发
   * （和读写守卫同一种比法：真实路径、大小写不敏感）。
   */
  readonly hostDirs?: readonly string[];
}): WorkspaceWatch {
  const window = input.coalesceMs ?? DEFAULT_COALESCE_MS;
  /** 攒着还没发的：路径 → 合并了几条 + 定时器取消口。 */
  const pending = new Map<string, { count: number; disarm: () => void }>();
  let closed = false;

  let watcher: FSWatcher;
  try {
    watcher = watch(input.absolute, { recursive: true });
  } catch {
    // **明确不可用**，不是悄悄不发事件。
    throw createPrologueError(
      "WORKSPACE_WATCH_UNAVAILABLE",
      "This platform or handle limit does not allow watching that directory.",
    );
  }

  watcher.on("error", () => {
    // 监视中途挂了也要让上层知道：继续持有一个不发事件的订阅，
    // 和「没人动过」在观感上一模一样。同时清掉挂起的定时器，避免泄漏。
    closed = true;
    for (const held of pending.values()) {
      held.disarm();
    }
    pending.clear();
    void watcher.close();
  });

  watcher.on("change", (_event, name) => {
    if (closed || name === null) {
      return;
    }
    const relative = String(name);
    /*
     * **被监视目录自己那一条不算。**
     *
     * macOS 的递归监视会把根目录本身的变化报成一条名字等于根目录
     * basename 的事件。原样发出去的话，上层会收到一条指向根外面的
     * 「相对路径」——而它本来就不是根里的路径。
     */
    if (relative === basename(input.absolute) || relative === "" || relative === ".") {
      return;
    }
    if (input.hostDirs !== undefined && input.hostDirs.length > 0) {
      const key = comparableKey(join(input.absolute, relative));
      if (input.hostDirs.some((dir) => inside(comparableKey(dir), key))) return;
    }
    const held = pending.get(relative);
    if (held !== undefined) {
      // 洪水：同一条路径再来一次就并进去，**并且记着并了几条**。
      held.count += 1;
      return;
    }
    const disarm = armBoundedTimeout(window, () => {
      const one = pending.get(relative);
      pending.delete(relative);
      if (closed || one === undefined) {
        return;
      }
      input.onChange({
        path: relative,
        // 发的时候再看一眼盘：文件还在就是改了，不在就是删了。
        kind: existsSync(join(input.absolute, relative)) ? "changed" : "removed",
        coalesced: one.count,
      });
    });
    pending.set(relative, { count: 0, disarm });
  });

  return {
    async close(): Promise<void> {
      // 已经取消的再取消一次**不是错误**。
      //
      // `closed` 守的是一个**测不出来的窗口**：`watcher.close()` 之后，
      // 事件循环里已经排上的那个回调仍然会跑一次。没有它，取消之后
      // 还能冒出一条事件——概率小，但那种事一出现就没法解释。
      closed = true;
      for (const held of pending.values()) {
        held.disarm();
      }
      pending.clear();
      watcher.close();
    },
  };
}

/**
 * 合并窗口。
 *
 * 一次保存往往是「写临时文件 → 改名 → 改时间戳」三四条事件；不合并
 * 的话，一次编辑器保存会发出一串看起来像四个人在改同一个文件的事件。
 */
const DEFAULT_COALESCE_MS = 60;

/** 默认文件系统不区分大小写的平台。 */
const CASE_INSENSITIVE = process.platform === "darwin" || process.platform === "win32";

/**
 * 比较用的路径键：最近一个存在的上级取 `realpath.native`（磁盘上真正的大小写、符号链接解开），没建出来的
 * 那几段原样接上。在大小写不敏感的平台（macOS、Windows）上整串按小写比——那里 `.Prologue/Store` 就是
 * `.prologue/store`；Linux 上按原样比。
 */
function comparableKey(path: string): string {
  const fold = (key: string): string => (CASE_INSENSITIVE ? key.toLowerCase() : key);
  let probe = resolve(path);
  const rest: string[] = [];
  for (;;) {
    try {
      return fold(join(realpathSync.native(probe), ...rest));
    } catch {
      const up = dirname(probe);
      if (up === probe) return fold(join(probe, ...rest));
      rest.unshift(basename(probe));
      probe = up;
    }
  }
}
