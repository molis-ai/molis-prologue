import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { Posture } from "./posture.js";
import type { PolicyRule } from "./rules.js";

/**
 * 一次 Run **真正生效**的权限求交结果，写成一份可寻址的快照。
 *
 * 事后能核「当时批的是这一份」。规则只活在内存里的话，一次审计
 * 问到「那天批的是什么」，答案只能靠猜——而规则从那天起已经改过
 * 三次了。
 *
 * 和 `rules` 的分工：那一册管**怎么算**，这一册管**算完之后那一份
 * 怎么钉住**。
 */
export interface PolicySnapshot {
  readonly ref: ExactRef<"policy-snapshot">;
  /** 求交之后真正生效的那几条，按顺序。 */
  readonly rules: readonly PolicyRule[];
  /** 这一次冻住的两轴档位。 */
  readonly posture: Posture;
  /**
   * 内容指纹。**同样的规则同样的档位给同样的指纹**——两次 Run 批的
   * 是不是同一份，比一下就知道。
   */
  readonly fingerprint: string;
  readonly takenAtMs: number;
}

/** 快照落在哪。**不落盘就跨不了重启**，而审计正是事后的事。 */
export interface PolicySnapshotStore {
  save(snapshot: PolicySnapshot): Promise<void>;
  load(id: string): Promise<PolicySnapshot | undefined>;
}

/** 便宜且确定的指纹。这里要的是「是不是同一份」，不是密码学强度。 */
function fingerprintOf(value: unknown): string {
  const text = JSON.stringify(value);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * 冻一份。
 *
 * **Run 开始时写一次，Run 期间不许改**——中途改规则影响的是下一次
 * Run。一次跑到一半权限被换掉的 Run，事后没有任何办法说清它到底
 * 是按哪一份跑的。
 */
export function freezePolicy(input: {
  readonly rules: readonly PolicyRule[];
  readonly posture: Posture;
  readonly takenAtMs: number;
  readonly mintRef: (id: string) => ExactRef<"policy-snapshot">;
}): PolicySnapshot {
  const rules = Object.freeze(input.rules.map((one) => Object.freeze({ ...one })));
  const posture = Object.freeze({ ...input.posture });
  const fingerprint = fingerprintOf({ rules, posture });
  return Object.freeze({
    // 引用**就是指纹**：同一份内容在哪儿冻都是同一个引用，
    // 而两次 Run 批的是不是同一份，看一眼引用就知道。
    ref: input.mintRef(fingerprint),
    rules,
    posture,
    fingerprint,
    takenAtMs: input.takenAtMs,
  });
}

/**
 * 落盘之后取回来。
 *
 * **取不到就是取不到**，不返回一份空的：一份空快照看起来像「当时
 * 什么都没批」，而实际上是这份记录丢了。
 */
export async function loadPolicySnapshot(
  store: PolicySnapshotStore,
  id: string,
): Promise<PolicySnapshot> {
  const held = await store.load(id);
  if (held === undefined) {
    throw createPrologueError(
      "POLICY_SNAPSHOT_NOT_FOUND",
      `There is no policy snapshot "${id}"; what was approved back then cannot be shown.`,
    );
  }
  return held;
}
