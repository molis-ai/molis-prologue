import { createPrologueError } from "../../kernel/core/index.js";
import { effectKindOf, type EffectKind, type PolicySubject } from "../../effect-policy/core/index.js";
import { forbidsSystemShadow } from "./args-schema.js";
import { SYSTEM_TOOL_NAMES } from "./system.js";

/**
 * 一条工具登记。**目录不含 execute**——目录回答「有哪些、什么形状」，
 * 不回答「怎么跑」。列出即执行是这一块明确不学的。
 */
export interface ToolRegistration {
  /** 稳定身份。**没有版本号**：同名再登记就是同一样工具，持久授权按它认。 */
  readonly name: string;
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
  /**
   * 声明的超时。高过 Runtime 的天花板（`ToolCatalogLimits.maxTimeoutMs`）时**按天花板登记**，并经
   * `onTimeoutClamped` 记一条开发期诊断；不拒登记。
   */
  readonly timeoutMs: number;
  /**
   * `true` = 同参数就是同一笔：结果回放按参数认，回放是白拿的。
   *
   * 不给或 `false` = **非幂等**：每一笔按调用方给的 `idempotencyKey` 认，没给就按这次工具调用的编号
   * （模型调用编号 + 工具调用编号）认——同一次调用重来回原回执，别的调用参数一样也照跑。
   * 结果未知时不自动重做。
   */
  readonly idempotent?: boolean;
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
  /** Runtime 的超时天花板。登记高过它的按它算。 */
  readonly maxTimeoutMs: number;
  /**
   * 同一轮里只读且幂等的调用最多几个同时在飞（池宽，见 `concurrency.ts`）。超过的分批跑，不报错。
   * Runtime 里按 `config.tool.maxParallel` 发给调用器；这里是不经配置建目录时的默认。
   */
  readonly maxParallel: number;
  /**
   * 一条登记（Runtime 目录、场景包、会话或这一跑的动态工具）声明的超时高过天花板、已按天花板登记时，记一条
   * 开发期诊断。只是告诉 App 该改登记了，不改业务结果。不给 = 不记。
   */
  readonly onTimeoutClamped?: (notice: Readonly<{ tool: string; askedMs: number; appliedMs: number }>) => void;
}

/**
 * 超时天花板只在这里落一份：装配根的配置树（`config.tool.maxTimeoutMs`）引用它，
 * 不再反过来由这里去读 `runtime`。默认按真实编码场景放宽到 180 秒：一次正常的构建或测试不该被它掐掉。
 */
export const DEFAULT_TOOL_LIMITS: ToolCatalogLimits = {
  maxTimeoutMs: 180_000,
  maxParallel: 4,
};

/**
 * 界面动作参数的界（`config.tool.surface`）：一次打字最多多少字（长文不该从工具参数里走）、上传 / 下载那条路径
 * 最长多少字（进摘要和规则的东西不该是一整篇）。内置执行器在 `agent` 的 `system-tools-surface.ts`。
 */
export interface SurfaceToolLimits {
  readonly maxTextChars: number;
  readonly maxPathChars: number;
}

export const DEFAULT_SURFACE_TOOL_LIMITS: SurfaceToolLimits = Object.freeze({ maxTextChars: 8192, maxPathChars: 1024 });

/**
 * 一条登记现在**能不能调**。两态，没有第三档。
 *
 * - `active`：能。
 * - `disabled`：登记还在，但被明确关了。**和「没登记」不是一回事**
 *   ——一个该去打开，一个该去登记。
 *
 * 注销（`unregister`）就是真的拿掉：名字随即空出来，可以重新登记（热重载、重装）。
 */
type ToolState = "active" | "disabled";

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
  /** 冻住那一刻能调的那些。停用的不在里面。 */
  list(): readonly ToolRegistration[];
  /** 按名字取。当时不可调就是没有。 */
  get(name: string): ToolRegistration | undefined;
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
  /** 拿掉这条登记。**名字随即空出来**，之后可以再登记（热重载、重装都靠它）。 */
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
   * 冻一份快照给这一次 Run。**开跑之后登记表怎么改都不影响这一次。**
   */
  freeze(): FrozenToolCatalog;
  /** 按名字取。停用的取不出来。 */
  get(name: string): ToolRegistration | undefined;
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

function validateToolEntry(given: ToolRegistration, limits: ToolCatalogLimits): ToolRegistration {
  // 旧名字的种类按现在的五档读，不因换了词就拒登记。
  const entry: ToolRegistration = { ...given, effectKind: effectKindOf(given.effectKind) };
  if (entry.name.length < 1) {
    throw createPrologueError("TOOL_REGISTRATION_INVALID", "A tool needs a name.");
  }
  if (forbidsSystemShadow(entry.name, entry.effectKind)) {
    throw createPrologueError(
      "TOOL_REGISTRATION_INVALID",
      `"${entry.name}" is a reserved system tool name and cannot be shadowed in the tool catalog.`,
    );
  }
  const timeoutMs = boundedTimeout(entry, limits);
  noteClamped([{ tool: entry.name, askedMs: entry.timeoutMs, appliedMs: timeoutMs }], limits);
  return Object.freeze({ ...entry, timeoutMs, parameters: Object.freeze({ ...entry.parameters }) });
}

/**
 * 登记的超时，按天花板夹紧。**不是正整数照旧拒**：那是写错了，猜一个数替它跑不如当场说清。
 * 高过天花板不拒：按天花板登记（诊断由 `noteClamped` 在整份核完之后记）。
 */
function boundedTimeout(entry: ToolRegistration, limits: ToolCatalogLimits): number {
  if (!Number.isInteger(entry.timeoutMs) || entry.timeoutMs < 1) {
    throw createPrologueError("TOOL_REGISTRATION_INVALID", "A tool needs a positive timeout.");
  }
  return Math.min(entry.timeoutMs, limits.maxTimeoutMs);
}

/** 真被夹过的那几条，各记一条开发期诊断。**只在整份都登记得进去之后调**：被拒的那一份不留诊断。 */
function noteClamped(entries: readonly { tool: string; askedMs: number; appliedMs: number }[], limits: ToolCatalogLimits): void {
  for (const one of entries) if (one.askedMs !== one.appliedMs) limits.onTimeoutClamped?.(one);
}

export function validateDynamicToolRegistrations(
  entries: readonly ToolRegistration[],
  limits: ToolCatalogLimits,
): readonly ToolRegistration[] {
  const seen = new Set<string>();
  const validated: ToolRegistration[] = [];
  for (const given of entries) {
    const entry: ToolRegistration = { ...given, effectKind: effectKindOf(given.effectKind) };
    if (entry.name.length < 1) {
      throw createPrologueError("TOOL_REGISTRATION_INVALID", "A tool needs a name.");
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
    const timeoutMs = boundedTimeout(entry, limits);
    seen.add(entry.name);
    validated.push(Object.freeze({ ...entry, timeoutMs, parameters: Object.freeze(structuredClone(entry.parameters)) }));
  }
  noteClamped(entries.map((one, index) => ({ tool: one.name, askedMs: one.timeoutMs, appliedMs: validated[index]!.timeoutMs })), limits);
  return Object.freeze(validated);
}

/**
 * Overlay Session- or Run-scoped dynamic tools onto a frozen base catalog without mutating the process-global
 * `ToolCatalog`. Rejects collisions with registered or disabled entries in `base` and enforces all catalog invariants.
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
    .map((one) => `${one.name}:${shapeOf(one)}`)
    .join("|");
  return Object.freeze({
    limits: base.limits,
    fingerprint: base.fingerprint.length === 0 ? extraFingerprint : `${base.fingerprint}|${extraFingerprint}`,
    list: () => [...all],
    get: (name: string) => overlay.get(name) ?? base.get(name),
    unavailable: (name: string) => (overlay.has(name) ? undefined : base.unavailable(name)),
  });
}

/**
 * 一次 Run 看目录的视野。目录只有一本，别的会话的包贡献的登记也在里面：
 *
 * - `visible`：这一跑看不看得见这个名字。看不见的当它不在，答不了这一跑的调用（同名的系统工具照常由系统登记答、
 *   过它自己的门）。不给就是全看得见。
 * - `pinned`：自己会话包里的登记**钉在绑包那一刻那一份**上——同一个包在别的会话里热重载过，目录里是新登记，
 *   而这条会话手里还是绑包时的执行器；钉住之后登记和执行器出自同一份声明。目录里已经没有、或者停用着的，不变回来。
 */
export interface FrozenToolView {
  readonly visible?: (name: string) => boolean;
  readonly pinned?: readonly ToolRegistration[];
}

export function scopeFrozenToolCatalog(base: FrozenToolCatalog, view: FrozenToolView): FrozenToolCatalog {
  const seen = (name: string): boolean => view.visible === undefined || view.visible(name);
  const held = new Map(
    (view.pinned ?? []).filter((one) => seen(one.name) && base.get(one.name) !== undefined).map((one) => [one.name, one] as const),
  );
  if (view.visible === undefined && held.size === 0) return base;
  const all = base.list().filter((one) => seen(one.name)).map((one) => held.get(one.name) ?? one);
  return Object.freeze({
    limits: base.limits,
    fingerprint: all.map((one) => `${one.name}:${shapeOf(one)}`).join("|"),
    list: () => [...all],
    get: (name: string) => (seen(name) ? held.get(name) ?? base.get(name) : undefined),
    unavailable: (name: string) => (seen(name) ? base.unavailable(name) : undefined),
  });
}

export function createToolCatalog(limits: ToolCatalogLimits = DEFAULT_TOOL_LIMITS): ToolCatalog {
  const held = new Map<string, ToolRegistration>();
  const disabled = new Set<string>();

  const stateOf = (name: string): ToolState => (disabled.has(name) ? "disabled" : "active");

  const callable = (): readonly ToolRegistration[] =>
    [...held.entries()]
      .filter(([name]) => stateOf(name) === "active")
      .map(([, entry]) => entry)
      .sort((a, b) => a.name.localeCompare(b.name));

  const check = (entry: ToolRegistration): ToolRegistration => validateToolEntry(entry, limits);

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
      if (next) {
        disabled.add(name);
      } else {
        disabled.delete(name);
      }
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
        dark.set(name, "it is registered but currently disabled");
      }
      const fingerprint = [...snapshot.values()]
        .map((one) => `${one.name}:${shapeOf(one)}`)
        .join("|");
      return Object.freeze({
        limits,
        fingerprint,
        list: () => [...snapshot.values()],
        get: (name: string) => snapshot.get(name),
        unavailable: (name: string) => dark.get(name),
      });
    },

    get(name: string): ToolRegistration | undefined {
      // 停用的**取不出来**：取得出来就等于还能调。
      return stateOf(name) === "active" ? held.get(name) : undefined;
    },
  };
}
