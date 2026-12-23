/**
 * 子进程的环境：名单里的变量，去掉真注入与真密钥，`PATH` 只留绝对项。
 *
 * 拥有：怎样从 Host 自己的进程环境拼出子进程的环境。
 * 不拥有：名单本身（调用方给）。
 *
 * **只挡两类**（`HP-23` / `D-20`）：
 * - 改写子进程加载什么的注入变量：`LD_*`、`DYLD_*`、`NODE_OPTIONS`、`RUBYOPT`、`PERL5OPT`；
 * - 看名字就是密钥的：`*_KEY`、`*_SECRET`、`*_TOKEN`、`*_PASSWORD`、`*_CREDENTIAL(S)` 等，加上 `SSH_AUTH_SOCK`
 *   （能替人签 SSH 的那把代理）。
 * 研发要的普通变量（`PYTHONPATH`、`AWS_REGION`、`GITHUB_REF`、`CARGO_HOME`、`GOPATH`、`VIRTUAL_ENV`、`HTTP_PROXY`…）
 * 名单里点了名就给。
 *
 * `PATH` 里的 `.`、空项、相对项相对子进程的目录，也就是授权根——丢掉；绝对项一律留下，
 * `$HOME` 下的工具链和 `.venv/bin` 不因为根恰好包着它们就被抹掉。
 */

import { delimiter, isAbsolute } from "node:path";
import { createPrologueError } from "../../kernel/core/index.js";
import { carriesUserinfo } from "../core/index.js";

const INJECTION_ENV = new Set(["NODE_OPTIONS", "RUBYOPT", "PERL5OPT"]);
const BLOCKED_EXACT_ENV = new Set(["SSH_AUTH_SOCK", "AWS_ACCESS_KEY_ID"]);

function changesWhatLoads(name: string): boolean {
  const upper = name.toUpperCase();
  return INJECTION_ENV.has(upper) || upper.startsWith("LD_") || upper.startsWith("DYLD_");
}

function isBlockedEnvName(name: string): boolean {
  const upper = name.toUpperCase();
  return (
    changesWhatLoads(name) ||
    BLOCKED_EXACT_ENV.has(upper) ||
    upper.endsWith("_KEY") ||
    upper.endsWith("_SECRET") ||
    upper.endsWith("_TOKEN") ||
    upper.endsWith("_PASSWORD") ||
    upper.endsWith("_CREDENTIAL") ||
    upper.endsWith("_CREDENTIALS") ||
    upper.includes("_SECRET_") ||
    upper.includes("_TOKEN_") ||
    upper.includes("_PASSWORD_") ||
    upper.includes("_CREDENTIAL_")
  );
}

/**
 * 一个绝对项都不剩时**不给** `PATH`：给空串等于给一个空项，照样在根里找。
 *
 * `withoutUserinfo` 里点名的变量，值里带用户名或密码（`http://用户:密码@代理`）时不给（见
 * `CommandRequest.envWithoutUserinfo`）。
 */
export function commandEnv(allowlist: readonly string[], withoutUserinfo: readonly string[] = []): Record<string, string> {
  const env: Record<string, string> = {};
  const stripUserinfo = new Set(withoutUserinfo.map((one) => one.toUpperCase()));
  for (const name of allowlist) {
    if (isBlockedEnvName(name)) {
      continue;
    }
    const value = process.env[name];
    if (value === undefined) {
      continue;
    }
    if (stripUserinfo.has(name.toUpperCase()) && carriesUserinfo(value)) {
      continue;
    }
    const given = name.toUpperCase() === "PATH" ? absoluteEntries(value) : value;
    if (given !== undefined) env[name] = given;
  }
  return env;
}

/** `PATH` without what would be looked up in the folder a program happens to run in; undefined when nothing is left. */
export function absoluteEntries(path: string): string | undefined {
  return path.split(delimiter).filter((entry) => isAbsolute(entry)).join(delimiter) || undefined;
}

/** Check the names of the variables an App sets for its own program, before anything starts. */
export function assertProgramEnv(names: readonly string[]): void {
  for (const name of names) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || changesWhatLoads(name)) {
      throw createPrologueError("COMMAND_DENIED", `The environment variable "${name.slice(0, 100)}" cannot be set for a program.`);
    }
  }
}
