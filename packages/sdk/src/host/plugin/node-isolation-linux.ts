import { spawnSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { lstatSync, realpathSync, statSync } from "node:fs";
import { availableParallelism, homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { basename, dirname, extname, join, resolve } from "node:path";
import { createPrologueError, HARD_SENSITIVE, hitsHardSensitive } from "../../kernel/core/index.js";
import type { SandboxGrants } from "../core/index.js";
import type { Launch, ProgramAccess, RepositoryAccess } from "./node-isolation.js";
import linux from "./linux-isolation.json" with { type: "json" };

// Bubblewrap consumes the already compiled filter from its own descriptor.
// Command stdin remains an independent stream, including in interactive mode.
const BWRAP = "/usr/bin/bwrap";
const filter = () => Buffer.from(linux.seccomp, "base64");
/**
 * Runs inside the finished sandbox, in place of the command: one byte on descriptor 4 says every mount is in place, then
 * the descriptor is closed and the command replaces this shell (same process, same argv, no string is interpreted).
 * bwrap gives no such signal itself, and a setup failure would otherwise look like the command exiting with status 1.
 */
const ANNOUNCE_START = 'printf . >&4 && exec 4>&- && exec "$@"';

export function linuxAvailable(): boolean {
  if (process.arch !== "x64" && process.arch !== "arm64") return false;
  const probe = spawnSync(BWRAP, [...linux.base, ...linux.seal, "--seccomp", "0", "--", "/bin/sh", "-c", "exec /usr/bin/true"], {
    cwd: "/", env: {}, stdio: ["pipe", "ignore", "ignore"], input: filter(),
  });
  return probe.status === 0;
}

const denied = () => createPrologueError("COMMAND_DENIED", "The requested command scope is unavailable.");
const within = (path: string, base: string): boolean => path === base || path.startsWith(base + "/");
const hasPathSegment = (path: string, segment: string): boolean => {
  const needle = segment.toLowerCase();
  return path.split("/").some((part) => part.toLowerCase() === needle);
};

interface Mount {
  readonly path: string;
  readonly write: boolean;
  /** A program's own folder: nothing in it is hidden from the program. */
  readonly whole?: true;
}

// Only these names need their parent segments checked. A denied ancestor is never traversed.
const nested = new Set(HARD_SENSITIVE.filter(name => name.includes("/")).map(name => basename(name)));
const locations = HARD_SENSITIVE.filter(name => !linux.nameOnly.includes(name));

type Mask = "file" | "directory" | "git";

function fixedMasks(own: readonly string[]): Map<string, Mask> {
  const home = homedir();
  const masks = new Map<string, Mask>();
  for (const location of new Set([...own, ...locations.map(name => resolve(home, name))])) {
    try {
      const entry = lstatSync(location, { throwIfNoEntry: false });
      if (!entry) continue;
      // A fixed location may be a link into a dotfiles directory. Mask its target without walking it.
      const path = entry.isSymbolicLink() ? realpathSync.native(location) : location;
      const type = entry.isSymbolicLink() ? statSync(path) : entry;
      masks.set(path, type.isDirectory() ? "directory" : "file");
    } catch (error) {
      // A dangling link or a non-directory parent means there is no such file to mount.
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "ENOENT" && code !== "ENOTDIR") throw error;
    }
  }
  return masks;
}

function mask(args: string[], path: string, kind: Mask): void {
  if (kind === "file") {
    args.push("--ro-bind", "/dev/null", path);
    return;
  }
  args.push("--tmpfs", path);
  if (kind === "git") {
    const head = join(path, "HEAD");
    if (lstatSync(head, { throwIfNoEntry: false })?.isFile()) args.push("--ro-bind", head, head);
  }
  args.push("--remount-ro", path);
}

// A pathname socket can live outside every writable tree (including another command's CONNECT relay).
// Another process may remove a listed socket before bwrap mounts over it. bwrap then cannot create the mount point on
// the read-only root and stops before the command runs; the Host sees that (`announcesStart`, `hidden`) and launches again
// with a fresh list.
// Get bound paths from the kernel without enumerating the directories that contain them.
async function hostSockets(masks: Map<string, Mask>, signal: AbortSignal): Promise<void> {
  const table = await readFile("/proc/net/unix", { encoding: "utf8", signal });
  const addresses = new Set(Array.from(table.matchAll(/^(?:\S+ +){7}(\/.*)$/gm), match => match[1]!));
  for (const address of addresses) {
    try {
      const path = realpathSync.native(address);
      if (lstatSync(path, { throwIfNoEntry: false })?.isSocket()) masks.set(path, "file");
    } catch (error) {
      // Other users' private listeners can be inaccessible, and sockets disappear between snapshots.
      if (!["ENOENT", "ENOTDIR", "EACCES", "EPERM"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
    }
  }
}

/**
 * The App's read-only paths inside a writable tree. Every folder above one becomes a mount point of its own, still writable: Linux
 * refuses to rename a mount point, so the folder cannot be moved away and another put in its place.
 */
function readOnlyBinds(mounts: readonly Mount[], paths: readonly string[]): string[] {
  const held = new Set<string>(), above = new Set<string>();
  for (const path of paths) {
    const tree = mounts.filter(mount => within(path, mount.path)).at(-1);
    if (!tree?.write || lstatSync(path, { throwIfNoEntry: false }) === undefined || lstatSync(path).isSymbolicLink()) continue;
    held.add(path);
    for (let dir = dirname(path); dir !== tree.path && within(dir, tree.path); dir = dirname(dir)) above.add(dir);
  }
  const byDepth = (a: string, b: string) => a.length - b.length;
  return [...[...above].sort(byDepth).flatMap(dir => ["--bind", dir, dir]), ...[...held].sort(byDepth).flatMap(path => ["--ro-bind", path, path])];
}

// Mounts are already ordered from parents to children. The workspace is scanned even for read-only Git diagnostics.
// Returns the paths it hides.
async function protections(
  args: string[], root: string, mounts: readonly Mount[], own: readonly string[], signal: AbortSignal, repo?: RepositoryAccess,
): Promise<string[]> {
  signal.throwIfAborted();
  const masks = fixedMasks(own);
  const repository = (path: string) => path === repo?.metadata || (repo?.source && path === join(repo.source, ".git"));
  // Git searches upwards. Check just .git at each ancestor, never list siblings.
  for (let dir = dirname(root); ; dir = dirname(dir)) {
    const path = join(dir, ".git");
    if (!masks.has(path) && !repository(path)) {
      const entry = lstatSync(path, { throwIfNoEntry: false });
      if (entry && !entry.isSymbolicLink()) masks.set(path, entry.isDirectory() ? "git" : "file");
    }
    if (dir === "/") break;
  }
  const pending: string[] = [];
  for (const { path, write, whole } of mounts) {
    if (whole || (!write && path !== root) || masks.has(path) || hasPathSegment(path, "node_modules")) continue;
    if (pending.some(parent => within(path, parent))) continue;
    if (lstatSync(path).isDirectory()) pending.push(path);
  }
  const parallelism = availableParallelism();
  while (pending.length) {
    signal.throwIfAborted();
    await Promise.all(pending.splice(-parallelism).map(async dir => {
      let entries;
      try { entries = await readdir(dir, { withFileTypes: true }); }
      catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === "ENOENT") return;
        if (code !== "EACCES" && code !== "EPERM") throw error;
        // No reliable list of sensitive children, even if the directory permits searches.
        masks.set(dir, "directory");
        return;
      }
      for (const item of entries) {
        if (item.isSymbolicLink()) continue;
        const name = item.name.toLowerCase();
        const path = dir + "/" + item.name;
        if (masks.has(path) || mounts.some(mount => mount.whole && mount.path === path)) continue;
        const git = name === ".git";
        if (git && repository(path)) continue;
        if (git || item.isSocket() || hitsHardSensitive(nested.has(name) ? path : name)) {
          masks.set(path, item.isDirectory() ? (git ? "git" : "directory") : "file");
          continue;
        }
        if (!item.isDirectory()) continue;
        if (name === "node_modules") {
          // A command may change the workspace's own dependencies; those of any other writable tree stay read-only.
          const workspace = mounts.some(m => m.path === root && m.write) && within(path, root);
          if (!workspace && mounts.some(m => m.write && within(path, m.path))) args.push("--ro-bind", path, path);
          continue;
        }
        pending.push(path);
      }
    }));
  }
  // Sockets come and go with other programs: list them last, so the fewest can vanish before bwrap mounts over them.
  await hostSockets(masks, signal);
  // Apply after all binds, including other trees' read-only node_modules. Cover children before hiding a parent.
  const hidden: string[] = [];
  for (const [path, kind] of [...masks].sort(([a], [b]) => b.length - a.length)) {
    if (linux.privateMounts.some(base => within(path, base)) && !mounts.some(m => within(path, m.path))) continue;
    mask(args, path, kind);
    hidden.push(path);
  }
  return hidden;
}

export async function linuxLaunch(
  root: string, cwd: string, store: string, command: Launch,
  signal: AbortSignal, grants?: SandboxGrants, repo?: RepositoryAccess,
  caches: readonly string[] = [], temp?: string, privatePaths: readonly string[] = [], own?: ProgramAccess,
  readOnlyPaths: readonly string[] = [],
): Promise<Launch> {
  const mounts: Mount[] = [{ path: root, write: !repo?.diagnosticArgv && !hasPathSegment(root, "node_modules") }];
  const args = linux.base.filter(arg => arg !== "--unshare-net" || !own?.openNetwork);
  let hidden: string[];
  try {
    for (const path of caches) mounts.push({ path, write: true });
    if (temp) mounts.push({ path: temp, write: true });
    if (own?.directory) mounts.push({ path: own.directory, write: true, whole: true });
    for (const grant of grants?.paths ?? []) {
      const path = realpathSync(grant.path);
      if (grant.access === "write" && hasPathSegment(path, "node_modules")) throw denied();
      mounts.push({path,write: grant.access === "write"});
    }
    if (repo?.source && repo.source !== repo.metadata) {
      const stage = dirname(repo.metadata);
      if (realpathSync(stage) !== stage || !within(stage, root) || stage === root || within(repo.source,stage)) throw denied();
      mounts[0] = {path:root,write:false};
      if (repo.source !== root) mounts.push({path:repo.source,write:false});
      mounts.push({path:stage,write:true});
    }
    mounts.sort((a,b) => a.path.length - b.path.length);
    for (const { path, write } of mounts) {
      // Starting the walk here must not bypass a protected ancestor.
      if (path === "/" || within(path, store) || hitsHardSensitive(path) || hasPathSegment(path, ".git")) throw denied();
      args.push(write ? "--bind" : "--ro-bind", path, path);
    }
    args.push(...readOnlyBinds(mounts, readOnlyPaths));
    hidden = await protections(args, root, mounts, [store, ...privatePaths], signal, repo);
  } catch {
    signal.throwIfAborted();
    throw denied();
  }
  if (command.endpoint) {
    if (typeof command.endpoint.address !== "string") throw denied();
    // This command's own relay closes, and its socket goes, whenever the launcher exits: that says nothing about the setup.
    const relay = join(realpathSync.native(dirname(command.endpoint.address)), basename(command.endpoint.address));
    hidden = hidden.filter(path => path !== relay);
    const module = fileURLToPath(import.meta.url);
    const script = join(dirname(module), "node-connect-relay" + extname(module));
    args.push("--ro-bind",process.execPath,"/run/prologue/node",
      "--ro-bind",script,"/run/prologue/relay.mjs",
      "--ro-bind",command.endpoint.address,"/run/prologue/host.sock");
  }
  if (own?.openNetwork) {
    // Name servers are often listed in a file under /run, which the sandbox replaces.
    try {
      const names = realpathSync("/etc/resolv.conf");
      if (within(names, "/run")) args.push("--ro-bind", names, names);
    } catch { /* No list of name servers: nothing to show. */ }
  }
  args.push(...linux.seal, "--chdir", cwd, "--seccomp", "3", "--", "/bin/sh", "-c", ANNOUNCE_START, "sh");
  if (command.endpoint) args.push("/run/prologue/node","/run/prologue/relay.mjs","/run/prologue/host.sock");
  args.push(command.executable, ...command.argv);
  return { executable: BWRAP, argv: args, seccomp: filter(), announcesStart: true, hidden, ...(command.endpoint && {endpoint: command.endpoint}) };
}
