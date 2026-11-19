import { describe, expect, it } from "vitest";
import { type EffectivePermissions, type PrologueError, type RefineEngine, type RefineRequest, type ReviewVerdict, type Reviewer } from "../src/index.js";
import { assertNotSelfAccepted, createRefineEngine } from "../src/experimental.js";

const ARTIFACT = { kind: "artifact" as const, id: "a-1", revision: 1 };

const PARENT: EffectivePermissions = {
  tools: ["read", "search", "write", "run-command"],
  network: { model: true, web: true },
};

/** 评审者被派了几次、每次拿到什么。 */
interface Watch {
  calls: { round: number; tools: readonly string[] }[];
}

function reviewer(over: Partial<{
  verdicts: readonly ReviewVerdict[];
  spend: number;
  watch: Watch;
}> = {}): Reviewer {
  let at = 0;
  return async ({ permissions, round }) => {
    over.watch?.calls.push({ round, tools: permissions.tools });
    const verdict = over.verdicts?.[at] ?? { passed: true, findings: [] };
    at += 1;
    return { verdict, spent: over.spend ?? 1 };
  };
}

const watch = (): Watch => ({ calls: [] });

function bench(over: Partial<{
  reviewer: Reviewer;
  hostTools: readonly string[];
  policyTools: readonly string[];
  unsettled: () => number;
  now: () => Promise<number>;
}> = {}): RefineEngine {
  let ids = 0;
  let tick = 0;
  return createRefineEngine({
    newId: () => `r-${(ids += 1)}`,
    // 默认那份钟一动不动，好让轮数和预算那几条不受时间影响。
    now: over.now ?? (async () => (tick += 0)),
    hostTools: () => over.hostTools ?? ["read", "search", "write", "run-command"],
    policyTools: () => over.policyTools ?? ["read", "search", "write", "run-command"],
    ...(over.reviewer === undefined ? {} : { reviewer: over.reviewer }),
    ...(over.unsettled === undefined ? {} : { unsettled: over.unsettled }),
  });
}

const ask = (over: Partial<RefineRequest> = {}): RefineRequest => ({
  artifactRef: ARTIFACT,
  parent: PARENT,
  wants: ["read", "search"],
  ...over,
});

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

const fail = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

describe("默认关：没打开时评审次数为零", () => {
  it("**没装评审者 → 一次都不派,而且当场失败**", async () => {
    const engine = bench();
    const error = await failure(() => engine.open(ask()));
    expect(error.code).toBe("REFINE_UNAVAILABLE");
    // 「未启用却声称已评审」是这一册的头号失败——所以这个数得数得出来。
    expect(engine.reviews).toBe(0);
  });

  it("**装了但没 open,也是零**", () => {
    const seen = watch();
    const engine = bench({ reviewer: reviewer({ watch: seen }) });
    expect(engine.reviews).toBe(0);
    expect(seen.calls).toEqual([]);
  });

  it("**建一个「在评审中」但永远等不到结果的会话更糟**——所以直接失败", async () => {
    const engine = bench();
    await failure(() => engine.open(ask()));
    expect(engine.get({ kind: "refine", id: "r-1", revision: 1 })).toBeUndefined();
  });
});

describe("权限岛：评审者不能比父亲更宽", () => {
  it("**只给求交之后剩下的那几样**", async () => {
    const seen = watch();
    const engine = bench({ reviewer: reviewer({ watch: seen }) });
    const session = await engine.open(ask({ wants: ["read", "search"] }));
    expect(session.permissions.tools).toEqual(["read", "search"]);
    expect(seen.calls[0]?.tools).toEqual(["read", "search"]);
  });

  it("**多要不会多给**：父亲没有的要不到", async () => {
    const engine = bench({ reviewer: reviewer() });
    const session = await engine.open(
      ask({
        parent: { tools: ["read"], network: { model: true, web: false } },
        wants: ["read", "write", "run-command"],
      }),
    );
    expect(session.permissions.tools).toEqual(["read"]);
  });

  it("**策略这一刻不放行的也拿不到**", async () => {
    const engine = bench({ reviewer: reviewer(), policyTools: ["read"] });
    const session = await engine.open(ask({ wants: ["read", "search"] }));
    expect(session.permissions.tools).toEqual(["read"]);
  });

  it("**Host 没有的也拿不到**", async () => {
    const engine = bench({ reviewer: reviewer(), hostTools: ["read"] });
    expect((await engine.open(ask({ wants: ["read", "search"] }))).permissions.tools).toEqual(["read"]);
  });

  it("**父亲没开的网,评审者开不了**", async () => {
    const engine = bench({ reviewer: reviewer() });
    const session = await engine.open(
      ask({ parent: { tools: ["read"], network: { model: false, web: false } }, wants: ["read"] }),
    );
    expect(session.permissions.network).toEqual({ model: false, web: false });
  });
});

describe("等待结果：wait ≠ 正确", () => {
  it("**结构化结果说过了才算过**", async () => {
    const engine = bench({ reviewer: reviewer({ verdicts: [{ passed: true, findings: [] }] }) });
    const session = await engine.open(ask());
    expect(session.state).toBe("passed");
    expect(engine.reviews).toBe(1);
  });

  it("**说没过就接着修再评**", async () => {
    const seen = watch();
    const engine = bench({
      reviewer: reviewer({
        watch: seen,
        verdicts: [
          { passed: false, findings: ["missing tests"] },
          { passed: false, findings: ["still missing tests"] },
          { passed: true, findings: [] },
        ],
      }),
    });
    const session = await engine.open(ask());
    expect(session.state).toBe("passed");
    expect(session.rounds.map((one) => one.round)).toEqual([1, 2, 3]);
    expect(seen.calls.map((one) => one.round)).toEqual([1, 2, 3]);
    // 每一轮的结论都留着，给人看，也给下一轮修。
    expect(session.rounds[0]?.verdict.findings).toEqual(["missing tests"]);
  });
});

describe("轮数与预算用完就交人", () => {
  it("**轮数用完还没过 → 交人,不是「就这样吧」**", async () => {
    const engine = bench({
      reviewer: reviewer({ verdicts: [{ passed: false, findings: ["a"] }, { passed: false, findings: ["b"] }] }),
    });
    const session = await engine.open(ask({ budget: { maxRounds: 2, maxSpend: 100, maxMillis: 60_000 } }));
    expect(session.state).toBe("handed-to-human");
    expect(session.why).toContain("2 round");
    expect(session.rounds).toHaveLength(2);
    expect(engine.reviews).toBe(2);
  });

  it("**预算用完就停,不再多花一轮**", async () => {
    const seen = watch();
    const engine = bench({
      reviewer: reviewer({
        watch: seen,
        spend: 40,
        verdicts: [
          { passed: false, findings: ["a"] },
          { passed: false, findings: ["b"] },
          { passed: false, findings: ["c"] },
        ],
      }),
    });
    const session = await engine.open(ask({ budget: { maxRounds: 5, maxSpend: 60, maxMillis: 60_000 } }));
    expect(session.state).toBe("handed-to-human");
    expect(session.spent).toBe(80);
    // 判在花完之后、下一轮之前：第三轮没派出去。
    expect(seen.calls).toHaveLength(2);
    expect(session.why).toContain("budget");
  });

  it("**过了就不管预算了**", async () => {
    const engine = bench({ reviewer: reviewer({ spend: 1_000 }) });
    const session = await engine.open(ask({ budget: { maxRounds: 3, maxSpend: 1, maxMillis: 60_000 } }));
    // 过了就是过了：不因为这一轮贵而改判。
    expect(session.state).toBe("passed");
  });

  it("**时间用完就停,和预算是两件事**", async () => {
    const seen = watch();
    let clock = 0;
    const engine = bench({
      // 一轮不花钱，但每一轮都过去很久——预算那一条永远不会响。
      reviewer: reviewer({
        watch: seen,
        spend: 0,
        verdicts: [
          { passed: false, findings: ["a"] },
          { passed: false, findings: ["b"] },
          { passed: false, findings: ["c"] },
        ],
      }),
      now: async () => (clock += 400),
    });
    const session = await engine.open(ask({ budget: { maxRounds: 9, maxSpend: 1_000, maxMillis: 500 } }));
    expect(session.state).toBe("handed-to-human");
    expect(session.why).toContain("ms limit");
    // 花的钱是零——只靠预算那一条的话，这次评审会一直评下去。
    expect(session.spent).toBe(0);
    expect(seen.calls.length).toBeLessThan(9);
  });

  it("**时间没用完就不因为它停**", async () => {
    const engine = bench({
      reviewer: reviewer({ verdicts: [{ passed: false, findings: ["a"] }, { passed: true, findings: [] }] }),
      now: async () => 0,
    });
    const session = await engine.open(ask({ budget: { maxRounds: 5, maxSpend: 100, maxMillis: 1 } }));
    expect(session.state).toBe("passed");
  });

  it("**零轮的配置不成立**", async () => {
    const engine = bench({ reviewer: reviewer() });
    expect(
      (await failure(() => engine.open(ask({ budget: { maxRounds: 0, maxSpend: 10, maxMillis: 60_000 } })))).code,
    ).toBe("REFINE_UNAVAILABLE");
    expect(engine.reviews).toBe(0);
  });
});

describe("取消：没评完的不算通过", () => {
  it("**开始之前取消 → 一次都不派**", async () => {
    const seen = watch();
    const engine = bench({ reviewer: reviewer({ watch: seen }) });
    const session = await engine.open(ask(), () => true);
    expect(session.state).toBe("cancelled");
    expect(seen.calls).toEqual([]);
    expect(engine.reviews).toBe(0);
  });

  it("**中途取消 → 不把产物标成已通过**", async () => {
    const seen = watch();
    let asked = 0;
    const engine = bench({
      reviewer: reviewer({ watch: seen, verdicts: [{ passed: false, findings: ["a"] }] }),
    });
    const session = await engine.open(ask({ budget: { maxRounds: 5, maxSpend: 100, maxMillis: 60_000 } }), () => (asked += 1) > 1);
    expect(session.state).toBe("cancelled");
    expect(session.state).not.toBe("passed");
    expect(seen.calls).toHaveLength(1);
    expect(session.why).toContain("not marked as reviewed");
  });
});

describe("未知副作用挡住自动再评", () => {
  it("**有一笔不知道做没做成 → 交人,不自己接着评**", async () => {
    const seen = watch();
    const engine = bench({ reviewer: reviewer({ watch: seen }), unsettled: () => 1 });
    const session = await engine.open(ask());
    expect(session.state).toBe("handed-to-human");
    expect(session.why).toContain("reconcile");
    // 审的会是一份说不清的产物，所以一次都不派。
    expect(seen.calls).toEqual([]);
    expect(engine.reviews).toBe(0);
  });

  it("**收口之后就接着评**", async () => {
    let open = 1;
    const engine = bench({
      reviewer: reviewer({ verdicts: [{ passed: false, findings: ["a"] }, { passed: true, findings: [] }] }),
      unsettled: () => open,
    });
    const first = await engine.open(ask());
    expect(first.state).toBe("handed-to-human");
    open = 0;
    expect((await engine.open(ask())).state).toBe("passed");
  });
});

describe("不得 self-accept", () => {
  it("**评审者不能当自己的批准门**", () => {
    const error = fail(() =>
      assertNotSelfAccepted({ reviewerSubject: "agent-7", approverSubject: "agent-7" }),
    );
    expect(error.code).toBe("REFINE_SELF_ACCEPTED");
    // 盖章的和被审的是同一个的话，「审过了」这三个字就没有任何信息。
    expect(error.safeMessage).toContain("different subject");
  });

  it("**换一个人盖章就行**", () => {
    expect(() =>
      assertNotSelfAccepted({ reviewerSubject: "agent-7", approverSubject: "person-1" }),
    ).not.toThrow();
  });
});

describe("两档不互相顶", () => {
  it("**打开隔离评审不改同轮那一档**", async () => {
    /*
     * 这一册**没有任何一个开关碰得到同轮校验**——它归 Agent，接线在
     * 别处。用例钉的是这个事实：整个模块的对外面只有 `reviews`、
     * `open`、`get`，没有一处能关掉同轮那一档。
     */
    const engine = bench({ reviewer: reviewer() });
    await engine.open(ask());
    expect(Object.keys(engine).sort()).toEqual(["get", "open", "reviews"]);
  });

  it("**没打开这一档也照样能有同轮校验**——关掉是合法配置,不是降级", async () => {
    const engine = bench();
    await failure(() => engine.open(ask()));
    // 这一册报不可用，不代表「这次 Run 没人审过」——那是另一档的事。
    expect(engine.reviews).toBe(0);
  });
});
