import { spawnSync } from "node:child_process";
import { readdir } from "node:fs/promises";
import { lstatSync, realpathSync } from "node:fs";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { basename, dirname, extname, join } from "node:path";
import { createPrologueError, HARD_SENSITIVE, hitsHardSensitive } from "../../kernel/core/index.js";
import type { SandboxGrants } from "../core/index.js";
import type { Launch, RepositoryAccess } from "./node-isolation.js";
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

interface Mount {
  readonly path: string;
  readonly write: boolean;
}

// Only these names need their parent segments checked. A denied ancestor is never traversed.
const nested = new Set(HARD_SENSITIVE.filter(name => name.includes("/")).map(name => basename(name)));

// Bubblewrap masks concrete paths. Walk the visible disk once, after binding writable trees, without following links
// or reading file contents. Private system mounts replace the corresponding host trees.
async function protections(
  args: string[], mounts: readonly Mount[], store: string, signal: AbortSignal, repo?: RepositoryAccess,
): Promise<void> {
  const pending = ["/", ...mounts.map(m => m.path).filter(path => linux.privateMounts.some(base => within(path, base)) && lstatSync(path).isDirectory())];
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
        args.push("--tmpfs", dir, "--remount-ro", dir);
        return;
      }
      for (const item of entries) {
        if (item.isSymbolicLink()) continue;
        const name = item.name.toLowerCase();
        const path = dir === "/" ? "/" + item.name : dir + "/" + item.name;
        if (dir === "/" && linux.privateMounts.includes(path)) continue;
        const git = name === ".git";
        if (git && (path === repo?.metadata || (repo?.source && path === join(repo.source, ".git")))) continue;
        if (git || path === store || item.isSocket() || hitsHardSensitive(nested.has(name) ? path : name)) {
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
        if (name === "node_modules" && mounts.some(m => m.write && within(path, m.path))) args.push("--ro-bind", path, path);
        pending.push(path);
      }
    }));
  }
}

export async function linuxLaunch(
  root: string, cwd: string, store: string, command: Launch,
  signal: AbortSignal, grants?: SandboxGrants, repo?: RepositoryAccess,
  caches: readonly string[] = [], temp?: string,
): Promise<Launch> {
  const mounts: Mount[] = [{ path: root, write: !repo?.diagnosticArgv }];
  const args = [...linux.base];
  try {
    for (const path of caches) mounts.push({ path, write: true });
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
    mounts.sort((a,b) => a.path.length - b.path.length);
    for (const { path, write } of mounts) {
      if (path === "/" || within(path,store)) throw denied();
      args.push(write ? "--bind" : "--ro-bind", path, path);
    }
    await protections(args, mounts, store, signal, repo);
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
