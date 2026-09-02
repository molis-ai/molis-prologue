import { realpathSync, readdirSync, readFileSync, statSync } from "node:fs";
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
        kind = statSync(full).isDirectory() ? "dir" : "file";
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
        const buf = readFileSync(file);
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

  read(rootRef: ExactRef<"authorized-root">, path: string): { path: string; text: string } {
    const root = this.rootPath(rootRef);
    const target = this.resolvePath(root, path);
    let buf: Buffer;
    try {
      buf = readFileSync(target);
    } catch {
      throw createPrologueError("ROOT_NOT_FOUND", "File was not found.");
    }
    if (statSync(target).isDirectory()) {
      throw createPrologueError("WORKSPACE_READ_FAILED", "Path is a directory.");
    }
    if (buf.includes(0)) {
      throw createPrologueError("WORKSPACE_READ_FAILED", "Binary files are not supported.");
    }
    if (buf.byteLength > MAX_READ) {
      throw createPrologueError("WORKSPACE_READ_FAILED", "File is larger than 64KB.");
    }
    return { path: posixRel(root, target), text: buf.toString("utf8") };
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

  private resolvePath(root: string, relative: string): string {
    const normalized = normalizeRelativePath(relative);
    const joined = normalized === "." ? root : resolve(root, ...normalized.split("/"));
    let canonical = joined;
    try {
      canonical = realpathSync(joined);
    } catch {
      const parent = realpathSync(resolve(joined, ".."));
      if (!inside(root, parent)) {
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
