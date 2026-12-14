import { spawnSync } from "node:child_process";
import { accessSync, constants, lstatSync, mkdtempSync, realpathSync, rmSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { createPrologueError, hitsHardSensitive } from "../../kernel/core/index.js";
import { commandProgram, gitDiagnostic, normalizeRelativePath, type CommandRequest, type SandboxGrants } from "../core/index.js";
import type { CommandEndpoint, CommandNetwork } from "./node-command-network.js";
import { linuxAvailable, linuxLaunch } from "./node-isolation-linux.js";
import profile from "./seatbelt.json" with { type: "json" };

const SEATBELT = "/usr/bin/sandbox-exec";

/** The real home directory, or a directory that holds nothing when there is none. Read-only configuration rules are relative to it. */
function realHome(): string {
  try { const home = realpathSync(homedir()); return home === "/" ? "/var/empty" : home; } catch { return "/var/empty"; }
}

/**
 * The App's toolchain (read and run) and cache (read and write) directories, as each command may use them: real, existing
 * directories, never `/`, the home directory or anything holding it, the Host's store or anything holding it, a `.git` tree or a
 * protected path. A cache is never in a `node_modules` tree and never holds the person's Git configuration; a toolchain and a
 * cache never overlap, so nothing read-only becomes writable. Checked once, when the Host is built.
 */
export function commandDirectories(toolchains: readonly string[] | undefined, caches: readonly string[] | undefined, store: string): CommandDirectories {
  let home: string | undefined, storeReal: string;
  try { home = realpathSync(homedir()); } catch { home = undefined; }
  try { storeReal = realpathSync(store); } catch { storeReal = resolve(store); }
  const within = (path: string, base: string) => path === base || path.startsWith(base + "/");
  const check = (paths: readonly string[] | undefined, write: boolean): readonly string[] => {
    if (paths === undefined) return Object.freeze([]);
    if (!Array.isArray(paths)) throw invalidDirectories();
    const out: string[] = [];
    for (const raw of paths) {
      if (typeof raw !== "string" || !isAbsolute(raw)) throw invalidDirectories();
      let real: string;
      try { real = realpathSync(raw); } catch { throw invalidDirectories(); }
      if (real === "/" || (home !== undefined && within(home, real)) || within(real, storeReal) || within(storeReal, real)
        || hitsHardSensitive(real) || hasPathSegment(real, ".git") || !statSync(real).isDirectory()) throw invalidDirectories();
      if (write && (hasPathSegment(real, "node_modules")
        || (home !== undefined && (within(join(home, ".gitconfig"), real) || within(join(home, ".config", "git"), real))))) throw invalidDirectories();
      if (!out.includes(real)) out.push(real);
    }
    return Object.freeze(out);
  };
  const read = check(toolchains, false), written = check(caches, true);
  if (read.some(tool => written.some(cache => within(tool, cache) || within(cache, tool)))) throw invalidDirectories();
  return Object.freeze({ toolchains: read, caches: written });
}
const invalidDirectories = () => createPrologueError("RUNTIME_OPTIONS_INVALID",
  "commandToolchains and commandCaches take existing absolute directories, never /, the home directory or above it, the Host's store, a .git or node_modules tree, the person's Git configuration or a protected path, and never overlapping each other.");

/** What the App lets every command use beyond its workspace: toolchains to read and run, caches to read and write. */
export interface CommandDirectories { readonly toolchains: readonly string[]; readonly caches: readonly string[] }
const NO_DIRECTORIES: CommandDirectories = Object.freeze({ toolchains: Object.freeze([]), caches: Object.freeze([]) });

export interface Launch {
  readonly endpoint?: CommandEndpoint;
  /** Removes what the Host made for this one command (its private temporary directory) once the process has ended. */
  readonly releaseDirectory?: () => void;
  readonly seccomp?: Uint8Array;
  readonly executable: string;
  readonly argv: readonly string[];
}

function pathToProgram(file: string, path: string | undefined): string {
  // Resolve with the child's already filtered PATH. The sandbox launcher itself
  // would otherwise turn a missing executable into an ordinary nonzero exit.
  if (isAbsolute(file)) return file;
  for (const dir of (path ?? "/usr/bin:/bin").split(delimiter)) {
    if (!isAbsolute(dir)) continue;
    try {
      const candidate = join(realpathSync(dir), file);
      if (!statSync(candidate).isFile()) continue;
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch { /* Continue searching PATH like execvp. */ }
  }
  throw createPrologueError("COMMAND_FAILED", "That executable could not be started.");
}

export interface RepositoryAccess {
  readonly metadata: string;
  readonly diagnosticArgv?: readonly string[];
  readonly source?: string;
}

function hasPathSegment(path: string, segment: string): boolean {
  const needle = segment.toLowerCase();
  return path.split(/[\\/]/).some((part) => part.toLowerCase() === needle);
}

function resolveCheckoutDirectory(root: string, rawDirectory: string): string {
  const directory = normalizeRelativePath(rawDirectory);
  if (directory === "." || hitsHardSensitive(directory) || hasPathSegment(directory, ".git")) {
    throw createPrologueError("COMMAND_DENIED", "A checkout needs its own directory.");
  }
  let current = root;
  for (const segment of directory.split("/")) {
    const next = join(current, segment);
    const stat = lstatSync(next, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink()) {
      throw createPrologueError("COMMAND_DENIED", "A checkout needs its own directory.");
    }
    if (stat !== undefined) {
      let resolved: string;
      try { resolved = realpathSync(next); }
      catch { throw createPrologueError("COMMAND_DENIED", "A checkout needs its own directory."); }
      if (resolved !== root && !resolved.startsWith(root + "/")) {
        throw createPrologueError("COMMAND_DENIED", "A checkout needs its own directory.");
      }
      if (hitsHardSensitive(resolved) || hasPathSegment(resolved, ".git")) {
        throw createPrologueError("COMMAND_DENIED", "A checkout needs its own directory.");
      }
      current = resolved;
    } else {
      current = next;
    }
  }
  if (current === root) throw createPrologueError("COMMAND_DENIED", "A checkout needs its own directory.");
  return current;
}

function repositoryAccess(root: string, store: string, request: Omit<CommandRequest, "rootRef">): RepositoryAccess | undefined {
  if (request.executable !== "git") return undefined;
  const scope = request.checkout;
  if (!scope) {
    const { prefix, commands } = gitDiagnostic;
    const argv = prefix.every((value, i) => request.argv[i] === value)
      ? request.argv.slice(prefix.length) : request.argv;
    return commands.includes(argv[0] ?? "")
      ? { metadata: join(root, ".git"), diagnosticArgv: argv } : undefined;
  }
  if (!gitDiagnostic.checkoutPrefix.every((value, i) => request.argv[i] === value)) {
    throw createPrologueError("COMMAND_DENIED", "Checkout commands must include the required safe Git flags.");
  }
  const dir = resolveCheckoutDirectory(root, scope.directory);
  const metadata = join(dir, ".git");
  if (scope.localSource === undefined) return { metadata, source: metadata };
  try {
    const path = scope.localSource;
    const absolute = path.startsWith("file:") ? fileURLToPath(path) : resolve(dir, path);
    const source = realpathSync(absolute);
    if (hitsHardSensitive(source) || hasPathSegment(source, ".git") || source === "/" || source === store || source.startsWith(store + "/") || !statSync(source).isDirectory()) throw new Error();
    return { metadata, source };
  } catch {
    throw createPrologueError("COMMAND_DENIED", "The selected repository is not available.");
  }
}

function seatbelt(root: string, store: string, command: Launch, target: string, grants?: SandboxGrants, repo?: RepositoryAccess, escalate = false, endpoint?: CommandEndpoint, directories: CommandDirectories = NO_DIRECTORIES, temp?: string): Launch {
  const argv = ["-D", "ROOT=" + root, "-D", "STORE=" + store, "-D", "EXECUTABLE=" + target, "-D", "HOME=" + realHome()];
  const rules: string[] = [...profile.base];
  // macOS checks file-test-existence on the requested spelling, before it
  // checks content access on the resolved file. Only expose verified aliases.
  function allowAlias(key: string, canonical: string, original?: string): void {
    const candidate = original ?? (canonical.startsWith("/private/") ? canonical.slice("/private".length) : canonical);
    if (candidate === canonical) return;
    try { if (realpathSync(candidate) !== canonical) return; } catch { return; }
    argv.push("-D", key + "=" + candidate);
    rules.push(`(allow file-test-existence (subpath (param "${key}")))`);
  }
  allowAlias("ROOT_ALIAS", root);
  // Git looks for a repository in each directory above the workspace: it may see whether a .git is there, never inside it.
  for (let index = 0, dir = dirname(root); ; index++, dir = dirname(dir)) {
    argv.push("-D", `ABOVE_GIT_${index}=${join(dir, ".git")}`);
    rules.push(`(allow file-read-metadata file-test-existence (literal (param "ABOVE_GIT_${index}")))`);
    if (dir === dirname(dir)) break;
  }
  for (const [index, item] of (grants?.paths ?? []).entries()) {
    let path: string;
    try { path = realpathSync(item.path); }
    catch { throw createPrologueError("COMMAND_DENIED", "The requested path grant is unavailable."); }
    if (hitsHardSensitive(path) || hasPathSegment(path, ".git") || (item.access === "write" && hasPathSegment(path, "node_modules")) || path === store || path.startsWith(store + "/")) {
      throw createPrologueError("COMMAND_DENIED", "The requested path is protected.");
    }
    const name = `EXTRA_${index}`;
    allowAlias(name + "_ALIAS", path, item.path);
    argv.push("-D", name + "=" + path);
    // Only Host-generated names enter the profile. OS paths are always data.
    const rights = item.access === "write" ? "file-read* file-test-existence file-write*" : "file-read* file-test-existence";
    rules.push(`(allow ${rights} (subpath (param "${name}")))`);
  }
  // The App's toolchains (read and run) and caches (read and write). Protected names inside them stay denied (boundary, below).
  const directory = (name: string, path: string, rights: string) => {
    allowAlias(name + "_ALIAS", path);
    argv.push("-D", name + "=" + path);
    rules.push(`(allow file-read-metadata file-test-existence (path-ancestors (param "${name}")))`, `(allow ${rights} (subpath (param "${name}")))`);
  };
  for (const [index, path] of directories.toolchains.entries()) directory(`TOOLCHAIN_${index}`, path, "file-read* file-test-existence file-map-executable");
  for (const [index, path] of directories.caches.entries()) directory(`CACHE_${index}`, path, "file-read* file-test-existence file-write*");
  // This command's own temporary directory, removed when it ends.
  if (temp) directory("TEMP", temp, "file-read* file-test-existence file-write* file-map-executable");
  if (escalate) rules.push(...profile.outsideWorkspace);
  if (repo) {
    argv.push("-D", "METADATA=" + repo.metadata);
    if (repo.source) argv.push("-D", "SOURCE=" + repo.source);
    rules.push(...(repo.source ? profile.checkout : profile.diagnostic));
  } else rules.push(...profile.repository);
  rules.push(...profile.boundary);
  if (endpoint) rules.push(profile.connect.replace("{PORT}", String(endpoint.address)));
  argv.push("-p", rules.join("\n"), command.executable, ...command.argv);
  return { executable: SEATBELT, argv, ...(endpoint && {endpoint}) };
}

// The probe runs a trusted, side-effect-free program with the same profile as
// actual commands. Some machines have the executable but cannot apply a profile.
let seatbeltReady = false;
function available(): boolean {
  if (process.platform === "linux") return linuxAvailable();
  if (process.platform !== "darwin") return false;
  if (seatbeltReady) return true;
  const probe = seatbelt("/var/empty", "/var/empty", { executable: "/usr/bin/true", argv: [] }, "/usr/bin/true");
  const result = spawnSync(probe.executable, probe.argv, { env: {}, cwd: "/", stdio: "ignore" });
  seatbeltReady = result.status === 0;
  return seatbeltReady;
}

export class CommandIsolation {
  constructor(private readonly store: string, private readonly consent?: "user-approved", private readonly enabled = false, private readonly windowsJobPath?: string, private readonly network?: CommandNetwork,
    private readonly directories: CommandDirectories = NO_DIRECTORIES) {}

  get commandEscalation(): boolean {
    return this.enabled && process.platform === "darwin" && this.capability === "present";
  }

  private ready?: boolean;

  get capability(): "absent" | "present" {
    return (this.ready ??= available()) ? "present" : "absent";
  }

  prepare(root: string, cwd: string, request: Omit<CommandRequest, "rootRef"> & { readonly rootRef: CommandRequest["rootRef"] | null }, program: string, env: Record<string, string>, signal: AbortSignal, grants?: SandboxGrants): Launch | Promise<Launch> {
    if (request.escalate === true && !this.commandEscalation) {
      throw createPrologueError("HOST_CAPABILITY_MISSING", "The Host has not enabled commands outside this workspace.");
    }
    if (grants?.network) {
      if (this.capability !== "present") {
        throw createPrologueError("HOST_CAPABILITY_MISSING", "Network grants require command isolation.");
      }
      if (!this.network) {
        throw createPrologueError("COMMAND_DENIED", "No outbound command network is configured.");
      }
    }
    if (this.capability === "absent") {
      if (process.platform === "win32" && this.consent === "user-approved") {
        const runner = this.windowsJobPath ?? fileURLToPath(new URL("./prologue-command-job.exe", import.meta.url));
        if (!isAbsolute(runner) || !statSync(runner, {throwIfNoEntry:false})?.isFile()) {
          throw createPrologueError("HOST_CAPABILITY_MISSING", "The Windows command companion is not installed.");
        }
        return { executable: runner, argv: [String(process.pid),program,...request.argv] };
      }
      if (this.consent === "user-approved") return { executable: program, argv: request.argv };
      throw createPrologueError("HOST_CAPABILITY_MISSING", "OS command isolation is unavailable. Obtain informed consent before running without it.");
    }
    const executable = pathToProgram(program, env.PATH);
    let target: string;
    try { target = realpathSync(executable); }
    catch { throw createPrologueError("COMMAND_FAILED", "That executable could not be started."); }
    if (commandProgram(target.slice(target.lastIndexOf("/") + 1)).denied || hitsHardSensitive(target)) {
      throw createPrologueError("COMMAND_DENIED", "The executable is protected.");
    }
    const store = realpathSync(this.store);
    const repo = repositoryAccess(root, store, request);
    if (repo && target.startsWith(root + "/")) {
      throw createPrologueError("COMMAND_DENIED", "Repository operations require an installed Git.");
    }
    let argv = request.argv;
    if (repo?.diagnosticArgv) {
      delete env.HOME;
      delete env.XDG_CONFIG_HOME;
      argv = ["--no-optional-locks", "--no-pager", ...gitDiagnostic.prefix, ...repo.diagnosticArgv];
    } else if (repo?.source && request.checkout?.localSource) {
      // Git probes every ancestor of the operand. Pass the very same canonical
      // operand as the OS grant, including when the picker returned /var/…
      const operand = argv.indexOf("--") + 1;
      if (operand && argv[operand] === request.checkout.localSource) {
        argv = argv.with(operand, repo.source);
      }
    }
    const launch = (endpoint?:CommandEndpoint) => {
      if (endpoint) {
        delete env.NO_PROXY;
        delete env.no_proxy;
        if (typeof endpoint.address === "number") {
          const local = "http://127.0.0.1:" + endpoint.address;
          for (const key of ["http_proxy","https_proxy","HTTP_PROXY","HTTPS_PROXY","ALL_PROXY","all_proxy"]) env[key] = local;
        }
      }
      const command = { executable, argv, ...(endpoint && {endpoint}) };
      // Every isolated command gets a temporary directory of its own: writable, named in TMPDIR, and removed once it ends.
      const temp = mkdtempSync(join(realpathSync(tmpdir()), "prologue-command-"));
      const releaseDirectory = () => rmSync(temp, { recursive: true, force: true });
      if (temp.startsWith(store + "/")) {
        releaseDirectory();
        throw createPrologueError("COMMAND_DENIED", "The Host's store holds the system temporary directory; keep the store elsewhere to run commands.");
      }
      for (const key of ["TMPDIR", "TMP", "TEMP"]) env[key] = temp;
      const withTemp = (launched: Launch): Launch => ({ ...launched, releaseDirectory });
      try {
        if (process.platform === "linux") return linuxLaunch(root, cwd, store, command, target, signal, grants, repo, this.directories, temp).then(withTemp, error => { releaseDirectory(); throw error; });
        return withTemp(seatbelt(root, store, command, target, grants, repo, request.escalate === true, endpoint, this.directories, temp));
      } catch (error) { releaseDirectory(); throw error; }
    };
    if (!grants?.network) return launch();
    if (!request.rootRef) throw createPrologueError("COMMAND_DENIED", "This grant requires a workspace.");
    return this.network!.open(request.rootRef, signal).then(async endpoint => {
      try { return await launch(endpoint); }
      catch (error) { endpoint.close(); throw error; }
    });

  }
}
