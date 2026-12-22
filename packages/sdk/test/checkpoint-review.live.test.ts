import { effectOwner, openForInspection } from "./support/storage-inspection.js";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  type ExactRef,
  type PolicyRule,
  type PrologueError,
  type RewindReview,
  type Runtime,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const OLD = "one\n";
const NEW = "two\n";
const ALLOW: PolicyRule[] = [{ source: "user", effect: "allow", kinds: ["local_write"] }];
const ASK: PolicyRule[] = [{ source: "user", effect: "ask", match: { what: "path", under: [] } }];

let project: string;
let store: string;
const extra: string[] = [];

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "cp-review-"));
  store = mkdtempSync(join(tmpdir(), "cp-review-store-"));
  writeFileSync(join(project, "a.ts"), OLD);
});

afterEach(() => {
  for (const dir of [project, store, ...extra.splice(0)]) {
    try {
      chmodSync(join(dir, "locked"), 0o755);
    } catch {
      // cleanup best-effort
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

async function ready(
  rules: readonly PolicyRule[] = ALLOW,
  options: { maxBytes?: number; host?: ReturnType<typeof createNodeHost> } = {},
) {
  const host = options.host ?? createNodeHost({ storageRoot: store });
  const runtime = await openForInspection({
    app: APP,
    host,
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    require: ["workspace.read", "workspace.write"],
    rules,
    ...(options.maxBytes === undefined
      ? {}
      : { config: { resource: { publish: { maxBytes: options.maxBytes } } } }),
  });
  const root = await runtime.workspace.authorize({ path: project });
  return { runtime, root, now: await runtime.readClock(), host };
}

async function publishedText(runtime: Runtime, ref: ExactRef<"resource">): Promise<string> {
  const handle = runtime.resources.inspect(ref);
  if (handle === undefined) {
    throw new Error("review resource unavailable");
  }
  const parts: Uint8Array[] = [];
  let offset = 0;
  for (;;) {
    const chunk = await runtime.resources.readChunk(ref, offset);
    parts.push(chunk.bytes);
    offset += chunk.bytes.byteLength;
    if (chunk.done) {
      break;
    }
    if (offset > handle.byteLength) {
      throw new Error("review read exceeded declared length");
    }
  }
  if (offset !== handle.byteLength) {
    throw new Error(`incomplete review: got ${offset}, declared ${handle.byteLength}`);
  }
  const bytes = new Uint8Array(offset);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

async function readReview(runtime: Runtime, ref: ExactRef<"effect">): Promise<RewindReview> {
  const effect = runtime.effects.get(ref);
  if (effect?.proposal.reviewRef === undefined) {
    throw new Error("waiting effect has no reviewRef");
  }
  return JSON.parse(await publishedText(runtime, effect.proposal.reviewRef)) as RewindReview;
}

const onDisk = (name = "a.ts"): string => readFileSync(join(project, name), "utf8");

function approveGate(runtime: Runtime, now: Awaited<ReturnType<Runtime["readClock"]>>) {
  return {
    awaitApproval: async (effect: NonNullable<ReturnType<Runtime["effects"]["get"]>>) => {
      if (effect.pending === undefined) {
        throw new Error("missing pending");
      }
      await runtime.effects.answer(effect.pending.ref, { kind: "effect-approval", answer: "allow" });
      return runtime.effects.get(effect.ref)!;
    },
  };
}

describe("能完整审查并正确批准的检查点回退", () => {
  it("awaitApproval 能逐字读出完整两端正文；批准前零写入，批准后磁盘与 Review 一致", async () => {
    const { runtime, root, now } = await ready(ASK);
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: NEW });
    await mutator.applyPatch(plan, now, approveGate(runtime, now));
    const id = (await mutator.checkpoints())[0]!.checkpointId;
    const preview = await mutator.previewRewind(id);

    const receipt = await mutator.rewind(id, now, preview.fingerprint, {
      awaitApproval: async (effect) => {
        expect(onDisk()).toBe(NEW);
        const review = await readReview(runtime, effect.ref);
        expect(review.kind).toBe("workspace-rewind");
        expect(review.version).toBe(1);
        expect(review.checkpointId).toBe(id);
        expect(review.rootRef.id).toBe(root.ref.id);
        expect(review.previewFingerprint).toBe(preview.fingerprint);
        expect(review.operationKey).toBeUndefined();
        expect(review.runId).toBeUndefined();
        expect(review.files).toHaveLength(1);
        expect(review.files[0]?.path).toBe("a.ts");
        expect(review.files[0]?.current.exists).toBe(true);
        expect(review.files[0]?.current.text).toBe(NEW);
        expect(review.files[0]?.restored.exists).toBe(true);
        expect(review.files[0]?.restored.text).toBe(OLD);
        expect(effect.proposal.summary).not.toContain(OLD);
        expect(effect.proposal.summary).not.toContain(NEW);
        if (effect.pending === undefined) {
          throw new Error("missing pending");
        }
        await runtime.effects.answer(effect.pending.ref, { kind: "effect-approval", answer: "allow" });
        return runtime.effects.get(effect.ref)!;
      },
    });
    expect(onDisk()).toBe(OLD);
    expect(receipt.restored).toEqual(["a.ts"]);
    expect(runtime.effects.get(receipt.effectRef)?.state).toBe("completed");
    await runtime.shutdown();
  });

  it("拒绝、取消、过期、缺完整内容和超限均零目标写入", async () => {
    const denied = await ready(ASK);
    const denyMutator = denied.runtime.createMutator({ rootRef: denied.root.ref, mode: "build" });
    const denyPlan = await denyMutator.preparePatch({ path: "a.ts", nextText: NEW });
    await denyMutator.applyPatch(denyPlan, denied.now, approveGate(denied.runtime, denied.now));
    const denyId = (await denyMutator.checkpoints())[0]!.checkpointId;
    const denyPreview = await denyMutator.previewRewind(denyId);
    const denyError = await failure(() =>
      denyMutator.rewind(denyId, denied.now, denyPreview.fingerprint, {
        awaitApproval: async (effect) => {
          if (effect.pending === undefined) {
            throw new Error("missing pending");
          }
          await denied.runtime.effects.answer(effect.pending.ref, { kind: "effect-approval", answer: "deny" });
          return denied.runtime.effects.get(effect.ref)!;
        },
      }),
    );
    expect(denyError).toMatchObject({ code: "EFFECT_NOT_AUTHORIZED", deniedBy: "person" });
    expect(onDisk()).toBe(NEW);
    await denied.runtime.shutdown();

    writeFileSync(join(project, "a.ts"), OLD);
    const cancelled = await ready(ASK);
    const cancelMutator = cancelled.runtime.createMutator({ rootRef: cancelled.root.ref, mode: "build" });
    const cancelPlan = await cancelMutator.preparePatch({ path: "a.ts", nextText: NEW });
    await cancelMutator.applyPatch(cancelPlan, cancelled.now, approveGate(cancelled.runtime, cancelled.now));
    const cancelId = (await cancelMutator.checkpoints())[0]!.checkpointId;
    const cancelPreview = await cancelMutator.previewRewind(cancelId);
    const cancelError = await failure(() =>
      cancelMutator.rewind(cancelId, cancelled.now, cancelPreview.fingerprint, {
        awaitApproval: async (effect) => cancelled.runtime.effects.cancel(effect.ref),
      }),
    );
    expect(cancelError.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(onDisk()).toBe(NEW);
    await cancelled.runtime.shutdown();

    writeFileSync(join(project, "a.ts"), OLD);
    const expired = await ready(ASK);
    const expireMutator = expired.runtime.createMutator({ rootRef: expired.root.ref, mode: "build" });
    const expirePlan = await expireMutator.preparePatch({ path: "a.ts", nextText: NEW });
    await expireMutator.applyPatch(expirePlan, expired.now, approveGate(expired.runtime, expired.now));
    const expireId = (await expireMutator.checkpoints())[0]!.checkpointId;
    const expirePreview = await expireMutator.previewRewind(expireId);
    const expireError = await failure(() =>
      expireMutator.rewind(expireId, expired.now, expirePreview.fingerprint, {
        approvalTtlMs: 1,
        awaitApproval: async (effect, at) =>
          effectOwner(expired.runtime).whenSettled(effect.ref, {
            wallTimeMs: at.wallTimeMs + 20,
            monotonicMs: at.monotonicMs + 20,
          }),
      }),
    );
    expect(["EFFECT_NOT_AUTHORIZED", "PENDING_EXPIRED"]).toContain(expireError.code);
    expect(onDisk()).toBe(NEW);
    await expired.runtime.shutdown();

    writeFileSync(join(project, "a.ts"), OLD);
    const inner = createNodeHost({ storageRoot: store });
    const stripped = {
      ...inner,
      previewRewind: async (input: Parameters<typeof inner.previewRewind>[0]) => {
        const preview = await inner.previewRewind(input);
        return {
          ...preview,
          files: preview.files.map((file) => ({
            path: file.path,
            current: file.current,
            restored: file.restored,
          })),
        };
      },
    };
    const missing = await ready(ALLOW, { host: stripped });
    const missingMutator = missing.runtime.createMutator({ rootRef: missing.root.ref, mode: "build" });
    const missingPlan = await missingMutator.preparePatch({ path: "a.ts", nextText: NEW });
    await missingMutator.applyPatch(missingPlan, missing.now);
    const missingId = (await missingMutator.checkpoints())[0]!.checkpointId;
    const missingError = await failure(() => missingMutator.rewind(missingId, missing.now));
    await expect(missingMutator.rewind(missingId, missing.now, undefined, undefined, undefined, "digest"))
      .rejects.toMatchObject({ code: "WORKSPACE_READ_FAILED" });
    expect(missingError.code).toBe("WORKSPACE_READ_FAILED");
    expect(onDisk()).toBe(NEW);
    await missing.runtime.shutdown();

    writeFileSync(join(project, "a.ts"), `${"x".repeat(80)}\n`);
    const limited = await ready(ALLOW, { maxBytes: 32 });
    const limitedMutator = limited.runtime.createMutator({ rootRef: limited.root.ref, mode: "build" });
    const limitedReceipt = await limitedMutator.changePath({ path: "a.ts" }, limited.now);
    expect(existsSync(join(project, "a.ts"))).toBe(false);
    const limitedError = await failure(() =>
      limitedMutator.rewind(limitedReceipt.checkpointId, limited.now),
    );
    expect(["WORKSPACE_TOO_LARGE", "RESOURCE_LIMIT_EXCEEDED"]).toContain(limitedError.code);
    expect(existsSync(join(project, "a.ts"))).toBe(false);
    await limited.runtime.shutdown();
  });

  it("空文件、新建回退为删除、删除回退为恢复不混淆", async () => {
    writeFileSync(join(project, "empty.txt"), "");
    const { runtime, root, now, host } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const filled = await mutator.preparePatch({ path: "empty.txt", nextText: "filled\n" });
    expect(filled.baseExists).toBe(true);
    await mutator.applyPatch(filled, now);
    const emptyId = (await mutator.checkpoints()).find((one) => one.paths.includes("empty.txt"))!
      .checkpointId;
    const emptyPreview = await mutator.previewRewind(emptyId);
    const emptyFull = await host.previewRewind({
      rootRef: root.ref,
      checkpointId: emptyId,
      includeContents: true,
      maxBytes: 8 * 1024 * 1024,
    });
    expect(emptyFull.files[0]?.contents?.current.exists).toBe(true);
    expect(emptyFull.files[0]?.contents?.current.text).toBe("filled\n");
    expect(emptyFull.files[0]?.contents?.restored.exists).toBe(true);
    expect(emptyFull.files[0]?.contents?.restored.text).toBe("");
    await mutator.rewind(emptyId, now, emptyPreview.fingerprint);
    expect(onDisk("empty.txt")).toBe("");

    const created = await mutator.preparePatch({ path: "blank.txt", nextText: "made\n" });
    expect(created.baseExists).toBe(false);
    await mutator.applyPatch(created, now);
    const createId = (await mutator.checkpoints()).find((one) => one.paths.includes("blank.txt"))!
      .checkpointId;
    const createFull = await host.previewRewind({
      rootRef: root.ref,
      checkpointId: createId,
      includeContents: true,
      maxBytes: 8 * 1024 * 1024,
    });
    expect(createFull.files[0]?.contents?.current.exists).toBe(true);
    expect(createFull.files[0]?.contents?.restored.exists).toBe(false);
    expect(createFull.files[0]?.contents?.restored.text).toBe("");
    await mutator.rewind(createId, now);
    expect(existsSync(join(project, "blank.txt"))).toBe(false);

    const deleted = await mutator.changePath({ path: "a.ts" }, now);
    const deleteFull = await host.previewRewind({
      rootRef: root.ref,
      checkpointId: deleted.checkpointId,
      includeContents: true,
      maxBytes: 8 * 1024 * 1024,
    });
    expect(deleteFull.files[0]?.contents?.current.exists).toBe(false);
    expect(deleteFull.files[0]?.contents?.current.text).toBe("");
    expect(deleteFull.files[0]?.contents?.restored.exists).toBe(true);
    expect(deleteFull.files[0]?.contents?.restored.text).toBe(OLD);
    await mutator.rewind(deleted.checkpointId, now);
    expect(onDisk()).toBe(OLD);
    await runtime.shutdown();
  });

  it("旧批准后外部改动必须新提案；相同操作再次派出不重复写入", async () => {
    const { runtime, root, now } = await ready(ASK);
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: NEW });
    await mutator.applyPatch(plan, now, approveGate(runtime, now));
    const id = (await mutator.checkpoints())[0]!.checkpointId;
    const firstPreview = await mutator.previewRewind(id);
    let firstEffect: ExactRef<"effect"> | undefined;
    const firstReceipt = await mutator.rewind(id, now, firstPreview.fingerprint, {
      awaitApproval: async (effect) => {
        firstEffect = effect.ref;
        if (effect.pending === undefined) {
          throw new Error("missing pending");
        }
        await runtime.effects.answer(effect.pending.ref, { kind: "effect-approval", answer: "allow" });
        return runtime.effects.get(effect.ref)!;
      },
    });
    expect(firstReceipt.restored).toEqual(["a.ts"]);
    expect(onDisk()).toBe(OLD);
    expect(firstEffect).toBeDefined();
    writeFileSync(join(project, "a.ts"), NEW);
    const again = await failure(() => mutator.rewind(id, now, firstPreview.fingerprint));
    expect(again.code).toBe("EFFECT_ALREADY_DISPATCHED");
    expect(onDisk()).toBe(NEW);

    writeFileSync(join(project, "a.ts"), "tampered\n");
    const freshPreview = await mutator.previewRewind(id);
    expect(freshPreview.fingerprint).not.toBe(firstPreview.fingerprint);
    const stale = await failure(() => mutator.rewind(id, now, firstPreview.fingerprint));
    expect(stale.code).toBe("CHECKPOINT_STALE");
    expect(onDisk()).toBe("tampered\n");

    let secondEffect: ExactRef<"effect"> | undefined;
    const reused = await failure(() =>
      mutator.rewind(id, now, freshPreview.fingerprint, {
        awaitApproval: async (effect) => {
          secondEffect = effect.ref;
          expect(effect.state).toBe("awaiting-approval");
          return effect;
        },
      }),
    );
    expect(reused.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(secondEffect).toBeDefined();
    expect(secondEffect?.id).not.toBe(firstEffect?.id);
    expect(onDisk()).toBe("tampered\n");
    await runtime.shutdown();
  });

  it("已批准未派出时，后续 deny gate 不能沿用缓存授权派出", async () => {
    const { runtime, root, now } = await ready(ASK);
    const session = await runtime.sessions.create();
    const mutator = runtime.createMutator({
      rootRef: root.ref,
      mode: "build",
      sessionId: session.ref.id,
    });
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: NEW });
    await mutator.applyPatch(plan, now, approveGate(runtime, now));
    const id = (await mutator.checkpoints())[0]!.checkpointId;
    const preview = await mutator.previewRewind(id);

    const waiting = await failure(() => mutator.rewind(id, now, preview.fingerprint));
    expect(waiting.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(onDisk()).toBe(NEW);

    const open = await runtime.restorePendings();
    const pending = open.find((one) => one.kind === "effect-approval" && one.effectRef !== undefined);
    if (pending?.effectRef === undefined) {
      throw new Error("rewind pending was not restored");
    }
    await runtime.effects.answer(pending.ref, { kind: "effect-approval", answer: "allow" });
    const settled = runtime.effects.get(pending.effectRef);
    if (settled === undefined) {
      throw new Error("authorized rewind effect was missing");
    }
    expect(settled.state).toBe("authorized");
    expect(onDisk()).toBe(NEW);

    const denied = await failure(() =>
      mutator.rewind(id, now, preview.fingerprint, { restrict: "deny" }),
    );
    expect(denied.code).toBe("POLICY_DENIED");
    expect(onDisk()).toBe(NEW);
    const held = runtime.effects.get(settled.ref);
    expect(held?.state).toBe("authorized");
    expect(held?.state).not.toBe("completed");
    expect(held?.state).not.toBe("failed");
    expect(held?.ref.id).toBe(settled.ref.id);

    const receipt = await mutator.rewind(id, now, preview.fingerprint);
    expect(receipt.effectRef.id).toBe(settled.ref.id);
    expect(receipt.restored).toEqual(["a.ts"]);
    expect(onDisk()).toBe(OLD);
    expect(runtime.effects.get(receipt.effectRef)?.state).toBe("completed");
    await runtime.shutdown();
  });

  it("另一 Session 的 list/preview/confirm 被拒；两根相同 id 不复用 Effect", async () => {
    const otherDir = mkdtempSync(join(tmpdir(), "cp-review-b-"));
    extra.push(otherDir);
    writeFileSync(join(otherDir, "b.ts"), "bee\n");
    const { runtime, root, now } = await ready();
    const sessionA = await runtime.sessions.create();
    const sessionB = await runtime.sessions.create();
    const mine = runtime.createMutator({
      rootRef: root.ref,
      mode: "build",
      sessionId: sessionA.ref.id,
    });
    const plan = await mine.preparePatch({ path: "a.ts", nextText: NEW });
    await mine.applyPatch(plan, now);
    const id = (await mine.checkpoints())[0]!.checkpointId;

    const other = runtime.createMutator({
      rootRef: root.ref,
      mode: "build",
      sessionId: sessionB.ref.id,
    });
    expect(await other.checkpoints()).toEqual([]);
    expect((await failure(() => other.checkpoints(sessionA.ref.id))).code).toBe("CHECKPOINT_NOT_FOUND");
    expect((await failure(() => other.previewRewind(id))).code).toBe("CHECKPOINT_NOT_FOUND");
    expect((await failure(() => other.rewind(id, now))).code).toBe("CHECKPOINT_NOT_FOUND");
    expect(onDisk()).toBe(NEW);

    const second = await runtime.workspace.authorize({ path: otherDir });
    const foreign = runtime.createMutator({ rootRef: second.ref, mode: "build" });
    expect((await failure(() => foreign.rewind(id, now))).code).toBe("CHECKPOINT_NOT_FOUND");
    const restored = await mine.rewind(id, now);
    expect(restored.restored).toEqual(["a.ts"]);
    expect(onDisk()).toBe(OLD);
    expect(readFileSync(join(otherDir, "b.ts"), "utf8")).toBe("bee\n");
    await runtime.shutdown();
  });

  it("受策略拒绝的任一目标令整次回退零写入，包括移动检查点的第二条路径", async () => {
    const setup = await ready(ALLOW);
    const setupMutator = setup.runtime.createMutator({ rootRef: setup.root.ref, mode: "build" });
    await setupMutator.changePath({ path: "a.ts", to: "secret.txt" }, setup.now);
    const id = (await setupMutator.checkpoints())[0]!.checkpointId;
    await setup.runtime.shutdown();
    await setup.host.closeStorage();

    expect(existsSync(join(project, "a.ts"))).toBe(false);
    expect(onDisk("secret.txt")).toBe(OLD);

    const rules: PolicyRule[] = [
      { source: "user", effect: "allow", kinds: ["local_write"] },
      {
        source: "user",
        effect: "deny",
        match: { what: "path", anySegment: "secret.txt" },
        why: "secret paths are denied",
      },
    ];
    const { runtime, root, now, host } = await ready(rules);
    try {
      const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
      const error = await failure(() => mutator.rewind(id, now));
      expect(["EFFECT_NOT_AUTHORIZED", "POLICY_DENIED"]).toContain(error.code);
      expect(existsSync(join(project, "a.ts"))).toBe(false);
      expect(onDisk("secret.txt")).toBe(OLD);
    } finally {
      await runtime.shutdown();
      await host.closeStorage();
    }
  });

  it("多路径完整预检：一个目标被目录替代时其他目标也零写入", async () => {
    const { runtime, root, now } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    await mutator.changePath({ path: "a.ts", to: "b.ts" }, now);
    rmSync(join(project, "b.ts"));
    mkdirSync(join(project, "b.ts"));
    const id = (await mutator.checkpoints())[0]!.checkpointId;
    const error = await failure(() => mutator.rewind(id, now));
    expect(["WORKSPACE_IS_DIRECTORY", "CHECKPOINT_STALE"]).toContain(error.code);
    expect(existsSync(join(project, "a.ts"))).toBe(false);
    expect(existsSync(join(project, "b.ts"))).toBe(true);
    await runtime.shutdown();
  });

  it("链接替代目标时预检失败且零写入", async () => {
    const { runtime, root, now } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: NEW });
    await mutator.applyPatch(plan, now);
    const id = (await mutator.checkpoints())[0]!.checkpointId;
    rmSync(join(project, "a.ts"));
    symlinkSync(join(project, "missing-target"), join(project, "a.ts"));
    const error = await failure(() => mutator.rewind(id, now));
    expect(["ROOT_PATH_DENIED", "WORKSPACE_READ_FAILED"]).toContain(error.code);
    expect(lstatSync(join(project, "a.ts")).isSymbolicLink()).toBe(true);
    await runtime.shutdown();
  });

  it("真正执行中的部分失败进入需对账，实际磁盘与 Effect 语义一致", async () => {
    mkdirSync(join(project, "locked"));
    const { runtime, root, now } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    await mutator.changePath({ path: "a.ts", to: "locked/x.ts" }, now);
    chmodSync(join(project, "locked"), 0o555);
    const id = (await mutator.checkpoints())[0]!.checkpointId;
    const error = await failure(() => mutator.rewind(id, now));
    expect(error.code).toBe("EFFECT_RECONCILE_REQUIRED");
    expect(onDisk()).toBe(OLD);
    expect(existsSync(join(project, "locked/x.ts"))).toBe(true);
    expect(runtime.effects.openEffects().some((one) => one.state === "reconcile-required")).toBe(
      true,
    );
    chmodSync(join(project, "locked"), 0o755);
    await runtime.shutdown();
  });

  it("拒绝/取消/过期后新 operationKey 再问；同 key 不复活、不重复写", async () => {
    const { runtime, root, now } = await ready(ASK);
    const session = await runtime.sessions.create();
    const mutator = runtime.createMutator({
      rootRef: root.ref,
      mode: "build",
      sessionId: session.ref.id,
    });
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: NEW });
    await mutator.applyPatch(plan, now, approveGate(runtime, now));
    const listed = await mutator.checkpoints();
    expect(listed[0]?.sessionId).toBe(session.ref.id);
    expect(listed[0]?.runId).toBeUndefined();
    const id = listed[0]!.checkpointId;
    const preview = await mutator.previewRewind(id);
    expect(preview.sessionId).toBe(session.ref.id);
    expect(preview.runId).toBeUndefined();

    const empty = await failure(() => mutator.rewind(id, now, preview.fingerprint, undefined, ""));
    expect(empty.code).toBe("RUNTIME_OPTIONS_INVALID");
    expect(onDisk()).toBe(NEW);
    expect((await runtime.restorePendings()).some((one) => one.kind === "effect-approval")).toBe(
      false,
    );

    let deniedRef: ExactRef<"effect"> | undefined;
    let deniedPending: string | undefined;
    const denied = await failure(() =>
      mutator.rewind(id, now, preview.fingerprint, {
        awaitApproval: async (effect) => {
          deniedRef = effect.ref;
          deniedPending = effect.pending?.ref.id;
          const review = await readReview(runtime, effect.ref);
          expect(review.operationKey).toBeUndefined();
          expect(review.sessionId).toBe(session.ref.id);
          expect(review.runId).toBeUndefined();
          if (effect.pending === undefined) {
            throw new Error("missing pending");
          }
          await runtime.effects.answer(effect.pending.ref, { kind: "effect-approval", answer: "deny" });
          return runtime.effects.get(effect.ref)!;
        },
      }),
    );
    expect(denied.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(onDisk()).toBe(NEW);
    expect(deniedRef).toBeDefined();
    expect(runtime.effects.get(deniedRef!)?.state).toBe("denied");

    const again = runtime.createMutator({
      rootRef: root.ref,
      mode: "build",
      sessionId: session.ref.id,
    });
    let asked = 0;
    const reused = await failure(() =>
      again.rewind(id, now, preview.fingerprint, {
        awaitApproval: async (effect) => {
          asked += 1;
          return effect;
        },
      }),
    );
    expect(asked).toBe(0);
    expect(reused.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(onDisk()).toBe(NEW);
    expect(runtime.effects.get(deniedRef!)?.state).toBe("denied");

    let firstKeyPending: string | undefined;
    let firstKeyRef: ExactRef<"effect"> | undefined;
    const sameDeniedKey = await failure(() =>
      again.rewind(
        id,
        now,
        preview.fingerprint,
        {
          awaitApproval: async (effect) => {
            firstKeyPending = effect.pending?.ref.id;
            firstKeyRef = effect.ref;
            const review = await readReview(runtime, effect.ref);
            expect(review.operationKey).toBe("attempt-deny");
            expect(review.sessionId).toBe(session.ref.id);
            expect(review.runId).toBe(preview.runId);
            expect(review.runId).toBeUndefined();
            expect(review.files[0]?.current.text).toBe(NEW);
            expect(review.files[0]?.restored.text).toBe(OLD);
            if (effect.pending === undefined) {
              throw new Error("missing pending");
            }
            await runtime.effects.answer(effect.pending.ref, { kind: "effect-approval", answer: "deny" });
            return runtime.effects.get(effect.ref)!;
          },
        },
        "attempt-deny",
      ),
    );
    expect(sameDeniedKey.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(onDisk()).toBe(NEW);
    expect(firstKeyRef?.id).not.toBe(deniedRef?.id);
    expect(firstKeyPending).toBeDefined();
    expect(firstKeyPending).not.toBe(deniedPending);

    const deniedKeyAgain = await failure(() =>
      again.rewind(
        id,
        now,
        preview.fingerprint,
        {
          awaitApproval: async (effect) => {
            asked += 1;
            return effect;
          },
        },
        "attempt-deny",
      ),
    );
    expect(asked).toBe(0);
    expect(deniedKeyAgain.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(onDisk()).toBe(NEW);
    expect(runtime.effects.get(firstKeyRef!)?.state).toBe("denied");

    const cancelled = await failure(() =>
      again.rewind(
        id,
        now,
        preview.fingerprint,
        {
          awaitApproval: async (effect) => {
            const review = await readReview(runtime, effect.ref);
            expect(review.operationKey).toBe("attempt-cancel");
            expect(review.sessionId).toBe(session.ref.id);
            expect(review.runId).toBeUndefined();
            return await runtime.effects.cancel(effect.ref);
          },
        },
        "attempt-cancel",
      ),
    );
    expect(cancelled.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(onDisk()).toBe(NEW);

    const cancelledAgain = await failure(() =>
      again.rewind(
        id,
        now,
        preview.fingerprint,
        {
          awaitApproval: async (effect) => {
            asked += 1;
            return effect;
          },
        },
        "attempt-cancel",
      ),
    );
    expect(asked).toBe(0);
    expect(cancelledAgain.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(onDisk()).toBe(NEW);

    const expired = await failure(() =>
      again.rewind(
        id,
        now,
        preview.fingerprint,
        {
          approvalTtlMs: 1,
          awaitApproval: async (effect, at) => {
            const review = await readReview(runtime, effect.ref);
            expect(review.operationKey).toBe("attempt-expire");
            expect(review.sessionId).toBe(session.ref.id);
            expect(review.runId).toBeUndefined();
            return effectOwner(runtime).whenSettled(effect.ref, {
              wallTimeMs: at.wallTimeMs + 20,
              monotonicMs: at.monotonicMs + 20,
            });
          },
        },
        "attempt-expire",
      ),
    );
    expect(["EFFECT_NOT_AUTHORIZED", "PENDING_EXPIRED"]).toContain(expired.code);
    expect(onDisk()).toBe(NEW);

    const expiredAgain = await failure(() =>
      again.rewind(
        id,
        now,
        preview.fingerprint,
        {
          awaitApproval: async (effect) => {
            asked += 1;
            return effect;
          },
        },
        "attempt-expire",
      ),
    );
    expect(asked).toBe(0);
    expect(["EFFECT_NOT_AUTHORIZED", "PENDING_EXPIRED"]).toContain(expiredAgain.code);
    expect(onDisk()).toBe(NEW);

    let approvedPending: string | undefined;
    let approvedRef: ExactRef<"effect"> | undefined;
    const receipt = await again.rewind(
      id,
      now,
      preview.fingerprint,
      {
        awaitApproval: async (effect) => {
          approvedRef = effect.ref;
          approvedPending = effect.pending?.ref.id;
          expect(effect.state).toBe("awaiting-approval");
          const review = await readReview(runtime, effect.ref);
          expect(review.operationKey).toBe("attempt-allow");
          expect(review.sessionId).toBe(session.ref.id);
          expect(review.runId).toBeUndefined();
          expect(review.checkpointId).toBe(id);
          expect(review.rootRef.id).toBe(root.ref.id);
          expect(review.previewFingerprint).toBe(preview.fingerprint);
          expect(review.files[0]?.path).toBe("a.ts");
          expect(review.files[0]?.current.exists).toBe(true);
          expect(review.files[0]?.current.text).toBe(NEW);
          expect(review.files[0]?.restored.exists).toBe(true);
          expect(review.files[0]?.restored.text).toBe(OLD);
          if (effect.pending === undefined) {
            throw new Error("missing pending");
          }
          await runtime.effects.answer(effect.pending.ref, { kind: "effect-approval", answer: "allow" });
          return runtime.effects.get(effect.ref)!;
        },
      },
      "attempt-allow",
    );
    expect(onDisk()).toBe(OLD);
    expect(receipt.restored).toEqual(["a.ts"]);
    expect(runtime.effects.get(receipt.effectRef)?.state).toBe("completed");
    expect(approvedPending).toBeDefined();
    expect(approvedPending).not.toBe(firstKeyPending);
    expect(approvedPending).not.toBe(deniedPending);
    expect(approvedRef?.id).not.toBe(deniedRef?.id);
    expect(approvedRef?.id).not.toBe(firstKeyRef?.id);

    writeFileSync(join(project, "a.ts"), NEW);
    const twice = await failure(() =>
      again.rewind(
        id,
        now,
        preview.fingerprint,
        {
          awaitApproval: async (effect) => {
            asked += 1;
            return effect;
          },
        },
        "attempt-allow",
      ),
    );
    expect(asked).toBe(0);
    expect(twice.code).toBe("EFFECT_ALREADY_DISPATCHED");
    expect(onDisk()).toBe(NEW);
    expect(runtime.effects.get(receipt.effectRef)?.state).toBe("completed");
    await runtime.shutdown();
  });
});

describe("explicit byte review", () => {
  it.each([
    ["binary", Buffer.from([0, 255, 9, 0, 43])],
    ["large", Buffer.from("many".repeat(65_536))],
    ["bom", Buffer.from([0xef, 0xbb, 0xbf, 0x78, 0x0a])],
  ] as const)("restores exact %s bytes across restart, after a real approval", async (kind, bytes) => {
    const path = "input.data";
    const file = join(project, path);
    writeFileSync(file, bytes);
    const initial = await ready();
    const mutator = initial.runtime.createMutator({ mode: "build", rootRef: initial.root.ref, sessionId: "test" });
    const { checkpointId } = await mutator.changePath({ path }, initial.now);
    expect(existsSync(file)).toBe(false);
    await initial.runtime.shutdown();
    await initial.host.closeStorage();

    const { runtime, root, now } = await ready(ASK, { maxBytes: 4096 });
    try {
      const live = runtime.createMutator({ mode: "build", rootRef: root.ref, sessionId: "test" });
      const seen = await live.previewRewind(checkpointId);
      expect(seen.files[0]!.byteLengths).toEqual({ current: null, restored: bytes.length });
      const expected = createHash("sha256").update(bytes).digest("hex");
      expect(seen.files[0]!.restored).toBe(expected);
      if (kind !== "bom") {
        await expect(live.rewind(checkpointId, now, seen.fingerprint)).rejects.toMatchObject({
          code: kind === "binary" ? "WORKSPACE_NOT_TEXT" : "WORKSPACE_TOO_LARGE",
        });
      }
      let reviewed = false;
      const receipt = await live.rewind(checkpointId, now, seen.fingerprint, {
        awaitApproval: async effect => {
          const payload = JSON.parse(await publishedText(runtime, effect.proposal.reviewRef!));
          expect(payload).toMatchObject({ kind: "workspace-rewind", version: 2, format: "sha256",
            previewFingerprint: seen.fingerprint, operationKey: "return-original", sessionId: "test" });
          expect(payload.files).toEqual([{ path, current: { exists: false },
            restored: { exists: true, digest: expected, byteLength: bytes.length } }]);
          expect(existsSync(file)).toBe(false);
          reviewed = true;
          return approveGate(runtime, now).awaitApproval(effect);
        },
      }, "return-original", "digest");
      expect(reviewed).toBe(true);
      expect(receipt.restored).toEqual([path]);
      expect(readFileSync(file).equals(bytes)).toBe(true);
    } finally { await runtime.shutdown(); }
  });

  it("keeps the UTF-8 BOM through patch approval, checkpoint persistence and text rewind", async () => {
    const bytes = Buffer.from([0xef, 0xbb, 0xbf, 0x78, 0x0a]);
    const path = join(project, "a.ts");
    writeFileSync(path, bytes);
    const original = await ready(ASK);
    const first = original.runtime.createMutator({ mode: "build", rootRef: original.root.ref });
    const patch = await first.preparePatch({ path: "a.ts", nextText: NEW });
    expect(patch.baseText).toBe(bytes.toString("utf8"));
    await first.applyPatch(patch, original.now, approveGate(original.runtime, original.now));
    const { checkpointId } = (await first.checkpoints())[0]!;
    await original.runtime.shutdown();
    await original.host.closeStorage();
    const { runtime, root, now } = await ready(ASK);
    try {
      const live = runtime.createMutator({ mode: "build", rootRef: root.ref });
      const preview = await live.previewRewind(checkpointId);
      expect(preview.files[0]?.byteLengths?.restored).toBe(5);
      expect(preview.files[0]?.restored).toBe(createHash("sha256").update(bytes).digest("hex"));
      await live.rewind(checkpointId, now, preview.fingerprint, approveGate(runtime, now));
      expect(readFileSync(path)).toEqual(bytes);

      const changed = await live.preparePatch({ path: "a.ts", nextText: "latest" });
      await expect(live.applyPatch(changed, now, {
        awaitApproval: async effect => {
          writeFileSync(path, bytes.subarray(3));
          return approveGate(runtime, now).awaitApproval(effect);
        },
      })).rejects.toMatchObject({ code: "PATCH_BASE_CHANGED" });
      expect(readFileSync(path)).toEqual(bytes.subarray(3));
    } finally { await runtime.shutdown(); }
  });

  it.each(["digest", "text"] as const)("takes both move leases before %s rewind and releases partial acquisitions", async mode => {
    const { runtime, root, now, host } = await ready();
    try {
      const live = runtime.createMutator({ mode: "build", rootRef: root.ref });
      const { checkpointId: id } = await live.changePath({ path: "a.ts", to: "b.ts" }, now);
      const preview = await live.previewRewind(id);
      const acquire = (path: string) => host.acquireLease({ resource: `patch:${root.leaseKey}:${path}`, ttlMs: 30_000 });
      for (const name of ["b.ts", "a.ts"]) {
        const taken = await acquire(name);
        try {
          await expect(live.rewind(id, now, preview.fingerprint, undefined, "return", mode))
            .rejects.toMatchObject({ code: "LEASE_HELD" });
          expect(existsSync(join(project, "a.ts"))).toBe(false);
          expect(onDisk("b.ts")).toBe(OLD);
          const other = await acquire(name === "a.ts" ? "b.ts" : "a.ts");
          await host.releaseLease(other.id);
        } finally { await host.releaseLease(taken.id); }
      }
      await live.rewind(id, now, preview.fingerprint, undefined, "return", mode);
      expect(onDisk()).toBe(OLD);
      expect(existsSync(join(project, "b.ts"))).toBe(false);
    } finally { await runtime.shutdown(); }
  });

  it("does not erase a successful rewind receipt when releasing a lease fails", async () => {
    const original = createNodeHost({ storageRoot: store });
    let loseAcknowledgement = false;
    const host = { ...original, async releaseLease(id: string) {
      await original.releaseLease(id);
      if (loseAcknowledgement) throw new Error("release acknowledgement lost");
    } };
    const { runtime, root, now } = await ready(ALLOW, { host });
    try {
      const live = runtime.createMutator({ mode: "build", rootRef: root.ref });
      const { checkpointId } = await live.changePath({ path: "a.ts" }, now);
      const seen = await live.previewRewind(checkpointId);
      loseAcknowledgement = true;
      const result = await live.rewind(checkpointId, now, seen.fingerprint);
      expect(result).toMatchObject({ restored: ["a.ts"], leaseReleaseFailed: true });
      expect(runtime.effects.get(result.effectRef)?.state).toBe("completed");
      expect(onDisk()).toBe(OLD);
    } finally { await runtime.shutdown(); }
  });

  it("rechecks an absent path after approval, even when replaced by a zero-byte file", async () => {
    const { runtime, root, now } = await ready(ASK);
    try {
      const live = runtime.createMutator({ mode: "build", rootRef: root.ref });
      const { checkpointId } = await live.changePath({ path: "a.ts" }, now, { gate: approveGate(runtime, now) });
      const seen = await live.previewRewind(checkpointId);
      await expect(live.rewind(checkpointId, now, seen.fingerprint, {
        awaitApproval: async effect => {
          writeFileSync(join(project, "a.ts"), "");
          return approveGate(runtime, now).awaitApproval(effect);
        },
      }, undefined, "digest")).rejects.toMatchObject({ code: "CHECKPOINT_STALE" });
      expect(onDisk()).toBe("");
    } finally { await runtime.shutdown(); }
  });
});
