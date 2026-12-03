import { createPrologueError } from "../../kernel/core/index.js";

/**
 * 一条命令在沙箱**之内**点名再要的东西。
 *
 * **不是摘沙箱**——那是 `escalate`，两件事：一个是「多给我这几样」，
 * 一个是「别管我了」。人批的就是这句点名；批准之后命令仍在沙箱里跑，
 * 有 OS 隔离的 Host 只按声明放开点名的那几处。报 `sandbox: absent` 的
 * Host 本来就没在挡：它照跑，声明只是这一笔被批准的范围，**不代表已隔离**。
 */
export interface SandboxGrants {
  /** 额外可碰的路径。**绝对路径**；`write` 含读。 */
  readonly paths?: readonly SandboxPathGrant[];
  /** 这一笔要出网。 */
  readonly network?: boolean;
}

export interface SandboxPathGrant {
  readonly path: string;
  readonly access: "read" | "write";
}

const ACCESS: readonly SandboxPathGrant["access"][] = ["read", "write"];

function deny(why: string): never {
  throw createPrologueError("COMMAND_DENIED", `Sandbox grants are invalid: ${why}`);
}

/** Windows 盘符根或 UNC 根；别的都按 POSIX 绝对路径看。 */
function isDriveRooted(path: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(path) || path.startsWith("\\\\");
}

/**
 * 正规化一条绝对路径：去掉 `.`、折掉 `..`、合并重复分隔符、去尾分隔符。
 *
 * 只做纯字符串级的事——**不查盘、不解符号链接**。那是 Host 拿到之后
 * 按自己的隔离能力再做的（`sandbox.md`：路径正规化后再判）。
 */
function normalizePath(raw: string): string {
  if (raw.includes("\0")) {
    deny("a path contains a NUL byte.");
  }
  if (isDriveRooted(raw)) {
    const fold = (rest: string): string[] => {
      const kept: string[] = [];
      for (const segment of rest.split(/[\\/]+/)) {
        if (segment === "" || segment === ".") continue;
        if (segment === "..") {
          kept.pop();
          continue;
        }
        kept.push(segment);
      }
      return kept;
    };
    if (raw.startsWith("\\\\")) {
      const segments = raw.slice(2).split(/[\\/]/);
      const [server, share, ...rest] = segments;
      if (
        server === undefined ||
        share === undefined ||
        server.trim() === "" ||
        share.trim() === "" ||
        server === "." ||
        server === ".." ||
        server === "?" ||
        share === "." ||
        share === ".."
      ) {
        deny(`"${raw}" is not a valid UNC path (must include valid server and share).`);
      }
      const kept = fold(rest.join("\\"));
      return kept.length === 0 ? `\\\\${server}\\${share}` : `\\\\${server}\\${share}\\${kept.join("\\")}`;
    }
    const drive = raw.slice(0, 2);
    const kept = fold(raw.slice(2));
    return kept.length === 0 ? `${drive}\\` : `${drive}\\${kept.join("\\")}`;
  }
  if (!raw.startsWith("/")) {
    deny(`"${raw}" is not an absolute path. Name the exact location; the sandbox cannot guess what it is relative to.`);
  }
  const kept: string[] = [];
  for (const segment of raw.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      kept.pop();
      continue;
    }
    kept.push(segment);
  }
  return `/${kept.join("/")}`;
}

/**
 * 把一份声明核成内部只消费的形状。**两处边界各核一次，用的是这一份。**
 *
 * - 工作区准备时：App 或模型给的原始输入在这里过第一道。
 * - Host 执行前：绕开 JS 直接打 Host 入口的也要过这一道。
 *
 * 出来的是冻住、去重、按路径排好序的——顺序不该改变指纹，也不该改变
 * 人看到的东西。同一条路径要了两次取更宽的那档。**什么都没要**是错误：
 * 一份空声明进指纹会把「同一笔」变成两笔，却没有任何可批准的内容。
 */
export function normalizeSandboxGrants(input: unknown): SandboxGrants {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    deny("expected an object with `paths` and/or `network`.");
  }
  const row = input as Record<string, unknown>;
  for (const key of Object.keys(row)) {
    if (key !== "paths" && key !== "network") {
      deny(`unknown field "${key}". Only \`paths\` and \`network\` can be named.`);
    }
  }
  if (row.network !== undefined && typeof row.network !== "boolean") {
    deny("`network` must be a boolean.");
  }
  const byPath = new Map<string, SandboxPathGrant["access"]>();
  if (row.paths !== undefined) {
    if (!Array.isArray(row.paths)) {
      deny("`paths` must be a list.");
    }
    for (const one of row.paths as unknown[]) {
      if (typeof one !== "object" || one === null || Array.isArray(one)) {
        deny("each path grant needs `path` and `access`.");
      }
      const entry = one as Record<string, unknown>;
      if (typeof entry.path !== "string" || entry.path.trim() === "") {
        deny("each path grant needs a non-empty `path`.");
      }
      if (!(ACCESS as readonly unknown[]).includes(entry.access)) {
        deny(`\`access\` must be "read" or "write".`);
      }
      const path = normalizePath(entry.path);
      const access = entry.access as SandboxPathGrant["access"];
      const held = byPath.get(path);
      byPath.set(path, held === "write" ? "write" : access);
    }
  }
  const paths = [...byPath.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([path, access]) => Object.freeze({ path, access }));
  const network = row.network === true;
  if (paths.length === 0 && !network) {
    deny("nothing is named. Leave `grants` out when the command needs nothing extra.");
  }
  return Object.freeze({
    ...(paths.length === 0 ? {} : { paths: Object.freeze(paths) }),
    ...(network ? { network: true as const } : {}),
  });
}

/** 给人看的一句：`read /a, write /b, network`。不含别的正文。 */
export function describeSandboxGrants(grants: SandboxGrants): string {
  const parts = (grants.paths ?? []).map((one) => `${one.access} ${one.path}`);
  if (grants.network === true) parts.push("network");
  return parts.join(", ");
}
