/**
 * Session 拥有的场景包绑定：声明归这条会话，执行器是这条会话自己的
 * 活对象，开跑时再冻一份。
 *
 * 目录登记仍由 `scenario-pack` 做——同一本目录、同一道门。这里不存
 * 回调到盘上，也不为每条会话克隆 Runtime 或发明工具名。
 */

import { createPrologueError, fingerprintText, mintRef, type ExactRef } from "../../kernel/core/index.js";
import type { CharacterInput, CharacterRegistry } from "../../character/core/index.js";
import { clonePack, type InstalledPack, type PackRegistry, type ScenarioPack } from "./pack.js";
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
  /** 谁来规划。**是上面那张表里的一个**；包没指定、或指定的角色不在舰队里，就没有。 */
  readonly plannedBy: ExactRef<"character"> | undefined;
  /** 默认是否先计划。包没说就是先计划。 */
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

/**
 * 重开一条**记着包身份**的会话时，App 按 `packId` 交回那一包和这条会话的执行器。
 *
 * 会话只落盘包身份（`packId`）；声明和执行器是 App 手里的活对象，重启后由它还原。回 `undefined`
 * 就是这一包这次不还原：会话照常打开，只是不带包。
 */
export type PackResolver = (packId: string) =>
  | PackResolution
  | undefined
  | Promise<PackResolution | undefined>;

/** `PackResolver` 交回的那一份。和 `sessions.open(ref, { pack, executors, parameterBranches })` 同一组东西。 */
export interface PackResolution {
  readonly pack: ScenarioPack;
  readonly executors?: Readonly<Record<string, ToolRunner>>;
  readonly parameterBranches?: PackParameterBranches;
}

/** 一条会话当前对下一次 Run 生效的包与执行器。 */
export interface SessionPackBinding {
  readonly installed: InstalledPack;
  readonly pack: ScenarioPack;
  readonly executors: ReadonlyMap<string, ToolRunner>;
  readonly roster: PackRoster;
  /** 和执行器一样是这条会话的活对象，开跑时冻的是这个引用。 */
  readonly parameterBranches?: PackParameterBranches;
  /** 本次绑定覆盖掉的既有角色档案定义快照，仅用于同包 ID 换绑/创建失败时的精确回滚。 */
  readonly previousCharacters?: ReadonlyMap<string, CharacterInput>;
}

/**
 * 档案身份**按包分**。
 *
 * 两个包各带一个叫 `coder` 的角色，表上得是两份——合成一份的话，后装
 * 的那个包会把前一个的技能集和只读档静默换掉，而界面上那句「这次由
 * coder 在干活」指的已经是另一个人了。
 *
 * 包身份现在是任意非空字符串，角色名也是包作者写的：两样都可能带 `:`、`/`、空格、`..` 或控制字符。
 * 身份只能落在引用收得下的那一套字符里，而且不同的（包, 角色）不能撞成同一个身份——
 * 所以两样都安全时照原样拼 `包:角色`；否则每个不安全的字符编码成 `@十六进制@`（`@` 自己也编码，
 * 于是编码形一定带 `@`、原样形一定不带，两形撞不上）；太长的落成定长摘要。
 */
function characterIdFor(pack: ScenarioPack, role: string): string {
  const plain = /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(pack.id) && /^[A-Za-z0-9._-]+$/.test(role);
  const id = plain ? `${pack.id}:${role}` : `pack.${encodeIdPart(pack.id, true)}:${encodeIdPart(role, false)}`;
  if (id.length <= MAX_CHARACTER_ID) return id;
  const whole = `${pack.id}\u0000${role}`;
  return `pack@${fingerprintText(whole)}${fingerprintText(`\u0001${whole}`)}${whole.length.toString(16)}`;
}

/** 引用身份的长度上限（`kernel` 的 `mintRef` 收 256 个字符）。 */
const MAX_CHARACTER_ID = 256;

/** 不安全的字符编码成 `@十六进制@`。包身份打头的那个字符不是字母数字也编码，原样形打头必是字母数字。 */
function encodeIdPart(text: string, leading: boolean): string {
  return text.replace(/[^A-Za-z0-9._-]/g, (one) => `@${one.charCodeAt(0).toString(16)}@`)
    .replace(leading ? /^[._-]/ : /$^/, (one) => `@${one.charCodeAt(0).toString(16)}@`);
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
  for (const slot of input.pack.roster ?? []) {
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
      name: slot.role,
      // 档案上那句话**要进这一轮的提示**，所以它得说得出这一槽是干什么的。
      role: `${slot.role} on the ${input.pack.id} pack; ${slot.writes ? "may change files" : "reads only"}.`,
      ...(skills.length === 0 ? {} : { skills: Object.freeze(skills) }),
      ...(slot.writes ? {} : { posture: { sandbox: "read-only" as const } }),
    };
    /*
     * 同一个包绑第二条会话时，档案已经在表上了。`create` 原地覆盖——
     * 那一份本来就该跟着这一包走，改过 roster 的包不会静默用着旧档案。
     */
    const made = input.characters.create(draft);
    byRole.set(slot.role, made.ref);
  }
  const plannerRole = input.pack.planning?.plannedBy;
  const plannedBy = plannerRole === undefined ? undefined : byRole.get(plannerRole);
  return { byRole, plannedBy, planFirst: input.pack.planning?.planFirst ?? true, missingSkills };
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

/**
 * 让共享目录收下这一包，再把它绑到这一条会话上。
 *
 * **执行器缺哪样，只是那一样不可用**：这条会话没给的执行器，开跑后调那一样报 `TOOL_UNAVAILABLE`，
 * 整包照常绑上。成功才把新名字留在并集里；失败把刚加上的名字撤掉，已有登记不动。
 */
export function bindSessionPack(input: SessionPackBindInput): SessionPackBinding {
  const executors = freezeSessionExecutors(input.executors);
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
  const previousCharacters = new Map<string, CharacterInput>();
  const attemptedIds = new Set<string>();
  const revertCharacters = (): void => {
    for (const id of attemptedIds) {
      const prev = previousCharacters.get(id);
      if (prev !== undefined) {
        input.characters.create(prev);
      } else {
        try {
          input.characters.unregister(mintRef("character", id));
        } catch {
          // already removed or not yet created
        }
      }
    }
  };
  try {
    input.packs.prepare(input.pack);
    const installed = input.packs.enable(input.pack.id);
    if (installed.why !== undefined) {
      throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", installed.why);
    }
    const pack = clonePack(input.pack);
    // 在覆盖登记角色档案前，先快照同 ID 既有档案定义，确保换绑/建会话失败回滚时恢复原档案。
    for (const slot of pack.roster ?? []) {
      const id = characterIdFor(pack, slot.role);
      attemptedIds.add(id);
      if (previousCharacters.has(id)) continue;
      try {
        previousCharacters.set(id, input.characters.resolve(mintRef("character", id)).input);
      } catch {
        // 尚无既有档案。
      }
    }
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
      ...(previousCharacters.size === 0 ? {} : { previousCharacters }),
    };
  } catch (error) {
    revertCharacters();
    revertNames();
    throw error;
  }
}

/**
 * 释放一条会话的场景包绑定：按其余仍绑着的会话（含在飞新建与在跑冻结 Run）重建共享执行器名并集，
 * 把不再被任何剩余绑定引用的舰队档案从角色表摘掉；失败回滚时按 `restoreCharacters` 还原被覆盖的旧档案定义。
 */
export function releaseSessionPackBinding(input: {
  readonly released: SessionPackBinding | undefined;
  readonly remaining: Iterable<SessionPackBinding>;
  readonly providedExecutorNames: Set<string>;
  readonly characters?: CharacterRegistry;
  readonly restoreCharacters?: ReadonlyMap<string, CharacterInput>;
}): void {
  if (input.released === undefined) return;
  const stillProvided = new Set<string>();
  const stillReferencedCharacters = new Set<string>();
  for (const binding of input.remaining) {
    for (const name of binding.executors.keys()) stillProvided.add(name);
    for (const ref of binding.roster.byRole.values()) stillReferencedCharacters.add(ref.id);
  }
  input.providedExecutorNames.clear();
  for (const name of stillProvided) input.providedExecutorNames.add(name);
  if (input.characters !== undefined) {
    for (const ref of input.released.roster.byRole.values()) {
      const previous = input.restoreCharacters?.get(ref.id);
      if (previous !== undefined) {
        input.characters.create(previous);
      } else if (!stillReferencedCharacters.has(ref.id)) {
        input.characters.unregister(ref);
      }
    }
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
