import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";

/**
 * 把某一段执行交给另一种本机循环实现。
 *
 * 不拥有：自有循环、云沙箱产品、外部 Agent 连接器（以后）。
 *
 * **换后端换不掉门。** 策略、沙箱、审批、审计仍在原处——换的是「谁来
 * 编排这一轮」，不是「要不要过那几道门」。净室笔记里「不学换后端就
 * 跳过审批」说的就是它。
 *
 * 缺适配时**自有循环照跑**，但选了一台不在的后端是**明确失败**，不是
 * 悄悄回落——回落之后一切看起来正常，直到有人发现那段执行根本没交给
 * 他以为的那一边。
 */

/**
 * 后端的种类。**闭集。**
 *
 * `cloud-sandbox` 在集合里但**第一版不实现**：留着这个名字，是为了让
 * 「云沙箱」这条路有一个说得出口的拒绝，而不是一个没人认得的字符串。
 */
export type HarnessKind = "builtin" | "external" | "cloud-sandbox";

/**
 * 一台执行后端。**App 或插件提供**，SDK 自己只带内置那一份循环。
 *
 * 泛型参数是那份循环的类型：这一册不认识 Agent 循环长什么样（认识了
 * 就成环），装配根把真的那一份的类型填进来。
 */
export interface Harness<L = unknown> {
  readonly name: string;
  readonly kind: HarnessKind;
  /**
   * 这一台现在在不在。
   *
   * **能力真相**：外部二进制没装、版本对不上、许可证过期——一律照实
   * 说不在。不在就是不在，选它就失败。
   */
  available(): boolean;
  /**
   * 把这个 Session 上属于本后端的状态清掉。
   *
   * **换后端时叫。** 两套后端各记一半的会话状态就是混跑：一边以为
   * 上一轮说过什么，另一边从头开始，而人看到的是一条连续的对话。
   */
  resetSession(sessionRef: ExactRef<"session">): Promise<void>;
  /** 这一段执行由谁驱动。**同一套门**——策略、沙箱、审批、审计都在外面。 */
  readonly loop: L;
}

/** 这次 Run 用哪一台。**冻进 Run**，中途换不了。 */
export interface HarnessChoice<L = unknown> {
  readonly name: string;
  readonly kind: HarnessKind;
  readonly loop: L;
}

/** 内置那一份叫什么。**这个名字是保留的**，注册不进来。 */
export const BUILTIN_HARNESS = "builtin";

export interface HarnessRegistry<L = unknown> {
  /**
   * 装一台。
   *
   * **云沙箱当场拒**：第一版不实现云，而一个「注册上了但永远不可用」
   * 的后端比一句明确的拒绝更难查。
   */
  register(harness: Harness<L>): void;
  list(): readonly { readonly name: string; readonly kind: HarnessKind; readonly available: boolean }[];
  /**
   * 这个 Session 现在用哪一台。**没选过就是内置那一份。**
   */
  currentFor(sessionRef: ExactRef<"session">): string;
  /**
   * 给这个 Session 选一台。
   *
   * **换台时先把旧那台在这个 Session 上的状态清掉**，清不掉就整个失败
   * ——留着一半旧状态就是混跑。选一台不在的：**失败，副作用为零**。
   */
  select(input: { readonly sessionRef: ExactRef<"session">; readonly name: string }): Promise<void>;
  /**
   * 冻住这一轮用哪一台。
   *
   * 在开 Run 的那一刻算一次，之后这一轮就认它。**这里再核一次在不在**
   * ——选的时候在，开跑的时候可能已经不在了。
   */
  freeze(sessionRef: ExactRef<"session">, builtin: L): HarnessChoice<L>;
}

export function createHarnessRegistry<L>(): HarnessRegistry<L> {
  const held = new Map<string, Harness<L>>();
  /** 每个 Session 选了哪一台。**没选过的不在表里**，那就是内置。 */
  const chosen = new Map<string, string>();

  const mustHave = (name: string): Harness<L> => {
    const found = held.get(name);
    if (found === undefined) {
      throw createPrologueError(
        "RUNTIME_OPTIONS_INVALID",
        `There is no execution harness called "${name}"; nothing was delegated.`,
      );
    }
    return found;
  };

  return {
    register(harness): void {
      if (harness.name === BUILTIN_HARNESS) {
        throw createPrologueError(
          "RUNTIME_OPTIONS_INVALID",
          `"${BUILTIN_HARNESS}" is the built-in loop's name and cannot be taken by an adapter.`,
        );
      }
      if (harness.kind === "cloud-sandbox") {
        /*
         * **云沙箱是后置的口子，不是一台能装的后端。**
         *
         * 收下它然后永远报不可用的话，人会去查网络、查凭证、查配额，
         * 而事实是这一版根本没写那一段。
         */
        throw createPrologueError(
          "RUNTIME_OPTIONS_INVALID",
          "Cloud sandbox harnesses are deferred; this version runs work on this machine only.",
        );
      }
      if (held.has(harness.name)) {
        throw createPrologueError(
          "RUNTIME_OPTIONS_INVALID",
          `An execution harness called "${harness.name}" is already installed.`,
        );
      }
      held.set(harness.name, harness);
    },

    list(): readonly { readonly name: string; readonly kind: HarnessKind; readonly available: boolean }[] {
      return Object.freeze(
        [...held.values()].map((one) => ({
          name: one.name,
          kind: one.kind,
          // **照实报。** 装上了不等于用得了。
          available: one.available(),
        })),
      );
    },

    currentFor(sessionRef): string {
      return chosen.get(sessionRef.id) ?? BUILTIN_HARNESS;
    },

    async select({ sessionRef, name }): Promise<void> {
      const now = chosen.get(sessionRef.id) ?? BUILTIN_HARNESS;
      if (name !== BUILTIN_HARNESS) {
        const next = mustHave(name);
        if (!next.available()) {
          /*
           * **不在就失败，一个字节都不动。**
           *
           * 「先记下来，用的时候再说」的话，这个 Session 会带着一个指向
           * 不存在后端的选择往下走，而那一刻已经在一轮 Run 的中间了。
           */
          throw createPrologueError(
            "RUNTIME_OPTIONS_INVALID",
            `The "${name}" harness is not available on this machine; nothing was delegated and the session was not changed.`,
          );
        }
      }
      if (now === name) {
        return;
      }
      const old = held.get(now);
      if (old !== undefined) {
        /*
         * **先清旧的，清不掉就整个失败。**
         *
         * 清了一半就换过去的话，旧那台还记着半条对话——下一次它被选
         * 回来，会接着那半条往下说，而中间发生过什么它并不知道。
         */
        await old.resetSession(sessionRef);
      }
      if (name === BUILTIN_HARNESS) {
        chosen.delete(sessionRef.id);
        return;
      }
      chosen.set(sessionRef.id, name);
    },

    freeze(sessionRef, builtin): HarnessChoice<L> {
      const name = chosen.get(sessionRef.id) ?? BUILTIN_HARNESS;
      if (name === BUILTIN_HARNESS) {
        // **不装外部适配时自有循环照跑**，而且不依赖任何外部二进制。
        return { name: BUILTIN_HARNESS, kind: "builtin", loop: builtin };
      }
      const one = mustHave(name);
      if (!one.available()) {
        /*
         * 选的时候在，开跑的时候不在了。
         *
         * **不回落到内置那一份。** 回落之后这一轮看起来正常跑完了，
         * 而人以为它是那台外部后端跑的——「外部后端不可用还假装已执行」
         * 正是这一册那条失败。
         */
        throw createPrologueError(
          "RUNTIME_OPTIONS_INVALID",
          `The "${name}" harness became unavailable; nothing was run and the built-in loop was not silently used instead.`,
        );
      }
      return { name: one.name, kind: one.kind, loop: one.loop };
    },
  };
}
