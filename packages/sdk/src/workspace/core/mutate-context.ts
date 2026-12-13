/**
 * **工作区写入口的共用底座。**
 *
 * 补丁、命令、交互进程、检查点各管各的状态；共用的只有这里这几样：授权根、「写盘那一刻是哪一次 Run」、归属、
 * 送一笔进链并在该等人时停在那儿，以及取消状态。各簇（`mutate-patch.ts`、`mutate-command.ts`、`checkpoint.ts`）只读它。
 */

import { createPathQueue } from "./patch.js";
import { createPrologueError, type ClockReading, type ExactRef } from "../../kernel/core/index.js";
import {
  freezeOrigin,
  type Effect,
  type EffectChain,
  type EffectGate,
  type EffectOrigin,
  type EffectProposal,
} from "../../effect-policy/core/index.js";
import type { WorkspaceMutatorInput } from "./mutate-contract.js";

type MutationBinding = "patch" | "command" | "applied";

/**
 * 补丁、命令、交互进程、检查点**共用**的那几样。
 *
 * 其余的状态都在各簇自己的工厂里：补丁的排队与租约、命令的前台 / 后台 / 停止原因记账、交互进程的名单。
 * 共用的只有这些：授权根、「写盘那一刻是哪一次 Run」、把归属带上、送一笔进链并在该等人时停在那儿，以及
 * 取消状态（补丁等租约和命令派出前都要看它，`abortForeground` 写它）。
 */
export interface MutatorContext {
  readonly input: WorkspaceMutatorInput;
  readonly rootRef: ExactRef<"authorized-root">;
  /** 写盘那一刻这是哪一次 Run。不给就是不属于任何一次。 */
  readonly runIdNow: () => string | undefined;
  readonly boundOrigin: (gate?: EffectGate) => EffectOrigin | undefined;
  readonly gated: (proposal: EffectProposal, now: ClockReading, gate: EffectGate | undefined,
    review?: () => Promise<ExactRef<"resource">>, assertCurrent?: () => void) => Promise<Effect>;
  readonly prepared: <T extends object>(plan: T, run: string | undefined, kind: MutationBinding) => T;
  readonly assertPrepared: (plan: object, kind: MutationBinding) => void;
  readonly gates: GateRunner;
  readonly withPaths: ReturnType<typeof createPathLeases>;
  readonly cancellation: AbortController;
}

// Take the in-memory queues before the Host leases. All writers share the same
// global ordering for moves and rewinds. Never occupy a lease during approval.
const PATCH_LEASE_MS = 30_000;

function createPathLeases(input: WorkspaceMutatorInput) {
  const queue = createPathQueue();
  const root = input.root.leaseKey ?? input.root.durableKey ?? input.root.ref.id;
  const timeoutMs = input.leaseWaitMs ?? 0;
  return async (paths: readonly string[], signal: AbortSignal, ref: ExactRef<"effect">, work: () => Promise<void>): Promise<boolean> => {
    const ordered = [...new Set(paths)].sort();
    let releaseFailed = false;
    const lock = async (index: number): Promise<void> => {
      if (signal.aborted) throw createPrologueError("CANCELLED", "Cancelled before a workspace write.");
      if (index < ordered.length) return queue.run(ordered[index]!, () => lock(index + 1));
      const acquired: string[] = [];
      try {
        for (const path of ordered) {
          if (signal.aborted) throw createPrologueError("CANCELLED", "Cancelled before a workspace write.");
          const resource = `patch:${root}:${path}`;
          const lease = timeoutMs > 0
            ? await input.host.waitLease({ resource, ttlMs: PATCH_LEASE_MS, timeoutMs, signal })
            : await input.host.acquireLease({ resource, ttlMs: PATCH_LEASE_MS });
          acquired.push(lease.id);
        }
        // A long queue on a later path may have exhausted an earlier lease.
        if (timeoutMs > 0) {
          for (const leaseId of acquired.slice(0, -1)) await input.host.renewLease({ leaseId, ttlMs: PATCH_LEASE_MS });
        }
        if (signal.aborted) throw createPrologueError("CANCELLED", "Cancelled while waiting for the workspace.");
        await work();
      } finally {
        for (const leaseId of acquired.reverse()) {
          try { await input.host.releaseLease(leaseId); } catch { releaseFailed = true; }
        }
      }
    };
    try { await lock(0); }
    catch (error) {
      // Ordinary lease contention leaves a proposal reusable. Explicit cancellation closes an unsent approval.
      if (signal.aborted && input.effects.get(ref)?.state === "authorized") await input.effects.cancel(ref);
      throw error;
    }
    return releaseFailed;
  };
}

export interface GateRunner {
  /** 把外层门包上一层「等的时候被取消就撤掉」。 */
  readonly gateFor: (gate: EffectGate | undefined, stopped: () => boolean) => EffectGate | undefined;
  /** 撤掉所有还在等人回答的 Effect；已派出或已取消的跳过。 */
  readonly cancelAwaiting: () => Promise<void>;
}

/**
 * 等人回答的那些 Effect 归一个 **set** 管，不再是一个变量。
 *
 * 前台、后台、交互三条路都可能同时停在审批上；共用一个变量的话，
 * 后一笔会盖掉前一笔，取消时只叫醒最后一个。
 */
export function createGateRunner(effects: Pick<EffectChain, "cancel">): GateRunner {
  const awaiting = new Set<ExactRef<"effect">>();
  return {
    gateFor(gate, stopped) {
      if (gate === undefined) {
        return undefined;
      }
      return {
        ...gate,
        awaitApproval: async (waiting, at) => {
          awaiting.add(waiting.ref);
          try {
            if (stopped()) return await effects.cancel(waiting.ref);
            const next = gate.awaitApproval !== undefined ? await gate.awaitApproval(waiting, at) : waiting;
            if (stopped() && next.state === "awaiting-approval") {
              return await effects.cancel(waiting.ref);
            }
            return next;
          } finally {
            awaiting.delete(waiting.ref);
          }
        },
      };
    },
    async cancelAwaiting() {
      for (const ref of [...awaiting]) {
        try {
          await effects.cancel(ref);
        } catch {
          // 已经派出或已经取消。取消意图仍然要送到 Host。
        }
      }
    },
  };
}

/** An approval covers the original write or command. A short display fingerprint cannot bind its content. */
export async function workspaceOperationKey(input: object): Promise<string> {
  const data = new TextEncoder().encode(JSON.stringify(input));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return "workspace-" + Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

export function createMutatorContext(input: WorkspaceMutatorInput): MutatorContext {
  const rootRef: ExactRef<"authorized-root"> = input.root.ref;
  /** 写盘那一刻这是哪一次 Run。不给就是不属于任何一次。 */
  const runIdNow = (): string | undefined => input.runId?.();

  /**
   * 这一笔的归属：门给的那份原样带过来（哪次工具调用、哪次模型调用、板上哪一步，只有经手那一层的门知道），
   * Session 与 Run 门没给时用这里的兜底。**不逐栏列举**：归属多一栏，这里不用跟着改；形状由 `freezeOrigin` 核，
   * 不合规就 `EFFECT_ORIGIN_INVALID`。没过门的调用（`changePath`、交互进程）只有兜底那两栏；一栏都没有就是没有。
   */
  const boundOrigin = (gate?: EffectGate): EffectOrigin | undefined => {
    const given = gate?.origin;
    const run = runIdNow();
    if ((run !== undefined && given?.run !== undefined && given.run !== run) ||
        (input.sessionId !== undefined && given?.session !== undefined && given.session !== input.sessionId)) {
      throw createPrologueError("EFFECT_NOT_AUTHORIZED", "This operation belongs to another Session or Run.");
    }
    return freezeOrigin({ ...given, session: input.sessionId ?? given?.session, run: run ?? given?.run });
  };
  const preparedRuns = new WeakMap<object, { run?: string | undefined; kind: MutationBinding }>();
  function prepared<T extends object>(plan: T, run: string | undefined, kind: MutationBinding): T {
    preparedRuns.set(plan, { kind, run });
    return Object.freeze(plan);
  }
  const assertPrepared = (plan: object, kind: MutationBinding): void => {
    input.assertActive?.();
    const binding = preparedRuns.get(plan);
    if (binding?.kind !== kind || binding.run !== runIdNow()) {
      throw createPrologueError("EFFECT_NOT_AUTHORIZED", "Use the original plan from this workspace and Run.");
    }
    // 一次落盘至多关联一项检查。同一个回执不能给另一个计划证明身份。
    if (kind === "applied") preparedRuns.delete(plan);
  };

  /**
   * 送一笔进链，该等人就停在那儿等。
   *
   * `gate` 是经手那一层递下来的。**这一笔只有这里准备一次**——过门的是
   * 这条路径、这条命令，那才是硬拒绝名单和路径规则比得上的形状。
   *
   * 等人**排在租约和排队之前**：租约的存活时长是按「一次写要多久」定
   * 的，不是按「一个人要想多久」定的，占着它等人会把别的进程堵到过期。
   */
  const gated = async (
    proposal: EffectProposal,
    now: ClockReading,
    gate: EffectGate | undefined,
    publish?: () => Promise<ExactRef<"resource">>,
    assertCurrent?: () => void,
  ): Promise<Effect> => {
    const origin = boundOrigin(gate);
    const effect = await input.effects.prepare(
      {
        ...proposal,
        ...(origin === undefined ? {} : { origin }),
        ...(gate?.approvalTtlMs === undefined ? {} : { approvalTtlMs: gate.approvalTtlMs }),
      },
      now,
      gate?.restrict,
      assertCurrent,
      publish && { publish, retainAllowed: input.retainAllowedReviews === true, discard: input.discardReview },
    );
    const validate = async (value: Effect) => {
      if (value.state === "authorized") {
        try { assertCurrent?.(); }
        catch (error) { await input.effects.cancel(value.ref); throw error; }
      }
      return value;
    };
    if (effect.state !== "awaiting-approval" || !gate?.awaitApproval) return validate(effect);
    const ref = { ...effect.ref };
    const result = await gate.awaitApproval(effect, now);
    const current = input.effects.get(ref);
    if (result.ref.kind !== ref.kind || result.ref.id !== ref.id || result.ref.revision !== ref.revision ||
        !current || result.state !== current.state) {
      throw createPrologueError("EFFECT_NOT_AUTHORIZED", "The decision must refer to the original operation.");
    }
    return validate(current);
  };

  // One signal per mutator covers leases, approval and the final handoff to the Host.
  const cancellation = new AbortController();
  /** 三条路（命令、交互、路径）共用一份等人中的 Effect 集合。 */
  const gates = createGateRunner(input.effects);

  return { input, rootRef, runIdNow, boundOrigin, gated, prepared, assertPrepared, gates, cancellation, withPaths: createPathLeases(input) };
}
