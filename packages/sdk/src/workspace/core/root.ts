import { createIgnoreRules, hitsHardSensitive, loadIgnoreFiles, type IgnoreRules } from "../../context/core/index.js";
import { createObservationLog, type ObservationLog } from "./patch.js";
// 通配转正则住在 kernel：`context` 那边解析嵌套规则也要用同一份，而
// `workspace` 反过来依赖 `context`——两边各留一份就会各自漂。
import { globToRegExp } from "../../kernel/core/index.js";
import type {
  WorkspaceChange,
  WorkspaceGrant,
  WorkspaceReadPort,
  WorkspaceWatch,
} from "../../host/core/index.js";
import { createPrologueError, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
import type { WorkspaceEntry, WorkspaceMatch } from "../../host/core/index.js";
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
  /** 持久化路径权限使用的根标识。 */
  readonly durableKey?: string;
  /** 同一规范根路径的文件写入共享此租约标识。 */
  readonly leaseKey?: string;
  /** 这一份根上冻住的沙箱档位。 */
  readonly posture: SandboxPosture;
  /** 当前工作目录，相对根。变更可审计，**不扩大授权范围**。 */
  readonly workingDirectory: string;
  /**
   * 这一份根上的忽略行，**授权那一刻读到什么就是什么**。
   *
   * 冻在根上而不是每次用时再读：一次运行里 list、search、read、发现
   * Skill 各走各的构造路径，各读一次的话它们会看见**不同的**世界，
   * 而「模型到底能看见哪些文件」就再也说不清了。
   */
  readonly ignoreLines: readonly string[];
  /**
   * 这一份根**信不信得过**。
   *
   * **默认不信任**，而且新授权的根一律不信任。信任决定的是「它自带的
   * 自动化能不能跑」：钩子、MCP 配置、插件脚本、有限 Skill 配方。
   *
   * 未信任仍然**列得出**——人得先看见自己在信任什么。列得出但跑不起来，
   * 那正是这一条的意思。
   */
  readonly trusted: boolean;
  /**
   * 这一份根是另一份根的**隔离副本**（编码包做的 worktree、复制的目录……）。
   *
   * 它仍是完整的一份根：自己的引用、忽略行、检查点、写队列。血缘只用来
   * 让 App 分得清「哪几份是同一个项目」，以及守住一条规矩：副本的档位
   * **不得宽于原根**。SDK 不建副本、不跑 git。
   */
  readonly copyOf?: ExactRef<"authorized-root">;
}

/** 档位从窄到宽。副本只能落在原根这一格或更窄。 */
const POSTURE_RANK: Readonly<Record<SandboxPosture, number>> = {
  "read-only": 0,
  "workspace-write": 1,
  "danger-full-access": 2,
};

/**
 * 即使档位可写也只读的目录：`.git`（对象库、hooks、config——能改它就等于能改版本库本身和下一次 git 跑什么）
 * 和 `node_modules`（装出来的依赖）。和 Host 的写保护（`PROTECTED_SEGMENTS`）是同一份。
 *
 * `.prologue`、`.claude`、`.husky` 是项目自己的配置（说明、技能、钩子脚本），和 `AGENTS.md` 一样按档位可写（`W-02`）。
 */
export const READ_ONLY_METADATA = [".git", "node_modules"] as const;

export function isReadOnlyMetadata(relativePath: string): boolean {
  const parts = relativePath
    .trim()
    .replaceAll("\\", "/")
    .split("/")
    .filter((part) => part !== "" && part !== ".");
  return parts.some((part) => (READ_ONLY_METADATA as readonly string[]).includes(part.toLowerCase()));
}

/** Shared preflight for patch/path changes and checkpoint rewind; Host enforcement still runs at dispatch. */
export function assertWorkspaceWritable(input: {
  readonly limits: { readonly mode: string; readonly mayMutateFiles: boolean };
  readonly canWrite: (relativePath: string) => boolean;
}, path: string): void {
  if (!input.limits.mayMutateFiles) {
    throw createPrologueError(
      "COMMAND_DENIED",
      `The "${input.limits.mode}" mode may not change files.`,
    );
  }
  if (!input.canWrite(path) || isReadOnlyMetadata(path) || hitsHardSensitive(path)) {
    throw createPrologueError(
      "ROOT_PATH_PROTECTED",
      "That path is read-only on this authorized root.",
    );
  }
}

export interface WorkspaceReader {
  list(input: {
    readonly path?: string;
    /** 连忽略规则藏起来的也列（`dist/`、`node_modules/`……）。硬敏感照样不列。默认不列。 */
    readonly includeIgnored?: boolean;
  }): Promise<{ readonly entries: readonly WorkspaceEntry[] }>;
  search(input: {
    readonly query: string;
    readonly path?: string;
    /**
     * 把 `query` 当**正则**而不是字面量。默认字面量。
     *
     * 灾难性回溯的模式会被拒——见 `assertPatternIsSafe`。
     */
    readonly regex?: boolean;
    /** 连忽略规则藏起来的也搜。硬敏感照样不搜。默认不搜。 */
    readonly includeIgnored?: boolean;
    /** `truncated`：没有搜全（走到文件数或条数上界）。没找到时据此说明，而不是说不存在。 */
  }): Promise<{ readonly matches: readonly WorkspaceMatch[]; readonly truncated?: boolean }>;
  /**
   * 在授权根里**按名字**找路径。受忽略规则约束。
   *
   * **不是全文检索**：它只看路径，不读内容。问「那个 config 文件到底
   * 叫什么」比全文搜快得多，也不会把文件内容拖进来。
   */
  find(input: {
    /** 极小通配：`*` 配一段（不跨斜杠），两个 `*` 跨目录。 */
    readonly glob: string;
    readonly path?: string;
    /** 连忽略规则藏起来的也找。硬敏感照样不找。默认不找。 */
    readonly includeIgnored?: boolean;
  }): Promise<{ readonly paths: readonly string[]; readonly truncated: boolean }>;
  /**
   * 读一次。`digest` 是 Host 按**字节**算的 SHA-256，和正文同一次读取。
   * 它就是这份内容的身份：拿它可以判断盘上那份有没有变过。
   *
   * **点名就读得到**：忽略规则只管列举和检索的默认集合，`dist/`、`build/`、`coverage/` 里点名的文件照读（`W-01`）。
   * 只有硬敏感（真 `.env`、私钥、`.ssh`……）点名也读不到。
   *
   * 不取行窗的整份读超过 `wholeReadBytes`（默认 64 KiB）时交前段、`truncated: true`，带 `totalLines` 和
   * `window`，不整次失败（`W-03`）。
   */
  read(input: {
    readonly path: string;
    /**
     * 只取一段行窗。**不给就是整份**。
     *
     * 大文本一次吐整份会把上下文占满，而模型往往只要中间几十行。
     */
    readonly lines?: LineWindow;
    /**
     * 路径相对**授权根**算，不跟当前工作目录。默认跟。
     *
     * 分层拼接项目指令要的就是这个：从根走到工作目录，路上每一层的
     * `AGENTS.md` 都要读。跟着工作目录算的话，上面那几层只能写成
     * `../AGENTS.md`——而 `..` 是**必须拒**的，一个能往上爬的读口就是
     * 一个能爬出授权根的读口。
     *
     * 这**不扩大授权**：路径照样规范化、照样不许绝对路径和 `..`、照样
     * 拒硬敏感，只是不再叠上工作目录那一段。
     */
    readonly fromRoot?: boolean;
    /** 为编辑读整份：正文只用来生成差异、不进模型上下文，所以可超过 64KB（最多 2MB）。 */
    readonly forEdit?: boolean;
  }): Promise<WorkspaceRead>;
}

/**
 * 一段行窗。`from` 说从哪头算：`"head"` 是第一行往后，`"tail"` 是
 * 最后一行往前。
 *
 * 从尾算是刻意支持的：看日志和看报错都是从尾看，而「文件多少行」
 * 调用方事先并不知道。
 */
export interface LineWindow {
  readonly from: "head" | "tail";
  /** 跳过几行再取。默认 0。 */
  readonly skip?: number;
  /** 取几行。**必须给**；超过 `MAX_READ_LINES` 按它取并标 `truncated`。 */
  readonly take: number;
}

export interface WorkspaceRead {
  readonly path: string;
  readonly text: string;
  /**
   * Host 按**字节**算的 SHA-256，和正文同一次读取。
   *
   * **它是整份内容的身份**，不是这一段行窗的——取了一段窗之后它仍然
   * 指整份，所以拿它判「盘上那份有没有变过」照样成立。
   */
  readonly digest: string;
  /** 取了窗才有：整份一共多少行。 */
  readonly totalLines?: number;
  /** 取了窗才有：这一段是第几行到第几行（从 1 算）。 */
  readonly window?: { readonly firstLine: number; readonly lastLine: number };
  /** 截过就明说。**不说的话模型会把一段当整份读。** */
  readonly truncated: boolean;
}

/** 一次行窗最多取多少行。要得更多按它取、标 `truncated`，不拒（`W-03`）。 */
export const MAX_READ_LINES = 2000;

/**
 * 读与检索那一侧的几个上界。装配根按 `config.workspace.read` 发下来，默认见 `DEFAULT_WORKSPACE_READ_LIMITS`。
 * 换个场景（大单仓、文章库）会变，所以不写死。
 */
export interface WorkspaceReadLimits {
  /** 一次按名字找最多回多少条路径。 */
  readonly maxFindPaths: number;
  /** 一次按名字找最多走多少个目录。深目录树上的自保。 */
  readonly maxFindDirs: number;
  /** 正则检索最多读几份文件（这一档是逐份读的）。 */
  readonly maxSearchFiles: number;
  /** 正则检索最多回几条。 */
  readonly maxSearchMatches: number;
  /** 不取行窗的整份读，交出去的正文最多多少字节；超了交前段并标 `truncated`。 */
  readonly wholeReadBytes: number;
}

export const DEFAULT_WORKSPACE_READ_LIMITS: WorkspaceReadLimits = Object.freeze({
  maxFindPaths: 5000,
  maxFindDirs: 5000,
  maxSearchFiles: 5000,
  maxSearchMatches: 100,
  wholeReadBytes: 64 * 1024,
});

export interface Workspace {
  /**
   * 用户点名一棵目录。**每一次授权各自成立**：额外目录不并进原根，
   * 各自有自己的引用和档位。
   */
  authorize(input: {
    readonly path: string;
    /** 可选稳定根标识；不给时 Host 按规范路径派生跨重启一致的稳定 id。 */
    readonly id?: string;
    /** 这一份根用哪个档位。不给就继承 Runtime 的；是副本时继承原根的。 */
    readonly posture?: SandboxPosture;
    /**
     * 登记成这一份根的隔离副本。原根必须已登记；副本的档位不得宽于原根，
     * 宽了当场失败、零登记。
     */
    readonly copyOf?: ExactRef<"authorized-root">;
    /** 人在授权这一刻就信任它（App 自己的界面问过）。不给就是不信任，和以前一样。 */
    readonly trusted?: boolean;
  }): Promise<AuthorizedRoot>;
  /**
   * 消费 Host 已签发的授权。**不消费路径。**
   *
   * 先核引用形状，再问同一 Host 这个根是否真的可用；通过之后和
   * `authorize` 走同一份域登记：忽略规则、档位、工作目录、默认不信任。
   * 失败不留下域根。传入对象随后被改，已登记的根也不跟着变。
   */
  adopt(
    grant: WorkspaceGrant,
    options?: {
      readonly posture?: SandboxPosture;
      readonly copyOf?: ExactRef<"authorized-root">;
      /** 同 `authorize` 的 `trusted`。 */
      readonly trusted?: boolean;
    },
  ): Promise<AuthorizedRoot>;
  /** 某一份根的隔离副本们。没有就是空。 */
  copiesOf(ref: ExactRef<"authorized-root">): readonly AuthorizedRoot[];
  /**
   * 这一份根冻住的那份忽略规则。
   *
   * **只有这一个入口**：各处自己 `createIgnoreRules()` 的话，同一个
   * `read` 工具会因为是从哪条路造出来的而看见不同的文件。
   */
  ignoreFor(ref: ExactRef<"authorized-root">): IgnoreRules;
  /** 已授权的根。进程退出就没了——重启必须重新点。 */
  roots(): readonly AuthorizedRoot[];
  get(ref: ExactRef<"authorized-root">): AuthorizedRoot | undefined;
  /**
   * 人信任 / 取消信任这一份根。
   *
   * **模型点不了这里。** 让模型信任一个仓库，等于让不可信输入给自己
   * 开门——它读到的每一个字都可能是那个仓库里写的。
   *
   * 取消**立即生效**：之后一次都不再跑。
   */
  setTrusted(ref: ExactRef<"authorized-root">, trusted: boolean): AuthorizedRoot;
  /**
   * 跑这一份根自带的自动化之前问一次。
   *
   * 未信任时抛，而且说的是**「未信任」而不是「没找到」**——后者会让人
   * 以为自己配错了，然后去改一个根本没问题的配置。
   */
  assertTrusted(ref: ExactRef<"authorized-root">, what: string): void;
  /**
   * 换工作目录。**只在根内换，不扩大授权范围**；返回可审计的新旧值。
   */
  changeWorkingDirectory(
    ref: ExactRef<"authorized-root">,
    path: string,
  ): { readonly from: string; readonly to: string };
  /** 在某一份根上读。越根、符号链接逃逸由 Host 挡。 */
  /**
   * 拿一份只读入口。
   *
   * `ignore` **必须给**：忽略规则不参与的话，`node_modules` 里那份
   * `.env` 会大摇大摆地进列表、进检索、进模型上下文。硬敏感名单在
   * 规则那边是配不掉的一档，这里只是把它真的用上。
   */
  reader(ref: ExactRef<"authorized-root">, ignore: IgnoreRules, options?: { readonly observe?: boolean }): WorkspaceReader;
  /**
   * 这一份根上「看过什么」的账。
   *
   * **读和写共用同一本**：读的那一侧记，写的那一侧查。挂在根上而不是
   * 各自持有，是因为两本的话「模型看过这个文件」在写那边永远查不到。
   */
  observedOn(ref: ExactRef<"authorized-root">): ObservationLog;
  /** 这一份根上，这条路径现在能不能写。 */
  canWrite(ref: ExactRef<"authorized-root">, relativePath: string): boolean;
  /**
   * 监视这一份根里的**外部改动**。
   *
   * **忽略规则在这一侧过**：Host 不认识规则，它只报「盘上什么变了」。
   * 让 Host 替域层挑该不该报，规则就成了两处各一份，迟早各漂各的。
   *
   * 它**不自动做任何事**——尤其不自动覆盖正在准备的补丁，也不把改动
   * 重新读进上下文（那会让上下文在模型不知情的时候变）。
   *
   * 起不来就抛。**不静默退化成不发事件**：那和「没人动过」在观感上
   * 一模一样，而那正好是最危险的误会。
   */
  watch(
    ref: ExactRef<"authorized-root">,
    onChange: (event: WorkspaceChange) => void,
  ): Promise<WorkspaceWatch>;
}

interface Held {
  root: AuthorizedRoot;
  /** 这一份根上「看过什么」的账。读和写共用同一本。 */
  readonly observed: ObservationLog;
}


/**
 * 登记前先拷一份。调用方随后改传入对象，不能改已经核过的引用和名字。
 */
function copyWorkspaceGrant(grant: WorkspaceGrant): WorkspaceGrant {
  if (typeof grant !== "object" || grant === null) {
    throw invalidWorkspaceGrant();
  }
  const value = grant as { ref?: unknown; displayName?: unknown; durableKey?: unknown; leaseKey?: unknown };
  if (typeof value.displayName !== "string" || value.displayName.length < 1) {
    throw invalidWorkspaceGrant();
  }
  if (
    (value.durableKey !== undefined && (typeof value.durableKey !== "string" || value.durableKey.length < 1)) ||
    (value.leaseKey !== undefined && (typeof value.leaseKey !== "string" || value.leaseKey.length < 1))
  ) {
    throw invalidWorkspaceGrant();
  }
  let ref: ExactRef<"authorized-root">;
  try {
    ref = validateExactRef(value.ref, "authorized-root");
  } catch {
    throw invalidWorkspaceGrant();
  }
  return {
    ref: { kind: "authorized-root", id: ref.id, revision: ref.revision },
    displayName: value.displayName,
    ...(value.durableKey === undefined ? {} : { durableKey: value.durableKey }),
    ...(value.leaseKey === undefined ? {} : { leaseKey: value.leaseKey }),
  };
}

function invalidWorkspaceGrant(): never {
  throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Workspace grant is invalid.");
}

function normalize(path: string): string {
  const trimmed = path.trim().replaceAll("\\", "/").replace(/^(?:\.\/)+/, "").replace(/\/+$/, "");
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
  /** **只要只读那四个方法。** 见 `WorkspaceReadPort`。 */
  readonly host: WorkspaceReadPort;
  readonly defaultPosture: SandboxPosture;
  /**
   * 配置里那份默认忽略目录（`config.context.ignored`）。
   *
   * **不是硬敏感名单**——那一份配不掉，在规则那边。这一份换个场景
   * 就会变（写文章的仓库里没有 `node_modules`）。
   */
  readonly defaultIgnored?: readonly string[];
  /** 读与检索的上界（`config.workspace.read`）。不给按 `DEFAULT_WORKSPACE_READ_LIMITS`。 */
  readonly readLimits?: WorkspaceReadLimits;
}): Workspace {
  const held = new Map<string, Held>();
  const limits = input.readLimits ?? DEFAULT_WORKSPACE_READ_LIMITS;

  const load = (ref: ExactRef<"authorized-root">): Held => {
    const entry = held.get(ref.id);
    if (entry === undefined) {
      // 进程退出后授权失效，所以「找不到」是正常的失败，不是异常。
      throw createPrologueError("ROOT_NOT_FOUND", "That authorized root is not available in this process.");
    }
    return entry;
  };

  /**
   * authorize 与 adopt 共用的域登记。Host 根必须已经可用。
   * 忽略文件读完、规则合法之后才入表——失败不留下域根。
   */
  /**
   * 副本的血缘和档位天花板。**在 Host 签发之前核**：核不过就一次授权都不发。
   * 回来的是副本该用的档位——不给就继承原根的。
   */
  const resolveCopy = (
    copyOf: ExactRef<"authorized-root"> | undefined,
    posture: SandboxPosture | undefined,
  ): { readonly copyOf?: ExactRef<"authorized-root">; readonly posture: SandboxPosture | undefined } => {
    if (copyOf === undefined) {
      return { posture };
    }
    const origin = held.get(copyOf.id)?.root;
    if (origin === undefined || origin.ref.revision !== copyOf.revision) {
      throw createPrologueError("ROOT_COPY_INVALID", "A copy names a root that is authorized on this runtime.");
    }
    const chosen = posture ?? origin.posture;
    if (POSTURE_RANK[chosen] > POSTURE_RANK[origin.posture]) {
      throw createPrologueError(
        "ROOT_COPY_INVALID",
        `A copy may not be wider than its origin: the origin is "${origin.posture}", "${chosen}" was asked.`,
      );
    }
    return { copyOf: origin.ref, posture: chosen };
  };

  const registerFromGrant = async (
    grant: WorkspaceGrant,
    posture: SandboxPosture | undefined,
    copyOf: ExactRef<"authorized-root"> | undefined,
    trusted: boolean,
  ): Promise<AuthorizedRoot> => {
    const ignoreLines = await loadIgnoreFiles(async (name) =>
      input.host.readFile({ rootRef: grant.ref, path: name }),
    );
    const root: AuthorizedRoot = Object.freeze({
      ref: grant.ref,
      displayName: grant.displayName,
      ...(grant.durableKey === undefined ? {} : { durableKey: grant.durableKey }),
      ...(grant.leaseKey === undefined ? {} : { leaseKey: grant.leaseKey }),
      // 档位冻在这一份根上。根换了旧档位不跟过去。
      posture: posture ?? input.defaultPosture,
      workingDirectory: ".",
      ignoreLines,
      ...(copyOf === undefined ? {} : { copyOf }),
      /*
       * **默认不信任。**
       *
       * 新授权的根默认不信任——从网上克隆来的仓库和自己写了三年的
       * 那个，在这一刻看起来一模一样。App 问过人了就在授权时直接说。
       */
      trusted,
    });
    held.set(grant.ref.id, { root, observed: createObservationLog() });
    return root;
  };

  return {
    async authorize({ path, id, posture, copyOf, trusted }): Promise<AuthorizedRoot> {
      // 副本先核血缘和天花板：核不过，Host 那一次授权都不发。
      const lineage = resolveCopy(copyOf, posture);
      const grant = await input.host.authorizeRoot(id === undefined ? { path } : { path, id });
      return registerFromGrant(grant, lineage.posture, lineage.copyOf, trusted === true);
    },

    async adopt(grant, options): Promise<AuthorizedRoot> {
      const lineage = resolveCopy(options?.copyOf, options?.posture);
      const copied = copyWorkspaceGrant(grant);
      // 核验走现有只读口：列举根自己。不是再授权一次，也不编一个文件名去读。
      await input.host.listDir({ rootRef: copied.ref, path: "." });
      return registerFromGrant(copied, lineage.posture, lineage.copyOf, options?.trusted === true);
    },

    copiesOf(ref): readonly AuthorizedRoot[] {
      return [...held.values()]
        .map((entry) => entry.root)
        .filter((root) => root.copyOf !== undefined && root.copyOf.id === ref.id && root.copyOf.revision === ref.revision);
    },

    roots(): readonly AuthorizedRoot[] {
      return [...held.values()].map((entry) => entry.root);
    },

    get(ref: ExactRef<"authorized-root">): AuthorizedRoot | undefined {
      return held.get(ref.id)?.root;
    },

    setTrusted(ref, trusted): AuthorizedRoot {
      const entry = load(ref);
      const root = Object.freeze({ ...entry.root, trusted });
      held.set(ref.id, { ...entry, root });
      return root;
    },

    assertTrusted(ref, what): void {
      if (load(ref).root.trusted) {
        return;
      }
      throw createPrologueError(
        "WORKSPACE_NOT_TRUSTED",
        `${what} comes from a repository nobody has trusted yet; it was not run. ` +
          "Trust that root first — you can list what it carries without trusting it.",
      );
    },

    observedOn(ref: ExactRef<"authorized-root">): ObservationLog {
      return load(ref).observed;
    },

    async watch(ref, onChange): Promise<WorkspaceWatch> {
      const entry = load(ref);
      const ignore = createIgnoreRules({
        ...(input.defaultIgnored === undefined ? {} : { ignored: input.defaultIgnored }),
        patterns: entry.root.ignoreLines,
      });
      return input.host.watchWorkspace({
        rootRef: ref,
        onChange: (event) => {
          // 被忽略的不发。发了的话，一次 `npm install` 会刷出几万条
          // 事件，而其中没有一条是人真正改的。
          if (ignore.isVisible(event.path)) {
            onChange(event);
          }
        },
      });
    },

    ignoreFor(ref: ExactRef<"authorized-root">): IgnoreRules {
      return createIgnoreRules({
        ...(input.defaultIgnored === undefined ? {} : { ignored: input.defaultIgnored }),
        patterns: load(ref).root.ignoreLines,
      });
    },

    changeWorkingDirectory(ref, path): { from: string; to: string } {
      const entry = load(ref);
      const to = normalize(path);
      const from = entry.root.workingDirectory;
      // 换目录不扩大授权：新目录仍在同一份根里，档位也不变。
      entry.root = Object.freeze({ ...entry.root, workingDirectory: to });
      return { from, to };
    },

    reader(ref, ignore, options): WorkspaceReader {
      const entry = load(ref);
      const observed = entry.observed;
      const at = (path?: string): string => {
        const base = entry.root.workingDirectory;
        const rest = path === undefined || path === "" ? "." : normalize(path);
        return base === "." ? rest : rest === "." ? base : `${base}/${rest}`;
      };
      /** 相对授权根的路径。忽略规则按它判——不按 Host 那侧的绝对路径。 */
      const rel = (path: string): string => normalize(path);
      /** 默认集合按忽略规则；点了 `includeIgnored` 只剩硬敏感那一档。 */
      const shown = (includeIgnored: boolean | undefined) => (path: string): boolean =>
        includeIgnored === true ? !hitsHardSensitive(path) : ignore.isVisible(path);

      return {
        async list({ path, includeIgnored }) {
          const listed = await input.host.listDir({ rootRef: ref, path: at(path) });
          const visible = shown(includeIgnored);
          return {
            // 默认集合之外的**列表里就不出现**：出现了模型就会去读它。
            entries: listed.entries.filter((one) => visible(rel(one.path))),
          };
        },

        async search({ query, path, regex, includeIgnored }) {
          const visible = shown(includeIgnored);
          if (regex === true) {
            // **先核模式安不安全**，再拿它去扫每一行。见 `assertPatternIsSafe`。
            assertPatternIsSafe(query);
          }
          if (regex !== true) {
            const found = await input.host.searchFiles({ rootRef: ref, query, path: at(path) });
            return { matches: found.matches.filter((one) => visible(rel(one.path))), ...(found.truncated ? { truncated: true } : {}) };
          }
          /*
           * **正则这一档自己扫。**
           *
           * Host 那侧是字面量匹配——拿 `mod.*exports` 去问它必然空手
           * 而归，因为正则里的元字符不是字面量。所以正则档先按名字
           * 枚举候选，再逐份读、逐行比。
           *
           * 慢，但**有界**：文件数、每份的行数、结果条数三处都有上界。
           */
          const pattern = new RegExp(query, "s");
          const candidates = await this.find({
            glob: "**",
            ...(path === undefined ? {} : { path }),
            ...(includeIgnored === true ? { includeIgnored: true } : {}),
          });
          const files = [...candidates.paths];
          // 路径指的是单个文件时，find 只会列目录、找不到候选：这份文件本身就是唯一候选（存根相对路径，与 find 一致）。
          if (path !== undefined && files.length === 0) {
            const target = at(path);
            if (visible(target)) {
              try {
                await input.host.readFile({ rootRef: ref, path: target });
                files.push(target);
              } catch {
                // 不是可读的文件（目录、不存在、二进制）：照旧没有候选。
              }
            }
          }
          const matches: WorkspaceMatch[] = [];
          for (const where of files.slice(0, limits.maxSearchFiles)) {
            if (matches.length >= limits.maxSearchMatches) {
              break;
            }
            let held: { readonly text: string };
            try {
              // `files` 中的路径已是相对授权根的路径（来自 `find` 或上方 `at(path)`），不可再叠一次 `at()`。
              held = await input.host.readFile({ rootRef: ref, path: where });
            } catch {
              // 读不动的（二进制、太大、没权限）跳过，不整次失败。
              continue;
            }
            const lines = held.text.split("\n");
            for (let index = 0; index < lines.length; index += 1) {
              const line = lines[index] as string;
              if (!pattern.test(line)) {
                continue;
              }
              matches.push({
                path: where,
                line: index + 1,
                // 摘录有界：一行几万字符不该整条进事件。
                text: line.length > MAX_EXCERPT ? `${line.slice(0, MAX_EXCERPT)}…` : line,
              });
              if (matches.length >= limits.maxSearchMatches) {
                break;
              }
            }
          }
          const truncated =
            candidates.truncated || files.length > limits.maxSearchFiles || matches.length >= limits.maxSearchMatches;
          return { matches, ...(truncated ? { truncated: true } : {}) };
        },

        async find({ glob, path, includeIgnored }) {
          const visible = shown(includeIgnored);
          const pattern = globToRegExp(glob);
          const paths: string[] = [];
          const queue = [at(path)];
          let walked = 0;
          while (queue.length > 0 && paths.length < limits.maxFindPaths && walked < limits.maxFindDirs) {
            const atDir = queue.shift() as string;
            walked += 1;
            let listed: { readonly entries: readonly WorkspaceEntry[] };
            try {
              listed = await input.host.listDir({ rootRef: ref, path: atDir });
            } catch {
              // 读不动的目录跳过。**不因为一个目录就整次失败。**
              continue;
            }
            for (const one of listed.entries) {
              const where = rel(one.path);
              if (!visible(where)) {
                // 被忽略的**连走都不走进去**：走进去就是白花一次遍历。
                continue;
              }
              if (one.kind === "dir") {
                queue.push(one.path);
                continue;
              }
              if (pattern.test(where)) {
                paths.push(where);
                if (paths.length >= limits.maxFindPaths) {
                  break;
                }
              }
            }
          }
          return {
            paths,
            // 到了上界或者还有没走完的目录，就是没找全——**明说**。
            truncated: paths.length >= limits.maxFindPaths || queue.length > 0,
          };
        },

        async read({ path, lines, fromRoot, forEdit }) {
          const targetPath = fromRoot === true ? rel(path) : at(path);
          /*
           * **点名就读**：忽略规则只管列举和检索的默认集合（`W-01`）。硬敏感（真 `.env`、私钥、`.ssh`……）
           * 点名也读不到——那一档配不掉（`C-03`）。
           */
          if (hitsHardSensitive(targetPath)) {
            throw createPrologueError(
              "WORKSPACE_PATH_HIDDEN",
              "That path is not readable: this path is always excluded as hard-sensitive.",
            );
          }
          // `fromRoot` 只是不叠工作目录那一段。规范化、拒 `..`、拒绝对路径、拒硬敏感，一样都没少。
          // One read of up to 2MB; a plain whole read then hands over at most `wholeReadBytes` of it.
          const held = await input.host.readFile({ rootRef: ref, path: targetPath, maxBytes: MAX_LARGE_READ });
          /*
           * 记下**看到的是哪一版**。
           *
           * 记的是摘要不是「读过没读过」：读过一版旧的之后文件被别人
           * 改了，那和没读过一样危险。
           *
           * **只记整份读**：取了一段行窗的那次，调用方看到的不是整个
           * 文件，拿它当「看过了」就是骗自己。
           */
          // A look from outside the root (a parent checking a child's workspace) is not this root's own read:
          // it must not stand in for the read that an edit here requires.
          if (lines !== undefined) {
            return sliceLines(held, lines);
          }
          const whole = forEdit === true ? { ...held, truncated: false } : headOf(held, limits.wholeReadBytes);
          // 只交了前段的那次不算看过整份。
          if (!whole.truncated && options?.observe !== false) {
            observed.note(targetPath, held.digest);
          }
          return whole;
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
      // 危险元数据与硬敏感凭据文件默认只读，哪怕档位是可写甚至危险全开（C-03）。
      const clean = normalize(relativePath);
      return !isReadOnlyMetadata(clean) && !hitsHardSensitive(clean);
    },
  };
}

/**
 * 从整份里取一段行窗。
 *
 * `digest` **原样带过去**：它是整份内容的身份，不是这一段的——取了
 * 一段之后拿它判「盘上那份有没有变过」照样成立。换成这一段的摘要
 * 会让「同一个文件」在不同窗口下看着像不同文件。
 */
export function sliceLines(
  held: { readonly path: string; readonly text: string; readonly digest: string },
  window: LineWindow,
): WorkspaceRead {
  if (!Number.isInteger(window.take) || window.take < 1) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A line window needs a positive `take`.");
  }
  const skip = window.skip ?? 0;
  if (!Number.isInteger(skip) || skip < 0) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A line window's `skip` cannot be negative.");
  }
  /*
   * 超上界**按上界取**，不拒（`W-03`）。取到的那一段由 `window` 说清，没盖住整份就标 `truncated`——
   * 调用方看得出没拿到它要的那么多，不会把一段当整份读。
   */
  const take = Math.min(window.take, MAX_READ_LINES);
  const lines = textLines(held.text);
  const total = lines.length;

  const start =
    window.from === "head"
      ? skip
      : // 从尾算：跳过的是**末尾那几行**，取的是它们之前的那一段。
        Math.max(0, total - skip - take);
  const end = window.from === "head" ? Math.min(total, skip + take) : Math.max(0, total - skip);
  const taken = lines.slice(start, end);

  return {
    path: held.path,
    text: taken.join("\n"),
    digest: held.digest,
    totalLines: total,
    window: { firstLine: start + 1, lastLine: start + taken.length },
    // 窗口没盖住整份就是截过了。
    truncated: taken.length < total,
  };
}

/**
 * 按行拆。末尾那个空串不算一行：文本文件通常以换行结尾，`split` 会多给一个空串——把它算成一行的话
 * 「这份文件多少行」会一直比人数的多一。
 */
function textLines(text: string): readonly string[] {
  const all = text.split("\n");
  return all.length > 1 && all[all.length - 1] === "" ? all.slice(0, -1) : all;
}

/**
 * 不取行窗的整份读：装得下就整份，装不下交**前段**（按整行切，`W-03`），`window` 说是第几行到第几行。
 * 第一行自己就装不下（压缩过的单行文件）时交这一行的前段，切在完整字符上。
 */
function headOf(
  held: { readonly path: string; readonly text: string; readonly digest: string },
  maxBytes: number,
): WorkspaceRead {
  const encoder = new TextEncoder();
  if (encoder.encode(held.text).byteLength <= maxBytes) {
    return { ...held, truncated: false };
  }
  const lines = textLines(held.text);
  let used = 0;
  let taken = 0;
  for (const line of lines) {
    const size = encoder.encode(line).byteLength + 1;
    if (used + size > maxBytes) break;
    used += size;
    taken += 1;
  }
  const text =
    taken > 0
      ? lines.slice(0, taken).join("\n")
      : new TextDecoder().decode(encoder.encode(lines[0] ?? "").subarray(0, maxBytes)).replace(/\uFFFD+$/, "");
  return {
    path: held.path,
    text,
    digest: held.digest,
    totalLines: lines.length,
    window: { firstLine: 1, lastLine: Math.max(1, taken) },
    truncated: true,
  };
}

/** 行窗、编辑与整份读一次从 Host 读的字节上限。 */
export const MAX_LARGE_READ = 2 * 1024 * 1024;
/** 一条摘录最多几个字符。一行几万字符不该整条进事件。 */
const MAX_EXCERPT = 200;

/**
 * 一个模式会不会灾难性回溯。
 *
 * **JS 正则没有超时**，所以某些嵌套量词在一条不长的行上就能把进程
 * 挂死。真正安全的做法是丢进 worker 跑并掐表；在那之前，这里拒掉
 * 已知的灾难形状——**嵌套量词**：一个带量词的分组外面又套一个量词。
 *
 * 这拒不全，但它拒掉的是实际会出事的那几种，而且拒得**明确**：报错
 * 说得出为什么，而不是让人对着一个卡住的进程猜。
 */
export function assertPatternIsSafe(pattern: string): void {
  const nested = /\((?:\?[:=!])?[^()]*[*+?}][^()]*\)\s*[*+{]/;
  if (nested.test(pattern)) {
    throw createPrologueError(
      "RUNTIME_OPTIONS_INVALID",
      "That pattern nests a quantifier inside a quantified group, which can backtrack " +
        "catastrophically; rewrite it without the nested quantifier.",
    );
  }
  try {
    new RegExp(pattern);
  } catch {
    throw createPrologueError(
      "RUNTIME_OPTIONS_INVALID",
      "That pattern is not a valid regular expression.",
    );
  }
}
