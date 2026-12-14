import { spawnSync } from "node:child_process";
import { readdir } from "node:fs/promises";
import { lstatSync, realpathSync } from "node:fs";
import { availableParallelism, homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, extname, join } from "node:path";
import { createPrologueError, hitsHardSensitive } from "../../kernel/core/index.js";
import type { SandboxGrants } from "../core/index.js";
import type { CommandDirectories, Launch, RepositoryAccess } from "./node-isolation.js";
import linux from "./linux-isolation.json" with { type: "json" };

// Bubblewrap consumes the already compiled filter from its own descriptor.
// Command stdin remains an independent stream, including in interactive mode.
const BWRAP = "/usr/bin/bwrap";
const filter = () => Buffer.from(linux.seccomp, "base64");

export function linuxAvailable(): boolean {
  if (process.arch !== "x64" && process.arch !== "arm64") return false;
  const probe = spawnSync(BWRAP, [...linux.base, ...linux.seal, "--seccomp", "0", "--", "/usr/bin/true"], {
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

/** Cargo's registry token file, wherever a mounted tree holds it. */
const cargoCredentials = (path: string): boolean => /\/\.cargo\/credentials(\.toml)?$/i.test(path);

interface Mount {
  readonly path: string;
  readonly write: boolean;
}

// Bind only explicitly selected trees. Keep symlinks inside the namespace.
// Do not decode any file contents or chase links while locating protected entries.
async function protections(
  args: string[], root: string, store: string, signal: AbortSignal, repo?: RepositoryAccess, depth = Infinity,
): Promise<void> {
  if (!lstatSync(root).isDirectory()) return;
  // An App-declared toolchain or cache holds whole package trees: only its top levels are walked, where a token or a
  // repository sits (`.cargo/credentials.toml`, a `.git`). The workspace and named grants are walked whole.
  const levels = new Map<string, number>([[root, 0]]);
  const pending = [root];
  // Read independent directories concurrently, with work in flight proportional
  // to the CPU allocation. Every entry is still visited, including dependencies.
  const parallelism = availableParallelism();
  while (pending.length) {
    signal.throwIfAborted();
    const batch = pending.splice(-parallelism);
    const entries = await Promise.all(batch.map(dir => readdir(dir, { withFileTypes: true })));
    for (const [index, children] of entries.entries()) {
      const current = batch[index]!;
      for (const item of children) {
        if (item.isSymbolicLink()) continue;
        const path = join(current, item.name);
        const name = item.name.toLowerCase();
        const git = name === ".git";
        if (git && (path === repo?.metadata || (repo?.source && path === join(repo.source, ".git")))) continue;
        if (git || path === store || hitsHardSensitive(item.name) || cargoCredentials(path)) {
          if (item.isDirectory()) {
            args.push("--tmpfs", path);
            if (git) {
              const head = join(path, "HEAD");
              if (lstatSync(head, { throwIfNoEntry: false })?.isFile()) args.push("--ro-bind", head, head);
            }
            args.push("--remount-ro", path);
          } else args.push("--ro-bind", "/dev/null", path);
          continue;
        }
        if (!item.isDirectory()) continue;
        if (name === "node_modules") args.push("--ro-bind", path, path);
        const level = (levels.get(current) ?? 0) + 1;
        if (level >= depth) continue;
        levels.set(path, level);
        pending.push(path);
      }
    }
  }
}

export async function linuxLaunch(
  root: string, cwd: string, store: string, command: Launch, target: string,
  signal: AbortSignal, grants?: SandboxGrants, repo?: RepositoryAccess,
  directories: CommandDirectories = { toolchains: [], caches: [] }, temp?: string,
): Promise<Launch> {
  const mounts: Mount[] = [{ path: root, write: !repo?.diagnosticArgv }];
  const args = [...linux.base];
  // The person's Git configuration, read-only, as on macOS. Credentials and keys are never in these paths.
  let home: string | undefined;
  try { home = realpathSync(homedir()); } catch { home = undefined; }
  if (home && home !== "/") for (const path of [join(home, ".gitconfig"), ...["config", "ignore", "attributes"].map(name => join(home!, ".config", "git", name))]) {
    args.push("--ro-bind-try", path, path);
  }
  try {
    // The App's toolchains (read and run) and caches (read and write), and this command's own temporary directory; protected
    // entries inside them are masked like the workspace's.
    for (const path of directories.toolchains) mounts.push({ path, write: false });
    for (const path of directories.caches) mounts.push({ path, write: true });
    if (temp) mounts.push({ path: temp, write: true });
    for (const grant of grants?.paths ?? []) {
      const path = realpathSync(grant.path);
      if (within(path, store) || hitsHardSensitive(path) || hasPathSegment(path, ".git") || (grant.access === "write" && hasPathSegment(path, "node_modules"))) throw denied();
      mounts.push({path,write: grant.access === "write"});
    }
    if (repo?.source && repo.source !== repo.metadata) {
      const stage = dirname(repo.metadata);
      if (realpathSync(stage) !== stage || !within(stage, root) || stage === root || within(repo.source,stage)) throw denied();
      mounts[0] = {path:root,write:false};
      if (repo.source !== root) mounts.push({path:repo.source,write:false});
      mounts.push({path:stage,write:true});
    }
    if (within(target, store)) throw denied();
    mounts.sort((a,b) => a.path.length - b.path.length);
    for (const { path, write } of mounts) {
      if (path === "/" || within(path,store)) throw denied();
      args.push(write ? "--bind" : "--ro-bind", path, path);
    }
    const covered = (path: string) => linux.system.some(base => within(path, base)) || mounts.some(m => within(path,m.path));
    if (!covered(command.executable)) args.push("--ro-bind", target, command.executable);
    const declared = new Set([...directories.toolchains, ...directories.caches]);
    for (const [index, { path }] of mounts.entries()) {
      if (!mounts.slice(0,index).some(parent => within(path,parent.path))) await protections(args, path, store, signal, repo, declared.has(path) ? 2 : Infinity);
    }
  } catch {
    signal.throwIfAborted();
    throw denied();
  }
  if (command.endpoint) {
    if (typeof command.endpoint.address !== "string") throw denied();
    const module = fileURLToPath(import.meta.url);
    const script = join(dirname(module), "node-connect-relay" + extname(module));
    args.push("--ro-bind",process.execPath,"/run/prologue/node",
      "--ro-bind",script,"/run/prologue/relay.mjs",
      "--ro-bind",command.endpoint.address,"/run/prologue/host.sock");
  }
  args.push(...linux.seal, "--chdir", cwd, "--seccomp", "3", "--");
  if (command.endpoint) args.push("/run/prologue/node","/run/prologue/relay.mjs","/run/prologue/host.sock");
  args.push(command.executable, ...command.argv);
  return { executable: BWRAP, argv: args, seccomp: filter(), ...(command.endpoint && {endpoint: command.endpoint}) };
}
