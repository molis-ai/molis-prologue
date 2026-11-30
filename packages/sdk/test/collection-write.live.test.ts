import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type PrologueError, type Runtime } from "../src/index.js";
import { MAX_REMEMBERED_OPERATIONS } from "../src/app-data/core/collection.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let store: string;

beforeEach(() => {
  store = mkdtempSync(join(tmpdir(), "coll-store-"));
});
afterEach(() => rmSync(store, { recursive: true, force: true }));

async function ready(shapeVersion = 1): Promise<Runtime> {
  const runtime = await createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: store }),
    preset: "local-agent",
    network: { model: true },
  });
  runtime.collections.register({
    id: "notes",
    shapeVersion,
    sensitivity: "header-only",
    ...(shapeVersion > 1
      ? {
          migrators: [
            {
              from: 1,
              to: 2,
              migrate: (header: Readonly<Record<string, unknown>>) => ({ ...header, v: 2 }),
            },
          ],
        }
      : {}),
  });
  return runtime;
}

const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("写路径幂等", () => {
  it("**同一标识同一内容回放原结果**，不写第二行", async () => {
    // 重发是常事：网络抖动、用户点两下。重发一次创建就成了两行。
    const runtime = await ready();
    const notes = runtime.collections.open("notes");
    const one = await notes.create({ id: "n1", header: { title: "first" }, operationId: "op-1" });
    const two = await notes.create({ id: "n1", header: { title: "first" }, operationId: "op-1" });
    expect(two.version).toBe(one.version);
    // 真的只有一行，而且版本没被推高。
    expect((await notes.get("n1"))?.version).toBe(one.version);
  });

  it("同一标识配不同内容是**冲突，不是又写一次**", async () => {
    const runtime = await ready();
    const notes = runtime.collections.open("notes");
    await notes.create({ id: "n1", header: { title: "first" }, operationId: "op-1" });
    const failed = await failure(() =>
      notes.create({ id: "n1", header: { title: "different" }, operationId: "op-1" }),
    );
    expect(failed.code).toBe("APPDATA_COLLECTION_CONFLICT");
    expect(failed.message).toContain("different content");
  });

  it("不给标识就不幂等——每次都是新的一笔", async () => {
    const runtime = await ready();
    const notes = runtime.collections.open("notes");
    const one = await notes.create({ id: "n1", header: { title: "x" } });
    // 同一个 id 再创建一次是版本冲突（`expectedVersion` 那一档），
    // 不是被幂等挡住的。
    const failed = await failure(() => notes.create({ id: "n1", header: { title: "x" } }));
    expect(failed.code).not.toBe("APPDATA_COLLECTION_CONFLICT");
    expect(one.version).toBe(1);
  });

  it("更新也幂等", async () => {
    const runtime = await ready();
    const notes = runtime.collections.open("notes");
    const made = await notes.create({ id: "n1", header: { title: "first" } });
    const one = await notes.update({
      id: "n1",
      expectedVersion: made.version,
      header: { title: "second" },
      operationId: "op-2",
    });
    const two = await notes.update({
      id: "n1",
      expectedVersion: made.version,
      header: { title: "second" },
      operationId: "op-2",
    });
    expect(two.version).toBe(one.version);
  });
});

describe("幂等账有界", () => {
  it("**超过上限先忘最早的那笔**；被忘掉的重发落回条件提交，不会多写一行", async () => {
    const runtime = await createRuntime({ app: APP, host: createMemoryHost() });
    runtime.collections.register({ id: "notes", shapeVersion: 1, sensitivity: "header-only" });
    const notes = runtime.collections.open("notes");
    for (let i = 0; i <= MAX_REMEMBERED_OPERATIONS; i += 1) {
      await notes.create({ id: `n${String(i)}`, header: { i }, operationId: `op-${String(i)}` });
    }
    // 最近那笔还记得：同内容回放，不碰存储。
    const last = MAX_REMEMBERED_OPERATIONS;
    expect((await notes.create({ id: `n${String(last)}`, header: { i: last }, operationId: `op-${String(last)}` })).version).toBe(1);
    // 最早那笔已经忘了：重发走 `expectedVersion: 0` 的条件提交，被版本冲突挡住，不是第二行。
    const forgotten = await failure(() => notes.create({ id: "n0", header: { i: 0 }, operationId: "op-0" }));
    expect(forgotten.code).not.toBe("APPDATA_COLLECTION_CONFLICT");
    expect((await notes.get("n0"))?.version).toBe(1);
    await runtime.shutdown();
  });
});

describe("旧形状的行可以直接用新形状覆写", () => {
  it("**升级之后，旧形状的行直接按新形状改写，盖上新形状版本号**", async () => {
    const old = await ready(1);
    const made = await old.collections.open("notes").create({ id: "n1", header: { title: "v1" } });

    // 同一份落盘，集合升到形状 2；App 直接按新形状写这一行，不必先跑迁移。
    const next = await ready(2);
    const notes = next.collections.open("notes");
    const written = await notes.update({ id: "n1", expectedVersion: made.version, header: { title: "now v2", v: 2 } });
    expect(written.shapeVersion).toBe(2);
    expect((await notes.get("n1"))?.header).toEqual({ title: "now v2", v: 2 });
  });

  it("升过之后就写得了", async () => {
    const old = await ready(1);
    await old.collections.open("notes").create({ id: "n1", header: { title: "v1" } });

    const next = await ready(2);
    await next.migrate({
      collectionId: "notes",
      targetVersion: 2,
      migrators: [{ from: 1, to: 2, migrate: (header) => ({ ...header, v: 2 }) }],
    });
    const notes = next.collections.open("notes");
    const held = await notes.get("n1");
    const written = await notes.update({
      id: "n1",
      expectedVersion: held?.version ?? 0,
      header: { title: "now v2", v: 2 },
    });
    expect(written.shapeVersion).toBe(2);
  });

  it("新建不受这一条影响——还不存在的行没有形状可比", async () => {
    const runtime = await ready(2);
    const made = await runtime.collections.open("notes").create({ id: "fresh", header: { v: 2 } });
    expect(made.shapeVersion).toBe(2);
  });
});
