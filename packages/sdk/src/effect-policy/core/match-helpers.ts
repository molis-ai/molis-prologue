/** 取基名：`/usr/bin/rm` 和 `rm` 是同一个可执行文件。 */
export function basename(executable: string): string {
  const cut = executable.replace(/\\/g, "/").split("/");
  return cut[cut.length - 1] ?? executable;
}

/**
 * 把一条路径切成段。**空段和 `.` 丢掉，`..` 按语义折回**——`src/a/../b.ts` 和 `src/b.ts`
 * 指的是同一处，`src/../../etc/shadow` 也绕不过硬拒绝规则。
 */
export function pathSegments(path: string): readonly string[] {
  const stack: string[] = [];
  for (const segment of path.replace(/\\/g, "/").split("/")) {
    if (segment.length === 0 || segment === ".") continue;
    if (segment === "..") {
      if (stack.length > 0 && stack[stack.length - 1] !== "..") {
        stack.pop();
      } else {
        stack.push("..");
      }
      continue;
    }
    stack.push(segment);
  }
  return stack;
}

/** 极小的通配：`*` 配任意一段字符。线性双指针实现，杜绝任何正则回溯 ReDoS。 */
export function globMatches(pattern: string, value: string): boolean {
  let pi = 0;
  let vi = 0;
  let starIdx = -1;
  let matchIdx = 0;
  while (vi < value.length) {
    if (pi < pattern.length && pattern[pi] === "*") {
      starIdx = pi++;
      matchIdx = vi;
    } else if (pi < pattern.length && pattern[pi] === value[vi]) {
      pi++;
      vi++;
    } else if (starIdx !== -1) {
      pi = starIdx + 1;
      vi = ++matchIdx;
    } else {
      return false;
    }
  }
  while (pi < pattern.length && pattern[pi] === "*") pi++;
  return pi === pattern.length;
}

const WINDOWS_DRIVE_PREFIX = /^[a-zA-Z]:\//;

function isRootDeleteTarget(arg: string): boolean {
  const normalized = arg.replace(/\\/g, "/");
  let rest: string;
  if (normalized.startsWith("/")) {
    rest = normalized.slice(1);
  } else if (WINDOWS_DRIVE_PREFIX.test(normalized)) {
    rest = normalized.slice(3);
  } else {
    return false;
  }
  const stack: string[] = [];
  for (const segment of rest.split("/")) {
    if (segment.length === 0 || segment === ".") continue;
    if (segment === "..") {
      stack.pop();
      continue;
    }
    stack.push(segment);
  }
  return stack.length === 0 || (stack.length === 1 && stack[0] === "*");
}

/** `/dev/` 下写了也不会毁盘的伪设备与目录（共享内存、伪终端、文件描述符）。其余 `/dev/` 目标按块设备看待。 */
const HARMLESS_DEVICES = new Set(["null", "zero", "full", "random", "urandom", "stdout", "stderr", "tty", "fd", "shm", "pts"]);

/** 写进去就是改系统本身的根目录。 */
const SYSTEM_ROOTS = new Set(["bin", "boot", "etc", "lib", "lib64", "sbin", "usr", "var", "proc", "sys", "system", "library", "windows"]);

/** macOS 的 `/private` 下真正的系统目录（`/etc`、`/var` 是指向它们的链接）。 */
const PRIVATE_SYSTEM_ROOTS = new Set(["etc", "var"]);

/**
 * `dd` 的 `of=` 打向块设备或系统根才算毁盘：`/dev/sda`、`/dev/disk2`、
 * Windows 的 `\\.\PhysicalDrive0` 与裸盘符 `C:`、`/`、`/boot/…`、`/private/etc/…`、
 * `C:\Windows\…`。
 *
 * **相对路径一律当毁盘看**：命令主体里没有工作目录，`of=sda` 在 `/dev` 下跑就是
 * 整盘——说不清落在哪儿的写，按落在最坏处判。往 `/dev/null`、`/dev/shm/…`、
 * 一个说得清的绝对路径写，或者不带 `of=` 的 `dd` 不拦。
 */
function isDiskWriteTarget(target: string): boolean {
  const normalized = target.replace(/\\/g, "/");
  if (normalized.startsWith("//./") || normalized.startsWith("//?/")) return true;
  let rest: string;
  if (normalized.startsWith("/")) {
    rest = normalized.slice(1);
  } else if (WINDOWS_DRIVE_PREFIX.test(normalized)) {
    rest = normalized.slice(3);
  } else {
    // 相对路径、裸盘符 `C:`、盘符相对 `C:foo`：工作目录未知。
    return true;
  }
  const stack: string[] = [];
  for (const segment of rest.split("/")) {
    if (segment.length === 0 || segment === ".") continue;
    if (segment === "..") {
      stack.pop();
      continue;
    }
    stack.push(segment);
  }
  const head = stack[0]?.toLowerCase();
  if (head === undefined) return true;
  if (head === "dev") {
    const device = stack[1];
    return device !== undefined && !HARMLESS_DEVICES.has(device);
  }
  if (head === "private") {
    const next = stack[1]?.toLowerCase();
    return next !== undefined && PRIVATE_SYSTEM_ROOTS.has(next);
  }
  return SYSTEM_ROOTS.has(head);
}

/** 捕获拆分/后置标志与 POSIX/Windows 根路径变体的整盘删除、大小写/后缀归一化的 `mkfs*`/`shutdown`，以及打向块设备或系统根的 `dd`。 */
export function isDestructiveCommand(subject: {
  readonly executable: string;
  readonly argv: readonly string[];
}): boolean {
  const base = basename(subject.executable).toLowerCase().replace(/\.(?:exe|cmd|bat)$/, "");
  if (base === "mkfs" || base.startsWith("mkfs.") || base === "shutdown") return true;
  if (base === "dd") {
    return subject.argv.some((arg) => arg.startsWith("of=") && isDiskWriteTarget(arg.slice(3)));
  }
  if (base === "rm") {
    let recursive = false;
    let force = false;
    let endOfFlags = false;
    const positionals: string[] = [];
    for (const arg of subject.argv) {
      if (!endOfFlags && arg === "--") { endOfFlags = true; continue; }
      if (!endOfFlags && arg.startsWith("--")) {
        if (arg === "--recursive") recursive = true;
        if (arg === "--force") force = true;
        continue;
      }
      if (!endOfFlags && arg.startsWith("-") && arg.length > 1) {
        if (arg.includes("r") || arg.includes("R")) recursive = true;
        if (arg.includes("f")) force = true;
        continue;
      }
      positionals.push(arg);
    }
    if (recursive && force) {
      for (const target of positionals) {
        if (isRootDeleteTarget(target)) return true;
      }
    }
  }
  return false;
}
