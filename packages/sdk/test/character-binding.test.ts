import { describe, expect, it } from "vitest";
import { createCharacterRegistry, type BindingChecks, type CharacterInput } from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { hasMemoryScene, memoryPolicyOf } from "../src/character/core/index.js";

const SKILL = mintRef("skill", "commit");
const CONN = mintRef("mcp-connection", "deployer");
const DOC = mintRef("resource", "r-instructions");

/** 一份绑了四样东西的档案。 */
const BOUND: CharacterInput = {
  id: "reviewer",
  name: "Reviewer",
  role: "reads and comments",
  skills: [SKILL],
  mcp: [CONN],
  instructionsRef: DOC,
  model: { protocol: "openai-compatible", model: "gpt-x" },
};

const ALL_GOOD: BindingChecks = {
  skill: () => true,
  mcp: () => true,
  instructions: () => true,
  model: () => true,
};

function ready(input: CharacterInput = BOUND) {
  const characters = createCharacterRegistry();
  const made = characters.create(input);
  return { characters, ref: made.ref };
}

const freeze = (checks?: BindingChecks, input: CharacterInput = BOUND) => {
  const { characters, ref } = ready(input);
  return characters.freeze({
    ref,
    ceilingTools: ["read", "write"],
    ceilingSandbox: "workspace-write",
    ...(checks === undefined ? {} : { checks }),
  });
};

describe("绑定：偏好 ∩ 可用，落空的不冻进来", () => {
  it("**四样都在,冻得进去而且按引用**", () => {
    const frozen = freeze(ALL_GOOD);
    expect(frozen.skills).toEqual([SKILL]);
    expect(frozen.mcp).toEqual([CONN]);
    expect(frozen.instructionsRef).toEqual(DOC);
    expect(frozen.model).toEqual({ protocol: "openai-compatible", model: "gpt-x" });
  });

  it.each([
    ["Skill 没了", { ...ALL_GOOD, skill: () => false }, "skills"],
    ["MCP 停用了", { ...ALL_GOOD, mcp: () => false }, "mcp"],
    ["提示词没了", { ...ALL_GOOD, instructions: () => false }, "instructionsRef"],
    ["模型说不了", { ...ALL_GOOD, model: () => false }, "model"],
  ] as const)("**%s → 只少那一样，照样冻得进去**", (_name, checks, missing) => {
    const frozen = freeze(checks);
    const empty = missing === "skills" || missing === "mcp" ? [] : undefined;
    expect(frozen[missing]).toEqual(empty);
    // 其余几样不受牵连。
    expect(frozen.name).toBe("Reviewer");
  });

  it("**同一类里缺几个就少几个，可用的留下**", () => {
    const review = mintRef("skill", "review");
    const frozen = freeze(
      { ...ALL_GOOD, skill: (ref) => ref.id === "review" },
      { ...BOUND, skills: [SKILL, review] },
    );
    expect(frozen.skills).toEqual([review]);
  });

  it("**没接检查的那一类原样保留**，用到时由它自己的主人说", () => {
    const frozen = freeze({});
    expect(frozen.skills).toEqual([SKILL]);
    expect(frozen.mcp).toEqual([CONN]);
  });

  it("**一样都没绑的档案不需要检查器**", () => {
    const frozen = freeze(undefined, { id: "plain", name: "Plain", role: "just runs" });
    expect(frozen.skills).toEqual([]);
    expect(frozen.mcp).toEqual([]);
    expect(frozen.instructionsRef).toBeUndefined();
    expect(frozen.model).toBeUndefined();
  });

  it("**每一个都被真的问过**", () => {
    const asked: string[] = [];
    freeze({
      skill: (ref) => {
        asked.push(`skill:${ref.id}`);
        return true;
      },
      mcp: (ref) => {
        asked.push(`mcp:${ref.id}`);
        return true;
      },
      instructions: (ref) => {
        asked.push(`doc:${ref.id}`);
        return true;
      },
      model: (one) => {
        asked.push(`model:${one.protocol}`);
        return true;
      },
    });
    expect(asked.sort()).toEqual([
      "doc:r-instructions",
      "mcp:deployer",
      "model:openai-compatible",
      "skill:commit",
    ]);
  });

  it("**从不扩权**：工具和沙箱都夹到天花板以内", () => {
    const characters = createCharacterRegistry();
    const made = characters.create({ ...BOUND, tools: ["run-command", "read"], posture: { sandbox: "danger-full-access" } });
    const frozen = characters.freeze({
      ref: made.ref,
      ceilingTools: ["read"],
      ceilingSandbox: "read-only",
      checks: ALL_GOOD,
    });
    expect(frozen.tools).toEqual(["read"]);
    expect(frozen.posture?.sandbox).toBe("read-only");
  });
});

describe("只有最新版", () => {
  it("**create 之后立刻可用，再 create 就原地覆盖**", () => {
    const characters = createCharacterRegistry();
    characters.create({ id: "r", name: "R", role: "first" });
    characters.create({ id: "r", name: "R", role: "second" });
    expect(characters.list()).toHaveLength(1);
    expect(characters.freeze({ ref: mintRef("character", "r"), ceilingTools: [], ceilingSandbox: "read-only" }).role).toBe("second");
  });

  it("**update 只覆盖已登记的**", () => {
    const characters = createCharacterRegistry();
    expect(() => characters.update({ id: "nope", name: "N", role: "x" })).toThrow(expect.objectContaining({ code: "CHARACTER_NOT_FOUND" }));
  });

  it("**没写记忆偏好：装了记忆就读，不写；没装就不读**", () => {
    expect(memoryPolicyOf(BOUND, true)).toEqual({ recall: true, write: false });
    expect(memoryPolicyOf(BOUND, false)).toEqual({ recall: false, write: false });
    expect(memoryPolicyOf({ ...BOUND, memoryPolicy: { recall: false, write: false } }, true)).toEqual({ recall: false, write: false });
    expect(hasMemoryScene({ consumer: "app", currentScene: "coding" })).toBe(true);
    expect(hasMemoryScene({ consumer: "app" })).toBe(false);
  });
});
