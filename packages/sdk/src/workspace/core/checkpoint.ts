import {
  createPrologueError,
  fingerprintText,
  type ClockReading,
  type ExactRef,
} from "../../kernel/core/index.js";
import type { CheckpointSummary, PrologueHost, RewindPreview } from "../../host/core/index.js";
import {
  pathSegments,
  stricter,
  type Effect,
  type EffectChain,
  type EffectGate,
  type EffectProposal,
  type PolicyOutcome,
} from "../../effect-policy/core/index.js";
import { isReadOnlyMetadata } from "./root.js";

/**
 * 一次待审回退的不可变载荷。经资源引用公开读取，不进 Effect 本身。
 *
 * JSON：`kind: "workspace-rewind"`、`version: 1`、rootRef、checkpointId、
 * 实际 sessionId/runId（没有就明确缺失）、previewFingerprint、可选
 * operationKey，以及每条路径 current/restored 的存在性与完整正文。
 */
export interface RewindReview {
  readonly kind: "workspace-rewind";
  readonly version: 1;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly checkpointId: string;
  readonly sessionId: string | undefined;
  readonly runId: string | undefined;
  readonly previewFingerprint: string;
  /**
   * 用户明确开始的这一次回退操作。不是 Run / Session / Checkpoint id。
   * 不给则没有这一栏，身份与旧签名相同。
   */
  readonly operationKey?: string;
  readonly files: readonly {
    readonly path: string;
    readonly current: { readonly exists: boolean; readonly text: string };
    readonly restored: { readonly exists: boolean; readonly text: string };
  }[];
}

/** 工作区按检查点回退之后的公开回执：恢复路径加上真实 Effect。 */
export interface WorkspaceRewindReceipt {
  readonly restored: readonly string[];
  readonly effectRef: ExactRef<"effect">;
}

function fingerprintOf(value: unknown): string {
  return fingerprintText(JSON.stringify(value));
}

function scopedSession(
  bound: string | undefined,
  requested: string | undefined,
): string | undefined {
  if (bound !== undefined) {
    if (requested !== undefined && requested !== bound) {
      throw createPrologueError(
        "CHECKPOINT_NOT_FOUND",
        "That checkpoint is not available for this session.",
      );
    }
    return bound;
  }
  return requested;
}

function reviewableFiles(preview: RewindPreview): RewindReview["files"] {
  return Object.freeze(
    preview.files.map((file) => {
      const contents = file.contents;
      if (
        contents === undefined ||
        typeof contents.current.exists !== "boolean" ||
        typeof contents.current.text !== "string" ||
        typeof contents.restored.exists !== "boolean" ||
        typeof contents.restored.text !== "string"
      ) {
        throw createPrologueError(
          "WORKSPACE_READ_FAILED",
          "This host cannot provide a reviewable rewind; nothing was written.",
        );
      }
      return Object.freeze({
        path: file.path,
        current: Object.freeze({ exists: contents.current.exists, text: contents.current.text }),
        restored: Object.freeze({ exists: contents.restored.exists, text: contents.restored.text }),
      });
    }),
  );
}

export function attachCheckpointMutations(input: {
  readonly host: PrologueHost;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly effects: EffectChain;
  readonly limits: { readonly mode: string; readonly mayMutateFiles: boolean };
  readonly canWrite: (relativePath: string) => boolean;
  readonly sessionId?: string;
  readonly runId?: () => string | undefined;
  readonly publishReview: (review: RewindReview) => Promise<ExactRef<"resource">>;
  readonly reviewMaxBytes: number;
  readonly gated: (
    proposal: EffectProposal,
    now: ClockReading,
    gate: EffectGate | undefined,
  ) => Promise<Effect>;
}): {
  checkpoints(sessionId?: string): Promise<readonly CheckpointSummary[]>;
  previewRewind(checkpointId: string): Promise<RewindPreview>;
  rewind(
    checkpointId: string,
    now: ClockReading,
    expectPreview?: string,
    gate?: EffectGate,
    operationKey?: string,
  ): Promise<WorkspaceRewindReceipt>;
} {
  const rootRef = input.rootRef;
  const boundSession = input.sessionId;

  const assertWritable = (path: string): void => {
    if (!input.limits.mayMutateFiles) {
      throw createPrologueError(
        "COMMAND_DENIED",
        `The "${input.limits.mode}" mode may not change files.`,
      );
    }
    if (!input.canWrite(path) || isReadOnlyMetadata(path)) {
      throw createPrologueError(
        "ROOT_PATH_PROTECTED",
        "That path is read-only on this authorized root.",
      );
    }
  };

  return {
    async checkpoints(sessionId) {
      const scoped = scopedSession(boundSession, sessionId);
      return input.host.listCheckpoints({
        rootRef,
        ...(scoped === undefined ? {} : { sessionId: scoped }),
      });
    },

    async previewRewind(checkpointId) {
      return input.host.previewRewind({
        rootRef,
        checkpointId,
        ...(boundSession === undefined ? {} : { sessionId: boundSession }),
      });
    },

    async rewind(checkpointId, now, expectPreview, gate, operationKey) {
      if (operationKey === "") {
        throw createPrologueError(
          "RUNTIME_OPTIONS_INVALID",
          "A rewind operation key may not be empty; nothing was written.",
        );
      }
      if (!input.limits.mayMutateFiles) {
        throw createPrologueError(
          "COMMAND_DENIED",
          `The "${input.limits.mode}" mode may not change files.`,
        );
      }
      const preview = await input.host.previewRewind({
        rootRef,
        checkpointId,
        includeContents: true,
        maxBytes: input.reviewMaxBytes,
        ...(boundSession === undefined ? {} : { sessionId: boundSession }),
      });
      if (expectPreview !== undefined && preview.fingerprint !== expectPreview) {
        throw createPrologueError(
          "CHECKPOINT_STALE",
          "The files changed since that rewind was previewed; nothing was written. Preview again.",
        );
      }
      const files = reviewableFiles(preview);
      for (const file of files) {
        assertWritable(file.path);
      }
      const runNow = input.runId?.();
      const review: RewindReview = Object.freeze({
        kind: "workspace-rewind",
        version: 1,
        rootRef,
        checkpointId,
        sessionId: preview.sessionId,
        runId: preview.runId,
        previewFingerprint: preview.fingerprint,
        files,
        ...(operationKey === undefined ? {} : { operationKey }),
      });
      const reviewRef = await input.publishReview(review);
      const inputFingerprint = fingerprintOf({
        kind: "rewind",
        root: rootRef.id,
        session: boundSession ?? null,
        checkpointId,
        originSession: preview.sessionId ?? null,
        originRun: preview.runId ?? null,
        preview: preview.fingerprint,
        files: files.map((file) => ({
          path: file.path,
          current: file.current,
          restored: file.restored,
        })),
        ...(runNow === undefined ? {} : { run: runNow }),
        ...(operationKey === undefined ? {} : { operationKey }),
      });
      const summary = `rewind to checkpoint ${checkpointId}`;
      let pathOutcome: PolicyOutcome | undefined;
      for (const file of files) {
        const decision = input.effects.evaluate({
          kind: "mutate-local",
          subject: { what: "path", segments: pathSegments(file.path) },
          summary,
          inputFingerprint,
        });
        pathOutcome = stricter(pathOutcome, decision.outcome);
      }
      const pathRestrict = pathOutcome === "allow" ? undefined : pathOutcome;
      const mergedRestrict = stricter(pathRestrict, gate?.restrict);
      const subjectPath = checkpointId;
      const userAwait = gate?.awaitApproval;
      const wrappedGate: EffectGate | undefined =
        gate === undefined && mergedRestrict === undefined
          ? undefined
          : {
              ...gate,
              ...(mergedRestrict === undefined ? {} : { restrict: mergedRestrict }),
              ...(userAwait === undefined
                ? {}
                : {
                    awaitApproval: async (waiting, at) => {
                      if (waiting.pending !== undefined && waiting.pending.state !== "open") {
                        return waiting;
                      }
                      return userAwait(waiting, at);
                    },
                  }),
            };
      const effect = await input.gated(
        {
          kind: "mutate-local",
          subject: { what: "path", segments: pathSegments(subjectPath) },
          summary,
          inputFingerprint,
          reviewRef,
        },
        now,
        wrappedGate,
      );
      /*
       * 同指纹只准备一次：prepare 会把已授权的那一笔原样交回。
       * 这一次更严的 deny 必须拦住派出，不能改那一笔、也不能另开一笔。
       */
      if (mergedRestrict === "deny") {
        throw createPrologueError(
          "POLICY_DENIED",
          "This rewind is denied by the current gate or policy; nothing was written.",
        );
      }
      let restored: readonly string[] = [];
      await input.effects.dispatch(effect.ref, {
        recheck: () =>
          input.limits.mayMutateFiles &&
          files.every((file) => input.canWrite(file.path) && !isReadOnlyMetadata(file.path)),
        run: async () => {
          restored = (
            await input.host.rewindToCheckpoint({
              rootRef,
              checkpointId,
              expectPreview: preview.fingerprint,
              ...(boundSession === undefined ? {} : { sessionId: boundSession }),
            })
          ).restored;
        },
      });
      return Object.freeze({ restored, effectRef: effect.ref });
    },
  };
}
