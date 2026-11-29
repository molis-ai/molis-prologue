import { createPrologueError, mintRef, versionedKey, type ExactRef } from "../../kernel/core/index.js";
import type { PostureInput } from "../../effect-policy/core/index.js";

/**
 * Agent 的可版本化档案。
 *
 * **没有 Character 也能跑。** 它提供的是默认包，不是必需品——一个必须
 * 先建人格才能干活的 SDK，等于把产品决定塞进了内核。
 */
export interface CharacterInput {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly role: string;
  /** 长指令放资源引用，不整段进档案。 */
  readonly instructionsRef?: ExactRef<"resource">;
  /** 默认模型。**必须是该模型真正支持的**，不支持则发出前失败。 */
  readonly model?: { readonly protocol: string; readonly model: string };
  /** 默认绑定。**都只是默认，开始输入还能再收紧。** */
  readonly tools?: readonly string[];
  readonly skills?: readonly ExactRef<"skill">[];
  readonly mcp?: readonly ExactRef<"mcp-connection">[];
  /** 默认执行剖面。**只能被收紧。** */
  readonly posture?: PostureInput;
  readonly memoryPolicy?: { readonly recall: boolean; readonly write: boolean };
}

export type CharacterState = "draft" | "published";

export interface Character {
  readonly ref: ExactRef<"character">;
  readonly input: CharacterInput;
  readonly state: CharacterState;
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
  readonly tools: readonly string[];
  readonly posture: PostureInput | undefined;
  readonly memoryPolicy: { readonly recall: boolean; readonly write: boolean };
  /**
   * 预检过的那几份绑定，**按精确引用冻在这里**。
   *
   * 冻的是引用而不是内容：内容会变，而这一次要的是「当初核过的那
   * 一份」。登记表之后怎么改都不影响它。
   */
  readonly skills: readonly ExactRef<"skill">[];
  readonly mcp: readonly ExactRef<"mcp-connection">[];
  readonly instructionsRef: ExactRef<"resource"> | undefined;
  readonly model: { readonly protocol: string; readonly model: string } | undefined;
}

/**
 * 绑定预检要问的那几件事。**装配根接上**——这一册不认识那几本登记表。
 *
 * 每一个都回「这一份现在能不能用」。**不给就是不检查**：一个没接
 * 检查的装配根不该因此拿到一份「检查过了」的假回执，所以没接的那
 * 一类会在 `freeze` 里当场说出来。
 */
export interface BindingChecks {
  skill?: (ref: ExactRef<"skill">) => boolean;
  mcp?: (ref: ExactRef<"mcp-connection">) => boolean;
  instructions?: (ref: ExactRef<"resource">) => boolean;
  model?: (input: { readonly protocol: string; readonly model: string }) => boolean;
}

export interface CharacterRegistry {
  create(input: CharacterInput): Character;
  publish(ref: ExactRef<"character">): Character;
  update(input: CharacterInput): Character;
  unregister(ref: ExactRef<"character">): void;
  resolve(ref: ExactRef<"character">): Character;
  list(): readonly Character[];
  /**
   * 冻住一份档案给这一次 Run 用。
   *
   * **只能收紧。** 档案说要 `run-command`，而这台 Host 上没有或策略不许，
   * 那就是没有；档案说要 `danger-full-access`，而 Runtime 是
   * `workspace-write`，那是扩权尝试，直接失败——不是「尽力给一部分」。
   */
  freeze(input: {
    readonly ref: ExactRef<"character">;
    /** Runtime / 父亲 / Host / 策略这一侧的天花板。 */
    readonly ceilingTools: readonly string[];
    /**
     * 这台 Runtime 上存在的工具名（系统闭集、目录、动态工具）。档案点的名字**根本不存在**的先滤掉、不算扩权——
     * 已退役或改名的工具留在旧档案里不该让整份档案用不了。存在却超出天花板的仍按扩权拒。不给就不滤。
     */
    readonly knownTools?: readonly string[];
    /** 天花板沙箱档。**必填**——不给就没有可比的上限，那等于不设限。 */
    readonly ceilingSandbox: NonNullable<PostureInput["sandbox"]>;
    /**
     * 绑定预检。
     *
     * **一次核完，全部可用才冻进这次 Run。** 缺了、过期、停用则整次
     * 拒绝——不是「先跑起来，用到那一件的时候再说」：那时候前面几步
     * 的副作用已经发生了，而人当初点头点的是这一整份档案。
     */
    readonly checks?: BindingChecks;
  }): FrozenCharacter;
}

/**
 * 把模型给的那串字变成一个档案引用。
 *
 * **认不出来就是认不出来**，这里不抛：接管说不到人是
 * `HANDOFF_TARGET_UNAVAILABLE`，派子 Agent 点错角色是参数不对，两个
 * 场景的失败语义不同，各自抛自己的。这里只管格式。
 *
 * 必须精确到版本。**没有「按名字取最新」**——那会让同一句话在档案改
 * 版之后悄悄换一份人格，而人当初点头点的是那一版。
 */
export function parseCharacterRef(text: string): ExactRef<"character"> | undefined {
  const at = text.lastIndexOf("@");
  if (at <= 0 || at === text.length - 1) {
    return undefined;
  }
  const version = Number(text.slice(at + 1));
  if (!Number.isInteger(version) || version < 1) {
    return undefined;
  }
  return mintRef("character", versionedKey(text.slice(0, at), version));
}

/** 沙箱档从松到紧。**数字大的更宽**。 */
const SANDBOX_WIDTH: Readonly<Record<string, number>> = {
  "read-only": 0,
  "workspace-write": 1,
  "danger-full-access": 2,
};

/** 内置目录。**App 可以整份关掉**——不强制产品人格。 */
export const BUILT_IN_CHARACTERS: readonly CharacterInput[] = Object.freeze([
  {
    id: "default",
    version: 1,
    name: "Default",
    role: "Does what it is asked, with the tools this run already allows.",
  },
  {
    id: "worker",
    version: 1,
    name: "Worker",
    role: "Carries out one bounded step and reports back.",
    posture: { sandbox: "workspace-write" },
  },
  {
    id: "explorer",
    version: 1,
    name: "Explorer",
    role: "Reads and searches, never writes.",
    tools: ["list", "search", "read"],
    posture: { sandbox: "read-only" },
  },
]);

export function createCharacterRegistry(
  options: { readonly includeBuiltIns?: boolean } = {},
): CharacterRegistry {
  const entries = new Map<string, { input: CharacterInput; ref: ExactRef<"character">; state: CharacterState }>();

  const view = (entry: { input: CharacterInput; ref: ExactRef<"character">; state: CharacterState }): Character => ({
    ref: entry.ref,
    input: entry.input,
    state: entry.state,
  });

  const entryOf = (ref: ExactRef<"character">) => {
    const held = entries.get(ref.id);
    if (held === undefined) {
      throw createPrologueError("CHARACTER_NOT_FOUND", "That character version is not registered.");
    }
    return held;
  };

  const registry: CharacterRegistry = {
    create(input): Character {
      if (!Number.isInteger(input.version) || input.version < 1) {
        throw createPrologueError("CHARACTER_NOT_FOUND", "A character version must be a positive integer.");
      }
      const key = versionedKey(input.id, input.version);
      if (entries.has(key)) {
        throw createPrologueError(
          "CHARACTER_NOT_FOUND",
          `Character "${key}" already exists; publish a new version.`,
        );
      }
      const entry = { input, ref: mintRef("character", key), state: "draft" as CharacterState };
      entries.set(key, entry);
      return view(entry);
    },

    publish(ref): Character {
      const entry = entryOf(ref);
      entry.state = "published";
      return view(entry);
    },

    update(input): Character {
      const entry = entryOf(mintRef("character", versionedKey(input.id, input.version)));
      entry.input = input;
      return view(entry);
    },

    unregister(ref): void {
      // 注销只影响之后的解析。**运行中的 Run 握着冻住的那一份**，
      // 它不在这张表里，所以不会被换掉。
      entries.delete(ref.id);
    },

    resolve(ref): Character {
      return view(entryOf(ref));
    },

    list(): readonly Character[] {
      return [...entries.values()].map(view);
    },

    freeze(input): FrozenCharacter {
      const entry = entryOf(input.ref);
      if (entry.state !== "published") {
        throw createPrologueError(
          "CHARACTER_NOT_FOUND",
          `Character "${entry.ref.id}" is a draft; only a published version can be used.`,
        );
      }
      const ceiling = new Set(input.ceilingTools);
      const wanted = entry.input.tools?.filter((name) => input.knownTools?.includes(name) ?? true);

      // 档案要的比天花板宽，就是**扩权尝试**。不是「尽力给一部分」——
      // 一个说「我要跑命令」的档案，在拿不到跑命令的情况下继续跑，
      // 会以为自己能做它做不到的事。
      if (wanted !== undefined) {
        const denied = wanted.filter((name) => !ceiling.has(name));
        if (denied.length > 0) {
          throw createPrologueError(
            "CHARACTER_ESCALATION",
            `Character "${entry.input.name}" asks for tools this run cannot grant: ${denied.join(", ")}. ` +
              "A character supplies defaults; it can only be narrowed.",
          );
        }
      }

      const wantedSandbox = entry.input.posture?.sandbox;
      if (
        wantedSandbox !== undefined &&
        (SANDBOX_WIDTH[wantedSandbox] ?? 0) > (SANDBOX_WIDTH[input.ceilingSandbox] ?? 0)
      ) {
        // **不能靠档案打开网络或扩大磁盘根。**
        throw createPrologueError(
          "CHARACTER_ESCALATION",
          `Character "${entry.input.name}" asks for the "${wantedSandbox}" sandbox but this runtime is ` +
            `"${input.ceilingSandbox}"; a character cannot widen it.`,
        );
      }

      /*
       * **绑定一次核完。**
       *
       * 一次说全所有不可用的：人要决定「这份档案还能不能用」，得看见
       * 它一共缺几件，而不是补一件再撞一件。
       */
      const unusable: string[] = [];
      const checks = input.checks ?? {};
      const check = <T,>(
        kind: string,
        wantedOnes: readonly T[] | undefined,
        ask: ((one: T) => boolean) | undefined,
        name: (one: T) => string,
      ): void => {
        if (wantedOnes === undefined || wantedOnes.length === 0) {
          return;
        }
        if (ask === undefined) {
          /*
           * **没接检查的那一类，当场说出来。**
           *
           * 放过去的话，一份绑了三个 Skill 的档案会以「预检通过」的
           * 身份冻进这次 Run，而没有任何人问过那三个还在不在。
           */
          unusable.push(`${kind} (nothing on this runtime can check them)`);
          return;
        }
        for (const one of wantedOnes) {
          if (!ask(one)) {
            unusable.push(`${kind} "${name(one)}"`);
          }
        }
      };
      check("skill", entry.input.skills, checks.skill, (one) => one.id);
      check("mcp connection", entry.input.mcp, checks.mcp, (one) => one.id);
      check(
        "instructions",
        entry.input.instructionsRef === undefined ? undefined : [entry.input.instructionsRef],
        checks.instructions,
        (one) => one.id,
      );
      check(
        "model",
        entry.input.model === undefined ? undefined : [entry.input.model],
        checks.model,
        (one) => `${one.protocol}/${one.model}`,
      );
      if (unusable.length > 0) {
        throw createPrologueError(
          "CHARACTER_BINDING_UNAVAILABLE",
          `Character "${entry.input.name}" binds ${unusable.join(", ")}, which this run cannot use; nothing was frozen.`,
        );
      }

      return {
        ref: entry.ref,
        name: entry.input.name,
        role: entry.input.role,
        // 没声明工具就是「用这一次本来有的」，而不是「全都要」。
        tools: wanted === undefined ? [...input.ceilingTools] : wanted.filter((name) => ceiling.has(name)),
        posture: entry.input.posture,
        // **记忆默认不读不写。** 悄悄记是这一块点名要挡的事。
        memoryPolicy: entry.input.memoryPolicy ?? { recall: false, write: false },
        // **核过的那几份按精确引用冻在这儿。**
        skills: Object.freeze([...(entry.input.skills ?? [])]),
        mcp: Object.freeze([...(entry.input.mcp ?? [])]),
        instructionsRef: entry.input.instructionsRef,
        model: entry.input.model,
      };
    },
  };

  if (options.includeBuiltIns === true) {
    for (const input of BUILT_IN_CHARACTERS) {
      registry.publish(registry.create(input).ref);
    }
  }
  return registry;
}

/**
 * 没有 Character 时的默认执行者。
 *
 * **这不是一份隐形的档案**——它就是「这一次本来有什么」。所以它拿不到
 * 任何额外的东西，也不带记忆策略。
 */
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

export function defaultExecutor(input: {
  readonly ceilingTools: readonly string[];
}): FrozenCharacter {
  return {
    ref: mintRef("character", DEFAULT_EXECUTOR_ID),
    name: "default",
    // **没有自我介绍。** 不绑档案时提示里这一段一个字都没有。
    role: undefined,
    tools: [...input.ceilingTools],
    posture: undefined,
    memoryPolicy: { recall: false, write: false },
    // **一样绑定都没有**：它就是「这一次本来有什么」，不是一份隐形档案。
    skills: Object.freeze([]),
    mcp: Object.freeze([]),
    instructionsRef: undefined,
    model: undefined,
  };
}
