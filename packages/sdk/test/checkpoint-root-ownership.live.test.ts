import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type PrologueError, type Runtime } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let projectA: string;
let projectB: string;
let store: string;
const retained: string[] = [];

beforeEach(() => {
  projectA = mkdtempSync(join(tmpdir(), "cp-own-a-"));
  projectB = mkdtempSync(join(tmpdir(), "cp-own-b-"));
  store = mkdtempSync(join(tmpdir(), "cp-own-store-"));
  writeFileSync(join(projectA, "a.ts"), "one\n");
  writeFileSync(join(projectB, "b.ts"), "bee\n");
});
afterEach(() => {
  for (const dir of [projectA, projectB, store, ...retained.splice(0)]) {
    rmSync(dir, { recursive: true, force: true });
  }
});

async function boot(project: string): Promise<{
  runtime: Runtime;
  host: ReturnType<typeof createNodeHost>;
  rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
}> {
  const host = createNodeHost({ storageRoot: store });
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user" as const, effect: "allow" as const, kinds: ["mutate-local" as const] }],
  });
  const grant = await runtime.workspace.authorize({ path: project });
  return { runtime, host, rootRef: grant.ref };
}

const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("检查点目录归属", () => {
  it("重启后先授权另一目录，原目录再授权仍能列出、预览并回退", async () => {
    const first = await boot(projectA);
    const session = await first.runtime.sessions.create();
    const writer = first.runtime.createMutator({
      rootRef: first.rootRef,
      mode: "build",
      sessionId: session.ref.id,
    });
    const firstPlan = await writer.preparePatch({ path: "a.ts", nextText: "two\n" });
    await writer.applyPatch(firstPlan, await first.runtime.readClock());
    const secondPlan = await writer.preparePatch({ path: "a.ts", nextText: "three\n" });
    await writer.applyPatch(secondPlan, await first.runtime.readClock());
    const before = await writer.checkpoints(session.ref.id);
    expect(before).toHaveLength(2);
    expect(before.every((one) => one.sessionId === session.ref.id)).toBe(true);
    const stale = first.rootRef;
    await first.runtime.shutdown();

    const host = createNodeHost({ storageRoot: store });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user" as const, effect: "allow" as const, kinds: ["mutate-local" as const] }],
    });
    const grantB = await runtime.workspace.authorize({ path: projectB });
    const other = runtime.createMutator({ rootRef: grantB.ref, mode: "build" });
    expect(await other.checkpoints()).toEqual([]);
    expect(
      (await failure(() => host.previewRewind({ rootRef: grantB.ref, checkpointId: before[0]!.checkpointId }))).code,
    ).toBe("CHECKPOINT_NOT_FOUND");
    expect(
      (await failure(() =>
        host.rewindToCheckpoint({ rootRef: grantB.ref, checkpointId: before[0]!.checkpointId }),
      )).code,
    ).toBe("CHECKPOINT_NOT_FOUND");
    expect(readFileSync(join(projectA, "a.ts"), "utf8")).toBe("three\n");
    expect(readFileSync(join(projectB, "b.ts"), "utf8")).toBe("bee\n");

    const grantA = await runtime.workspace.authorize({ path: projectA });
    expect((await failure(() => host.listDir({ rootRef: stale, path: "." }))).code).toBe(
      "ROOT_NOT_FOUND",
    );
    const mine = runtime.createMutator({ rootRef: grantA.ref, mode: "build" });
    const listed = await mine.checkpoints(session.ref.id);
    expect(listed.map((one) => one.checkpointId)).toEqual(before.map((one) => one.checkpointId));
    expect(listed.map((one) => one.sessionId)).toEqual(before.map((one) => one.sessionId));
    expect(listed.map((one) => one.paths)).toEqual(before.map((one) => one.paths));
    const preview = await mine.previewRewind(listed[0]!.checkpointId);
    expect(preview.files.map((one) => one.path)).toEqual(["a.ts"]);
    await mine.rewind(listed[0]!.checkpointId, await runtime.readClock());
    expect(readFileSync(join(projectA, "a.ts"), "utf8")).toBe("one\n");
    expect(readFileSync(join(projectB, "b.ts"), "utf8")).toBe("bee\n");
    await runtime.shutdown();
  });

  it("同路径换成另一目录不能继承原检查点", async () => {
    const first = await boot(projectA);
    const mutator = first.runtime.createMutator({ rootRef: first.rootRef, mode: "build" });
    const plan = await mutator.preparePatch({ path: "a.ts", nextText: "two\n" });
    await mutator.applyPatch(plan, await first.runtime.readClock());
    const id = (await mutator.checkpoints())[0]?.checkpointId as string;
    await first.runtime.shutdown();

    const aside = `${projectA}.kept`;
    retained.push(aside);
    renameSync(projectA, aside);
    mkdirSync(projectA);
    writeFileSync(join(projectA, "a.ts"), "replacement\n");

    const second = await boot(projectA);
    const after = second.runtime.createMutator({ rootRef: second.rootRef, mode: "build" });
    expect(await after.checkpoints()).toEqual([]);
    expect((await failure(() => after.previewRewind(id))).code).toBe("CHECKPOINT_NOT_FOUND");
    const now = await second.runtime.readClock();
    expect((await failure(() => after.rewind(id, now))).code).toBe("CHECKPOINT_NOT_FOUND");
    expect(readFileSync(join(projectA, "a.ts"), "utf8")).toBe("replacement\n");
    expect(readFileSync(join(aside, "a.ts"), "utf8")).toBe("two\n");
    await second.runtime.shutdown();
  });

  it("缺身份的旧记录不猜测迁移，文件仍在，有效检查点还能用", async () => {
    mkdirSync(join(store, "checkpoints"), { recursive: true });
    const legacy = join(store, "checkpoints", "cp-legacy.json");
    const broken = join(store, "checkpoints", "cp-broken.json");
    writeFileSync(
      legacy,
      JSON.stringify({
        id: "cp-legacy",
        rootId: "root-1",
        sessionId: "ses_old",
        runId: "run_old",
        takenAtMs: 1,
        before: [["a.ts", "legacy-before\n"]],
      }),
    );
    writeFileSync(broken, "{not json");

    const { runtime, rootRef } = await boot(projectA);
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    expect(await mutator.checkpoints()).toEqual([]);
    expect((await failure(() => mutator.previewRewind("cp-legacy"))).code).toBe("CHECKPOINT_NOT_FOUND");
    const now = await runtime.readClock();
    expect((await failure(() => mutator.rewind("cp-legacy", now))).code).toBe("CHECKPOINT_NOT_FOUND");
    expect(readFileSync(join(projectA, "a.ts"), "utf8")).toBe("one\n");

    const plan = await mutator.preparePatch({ path: "a.ts", nextText: "two\n" });
    await mutator.applyPatch(plan, await runtime.readClock());
    const held = await mutator.checkpoints();
    expect(held).toHaveLength(1);
    expect(held[0]?.checkpointId).not.toBe("cp-legacy");
    expect(existsSync(legacy)).toBe(true);
    expect(existsSync(broken)).toBe(true);
    await runtime.shutdown();
  });

  it("基线行畸形的整份记录不可用，不删文件，也不做部分回退", async () => {
    writeFileSync(join(projectA, "draft.txt"), "draft-before\n");
    const first = await boot(projectA);
    const mutator = first.runtime.createMutator({ rootRef: first.rootRef, mode: "build" });
    const draftPlan = await mutator.preparePatch({ path: "draft.txt", nextText: "draft-after\n" });
    await mutator.applyPatch(draftPlan, await first.runtime.readClock());
    const otherPlan = await mutator.preparePatch({ path: "a.ts", nextText: "two\n" });
    await mutator.applyPatch(otherPlan, await first.runtime.readClock());
    const listed = await mutator.checkpoints();
    const draft = listed.find((one) => one.paths.includes("draft.txt"));
    const other = listed.find((one) => one.paths.includes("a.ts"));
    expect(draft?.checkpointId).toBeDefined();
    expect(other?.checkpointId).toBeDefined();

    const corruptPath = join(store, "checkpoints", `${draft!.checkpointId}.json`);
    const held = JSON.parse(readFileSync(corruptPath, "utf8")) as {
      before: unknown;
      [key: string]: unknown;
    };
    held.before = [
      ["draft.txt", { invalid: "not text or null" }],
      ["kept.ts", "should-not-restore\n"],
    ];
    writeFileSync(corruptPath, JSON.stringify(held));
    await first.runtime.shutdown();

    const second = await boot(projectA);
    const after = second.runtime.createMutator({ rootRef: second.rootRef, mode: "build" });
    const remaining = await after.checkpoints();
    expect(remaining.map((one) => one.checkpointId)).toEqual([other!.checkpointId]);
    expect((await failure(() => after.previewRewind(draft!.checkpointId))).code).toBe(
      "CHECKPOINT_NOT_FOUND",
    );
    const now = await second.runtime.readClock();
    expect((await failure(() => after.rewind(draft!.checkpointId, now))).code).toBe(
      "CHECKPOINT_NOT_FOUND",
    );
    expect(readFileSync(join(projectA, "draft.txt"), "utf8")).toBe("draft-after\n");
    expect(existsSync(join(projectA, "kept.ts"))).toBe(false);
    expect(existsSync(corruptPath)).toBe(true);

    await after.rewind(other!.checkpointId, await second.runtime.readClock());
    expect(readFileSync(join(projectA, "a.ts"), "utf8")).toBe("one\n");
    expect(readFileSync(join(projectA, "draft.txt"), "utf8")).toBe("draft-after\n");
    await second.runtime.shutdown();
  });
});
