import {
  createPrologueError,
  fingerprintJson,
  type ClockReading,
  type ExactRef,
} from "../../kernel/core/index.js";
import type { CheckpointSummary, PrologueHost, RewindPreview } from "../../host/core/index.js";
import {
  freezeOrigin,
  pathSegments,
  stricter,
  type Effect,
  type EffectChain,
  type EffectGate,
  type EffectProposal,
  type PolicyOutcome,
} from "../../effect-policy/core/index.js";
import { assertWorkspaceWritable, isReadOnlyMetadata } from "./root.js";
import { WORKSPACE_REWIND_KIND } from "./resource-kinds.js";

/**
 * 一次待审回退的不可变载荷。经资源引用公开读取，不进 Effect 本身。
 *
 * JSON：`kind: "workspace-rewind"`、`version: 1`、rootRef、checkpointId、
 * 实际 sessionId/runId（没有就明确缺失）、previewFingerprint、可选
 * operationKey，以及每条路径 current/restored 的存在性与完整正文。
 */
export interface RewindReview {
  readonly kind: typeof WORKSPACE_REWIND_KIND;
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
type RewindDigestSide =
  | { readonly exists: false }
  | { readonly exists: true; readonly byteLength: number; readonly digest: string };

/** Explicit byte review only. No text is fabricated for a binary or over-limit file. */
export interface DigestRewindReview extends Omit<RewindReview, "version" | "files"> {
  readonly version: 2;
  readonly format: "sha256";
  readonly files: readonly {
    readonly path: string;
    readonly current: RewindDigestSide;
    readonly restored: RewindDigestSide;
  }[];
}

function digestSide(length: number | null | undefined, digest: string | undefined): RewindDigestSide {
  if (length === null && digest === undefined) return Object.freeze({ exists: false });
  if (typeof length === "number" && Number.isSafeInteger(length) && length >= 0 &&
      typeof digest === "string" && /^[a-f0-9]{64}$/.test(digest)) {
    return Object.freeze({ exists: true, byteLength: length, digest });
  }
  throw createPrologueError("WORKSPACE_READ_FAILED", "The host cannot verify both sides of this rewind; nothing was written.");
}

function digestFiles(preview: RewindPreview): DigestRewindReview["files"] {
  return Object.freeze(preview.files.map(file => Object.freeze({
    path: file.path,
    current: digestSide(file.byteLengths?.current, file.current),
    restored: digestSide(file.byteLengths?.restored, file.restored),
  })));
}

export interface WorkspaceRewindReceipt {
  readonly leaseReleaseFailed?: true;
  readonly restored: readonly string[];
  readonly effectRef: ExactRef<"effect">;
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
  readonly withPaths: import("./mutate-context.js").MutatorContext["withPaths"];
  readonly signal: AbortSignal;
  readonly host: PrologueHost;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly effects: EffectChain;
  readonly limits: { readonly mode: string; readonly mayMutateFiles: boolean };
  readonly canWrite: (relativePath: string) => boolean;
  readonly sessionId?: string;
  readonly runId?: () => string | undefined;
  readonly publishReview: (review: RewindReview | DigestRewindReview) => Promise<ExactRef<"resource">>;
  readonly sessionRewind: boolean;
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
    /** Defaults to full text. Digest mode requires a version 2 review consumer. */
    reviewMode?: "text" | "digest",
  ): Promise<WorkspaceRewindReceipt>;
} {
  const rootRef = input.rootRef;
  const assertActive = (): void => {
    if (input.signal.aborted) throw createPrologueError("CANCELLED", "This run was cancelled; nothing was restored.");
  };
  const boundSession = input.sessionId;
  // Each Session preview and confirmation owns a fresh mutator. Earlier
  // checkpoints in the same batch see the preceding restore as their current
  // side. Retain only those encoded sizes, never the contents.
  const restoredSizes = input.sessionRewind ? new Map<string, number>() : undefined;
  const readPreview = (checkpointId: string, text: boolean) => input.host.previewRewind({
    rootRef, checkpointId,
    ...(text && { includeContents: true, maxBytes: input.reviewMaxBytes }),
    ...(boundSession === undefined ? {} : { sessionId: boundSession }),
  });
  const reviewHeader = (preview: RewindPreview, operationKey?: string) => ({
    kind: WORKSPACE_REWIND_KIND, rootRef, checkpointId: preview.checkpointId,
    sessionId: preview.sessionId, runId: preview.runId, previewFingerprint: preview.fingerprint,
    ...(operationKey === undefined ? {} : { operationKey }),
  } as const);



  return {
    async checkpoints(sessionId) {
      const scoped = scopedSession(boundSession, sessionId);
      return input.host.listCheckpoints({
        rootRef,
        ...(scoped === undefined ? {} : { sessionId: scoped }),
      });
    },

    async previewRewind(checkpointId) {
      const preview = await readPreview(checkpointId, restoredSizes !== undefined);
      if (!restoredSizes) return preview;
      const files = reviewableFiles(preview);
      const encodedSize = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).byteLength;
      let size = encodedSize({ ...reviewHeader(preview), version: 1, files });
      for (const file of files) {
        const prior = restoredSizes.get(file.path);
        if (prior !== undefined) size += prior - encodedSize(file.current);
        restoredSizes.set(file.path, encodedSize(file.restored));
      }
      if (size > input.reviewMaxBytes) {
        throw createPrologueError("RESOURCE_LIMIT_EXCEEDED", "A rewind review exceeds the resource budget. No files were changed.");
      }
      return { ...preview, files: preview.files.map(({ path, current, restored }) => ({ path, current, restored })) };
    },

    async rewind(checkpointId, now, expectPreview, gate, operationKey, reviewMode = "text") {
      assertActive();
      if (reviewMode !== "text" && reviewMode !== "digest") {
        throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A rewind review must request text or digests.");
      }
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
      const preview = await readPreview(checkpointId, reviewMode === "text");
      if (expectPreview !== undefined && preview.fingerprint !== expectPreview) {
        throw createPrologueError(
          "CHECKPOINT_STALE",
          "The files changed since that rewind was previewed; nothing was written. Preview again.",
        );
      }
      if (preview.checkpointId !== checkpointId || !preview.files.length ||
          (boundSession !== undefined && preview.sessionId !== boundSession) || !preview.fingerprint) {
        throw createPrologueError("WORKSPACE_READ_FAILED", "The host returned an incomplete or unrelated rewind preview.");
      }
      for (const file of preview.files) assertWorkspaceWritable(input, file.path);
      const runNow = input.runId?.();
      const common = reviewHeader(preview, operationKey);
      const review: RewindReview | DigestRewindReview = reviewMode === "digest"
        ? Object.freeze({ ...common, version: 2, format: "sha256", files: digestFiles(preview) })
        : Object.freeze({ ...common, version: 1, files: reviewableFiles(preview) });
      const { files } = review;
      const reviewRef = await input.publishReview(review);
      const inputFingerprint = fingerprintJson({
        kind: "rewind",
        root: rootRef.id,
        session: boundSession ?? null,
        checkpointId,
        originSession: preview.sessionId ?? null,
        originRun: preview.runId ?? null,
        preview: preview.fingerprint,
        version: review.version,
        files,
        ...(runNow === undefined ? {} : { run: runNow }),
        ...(operationKey === undefined ? {} : { operationKey }),
      });
      const summary = `rewind to checkpoint ${checkpointId}`;
      const evalOrigin = freezeOrigin({
        ...gate?.origin,
        session: gate?.origin?.session ?? boundSession,
        run: gate?.origin?.run ?? runNow,
      });
      let pathOutcome: PolicyOutcome | undefined;
      for (const file of files) {
        const decision = input.effects.evaluate({
          kind: "local_write",
          subject: { what: "path", segments: pathSegments(file.path) },
          summary,
          inputFingerprint,
          ...(evalOrigin === undefined ? {} : { origin: evalOrigin }),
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
      assertActive();
      const effect = await input.gated(
        {
          kind: "local_write",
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
      if (input.signal.aborted && (effect.state === "awaiting-approval" || effect.state === "authorized")) await input.effects.cancel(effect.ref);
      assertActive();
      let restored: readonly string[] = [];
      if (effect.state === "awaiting-approval" || effect.state === "denied" || effect.state === "cancelled") {
        throw createPrologueError("EFFECT_NOT_AUTHORIZED", "This rewind is not authorized.");
      }
      const leaseReleaseFailed = await input.withPaths(files.map(file => file.path), input.signal, effect.ref, async () => {
        await input.effects.dispatch(effect.ref, {
          recheck: () =>
            !input.signal.aborted && input.limits.mayMutateFiles &&
            files.every((file) => input.canWrite(file.path) && !isReadOnlyMetadata(file.path)),
          run: async () => {
            assertActive();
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
      });
      return Object.freeze({ restored, effectRef: effect.ref, ...(leaseReleaseFailed && { leaseReleaseFailed: true as const }) });
    },
  };
}
