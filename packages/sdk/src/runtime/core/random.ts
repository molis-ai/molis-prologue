import type { RandomSource } from "../../kernel/core/index.js";
/** Distinguish live instances across reopen, including hosts reusing the same process and deterministic test seed. */
export function newInstanceId(): string {
  return globalThis.crypto.randomUUID();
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
