import { createPrologueError, mintRef, stableStringify, type ExactRef } from "../../kernel/core/index.js";
import type { PostureInput } from "../../effect-policy/core/index.js";

/**
 * Agent 的档案。
 *
 * **只有最新版。** 身份就是 `id`，没有版本号、没有草稿/发布两步：`create`
 * 之后立刻可用，同一个 `id` 再 `create` / `update` 就原地覆盖，保存即
 * 生效。防乱改归消费 App 权限层的「谁能修改」，不归这里。进行中的 Run
 * 握着开跑那一刻冻住的那一份（`freeze`），之后的覆盖只影响下一次。
 *
 * **没有 Character 也能跑。** 它提供的是默认包，不是必需品——一个必须
 * 先建人格才能干活的 SDK，等于把产品决定塞进了内核。
 */
export interface CharacterInput {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  /** 一小段直接写在档案里的人设说明，和 `role` 一起进这一轮的提示。 */
  readonly persona?: string;
  /** 长指令放资源引用，不整段进档案。 */
  readonly instructionsRef?: ExactRef<"resource">;
  /** 偏好的模型。这一跑说不了那个协议时回落到这一跑本来的模型。 */
  readonly model?: { readonly protocol: string; readonly model: string };
  /** 偏好的绑定。**都只是偏好**：冻结时和这一跑的上限求交，开始输入还能再收紧。 */
  readonly tools?: readonly string[];
  readonly skills?: readonly ExactRef<"skill">[];
  readonly mcp?: readonly ExactRef<"mcp-connection">[];
  /** 偏好的执行剖面。**只能被收紧**：比这一跑宽的部分夹到上限。 */
  readonly posture?: PostureInput;
  /** 记忆偏好。不写时：这一跑装了记忆就读，不写（`write: false`）。 */
  readonly memoryPolicy?: { readonly recall: boolean; readonly write: boolean };
}

export interface Character {
  readonly ref: ExactRef<"character">;
  readonly input: CharacterInput;
}

/** 一次 Run 冻住的那份档案。**登记表之后怎么改都不影响它。** */
export interface FrozenCharacter {
  readonly ref: ExactRef<"character">;
  readonly name: string;
  /**
   * 这一份档案说自己是干什么的。**要进这一轮的提示**——不然「探索者」
   * 和「工人」的区别只剩工具名单，而档案上那句话是死字段。
   *
   * **默认执行者没有这一项**：它不是一份隐形档案，就是「这一次本来
   * 有什么」，凭空多一句自我介绍等于替 App 决定了人格。
   */
  readonly role: string | undefined;
  /** 档案里直接写的人设说明，跟在 `role` 后面进提示。 */
  readonly persona: string | undefined;
  readonly tools: readonly string[];
  readonly posture: PostureInput | undefined;
  /** 这一跑真能用的那几份绑定（偏好 ∩ 可用），按引用冻在这里。 */
  readonly skills: readonly ExactRef<"skill">[];
  readonly mcp: readonly ExactRef<"mcp-connection">[];
  readonly instructionsRef: ExactRef<"resource"> | undefined;
  readonly model: { readonly protocol: string; readonly model: string } | undefined;
}

/**
 * 绑定可用性要问的那几件事。**装配根接上**——这一册不认识那几本登记表。
 *
 * 每一个都回「这一份现在能不能用」。回 `false` 的那一份不冻进这次 Run
 * （偏好落空，不报错）；没接的那一类原样保留，用到时由它自己的主人说。
 */
export interface BindingChecks {
  skill?: (ref: ExactRef<"skill">) => boolean;
  mcp?: (ref: ExactRef<"mcp-connection">) => boolean;
  instructions?: (ref: ExactRef<"resource">) => boolean;
  model?: (input: { readonly protocol: string; readonly model: string }) => boolean;
}

export interface CharacterRegistry {
  /** 登记并立刻可用。**同一个 `id` 再登记就原地覆盖。** */
  create(input: CharacterInput): Character;
  /** 覆盖一份已登记的。没登记过就是 `CHARACTER_NOT_FOUND`（防手误另建一份）。 */
  update(input: CharacterInput): Character;
  unregister(ref: ExactRef<"character">): void;
  resolve(ref: ExactRef<"character">): Character;
  list(): readonly Character[];
  /**
   * 冻住一份档案给这一次 Run 用。
   *
   * **只能收紧，从不扩权。** 档案偏好和这一跑的上限求交：档案要
   * `run-command` 而这一跑没有，那就是没有；档案要 `workspace-write`
   * 而这一跑是 `read-only`，冻出来就是 `read-only`。落空的偏好不报错，
   * 也不会因此拿到上限之外的任何东西。
   */
  freeze(input: {
    readonly ref: ExactRef<"character">;
    /** Runtime / 父亲 / Host / 策略这一侧的天花板。 */
    readonly ceilingTools: readonly string[];
    /** 天花板沙箱档。**必填**——不给就没有可比的上限，那等于不设限。 */
    readonly ceilingSandbox: NonNullable<PostureInput["sandbox"]>;
    /** 绑定可用性。回 `false` 的那几份不冻进来。 */
    readonly checks?: BindingChecks;
  }): FrozenCharacter;
}

/**
 * 把模型给的那串字变成一个档案引用。
 *
 * **认不出来就是认不出来**，这里不抛：接管说不到人是
 * `HANDOFF_TARGET_UNAVAILABLE`，派子 Agent 点错角色是参数不对，两个
 * 场景的失败语义不同，各自抛自己的。这里只管格式：就是档案的 `id`。
 */
export function parseCharacterRef(text: string): ExactRef<"character"> | undefined {
  try {
    return mintRef("character", text.trim());
  } catch {
    return undefined;
  }
}

/** 沙箱档从松到紧。**数字大的更宽**。 */
const SANDBOX_WIDTH: Readonly<Record<string, number>> = {
  "read-only": 0,
  "workspace-write": 1,
  "danger-full-access": 2,
};

/**
 * 这份档案在这一跑的记忆上限。没写偏好时：这一跑装了记忆（App 给了
 * consumer 与当前场景，见 `hasMemoryScene`）就读，不写。写了就照写的来。
 *
 * 不绑档案的默认执行者同一条：装了记忆就读，不写（`freezeStart`，113-7 `A-04`）。
 */
export function memoryPolicyOf(
  input: CharacterInput,
  memoryAssembled: boolean,
): { readonly recall: boolean; readonly write: boolean } {
  return {
    recall: input.memoryPolicy?.recall ?? memoryAssembled,
    write: input.memoryPolicy?.write ?? false,
  };
}

/** 这一跑算不算「装了记忆」：App 给了 consumer 与当前场景。两处装配共用这一条。 */
export function hasMemoryScene(memory: { readonly consumer?: string; readonly currentScene?: string } | undefined): boolean {
  return memory?.consumer !== undefined && memory.currentScene !== undefined;
}

/** 内置目录。**App 可以整份关掉**——不强制产品人格。 */
export const BUILT_IN_CHARACTERS: readonly CharacterInput[] = Object.freeze([
  {
    id: "default",
    name: "Default",
    role: "Does what it is asked, with the tools this run already allows.",
  },
  {
    id: "worker",
    name: "Worker",
    role: "Carries out one bounded step and reports back.",
    posture: { sandbox: "workspace-write" },
  },
  {
    id: "explorer",
    name: "Explorer",
    role: "Reads and searches, never writes.",
    tools: ["list", "search", "read"],
    posture: { sandbox: "read-only" },
  },
]);

/** 偏好 ∩ 可用：没接检查的那一类原样保留，接了的只留回 `true` 的。 */
function usableOnes<T>(wanted: readonly T[] | undefined, usable: ((one: T) => boolean) | undefined): readonly T[] {
  const ones = wanted ?? [];
  return Object.freeze(usable === undefined ? [...ones] : ones.filter((one) => usable(one)));
}

// A hand-off may await a context pack. An id alone cannot tell whether the
// registration whose bindings were frozen is still the one being offered.
const registrations = new WeakMap<CharacterRegistry, {
  readonly entries: Map<string, Character>;
  readonly bound: Set<string>;
}>();

/** A bound role never borrows an App profile, even when their definitions coincide. */
export function bindCharacter(registry: CharacterRegistry, input: CharacterInput) {
  const state = registrations.get(registry)!;
  const existing = state.entries.get(input.id);
  if (existing !== undefined || state.bound.has(input.id)) {
    if (!existing || !state.bound.has(input.id) || stableStringify(existing.input) !== stableStringify(input)) return undefined;
    return { ref: { ...existing.ref }, created: false };
  }
  const { ref } = registry.create(input);
  state.bound.add(ref.id);
  return { ref, created: true };
}

/** Last owner releases a registration or its revoked identity. */
export function releaseBoundCharacter(registry: CharacterRegistry, ref: ExactRef<"character">): void {
  const state = registrations.get(registry)!;
  if (state.bound.delete(ref.id)) state.entries.delete(ref.id);
}

export function characterRegistration(registry: CharacterRegistry, ref: ExactRef<"character">): () => boolean {
  const entries = registrations.get(registry)?.entries;
  const held = entries?.get(ref.id);
  return () => held !== undefined && entries?.get(ref.id) === held;
}

/** Apply live ceilings to the one profile held for this admission, even if the App replaced it while awaiting I/O. */
export function freezeCharacter(entry: Character, input: Omit<Parameters<CharacterRegistry["freeze"]>[0], "ref">): FrozenCharacter {
  const profile = entry.input;
  const ceiling = new Set(input.ceilingTools);
  const checks = input.checks ?? {};

  // 沙箱：比上限宽就夹到上限。**档案打不开网络，也扩不大磁盘根。**
  let posture: PostureInput | undefined;
  if (profile.posture !== undefined) {
    const wantedSandbox = profile.posture.sandbox;
    const ceilingWidth = Object.hasOwn(SANDBOX_WIDTH, input.ceilingSandbox)
      ? SANDBOX_WIDTH[input.ceilingSandbox]!
      : 0;
    const clampedSandbox = wantedSandbox === undefined
      ? undefined
      : !Object.hasOwn(SANDBOX_WIDTH, wantedSandbox)
        ? "read-only"
        : (SANDBOX_WIDTH[wantedSandbox]! > ceilingWidth
          ? input.ceilingSandbox
          : wantedSandbox);
    const clampedNetwork = profile.posture.network === false ? false : undefined;
    if (clampedSandbox !== undefined || clampedNetwork !== undefined) {
      posture = Object.freeze({
        ...(clampedSandbox === undefined ? {} : { sandbox: clampedSandbox }),
        ...(clampedNetwork === undefined ? {} : { network: clampedNetwork }),
      });
    }
  }

  const instructions = usableOnes(
    profile.instructionsRef === undefined ? undefined : [profile.instructionsRef],
    checks.instructions,
  )[0];
  const model = usableOnes(profile.model === undefined ? undefined : [profile.model], checks.model)[0];

  return {
    ref: entry.ref,
    name: profile.name,
    role: profile.role,
    persona: profile.persona,
    // 没声明工具就是「用这一次本来有的」；声明了就只留上限里有的——根本不存在的名字
    // （已退役、换包前存下的）自然也不在上限里，一并滤掉，不让整份档案用不了。
    tools: Object.freeze(profile.tools === undefined ? [...input.ceilingTools] : profile.tools.filter((name) => ceiling.has(name))),
    posture,
    skills: usableOnes(profile.skills, checks.skill),
    mcp: usableOnes(profile.mcp, checks.mcp),
    instructionsRef: instructions === undefined ? undefined : { ...instructions },
    model: model === undefined ? undefined : Object.freeze({ ...model }),
  };
}

export function createCharacterRegistry(
  options: { readonly includeBuiltIns?: boolean } = {},
): CharacterRegistry {
  const entries = new Map<string, Character>();
  const bound = new Set<string>();

  const entryOf = (ref: ExactRef<"character">): Character => {
    const held = entries.get(ref.id);
    if (held === undefined) {
      throw createPrologueError("CHARACTER_NOT_FOUND", `Character "${ref.id}" is not registered.`);
    }
    return held;
  };

  const store = (input: CharacterInput): Character => {
    const copy = structuredClone(input);
    if (bound.has(copy.id)) {
      throw createPrologueError("RUNTIME_OPTIONS_INVALID", "This role is held by a session. Update its preset or use another character id.");
    }
    const character: Character = { ref: mintRef("character", copy.id), input: copy };
    entries.set(copy.id, character);
    return structuredClone(character);
  };

  const registry: CharacterRegistry = {
    create(input): Character {
      return store(input);
    },

    update(input): Character {
      entryOf(mintRef("character", input.id));
      return store(input);
    },

    unregister(ref): void {
      // 注销只影响之后的解析。**运行中的 Run 握着冻住的那一份**，
      // 它不在这张表里，所以不会被换掉。
      entries.delete(ref.id);
    },

    resolve(ref): Character {
      return structuredClone(entryOf(ref));
    },

    list(): readonly Character[] {
      return [...entries.values()].map((one) => structuredClone(one));
    },

    freeze(input): FrozenCharacter {
      return freezeCharacter(entryOf(input.ref), input);
    },
  };

  if (options.includeBuiltIns === true) {
    for (const input of BUILT_IN_CHARACTERS) {
      registry.create(input);
    }
  }
  registrations.set(registry, { entries, bound });
  return registry;
}

/** 「没绑档案」那一份的引用。**它不是一份档案**，是这一次本来有什么。 */
const DEFAULT_EXECUTOR_ID = "default-executor";

/**
 * 这一份是不是「没绑档案」那一份。
 *
 * 判据的主人是这里。装配根要答「这一笔是谁要的」时得分清有没有人——
 * **在那边比字符串**的话，这个名字改一次就有两处要跟着改。
 */
export function isDefaultExecutor(one: FrozenCharacter): boolean {
  return one.ref.id === DEFAULT_EXECUTOR_ID;
}

/**
 * 没有 Character 时的默认执行者。
 *
 * **这不是一份隐形的档案**——它就是「这一次本来有什么」。所以它拿不到
 * 任何额外的东西。
 */
export function defaultExecutor(input: {
  readonly ceilingTools: readonly string[];
}): FrozenCharacter {
  return {
    ref: mintRef("character", DEFAULT_EXECUTOR_ID),
    name: "default",
    // **没有自我介绍。** 不绑档案时提示里这一段一个字都没有。
    role: undefined,
    persona: undefined,
    tools: [...input.ceilingTools],
    posture: undefined,
    // **一样绑定都没有**：它就是「这一次本来有什么」，不是一份隐形档案。
    skills: Object.freeze([]),
    mcp: Object.freeze([]),
    instructionsRef: undefined,
    model: undefined,
  };
}
