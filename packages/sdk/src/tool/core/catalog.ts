import { createPrologueError } from "../../kernel/core/index.js";
import { effectKindOf, type EffectKind, type PolicySubject } from "../../effect-policy/core/index.js";
import { forbidsSystemShadow } from "./args-schema.js";
import { SYSTEM_TOOL_NAMES } from "./system.js";

/** 幂等边界。**未声明就是非幂等**，非幂等的结果未知时不自动重做。 */
export type ToolIdempotency = "pure" | "caller-key" | "none";

/**
 * 一条工具登记。**目录不含 execute**——目录回答「有哪些、什么形状」，
 * 不回答「怎么跑」。列出即执行是这一块明确不学的。
 */
export interface ToolRegistration {
  readonly name: string;
  readonly version: string;
  readonly description: string;
  /** JSON Schema 形状。调用前按它核参数。 */
  readonly parameters: Readonly<Record<string, unknown>>;
  /** 这个工具会造成哪一类副作用。决定它要不要过门。 */
  readonly effectKind: EffectKind;
  /**
   * **这一笔真正动的是什么**（那条路径、那条命令、那台界面），从参数认出来。给了就是：**副作用的主人
   * 自己把这一笔送进链**，本块不另起一笔，只递加严、归属和「该问人时怎么等」；钩子看到的地板也是这个
   * 主体的结论。认不出就回 `undefined`，地板仍按工具名判。
   *
   * 不给（默认）就是本块按工具名送这一笔——MCP、抓网页、派子 Agent 都是这一档。两层各准备一笔的话，
   * **人批的就不是执行的那笔**，见需求 `chain.md` 的「一次动作一笔」。
   *
   * 只有真把这一笔交给主人去做的执行器才配得上它：装配根只在这一跑的工具由内置执行器去做时给闭集里
   * 那几样带上，换了执行器的那一跑不带。
   */
  readonly subjectOf?: (args: Readonly<Record<string, unknown>>) => PolicySubject | undefined;
  /** 声明的超时。**只能比 Runtime 硬上限更短**，不能更长。 */
  readonly timeoutMs: number;
  readonly idempotency: ToolIdempotency;
  /**
   * 这次调用**锁住什么**。同一把锁的两个调用不能排在同一波。
   *
   * 列出的是参数名，它们的值组成锁键——例如写文件锁 `["path"]`，
   * 那么写两个不同文件可以同波、写同一个文件必须分波。
   *
   * - 不给 = **谁也不锁**（纯读那一类，随便并行）。
   * - `["*"]` = **锁整个工作区**（跑命令那一类：它能动任何东西）。
   *
   * 不做成一个函数，是因为登记项要**只读、可序列化**——「只读查询不含
   * execute」那一条也管这里。
   */
  readonly lockOn?: readonly string[];
  /**
   * `false` = 不在流里提前开跑。
   *
   * 只读（`read`）的调用默认在流还没结束时就提前开跑。有的只读工具依赖「这段回复已经被留下」
   * ——例如要核模型「读到」了某条输入，而读到要等回复被留进历史才记——它们提前开跑会核到一个还没成立的事实，
   * 回复被打断后又留下一笔来自作废回复的账。不给 = 照默认。
   */
  readonly startsEarly?: false;
}

export interface ToolCatalogLimits {
  /** Runtime 默认超时，也是硬上限。 */
  readonly maxTimeoutMs: number;
  /** 同一轮最多并行几个。 */
  readonly maxParallel: number;
}

/**
 * 超时上限只在这里落一份：装配根的配置树（`config.tool.maxTimeoutMs`）引用它，
 * 不再反过来由这里去读 `runtime`。
 */
export const DEFAULT_TOOL_LIMITS: ToolCatalogLimits = {
  maxTimeoutMs: 60_000,
  maxParallel: 4,
};

/**
 * 一条登记现在**能不能调**。
 *
 * - `active`：能。
 * - `disabled`：登记还在，但被明确关了。**和「没登记」不是一回事**
 *   ——一个该去打开，一个该去登记。
 * - `tombstoned`：永久退役。**墓碑撤不掉**：撤得掉的话，一个曾经被
 *   撤下的定义可以悄悄复活，而模型那边的历史里还留着它的调用。
 */
type ToolState = "active" | "disabled" | "tombstoned";

/** 一条登记加上它现在的状态。**停用的仍在清单里**，只是标着不可调。 */
interface ToolListing {
  readonly registration: ToolRegistration;
  readonly state: ToolState;
}

/**
 * 冻住的目录。**一次 Run 用它干活。**
 *
 * 开跑之后登记表怎么改都不影响这一次：改了的话，同一轮里前一个工具
 * 用的是旧形状、后一个用的是新形状，而模型看到的 schema 只有一份。
 */
export interface FrozenToolCatalog {
  /** 冻住那一刻能调的那些。停用和墓碑不在里面。 */
  list(): readonly ToolRegistration[];
  /** 按名字加精确版本取。版本对不上、或者当时不可调，就是没有。 */
  get(name: string, version?: string): ToolRegistration | undefined;
  /**
   * 冻住那一刻**登记着但不可调**的，为什么不可调。没登记过就是
   * `undefined`。
   *
   * **和「没有这个名字」是两回事。** 对人来说一个该去打开、一个该去
   * 登记；对模型来说差别更要紧——「不可用」它会换一条路，「不存在」
   * 它会以为自己记错了名字，然后换个拼法再试一遍。
   *
   * 系统工具那一侧早就有这个区分（`SystemToolAvailability.available`）。
   * 这一条把同样的区分给到**目录里的工具**：场景包停用之后，它贡献的
   * 那几样就落在这里。
   */
  unavailable(name: string): string | undefined;
  readonly limits: ToolCatalogLimits;
  /** 这一份快照的指纹。**要证明「当时用的是这一套」就靠它。** */
  readonly fingerprint: string;
}

export interface ToolCatalog {
  register(entry: ToolRegistration): ToolRegistration;
  /** 只许改已有的那条，且名字不变。 */
  update(entry: ToolRegistration): ToolRegistration;
  unregister(name: string): void;
  /** 只读查询。**返回的东西里没有可执行实现。** 停用的不在里面。 */
  list(): readonly ToolRegistration[];
  /**
   * 连状态一起列。**停用的也在**——从清单里消失就等于假装它从来没有过，
   * 而模型的历史里还留着对它的调用。
   */
  listWithState(): readonly ToolListing[];
  /**
   * 停用 / 启用一条登记。停用之后调用要失败，但登记还在。
   */
  setDisabled(name: string, disabled: boolean): void;
  /**
   * 立墓碑：这条定义永久退役。**撤不掉。**
   *
   * 和停用分开：停用是「现在别用」，墓碑是「这条形状作废了」。撤得掉
   * 墓碑的话，一个已经退役的定义可以悄悄复活。
   */
  tombstone(name: string): void;
  /**
   * 冻一份快照给这一次 Run。**开跑之后登记表怎么改都不影响这一次。**
   */
  freeze(): FrozenToolCatalog;
  /** 按名字加精确版本取。版本对不上就是没有。 */
  get(name: string, version?: string): ToolRegistration | undefined;
  readonly limits: ToolCatalogLimits;
}

function shapeOf(entry: ToolRegistration): string {
  return JSON.stringify({
    parameters: entry.parameters,
    effectKind: entry.effectKind,
    timeoutMs: entry.timeoutMs,
    description: entry.description,
  });
}

function validateToolEntry(
  given: ToolRegistration,
  limits: ToolCatalogLimits,
  tombstoned: ReadonlySet<string>,
  published: Map<string, string>,
): ToolRegistration {
  // 旧名字的种类按现在的五档读，不因换了词就拒登记。
  const entry: ToolRegistration = { ...given, effectKind: effectKindOf(given.effectKind) };
  if (entry.name.length < 1 || entry.version.length < 1) {
    throw createPrologueError("TOOL_REGISTRATION_INVALID", "A tool needs a name and a version.");
  }
  if (forbidsSystemShadow(entry.name, entry.effectKind)) {
    throw createPrologueError(
      "TOOL_REGISTRATION_INVALID",
      `"${entry.name}" is a reserved system tool name and cannot be shadowed in the tool catalog.`,
    );
  }
  if (!Number.isInteger(entry.timeoutMs) || entry.timeoutMs < 1) {
    throw createPrologueError("TOOL_REGISTRATION_INVALID", "A tool needs a positive timeout.");
  }
  if (entry.timeoutMs > limits.maxTimeoutMs) {
    throw createPrologueError(
      "TOOL_REGISTRATION_INVALID",
      `A tool timeout may not exceed the Runtime limit of ${limits.maxTimeoutMs}ms.`,
    );
  }
  if (tombstoned.has(entry.name)) {
    throw createPrologueError(
      "TOOL_REGISTRATION_INVALID",
      `"${entry.name}" was tombstoned; that definition is retired and cannot come back.`,
    );
  }
  const key = `${entry.name}@${entry.version}`;
  const shape = shapeOf(entry);
  const before = published.get(key);
  if (before !== undefined && before !== shape) {
    throw createPrologueError(
      "TOOL_REGISTRATION_INVALID",
      `Version "${entry.version}" of "${entry.name}" was already published with a different shape; ` +
        "a version number is a shape fingerprint, not a serial number.",
    );
  }
  published.set(key, shape);
  return Object.freeze({ ...entry, parameters: Object.freeze({ ...entry.parameters }) });
}

export function validateDynamicToolRegistrations(
  entries: readonly ToolRegistration[],
  limits: ToolCatalogLimits,
): readonly ToolRegistration[] {
  const seen = new Set<string>();
  const validated: ToolRegistration[] = [];
  for (const given of entries) {
    const entry: ToolRegistration = { ...given, effectKind: effectKindOf(given.effectKind) };
    if (entry.name.length < 1 || entry.version.length < 1) {
      throw createPrologueError("TOOL_REGISTRATION_INVALID", "A tool needs a name and a version.");
    }
    if (seen.has(entry.name)) {
      throw createPrologueError(
        "TOOL_REGISTRATION_INVALID",
        `Dynamic tool "${entry.name}" was declared more than once.`,
      );
    }
    if ((SYSTEM_TOOL_NAMES as readonly string[]).includes(entry.name) || forbidsSystemShadow(entry.name, entry.effectKind)) {
      throw createPrologueError(
        "TOOL_REGISTRATION_INVALID",
        `"${entry.name}" is a reserved system tool name and cannot be shadowed.`,
      );
    }
    if (!Number.isInteger(entry.timeoutMs) || entry.timeoutMs < 1) {
      throw createPrologueError("TOOL_REGISTRATION_INVALID", "A tool needs a positive timeout.");
    }
    if (entry.timeoutMs > limits.maxTimeoutMs) {
      throw createPrologueError(
        "TOOL_REGISTRATION_INVALID",
        `A tool timeout may not exceed the Runtime limit of ${limits.maxTimeoutMs}ms.`,
      );
    }
    seen.add(entry.name);
    validated.push(Object.freeze({ ...entry, parameters: Object.freeze(structuredClone(entry.parameters)) }));
  }
  return Object.freeze(validated);
}

/**
 * Overlay Session- or Run-scoped dynamic tools onto a frozen base catalog without mutating the process-global
 * `ToolCatalog`. Rejects collisions with registered or retired entries in `base` and enforces all catalog invariants.
 */
export function overlayFrozenToolCatalog(
  base: FrozenToolCatalog,
  dynamic: readonly ToolRegistration[],
): FrozenToolCatalog {
  if (dynamic.length === 0) return base;
  const validated = validateDynamicToolRegistrations(dynamic, base.limits);
  const overlay = new Map<string, ToolRegistration>();
  for (const entry of validated) {
    if (base.get(entry.name) !== undefined || base.unavailable(entry.name) !== undefined) {
      throw createPrologueError(
        "TOOL_REGISTRATION_INVALID",
        `Dynamic tool "${entry.name}" conflicts with a tool already registered in the Runtime catalog.`,
      );
    }
    overlay.set(entry.name, entry);
  }
  const all = [...base.list(), ...validated].sort((a, b) => a.name.localeCompare(b.name));
  const extraFingerprint = [...validated]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((one) => `${one.name}@${one.version}:${shapeOf(one)}`)
    .join("|");
  return Object.freeze({
    limits: base.limits,
    fingerprint: base.fingerprint.length === 0 ? extraFingerprint : `${base.fingerprint}|${extraFingerprint}`,
    list: () => [...all],
    get: (name: string, version?: string) => {
      const held = overlay.get(name);
      if (held !== undefined) return version === undefined || held.version === version ? held : undefined;
      return base.get(name, version);
    },
    unavailable: (name: string) => (overlay.has(name) ? undefined : base.unavailable(name)),
  });
}

export function createToolCatalog(limits: ToolCatalogLimits = DEFAULT_TOOL_LIMITS): ToolCatalog {
  const held = new Map<string, ToolRegistration>();
  const disabled = new Set<string>();
  const tombstoned = new Set<string>();
  const published = new Map<string, string>();

  const stateOf = (name: string): ToolState =>
    tombstoned.has(name) ? "tombstoned" : disabled.has(name) ? "disabled" : "active";

  const callable = (): readonly ToolRegistration[] =>
    [...held.entries()]
      .filter(([name]) => stateOf(name) === "active")
      .map(([, entry]) => entry)
      .sort((a, b) => a.name.localeCompare(b.name));

  const check = (entry: ToolRegistration): ToolRegistration =>
    validateToolEntry(entry, limits, tombstoned, published);

  return {
    limits,

    register(entry: ToolRegistration): ToolRegistration {
      if (held.has(entry.name)) {
        throw createPrologueError(
          "TOOL_REGISTRATION_INVALID",
          `A tool named "${entry.name}" is already registered; update it instead.`,
        );
      }
      const frozen = check(entry);
      held.set(entry.name, frozen);
      return frozen;
    },

    update(entry: ToolRegistration): ToolRegistration {
      if (!held.has(entry.name)) {
        throw createPrologueError("TOOL_UNKNOWN", `There is no tool named "${entry.name}".`);
      }
      const frozen = check(entry);
      held.set(entry.name, frozen);
      return frozen;
    },

    unregister(name: string): void {
      held.delete(name);
      disabled.delete(name);
      /*
       * **墓碑不跟着撤。** 撤了的话，先立墓碑再摘掉登记，就能拿同一个
       * 名字重新发布一条新形状——而那正是墓碑要挡住的事。
       */
    },

    list(): readonly ToolRegistration[] {
      return callable();
    },

    listWithState(): readonly ToolListing[] {
      return [...held.entries()]
        .map(([name, registration]) => Object.freeze({ registration, state: stateOf(name) }))
        .sort((a, b) => a.registration.name.localeCompare(b.registration.name));
    },

    setDisabled(name: string, next: boolean): void {
      if (!held.has(name)) {
        throw createPrologueError("TOOL_UNKNOWN", `There is no tool named "${name}".`);
      }
      if (tombstoned.has(name)) {
        // 墓碑之后没有「再打开」这回事。
        throw createPrologueError(
          "TOOL_REGISTRATION_INVALID",
          `"${name}" was tombstoned; it cannot be enabled or disabled.`,
        );
      }
      if (next) {
        disabled.add(name);
      } else {
        disabled.delete(name);
      }
    },

    tombstone(name: string): void {
      if (!held.has(name)) {
        throw createPrologueError("TOOL_UNKNOWN", `There is no tool named "${name}".`);
      }
      tombstoned.add(name);
    },

    freeze(): FrozenToolCatalog {
      /*
       * **拍一份平的快照。**
       *
       * 不留对 `held` 的引用：留了的话「冻住」就只是个说法——后来
       * 改登记表，这一次跑到一半的 Run 也跟着变。
       */
      const snapshot = new Map(callable().map((one) => [one.name, one]));
      /*
       * 冻住那一刻**登记着但不可调**的那几个，连理由一起拍下来。
       *
       * 不拍的话，它们在这一次 Run 里和「从来没有过」长得一模一样——
       * 而那正是「报不可用而不是从闭集里消失」要挡的。
       */
      const dark = new Map<string, string>();
      for (const [name] of held) {
        if (snapshot.has(name)) {
          continue;
        }
        dark.set(
          name,
          stateOf(name) === "tombstoned"
            ? "it was retired and cannot come back"
            : "it is registered but currently disabled",
        );
      }
      const fingerprint = [...snapshot.values()]
        .map((one) => `${one.name}@${one.version}`)
        .join("|");
      return Object.freeze({
        limits,
        fingerprint,
        list: () => [...snapshot.values()],
        get: (name: string, version?: string) => {
          const entry = snapshot.get(name);
          if (entry === undefined) {
            return undefined;
          }
          return version === undefined || entry.version === version ? entry : undefined;
        },
        unavailable: (name: string) => dark.get(name),
      });
    },

    get(name: string, version?: string): ToolRegistration | undefined {
      const entry = held.get(name);
      if (entry === undefined || stateOf(name) !== "active") {
        // 停用的和立了墓碑的**取不出来**：取得出来就等于还能调。
        return undefined;
      }
      // 版本对不上就是没有——不给「差不多那个」。
      return version === undefined || entry.version === version ? entry : undefined;
    },
  };
}
