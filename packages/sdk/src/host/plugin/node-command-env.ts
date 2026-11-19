/**
 * 子进程的环境：名单里的变量，`PATH` 只留授权根之外的绝对项。
 *
 * 拥有：怎样从 Host 自己的进程环境拼出子进程的环境。
 * 不拥有：名单本身（调用方给）、哪些根已授权（`NodeWorkspace`）。
 *
 * 两台 Host 都只跑裸名，裸名按子进程环境里的 `PATH` 找。`PATH` 里有一项落在模型写得进的地方，人批的
 * `node --check x` 跑的就可能是模型改过的 `node`，「只跑裸名」被绕开：
 * - `.`、空项、相对项：相对子进程的目录，也就是授权根；
 * - 指进任何一个授权根的绝对项（根本身、`<根>/node_modules/.bin`，经符号链接指进去的也算）。
 */

import { realpathSync } from "node:fs";
import { basename, delimiter, dirname, isAbsolute, join, sep } from "node:path";

/**
 * 照写法取真实路径：逐级往上找第一个存在的祖先，取它的真实路径，再接上没走到的那几段。
 *
 * 必须照写法取，不能先按字面消掉 `..`：`<根外>/指向根里的链接/../bin` 字面上在根外，内核却先跟链接、
 * 再退一级，落在根里。还不存在的目录也照算——模型之后可能建它。`native` 才给出盘上的大小写
 * （不分大小写的盘上，`realpathSync` 照抄写法里的大小写）。
 */
function physical(path: string): string {
  const rest: string[] = [];
  let head = path;
  for (;;) {
    try {
      return join(realpathSync.native(head), ...rest);
    } catch {
      const parent = dirname(head);
      if (parent === head) {
        return path;
      }
      rest.unshift(basename(head));
      head = parent;
    }
  }
}

const within = (path: string, root: string): boolean =>
  path === root || path.startsWith(root.endsWith(sep) ? root : root + sep);

/** 根的两种写法都比：授权时记下的那一份，和盘上的大小写。 */
function rootForms(roots: readonly string[]): string[] {
  return roots.flatMap((root) => {
    try {
      return [root, realpathSync.native(root)];
    } catch {
      return [root];
    }
  });
}

const BLOCKED_EXACT_ENV = new Set(["NODE_OPTIONS", "PYTHONPATH", "SSH_AUTH_SOCK", "RUBYOPT", "PERL5OPT"]);

export function isBlockedEnvName(name: string): boolean {
  const upper = name.toUpperCase();
  return (
    BLOCKED_EXACT_ENV.has(upper) ||
    upper.startsWith("LD_") ||
    upper.startsWith("DYLD_") ||
    upper.startsWith("AWS_") ||
    upper.startsWith("GITHUB_") ||
    upper.endsWith("_KEY") ||
    upper.endsWith("_SECRET") ||
    upper.endsWith("_TOKEN") ||
    upper.endsWith("_PASSWORD") ||
    upper.endsWith("_CREDENTIAL") ||
    upper.includes("_SECRET_") ||
    upper.includes("_TOKEN_") ||
    upper.includes("_PASSWORD_") ||
    upper.includes("_CREDENTIAL_")
  );
}

/**
 * 一个绝对项都不剩时**不给** `PATH`：给空串等于给一个空项，照样在根里找。
 */
export function commandEnv(allowlist: readonly string[], roots: readonly string[]): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of allowlist) {
    if (isBlockedEnvName(name)) {
      continue;
    }
    const value = process.env[name];
    if (value === undefined) {
      continue;
    }
    if (name.toUpperCase() !== "PATH") {
      env[name] = value;
      continue;
    }
    const forms = rootForms(roots);
    const kept = value.split(delimiter).filter((entry) => {
      if (!isAbsolute(entry)) {
        return false;
      }
      const real = physical(entry);
      return !forms.some((root) => within(real, root));
    });
    if (kept.length > 0) {
      env[name] = kept.join(delimiter);
    }
  }
  return env;
}
