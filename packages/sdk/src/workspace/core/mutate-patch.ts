/**
 * **补丁与路径改动的实现。** 合同见 `mutate-contract.ts`，共用底座见 `mutate-context.ts`。
 */

import { substitute } from "./text-edits.js";
import { unifiedDiff } from "./patch.js";
import { createSecretScanner } from "./secrets.js";
import { checkScan, createPrologueError, scanInput } from "../../kernel/core/index.js";
import type { PatchReceipt, PathChangeReceipt } from "../../host/core/index.js";
import { pathSegments } from "../../effect-policy/core/index.js";
import { assertWorkspaceWritable } from "./root.js";
import { workspaceOperationKey, type MutatorContext } from "./mutate-context.js";
import type { PatchPlan, WorkspaceMutator } from "./mutate-contract.js";

/**
 * **补丁与路径改动：准备（磁盘写入为零）→ 过门 → 先排队再拿租约 → Host 复核基础内容 → 最多一次。**
 *
 * 删、挪也走同一条链：预览 → 批准 → 回执，不让模型去拼 `rm` / `mv`。排队挡同一个进程里的两笔，租约挡别的进程。
 */
export function attachPatchMutations(
  context: MutatorContext,
): Pick<WorkspaceMutator, "preparePatch" | "applyPatch" | "changePath"> {
  const { input, rootRef, runIdNow, gated, gates, cancellation } = context;
  const secrets = input.secrets ?? createSecretScanner();
  const freezePlan = async (plan: {
    readonly path: string;
    readonly baseExists: boolean;
    readonly baseText: string;
    readonly nextText: string;
    readonly runNow: string | undefined;
  }, signal: AbortSignal): Promise<PatchPlan> => {
    const { path, baseExists, baseText, nextText, runNow } = plan;
    const fingerprint = await scanInput(workspaceOperationKey({
      kind: "patch", root: rootRef, path, baseExists, baseText, nextText,
      ...(runNow === undefined ? {} : { run: runNow }),
    }), signal);
    checkScan(signal);
    let preview: PatchPlan["preview"] | undefined;
    return context.prepared({
      path, baseExists, baseText, nextText, fingerprint,
      get preview() { return preview ??= unifiedDiff({ path, before: baseText, after: nextText }); },
    }, runNow, "patch");
  };

  return {
    async preparePatch(request, callSignal): Promise<PatchPlan> {
      const runNow = runIdNow();
      const signals = [cancellation.signal];
      if (callSignal) signals.push(callSignal);
      if (secrets.signal) signals.push(secrets.signal);
      const signal = AbortSignal.any(signals);
      checkScan(signal);
      const { path } = request;
      assertWorkspaceWritable(input, path);
      // 读当前内容当基础。准备阶段**只读**。
      let baseText = "";
      let baseExists = false;
      let baseDigest: string | undefined;
      try {
        const held = await scanInput(input.host.readFile({ rootRef, path }), signal);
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
      checkScan(signal);
      // Exact edits are computed against this one host read, without marking the file
      // observed for an unrelated whole-file overwrite.
      const literal = !("nextText" in request);
      if (literal && !baseExists) throw createPrologueError("ROOT_NOT_FOUND", "The file to edit does not exist.");
      const nextText = literal ? substitute(baseText, request) : request.nextText;
      /*
       * 已有目标正文完全相同就是**无变化**：交回一份没有改动块的计划，不报错（`W-04`）——盘上已经是要的
       * 那一份，「写成这样」这件事已经成立。还不存在的文件写成空串仍是创建。
       * 无变化的计划送去 `applyPatch` 照样走同一条链（检查点、回执都是真的）；模型的 `write` / `edit` 见到无变化直接答「没变」，不送进链。
       */
      if (baseExists && baseText === nextText) {
        return freezePlan({ path, baseExists, baseText, nextText, runNow }, signal);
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
      if (!literal && baseExists && input.observed !== undefined) {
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
      const found = await secrets.findInAddedLines(baseText, nextText, signal);
      checkScan(signal);
      if (found !== undefined) {
        throw createPrologueError(
          "WORKSPACE_SECRET_DETECTED",
          `"${path}" line ${found.line} looks like a ${found.kind}; nothing was proposed or written. ` +
            "Keep secrets out of the project; the credential store holds them.",
        );
      }
      return freezePlan({ path, baseExists, baseText, nextText, runNow }, signal);
    },

    async applyPatch(plan, now, gate, callSignal) {
      const signal = callSignal ? AbortSignal.any([cancellation.signal, callSignal]) : cancellation.signal;
      if (signal.aborted) throw createPrologueError("CANCELLED", "The patch was cancelled before preparation.");
      context.assertPrepared(plan, "patch");
      assertWorkspaceWritable(input, plan.path);
      const publish = () => input.publishReview(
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
          summary: `Update ${plan.path}`,
          inputFingerprint: plan.fingerprint,
        },
        now,
        gates.gateFor(gate, () => signal.aborted),
        publish,
        () => {
          context.assertPrepared(plan, "patch");
          if (signal.aborted) throw createPrologueError("CANCELLED", "Cancelled before preparing the write.");
        },
      );
      if (signal.aborted) {
        if (effect.state === "awaiting-approval" || effect.state === "authorized") await input.effects.cancel(effect.ref);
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
      const appliedRun = runIdNow();
      let receipt: PatchReceipt | undefined;
      const leaseReleaseFailed = await context.withPaths([plan.path], signal, effect.ref, async () => {
        await input.effects.dispatch(effect.ref, {
          // Host 复核在它自己那一侧：applyPatch 会比对基础内容。
          // 这里只再确认一次档位没变。
          recheck: () => !signal.aborted && input.limits.mayMutateFiles && input.canWrite(plan.path),
          run: async () => {
            if (signal.aborted) {
              throw createPrologueError("CANCELLED", "This run was cancelled; the patch was not applied.");
            }
            context.assertPrepared(plan, "patch");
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
      });
      if (receipt === undefined) {
        throw createPrologueError("PATCH_APPLY_FAILED", "The patch produced no receipt.");
      }
      await input.onFileReceipt?.(effect.ref, receipt.checkpointId);
      if (leaseReleaseFailed) return { ...receipt, leaseReleaseFailed: true as const };
      return context.prepared({ ...receipt, path: plan.path }, appliedRun, "applied");
    },

    changePath: (plan, now, options) => changePathMutation(context, plan, now, options),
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
  { path, to }: { readonly path: string; readonly to?: string },
  now: Parameters<WorkspaceMutator["changePath"]>[1],
  options: Parameters<WorkspaceMutator["changePath"]>[2],
): Promise<PathChangeReceipt & { readonly leaseReleaseFailed?: true }> {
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
      inputFingerprint: await workspaceOperationKey({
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
    context.gates.gateFor(options?.gate, () => cancellation.signal.aborted),
  );
  if (cancellation.signal.aborted || effect.state === "cancelled") {
    if (effect.state === "awaiting-approval" || effect.state === "authorized") await input.effects.cancel(effect.ref);
    throw createPrologueError("CANCELLED", "This run was cancelled; the path change was not dispatched.");
  }
  if (effect.state === "denied" || effect.state === "awaiting-approval") {
    throw createPrologueError(
      "EFFECT_NOT_AUTHORIZED",
      `This effect is ${effect.state}; only an authorized effect may be dispatched.` +
        (effect.state === "denied"
          ? ` Policy blocked it: ${effect.decision.why ?? `the decision was "${effect.decision.reason}"`}`
          : ""),
    );
  }
  let receipt: PathChangeReceipt | undefined;
  const paths = to === undefined ? [path] : [path, to];
  const leaseReleaseFailed = await context.withPaths(paths, cancellation.signal, effect.ref, async () => {
    await input.effects.dispatch(effect.ref, {
      recheck: () =>
        !cancellation.signal.aborted &&
        input.limits.mayMutateFiles &&
        input.canWrite(path) &&
        (to === undefined || input.canWrite(to)),
      run: async () => {
        if (cancellation.signal.aborted) {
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
  });
  if (receipt === undefined) {
    throw createPrologueError("PATCH_APPLY_FAILED", "That path change produced no receipt.");
  }
  await input.onFileReceipt?.(effect.ref, receipt.checkpointId);
  return leaseReleaseFailed ? { ...receipt, leaseReleaseFailed: true } : receipt;
}
