import { describe, expect, it } from "vitest";
import { createCharacterRegistry, HISTORY_FILTER_KINDS, prepareHandoff, type BindingChecks, type HandoffCharacters, type HistoryEntry, type PrologueError } from "../src/index.js";
import { filterHistory } from "../src/experimental.js";
import { mintRef } from "../src/kernel/core/index.js";

const FROM = mintRef("character", "general@1");
const SKILL = mintRef("skill", "review@1");

/** 一个真登记表：接管的预检就是它那一套，不另写一份。 */
function ready(over: { readonly skills?: readonly typeof SKILL[] } = {}) {
  const registry = createCharacterRegistry();
  const reviewer = registry.create({
    id: "reviewer",
    version: 1,
    name: "Reviewer",
    role: "reads and comments",
    tools: ["read"],
    ...(over.skills === undefined ? {} : { skills: [...over.skills] }),
  });
  registry.publish(reviewer.ref);
  const characters: HandoffCharacters = {
    usable: (ref) => {
      try {
        return registry.resolve(ref).state === "published";
      } catch {
        return false;
      }
    },
    freeze: (input) => registry.freeze(input),
  };
  return { registry, characters, to: reviewer.ref };
}

const fail = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

const handoff = (
  characters: HandoffCharacters,
  to: ReturnType<typeof mintRef>,
  over: Partial<Parameters<typeof prepareHandoff>[0]> = {},
) =>
  prepareHandoff({
    from: FROM,
    to: to as never,
    characters,
    ceilingTools: ["read", "write"],
    ceilingSandbox: "workspace-write",
    ...over,
  });

describe("接管：同一条会话换角色", () => {
  it("**接管之后按新角色那份冻结配置干活**", () => {
    const { characters, to } = ready();
    const receipt = handoff(characters, to);
    expect(receipt.from).toEqual(FROM);
    expect(receipt.to).toEqual(to);
    // 新角色只声明了 `read`，所以这一次就只有 `read`。
    expect(receipt.frozen.tools).toEqual(["read"]);
    expect(receipt.frozen.name).toBe("Reviewer");
  });

  it("**接管不扩权**：新角色同样只能收紧", () => {
    /*
     * 换个人接着跑不该顺手把权限放宽——那样「接管」会变成一条绕过
     * 天花板的路。
     */
    const registry = createCharacterRegistry();
    const greedy = registry.create({
      id: "greedy",
      version: 1,
      name: "Greedy",
      role: "wants more",
      tools: ["run-command"],
    });
    registry.publish(greedy.ref);
    const characters: HandoffCharacters = {
      usable: () => true,
      freeze: (input) => registry.freeze(input),
    };
    const error = fail(() =>
      prepareHandoff({
        from: FROM,
        to: greedy.ref,
        characters,
        ceilingTools: ["read"],
        ceilingSandbox: "read-only",
      }),
    );
    expect(error.code).toBe("CHARACTER_ESCALATION");
  });

  it("**事件上看得出谁交给谁、过滤了什么**", () => {
    const { characters, to } = ready();
    const receipt = handoff(characters, to, { filter: { drop: ["reasoning"] } });
    expect(receipt.dropped).toEqual(["reasoning"]);
    // 不过滤时是空数组——**空数组和「没记」是两回事**。
    expect(handoff(characters, to).dropped).toEqual([]);
  });
});

describe("目标必须是已登记的角色", () => {
  it("**不存在就整次拒绝,而且原角色继续**", () => {
    /*
     * 拒绝接管不是把 Run 弄死：这个函数只抛、不改任何状态，调用方
     * 接住就接着用原来那份冻结配置。
     */
    const { characters } = ready();
    const error = fail(() => handoff(characters, mintRef("character", "nope@1")));
    expect(error.code).toBe("HANDOFF_TARGET_UNAVAILABLE");
    expect(error.message).toContain("keeps going");
  });

  it("**还是草案的接不了**", () => {
    // 只有发布过的那一版能用。
    const registry = createCharacterRegistry();
    const draft = registry.create({ id: "d", version: 1, name: "D", role: "x" });
    const characters: HandoffCharacters = {
      usable: (ref) => registry.resolve(ref).state === "published",
      freeze: (input) => registry.freeze(input),
    };
    expect(fail(() => handoff(characters, draft.ref)).code).toBe("HANDOFF_TARGET_UNAVAILABLE");
  });

  it("**交给自己不是接管**", () => {
    /*
     * 放行的话，事件账上会出现一条什么都没发生的交接，而人查「这一段
     * 是谁跑的」时会以为中间换过人。
     */
    const { characters } = ready();
    const error = fail(() => handoff(characters, FROM));
    expect(error.code).toBe("HANDOFF_TARGET_UNAVAILABLE");
    expect(error.message).toContain("changes nothing");
  });
});

describe("绑定预检：全部可用才接管", () => {
  it("**目标角色缺 Skill 时拒绝接管**", () => {
    const { characters, to } = ready({ skills: [SKILL] });
    const checks: BindingChecks = {
      skill: () => false,
      mcp: () => true,
      instructions: () => true,
      model: () => true,
    };
    const error = fail(() => handoff(characters, to, { checks }));
    expect(error.code).toBe("CHARACTER_BINDING_UNAVAILABLE");
    expect(error.message).toContain("review@1");
  });

  it("**都在就接得上**", () => {
    const { characters, to } = ready({ skills: [SKILL] });
    const receipt = handoff(characters, to, {
      checks: { skill: () => true, mcp: () => true, instructions: () => true, model: () => true },
    });
    expect(receipt.frozen.skills).toEqual([SKILL]);
  });

  it("**预检那一套不在这儿重写一遍**", () => {
    /*
     * 重写就会有两份判据，而它们迟早不一样。这一条钉的是「接管走的
     * 就是 `character/profile` 那个 `freeze`」：没接检查器时它自己会
     * 说出来，这一册不替它兜。
     */
    const { characters, to } = ready({ skills: [SKILL] });
    const error = fail(() => handoff(characters, to, { checks: {} }));
    expect(error.message).toContain("nothing on this runtime can check them");
  });

  it("**先核目标在不在,再核绑定**", () => {
    /*
     * 反过来的话，一次指向已停用角色的接管会先跑完整套绑定预检——
     * 那几次检查里有要问登记表、问连接表的，白问一遍。
     */
    let asked = 0;
    const { characters } = ready();
    fail(() =>
      handoff(characters, mintRef("character", "nope@1"), {
        checks: {
          skill: () => {
            asked += 1;
            return true;
          },
        },
      }),
    );
    expect(asked).toBe(0);
  });
});

describe("过滤是显式的", () => {
  const HISTORY: readonly HistoryEntry[] = [
    { kind: "text", text: "人说的话" },
    { kind: "reasoning", text: "上一个角色的内部推理" },
    { kind: "tool-result", text: "读回来的那一大段" },
    { kind: "reminder", text: "引擎附的提醒" },
    { kind: "text", text: "模型说的话" },
  ];

  it("**不写就是整份带过去**", () => {
    /*
     * 一个默认丢东西的接管，会让新角色在不知道自己少看了什么的情况
     * 下往下干。
     */
    expect(filterHistory(HISTORY, [])).toHaveLength(5);
  });

  it.each([
    ["推理", "reasoning" as const, "上一个角色的内部推理"],
    ["工具结果", "tool-results" as const, "读回来的那一大段"],
    ["提醒", "reminders" as const, "引擎附的提醒"],
  ])("**点名丢 %s 才丢**", (_name, kind, gone) => {
    const kept = filterHistory(HISTORY, [kind]);
    expect(kept).toHaveLength(4);
    expect(JSON.stringify(kept)).not.toContain(gone);
  });

  it("**说过的话一律留着**", () => {
    /*
     * 它不在可丢的闭集里：人和模型说过什么是这条会话的主干，丢了
     * 之后新角色接手的是一段没有上下文的对话。
     */
    const kept = filterHistory(HISTORY, [...HISTORY_FILTER_KINDS]);
    expect(kept.map((one) => one.text)).toEqual(["人说的话", "模型说的话"]);
  });

  it("**只丢,不改写**", () => {
    // 接管改的是「谁接着说」，不是「前面说过什么」。
    const kept = filterHistory(HISTORY, ["reasoning"]);
    expect(kept[0]).toEqual(HISTORY[0]);
    expect(kept[3]).toEqual(HISTORY[4]);
  });

  it("**闭集之外的过滤规则拒绝**", () => {
    /*
     * 认了的话，一个写错名字的过滤规则会静默地什么都不丢——而回执上
     * 写着「过滤了 X」，人以为那一类没交过去。
     */
    const { characters, to } = ready();
    const error = fail(() =>
      handoff(characters, to, { filter: { drop: ["everything" as never] } }),
    );
    expect(error.code).toBe("HANDOFF_FILTER_INVALID");
    expect(error.message).toContain("closed set");
  });

  it("闭集就这三样", () => {
    expect([...HISTORY_FILTER_KINDS].sort()).toEqual(["reasoning", "reminders", "tool-results"]);
  });
});
