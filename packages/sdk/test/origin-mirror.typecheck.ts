import type { EffectOrigin } from "../src/effect-policy/core/index.js";
import type { ModelEvent } from "../src/index.js";

/**
 * `awaiting-input` 事件上的 `origin` 是 `EffectOrigin` 的**内联镜像**（`model/core/types.ts`）：`model` 不能反向依赖
 * `effect-policy`，所以那里没法直接写 `EffectOrigin`。`loop-state.ts` 把一个 `EffectOrigin` 放进这个事件，而结构类型
 * 只查一个方向——`EffectOrigin` 以后多一栏、镜像漏了，编译照过，事件上就悄悄少一栏。
 *
 * 这是一条类型层的门：两边的栏对不上，这个文件就编不过（`pnpm exec tsc -p tsconfig.typecheck.json --noEmit`）。
 * 分两层，缺一不可：
 *
 * - 两个方向都能赋值：同名的栏，类型要对得上。
 * - 栏的名字一一对应：**可选栏多一个，上面两个方向都看不出来**（缺的可选栏照样能赋值），所以名字要单独对。
 *   对不上时报错里的字面量类型就是多出来的那一栏的名字。
 */
type Mirror = NonNullable<Extract<ModelEvent, { readonly type: "awaiting-input" }>["origin"]>;

export const toMirror = (origin: EffectOrigin): Mirror => origin;
export const fromMirror = (mirror: Mirror): EffectOrigin => mirror;

type Expect<T extends true> = T;
/** 所有的栏 `A` 有、`B` 没有的：没有就是 `true`，有就是它们的名字。 */
type OnlyIn<A, B> = [Exclude<keyof A, keyof B>] extends [never] ? true : Exclude<keyof A, keyof B>;
type StepOf<T> = T extends { readonly step?: infer Step } ? NonNullable<Step> : never;

export type NoFieldMissingFromMirror = Expect<OnlyIn<EffectOrigin, Mirror>>;
export type NoFieldOnlyInMirror = Expect<OnlyIn<Mirror, EffectOrigin>>;
export type NoStepFieldMissingFromMirror = Expect<OnlyIn<StepOf<EffectOrigin>, StepOf<Mirror>>>;
export type NoStepFieldOnlyInMirror = Expect<OnlyIn<StepOf<Mirror>, StepOf<EffectOrigin>>>;
