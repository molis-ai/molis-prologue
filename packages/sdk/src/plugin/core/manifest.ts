import { createPrologueError, isPackageIdentity } from "../../kernel/core/index.js";
import { SYSTEM_TOOL_NAMES, type ToolRegistration } from "../../tool/core/index.js";
import { assertScope, type EffectKind, type SurfaceKind } from "../../effect-policy/core/index.js";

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
  /** 它要用哪几样工具。同作用域已启用的工具默认就能用，不必在权限里再抄一遍。 */
  readonly tools?: readonly string[];
}

/** 一个钩子贡献。事件名由 `hooks/` 拥有，这里只当字符串带着。 */
export interface HookContribution {
  readonly name: string;
  readonly event: string;
}

/**
 * 一个贡献的工具。插件和场景包**同一个形状**。
 *
 * **登记项本体就是 `ToolRegistration`**——不另开一套迷你形状，也就不可能给自己的工具开旁路：
 * 它和别的工具进的是同一本目录，过的是同一道门。包自己仍然不执行：执行器由插件缝在挂载时按名字提供，
 * 缺了只是这一样报不可用。
 */
export interface ContributedTool {
  readonly registration: ToolRegistration;
  /** 执行器来自哪个插件缝。**挂载时按这个名字要一份实现。** */
  readonly executor: string;
}

/** 一个 MCP 服务器引用。 */
export interface McpContribution {
  readonly name: string;
  /** 出网到哪。 */
  readonly origin: string;
}

/**
 * 这包装上之后会拿到什么，**安装那一刻摆到人面前的那一份**。
 *
 * 每一栏都可省。包自己贡献的工具、MCP 的出网目标会自动并进安装摘要（`permissionUnion`），
 * 同作用域已启用的工具、系统工具也不必在这里再抄一遍——同作用域默认放行，真正的门在策略和 Host。
 */
export interface PluginPermissions {
  /** 会用到的工具名。 */
  readonly tools?: readonly string[];
  /** 会出网到哪几个 origin。**精确到 origin**，不是一截前缀。 */
  readonly network?: readonly string[];
  /** 会碰哪几段路径。**按段**，和策略那一侧同一个粒度。 */
  readonly paths?: readonly (readonly string[])[];
  /**
   * 会看、会点哪几台界面。**按 origin / 应用身份**，和策略那一侧
   * `{ what: "surface", scope }` 同一个值。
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
  /** 唯一身份（推荐 UUID）。**没有版本号**：升级就是另一个 `id` 的新插件，同一个 `id` 重装就是它回来了。 */
  readonly id: string;
  /** 展示用的名字。可以和别的插件重名。 */
  readonly name?: string;
  /** 展示标签：App 随应用自带的官方清单。**零行为差异。** */
  readonly official?: boolean;
  readonly skills?: readonly SkillContribution[];
  readonly hooks?: readonly HookContribution[];
  readonly tools?: readonly ContributedTool[];
  readonly mcp?: readonly McpContribution[];
  readonly rules?: readonly PolicyContribution[];
  readonly permissions?: PluginPermissions;
}

/** 一次校验的结果。 */
export interface ValidatedManifest {
  readonly manifest: PluginManifest;
  /** 这包挂载时要问插件缝要哪几份执行器。 */
  readonly executors: readonly string[];
}

function assertDistinct(what: string, names: readonly string[]): void {
  const twice = names.find((name, at) => names.indexOf(name) !== at);
  if (twice !== undefined) {
    throw createPrologueError("PLUGIN_MANIFEST_INVALID", `This manifest contributes the ${what} "${twice}" twice.`);
  }
}

/**
 * 校验一份清单。
 *
 * **只拦守笼子的那几样**：没有身份、贡献的工具占系统工具的名字、想贡献放行规则、界面范围写成了
 * 带查询串的东西（那会把令牌摆进安装摘要）。别的形状偏差不在运行期拒装：执行器没人提供就是那一样不可用。
 */
export function validateManifest(input: PluginManifest): ValidatedManifest {
  if (!isPackageIdentity(input.id)) {
    throw createPrologueError("PLUGIN_MANIFEST_INVALID", "A plugin needs a non-empty id.");
  }

  /*
   * **同一份清单里一个名字只贡献一次。** 两样同名的话，挂上的是哪一份、调用落到哪个执行器都说不清——
   * 各域按名字登记，后一样会盖掉前一样，而执行器还是按另一样配的。在任何一域收下之前就拒，零登记。
   */
  assertDistinct("tool", (input.tools ?? []).map((one) => one.registration.name));
  assertDistinct("skill", (input.skills ?? []).map((one) => one.name));
  for (const one of input.tools ?? []) {
    if ((SYSTEM_TOOL_NAMES as readonly string[]).includes(one.registration.name)) {
      /*
       * **系统工具闭集里那几个名字占不走。**
       *
       * 占走之后，模型看到的还是那个名字，而背后换成了插件的执行器——那不是「扩展」，是顶替，
       * 而且这一笔会绕过系统工具自己的那条副作用链。别的插件、场景包贡献的同名非系统工具不在此列。
       */
      throw createPrologueError(
        "PLUGIN_MANIFEST_INVALID",
        `"${one.registration.name}" is a system tool; a plugin can add tools but cannot take that name.`,
      );
    }
  }

  for (const rule of input.rules ?? []) {
    /*
     * **只能加严。**
     *
     * 类型上就没有 `allow`——但一个把 `effect` 写成别的字符串的清单
     * （比如从 JSON 读进来的）照样要在这里被拦下。
     */
    const effect: string = rule.effect;
    if (effect !== "deny" && effect !== "ask") {
      throw createPrologueError(
        "PLUGIN_MANIFEST_INVALID",
        `A plugin may only contribute rules that tighten policy: effect must be "deny" (with floor: true for a hard floor) or "ask", not ${JSON.stringify(effect)}.`,
      );
    }
  }

  /*
   * 声明的界面**照策略那一侧同一条规则核形状**。
   *
   * 不核的话有两个后果：一条带查询串的「origin」会把令牌摆进**安装摘要**——那一份是要给人看的；
   * 而且它永远匹配不上真正的规则。存的是**归一化之后**的那一份，和规则比的是同一个值。
   */
  const surfaces = input.permissions?.surfaces?.map((one) => ({ ...one, scope: assertScope(one.surface, one.scope) }));
  const manifest: PluginManifest =
    surfaces === undefined ? input : { ...input, permissions: { ...input.permissions, surfaces } };

  return {
    manifest,
    /*
     * 一个执行器可能被这包里好几个工具共用，所以**去重**——挂载时
     * 问两遍同一个名字，第二遍拿到的可能是另一份实现。
     */
    executors: Object.freeze([...new Set((input.tools ?? []).map((one) => one.executor))]),
  };
}

/**
 * 这几包装上之后**一共**会拿到什么。
 *
 * 「装上等于扩展信任边界」这句话要有个能看的东西才成立——安装那一刻
 * 人看到的就是这一份。
 */
/**
 * 安装那一刻摆到人面前的那一份。比 `PluginPermissions` 多一栏：贡献的工具**各会造成哪一类副作用**——
 * App 征求同意时才说得出「这一样会往外写」，而不是只列一串名字。
 */
export interface PermissionSummary extends Required<PluginPermissions> {
  readonly contributedTools: readonly { readonly name: string; readonly effectKind: EffectKind }[];
}

export function permissionUnion(
  manifests: readonly PluginManifest[],
): PermissionSummary {
  const tools = new Set<string>();
  const network = new Set<string>();
  const paths = new Set<string>();
  const surfaces = new Set<string>();
  const contributed = new Map<string, EffectKind>();
  for (const one of manifests) {
    for (const tool of one.tools ?? []) {
      contributed.set(tool.registration.name, tool.registration.effectKind);
    }
    /*
     * 自己贡献的工具和 MCP 的出网目标**自动并进来**：作者不必再抄一遍，
     * 摘要也不会因为漏抄而少说一样。
     */
    for (const tool of [
      ...(one.permissions?.tools ?? []),
      ...(one.tools ?? []).map((each) => each.registration.name),
      ...(one.skills ?? []).flatMap((each) => each.tools ?? []),
    ]) {
      tools.add(tool);
    }
    for (const origin of [...(one.permissions?.network ?? []), ...(one.mcp ?? []).map((each) => each.origin)]) {
      network.add(origin);
    }
    for (const segments of one.permissions?.paths ?? []) {
      // 路径**按段**存，所以并集要按段比——拼成字符串再比会让
      // `["src"]` 和 `["src", ""]` 看起来是两条。
      paths.add(JSON.stringify(segments));
    }
    for (const one0 of one.permissions?.surfaces ?? []) {
      // 同理：两项一起才是一台界面，只按 scope 去重会把浏览器上的
      // `com.acme.Notes` 和桌面上的那个合成一条。
      surfaces.add(JSON.stringify([one0.surface, one0.scope]));
    }
  }
  return {
    contributedTools: Object.freeze(
      [...contributed.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([name, effectKind]) => Object.freeze({ name, effectKind })),
    ),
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
    (provided.has(one.executor) ? tools : unavailable).push(one.registration.name);
  }
  return {
    manifest: validated.manifest,
    tools: Object.freeze(tools),
    unavailable: Object.freeze(unavailable),
  };
}
