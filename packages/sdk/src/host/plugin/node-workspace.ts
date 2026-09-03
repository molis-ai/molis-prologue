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
  statSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { basename, join, relative, resolve, sep } from "node:path";
import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { isSkippedDir, normalizeRelativePath } from "../core/workspace-path.js";
import type { WorkspaceEntry, WorkspaceGrant, WorkspaceMatch } from "../core/contract.js";

const MAX_LIST = 256;
const MAX_SEARCH = 50;
const MAX_WALK = 1024;
const MAX_READ = 64 * 1024;
const EXCERPT = 200;

export class NodeWorkspace {
  private readonly roots = new Map<string, string>();
  private nextId = 1;

  authorize(path: string): WorkspaceGrant {
    if (typeof path !== "string" || path.trim().length < 1) {
      throw createPrologueError("RUNTIME_OPTIONS_INVALID", "path is required.");
    }
    let canonical: string;
    try {
      canonical = realpathSync(resolve(path.trim()));
    } catch {
      throw createPrologueError("ROOT_NOT_FOUND", "The folder does not exist.");
    }
    if (!statSync(canonical).isDirectory()) {
      throw createPrologueError("RUNTIME_OPTIONS_INVALID", "path must be a directory.");
    }
    const id = `root-${this.nextId}`;
    this.nextId += 1;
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
      if (entries.length >= MAX_LIST || isSkippedDir(name)) {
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
  ): { matches: WorkspaceMatch[] } {
    if (query.length < 1) {
      throw createPrologueError("RUNTIME_OPTIONS_INVALID", "query is required.");
    }
    const root = this.rootPath(rootRef);
    const start = this.resolvePath(root, path);
    const matches: WorkspaceMatch[] = [];
    this.walk(root, start, 0, (file) => {
      if (matches.length >= MAX_SEARCH) {
        return false;
      }
      let text: string;
      try {
        const buf = readWholeFile(file);
        if (buf.includes(0) || buf.byteLength > MAX_READ) {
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
    });
    return { matches };
  }

  read(
    rootRef: ExactRef<"authorized-root">,
    path: string,
  ): { path: string; text: string; digest: string } {
    const root = this.rootPath(rootRef);
    const target = this.resolvePath(root, path);
    // 打开一次，之后只认这个句柄。原来是「校验一条路径，再按路径重新
    // 打开」——两次解析之间最后一段可以被换成指向根外的符号链接，
    // 检查过的和读到的就不是同一个东西了。
    const buf = readWholeFile(target);
    if (buf.includes(0)) {
      throw createPrologueError("WORKSPACE_READ_FAILED", "Binary files are not supported.");
    }
    // **按字节算**，再解码。顺序反了就变成对解码结果的断言。
    const digest = createHash("sha256").update(buf).digest("hex");
    return { path: posixRel(root, target), text: buf.toString("utf8"), digest };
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
    if (anchor !== root && !inside(root, anchor)) {
      throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
    }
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
    if (!inside(root, canonical)) {
      throw createPrologueError("ROOT_PATH_DENIED", "Path is outside the authorized root.");
    }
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
        stat = statSync(full);
      } catch {
        continue;
      }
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

/**
 * 只信句柄，不信路径。`O_NOFOLLOW` 让最后一段是符号链接时直接失败，
 * `fstat` 在同一个句柄上判类型和大小——不再有第二次按路径解析。
 */
function readWholeFile(target: string): Buffer {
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
      throw createPrologueError("WORKSPACE_READ_FAILED", "Path is a directory.");
    }
    if (!stat.isFile()) {
      throw createPrologueError("WORKSPACE_READ_FAILED", "Only regular files can be read.");
    }
    if (stat.size > MAX_READ) {
      throw createPrologueError("WORKSPACE_READ_FAILED", "File is larger than 64KB.");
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
