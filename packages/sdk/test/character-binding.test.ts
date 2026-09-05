import { describe, expect, it } from "vitest";
import { createCharacterRegistry, type BindingChecks, type PrologueError } from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";

const SKILL = mintRef("skill", "commit@1");
const CONN = mintRef("mcp-connection", "deployer");
const DOC = mintRef("resource", "r-instructions");

/** 一份绑了四样东西的档案。 */
const BOUND = {
  id: "reviewer",
  version: 1,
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

function ready(input = BOUND) {
  const characters = createCharacterRegistry();
  const made = characters.create(input);
  characters.publish(made.ref);
  return { characters, ref: made.ref };
}

const fail = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

const freeze = (checks?: BindingChecks, input = BOUND) => {
  const { characters, ref } = ready(input);
  return characters.freeze({
    ref,
    ceilingTools: ["read", "write"],
    ceilingSandbox: "workspace-write",
    ...(checks === undefined ? {} : { checks }),
  });
};

describe("绑定一次核完，全部可用才冻进这次 Run", () => {
  it("**四样都在,冻得进去而且按精确引用**", () => {
    const frozen = freeze(ALL_GOOD);
    // 冻的是引用而不是内容：这一次要的是「当初核过的那一份」。
    expect(frozen.skills).toEqual([SKILL]);
    expect(frozen.mcp).toEqual([CONN]);
    expect(frozen.instructionsRef).toEqual(DOC);
    expect(frozen.model).toEqual({ protocol: "openai-compatible", model: "gpt-x" });
  });

  it.each([
    ["Skill 没了", { ...ALL_GOOD, skill: () => false }, 'skill "commit@1"'],
    ["MCP 停用了", { ...ALL_GOOD, mcp: () => false }, 'mcp connection "deployer"'],
    ["提示词没了", { ...ALL_GOOD, instructions: () => false }, 'instructions "r-instructions"'],
    ["模型说不了", { ...ALL_GOOD, model: () => false }, "openai-compatible/gpt-x"],
  ])("**%s → 整次拒绝**", (_name, checks, says) => {
    /*
     * 不是「先跑起来，用到那一件的时候再说」：那时候前面几步的副作用
     * 已经发生了，而人当初点头点的是这一整份档案。
     */
    const error = fail(() => freeze(checks));
    expect(error.code).toBe("CHARACTER_BINDING_UNAVAILABLE");
    expect(error.message).toContain(says);
    expect(error.message).toContain("nothing was frozen");
  });

  it("**缺几件一次说全,同一类里缺几个也一起说**", () => {
    // 补一件再撞一件，人没法判断「这份档案还能不能用」。
    const error = fail(() =>
      freeze(
        { skill: () => false, mcp: () => false, instructions: () => true, model: () => true },
        // 同一类里两个都不可用：**两个都要报出来**。
        { ...BOUND, skills: [SKILL, mintRef("skill", "review@2")] },
      ),
    );
    expect(error.message).toContain("commit@1");
    expect(error.message).toContain("review@2");
    expect(error.message).toContain("deployer");
  });

  it("**没接检查的那一类当场说出来,不当成核过了**", () => {
    /*
     * 放过去的话，一份绑了三个 Skill 的档案会以「预检通过」的身份冻
     * 进这次 Run，而没有任何人问过那三个还在不在。
     */
    const error = fail(() => freeze({}));
    expect(error.code).toBe("CHARACTER_BINDING_UNAVAILABLE");
    expect(error.message).toContain("nothing on this runtime can check them");
  });

  it("**一样都没绑的档案不需要检查器**", () => {
    // 没有绑定就没有要核的东西——不给检查器也冻得进去。
    const frozen = freeze(undefined, {
      id: "plain",
      version: 1,
      name: "Plain",
      role: "just runs",
    } as typeof BOUND);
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
    expect(asked).toEqual([
      "skill:commit@1",
      "mcp:deployer",
      "doc:r-instructions",
      "model:openai-compatible",
    ]);
  });

  it("**扩权那两道门还在,而且排在绑定预检前面**", () => {
    /*
     * 一份既要扩权又绑了失效 Skill 的档案，该报的是扩权——那是更
     * 严重的一件，而且改法完全不同。
     */
    const characters = createCharacterRegistry();
    const made = characters.create({ ...BOUND, tools: ["run-command"] });
    characters.publish(made.ref);
    const error = fail(() =>
      characters.freeze({
        ref: made.ref,
        ceilingTools: ["read"],
        ceilingSandbox: "read-only",
        checks: { ...ALL_GOOD, skill: () => false },
      }),
    );
    expect(error.code).toBe("CHARACTER_ESCALATION");
  });
});
