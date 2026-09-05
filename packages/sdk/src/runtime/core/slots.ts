import { createPrologueError } from "../../kernel/core/index.js";
import { HARD_BOUNDARIES } from "./preset.js";

/**
 * 可替换槽的闭集。
 *
 * **闭集是有意的。** 自由字符串只能表达「有」，说不清「装了但关着」和
 * 「压根没这个实现」——而这两件事对 App 的意思完全不同：一个该去打开，
 * 一个该去装。
 *
 * 现役预设只有四个布尔域（model / typedFunction / agent / workspace），
 * 它回答的是「这个域能不能用」，不是「这一槽由谁实现、是哪个版本」。
 * 这一份回答后者。
 */
export const SLOT_NAMES = [
  "model-protocol",
  "host",
  "agent-loop",
  "context-pack",
  "context-compaction",
  "tool-executor",
  "collaboration",
  "guardrail",
  "hook-transport",
  /** 文档解析器。**没装就明确不可用**，解析次数为零。 */
  "document-parser",
] as const;

export type SlotName = (typeof SLOT_NAMES)[number];

/**
 * App **声明不了**的槽。
 *
 * `host` 在这里：Host 是 `createRuntime({ host })` 传进来的，装配根照
 * 它填这一槽的回执。再给一个 `slots.host` 就多了一个「配了没反应」的
 * 开关——App 写下 `disabled: true`，回执照实报「已关闭」，而每一次读盘、
 * 每一次出网仍然走那个 Host。**换 Host 是真事**（见 §3.7 第二层），
 * 只是换法在构造参数上，不在这里。
 *
 * 它仍留在闭集里：这份回执要说清「现在到底装了什么」，少一行就少一
 * 样事实。只是这一行由装配根填，不由 App 填。
 */
export const ASSEMBLED_ONLY_SLOTS = ["host"] as const;

export type AssembledOnlySlot = (typeof ASSEMBLED_ONLY_SLOTS)[number];

/**
 * App 传进来的那一份槽声明合不合法。
 *
 * **当场失败**，而不是先建出一个回执会撒谎的 Runtime。
 */
export function assertAppMaySetSlots(declared: Partial<Record<string, SlotDescriptor>> | undefined): void {
  for (const name of Object.keys(declared ?? {})) {
    if ((ASSEMBLED_ONLY_SLOTS as readonly string[]).includes(name)) {
      throw createPrologueError(
        "RUNTIME_OPTIONS_INVALID",
        `"${name}" is filled in by assembly, not declared by the app; pass it to createRuntime instead.`,
      );
    }
  }
}

/**
 * 一槽的状态。
 *
 * - `ready`：有实现，而且它要的 Host 能力都在。
 * - `disabled`：有实现，但 App 明确关掉了。
 * - `unavailable`：没有实现，或者它要的 Host 能力不在。
 *
 * `disabled` 和 `unavailable` 都要让**用到它的入口失败**——见
 * `assertSlotReady`。只报状态不拦调用的话，`disabled` 就是一句谎话。
 */
export type SlotState = "ready" | "disabled" | "unavailable";

export interface SlotDescriptor {
  /** 谁来实现这一槽。不给就是没装。 */
  readonly implementation?: string;
  /** 实现的精确版本。**没有版本就说不清「这次冻的是哪一个」。** */
  readonly version?: string;
  /** App 明确关掉这一槽。和「没装」是两回事。 */
  readonly disabled?: boolean;
  /** 它要 Host 的哪些能力。缺一样就 `unavailable`。 */
  readonly requires?: readonly string[];
  /**
   * 这一槽的**真实现**。
   *
   * 这一层刻意不认识它的类型：几个槽的窄口住在**依赖 runtime 的**模块
   * 里（`tool` 的执行器、`model` 的协议线），从这里 import 回去会成环。
   * 装配根那边有一张按槽名定型的表，传错槽在编译期就红。
   *
   * 只给名字不给实现，就只是一份**声明**——状态照实报，但换不掉任何
   * 执行逻辑。那是这套东西之前的样子。
   */
  readonly impl?: unknown;
  /**
   * 声明的回退。**只有回退自己也 ready 才顶得上，而且只顶一次**——
   * 回退的回退是一条没人验得动的链。
   */
  readonly fallback?: SlotDescriptor;
}

export interface ResolvedSlot {
  readonly state: SlotState;
  readonly implementation: string | undefined;
  readonly version: string | undefined;
  /** 不是 `ready` 时，一句能读懂的原因。 */
  readonly why: string | undefined;
  /** 这一槽用的是不是声明的回退。 */
  readonly usedFallback: boolean;
}

export interface AssemblyReceipt {
  readonly slots: Readonly<Record<SlotName, ResolvedSlot>>;
  /**
   * 这一次解析的指纹。**同样的输入解出同样的指纹**——Run 冻的是它，
   * 事后要证明「当时装的是这一套」也靠它。
   */
  readonly fingerprint: string;
}

/** 稳定指纹。同一份解析结果算出同一个值，和字段顺序无关。 */
function fingerprintOf(slots: Record<string, ResolvedSlot>): string {
  const parts = SLOT_NAMES.map((name) => {
    const one = slots[name] as ResolvedSlot;
    return `${name}:${one.state}:${one.implementation ?? "-"}@${one.version ?? "-"}`;
  });
  const text = parts.join("|");
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function resolveOne(
  descriptor: SlotDescriptor | undefined,
  capabilities: ReadonlySet<string>,
  depth: number,
): ResolvedSlot {
  if (descriptor === undefined) {
    return {
      state: "unavailable",
      implementation: undefined,
      version: undefined,
      why: "No implementation was assembled for this slot.",
      usedFallback: false,
    };
  }
  if (descriptor.disabled === true) {
    // 「关着」和「没装」分开报：一个该去打开，一个该去装。
    return {
      state: "disabled",
      implementation: descriptor.implementation,
      version: descriptor.version,
      why: "This slot was turned off by the app.",
      usedFallback: false,
    };
  }
  if (descriptor.implementation === undefined) {
    return {
      state: "unavailable",
      implementation: undefined,
      version: undefined,
      why: "No implementation was assembled for this slot.",
      usedFallback: false,
    };
  }
  const missing = (descriptor.requires ?? []).filter((one) => !capabilities.has(one));
  if (missing.length > 0) {
    // 能力不在就用回退——**但回退自己也得 ready，而且只顶一次**。
    if (descriptor.fallback !== undefined && depth === 0) {
      const fallback = resolveOne(descriptor.fallback, capabilities, depth + 1);
      if (fallback.state === "ready") {
        return { ...fallback, usedFallback: true };
      }
    }
    return {
      state: "unavailable",
      implementation: descriptor.implementation,
      version: descriptor.version,
      why: `This slot needs Host capabilities that are not present: ${missing.join(", ")}.`,
      usedFallback: false,
    };
  }
  return {
    state: "ready",
    implementation: descriptor.implementation,
    version: descriptor.version,
    why: undefined,
    usedFallback: false,
  };
}

/**
 * 按槽汇总描述符，和 Host 能力求交，写出回执并冻住。
 *
 * **硬边界不能当槽名换掉**：副作用链、等人、Host 强制、单一写主人、
 * 系统工具原子是笼子本身，不是笼子里的摆设。
 */
export function resolveSlots(input: {
  readonly declared: Partial<Record<string, SlotDescriptor>>;
  readonly capabilities: readonly string[];
}): AssemblyReceipt {
  for (const name of Object.keys(input.declared)) {
    if ((HARD_BOUNDARIES as readonly string[]).includes(name)) {
      throw createPrologueError(
        "RUNTIME_OPTIONS_INVALID",
        `"${name}" is a hard boundary, not a slot; it cannot be replaced or turned off.`,
      );
    }
    if (!(SLOT_NAMES as readonly string[]).includes(name)) {
      throw createPrologueError(
        "RUNTIME_OPTIONS_INVALID",
        `"${name}" is not a known slot.`,
      );
    }
  }
  const capabilities = new Set(input.capabilities);
  const slots = {} as Record<SlotName, ResolvedSlot>;
  for (const name of SLOT_NAMES) {
    slots[name] = resolveOne(input.declared[name], capabilities, 0);
  }
  return Object.freeze({
    slots: Object.freeze(slots),
    fingerprint: fingerprintOf(slots),
  });
}

/**
 * 这一槽**真正该用**的那份实现。
 *
 * 两件事只有从这里拿才对得上：
 *
 *   · **不 ready 就是没有。** `disabled` 和 `unavailable` 都返回
 *     `undefined`——直接去读 `declared[name].impl` 的话，App 明确关掉
 *     的那一槽照样在跑，而回执还照实报着「已关闭」。「配了没反应」
 *     比不给这个选项更糟，因为人以为自己已经关了。
 *
 *   · **顶上来的是回退那一份。** 一槽退到 fallback 时，回执报的是
 *     回退的名字和版本；这时还去读主实现的 `impl`，就成了「挂着
 *     回退的牌子跑主实现」——事后按回执追根本追不到真正跑的那段。
 */
export function slotImpl<T>(
  receipt: AssemblyReceipt,
  declared: Partial<Record<string, SlotDescriptor>> | undefined,
  name: SlotName,
): T | undefined {
  const resolved = receipt.slots[name];
  if (resolved.state !== "ready") {
    return undefined;
  }
  const descriptor = declared?.[name];
  // 只顶一次，所以顶上来的必然是 `descriptor.fallback` 那一份。
  return (resolved.usedFallback ? descriptor?.fallback?.impl : descriptor?.impl) as T | undefined;
}

/**
 * 用这一槽之前核一下它在不在。
 *
 * **不核的话，`disabled` 就是一句谎话**：App 明确把一槽关掉、回执也
 * 照实报了 `disabled`，然后那段逻辑照跑——「配了没反应」比不给这个
 * 选项更糟，因为人以为自己已经关了。
 *
 * `unavailable` 同理：没有实现就该在入口失败，不是「先跑起来，用到
 * 那一段再说」。
 */
export function assertSlotReady(receipt: AssemblyReceipt, slot: SlotName, what: string): void {
  const resolved = receipt.slots[slot];
  if (resolved.state === "ready") {
    return;
  }
  throw createPrologueError(
    "RUNTIME_MODULE_UNAVAILABLE",
    `${what} needs the "${slot}" slot, which is ${resolved.state}` +
      `${resolved.why === undefined ? "" : `: ${resolved.why}`}.`,
  );
}
