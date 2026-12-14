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
import { createServer } from "node:http";
import { collectRun, createRuntime, type PrologueError, type Runtime } from "../src/index.js";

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

async function boot(project: string, maxBytes?: number): Promise<{
  runtime: Runtime;
  host: ReturnType<typeof createNodeHost>;
  rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
}> {
  const host = createNodeHost({ storageRoot: store });
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    ...(maxBytes && { config: { resource: { publish: { maxBytes } } } }),
    network: { model: true, loopback: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user" as const, effect: "allow" as const, kinds: ["local_write" as const] }],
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

it("二进制覆盖可从新 Host 逐字节取回，列过目录也不能代替已丢失的原件", async () => {
  const bytes = Buffer.from([255, 0, 128, 10, 255]);
  const dest = Buffer.from([0, 1, 2]);
  const src = join(projectA, "from.bin"), target = join(projectA, "to.bin");
  writeFileSync(src, bytes);
  writeFileSync(target, dest);
  const first = await boot(projectA);
  const moved = await first.host.changePath({ rootRef: first.rootRef, path: "from.bin", to: "to.bin" });
  await first.runtime.shutdown();

  const { host, rootRef, runtime } = await boot(projectA);
  try {
    const input = { rootRef, checkpointId: moved.checkpointId };
    const preview = await host.previewRewind(input);
    expect(preview.files.map(file => file.byteLengths)).toEqual([{ current: null, restored: bytes.length },
      { current: bytes.length, restored: dest.length }]);
    await host.rewindToCheckpoint({ ...input, expectPreview: preview.fingerprint });
    expect(readFileSync(src)).toEqual(bytes);
    expect(readFileSync(target)).toEqual(dest);
    expect((await host.listCheckpoints({ rootRef })).map(row => row.checkpointId)).toContain(moved.checkpointId);
    const record = join(store, "checkpoints", moved.checkpointId + ".json");
    renameSync(record, record + ".missing");
    await expect(host.previewRewind(input)).rejects.toMatchObject({ code: "CHECKPOINT_NOT_FOUND" });
    await expect(host.rewindToCheckpoint(input)).rejects.toMatchObject({ code: "CHECKPOINT_NOT_FOUND" });
    expect(readFileSync(src)).toEqual(bytes);
    expect(readFileSync(target)).toEqual(dest);
  } finally { await runtime.shutdown(); }
});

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
      rules: [{ source: "user" as const, effect: "allow" as const, kinds: ["local_write" as const] }],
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

it.each(["missing", "damaged", "changed", "oversized", "combined", "reassigned"])("a %s earlier checkpoint blocks file rollback before and after restart", async fault => {
  const limited = fault === "oversized" || fault === "combined";
  if (limited) writeFileSync(join(projectA, "a.ts"), "a".repeat(fault === "combined" ? 2400 : 6000));
  const calls: Array<[string, object]> = [
    ["read", { path: "a.ts" }], ["write", { path: "a.ts", text: fault === "combined" ? "b".repeat(2400) : "two\n" }],
    ["read", { path: "a.ts" }], ["write", { path: "a.ts", text: "three\n" }],
  ];
  let seq = 0;
  const server = createServer((req, res) => {
    req.resume();
    const call = calls[seq++];
    const delta = call ? { tool_calls: [{ index: 0, id: "c" + seq,
      function: { name: call[0], arguments: JSON.stringify(call[1]) } }] } : { content: "done" };
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end("data: " + JSON.stringify({ choices: [{ delta }] }) + "\n\ndata: [DONE]\n\n");
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("missing port");
  const first = await boot(projectA);
  const session = await first.runtime.sessions.create();
  try {
    const key = await first.runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("fixture") } });
    const { run } = await first.runtime.startAgentRun({
      session, rootRef: first.rootRef,
      start: { protocol: "openai-compatible", endpoint: "http://127.0.0.1:" + addr.port + "/chat",
        credentialRef: key.ref, model: "test", messages: [{ role: "user", text: "update twice" }] },
      agent: { idempotencyKey: "update-twice", mode: "build", toolNames: ["read", "write"] },
    });
    await collectRun(run, { maxEvents: 200, maxTextChars: 4000, signal: AbortSignal.timeout(5000) });
    const events = await session.replay(run.ref);
    const to = { run: run.ref, seq: events.findIndex(e => e.type === "prompt" && e.role === "user") };
    const changes = events.flatMap(e => e.type === "turn-changes" ? [...e.changes] : []);
    expect(changes).toHaveLength(2);
    const plan = await first.runtime.sessions.previewRewind({ session, rootRef: first.rootRef, to });
    expect(plan.checkpoints.map(c => c.checkpointId)).toEqual(changes.map(c => c.checkpointId).reverse());
    if (limited) {
      await first.runtime.shutdown();
      const after = await boot(projectA, 4096);
      try {
        const current = (await after.runtime.sessions.open(session.ref))!;
        await expect(after.runtime.sessions.previewRewind({ session: current, rootRef: after.rootRef, to }))
          .rejects.toMatchObject({ code: fault === "oversized" ? "WORKSPACE_TOO_LARGE" : "RESOURCE_LIMIT_EXCEEDED" });
        expect(await current.rewinds()).toEqual([]);
        expect(readFileSync(join(projectA, "a.ts"), "utf8")).toBe("three\n");
      } finally { await after.runtime.shutdown(); }
      return;
    }
    const record = join(store, "checkpoints", changes[0]!.checkpointId + ".json");
    if (fault === "missing") renameSync(record, record + ".missing");
    else if (fault === "reassigned") {
      const row = JSON.parse(readFileSync(record, "utf8")) as Record<string, unknown>;
      writeFileSync(record, JSON.stringify({ ...row, runId: "another-run" }));
      await expect(first.runtime.sessions.previewRewind({ session, rootRef: first.rootRef, to }))
        .rejects.toMatchObject({ code: "CHECKPOINT_STALE" });
      await expect(first.runtime.sessions.rewind({ session, rootRef: first.rootRef, plan }))
        .rejects.toMatchObject({ code: "CHECKPOINT_STALE" });
    }
    else {
      const contents = readFileSync(record);
      const at = contents.indexOf(Buffer.from(JSON.stringify("one\n")));
      expect(at).toBeGreaterThan(0);
      contents[at + 1] = fault === "changed" ? 119 : 255;
      writeFileSync(record, contents);
    }
    await expect(first.runtime.sessions.rewind({ session, rootRef: first.rootRef, plan, force: true }))
      .rejects.toMatchObject({ code: fault === "changed" || fault === "reassigned" ? "CHECKPOINT_STALE" : "CHECKPOINT_NOT_FOUND" });
    expect(readFileSync(join(projectA, "a.ts"), "utf8")).toBe("three\n");
    expect(await session.rewinds()).toEqual([]);
    if (fault === "changed" || fault === "reassigned") return;
    await first.runtime.shutdown();
    const after = await boot(projectA);
    try {
      const current = (await after.runtime.sessions.open(session.ref))!;
      expect((await after.host.listCheckpoints({ rootRef: after.rootRef })).map(c => c.checkpointId)).toEqual([changes[1]!.checkpointId]);
      await expect(after.runtime.sessions.previewRewind({ session: current, rootRef: after.rootRef, to }))
        .rejects.toMatchObject({ code: "CHECKPOINT_NOT_FOUND" });
      expect(await current.rewinds()).toEqual([]);
      const chat = await after.runtime.sessions.previewRewind({ session: current, scope: "conversation-only", to });
      expect(chat.checkpoints).toEqual([]);
      expect(readFileSync(join(projectA, "a.ts"), "utf8")).toBe("three\n");
    } finally { await after.runtime.shutdown(); }
  } finally {
    server.closeAllConnections();
    server.close();
    await first.runtime.shutdown();
  }
});
