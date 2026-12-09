/**
 * **补丁与路径改动的实现。** 合同见 `mutate-contract.ts`，共用底座见 `mutate-context.ts`。
 */

import { createPathQueue, unifiedDiff } from "./patch.js";
import { createSecretScanner } from "./secrets.js";
import { createPrologueError, fingerprintJson } from "../../kernel/core/index.js";
import type { PatchReceipt, PathChangeReceipt } from "../../host/core/index.js";
import { pathSegments } from "../../effect-policy/core/index.js";
import { assertWorkspaceWritable, MAX_LARGE_READ } from "./root.js";
import type { MutatorContext } from "./mutate-context.js";
import type { PatchPlan, WorkspaceMutator } from "./mutate-contract.js";

/**
 * 一次补丁的租约有多长。
 *
 * 按「一次写要多久」定，不按「一个人要想多久」定：租约是给写那一
 * 瞬间用的，人在界面上纠结的那几分钟不该把文件锁着。崩溃留下的那份
 * 到点自动失效，别的窗口等这么久就够了。
 */
const PATCH_LEASE_MS = 30_000;

/**
 * **补丁与路径改动：准备（磁盘写入为零）→ 过门 → 先排队再拿租约 → Host 复核基础内容 → 最多一次。**
 *
 * 删、挪也走同一条链：预览 → 批准 → 回执，不让模型去拼 `rm` / `mv`。排队挡同一个进程里的两笔，租约挡别的进程。
 */
export function attachPatchMutations(
  context: MutatorContext,
): Pick<WorkspaceMutator, "preparePatch" | "applyPatch" | "changePath"> {
  const { input, rootRef, runIdNow, gated, gates, cancellation } = context;
  const leaseWaitMs = input.leaseWaitMs ?? 0;
  const secrets = input.secrets ?? createSecretScanner();
  /** 同一路径上的写按顺序排队。**进程内那一半**，跨进程要租约。 */
  const queue = createPathQueue();
  const freezePlan = (plan: {
    readonly path: string;
    readonly baseExists: boolean;
    readonly baseText: string;
    readonly nextText: string;
    readonly runNow: string | undefined;
  }): PatchPlan => {
    const { path, baseExists, baseText, nextText, runNow } = plan;
    return Object.freeze({
      path,
      baseExists,
      baseText,
      nextText,
      preview: unifiedDiff({ path, before: baseText, after: nextText }),
      fingerprint: fingerprintJson({
        kind: "patch",
        root: rootRef.id,
        path,
        baseExists,
        baseText,
        nextText,
        ...(runNow === undefined ? {} : { run: runNow }),
      }),
    });
  };

  return {
    async preparePatch({ path, nextText }): Promise<PatchPlan> {
      assertWorkspaceWritable(input, path);
      // 读当前内容当基础。准备阶段**只读**。
      let baseText = "";
      let baseExists = false;
      let baseDigest: string | undefined;
      try {
        // The base is only diffed, never shown whole, so a file up to 2MB can be changed.
        const held = await input.host.readFile({ rootRef, path, maxBytes: MAX_LARGE_READ });
        baseText = held.text;
        baseDigest = held.digest;
        baseExists = true;
      } catch (error) {
        const code = (error as { code?: unknown } | undefined)?.code;
        if (code !== "ROOT_NOT_FOUND") {
          throw error;
        }
        // 只有「找不到」才是不存在。读失败不是缺失，不能当成新建。
      }
      /*
       * 已有目标正文完全相同就是**无变化**：交回一份没有改动块的计划，不报错（`W-04`）——盘上已经是要的
       * 那一份，「写成这样」这件事已经成立。还不存在的文件写成空串仍是创建。
       * 无变化的计划送去 `applyPatch` 照样走同一条链（检查点、回执都是真的）；模型的 `write` / `edit` 见到无变化直接答「没变」，不送进链。
       */
      if (baseExists && baseText === nextText) {
        return freezePlan({ path, baseExists, baseText, nextText, runNow: runIdNow() });
      }
      /*
       * **二进制在上面那次读就已经被拒了。**
       *
       * Host 的 `readFile` 探不出编码就失败（`WORKSPACE_READ_FAILED`），
       * 所以走到这里的一定是文本。这里不再判一遍——多一道读不出差别的
       * 检查，下一个人只会以为 Host 那道不可靠。
       */
      /*
       * **改已有文件前必须先看过当前这一版。**
       *
       * 没看过就写，等于凭记忆改文件——而模型的「记忆」可能是上一次
       * 会话、另一个分支、或者干脆是它编的。新建文件不在此列：还不
       * 存在的东西没什么可看的。空文件也是已有文件。
       */
      if (baseExists && input.observed !== undefined) {
        const seen = input.observed.seen(path);
        if (seen === undefined) {
          throw createPrologueError(
            "WORKSPACE_NOT_OBSERVED",
            `Read "${path}" before changing it; nothing was written.`,
          );
        }
        if (seen !== baseDigest) {
          // 看过一版旧的之后文件被别人改了。和没看过一样危险。
          throw createPrologueError(
            "WORKSPACE_NOT_OBSERVED",
            `"${path}" changed since it was read; read it again before changing it.`,
          );
        }
      }
      /*
       * **写前扫密钥，只扫这一笔新加的行。** 扫中就在这里停：没有预览、
       * 没有待审资源、磁盘一个字节不动。错误里只有路径、种类、行号——
       * 把匹配到的那段再抄进错误，等于把密钥送进事件账和模型上下文。
       */
      const found = secrets.findInAddedLines(baseText, nextText);
      if (found !== undefined) {
        throw createPrologueError(
          "WORKSPACE_SECRET_DETECTED",
          `"${path}" line ${found.line} looks like a ${found.kind}; nothing was proposed or written. ` +
            "Keep secrets out of the project; the credential store holds them.",
        );
      }
      return freezePlan({ path, baseExists, baseText, nextText, runNow: runIdNow() });
    },

    async applyPatch(plan, now, gate): Promise<PatchReceipt> {
      assertWorkspaceWritable(input, plan.path);
      const reviewRef = await input.publishReview(
        Object.freeze({
          kind: "workspace-patch",
          version: 1,
          rootRef,
          path: plan.path,
          baseExists: plan.baseExists,
          baseText: plan.baseText,
          nextText: plan.nextText,
          preview: plan.preview,
        }),
      );
      const effect = await gated(
        {
          kind: "local_write",
          subject: { what: "path", segments: pathSegments(plan.path) },
          summary: `${plan.preview.hunks.length} hunk(s) in ${plan.path}`,
          inputFingerprint: plan.fingerprint,
          reviewRef,
        },
        now,
        gates.gateFor(gate, () => cancellation.aborted),
      );
      if (cancellation.aborted) {
        if (effect.state === "awaiting-approval") await input.effects.cancel(effect.ref);
        throw createPrologueError("CANCELLED", "This run was cancelled; the patch was not applied.");
      }
      if (effect.state === "cancelled" || effect.state === "denied" || effect.state === "awaiting-approval") {
        throw createPrologueError(
          "EFFECT_NOT_AUTHORIZED",
          `This effect is ${effect.state}; only an authorized effect may be dispatched.` +
            (effect.state === "denied"
              ? ` Policy blocked it: ${effect.decision.why ?? `the decision was "${effect.decision.reason}"`}`
              : ""),
        );
      }
      let receipt: PatchReceipt | undefined;
      /*
       * **先排队，再拿租约。**
       *
       * 顺序有讲究：排队挡的是同一个进程里的两笔，租约挡的是别的
       * 进程。反过来的话，同一个进程里的第二笔会立刻撞上自己刚拿到
       * 的租约——而它本该排在后面等一等。
       */
      await queue.run(plan.path, async () => {
        /*
         * 跨进程那一半靠租约。两个窗口各自一个进程，那时排队各排各的，
         * 谁也不知道对方在写。租约由 Host 记，所以「谁占着」这件事在
         * 进程之外也成立。
         *
         * 拿不到就是**别人正在改这个文件**——报出来让人等，不覆盖。
         * App 配了 `leaseWaitMs` 就登记排队、轮到再写：排队解决的是
         * 「瞬时撞上」，不是「合并冲突」——等到之后 Host 仍核基础内容。
         */
        const leaseRootKey = input.root.leaseKey ?? input.root.durableKey ?? rootRef.id;
        const resource = `patch:${leaseRootKey}:${plan.path}`;
        const lease =
          leaseWaitMs > 0
            ? await input.host.waitLease({
                resource,
                ttlMs: PATCH_LEASE_MS,
                timeoutMs: leaseWaitMs,
                signal: cancellation.controller.signal,
              })
            : await input.host.acquireLease({ resource, ttlMs: PATCH_LEASE_MS });
        try {
          await input.effects.dispatch(effect.ref, {
            // Host 复核在它自己那一侧：applyPatch 会比对基础内容。
            // 这里只再确认一次档位没变。
            recheck: () => !cancellation.aborted && input.limits.mayMutateFiles && input.canWrite(plan.path),
            run: async () => {
              const runNow = runIdNow();
              receipt = await input.host.applyPatch({
                rootRef,
                path: plan.path,
                baseExists: plan.baseExists,
                baseText: plan.baseText,
                nextText: plan.nextText,
                // 检查点按 Session 隔离。不给就是没有归属——**不编一个**，
                // 编出来的归属会让人回退到别的会话的改动上。
                ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
                ...(runNow === undefined ? {} : { runId: runNow }),
              });
            },
          });
        } finally {
          // 写完就放开。**不放的话下一次要等到过期**，而过期时长是按
          // 「一次写要多久」定的，不是按「一个人要想多久」定的。
          await input.host.releaseLease(lease.id);
        }
      });
      if (receipt === undefined) {
        throw createPrologueError("PATCH_APPLY_FAILED", "The patch produced no receipt.");
      }
      return receipt;
    },

    changePath: (plan, now, options) => changePathMutation(context, queue, plan, now, options),
  };
}

/**
 * 删 / 挪一条路径。**和补丁同一条链**：先准备、再等人、最后才动盘。
 *
 * 从 `attachPatchMutations` 里抽出来，是因为它是一段独立的用例，
 * 不是装配；工厂只留补丁的排队和租约。
 */
async function changePathMutation(
  context: MutatorContext,
  queue: ReturnType<typeof createPathQueue>,
  { path, to }: { readonly path: string; readonly to?: string },
  now: Parameters<WorkspaceMutator["changePath"]>[1],
  options: Parameters<WorkspaceMutator["changePath"]>[2],
): Promise<PathChangeReceipt> {
  const { input, rootRef, runIdNow, boundOrigin, gated, cancellation } = context;
  assertWorkspaceWritable(input, path);
  if (to !== undefined) {
    // 挪过去那一头**也要能写**。只核来源的话，一次移动就成了往只读区域写东西的办法。
    assertWorkspaceWritable(input, to);
  }
  const origin = boundOrigin(options?.gate);
  const runNow = runIdNow();
  const segments =
    to === undefined
      ? pathSegments(path)
      : Object.freeze([...pathSegments(path), ...pathSegments(to)]);
  const effect = await gated(
    {
      kind: "local_write",
      subject: { what: "path", segments },
      summary: to === undefined ? `delete ${path}` : `move ${path} to ${to}`,
      inputFingerprint: fingerprintJson({
        kind: "change-path",
        root: rootRef.id,
        ...(runNow === undefined ? {} : { run: runNow }),
        operation: input.newId(),
        path,
        to,
      }),
      ...(origin === undefined ? {} : { origin }),
    },
    now,
    context.gates.gateFor(options?.gate, () => cancellation.aborted),
  );
  if (cancellation.aborted || effect.state === "cancelled") {
    if (effect.state === "awaiting-approval") await input.effects.cancel(effect.ref);
    throw createPrologueError("CANCELLED", "This run was cancelled; the path change was not dispatched.");
  }
  const leaseWaitMs = input.leaseWaitMs ?? 0;
  // 按字典序锁定涉及的路径（含源与目标），防止并发 A→B 与 B→A 发生 AB-BA 死锁。
  const lockedPaths =
    to === undefined || to === path
      ? [path]
      : [path, to].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const runQueued = (index: number, work: () => Promise<void>): Promise<void> =>
    index >= lockedPaths.length
      ? work()
      : queue.run(lockedPaths[index]!, () => runQueued(index + 1, work));
  let receipt: PathChangeReceipt | undefined;
  await runQueued(0, async () => {
    const acquired: string[] = [];
    const leaseRootKey = input.root.leaseKey ?? input.root.durableKey ?? rootRef.id;
    try {
      for (const targetPath of lockedPaths) {
        const resource = `patch:${leaseRootKey}:${targetPath}`;
        const lease =
          leaseWaitMs > 0
            ? await input.host.waitLease({
                resource,
                ttlMs: PATCH_LEASE_MS,
                timeoutMs: leaseWaitMs,
                signal: cancellation.controller.signal,
              })
            : await input.host.acquireLease({ resource, ttlMs: PATCH_LEASE_MS });
        acquired.push(lease.id);
      }
      await input.effects.dispatch(effect.ref, {
        recheck: () =>
          !cancellation.aborted &&
          input.limits.mayMutateFiles &&
          input.canWrite(path) &&
          (to === undefined || input.canWrite(to)),
        run: async () => {
          if (cancellation.aborted) {
            throw createPrologueError("CANCELLED", "This run was cancelled; the path change was not dispatched.");
          }
          const runNow = runIdNow();
          receipt = await input.host.changePath({
            rootRef,
            path,
            ...(to === undefined ? {} : { to }),
            // 删和移也要带归属，否则按 Session 列不到、回退也回不了。
            ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
            ...(runNow === undefined ? {} : { runId: runNow }),
          });
        },
      });
    } finally {
      for (let i = acquired.length - 1; i >= 0; i -= 1) {
        await input.host.releaseLease(acquired[i]!);
      }
    }
  });
  if (receipt === undefined) {
    throw createPrologueError("PATCH_APPLY_FAILED", "That path change produced no receipt.");
  }
  return receipt;
}
