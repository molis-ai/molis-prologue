/**
 * 随机源是一个口，不是一处直接调用。
 *
 * 领域模块**不得直取系统随机源**：退避抖动、临时 id 这些对外可见的
 * 东西必须能在同一颗种子下复现，否则测试证明不了退避行为。
 * 真实 Runtime 装系统源，测试装种子源。
 *
 * **口在 kernel，实现在 runtime。** 放这里是因为它是全模块共用的那点
 * 共同语言：`model` 的退避抖动要用它，而 `runtime` 的默认里又带着退避
 * 策略——口留在 runtime 的话，这两个模块就互相依赖成一个环。
 */
export interface RandomSource {
  /** `[0, 1)`。 */
  next(): number;
  /** `[0, bound)` 的整数。`bound` 必须是正整数。 */
  nextBelow(bound: number): number;
}

