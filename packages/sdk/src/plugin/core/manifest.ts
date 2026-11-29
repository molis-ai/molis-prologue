import { createPrologueError, isPackageId, isSemanticVersion } from "../../kernel/core/index.js";
import { SYSTEM_TOOL_NAMES } from "../../tool/core/index.js";
import { assertScope, type SurfaceKind } from "../../effect-policy/core/index.js";

/**
 * 一包声明。**没有独立执行权。**
 *
 * 不拥有：安装流水线、各域真正登记、商店。
 *
 * 装上一个插件等于**扩展信任边界**，所以这一册最要紧的两件事是：
 * 「它到底会拿到什么」查得出来，以及「它关不掉硬边界」。净室笔记里
 * 「不学包有独立执行核」说的就是前一半——包只声明，登记归各自主人，
 * 调用仍走同一本目录同一道门。
 *
 * **函数不进清单。** 清单是数据，能落盘、能给人看、能算并集；可执行的
 * 那一半在挂载时当场提供，重启后必须再提供一次——把函数对象存下来
 * 就等于承诺了「重启后它还在」，而那是假的。
 */

/** 一个 Skill 贡献。**只是声明**，真正登记归 `skill/`。 */
export interface SkillContribution {
  readonly name: string;
  /** 它要用哪几样工具。**必须落在这包声明的权限里。** */
  readonly tools?: readonly string[];
}

/** 一个钩子贡献。事件名由 `hooks/` 拥有，这里只当字符串带着。 */
export interface HookContribution {
  readonly name: string;
  readonly event: string;
}

/**
 * 一个工具贡献。
 *
 * **执行器要一起声明。** 只写一个「工具引用」的话，引用指向的执行器
 * 没人提供，贡献就落不了地——而清单上它看起来是装好了的。包自己仍然
 * 不执行：它声明，执行器由插件缝在挂载时提供。
 */
export interface ToolContribution {
  readonly name: string;
  /** 执行器来自哪个插件缝。**挂载时按这个名字要一份实现。** */
  readonly executor: string;
  /** 它要出网到哪几个 origin。**必须落在这包声明的权限里。** */
  readonly network?: readonly string[];
}

/** 一个 MCP 服务器引用。 */
export interface McpContribution {
  readonly name: string;
  /** 出网到哪。 */
  readonly origin: string;
}

/** 这包装上之后会拿到什么。**安装时就要说得出来。** */
export interface PluginPermissions {
  /** 会用到的工具名。 */
  readonly tools: readonly string[];
  /** 会出网到哪几个 origin。**精确到 origin**，不是一截前缀。 */
  readonly network: readonly string[];
  /** 会碰哪几段路径。**按段**，和策略那一侧同一个粒度。 */
  readonly paths: readonly (readonly string[])[];
  /**
   * 会看、会点哪几台界面。**按 origin / 应用身份**，和策略那一侧
   * `{ what: "surface", scope }` 同一个值。
   *
   * **可选，不给就是这包一台界面都不碰。** 上面三样是必填的，这一样
   * 不是——它是后加的，而把它改成必填会让每一份已有清单在校验那一刻
   * 变成不合法，那不是「这些包权限变大了」，只是名单多了一栏。缺省是
   * 最窄的那一档，所以不给也不会放宽任何东西。
   *
   * 有它的理由和 `network` 一样：这一份是**安装那一刻摆到人面前的东
   * 西**。一个会驱动密码管理器窗口的包，不该只在装完之后才看得出来。
   */
  readonly surfaces?: readonly { readonly surface: SurfaceKind; readonly scope: string }[];
}

/**
 * 这包想往策略里加的规则。
 *
 * **只能加严。** 想把一条硬拒绝变成放行的，校验直接失败——那不是
 * 「这个插件权限大」，那是这个插件想把地板拆了。
 */
export interface PolicyContribution {
  readonly effect: "deny" | "ask";
  /** 地板：拒绝谁也盖不过，询问人记住的批准免不掉。 */
  readonly floor?: true;
  readonly why: string;
}

export interface PluginManifest {
  readonly id: string;
  readonly version: string;
  readonly skills?: readonly SkillContribution[];
  readonly hooks?: readonly HookContribution[];
  readonly tools?: readonly ToolContribution[];
  readonly mcp?: readonly McpContribution[];
  readonly rules?: readonly PolicyContribution[];
  readonly permissions: PluginPermissions;
}

/** 一次校验的结果。**不合法就没有「部分可用」这回事。** */
export interface ValidatedManifest {
  readonly manifest: PluginManifest;
  /** 这包挂载时要问插件缝要哪几份执行器。 */
  readonly executors: readonly string[];
}

function assertNames(what: string, names: readonly string[]): void {
  const seen = new Set<string>();
  for (const name of names) {
    if (name.length === 0) {
      throw createPrologueError("PLUGIN_MANIFEST_INVALID", `A ${what} in this manifest has no name.`);
    }
    if (seen.has(name)) {
      throw createPrologueError(
        "PLUGIN_MANIFEST_INVALID",
        `This manifest declares the ${what} "${name}" twice.`,
      );
    }
    seen.add(name);
  }
}

/**
 * 校验一份清单。
 *
 * 三关：**形状**、**声明和贡献对不对得上**、**有没有想关硬边界**。
 * 任何一关没过就整份失败——「大部分能用」的插件比装不上更难查。
 */
export function validateManifest(input: PluginManifest): ValidatedManifest {
  if (!isPackageId(input.id)) {
    throw createPrologueError("PLUGIN_MANIFEST_INVALID", "That plugin id is not a valid identifier.");
  }
  if (!isSemanticVersion(input.version)) {
    throw createPrologueError("PLUGIN_MANIFEST_INVALID", "That plugin version is not a valid version.");
  }

  const skills = input.skills ?? [];
  const hooks = input.hooks ?? [];
  const tools = input.tools ?? [];
  const mcp = input.mcp ?? [];
  assertNames("skill", skills.map((one) => one.name));
  assertNames("hook", hooks.map((one) => one.name));
  assertNames("tool", tools.map((one) => one.name));
  assertNames("MCP server", mcp.map((one) => one.name));

  for (const one of tools) {
    if (one.executor.length === 0) {
      /*
       * **执行器要一起声明。**
       *
       * 只写一个工具名的话，它在清单上看起来装好了，而调用它的那一刻
       * 才发现没人提供实现——那时人已经在一轮 Run 中间了。
       */
      throw createPrologueError(
        "PLUGIN_MANIFEST_INVALID",
        `The tool "${one.name}" does not say which executor provides it; a tool reference alone cannot be installed.`,
      );
    }
    if ((SYSTEM_TOOL_NAMES as readonly string[]).includes(one.name)) {
      /*
       * **系统工具闭集里那几个名字占不走。**
       *
       * 占走之后，模型看到的还是那个名字，而背后换成了插件的实现——
       * 那不是「扩展」，那是顶替。
       */
      throw createPrologueError(
        "PLUGIN_MANIFEST_INVALID",
        `"${one.name}" is a system tool; a plugin can add tools but cannot take that name.`,
      );
    }
  }

  for (const rule of input.rules ?? []) {
    /*
     * **只能加严。**
     *
     * 类型上就没有 `allow`——但一个把 `effect` 写成别的字符串的清单
     * （比如从 JSON 读进来的）照样要在这里被拦下。旧清单里的 `hard-deny` 是带地板的拒绝，照收。
     */
    const effect: string = rule.effect;
    if (effect !== "deny" && effect !== "ask" && effect !== "hard-deny") {
      throw createPrologueError(
        "PLUGIN_MANIFEST_INVALID",
        "A plugin may only contribute rules that tighten policy; it cannot contribute an allow.",
      );
    }
  }

  /*
   * 声明的界面**照策略那一侧同一条规则核形状**。
   *
   * 不核的话有两个后果，都不小：一条带查询串的「origin」会把令牌摆进
   * **安装摘要**——那一份是要给人看的；而且它永远匹配不上真正的规则，
   * 于是这条声明在装完之后什么也不说明。存的是**归一化之后**的那一份，和规则比的是同一个值。
   */
  const surfaces = input.permissions.surfaces?.map((one) => ({ ...one, scope: assertScope(one.surface, one.scope) }));
  const manifest: PluginManifest =
    surfaces === undefined ? input : { ...input, permissions: { ...input.permissions, surfaces } };

  // **声明和贡献要对得上。** 多要不给，少声明也不行。
  const declaredTools = new Set(input.permissions.tools);
  const declaredNetwork = new Set(input.permissions.network);
  for (const skill of skills) {
    for (const tool of skill.tools ?? []) {
      if (!declaredTools.has(tool)) {
        throw createPrologueError(
          "PLUGIN_MANIFEST_INVALID",
          `The skill "${skill.name}" uses the tool "${tool}", which this manifest does not declare; the declared permissions and the contributions must match.`,
        );
      }
    }
  }
  for (const tool of tools) {
    if (!declaredTools.has(tool.name)) {
      throw createPrologueError(
        "PLUGIN_MANIFEST_INVALID",
        `The tool "${tool.name}" is contributed but not declared in this manifest's permissions.`,
      );
    }
    for (const origin of tool.network ?? []) {
      if (!declaredNetwork.has(origin)) {
        throw createPrologueError(
          "PLUGIN_MANIFEST_INVALID",
          `The tool "${tool.name}" reaches ${origin}, which this manifest does not declare.`,
        );
      }
    }
  }
  for (const one of mcp) {
    if (!declaredNetwork.has(one.origin)) {
      throw createPrologueError(
        "PLUGIN_MANIFEST_INVALID",
        `The MCP server "${one.name}" reaches ${one.origin}, which this manifest does not declare.`,
      );
    }
  }

  return {
    manifest,
    /*
     * 一个执行器可能被这包里好几个工具共用，所以**去重**——挂载时
     * 问两遍同一个名字，第二遍拿到的可能是另一份实现。
     */
    executors: Object.freeze([...new Set(tools.map((one) => one.executor))]),
  };
}

/**
 * 这几包装上之后**一共**会拿到什么。
 *
 * 「装上等于扩展信任边界」这句话要有个能看的东西才成立——安装那一刻
 * 人看到的就是这一份。
 */
export function permissionUnion(
  manifests: readonly PluginManifest[],
): PluginPermissions {
  const tools = new Set<string>();
  const network = new Set<string>();
  const paths = new Set<string>();
  const surfaces = new Set<string>();
  for (const one of manifests) {
    for (const tool of one.permissions.tools) {
      tools.add(tool);
    }
    for (const origin of one.permissions.network) {
      network.add(origin);
    }
    for (const segments of one.permissions.paths) {
      // 路径**按段**存，所以并集要按段比——拼成字符串再比会让
      // `["src"]` 和 `["src", ""]` 看起来是两条。
      paths.add(JSON.stringify(segments));
    }
    for (const one0 of one.permissions.surfaces ?? []) {
      // 同理：两项一起才是一台界面，只按 scope 去重会把浏览器上的
      // `com.acme.Notes` 和桌面上的那个合成一条。
      surfaces.add(JSON.stringify([one0.surface, one0.scope]));
    }
  }
  return {
    tools: Object.freeze([...tools].sort()),
    network: Object.freeze([...network].sort()),
    surfaces: Object.freeze(
      [...surfaces]
        .map((one) => JSON.parse(one) as [SurfaceKind, string])
        .sort((left, right) => (left[0] === right[0] ? left[1].localeCompare(right[1]) : left[0].localeCompare(right[0])))
        .map(([surface, scope]) => ({ surface, scope })),
    ),
    /*
     * **按段排，不按那串 JSON 排。**
     *
     * 按 JSON 排的话 `["src","a"]` 会排在 `["src"]` 前面（逗号的码位
     * 比右括号小）——这一份是要摆到人面前的，父目录排在子目录后面
     * 会让人以为漏看了一条。
     */
    paths: Object.freeze(
      [...paths]
        .map((one) => JSON.parse(one) as string[])
        .sort((left, right) => {
          for (let at = 0; at < Math.min(left.length, right.length); at += 1) {
            const step = (left[at] as string).localeCompare(right[at] as string);
            if (step !== 0) {
              return step;
            }
          }
          return left.length - right.length;
        })
        .map((one) => Object.freeze(one)),
    ),
  };
}

/**
 * 挂载之后，这包上哪几样真的在。
 *
 * **「声明了」和「在」是两件事。** 重启之后执行器得当场再提供一次；
 * 没重挂上的那几样**不算还在**——留着的话，目录上看得见、调用时才发现
 * 没人接，而那时人已经在一轮 Run 中间了。
 */
export interface BoundPlugin {
  readonly manifest: PluginManifest;
  /** 这次真的挂上的工具名。 */
  readonly tools: readonly string[];
  /** 声明了、但这次没人提供执行器的。**照实报，不当它还在。** */
  readonly unavailable: readonly string[];
}

/**
 * 把一份校验过的清单和**这一次**提供的执行器对起来。
 *
 * 收的是**名字**，不是函数。这一册连函数都拿不到，也就无从把它存盘——
 * 「不能把函数对象存盘」这条不靠自觉，靠这里根本没有那个类型。
 */
export function bindManifest(
  validated: ValidatedManifest,
  providedExecutors: readonly string[],
): BoundPlugin {
  const provided = new Set(providedExecutors);
  const tools: string[] = [];
  const unavailable: string[] = [];
  for (const one of validated.manifest.tools ?? []) {
    (provided.has(one.executor) ? tools : unavailable).push(one.name);
  }
  return {
    manifest: validated.manifest,
    tools: Object.freeze(tools),
    unavailable: Object.freeze(unavailable),
  };
}
