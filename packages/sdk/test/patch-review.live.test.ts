import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  createRuntime,
  type ExactRef,
  type PatchReview,
  type PolicyRule,
  type PrologueError,
  type Runtime,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const OLD = "export const a = 1;\n";
const NEW = "export const a = 2;\n";
const ALLOW: PolicyRule[] = [{ source: "user", effect: "allow", match: { what: "path", under: [] } }];
const ASK: PolicyRule[] = [{ source: "user", effect: "ask", match: { what: "path", under: [] } }];

let project: string;
let store: string;
const extra: string[] = [];

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "prologue-review-"));
  store = mkdtempSync(join(tmpdir(), "prologue-review-store-"));
  writeFileSync(join(project, "a.ts"), OLD);
});

afterEach(() => {
  for (const dir of [project, store, ...extra.splice(0)]) {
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

async function ready(rules: readonly PolicyRule[] = ALLOW) {
  const runtime = await createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: store }),
    preset: "local-agent",
    posture: { sandbox: "workspace-write" },
    require: ["workspace.read", "workspace.write"],
    rules,
  });
  const root = await runtime.workspace.authorize({ path: project });
  return { runtime, root, now: await runtime.readClock() };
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

async function readReview(runtime: Runtime, ref: ExactRef<"effect">): Promise<PatchReview> {
  const effect = runtime.effects.get(ref);
  if (effect?.proposal.reviewRef === undefined) {
    throw new Error("waiting effect has no reviewRef");
  }
  return JSON.parse(await publishedText(runtime, effect.proposal.reviewRef)) as PatchReview;
}

const onDisk = (name = "a.ts"): string => readFileSync(join(project, name), "utf8");

describe("真实 Node Host 上的补丁审查与基线", () => {
  it("已有空文件改成非空，盘上就是那份新正文", async () => {
    writeFileSync(join(project, "empty.txt"), "");
    const { runtime, root, now } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const plan = await mutator.preparePatch({ path: "empty.txt", nextText: "filled\n" });
    expect(plan.baseExists).toBe(true);
    expect(plan.baseText).toBe("");
    await mutator.applyPatch(plan, now);
    expect(onDisk("empty.txt")).toBe("filled\n");
    await runtime.shutdown();
  });

  it("不存在的目标写成空串仍是创建；别人先建出来必须冲突", async () => {
    const { runtime, root, now } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const created = await mutator.preparePatch({ path: "blank.txt", nextText: "" });
    expect(created.baseExists).toBe(false);
    expect(created.baseText).toBe("");
    expect(created.nextText).toBe("");
    expect(() => onDisk("blank.txt")).toThrow();
    await mutator.applyPatch(created, now);
    expect(onDisk("blank.txt")).toBe("");

    const raced = await mutator.preparePatch({ path: "race.txt", nextText: "" });
    expect(raced.baseExists).toBe(false);
    expect(raced.baseText).toBe("");
    writeFileSync(join(project, "race.txt"), "");
    const error = await failure(() => mutator.applyPatch(raced, now));
    expect(error.code).toBe("PATCH_BASE_CHANGED");
    expect(onDisk("race.txt")).toBe("");
    await runtime.shutdown();
  });

  it("新建等待期间出现空文件必须冲突，不覆盖", async () => {
    const { runtime, root, now } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const plan = await mutator.preparePatch({ path: "appeared.txt", nextText: "filled\n" });
    expect(plan.baseExists).toBe(false);
    writeFileSync(join(project, "appeared.txt"), "");
    const error = await failure(() => mutator.applyPatch(plan, now));
    expect(error.code).toBe("PATCH_BASE_CHANGED");
    expect(onDisk("appeared.txt")).toBe("");
    await runtime.shutdown();
  });

  it("读失败不是缺失：目录不能当成新建空基线", async () => {
    mkdirSync(join(project, "not-a-file"));
    const { runtime, root, now } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const error = await failure(() => mutator.preparePatch({ path: "not-a-file", nextText: "x\n" }));
    expect(["WORKSPACE_IS_DIRECTORY", "WORKSPACE_READ_FAILED"]).toContain(error.code);
    expect(onDisk("a.ts")).toBe(OLD);
    void now;
    await runtime.shutdown();
  });

  it("两个授权根同一相对路径互不复用派出结果", async () => {
    const other = mkdtempSync(join(tmpdir(), "prologue-review-b-"));
    extra.push(other);
    writeFileSync(join(other, "same.txt"), "old\n");
    writeFileSync(join(project, "same.txt"), "old\n");
    const { runtime, root, now } = await ready();
    const second = await runtime.workspace.authorize({ path: other });
    expect(second.ref.id).not.toBe(root.ref.id);
    const left = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const right = runtime.createMutator({ rootRef: second.ref, mode: "build" });
    const leftPlan = await left.preparePatch({ path: "same.txt", nextText: "new\n" });
    const rightPlan = await right.preparePatch({ path: "same.txt", nextText: "new\n" });
    expect(leftPlan.fingerprint).not.toBe(rightPlan.fingerprint);
    await left.applyPatch(leftPlan, now);
    await right.applyPatch(rightPlan, now);
    expect(onDisk("same.txt")).toBe("new\n");
    expect(readFileSync(join(other, "same.txt"), "utf8")).toBe("new\n");
    await runtime.shutdown();
  });

  it("waiting 时读到冻住的完整 old/new；批准后磁盘一致；人手改盘不改预览", async () => {
    const { runtime, root, now } = await ready(ASK);
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: NEW });
    const receipt = await mutator.applyPatch(plan, now, {
      awaitApproval: async (effect) => {
        const review = await readReview(runtime, effect.ref);
        expect(review.kind).toBe("workspace-patch");
        expect(review.version).toBe(1);
        expect(review.path).toBe("a.ts");
        expect(review.baseExists).toBe(true);
        expect(review.baseText).toBe(OLD);
        expect(review.nextText).toBe(NEW);
        expect(review.rootRef.id).toBe(root.ref.id);
        expect(review.preview.text).toContain("-export const a = 1;");
        expect(review.preview.text).toContain("+export const a = 2;");
        writeFileSync(join(project, "a.ts"), "tampered\n");
        const frozen = await readReview(runtime, effect.ref);
        expect(frozen.baseText).toBe(OLD);
        expect(frozen.nextText).toBe(NEW);
        writeFileSync(join(project, "a.ts"), OLD);
        if (effect.pending === undefined) {
          throw new Error("missing pending");
        }
        await runtime.effects.pendings.answer(
          effect.pending.ref,
          { kind: "effect-approval", answer: "allow" },
          now,
        );
        return runtime.effects.get(effect.ref)!;
      },
    });
    expect(onDisk()).toBe(NEW);
    expect(receipt.path).toBe("a.ts");
    await runtime.shutdown();
  });

  it("拒绝和取消零写入", async () => {
    const denied = await ready(ASK);
    const denyMutator = denied.runtime.createMutator({ rootRef: denied.root.ref, mode: "build" });
    const denyPlan = await denyMutator.preparePatch({ path: "a.ts", nextText: NEW });
    const denyError = await failure(() =>
      denyMutator.applyPatch(denyPlan, denied.now, {
        awaitApproval: async (effect) => {
          const review = await readReview(denied.runtime, effect.ref);
          expect(review.nextText).toBe(NEW);
          if (effect.pending === undefined) {
            throw new Error("missing pending");
          }
          await denied.runtime.effects.pendings.answer(
            effect.pending.ref,
            { kind: "effect-approval", answer: "deny" },
            denied.now,
          );
          return denied.runtime.effects.get(effect.ref)!;
        },
      }),
    );
    expect(denyError.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(onDisk()).toBe(OLD);
    await denied.runtime.shutdown();

    const cancelled = await ready(ASK);
    const cancelMutator = cancelled.runtime.createMutator({ rootRef: cancelled.root.ref, mode: "build" });
    const cancelPlan = await cancelMutator.preparePatch({ path: "a.ts", nextText: NEW });
    const cancelError = await failure(() =>
      cancelMutator.applyPatch(cancelPlan, cancelled.now, {
        awaitApproval: async (effect) => cancelled.runtime.effects.cancel(effect.ref),
      }),
    );
    expect(cancelError.code).toBe("EFFECT_NOT_AUTHORIZED");
    expect(onDisk()).toBe(OLD);
    await cancelled.runtime.shutdown();
  });

  it("同一次提案仍然只能派出一次", async () => {
    const { runtime, root, now } = await ready();
    const mutator = runtime.createMutator({ rootRef: root.ref, mode: "build" });
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: NEW });
    await mutator.applyPatch(plan, now);
    const error = await failure(() => mutator.applyPatch(plan, now));
    expect(error.code).toBe("EFFECT_ALREADY_DISPATCHED");
    expect(onDisk()).toBe(NEW);
    await runtime.shutdown();
  });
});
