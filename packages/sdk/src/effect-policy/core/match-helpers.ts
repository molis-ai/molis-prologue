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

function isRootDeleteTarget(arg: string): boolean {
  const normalized = arg.replace(/\\/g, "/");
  if (!normalized.startsWith("/")) return false;
  const stack: string[] = [];
  for (const segment of normalized.split("/")) {
    if (segment.length === 0 || segment === ".") continue;
    if (segment === "..") {
      stack.pop();
      continue;
    }
    stack.push(segment);
  }
  return stack.length === 0 || (stack.length === 1 && stack[0] === "*");
}

/** 捕获拆分/后置标志与路径变体的整盘删除（`rm -r -f /`、`rm / -rf`、`rm -rf /.`、`rm -rf //*`、`rm.exe -rf /`）及 `mkfs.*` 变体。 */
export function isDestructiveCommand(subject: {
  readonly executable: string;
  readonly argv: readonly string[];
}): boolean {
  const base = basename(subject.executable).toLowerCase().replace(/\.(?:exe|cmd|bat)$/, "");
  if (base === "mkfs" || base.startsWith("mkfs.")) return true;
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
