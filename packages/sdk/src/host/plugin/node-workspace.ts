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
import { createHash, randomBytes } from "node:crypto";
import { basename, join, relative, resolve, sep } from "node:path";
import { createPrologueError, isPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { isProtectedSegment, isSkippedDir, normalizeRelativePath } from "../core/workspace-path.js";
import type { WorkspaceEntry, WorkspaceGrant, WorkspaceMatch } from "../core/contract.js";

const MAX_LIST = 256;
const MAX_SEARCH = 50;
// 一次搜索最多走过的文件数。原来 1024：中等仓库（几千个文件）搜到一半就停，还答成「没找到」。
const MAX_WALK = 20_000;
const MAX_READ = 64 * 1024;
// 搜索读的单个文件上限，和整份读取（MAX_READ）分开：原来超过 64KB 的文件在搜索里被悄悄跳过，
// 76KB 的样式文件里明明有，却答「没找到」。更大的文件仍跳过，并计入「没搜全」。
const MAX_SEARCH_FILE = 2 * 1024 * 1024;
const EXCERPT = 200;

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

  /** 已授权的所有根，真实路径。命令的 `PATH` 要躲开它们（`node-command-env.ts`）。 */
  rootPaths(): readonly string[] {
    return [...this.roots.values()];
  }

  authorize(path: string, requireCanonical = false): WorkspaceGrant {
    const canonical = authorizedDirectory(path, requireCanonical);
    const id = `root-${randomBytes(16).toString("hex")}`;
    this.roots.set(id, canonical);
    return {
      ref: mintRef("authorized-root", id),
      displayName: safeName(canonical),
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
       * 条数上界留着——那是一次 `readdir` 的自我保护，不是策略。
       */
      if (entries.length >= MAX_LIST) {
        continue;
      }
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
      const rel = posixRel(root, file);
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
    const buf = readWholeFile(target, Math.min(Math.max(maxBytes, MAX_READ), MAX_SEARCH_FILE));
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
   */
  readBytes(
    rootRef: ExactRef<"authorized-root">,
    path: string,
    offset: number,
    length: number,
  ): { bytes: Uint8Array; totalBytes: number; digest: string; mediaType: string | undefined } {
    if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(length) || length < 1) {
      throw createPrologueError("WORKSPACE_READ_FAILED", "A byte read needs a non-negative offset and a positive length.");
    }
    const root = this.rootPath(rootRef);
    const target = this.resolvePath(root, path);
    // 和文本那条同一个理由：打开一次，之后只认这个句柄。
    const buf = readWholeFile(target);
    // **摘要按整份算**，不是这一块——它是整份内容的身份。
    const digest = createHash("sha256").update(buf).digest("hex");
    // `subarray` 越界自己夹到空，所以这里不再多一道判断——多写的那
    // 一道看着更严，实际没差别。
    const end = Math.min(buf.byteLength, offset + length);
    const slice = buf.subarray(offset, end);
    return {
      bytes: new Uint8Array(slice),
      totalBytes: buf.byteLength,
      digest,
      mediaType: mediaTypeOf(target),
    };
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
  resolveForWrite(rootId: string, relativePath: string): string {
    const root = this.rootPath({ kind: "authorized-root", id: rootId, revision: 1 });
    const normalized = normalizeRelativePath(relativePath);
    if (normalized === ".") {
      return root;
    }
    const joined = resolve(root, ...normalized.split("/"));

    // `joined` 本身已存在（文件、目录或符号链接）时直接核它本身——
    // 只核最近已存在祖先的话，最后一段是链向根外的符号链接目录会被放过，
    // 再拿它当命令 `cwd`，进程就跑到根外去了。读路径（`resolvePath`）一直
    // 是 `realpath(joined)` 全核，写/命令这条与它看齐。
    let canonical: string | undefined;
    try {
      canonical = realpathSync(joined);
    } catch (error) {
      if (isPrologueError(error)) {
        throw error;
      }
      if ((error as { code?: string } | undefined)?.code !== "ENOENT") {
        // 不是“不存在”，而是解不开（权限、死循环链接等）：朝关着的方向错。
        throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
      }
    }
    if (canonical !== undefined) {
      assertInsideAndUnprotected(root, canonical);
      return joined;
    }
    rejectDanglingSymlink(joined);

    // 目标和它的父目录都可能还不存在（新建深路径），所以向上找到
    // **最近的已存在祖先**再核。只核直接父目录的话，`src/new.ts`
    // 在 `src/` 还没建出来时会直接崩。
    let probe = joined;
    for (;;) {
      const up = resolve(probe, "..");
      if (up === probe) {
        // 一路走到文件系统根都没找到——那肯定不在授权根里。
        throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
      }
      probe = up;
      if (existsSync(probe)) {
        break;
      }
    }
    const anchor = realpathSync(probe);
    assertInsideAndUnprotected(root, anchor);
    return joined;
  }

  private resolvePath(root: string, relative: string): string {
    const normalized = normalizeRelativePath(relative);
    const joined = normalized === "." ? root : resolve(root, ...normalized.split("/"));
    let canonical = joined;
    try {
      canonical = realpathSync(joined);
    } catch {
      // 目标不存在。要分清「不在这里」和「越根」——所以向上找到
      // **最近的已存在祖先**再判。只核直接父目录的话，深路径的
      // 父目录也不存在时会抛裸 ENOENT 出去。
      let probe = joined;
      for (;;) {
        const up = resolve(probe, "..");
        if (up === probe) {
          throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
        }
        probe = up;
        if (existsSync(probe)) {
          break;
        }
      }
      const anchor = realpathSync(probe);
      if (anchor !== root && !inside(root, anchor)) {
        throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
      }
      throw createPrologueError("ROOT_NOT_FOUND", "Path was not found.");
    }
    assertInsideAndUnprotected(root, canonical);
    return canonical;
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
        if (!inside(root, canonical)) {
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

function assertInsideAndUnprotected(root: string, canonical: string): void {
  if (canonical !== root && !inside(root, canonical)) {
    throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
  }
  const rel = relative(root, canonical);
  if (rel === "" || rel === ".") return;
  for (const segment of rel.replaceAll("\\", "/").split("/")) {
    if (isProtectedSegment(segment)) {
      throw createPrologueError(
        "ROOT_PATH_PROTECTED",
        `"${segment}" holds engine or VCS metadata and is not readable or writable through the workspace.`,
      );
    }
  }
}

function rejectDanglingSymlink(joined: string): void {
  try {
    if (lstatSync(joined).isSymbolicLink()) {
      throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
    }
  } catch (error) {
    if (isPrologueError(error)) throw error;
  }
}

/**
 * 只信句柄，不信路径。`O_NOFOLLOW` 让最后一段是符号链接时直接失败，
 * `fstat` 在同一个句柄上判类型和大小——不再有第二次按路径解析。
 */
function readWholeFile(target: string, max: number = MAX_READ): Buffer {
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
    if (stat.size > max) {
      /*
       * **换行窗或按字节读，不是这份文件坏了。**
       *
       * 上限写进消息里：不说的话调用方不知道该切多大，只能一次次试。
       */
      throw createPrologueError(
        "WORKSPACE_TOO_LARGE",
        `That file is ${stat.size} bytes, over the ${max}-byte limit for one whole read; ` +
          "read a line window instead (the read tool's offset and limit).",
      );
    }
    const buf = Buffer.alloc(stat.size);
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
}): WorkspaceWatch {
  const window = input.coalesceMs ?? DEFAULT_COALESCE_MS;
  /** 攒着还没发的：路径 → 合并了几条 + 定时器。 */
  const pending = new Map<string, { count: number; timer: NodeJS.Timeout }>();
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
    // 和「没人动过」在观感上一模一样。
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
    const held = pending.get(relative);
    if (held !== undefined) {
      // 洪水：同一条路径再来一次就并进去，**并且记着并了几条**。
      held.count += 1;
      return;
    }
    const timer = setTimeout(() => {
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
    }, window);
    timer.unref?.();
    pending.set(relative, { count: 0, timer });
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
        clearTimeout(held.timer);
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
