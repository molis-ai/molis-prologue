/**
 * **工作区的写入口：补丁与路径、命令与进程、检查点，装成一个 `WorkspaceMutator`。**
 *
 * 合同（公开形状）在 `mutate-contract.ts`；共用的底座在 `mutate-context.ts`；三簇各管各的状态：
 * 补丁与路径 `mutate-patch.ts`、命令与进程 `mutate-command.ts`、检查点 `checkpoint.ts`。这里只把它们接起来。
 */

import { attachCheckpointMutations } from "./checkpoint.js";
import type { WorkspaceMutator, WorkspaceMutatorInput } from "./mutate-contract.js";
import { createMutatorContext } from "./mutate-context.js";
import { attachPatchMutations } from "./mutate-patch.js";
import { attachCommandMutations } from "./mutate-command.js";

export type {
  CommandPlan,
  CommandReview,
  MutationLimits,
  PatchPlan,
  PatchReview,
  WorkspaceCommandProgress,
  WorkspaceCommandReceipt,
  WorkspaceCommandRecord,
  WorkspaceMutator,
  WorkspaceMutatorInput,
} from "./mutate-contract.js";
export type { DigestRewindReview, RewindReview, WorkspaceRewindReceipt } from "./checkpoint.js";
export { isNamedCommand } from "./mutate-contract.js";

export function createWorkspaceMutator(input: WorkspaceMutatorInput): WorkspaceMutator {
  const context = createMutatorContext(input);
  const { rootRef, gated } = context;
  const checkpointMutations = attachCheckpointMutations({
    host: input.host,
    withPaths: context.withPaths,
    rootRef,
    effects: input.effects,
    limits: input.limits,
    canWrite: input.canWrite,
    publishReview: (review) => input.publishReview(review),
    sessionRewind: input.sessionRewind === true,
    reviewMaxBytes: input.reviewMaxBytes,
    signal: context.cancellation.signal,
    gated: (proposal, now, gate) => gated(proposal, now, context.gates.gateFor(gate, () => context.cancellation.signal.aborted)),
    ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
    ...(input.runId === undefined ? {} : { runId: input.runId }),
  });

  return {
    ...attachPatchMutations(context),
    ...attachCommandMutations(context),
    checkpoints: checkpointMutations.checkpoints,
    previewRewind: checkpointMutations.previewRewind,
    rewind: checkpointMutations.rewind,
  };
}
