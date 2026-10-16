/**
 * Session 拥有的场景包绑定：声明归这条会话，执行器是这条会话自己的
 * 活对象，开跑时再冻一份。
 *
 * 目录登记仍由 `scenario-pack` 做——同一本目录、同一道门。这里不存
 * 回调到盘上，也不为每条会话克隆 Runtime 或发明工具名。
 */

import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { CharacterInput, CharacterRegistry } from "../../character/core/index.js";
import {
  clonePack,
  type InstalledPack,
  type PackRegistry,
  type ScenarioPack,
} from "../../scenario-pack/core/index.js";
import type { ToolRunner } from "../../tool/core/index.js";

/**
 * 这一包的舰队**落成的那几份档案**。
 *
 * 分册第 3 步写的是「多角色槽，每槽独立技能集，**实体仍是 Character**」
 * ——在这之前 `roster()` 回的是一串 `RosterSlot` 纯数据，一份档案都没有，
 * 于是「分配角色」这件事没有可分配的东西。
 */
export interface PackRoster {
  /** 角色名 → 这一包为它登记的那份档案。 */
  readonly byRole: ReadonlyMap<string, ExactRef<"character">>;
  /** 谁来规划。**一定是上面那张表里的一个**，不是另一个名字。 */
  readonly plannedBy: ExactRef<"character">;
  /** 默认是否先计划。 */
  readonly planFirst: boolean;
  /**
   * 这一刻**还认不出来的技能名**，按角色分。绑上了就是空的。
   *
   * 不为它失败：包的依赖那一栏（`needs`）只有 Host 能力和执行器，技能
   * 不在里面——技能由 Skill 那一册装，可能装在绑包之后。真正的预检在
   * 开跑那一刻（档案冻住时按精确引用核）。
   *
   * 但也不能静默：一个说「探索者带搜索技能」的包，在那份技能还没装的
   * 时候，那位探索者**就是少了那一样**。照实报出来，消费 App 才说得出
   * 「这个角色现在还缺什么」——静默的话，模型会照着档案那句自我介绍去
   * 干它其实干不了的事。
   */
  readonly missingSkills: ReadonlyMap<string, readonly string[]>;
}

/**
 * 这条会话给自己包里某个工具的某个参数**加的分支**：属性名 → 几份 JSON Schema。
 *
 * 每一次组请求时现问一次，因为该加哪几份常常取决于这一跑走到了哪（比如找过了哪几样东西）。
 * 声明出去的是 `anyOf: [...分支, 登记时那一份]`：登记时那一份永远在，顶层的参数名和必填项一个不变，
 * 所以 Tool 那道门照旧按登记核，分支只多告诉模型「这几种写法长什么样」。
 */
export type PackParameterBranches = (
  tool: string,
) => Readonly<Record<string, readonly Readonly<Record<string, unknown>>[]>> | undefined;

/** 一条会话当前对下一次 Run 生效的包与执行器。 */
export interface SessionPackBinding {
  readonly installed: InstalledPack;
  readonly pack: ScenarioPack;
  readonly executors: ReadonlyMap<string, ToolRunner>;
  readonly roster: PackRoster;
  /** 和执行器一样是这条会话的活对象，开跑时冻的是这个引用。 */
  readonly parameterBranches?: PackParameterBranches;
}

/**
 * 档案身份**按包分**。
 *
 * 两个包各带一个叫 `coder` 的角色，表上得是两份——合成一份的话，后装
 * 的那个包会把前一个的技能集和只读档静默换掉，而界面上那句「这次由
 * coder 在干活」指的已经是另一个人了。
 */
function characterIdFor(pack: ScenarioPack, role: string): string {
  return `${pack.id}:${role}`;
}

/**
 * 把舰队落成档案。**每一槽一份，按包分身份。**
 *
 * `writes: false` 落成 `posture.sandbox = "read-only"`——用的是已有的那
 * 档，不为「只读的工人」另发明一个词。档案那一层本来就写着「只能被收
 * 紧」，所以这一档到了开跑那一刻仍会和 Runtime、Host、策略再求一次交。
 */
export function registerPackRoster(input: {
  readonly pack: ScenarioPack;
  readonly characters: CharacterRegistry;
  /** 技能名 → 精确引用。**认不出来就是认不出来**，不给一个空的替它。 */
  readonly skillRefOf: (name: string) => ExactRef<"skill"> | undefined;
}): PackRoster {
  const byRole = new Map<string, ExactRef<"character">>();
  const missingSkills = new Map<string, readonly string[]>();
  const known = new Set(input.characters.list().map((one) => one.ref.id));
  for (const slot of input.pack.roster) {
    const skills: ExactRef<"skill">[] = [];
    const missing: string[] = [];
    for (const name of slot.skills) {
      const ref = input.skillRefOf(name);
      if (ref === undefined) {
        // 认不出来就是认不出来。**不编一个引用**，也不静默丢掉。
        missing.push(name);
        continue;
      }
      skills.push(ref);
    }
    if (missing.length > 0) {
      missingSkills.set(slot.role, Object.freeze([...missing]));
    }
    const id = characterIdFor(input.pack, slot.role);
    const draft: CharacterInput = {
      id,
      version: 1,
      name: slot.role,
      // 档案上那句话**要进这一轮的提示**，所以它得说得出这一槽是干什么的。
      role: `${slot.role} on the ${input.pack.id} pack; ${slot.writes ? "may change files" : "reads only"}.`,
      ...(skills.length === 0 ? {} : { skills: Object.freeze(skills) }),
      ...(slot.writes ? {} : { posture: { sandbox: "read-only" as const } }),
    };
    /*
     * 同一个包绑第二条会话时，档案已经在表上了。**更新**而不是当场失败
     * ——那一份本来就该跟着这一包走；也不是跳过，跳过会让改过 roster 的
     * 新版本静默用着旧档案。
     */
    const made = known.has(`${id}@1`) ? input.characters.update(draft) : input.characters.create(draft);
    input.characters.publish(made.ref);
    byRole.set(slot.role, made.ref);
  }
  const plannedBy = byRole.get(input.pack.planning.plannedBy);
  if (plannedBy === undefined) {
    /*
     * 包那一侧校验过一次了。这里**再核一次**，因为这一步之后才有档案：
     * 少了它，一个规划者名字对不上的包会一路启用到「要开始规划的那一刻」
     * 才失败。
     */
    throw createPrologueError(
      "SCENARIO_PACK_INVALID",
      `This pack plans with "${input.pack.planning.plannedBy}", which did not become one of its roles.`,
    );
  }
  return { byRole, plannedBy, planFirst: input.pack.planning.planFirst, missingSkills };
}

interface SessionPackBindInput {
  readonly packs: PackRegistry;
  readonly characters: CharacterRegistry;
  readonly skillRefOf: (name: string) => ExactRef<"skill"> | undefined;
  /** 给目录启用看的名字并集。**不是回调表**，回调只活在各条会话上。 */
  readonly providedExecutorNames: Set<string>;
  readonly pack: ScenarioPack;
  /** 省略和显式 `undefined` 都是「这条会话没给执行器」。 */
  readonly executors?: Readonly<Record<string, ToolRunner>> | undefined;
  readonly parameterBranches?: PackParameterBranches | undefined;
}

/** 调用方随后改原对象碰不到这份。 */
function freezeSessionExecutors(
  executors: Readonly<Record<string, ToolRunner>> | undefined,
): ReadonlyMap<string, ToolRunner> {
  return new Map(Object.entries(executors ?? {}));
}

function requiredExecutorNames(pack: ScenarioPack): readonly string[] {
  const names = new Set<string>(pack.needs.executors);
  for (const tool of pack.tools) {
    // 可选缝不算依赖：缺了只是那一样标不可用。
    if (tool.optional === true) continue;
    names.add(tool.executor);
  }
  return [...names];
}

/**
 * 缺的是**这一条**会话的执行器。另一条给了同名的不算。
 *
 * 失败发生在登记之前，所以不会留下半截绑定。
 */
function assertSessionExecutorsComplete(
  pack: ScenarioPack,
  executors: ReadonlyMap<string, ToolRunner>,
): void {
  const missing = requiredExecutorNames(pack).filter((name) => !executors.has(name));
  if (missing.length === 0) {
    return;
  }
  throw createPrologueError(
    "RUNTIME_MODULE_UNAVAILABLE",
    `This session did not provide ${missing.map((name) => `"${name}"`).join(", ")}, which the pack requires; nothing was bound.`,
  );
}

/**
 * 先核这一条会话的执行器，再让共享目录收下兼容包。
 *
 * 成功才把新名字留在并集里；失败把刚加上的名字撤掉，已有登记不动。
 */
export function bindSessionPack(input: SessionPackBindInput): SessionPackBinding {
  const executors = freezeSessionExecutors(input.executors);
  assertSessionExecutorsComplete(input.pack, executors);
  const added: string[] = [];
  for (const name of executors.keys()) {
    if (!input.providedExecutorNames.has(name)) {
      input.providedExecutorNames.add(name);
      added.push(name);
    }
  }
  const revertNames = (): void => {
    for (const name of added) {
      input.providedExecutorNames.delete(name);
    }
  };
  try {
    input.packs.prepare(input.pack);
    const installed = input.packs.enable(input.pack.id);
    if (installed.why !== undefined) {
      throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", installed.why);
    }
    const pack = clonePack(input.pack);
    /*
     * 舰队落成档案**在启用之后**：启用失败的话，表上不该留下一串指着
     * 一个没装上的包的角色。
     */
    const roster = registerPackRoster({
      pack,
      characters: input.characters,
      skillRefOf: input.skillRefOf,
    });
    return {
      installed, pack, executors, roster,
      ...(input.parameterBranches === undefined ? {} : { parameterBranches: input.parameterBranches }),
    };
  } catch (error) {
    revertNames();
    throw error;
  }
}

/** 开跑这一刻冻一份。之后换绑、改原对象都碰不到这个 Run。 */
export function freezeSessionPackBinding(
  binding: SessionPackBinding | undefined,
): SessionPackBinding | undefined {
  if (binding === undefined) {
    return undefined;
  }
  return {
    installed: binding.installed,
    pack: binding.pack,
    executors: new Map(binding.executors),
    // 舰队也冻一份：开跑之后换绑碰不到这一次点名的那几位。
    roster: {
      byRole: new Map(binding.roster.byRole),
      plannedBy: binding.roster.plannedBy,
      planFirst: binding.roster.planFirst,
      missingSkills: new Map(binding.roster.missingSkills),
    },
    ...(binding.parameterBranches === undefined ? {} : { parameterBranches: binding.parameterBranches }),
  };
}
