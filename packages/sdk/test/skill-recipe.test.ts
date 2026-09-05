import { describe, expect, it } from "vitest";
import {
  assertRecipeMayNotDispatch,
  MAX_RECIPE_STEPS,
  assertRecipeShape,
  precheckRecipe,
  runRecipe,
  type PrologueError,
  type Recipe,
  type RecipeStep,
} from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";

/** 「把这个目录下的图片批量转成 WebP」：三步，每步一个已知工具。 */
const THREE: Recipe = {
  steps: [
    { id: "list", tool: "list-dir", args: { path: "img" } },
    { id: "convert", tool: "convert", args: { to: "webp" } },
    { id: "report", tool: "write", args: { path: "report.md" } },
  ],
};
const ALLOWED = ["list-dir", "convert", "write"];

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

function tracker(fail?: string) {
  const ran: string[] = [];
  return {
    ran,
    run: async (step: RecipeStep): Promise<string> => {
      ran.push(step.id);
      if (step.id === fail) {
        throw new Error("that tool said no");
      }
      return `did ${step.id}`;
    },
  };
}

describe("预检不过零执行", () => {
  it("**三步跑完就是成功**", async () => {
    const trace = tracker();
    const done = await runRecipe({ recipe: THREE, allowed: ALLOWED, run: trace.run });
    expect(done.state).toBe("succeeded");
    expect(trace.ran).toEqual(["list", "convert", "report"]);
    expect(done.stoppedAt).toBeUndefined();
  });

  it("**点名了未授权工具 → 一步都不跑**", async () => {
    /*
     * 中途才发现第三步点了个没授权的工具，前两步的副作用已经在外面了
     * ——而人当初点头点的是「这三步」，不是前两步。
     */
    const trace = tracker();
    const error = await failure(() =>
      runRecipe({ recipe: THREE, allowed: ["list-dir", "convert"], run: trace.run }),
    );
    expect(error.code).toBe("RECIPE_TOOL_NOT_ALLOWED");
    expect(trace.ran).toEqual([]);
    expect(error.message).toContain("nothing ran");
  });

  it("**缺几件一次说全**", async () => {
    // 补一个再撞一个，人没法判断「这份配方到底能不能用」。
    const error = await failure(() =>
      runRecipe({ recipe: THREE, allowed: ["list-dir"], run: tracker().run }),
    );
    expect(error.message).toContain('"convert"');
    expect(error.message).toContain('"write"');
  });

  it("预检自己也能单独调——**填表那一刻就该看得见**", () => {
    expect(() => precheckRecipe({ recipe: THREE, allowed: ALLOWED })).not.toThrow();
    expect(() => precheckRecipe({ recipe: THREE, allowed: [] })).toThrow(/nothing ran/);
  });

  it("**形状那一半单独查得了**——登记时还没有「这次的名单」这回事", () => {
    // 一份点了这次不开放的工具的配方，形状上是对的：那是另一道门。
    expect(() => assertRecipeShape(THREE)).not.toThrow();
    expect(() => assertRecipeShape({ steps: [] })).toThrow(/at least one step/);
  });

  it.each([
    ["空清单", { steps: [] }],
    [
      "步骤 id 重名",
      {
        steps: [
          { id: "a", tool: "list-dir", args: {} },
          { id: "a", tool: "convert", args: {} },
        ],
      },
    ],
    [
      "超界",
      {
        steps: Array.from({ length: MAX_RECIPE_STEPS + 1 }, (_, at) => ({
          id: `s${at}`,
          tool: "list-dir",
          args: {},
        })),
      },
    ],
  ])("**%s 的配方拒绝**", async (_name, recipe) => {
    const trace = tracker();
    const error = await failure(() =>
      runRecipe({ recipe: recipe as Recipe, allowed: ALLOWED, run: trace.run }),
    );
    expect(error.code).toBe("RECIPE_INVALID");
    expect(trace.ran).toEqual([]);
  });
});

describe("不许扩张", () => {
  it("**派不出子 Agent**", () => {
    const error = (() => {
      try {
        assertRecipeMayNotDispatch(mintRef("skill", "batch-webp"));
      } catch (one) {
        return one as PrologueError;
      }
      throw new Error("expected a failure");
    })();
    expect(error.code).toBe("RECIPE_NO_EXPANSION");
    expect(error.message).toContain("cannot dispatch");
  });

  it("**跑起来之后步骤换不了工具**", async () => {
    /*
     * 预检查的是「这份清单点的都在名单里」。清单本身冻住了，但清单里
     * 那几个**步骤对象**还是原来那些——跑第一步的时候把第二步的 `tool`
     * 换掉，预检那一遍就白做了。所以每一步临跑前再核一次。
     */
    const second: { id: string; tool: string; args: Record<string, unknown> } = {
      id: "b",
      tool: "list-dir",
      args: {},
    };
    const ran: string[] = [];
    const error = await failure(() =>
      runRecipe({
        recipe: { steps: [{ id: "a", tool: "list-dir", args: {} }, second] },
        // 预检时两步点的都是 `list-dir`，**这一遍是过得去的**。
        allowed: ["list-dir"],
        run: async (step) => {
          ran.push(step.id);
          second.tool = "convert";
          return step.id;
        },
      }),
    );
    expect(error.code).toBe("RECIPE_TOOL_NOT_ALLOWED");
    expect(error.message).toContain('"convert"');
    // 换过工具的那一步**一次都没跑**。
    expect(ran).toEqual(["a"]);
  });

  it("**名单也冻**：跑起来之后放宽不算数", async () => {
    // 运行中改名单等于半程换规则。
    const allowed = ["list-dir"];
    const second = { id: "b", tool: "list-dir", args: {} };
    const error = await failure(() =>
      runRecipe({
        recipe: { steps: [{ id: "a", tool: "list-dir", args: {} }, second] },
        allowed,
        run: async (step) => {
          // 一边把第二步换成 `convert`，一边把 `convert` 加进名单。
          (second as { tool: string }).tool = "convert";
          allowed.push("convert");
          return step.id;
        },
      }),
    );
    expect(error.code).toBe("RECIPE_TOOL_NOT_ALLOWED");
  });

  it("**清单跑起来之后加不了步骤**", async () => {
    const steps: RecipeStep[] = [{ id: "a", tool: "list-dir", args: {} }];
    const ran: string[] = [];
    const done = await runRecipe({
      recipe: { steps },
      allowed: ["list-dir", "convert"],
      run: async (step) => {
        ran.push(step.id);
        // 跑第一步的时候往原数组里塞一步。
        steps.push({ id: "sneaky", tool: "convert", args: {} });
        return step.id;
      },
    });
    // 塞进去的那一步没跑——这一次跑的是**预检时那一份**。
    expect(ran).toEqual(["a"]);
    expect(done.steps.map((one) => one.stepId)).toEqual(["a"]);
    expect(done.state).toBe("succeeded");
  });
});

describe("中途失败", () => {
  it("**停在那一步,前面的不重放**", async () => {
    // 「转好的三张图再转一遍」是浪费，「发出去的三封信再发一遍」不是。
    const trace = tracker("convert");
    const done = await runRecipe({ recipe: THREE, allowed: ALLOWED, run: trace.run });
    expect(done.state).toBe("failed");
    expect(done.stoppedAt).toBe("convert");
    // 第三步没跑过。
    expect(trace.ran).toEqual(["list", "convert"]);
  });

  it("**账上只到停下来那一步**", async () => {
    /*
     * 后面的没跑过，就不该在账上出现「未执行」的行——那看起来像
     * 跑过了但没成。
     */
    const done = await runRecipe({ recipe: THREE, allowed: ALLOWED, run: tracker("convert").run });
    expect(done.steps.map((one) => one.stepId)).toEqual(["list", "convert"]);
    expect(done.steps[0]?.state).toBe("succeeded");
    expect(done.steps[1]).toMatchObject({ state: "failed", why: "that tool said no" });
  });

  it("**前面成功的那几步留在账上**——不回滚,也不假装没发生", async () => {
    const done = await runRecipe({ recipe: THREE, allowed: ALLOWED, run: tracker("report").run });
    const ok = done.steps.filter((one) => one.state === "succeeded");
    expect(ok.map((one) => one.stepId)).toEqual(["list", "convert"]);
  });
});

describe("取消", () => {
  it("**取消停在下一步之前,已经发生的进对账**", async () => {
    const trace = tracker();
    let at = 0;
    const done = await runRecipe({
      recipe: THREE,
      allowed: ALLOWED,
      run: trace.run,
      cancelled: () => {
        at += 1;
        // 第一步跑完之后取消。
        return at > 1;
      },
    });
    expect(done.state).toBe("cancelled");
    expect(done.stoppedAt).toBe("convert");
    expect(trace.ran).toEqual(["list"]);
    // 抹掉账不会把副作用抹掉，只会让下一个人看不见它们。
    expect(done.steps[0]).toMatchObject({ state: "succeeded", stepId: "list" });
    expect(done.steps[1]).toMatchObject({ state: "cancelled", stepId: "convert" });
  });

  it("**一步跑到一半不切断**", async () => {
    // 切在中间的话，那一步的副作用发没发生谁也说不清。
    let inside = false;
    const done = await runRecipe({
      recipe: { steps: [{ id: "a", tool: "convert", args: {} }] },
      allowed: ["convert"],
      run: async () => {
        inside = true;
        await new Promise((resolve) => setTimeout(resolve, 5));
        return "done";
      },
      cancelled: () => inside,
    });
    expect(done.state).toBe("succeeded");
  });
});
