import { createPrologueError, isPrologueError, redactPublicText } from "../../kernel/core/index.js";
import { isUnknownWriteError } from "../../tool/core/index.js";

/**
 * 一种**没有开放循环**的 Skill：按钉死的步骤跑完就完了。
 *
 * 不拥有：Skill 定义、发现、一般调用、子 Agent。那几册管「一份 Skill
 * 长什么样、怎么展开进会话」；这一册只管**这一类不许有循环的怎么跑**。
 *
 * 「不许扩张」是**引擎强制的，不是靠提示词让模型自觉**——一段提示词
 * 挡不住一个决定要多跑一轮的模型，而这里连多跑一轮的入口都没有。
 */

/** 一步。**点名一个已登记工具**，参数当场写死。 */
export interface RecipeStep {
  readonly id: string;
  readonly tool: string;
  readonly args: Readonly<Record<string, unknown>>;
}

export interface Recipe {
  readonly steps: readonly RecipeStep[];
}

/** 一份配方最多几步。**有界**——一份没有上界的清单就是另一种循环。 */
export const MAX_RECIPE_STEPS = 64;

export type StepOutcome =
  | { readonly state: "succeeded"; readonly stepId: string; readonly text: string }
  | { readonly state: "failed"; readonly stepId: string; readonly why: string }
  | { readonly state: "cancelled"; readonly stepId: string };

export interface RecipeRun {
  readonly state: "succeeded" | "failed" | "cancelled";
  /**
   * 跑过的每一步。**只到停下来那一步为止**——后面的没跑过，
   * 就不该在这份账上出现「未执行」的行；那看起来像跑过了但没成。
   */
  readonly steps: readonly StepOutcome[];
  /** 停在哪一步。全部成功时没有。 */
  readonly stoppedAt?: string;
}

/**
 * 配方本身合不合规。**和「这次给不给这几件工具」无关。**
 *
 * 分开是因为这两件事发生在不同的时刻：形状在**登记时**就查得了，
 * 而工具名单要等到有人真的调它、这一次 Run 的名单冻住之后才存在。
 */
export function assertRecipeShape(recipe: Recipe): void {
  const steps = recipe.steps;
  if (steps.length === 0) {
    throw createPrologueError("RECIPE_INVALID", "A bounded recipe needs at least one step.");
  }
  if (steps.length > MAX_RECIPE_STEPS) {
    throw createPrologueError(
      "RECIPE_INVALID",
      `That recipe has ${steps.length} steps; the limit is ${MAX_RECIPE_STEPS}.`,
    );
  }
  const seen = new Set<string>();
  for (const step of steps) {
    if (seen.has(step.id)) {
      // 重名会让回执里的「停在哪一步」指向两个地方。
      throw createPrologueError("RECIPE_INVALID", `Two steps share the id "${step.id}".`);
    }
    seen.add(step.id);
  }
}

/**
 * 预检。
 *
 * **一步都还没跑的时候做完。** 中途才发现第三步点了个没授权的工具，
 * 前两步的副作用已经发生了——而人当初点头点的是「这三步」，不是前两步。
 */
export function precheckRecipe(input: {
  readonly recipe: Recipe;
  /** 这次 Run 真正开放的工具名单。**权限岛**。 */
  readonly allowed: readonly string[];
}): void {
  assertRecipeShape(input.recipe);
  const allowed = new Set(input.allowed);
  const missing = input.recipe.steps
    .filter((step) => !allowed.has(step.tool))
    .map((step) => step.tool);
  if (missing.length > 0) {
    /*
     * **整个配方拒绝，一步都不跑。**
     *
     * 一次说全所有缺的：人要决定「这份配方能不能用」，得看见它一共缺
     * 几件，而不是补一个再撞一个。
     */
    throw createPrologueError(
      "RECIPE_TOOL_NOT_ALLOWED",
      `This run does not allow ${[...new Set(missing)].map((one) => `"${one}"`).join(", ")}; the whole recipe was refused and nothing ran.`,
    );
  }
}

/** 跑一步。**每步仍走完整的门**——这个 Port 背后就是那套门。 */
export type StepRunner = (step: RecipeStep) => Promise<string>;

/**
 * 跑一份配方。
 *
 * 名单是**进来时那一份**，跑的过程中不再读——运行中改名单等于半程
 * 换规则，而这一类 Skill 的全部价值就是「跑的和批的是同一份」。
 */
export async function runRecipe(input: {
  readonly recipe: Recipe;
  readonly allowed: readonly string[];
  readonly run: StepRunner;
  /** 取消。**每步之间问一次**——一步跑到一半不切断。 */
  readonly cancelled?: () => boolean;
}): Promise<RecipeRun> {
  precheckRecipe({ recipe: input.recipe, allowed: input.allowed });
  /*
   * **清单和名单都在这里冻住。**
   *
   * 直接 `for...of input.recipe.steps` 会读活数组：跑第一步的时候往里
   * 塞一步，那一步就跟着跑了——「运行中不加步骤」当场没了，而且一段
   * 每次都往里塞的代码会把这个循环变成一个永不结束的循环。
   */
  const plan = Object.freeze([...input.recipe.steps]);
  const allowed = new Set(input.allowed);

  const steps: StepOutcome[] = [];
  for (const step of plan) {
    if (input.cancelled?.() === true) {
      /*
       * **已经发生的进对账。**
       *
       * 取消不回滚：前面几步的副作用已经在外面了，抹掉账不会把它们
       * 抹掉，只会让下一个人看不见它们。
       */
      steps.push({ state: "cancelled", stepId: step.id });
      return Object.freeze({
        state: "cancelled" as const,
        steps: Object.freeze(steps),
        stoppedAt: step.id,
      });
    }
    /*
     * **再核一次名单。**
     *
     * 预检查的是这份清单，这里查的是「这一步点的还是不是当初那件」。
     * 两处查的不是一回事：预检之后没人能往清单里加步骤，但一份被
     * 改写过的 `steps` 数组仍然可能带着别的工具进来。
     */
    if (!allowed.has(step.tool)) {
      throw createPrologueError(
        "RECIPE_TOOL_NOT_ALLOWED",
        `Step "${step.id}" names "${step.tool}", which this run does not allow.`,
      );
    }
    try {
      steps.push({ state: "succeeded", stepId: step.id, text: await input.run(step) });
    } catch (error) {
      /*
       * **对账未知写与取消不得吞掉（底线 #3/#4）。**
       *
       * 外部写已派出但结果未知（`EFFECT_RECONCILE_REQUIRED`）或运行已被取消（`CANCELLED`）
       * 必须原样抛回外层工具调用链与 Agent 循环，绝不能降级成普通失败回执让模型接着往下跑。
       */
      const code = isPrologueError(error)
        ? error.code
        : typeof error === "object" && error !== null
          ? (error as { code?: unknown }).code
          : undefined;
      if (isUnknownWriteError(error) || code === "EFFECT_RECONCILE_REQUIRED" || code === "CANCELLED") {
        throw error;
      }
      /*
       * **停在这一步,前面的不回滚也不重放。**
       *
       * 重放会把前面几步的副作用再做一遍——「转好的三张图再转一遍」
       * 是浪费，「发出去的三封信再发一遍」不是。
       */
      steps.push({
        state: "failed",
        stepId: step.id,
        why: redactPublicText(error instanceof Error ? error.message : String(error)),
      });
      return Object.freeze({
        state: "failed" as const,
        steps: Object.freeze(steps),
        stoppedAt: step.id,
      });
    }
  }
  return Object.freeze({ state: "succeeded" as const, steps: Object.freeze(steps) });
}
