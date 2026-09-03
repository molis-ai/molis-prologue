import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { PrologueHost, WorkspaceEntry, WorkspaceMatch } from "../../host/core/index.js";
import type { SandboxPosture } from "../../effect-policy/core/index.js";

/**
 * 一棵已授权的目录。
 *
 * **档位绑在这一份根上**：根换了，旧的「工作区内可写」就作废。
 * 不这样的话，用户换个项目，上一个项目的可写档位会跟着漂过去。
 */
export interface AuthorizedRoot {
  readonly ref: ExactRef<"authorized-root">;
  /** 给人看的名字。**不是绝对路径**——路径是 Host 的内部事实。 */
  readonly displayName: string;
  /** 这一份根上冻住的沙箱档位。 */
  readonly posture: SandboxPosture;
  /** 当前工作目录，相对根。变更可审计，**不扩大授权范围**。 */
  readonly workingDirectory: string;
}

/**
 * 默认只读的危险元数据目录。钩子目录、引擎私有目录里的东西
 * 能改就等于能改执行本身——所以即使档位是可写，它们也只读。
 */
export const READ_ONLY_METADATA = [".git", ".prologue", ".claude", ".husky", "node_modules"] as const;

export function isReadOnlyMetadata(relativePath: string): boolean {
  const head = relativePath.replace(/^\.\//, "").split("/")[0] ?? "";
  return (READ_ONLY_METADATA as readonly string[]).includes(head);
}

export interface WorkspaceReader {
  list(input: { readonly path?: string }): Promise<{ readonly entries: readonly WorkspaceEntry[] }>;
  search(input: {
    readonly query: string;
    readonly path?: string;
  }): Promise<{ readonly matches: readonly WorkspaceMatch[] }>;
  /**
   * 读一次。`digest` 是 Host 按**字节**算的 SHA-256，和正文同一次读取。
   * 它就是这份内容的身份：拿它可以判断盘上那份有没有变过。
   */
  read(input: {
    readonly path: string;
  }): Promise<{ readonly path: string; readonly text: string; readonly digest: string }>;
}

export interface Workspace {
  /**
   * 用户点名一棵目录。**每一次授权各自成立**：额外目录不并进原根，
   * 各自有自己的引用和档位。
   */
  authorize(input: {
    readonly path: string;
    /** 这一份根用哪个档位。不给就继承 Runtime 的。 */
    readonly posture?: SandboxPosture;
  }): Promise<AuthorizedRoot>;
  /** 已授权的根。进程退出就没了——重启必须重新点。 */
  roots(): readonly AuthorizedRoot[];
  get(ref: ExactRef<"authorized-root">): AuthorizedRoot | undefined;
  /**
   * 换工作目录。**只在根内换，不扩大授权范围**；返回可审计的新旧值。
   */
  changeWorkingDirectory(
    ref: ExactRef<"authorized-root">,
    path: string,
  ): { readonly from: string; readonly to: string };
  /** 在某一份根上读。越根、符号链接逃逸由 Host 挡。 */
  reader(ref: ExactRef<"authorized-root">): WorkspaceReader;
  /** 这一份根上，这条路径现在能不能写。 */
  canWrite(ref: ExactRef<"authorized-root">, relativePath: string): boolean;
}

interface Held {
  root: AuthorizedRoot;
}

function normalize(path: string): string {
  const trimmed = path.trim().replace(/^\.\//, "").replace(/\/+$/, "");
  if (trimmed === "" || trimmed === ".") {
    return ".";
  }
  if (trimmed.startsWith("/") || trimmed.split("/").includes("..")) {
    throw createPrologueError(
      "ROOT_PATH_DENIED",
      "A working directory must be a relative path inside the authorized root.",
    );
  }
  return trimmed;
}

export function createWorkspace(input: {
  readonly host: PrologueHost;
  readonly defaultPosture: SandboxPosture;
}): Workspace {
  const held = new Map<string, Held>();

  const load = (ref: ExactRef<"authorized-root">): Held => {
    const entry = held.get(ref.id);
    if (entry === undefined) {
      // 进程退出后授权失效，所以「找不到」是正常的失败，不是异常。
      throw createPrologueError("ROOT_NOT_FOUND", "That authorized root is not available in this process.");
    }
    return entry;
  };

  return {
    async authorize({ path, posture }): Promise<AuthorizedRoot> {
      const grant = await input.host.authorizeRoot({ path });
      const root: AuthorizedRoot = Object.freeze({
        ref: grant.ref,
        displayName: grant.displayName,
        // 档位冻在这一份根上。根换了旧档位不跟过去。
        posture: posture ?? input.defaultPosture,
        workingDirectory: ".",
      });
      held.set(grant.ref.id, { root });
      return root;
    },

    roots(): readonly AuthorizedRoot[] {
      return [...held.values()].map((entry) => entry.root);
    },

    get(ref: ExactRef<"authorized-root">): AuthorizedRoot | undefined {
      return held.get(ref.id)?.root;
    },

    changeWorkingDirectory(ref, path): { from: string; to: string } {
      const entry = load(ref);
      const to = normalize(path);
      const from = entry.root.workingDirectory;
      // 换目录不扩大授权：新目录仍在同一份根里，档位也不变。
      entry.root = Object.freeze({ ...entry.root, workingDirectory: to });
      return { from, to };
    },

    reader(ref): WorkspaceReader {
      const entry = load(ref);
      const at = (path?: string): string => {
        const base = entry.root.workingDirectory;
        const rest = path === undefined || path === "" ? "." : normalize(path);
        return base === "." ? rest : rest === "." ? base : `${base}/${rest}`;
      };
      return {
        async list({ path }) {
          return input.host.listDir({ rootRef: ref, path: at(path) });
        },
        async search({ query, path }) {
          return input.host.searchFiles({ rootRef: ref, query, path: at(path) });
        },
        async read({ path }) {
          return input.host.readFile({ rootRef: ref, path: at(path) });
        },
      };
    },

    canWrite(ref, relativePath): boolean {
      const entry = held.get(ref.id);
      if (entry === undefined) {
        return false;
      }
      if (entry.root.posture === "read-only") {
        return false;
      }
      // 危险元数据默认只读，哪怕档位是可写甚至危险全开。
      return !isReadOnlyMetadata(normalize(relativePath));
    },
  };
}
