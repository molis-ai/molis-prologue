import { WorkspaceTextDecoder, type WorkspaceTextFile, type WorkspaceTextRequest } from "../core/workspace-text.js";
import type { WorkspaceChange, WorkspaceWatch } from "../core/index.js";
import {
  closeSync,
  constants as fsConstants,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  read,
  readdirSync,
  readlinkSync,
  type Dirent,
  realpathSync,
  watch,
  type FSWatcher,
  statSync,
} from "node:fs";
import { constants as bufferConstants } from "node:buffer";
import { promisify } from "node:util";
import { createHash, randomBytes } from "node:crypto";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { armBoundedTimeout, createPrologueError, hitsHardSensitive, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { windowsFileSegment, normalizeRelativePath, protectedPathError, protectedSegmentOf, type PathAccess } from "../core/workspace-path.js";
import type { WorkspaceEntry, WorkspaceGrant } from "../core/contract.js";

/** 流式算摘要时一次从句柄读多少。只是读的步子，不是上限。 */
const STREAM_CHUNK = 1024 * 1024;

const SAFE_ROOT_ID = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/;

function authorizedDirectory(path: string, requireCanonical: boolean): string {
  if (typeof path !== "string" || path.trim().length < 1) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "path is required.");
  }
  let canonical: string;
  try {
    canonical = realpathSync.native(resolve(path.trim()));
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
  private hostKeys: readonly string[] = [];
  /** App 点名的路径里，磁盘上就在原处的那些（存在、中间没有链接）：解析一次，之后沿用。 */
  private readonly privateInPlace = new Map<string, readonly string[]>();

  constructor(
    private readonly hostDirs: readonly string[] = [],
    private readonly privatePaths: () => readonly string[] = () => [],
    private readonly readOnlyPaths: () => readonly string[] = () => [],
  ) {}

  /**
   * 每次操作开头（`authorize`、`rootPath`）问一遍：App 点名的那几处会变。逐个文件检索时每读一个文件都要问，整份名单重新解析
   * 比读文件本身还慢，所以就在原处的只解析一次；经过链接的、还没建出来的，真正的位置会变，每次重新解析。
   */
  private refreshHostDirs(): void {
    this.hostKeys = [...this.hostDirs.flatMap(settledPaths).map(foldPath), ...this.privatePaths().flatMap(path => this.privateKeys(path))];
  }

  private privateKeys(path: string): readonly string[] {
    const known = this.privateInPlace.get(path);
    if (known) return known;
    const keys = settledPaths(path).map(foldPath);
    if (existsSync(path) && settledPath(path) === path) this.privateInPlace.set(path, keys);
    return keys;
  }

  /** 这条路径落在 Host 自己的目录里吗。两边都按 `comparableKey` 比：真实路径、大小写不敏感。 */
  private insideHostDir(path: string): boolean {
    const key = comparableKey(path);
    return this.hostKeys.some((dir) => inside(dir, key));
  }

  /** Host 自己的目录落在这条路径里面吗（这条路径是它的上级）。只给会删、会挪、会改权限的入口用。 */
  private holdsHostDir(path: string): boolean {
    const key = comparableKey(path);
    return this.hostKeys.some((dir) => inside(key, dir));
  }

  private assertNotHostDir(path: string): void {
    if (this.insideHostDir(path)) {
      throw createPrologueError(
        "ROOT_PATH_PROTECTED",
        "That path is inside this Host's own store or the App's private files and is not reachable through the workspace.",
      );
    }
  }

  authorize(path: string, requireCanonical = false, id?: string): WorkspaceGrant {
    this.refreshHostDirs();
    const canonical = authorizedDirectory(path, requireCanonical);
    this.assertNotHostDir(canonical);
    if (id !== undefined && !SAFE_ROOT_ID.test(id)) {
      throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Root id must be a non-empty safe identifier.");
    }
    const handleId = `root-${randomBytes(16).toString("hex")}`;
    const leaseKey = `root-${createHash("sha256").update(canonical).digest("hex").slice(0, 32)}`;
    this.roots.set(handleId, canonical);
    return {
      ref: mintRef("authorized-root", handleId),
      displayName: safeName(canonical),
      durableKey: id ?? leaseKey,
      leaseKey,
    };
  }

  list(rootRef: ExactRef<"authorized-root">, path: string): { entries: WorkspaceEntry[] } {
    const root = this.rootPath(rootRef);
    const target = this.resolvePath(root, path);
    let names: Dirent[];
    try {
      names = readdirSync(target, { withFileTypes: true });
    } catch {
      throw createPrologueError("ROOT_NOT_FOUND", "Directory was not found.");
    }
    // Dirent reports the link itself without following it. Every subsequent open still checks the real target.
    const entries = names.map((item): WorkspaceEntry => ({
      path: posixRel(root, join(target, item.name)), kind: item.isDirectory() ? "dir" : "file",
    }));
    // 按名字排序：同一目录每次列出来一样。
    entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    return { entries };
  }

  async read(request: WorkspaceTextRequest): Promise<WorkspaceTextFile> {
    const root = this.rootPath(request.rootRef);
    const target = this.resolvePath(root, request.path);
    const { handle, size } = openRegularFile(target);
    try {
      const decoder = new WorkspaceTextDecoder(size, request);
      const { digest, bytes } = await hashContents(handle, size, chunk => decoder.push(chunk));
      if (bytes !== size || fstatSync(handle).size !== size) {
        throw createPrologueError("WORKSPACE_READ_FAILED", "The file changed size while it was being read.");
      }
      return { path: posixRel(root, target), digest, ...decoder.finish() };
    } catch (error) {
      if (error instanceof RangeError) {
        throw createPrologueError("WORKSPACE_TOO_LARGE", "The selection does not fit in a string. Try a line window or byte range.");
      }
      throw error;
    } finally {
      closeSync(handle);
    }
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
    const { handle, size } = openRegularFile(target);
    try {
      /*
       * **只读到打开那一刻量出来的大小**：一份一直有人往后追加的文件，读到 EOF 就永远读不完。
       * 这一块先夹到剩下的字节之内再分配；每读一块都让出事件循环，整台 Host 不会被一份大文件卡住。
       */
      const start = Math.min(offset, size);
      const window = Buffer.alloc(Math.min(length, size - start, bufferConstants.MAX_LENGTH));
      // **摘要按整份算**，不是这一块——它是整份内容的身份。
      const { bytes: at, digest } = await hashContents(handle, size, (chunk, offset) => {
        const from = Math.max(start, offset);
        const to = Math.min(start + window.byteLength, offset + chunk.byteLength);
        if (from < to) chunk.copy(window, from - start, from - offset, to - offset);
      });
      // 读的过程中文件变短了：只交真读到的那部分，不交补零的尾巴。
      const filled = Math.max(0, Math.min(window.byteLength, at - start));
      return {
        bytes: new Uint8Array(window.buffer, window.byteOffset, filled),
        totalBytes: at,
        digest,
        mediaType: mediaTypeOf(target),
      };
    } finally {
      closeSync(handle);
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
    const { handle, size } = openRegularFile(target, "intake");
    return { handle, byteLength: size };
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
    let canonical: string;
    try {
      canonical = realpathSync(root);
    } catch {
      throw createPrologueError("ROOT_PATH_DENIED", "Authorized root is no longer accessible.");
    }
    if (canonical !== root || !statSync(canonical, { throwIfNoEntry: false })?.isDirectory()) {
      throw createPrologueError("ROOT_PATH_DENIED", "The folder no longer resolves to its authorized path.");
    }
    this.refreshHostDirs();
    this.assertNotHostDir(canonical);
    return canonical;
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
    options?: { readonly removal?: boolean; readonly command?: boolean },
  ): string {
    const target = this.resolveInsideForWrite(rootId, relativePath, options?.command === true ? "command" : "write");
    this.assertChangeable(target, options?.removal === true);
    if (options?.removal === true && this.holdsHostDir(target)) {
      throw createPrologueError(
        "ROOT_PATH_PROTECTED",
        "That path holds this Host's own store or the App's private files; removing or moving it through the workspace is refused.",
      );
    }
    return target;
  }

  /** App 点名只读的那几处：读照常，写、建、删、挪都拒；会删会挪的，连它们的上级也拒。每次写都现问。 */
  private assertChangeable(target: string, removal: boolean): void {
    const key = comparableKey(target);
    const held = this.readOnlyPaths().flatMap(settledPaths).map(foldPath)
      .some((path) => inside(path, key) || (removal && inside(key, path)));
    if (held) {
      throw createPrologueError("ROOT_PATH_PROTECTED", "The App keeps that path read-only: it can be read, but not changed, removed or moved through the workspace.");
    }
  }

  /**
   * 逐段向前走（`lstatSync`），而不是先 `existsSync` 再向上回溯：
   * 只要路径中间任何一段是**悬空符号链接**或**指向根外的符号链接**，在这一步立刻被 `lstatSync` 抓住并拒掉，
   * 绝不会因为 `existsSync` 跟随链接返回 `false` 而绕过中间链接检查（`V-P0-03`）。
   */
  private walkComponents(root: string, normalized: string, access: PathAccess): string {
    if (normalized === ".") {
      return root;
    }
    const segments = normalized.split("/");
    if (process.platform === "win32" && !segments.every(windowsFileSegment)) {
      throw createPrologueError("ROOT_PATH_DENIED", "That path does not name an ordinary workspace file.");
    }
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
        cur = access !== "read" && i + 1 === segments.length ? next : target;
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

  private resolveInsideForWrite(rootId: string, relativePath: string, access: PathAccess): string {
    const root = this.rootPath({ kind: "authorized-root", id: rootId, revision: 1 });
    const normalized = normalizeRelativePath(relativePath, access);
    return this.walkComponents(root, normalized, access);
  }

  /**
   * 给命令用的本地脚本解析（`./scripts/test.sh`、`node_modules/.bin/tsc`）：**按读的规则**在根里找、
   * 必须已存在、必须是普通文件，交出真实路径——指到根外的符号链接在这里就拒。
   */
  resolveScript(rootId: string, relativePath: string): string {
    const target = this.resolvePath(this.rootPath({ kind: "authorized-root", id: rootId, revision: 1 }), relativePath);
    closeSync(openRegularFile(target).handle);
    return target;
  }

  /** 读侧的解析：和写同一套逐段 `lstatSync` 根内校验，只是受保护元数据按读的规则判（`protectedSegmentOf`）。 */
  private resolvePath(root: string, relative: string): string {
    const normalized = normalizeRelativePath(relative, "read");
    return this.walkComponents(root, normalized, "read");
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

/** Validate exactly the descriptor used for all subsequent reads. */
function openRegularFile(target: string, purpose: "read" | "intake" = "read"): { handle: number; size: number } {
  let handle: number;
  try {
    handle = openSync(target, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK);
  } catch (error) {
    // ELOOP 专指「最后一段是符号链接」，那是逃逸尝试而不是找不到。
    if ((error as { code?: string } | undefined)?.code === "ELOOP") {
      throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
    }
    throw createPrologueError("ROOT_NOT_FOUND", "File was not found.");
  }
  try {
    const stat = fstatSync(handle);
    if (stat.isDirectory() && purpose === "read") {
      // **换 `list`，不是这条路径坏了。**
      throw createPrologueError(
        "WORKSPACE_IS_DIRECTORY",
        "That path is a directory; list it instead of reading it.",
      );
    }
    if (!stat.isFile()) {
      throw createPrologueError("WORKSPACE_READ_FAILED", "Only regular files can be read.");
    }
    return { handle, size: stat.size };
  } catch (error) {
    closeSync(handle);
    throw error;
  }
}

const readChunk = promisify(read);

/** Hash exactly the bytes passed to the consumer, with one open regular file. */
async function hashContents(
  handle: number,
  size: number,
  consume: (chunk: Buffer, offset: number) => void,
): Promise<{ digest: string; bytes: number }> {
  const hash = createHash("sha256");
  const scratch = Buffer.alloc(Math.min(STREAM_CHUNK, size));
  let bytes = 0;
  while (bytes < size) {
    const { bytesRead } = await readChunk(handle, scratch, 0, Math.min(scratch.length, size - bytes), bytes);
    if (bytesRead <= 0) break;
    const chunk = scratch.subarray(0, bytesRead);
    hash.update(chunk);
    consume(chunk, bytes);
    bytes += bytesRead;
  }
  return { bytes, digest: hash.digest("hex") };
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
  switch (extname(path).toLowerCase()) {
    case ".txt": return "text/plain";
    case ".md": case ".markdown": return "text/markdown";
    case ".json": return "application/json";
    case ".png": return "image/png";
    case ".jpg": case ".jpeg": return "image/jpeg";
    case ".gif": return "image/gif";
    case ".webp": return "image/webp";
    case ".pdf": return "application/pdf";
  }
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

  const rootName = basename(input.absolute);
  let sameNameChild = existsSync(join(input.absolute, rootName));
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
    if (relative === "" || relative === ".") return;
    if (relative === rootName) {
      const present = existsSync(join(input.absolute, relative));
      if (!present && !sameNameChild) return;
      sameNameChild = present;
    }
    try {
      if (normalizeRelativePath(relative, "read") !== relative.replaceAll("\\", "/")) return;
    } catch { return; }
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
  return foldPath(settledPath(path));
}

function foldPath(path: string): string {
  return CASE_INSENSITIVE ? path.toLowerCase() : path;
}

/** 有没有这一项，链接自己也算。看不了的（没权限、上级不是目录）当没有，由上一级接着解析。 */
function present(path: string): boolean {
  try { return lstatSync(path, { throwIfNoEntry: false }) !== undefined; } catch { return false; }
}

/** 这条路径真正在哪，或者将来会在哪：悬空的符号链接跟到它指的地方，没建出来的几段原样接上。 */
function settledPath(path: string, links = 0): string {
  let probe = resolve(path);
  const rest: string[] = [];
  for (;;) {
    // 先看在不在：没建出来的路径每次操作都会走到这里，靠抛错来分辨要慢上百倍。
    if (present(probe)) {
      try {
        return join(realpathSync.native(probe), ...rest);
      } catch {
        let target: string | undefined;
        if (links < 40) try { target = readlinkSync(probe); } catch { /* 不是链接 */ }
        if (target !== undefined) return settledPath(join(resolve(dirname(probe), target), ...rest), links + 1);
      }
    }
    const up = dirname(probe);
    if (up === probe) return join(probe, ...rest);
    rest.unshift(basename(probe));
    probe = up;
  }
}

/** 一处要护住的地方：真身，和最后一段若是链接时那个链接自己（换掉链接等于换掉它）。 */
export function settledPaths(path: string): string[] {
  const at = resolve(path);
  return [...new Set([settledPath(at), join(settledPath(dirname(at)), basename(at))])];
}

/** App 点名的路径（私有的、只读的）。没有这个选项就没有；有就必须答对，答错的那一次操作或命令不做。 */
export function appPaths(option: "privatePaths" | "readOnlyPaths", ask: (() => readonly string[]) | undefined): () => readonly string[] {
  if (ask === undefined) return () => [];
  return () => {
    let paths: unknown;
    try { paths = ask(); } catch { paths = undefined; }
    if (!Array.isArray(paths) || !paths.every((path) => typeof path === "string" && isAbsolute(path))) {
      throw createPrologueError("RUNTIME_OPTIONS_INVALID", `${option} must return absolute paths.`);
    }
    return paths;
  };
}
