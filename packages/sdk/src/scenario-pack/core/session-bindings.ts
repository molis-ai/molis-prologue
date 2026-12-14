/** Session owns the preset and roster. Tools are bound separately by the session surface. */
import { createPrologueError, fingerprintText, type ExactRef } from "../../kernel/core/index.js";
import { bindCharacter, releaseBoundCharacter, type CharacterInput, type CharacterRegistry } from "../../character/core/index.js";
import { clonePack, validatePack, type ScenarioPack } from "./pack.js";
import type { DynamicTool } from "../../tool/core/index.js";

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
 * 重开一条**记着包身份**的会话时，App 按 `packId` 交回那一包和这条会话的执行器。
 *
 * 会话只落盘包身份（`packId`）；声明和执行器是 App 手里的活对象，重启后由它还原。回 `undefined`
 * 就是这一包这次不还原：会话照常打开，只是不带包。
 */
export type PackResolver = (packId: string) =>
  | PackResolution
  | undefined
  | Promise<PackResolution | undefined>;

export interface PackResolution {
  readonly pack: ScenarioPack;
  readonly tools?: readonly DynamicTool[];
}

export interface SessionPackBinding {
  readonly pack: ScenarioPack;
  readonly roster: PackRoster;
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
function characterIdFor(pack: ScenarioPack, role: string, writes: boolean, skills: readonly ExactRef<"skill">[]): string {
  const plain = /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(pack.id) && /^[A-Za-z0-9._-]+$/.test(role);
  const base = plain ? `${pack.id}:${role}` : `pack.${encodeIdPart(pack.id, true)}:${encodeIdPart(role, false)}`;
  // A second session may bind the same role with different authority or different resolved skills.
  const definition = JSON.stringify([writes, skills.map(ref => [ref.id, ref.revision])]);
  const id = !writes && !skills.length ? base : base + ":" + encodeIdPart(definition, false);
  if (id.length <= MAX_CHARACTER_ID) return id;
  const whole = JSON.stringify([pack.id, role, definition]);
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
  const slots = new Map(input.pack.roster?.map(slot => [slot.role, slot]));
  const created: ExactRef<"character">[] = [];
  try {
    for (const slot of slots.values()) {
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
      const id = characterIdFor(input.pack, slot.role, slot.writes, skills);
      const draft: CharacterInput = {
        id,
        name: slot.role,
        // 档案上那句话**要进这一轮的提示**，所以它得说得出这一槽是干什么的。
        role: `${slot.role} on the ${input.pack.id} pack; ${slot.writes ? "may change files" : "reads only"}.`,
        ...(skills.length === 0 ? {} : { skills: Object.freeze(skills) }),
        ...(slot.writes ? {} : { posture: { sandbox: "read-only" as const } }),
      };
      let binding = bindCharacter(input.characters, draft);
      // The preferred id may already belong to the App. Preserve its profile and use a separate stable reference.
      for (let suffix = 1; binding === undefined; suffix++) {
        binding = bindCharacter(input.characters, { ...draft, id: "role@" + fingerprintText(id) + ":" + String(suffix) });
      }
      if (binding.created) created.push(binding.ref);
      byRole.set(slot.role, binding.ref);
    }
  } catch (error) {
    for (const ref of created) releaseBoundCharacter(input.characters, ref);
    throw error;
  }
  const plannerRole = input.pack.planning?.plannedBy;
  const plannedBy = plannerRole === undefined ? undefined : byRole.get(plannerRole);
  return { byRole, plannedBy, planFirst: input.pack.planning?.planFirst ?? true, missingSkills };
}

interface SessionPackBindInput {
  readonly hostCapabilities: readonly string[];
  readonly characters: CharacterRegistry;
  readonly skillRefOf: (name: string) => ExactRef<"skill"> | undefined;
  readonly pack: ScenarioPack;
}

export function bindSessionPack(input: SessionPackBindInput): SessionPackBinding {
  validatePack(input.pack);
  const missing = input.pack.needs?.hostCapabilities.filter(name => !input.hostCapabilities.includes(name));
  if (missing?.length) {
    throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Missing Host capabilities: " + missing.join(", "));
  }
  const pack = clonePack(input.pack);
  return { pack, roster: registerPackRoster({ ...input, pack }) };
}

/** Release only roles no longer referenced by another session or active run. */
export function releaseSessionPackBinding(input: {
  readonly released: SessionPackBinding | undefined;
  readonly remaining: Iterable<SessionPackBinding>;
  readonly characters?: CharacterRegistry;
}): void {
  if (input.released === undefined) return;
  const stillReferencedCharacters = new Set<string>();
  for (const binding of input.remaining) {
    for (const ref of binding.roster.byRole.values()) stillReferencedCharacters.add(ref.id);
  }
  if (input.characters !== undefined) {
    for (const ref of input.released.roster.byRole.values()) {
      if (!stillReferencedCharacters.has(ref.id)) {
        releaseBoundCharacter(input.characters, ref);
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
    pack: binding.pack,
    // 舰队也冻一份：开跑之后换绑碰不到这一次点名的那几位。
    roster: {
      byRole: new Map(binding.roster.byRole),
      plannedBy: binding.roster.plannedBy,
      planFirst: binding.roster.planFirst,
      missingSkills: new Map(binding.roster.missingSkills),
    },
  };
}
