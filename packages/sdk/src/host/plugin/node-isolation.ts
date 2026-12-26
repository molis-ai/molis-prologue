import { spawnSync } from "node:child_process";
import { accessSync, constants, lstatSync, mkdtempSync, realpathSync, rmSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { homedir, tmpdir } from "node:os";
import { delimiter, isAbsolute, join, resolve } from "node:path";
import { createPrologueError, hitsHardSensitive } from "../../kernel/core/index.js";
import { commandProgram, gitDiagnostic, normalizeRelativePath, type CommandRequest, type InteractiveRequest, type SandboxGrants } from "../core/index.js";
import type { CommandEndpoint, CommandNetwork } from "./node-command-network.js";
import type { NodeNetworkOptions } from "./node-outbound.js";
import { linuxAvailable, linuxLaunch } from "./node-isolation-linux.js";
import { settledPaths } from "./node-workspace.js";
import profile from "./seatbelt.json" with { type: "json" };

const SEATBELT = "/usr/bin/sandbox-exec";

function foldHostCase(path: string): string {
  return process.platform === "darwin" || process.platform === "win32" ? path.toLowerCase() : path;
}

/** Check the App's writable command caches once, when the Host is built. */
export function commandCaches(paths: readonly string[] | undefined, store: string): readonly string[] {
  if (paths === undefined) return [];
  const invalid = () => createPrologueError("RUNTIME_OPTIONS_INVALID",
    "commandCaches takes existing absolute directories, never /, the home directory or above it, the Host's store, a .git or node_modules tree, the person's Git configuration or a protected path.");
  if (!Array.isArray(paths)) throw invalid();
  let home: string | undefined, storeReal: string;
  try { home = realpathSync(homedir()); } catch { home = undefined; }
  try { storeReal = realpathSync(store); } catch { storeReal = resolve(store); }
  const sep = process.platform === "win32" ? "\\" : "/";
  const within = (path: string, base: string) => {
    const p = foldHostCase(path);
    const b = foldHostCase(base);
    return p === b || p.startsWith(b.endsWith(sep) ? b : b + sep);
  };
  const caches = new Set<string>();
  for (const raw of paths) {
    if (typeof raw !== "string" || !isAbsolute(raw)) throw invalid();
    let real: string;
    try { real = realpathSync(raw); } catch { throw invalid(); }
    if (real === "/" || within(real, storeReal) || within(storeReal, real) || hitsHardSensitive(real)
      || hasPathSegment(real, ".git") || hasPathSegment(real, "node_modules") || !statSync(real).isDirectory()
      || (home !== undefined && (within(home, real) || within(join(home, ".gitconfig"), real) || within(join(home, ".config", "git"), real)))) throw invalid();
    caches.add(real);
  }
  return Object.freeze([...caches]);
}

/** What isolation opens for a program the App starts itself (`InteractiveProgram`), with its folder's real path. */
export interface ProgramAccess {
  readonly openNetwork: boolean;
  readonly directory?: string;
}

export interface Launch {
  readonly endpoint?: CommandEndpoint;
  /** Removes what the Host made for this one command (its private temporary directory) once the process has ended. */
  readonly releaseDirectory?: () => void;
  readonly seccomp?: Uint8Array;
  /**
   * The launcher writes one byte to descriptor 4 once the sandbox is set up, just before the command itself runs
   * (Linux). EOF without it means the sandbox setup failed and the command never started.
   */
  readonly announcesStart?: true;
  /**
   * The paths this launch mounts over to hide them, without this command's own relay. One that is gone after a failed
   * setup is why it failed (Linux).
   */
  readonly hidden?: readonly string[];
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

function seatbelt(root: string, store: string, command: Launch, grants?: SandboxGrants, repo?: RepositoryAccess, escalate = false, endpoint?: CommandEndpoint, caches: readonly string[] = [], temp?: string, localPorts = false, privatePaths: readonly string[] = [], own?: ProgramAccess, readOnlyPaths: readonly string[] = []): Launch {
  // The workspace's own dependency folders are the command's to change; everywhere else they stay read-only, here too when the workspace is
  // a dependency folder and for a read-only Git diagnostic. Protected names stay closed inside them: whole folders can be moved in, so a
  // name there says nothing about where the content came from. Only pnpm's store may create such files, unread, because pnpm stops without them.
  const dependencies = hasPathSegment(root, "node_modules") || repo?.diagnosticArgv !== undefined ? store : root;
  const argv = ["-D", "ROOT=" + root, "-D", "STORE=" + store, "-D", "MODULES=" + dependencies];
  const rules: string[] = [...profile.base];
  // The base profile already permits ordinary reads and execution. Paths are data, never profile text.
  const writable = (name: string, path: string) => {
    argv.push("-D", name + "=" + path);
    rules.push(`(allow file-write* file-clone (subpath (param "${name}")))`);
  };
  for (const [index, item] of (grants?.paths ?? []).entries()) {
    let path: string;
    try { path = realpathSync(item.path); }
    catch { throw createPrologueError("COMMAND_DENIED", "The requested path grant is unavailable."); }
    if (hitsHardSensitive(path) || hasPathSegment(path, ".git") || (item.access === "write" && hasPathSegment(path, "node_modules")) || path === store || path.startsWith(store + "/")) {
      throw createPrologueError("COMMAND_DENIED", "The requested path is protected.");
    }
    if (item.access === "write") writable(`EXTRA_${index}`, path);
  }
  for (const [index, path] of caches.entries()) writable(`CACHE_${index}`, path);
  if (temp) writable("TEMP", temp);
  if (escalate) rules.push(...profile.outsideWorkspace);
  if (repo) {
    argv.push("-D", "METADATA=" + repo.metadata);
    if (repo.source) argv.push("-D", "SOURCE=" + repo.source);
    rules.push(...(repo.source ? profile.checkout : profile.diagnostic));
  } else rules.push(...profile.repository);
  rules.push(...profile.boundary);
  if (own?.directory) {
    argv.push("-D", "OWN=" + own.directory);
    rules.push(...profile.own);
  }
  for (const [index, path] of readOnlyPaths.entries()) {
    argv.push("-D", `READONLY_${index}=${path}`);
    rules.push(...profile.readOnly.map(rule => rule.replace("{NAME}", `READONLY_${index}`)));
  }
  for (const [index, path] of privatePaths.entries()) {
    argv.push("-D", `PRIVATE_${index}=${path}`);
    rules.push(...profile.private.map(rule => rule.replace("{NAME}", `PRIVATE_${index}`)));
  }
  if (endpoint) rules.push(profile.connect.replace("{PORT}", String(endpoint.address)));
  if (localPorts) rules.push(...profile.localPorts);
  if (own?.openNetwork) rules.push(...profile.openNetwork);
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
  const probe = seatbelt("/var/empty", "/var/empty", { executable: "/usr/bin/true", argv: [] });
  const result = spawnSync(probe.executable, probe.argv, { env: {}, cwd: "/", stdio: "ignore" });
  seatbeltReady = result.status === 0;
  return seatbeltReady;
}

export class CommandIsolation {
  /** The person's informed decision to run commands without OS isolation. Read at each dispatch; it means nothing where isolation works. */
  private approvedIfMissing: boolean;

  constructor(private readonly store: string, consent?: "user-approved", private readonly enabled = false, private readonly windowsJobPath?: string, private readonly network?: CommandNetwork,
    private readonly caches: readonly string[] = [], private readonly localPorts?: NodeNetworkOptions["commandLocalPorts"],
    private readonly privatePaths: () => readonly string[] = () => [],
    private readonly readOnlyPaths: () => readonly string[] = () => []) {
    this.approvedIfMissing = consent === "user-approved";
  }

  /** Record the person's decision for the dispatches that follow. Never turns working isolation off. */
  setConsent(approved: boolean): void {
    this.approvedIfMissing = approved;
  }

  get commandEscalation(): boolean {
    return this.enabled && process.platform === "darwin" && this.capability === "present";
  }

  private ready?: boolean;

  get capability(): "absent" | "present" {
    return (this.ready ??= available()) ? "present" : "absent";
  }

  /** What the App says now about this machine's own ports for commands of this root. Only macOS isolation closes them to begin with. */
  opensLocalPorts(root: CommandRequest["rootRef"]): boolean {
    if (process.platform !== "darwin" || this.capability !== "present") return false;
    return (typeof this.localPorts === "function" ? this.localPorts(root) : this.localPorts) === true;
  }

  prepare(root: string, cwd: string, request: Omit<CommandRequest, "rootRef"> & Pick<InteractiveRequest, "rootRef" | "program">, program: string, env: Record<string, string>, signal: AbortSignal, grants?: SandboxGrants, localPorts = false): Launch | Promise<Launch> {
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
    let own: ProgramAccess | undefined;
    if (request.program) {
      // The same boundaries as a writable cache: never the home directory, the Host's store or a protected path. A link is refused too: the
      // program may write here, and one it left in place of its folder would open wherever it points the next time.
      if (request.program.directory !== undefined && lstatSync(resolve(request.program.directory), { throwIfNoEntry: false })?.isSymbolicLink()) {
        throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A program's own directory cannot be a link.");
      }
      const [directory] = commandCaches(request.program.directory === undefined ? undefined : [request.program.directory], this.store);
      own = { openNetwork: request.program.network === "open", ...(directory !== undefined && { directory }) };
    }
    // The person can decide it for one program, or for every command of a machine that has no isolation.
    if (request.program?.isolation === "off" || (this.capability === "absent" && this.approvedIfMissing)) {
      if (process.platform === "win32") {
        const runner = this.windowsJobPath ?? fileURLToPath(new URL("./prologue-command-job.exe", import.meta.url));
        if (!isAbsolute(runner) || !statSync(runner, {throwIfNoEntry:false})?.isFile()) {
          throw createPrologueError("HOST_CAPABILITY_MISSING", "The Windows command companion is not installed.");
        }
        return { executable: runner, argv: [String(process.pid),program,...request.argv] };
      }
      return { executable: program, argv: request.argv };
    }
    if (this.capability === "absent") {
      throw createPrologueError("HOST_CAPABILITY_MISSING", "OS command isolation is unavailable. Obtain informed consent before running without it.");
    }
    const executable = pathToProgram(program, env.PATH);
    let target: string;
    try { target = realpathSync(executable); }
    catch { throw createPrologueError("COMMAND_FAILED", "That executable could not be started."); }
    const store = realpathSync(this.store);
    const privatePaths = [...new Set(this.privatePaths().flatMap(settledPaths))];
    const readOnlyPaths = [...new Set(this.readOnlyPaths().flatMap(settledPaths))];
    if (commandProgram(target.slice(target.lastIndexOf("/") + 1)).denied || hitsHardSensitive(target) || target === store || target.startsWith(store + "/")) {
      throw createPrologueError("COMMAND_DENIED", "The executable is protected.");
    }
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
          const local = `http://${endpoint.credential === undefined ? "" : endpoint.credential + "@"}127.0.0.1:${endpoint.address}`;
          // Git would hand a proxy's user name and password to the person's credential helper (the keychain) after using them.
          if (endpoint.credential !== undefined) {
            const count = Number(env.GIT_CONFIG_COUNT ?? 0);
            Object.assign(env, { GIT_CONFIG_COUNT: String(count + 1), [`GIT_CONFIG_KEY_${count}`]: `credential.http://127.0.0.1:${endpoint.address}.helper`, [`GIT_CONFIG_VALUE_${count}`]: "" });
          }
          for (const key of ["http_proxy","https_proxy","HTTP_PROXY","HTTPS_PROXY","ALL_PROXY","all_proxy"]) env[key] = local;
          // The relay serves only the listed hosts; what the command starts here itself is reached directly.
          if (localPorts) env.NO_PROXY = env.no_proxy = "localhost,127.0.0.1,::1";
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
      // Corepack (pnpm, Yarn) reads `.corepack.env` first and stops unless it is absent; Seatbelt refuses every `.env` name, absent or not.
      if (process.platform === "darwin") env.COREPACK_ENV_FILE ??= "0";
      const withTemp = (launched: Launch): Launch => ({ ...launched, releaseDirectory });
      try {
        if (process.platform === "linux") return linuxLaunch(root, cwd, store, command, signal, grants, repo, this.caches, temp, privatePaths, own, readOnlyPaths).then(withTemp, error => { releaseDirectory(); throw error; });
        return withTemp(seatbelt(root, store, command, grants, repo, request.escalate === true, endpoint, this.caches, temp, localPorts, privatePaths, own, readOnlyPaths));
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
