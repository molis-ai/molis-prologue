/**
 * 随机源是一个口，不是一处直接调用。
 *
 * 领域模块**不得直取系统随机源**：退避抖动、临时 id 这些对外可见的
 * 东西必须能在同一颗种子下复现，否则测试证明不了退避行为。
 * 真实 Runtime 装系统源，测试装种子源。
 */
export interface RandomSource {
  /** `[0, 1)`。 */
  next(): number;
  /** `[0, bound)` 的整数。`bound` 必须是正整数。 */
  nextBelow(bound: number): number;
}

export function createSystemRandom(): RandomSource {
  return {
    next: () => Math.random(),
    nextBelow: (bound: number) => Math.floor(Math.random() * assertBound(bound)),
  };
}

/**
 * 可复现随机源。同一颗种子给出同一串数——这是完成门里
 * 「同一测试种子下抖动可复现」的落点。
 *
 * 用 mulberry32：短、无依赖、分布够用。它**不是密码学安全的**，
 * 只用于抖动和测试；密钥和 nonce 一律走 Host 的加密原语。
 */
export function createSeededRandom(seed: number): RandomSource {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let drawn = state;
    drawn = Math.imul(drawn ^ (drawn >>> 15), drawn | 1);
    drawn ^= drawn + Math.imul(drawn ^ (drawn >>> 7), drawn | 61);
    return ((drawn ^ (drawn >>> 14)) >>> 0) / 4294967296;
  };
  return { next, nextBelow: (bound: number) => Math.floor(next() * assertBound(bound)) };
}

function assertBound(bound: number): number {
  if (!Number.isInteger(bound) || bound < 1) {
    throw new Error("A random bound must be a positive integer.");
  }
  return bound;
}
