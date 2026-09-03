import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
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
  readonly tools: readonly string[];
  readonly posture: PostureInput | undefined;
  readonly memoryPolicy: { readonly recall: boolean; readonly write: boolean };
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
    /** 天花板沙箱档。**必填**——不给就没有可比的上限，那等于不设限。 */
    readonly ceilingSandbox: NonNullable<PostureInput["sandbox"]>;
  }): FrozenCharacter;
}

function keyOf(id: string, version: number): string {
  return `${id}@${version}`;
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
      const key = keyOf(input.id, input.version);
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
      const entry = entryOf(mintRef("character", keyOf(input.id, input.version)));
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
      const wanted = entry.input.tools;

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

      return {
        ref: entry.ref,
        name: entry.input.name,
        // 没声明工具就是「用这一次本来有的」，而不是「全都要」。
        tools: wanted === undefined ? [...input.ceilingTools] : wanted.filter((name) => ceiling.has(name)),
        posture: entry.input.posture,
        // **记忆默认不读不写。** 悄悄记是这一块点名要挡的事。
        memoryPolicy: entry.input.memoryPolicy ?? { recall: false, write: false },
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
export function defaultExecutor(input: {
  readonly ceilingTools: readonly string[];
}): FrozenCharacter {
  return {
    ref: mintRef("character", "default-executor"),
    name: "default",
    tools: [...input.ceilingTools],
    posture: undefined,
    memoryPolicy: { recall: false, write: false },
  };
}
