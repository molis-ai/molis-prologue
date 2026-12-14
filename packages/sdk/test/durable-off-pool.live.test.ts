import { hostRows, openForInspection, effectOwner } from "./support/storage-inspection.js";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { type ExactRef, type ModelEvent, type PrologueHost, type Runtime, type Session } from "../src/index.js";

/*
 * 存盘内容不占资源共用上限（真实 Node Host、真实磁盘）。
 *
 * - `maxTotalBytes` 只管内存里的；持久发布单独记在 `storedBytes`，给了 `maxStoredBytes` 才有上限。
 * - 清会话兑现它的预览：这个会话名下的回执和审阅一并从盘上撤掉；fork 共用的那一跑留到最后一个持有者清掉。
 */

const APP = { appId: "prologue.durable-off-pool", appVersion: "0.1.0" };
const KIB = 1024;
type ResourceRef = ExactRef<"resource">;

let store: string;
let project: string;
beforeEach(() => {
  store = mkdtempSync(join(tmpdir(), "dop-store-"));
  project = mkdtempSync(join(tmpdir(), "dop-project-"));
});
afterEach(() => {
  rmSync(store, { recursive: true, force: true });
  rmSync(project, { recursive: true, force: true });
});

const fill = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) % 251);

async function open(publish: Record<string, number> = {}, host: PrologueHost = createNodeHost({ storageRoot: store })) {
  return openForInspection({ app: APP, host, require: ["storage"], config: { resource: { publish } } });
}

async function durable(runtime: Runtime, bytes: Uint8Array, label = "review"): Promise<ResourceRef> {
  const stage = runtime.resources.stage({ mediaKind: "text", byteLength: bytes.byteLength, label });
  stage.write(bytes);
  return (await stage.publishDurable()).ref;
}

async function readAll(runtime: Runtime, ref: ResourceRef): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  for (let offset = 0; ;) {
    const chunk = await runtime.resources.readChunk(ref, offset);
    parts.push(chunk.bytes);
    offset += chunk.bytes.byteLength;
    if (chunk.done) break;
  }
  return Uint8Array.from(parts.flatMap((part) => [...part]));
}

async function gone(runtime: Runtime, ref: ResourceRef): Promise<void> {
  expect(runtime.resources.inspect(ref)).toBeUndefined();
  await expect(runtime.resources.readChunk(ref, 0)).rejects.toMatchObject({ code: "RESOURCE_NOT_PUBLISHED" });
}

/** 盘上这一份的索引和分块记录。 */
async function onDisk(runtime: Runtime, ref: ResourceRef): Promise<number> {
  const index = await hostRows(runtime).get({ kind: "published-resource", id: ref.id });
  const chunks = (await hostRows(runtime).list({ kind: "published-resource-chunk" })).records.filter((one) => one.id.startsWith(ref.id));
  return (index === undefined ? 0 : 1) + chunks.length;
}

describe("DOP-01～04 存盘的不挤内存池", () => {
  it("DOP-01 / DOP-02：10 份 16 KiB 持久发布在 64 KiB 内存池下全部成功，重启后内存池从 0 开始", async () => {
    const first = await open({ maxTotalBytes: 64 * KIB });
    const refs: ResourceRef[] = [];
    try {
      for (let i = 0; i < 10; i += 1) refs.push(await durable(first, fill(16 * KIB, i)));
      expect(first.resources.publishedBytes).toBe(0);
      expect(first.resources.storedBytes).toBe(160 * KIB);
      for (const [i, ref] of refs.entries()) expect(await readAll(first, ref)).toEqual(fill(16 * KIB, i));
      const memory = first.resources.stage({ mediaKind: "binary", byteLength: 60 * KIB, label: "memory" });
      memory.write(fill(60 * KIB, 99));
      const handle = memory.publish();
      expect(first.resources.publishedBytes).toBe(60 * KIB);
      await first.resources.revoke(handle.ref);
    } finally { await first.shutdown(); }

    const second = await open({ maxTotalBytes: 64 * KIB });
    try {
      expect(second.resources.publishedBytes).toBe(0);
      expect(second.resources.storedBytes).toBe(160 * KIB);
      for (const [i, ref] of refs.entries()) expect(await readAll(second, ref)).toEqual(fill(16 * KIB, i));
    } finally { await second.shutdown(); }
  });

  it("DOP-03：maxStoredBytes 40 KiB，第 3 份超限、盘上不留；两份并发合起来超限只成一份", async () => {
    const runtime = await open({ maxStoredBytes: 40 * KIB });
    try {
      await durable(runtime, fill(16 * KIB, 1));
      await durable(runtime, fill(16 * KIB, 2));
      const before = (await hostRows(runtime).list({ kind: "published-resource" })).records.length;
      await expect(durable(runtime, fill(16 * KIB, 3))).rejects.toMatchObject({ code: "RESOURCE_CAPACITY_FULL" });
      expect((await hostRows(runtime).list({ kind: "published-resource" })).records).toHaveLength(before);
      expect(runtime.resources.storedBytes).toBe(32 * KIB);
    } finally { await runtime.shutdown(); }

    rmSync(store, { recursive: true, force: true });
    store = mkdtempSync(join(tmpdir(), "dop-store-"));
    const racing = await open({ maxStoredBytes: 40 * KIB });
    try {
      const outcomes = await Promise.allSettled([durable(racing, fill(24 * KIB, 4)), durable(racing, fill(24 * KIB, 5))]);
      expect(outcomes.filter((one) => one.status === "fulfilled")).toHaveLength(1);
      expect(outcomes.find((one) => one.status === "rejected")).toMatchObject({ reason: { code: "RESOURCE_CAPACITY_FULL" } });
      expect((await hostRows(racing).list({ kind: "published-resource" })).records).toHaveLength(1);
      const kept = (outcomes.find((one) => one.status === "fulfilled") as PromiseFulfilledResult<ResourceRef>).value;
      expect((await hostRows(racing).list({ kind: "published-resource-chunk" })).records.every((one) => one.id.startsWith(kept.id))).toBe(true);
      expect(racing.resources.storedBytes).toBe(24 * KIB);
    } finally { await racing.shutdown(); }
  });

  it.each([0, Number.NaN])("DOP-03：maxStoredBytes %s 按没给算，记一条带原值的开发期诊断", async (asked) => {
    const runtime = await open({ maxStoredBytes: asked });
    try {
      expect(runtime.ledgerFailures.filter((one) => one.kind === "tool-timeout-clamped").map((one) => one.detail)).toEqual([
        `config.resource.publish.maxStoredBytes asked for ${String(asked)}; it is not a number of at least 1, so it is ignored and stored resources are not capped.`,
      ]);
      for (let i = 0; i < 4; i += 1) await durable(runtime, fill(16 * KIB, i));
      expect(runtime.resources.storedBytes).toBe(64 * KIB);
    } finally { await runtime.shutdown(); }
  });

  it("DOP-04：撤销一份存盘的，storedBytes 减少、盘上没了、再读报 RESOURCE_NOT_PUBLISHED", async () => {
    const runtime = await open();
    try {
      const keep = await durable(runtime, fill(8 * KIB, 1));
      const drop = await durable(runtime, fill(12 * KIB, 2));
      expect(await onDisk(runtime, drop)).toBeGreaterThan(0);
      await runtime.resources.revoke(drop);
      expect(runtime.resources.storedBytes).toBe(8 * KIB);
      expect(await onDisk(runtime, drop)).toBe(0);
      await gone(runtime, drop);
      expect(await readAll(runtime, keep)).toEqual(fill(8 * KIB, 1));
    } finally { await runtime.shutdown(); }
  });
});

/* ------------------------------------------------------------------ 清会话 */

function callTool(id: string, name: string, input: Readonly<Record<string, unknown>>) {
  return { frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"${id}","name":"${name}","input":${JSON.stringify(input)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ] };
}
const say = (text: string) => ({ frames: [
  `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"${text}"}}\n`, 'data: {"type":"message_stop"}\n',
] });

/** 模型帧由脚本给，其余（存储、命令、工作区）都是真实 Node Host。 */
function scripted(host: PrologueHost, turns: readonly { readonly frames: readonly string[] }[]): PrologueHost {
  let turn = 0, seq = 0;
  return {
    ...host,
    async prepareModelNetwork() { return { id: `script-${(seq += 1)}` }; },
    async executeModelNetwork({ onFrame }) {
      const current = turns[turn];
      turn += 1;
      if (current === undefined) throw new Error("no more scripted turns");
      for (const frame of current.frames) onFrame(frame);
      return "completed";
    },
    async cancelModelNetwork() { return; },
    async inspectModelNetwork() { return { status: "completed", dispatched: true, retryable: false, retryAfterMs: undefined }; },
  };
}

/** 每个会话一跑：一条命令（命令审阅 + 回执）、一次写文件（补丁审阅）。 */
function agentTurns(tag: string) {
  return [
    callTool(`${tag}-cmd`, "run-command", { executable: "node", argv: ["ok.mjs"] }),
    callTool(`${tag}-write`, "write", { path: `${tag}.txt`, text: `written by ${tag}\n` }),
    say("done"),
  ];
}

async function agentRuntime(turns: readonly { readonly frames: readonly string[] }[], host: PrologueHost = createNodeHost({ storageRoot: store })) {
  writeFileSync(join(project, "ok.mjs"), "console.log('ok');");
  const runtime = await openForInspection({ app: APP, host: scripted(host, turns), preset: "local-agent", network: { model: true },
    config: { workspace: { retainAllowedReviews: true } },
    posture: { sandbox: "workspace-write" }, rules: [{ source: "user", effect: "allow", kinds: ["exec", "local_write", "external_send"] }] });
  const credentialRef = (await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } })).ref;
  const rootRef = (await runtime.workspace.authorize({ path: project })).ref;
  return { runtime, credentialRef, rootRef };
}

type Agent = Awaited<ReturnType<typeof agentRuntime>>;

/** 跑完一跑，交回这一跑留下的三份存盘内容：回执、命令审阅、补丁审阅。 */
async function runOnce(agent: Agent, session: Session, key: string): Promise<{ run: ExactRef<"run">; held: ResourceRef[] }> {
  const { run } = await agent.runtime.startAgentRun({ session, rootRef: agent.rootRef,
    start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary",
      credentialRef: agent.credentialRef, messages: [{ role: "user", text: "go" }] },
    agent: { idempotencyKey: key, mode: "build" } });
  const seen: ModelEvent[] = [];
  await new Promise<void>((resolve) => run.subscribe((event) => {
    seen.push(event);
    if (["completed", "failed", "cancelled"].includes(event.type)) resolve();
  }));
  expect(seen.at(-1)?.type).toBe("completed");
  const receipt = seen.find((event): event is Extract<ModelEvent, { type: "command-receipt" }> => event.type === "command-receipt")!;
  const reviews = effectOwner(agent.runtime).reviewsOf({ session: session.ref.id, runs: new Set([run.ref.id]) })
    .filter((one) => one.run === run.ref.id);
  expect(reviews).toHaveLength(2);
  const held = [receipt.receiptRef, ...reviews.map((one) => agent.runtime.resources.inspect({ kind: "resource", id: one.id, revision: 1 })!.ref)];
  for (const ref of held) expect((await readAll(agent.runtime, ref)).byteLength).toBeGreaterThan(0);
  return { run: run.ref, held };
}

describe("DOP-05 清会话撤掉自己名下的回执和审阅", () => {
  it("持久会话：预览数 3（回执 + 命令审阅 + 补丁审阅），清完盘上都没了，重启也读不回", async () => {
    const agent = await agentRuntime(agentTurns("a"));
    let held: ResourceRef[];
    try {
      const session = await agent.runtime.sessions.create();
      ({ held } = await runOnce(agent, session, "a"));
      const preview = await session.previewPurge();
      expect(preview.resources).toBe(3);
      const stored = agent.runtime.resources.storedBytes;
      await agent.runtime.sessions.purge(preview);
      for (const ref of held) { await gone(agent.runtime, ref); expect(await onDisk(agent.runtime, ref)).toBe(0); }
      expect(agent.runtime.resources.storedBytes).toBeLessThan(stored);
    } finally { await agent.runtime.shutdown(); }
    const reopened = await open();
    try { for (const ref of held) await gone(reopened, ref); } finally { await reopened.shutdown(); }
  });

  it("临时会话：同样撤掉回执和审阅", async () => {
    const agent = await agentRuntime(agentTurns("t"));
    try {
      const session = await agent.runtime.sessions.create({ ephemeral: true });
      const { held } = await runOnce(agent, session, "t");
      const preview = await session.previewPurge();
      expect(preview.resources).toBe(3);
      await session.purge(preview);
      for (const ref of held) { await gone(agent.runtime, ref); expect(await onDisk(agent.runtime, ref)).toBe(0); }
    } finally { await agent.runtime.shutdown(); }
  });

  it("fork：清父会话时子会话继承的回执和两份审阅都留着、读得到；再清子会话才没", async () => {
    const agent = await agentRuntime(agentTurns("p"));
    try {
      const parent = await agent.runtime.sessions.create();
      const { held } = await runOnce(agent, parent, "p");
      const { session: child } = await parent.fork({ inheritance: "all" });
      expect((await parent.previewPurge()).resources).toBe(3);
      expect((await child.previewPurge()).resources).toBe(3);
      await agent.runtime.sessions.purge(await parent.previewPurge());
      for (const ref of held) expect((await readAll(agent.runtime, ref)).byteLength).toBeGreaterThan(0);
      await agent.runtime.sessions.purge(await child.previewPurge());
      for (const ref of held) { await gone(agent.runtime, ref); expect(await onDisk(agent.runtime, ref)).toBe(0); }
    } finally { await agent.runtime.shutdown(); }
  });

  it.each(["temporary", "persisted", "together"])("临时会话导入持久会话后，清到最后一份才撤回执与审阅（%s）", async order => {
    const agent = await agentRuntime(agentTurns("mixed"));
    try {
      const a = await agent.runtime.sessions.create({ ephemeral: true });
      const { held } = await runOnce(agent, a, "mixed");
      const b = await agent.runtime.sessions.import(await a.exportPackage());
      const [first, last] = order === "persisted" ? [b, a] : [a, b];
      const [one, two] = await Promise.all([first.previewPurge(), last.previewPurge()]);
      expect([one.resources, two.resources]).toEqual([3, 3]);
      if (order === "together") {
        await Promise.all([first.purge(one), last.purge(two)]);
      } else {
        await first.purge(one);
        for (const ref of held) expect((await readAll(agent.runtime, ref)).byteLength).toBeGreaterThan(0);
        await last.purge(two);
      }
      for (const ref of held) { await gone(agent.runtime, ref); expect(await onDisk(agent.runtime, ref)).toBe(0); }
    } finally { await agent.runtime.shutdown(); }
  });

  it.each([false, true])("fork 后父子会话同时清（临时会话：%s）：共用的那一跑也撤掉，不两边都留", async (ephemeral) => {
    const agent = await agentRuntime([...agentTurns("p1"), ...agentTurns("p2")]);
    try {
      const parent = await agent.runtime.sessions.create({ ephemeral });
      const shared = (await runOnce(agent, parent, "p1")).held;
      const { session: child } = await parent.fork({ inheritance: "all" });
      // 父会话再跑一跑：它自己的那几份要先撤，撤的时候让出去，子会话的清除正好插进来。
      const own = (await runOnce(agent, parent, "p2")).held;
      const [fromParent, fromChild] = [await parent.previewPurge(), await child.previewPurge()];
      expect([fromParent.resources, fromChild.resources]).toEqual([6, 3]);
      await Promise.all([parent.purge(fromParent), child.purge(fromChild)]);
      for (const ref of [...shared, ...own]) { await gone(agent.runtime, ref); expect(await onDisk(agent.runtime, ref)).toBe(0); }
    } finally { await agent.runtime.shutdown(); }
  });

  it("一次清一批：previewPurgeMany / purgeMany 与逐个清结果相同，别的会话的不动", async () => {
    const agent = await agentRuntime([...agentTurns("b1"), ...agentTurns("b2"), ...agentTurns("b3")]);
    try {
      const sessions = [await agent.runtime.sessions.create(), await agent.runtime.sessions.create(), await agent.runtime.sessions.create()];
      const held = [];
      for (const [i, session] of sessions.entries()) held.push((await runOnce(agent, session, `b${i + 1}`)).held);
      const previews = await agent.runtime.sessions.previewPurgeMany(sessions.slice(0, 2).map((one) => one.ref));
      expect(previews.map((one) => one.resources)).toEqual([3, 3]);
      expect(previews).toEqual([await sessions[0]!.previewPurge(), await sessions[1]!.previewPurge()]);
      const receipts = await agent.runtime.sessions.purgeMany(previews);
      expect(receipts.map((one) => one.state)).toEqual(["purged", "purged"]);
      for (const ref of [...held[0]!, ...held[1]!]) await gone(agent.runtime, ref);
      for (const ref of held[2]!) expect((await readAll(agent.runtime, ref)).byteLength).toBeGreaterThan(0);
      expect(await agent.runtime.sessions.purgeMany(previews)).toEqual(receipts);
    } finally { await agent.runtime.shutdown(); }
  });

  it("一批里同一个会话出现两次：整批报 SESSION_PURGE_PREVIEW_STALE，什么都不动", async () => {
    const agent = await agentRuntime(agentTurns("d"));
    try {
      const session = await agent.runtime.sessions.create();
      const { held } = await runOnce(agent, session, "d");
      const preview = await session.previewPurge();
      const before = await hostRows(agent.runtime).get({ kind: "sessions", id: session.ref.id });
      await expect(agent.runtime.sessions.purgeMany([preview, preview])).rejects.toMatchObject({ code: "SESSION_PURGE_PREVIEW_STALE" });
      expect(await hostRows(agent.runtime).get({ kind: "sessions", id: session.ref.id })).toEqual(before);
      for (const ref of held) expect((await readAll(agent.runtime, ref)).byteLength).toBeGreaterThan(0);
      // 去掉重复的那条，同一份预览照常清得掉。
      expect((await agent.runtime.sessions.purgeMany([preview]))[0]!.state).toBe("purged");
    } finally { await agent.runtime.shutdown(); }
  });

  it("一批里有一条预览过期：整批报 SESSION_PURGE_PREVIEW_STALE，另一条的会话、Run 记录和资源都还在", async () => {
    const agent = await agentRuntime([...agentTurns("s1"), ...agentTurns("s2")]);
    try {
      const fresh = await agent.runtime.sessions.create(), outdated = await agent.runtime.sessions.create();
      const kept = (await runOnce(agent, fresh, "s1")).held;
      const alsoKept = (await runOnce(agent, outdated, "s2")).held;
      const previews = await agent.runtime.sessions.previewPurgeMany([fresh.ref, outdated.ref]);
      // 预览之后第二条又变过，它的预览就过期了。过期的放在后面：先核完一整批再落屏障，第一条也不能先被清。
      await outdated.archive();
      const before = await hostRows(agent.runtime).get({ kind: "sessions", id: fresh.ref.id });
      const runs = (await hostRows(agent.runtime).list({ kind: "runs" })).records;
      const stored = agent.runtime.resources.storedBytes;
      await expect(agent.runtime.sessions.purgeMany(previews)).rejects.toMatchObject({ code: "SESSION_PURGE_PREVIEW_STALE" });
      expect(await hostRows(agent.runtime).get({ kind: "sessions", id: fresh.ref.id })).toEqual(before);
      expect(await agent.runtime.sessions.open(fresh.ref)).toBeDefined();
      expect((await hostRows(agent.runtime).list({ kind: "runs" })).records).toEqual(runs);
      expect(agent.runtime.resources.storedBytes).toBe(stored);
      for (const ref of [...kept, ...alsoKept]) expect((await readAll(agent.runtime, ref)).byteLength).toBeGreaterThan(0);
      // 第一条的预览没过期，单独再交照常清得掉。
      expect((await agent.runtime.sessions.purgeMany([previews[0]!]))[0]!.state).toBe("purged");
      for (const ref of kept) await gone(agent.runtime, ref);
    } finally { await agent.runtime.shutdown(); }
  });
});

describe("DOP-06 清到一半失败再续", () => {
  it("撤资源时盘上删除失败：purge 抛错，会话停在 cleaning；同一预览再调一次清完", async () => {
    const host = createNodeHost({ storageRoot: store });
    const agent = await agentRuntime(agentTurns("f"), host);
    try {
      const session = await agent.runtime.sessions.create();
      const { held } = await runOnce(agent, session, "f");
      const preview = await session.previewPurge();
      const purge = host.storage.purge.bind(host.storage);
      let failed = false;
      host.storage.purge = async (input) => {
        if (!failed && input.kind.endsWith("~published-resource")) { failed = true; throw new Error("injected destroy failure"); }
        return purge(input);
      };
      await expect(agent.runtime.sessions.purge(preview)).rejects.toThrow("injected destroy failure");
      expect((await hostRows(agent.runtime).get({ kind: "sessions", id: session.ref.id }))?.metadata).toMatchObject({ state: "purged", purge: { phase: "cleaning" } });
      const receipt = await agent.runtime.sessions.purge(preview);
      expect(receipt).toEqual({ state: "purged", preview, version: preview.atVersion + 2 });
      for (const ref of held) { await gone(agent.runtime, ref); expect(await onDisk(agent.runtime, ref)).toBe(0); }
    } finally { await agent.runtime.shutdown(); }
  });

  it("撤资源成功、删 Run 记录前崩：重启后重入不重复报错、不漏删、预览数对得上", async () => {
    const host = createNodeHost({ storageRoot: store });
    const agent = await agentRuntime(agentTurns("c"), host);
    let held: ResourceRef[];
    let preview;
    let sessionRef;
    try {
      const session = await agent.runtime.sessions.create();
      sessionRef = session.ref;
      ({ held } = await runOnce(agent, session, "c"));
      preview = await session.previewPurge();
      expect(preview.resources).toBe(3);
      const remove = host.storage.remove.bind(host.storage);
      host.storage.remove = async (input) => {
        if (input.kind.endsWith("~runs")) throw new Error("injected crash before run records go");
        return remove(input);
      };
      await expect(agent.runtime.sessions.purge(preview)).rejects.toThrow("injected crash before run records go");
      for (const ref of held) await gone(agent.runtime, ref);
      expect((await hostRows(agent.runtime).list({ kind: "runs" })).records.length).toBeGreaterThan(0);
    } finally { await agent.runtime.shutdown(); }

    const second = await open();
    try {
      const receipt = await second.sessions.purge(preview);
      expect(receipt).toEqual({ state: "purged", preview, version: preview.atVersion + 2 });
      expect(receipt.preview.resources).toBe(3);
      expect((await hostRows(second).list({ kind: "runs" })).records).toEqual([]);
      for (const ref of held) { await gone(second, ref); expect(await onDisk(second, ref)).toBe(0); }
      expect(await second.sessions.open(sessionRef)).toBeUndefined();
      expect(await second.sessions.purge(preview)).toEqual(receipt);
    } finally { await second.shutdown(); }
  });
});
