import { createPrologueError, fingerprintJson, type ExactRef } from "../../kernel/core/index.js";
import { isPlainRecord } from "../../host/core/index.js";
import type { Posture } from "./posture.js";
import type { ApprovalStance } from "./approval-policy.js";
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
  /** 这一次冻住的沙箱档位。 */
  readonly posture: Posture;
  /** 这一次冻住的审批档。 */
  readonly approval: ApprovalStance;
  /**
   * 内容指纹。**同样的规则同样的档位给同样的指纹**——两次 Run 批的
   * 是不是同一份，比一下就知道。
   */
  readonly fingerprint: string;
  readonly takenAtMs: number;
}

/** 读回来的快照是不是这个形状：带精确引用，规则是一串对象，档位是个对象，指纹和时间各是字符串和数。 */
export function isPolicySnapshot(value: unknown): value is PolicySnapshot {
  return (
    isPlainRecord(value) &&
    isPlainRecord(value.ref) &&
    value.ref.kind === "policy-snapshot" &&
    typeof value.ref.id === "string" &&
    typeof value.ref.revision === "number" &&
    Array.isArray(value.rules) &&
    value.rules.every(isPlainRecord) &&
    isPlainRecord(value.posture) &&
    typeof value.fingerprint === "string" &&
    typeof value.takenAtMs === "number"
  );
}

/** 快照落在哪。**不落盘就跨不了重启**，而审计正是事后的事。 */
export interface PolicySnapshotStore {
  save(snapshot: PolicySnapshot): Promise<void>;
  load(id: string): Promise<PolicySnapshot | undefined>;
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
  readonly approval: ApprovalStance;
  readonly takenAtMs: number;
  readonly mintRef: (id: string) => ExactRef<"policy-snapshot">;
}): PolicySnapshot {
  const rules = Object.freeze(input.rules.map((one) => Object.freeze({ ...one })));
  const posture = Object.freeze({ ...input.posture });
  const approval = Object.freeze({ ...input.approval });
  const fingerprint = fingerprintJson({ rules, posture, approval });
  return Object.freeze({
    // 引用**就是指纹**：同一份内容在哪儿冻都是同一个引用，
    // 而两次 Run 批的是不是同一份，看一眼引用就知道。
    ref: input.mintRef(fingerprint),
    rules,
    posture,
    approval,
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
