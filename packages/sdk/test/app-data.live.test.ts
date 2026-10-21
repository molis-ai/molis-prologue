import { createNodeHost } from "../src/node.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createRuntime,
  type PrologueError,
  type Runtime,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const OTHER = { appId: "someone.else", appVersion: "0.1.0" };

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

describe("集合读写", () => {
  let store: string;
  let runtime: Runtime;

  beforeEach(async () => {
    store = mkdtempSync(join(tmpdir(), "prologue-appdata-"));
    runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }) });
    runtime.collections.register({ id: "trips", shapeVersion: 1, sensitivity: "secure-body" });
  });

  afterEach(async () => {
    await runtime.shutdown();
    rmSync(store, { recursive: true, force: true });
  });

  it("创建、更新、删除走完，冲突不覆盖", async () => {
    const trips = runtime.collections.open("trips");
    const created = await trips.create({ id: "t1", header: { title: "Kyoto", days: 5 } });
    expect(created.version).toBe(1);
    expect(created.header).toEqual({ title: "Kyoto", days: 5 });

    const updated = await trips.update({
      id: "t1",
      expectedVersion: 1,
      header: { title: "Kyoto", days: 6 },
    });
    expect(updated.version).toBe(2);

    // 拿旧版本再写：**冲突，而且盘上留的是第二次那份**。
    const conflict = await failure(() =>
      trips.update({ id: "t1", expectedVersion: 1, header: { title: "overwritten", days: 0 } }),
    );
    expect(conflict.code).toBe("STORAGE_CONFLICT");
    expect((await trips.get("t1"))?.header).toEqual({ title: "Kyoto", days: 6 });

    // 删除先墓碑：默认读不到。
    await trips.remove({ id: "t1", expectedVersion: 2 });
    expect(await trips.get("t1")).toBeUndefined();
  });

  it("头里不许夹带密钥或裸字节", async () => {
    const trips = runtime.collections.open("trips");
    expect(
      (await failure(() => trips.create({ id: "t1", header: { title: "x", apiKey: "sk-live" } }))).code,
    ).toBe("APPDATA_HEADER_UNSAFE");
    expect(
      (await failure(() => trips.create({ id: "t2", header: { title: "x", blob: new Uint8Array([1]) } })))
        .code,
    ).toBe("APPDATA_HEADER_UNSAFE");
    // 一条都没建出来。
    expect(await trips.get("t1")).toBeUndefined();
    expect(await trips.get("t2")).toBeUndefined();
  });

  it("嵌套 JSON 可往返；任意层敏感字段和非 JSON 值拒绝且零写入", async () => {
    const trips = runtime.collections.open("trips");
    const header = { profile: { title: "Kyoto", tags: ["trip", { days: 5 }, null] } };
    await trips.create({ id: "valid", header });
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    for (const bad of [
      { profile: { apiKey: "synthetic" } },
      { profiles: [{ token: "synthetic" }] },
      { nested: { bytes: new Uint8Array([1]) } },
      { date: new Date() }, { value: undefined }, { value: Infinity }, cycle,
    ]) {
      await expect(trips.create({ id: "bad", header: bad })).rejects.toMatchObject({ code: "APPDATA_HEADER_UNSAFE" });
      await expect(trips.update({ id: "valid", expectedVersion: 1, header: bad })).rejects.toMatchObject({ code: "APPDATA_HEADER_UNSAFE" });
      await expect(trips.writeBatch([
        { id: "batch", expectedVersion: 0, header },
        { id: "bad", expectedVersion: 0, header: bad },
      ])).rejects.toMatchObject({ code: "APPDATA_HEADER_UNSAFE" });
    }
    expect((await trips.list()).rows.map(row => row.header)).toEqual([header]);
    await runtime.shutdown();
    runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }) });
    runtime.collections.register({ id: "trips", shapeVersion: 1, sensitivity: "secure-body" });
    expect((await runtime.collections.open("trips").list()).rows.map(row => row.header)).toEqual([header]);
  });

  it("头与加密体一次提交，清除后正文不可读", async () => {
    const trips = runtime.collections.open("trips");
    const body = new TextEncoder().encode("the private journal entry");
    const row = await trips.create({ id: "t1", header: { title: "Kyoto" }, body });
    expect(row.hasSecureBody).toBe(true);
    expect(new TextDecoder().decode(await trips.readBody("t1"))).toBe("the private journal entry");

    // 列表只给头。正文不在里面。
    const page = await trips.list();
    expect(page.rows.map((r) => r.header)).toEqual([{ title: "Kyoto" }]);
    expect(JSON.stringify(page)).not.toContain("private journal");

    await trips.remove({ id: "t1", expectedVersion: 1 });
    await trips.purge("t1");
    // 清除之后正文读不出来——**不是吐一份空的出来**。
    expect((await failure(() => trips.readBody("t1"))).code).toBe("STORAGE_NOT_FOUND");
  });

  it("批量要么全成要么全不成", async () => {
    const trips = runtime.collections.open("trips");
    await trips.create({ id: "t1", header: { title: "one" } });

    // 第二条的期望版本是错的。
    const error = await failure(() =>
      trips.writeBatch([
        { id: "t2", expectedVersion: 0, header: { title: "two" } },
        { id: "t1", expectedVersion: 99, header: { title: "clobbered" } },
      ]),
    );
    expect(error.code).toBe("STORAGE_CONFLICT");
    // **零变化**：t2 没被建出来，t1 也没被改。
    expect(await trips.get("t2")).toBeUndefined();
    expect((await trips.get("t1"))?.header).toEqual({ title: "one" });
  });

  it("批量里有一条头不合格，一条都不写", async () => {
    const trips = runtime.collections.open("trips");
    const error = await failure(() =>
      trips.writeBatch([
        { id: "a", expectedVersion: 0, header: { title: "fine" } },
        { id: "b", expectedVersion: 0, header: { token: "leak" } },
      ]),
    );
    expect(error.code).toBe("APPDATA_HEADER_UNSAFE");
    expect(await trips.get("a")).toBeUndefined();
  });

  it("翻页时集合被改过就明确失败，不把新旧行混成一份假装连续的页", async () => {
    const trips = runtime.collections.open("trips");
    for (let i = 0; i < 5; i += 1) {
      await trips.create({ id: `t${i}`, header: { n: i } });
    }
    const first = await trips.list({ limit: 2 });
    expect(first.rows).toHaveLength(2);
    expect(first.cursor).toBeDefined();

    // 中间有人写了一条。
    await trips.create({ id: "late", header: { n: 99 } });

    const error = await failure(() => trips.list({ cursor: first.cursor as string }));
    expect(error.code).toBe("APPDATA_PAGE_STALE");
    expect(error.message).toContain("start the listing again");
  });

  it("没登记的集合打不开", async () => {
    expect(() => runtime.collections.open("ghosts")).toThrow(/not registered/);
  });

  it("header-only 的集合放不下加密体", async () => {
    runtime.collections.register({ id: "tags", shapeVersion: 1, sensitivity: "header-only" });
    const tags = runtime.collections.open("tags");
    expect(
      (await failure(() => tags.create({ id: "a", header: { n: 1 }, body: new Uint8Array([1]) }))).code,
    ).toBe("APPDATA_HEADER_UNSAFE");
  });
});

describe("邻应用读不到", () => {
  it("换一个应用身份，同一个盘上看不到对方的记录", async () => {
    const store = mkdtempSync(join(tmpdir(), "prologue-appdata-iso-"));
    const mine = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }) });
    mine.collections.register({ id: "trips", shapeVersion: 1, sensitivity: "header-only" });
    await mine.collections.open("trips").create({ id: "t1", header: { title: "mine" } });

    const theirs = await createRuntime({ app: OTHER, host: createNodeHost({ storageRoot: store }) });
    theirs.collections.register({ id: "trips", shapeVersion: 1, sensitivity: "header-only" });
    // 看到的是「没有」，不是「不许」——报「不许」会泄漏它存在。
    expect(await theirs.collections.open("trips").get("t1")).toBeUndefined();
    expect((await theirs.collections.open("trips").list()).rows).toEqual([]);

    await mine.shutdown();
    await theirs.shutdown();
    rmSync(store, { recursive: true, force: true });
  });
});

describe("集合升级", () => {
  let store: string;

  beforeEach(() => {
    store = mkdtempSync(join(tmpdir(), "prologue-migrate-"));
  });
  afterEach(() => rmSync(store, { recursive: true, force: true }));

  async function seedV1(): Promise<Runtime> {
    const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }) });
    runtime.collections.register({ id: "projects", shapeVersion: 1, sensitivity: "header-only" });
    const projects = runtime.collections.open("projects");
    for (let i = 0; i < 3; i += 1) {
      await projects.create({ id: `p${i}`, header: { name: `p${i}` } });
    }
    return runtime;
  }

  const toV2 = {
    from: 1,
    to: 2,
    migrate: (header: Readonly<Record<string, unknown>>) => ({ ...header, archived: false }),
  };

  it("迁移生成嵌套敏感字段时隔离，磁盘保留原版本", async () => {
    const runtime = await seedV1();
    const receipt = await runtime.migrate({
      collectionId: "projects", targetVersion: 2,
      migrators: [{ from: 1, to: 2, migrate: h => ({ ...h, profile: [{ apiKey: "synthetic" }] }) }],
    });
    expect(receipt.migrated).toEqual([]);
    expect(receipt.quarantined.map(row => row.id).sort()).toEqual(["p0", "p1", "p2"]);
    expect((await runtime.collections.open("projects").list()).rows.map(row => row.shapeVersion)).toEqual([1, 1, 1]);
    await runtime.shutdown();
  });

  it("升级可重复执行——再跑一次什么也不搬", async () => {
    const seeded = await seedV1();
    await seeded.shutdown();

    const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }) });
    runtime.collections.register({ id: "projects", shapeVersion: 2, sensitivity: "header-only" });

    const first = await runtime.migrate({
      collectionId: "projects",
      targetVersion: 2,
      migrators: [toV2],
    });
    expect([...first.migrated].sort()).toEqual(["p0", "p1", "p2"]);
    expect(first.quarantined).toEqual([]);

    // 再跑一次：**全落在 alreadyCurrent，什么也没搬**。这就是「可重复执行」。
    const second = await runtime.migrate({
      collectionId: "projects",
      targetVersion: 2,
      migrators: [toV2],
    });
    expect(second.migrated).toEqual([]);
    expect([...second.alreadyCurrent].sort()).toEqual(["p0", "p1", "p2"]);

    const rows = (await runtime.collections.open("projects").list()).rows;
    expect(rows.every((r) => r.shapeVersion === 2 && r.header.archived === false)).toBe(true);
    await runtime.shutdown();
  });

  it("一批做完停在安全点，剩下的下次接着——不留「一半新一半旧还说成功」", async () => {
    const seeded = await seedV1();
    await seeded.shutdown();

    const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }) });
    runtime.collections.register({ id: "projects", shapeVersion: 2, sensitivity: "header-only" });

    const first = await runtime.migrate({
      collectionId: "projects",
      targetVersion: 2,
      migrators: [toV2],
      batchSize: 2,
    });
    expect(first.migrated).toHaveLength(2);
    expect(first.stoppedAtSafePoint).toBe(true);

    // 接着升。**已搬的那两条不会被再搬一遍。**
    const second = await runtime.migrate({
      collectionId: "projects",
      targetVersion: 2,
      migrators: [toV2],
    });
    expect(second.migrated).toHaveLength(1);
    expect(second.alreadyCurrent).toHaveLength(2);
    expect(second.stoppedAtSafePoint).toBe(false);
    await runtime.shutdown();
  });

  it("坏行隔离，别的行照升，列表也照列", async () => {
    const seeded = await seedV1();
    await seeded.shutdown();

    const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }) });
    runtime.collections.register({ id: "projects", shapeVersion: 2, sensitivity: "header-only" });

    // p1 的迁移器会抛。
    const flaky = {
      from: 1,
      to: 2,
      migrate: (header: Readonly<Record<string, unknown>>) => {
        if (header.name === "p1") {
          throw new Error("cannot read this row");
        }
        return { ...header, archived: false };
      },
    };
    const receipt = await runtime.migrate({
      collectionId: "projects",
      targetVersion: 2,
      migrators: [flaky],
    });
    expect([...receipt.migrated].sort()).toEqual(["p0", "p2"]);
    expect(receipt.quarantined).toHaveLength(1);
    expect(receipt.quarantined[0]?.id).toBe("p1");
    expect(receipt.quarantined[0]?.why).toContain("cannot read this row");

    // **整张表仍然列得出来，而且没升成的那行也没丢**。
    // 它只是还停在旧形状——旧形状是认识的，所以照样读得出来。
    // 「隔离」是不让它拖垮升级，不是把它从列表里抹掉。
    const page = await runtime.collections.open("projects").list();
    expect([...page.rows.map((r) => r.id)].sort()).toEqual(["p0", "p1", "p2"]);
    expect(page.quarantined).toEqual([]);
    const byId = new Map(page.rows.map((r) => [r.id, r]));
    expect(byId.get("p0")?.shapeVersion).toBe(2);
    expect(byId.get("p2")?.shapeVersion).toBe(2);
    // 没升成的那条**原封不动**：还是版本 1，字段没被半途改过。
    expect(byId.get("p1")?.shapeVersion).toBe(1);
    expect(byId.get("p1")?.header).toEqual({ name: "p1" });
    await runtime.shutdown();
  });

  it("不认识的结构版本 fail closed，不自动修", async () => {
    // 用 v2 写下去，再用只认识 v1 的代码打开——相当于代码退了版本。
    const newer = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }) });
    newer.collections.register({ id: "projects", shapeVersion: 2, sensitivity: "header-only" });
    await newer.collections.open("projects").create({ id: "p1", header: { name: "x", archived: false } });
    await newer.shutdown();

    const older = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }) });
    older.collections.register({ id: "projects", shapeVersion: 1, sensitivity: "header-only" });
    // 单条读：明确失败，**不半懂不懂地读出来**。
    expect((await failure(() => older.collections.open("projects").get("p1"))).code).toBe(
      "APPDATA_SHAPE_UNKNOWN",
    );
    // 列表：隔离那一行，说得出为什么。
    const page = await older.collections.open("projects").list();
    expect(page.rows).toEqual([]);
    expect(page.quarantined[0]?.why).toContain("only knows up to 1");
    await older.shutdown();
  });

  it("跨版本跳的迁移器不许声明", async () => {
    const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }) });
    runtime.collections.register({ id: "projects", shapeVersion: 3, sensitivity: "header-only" });
    const error = await failure(() =>
      runtime.migrate({
        collectionId: "projects",
        targetVersion: 3,
        migrators: [{ from: 1, to: 3, migrate: (h) => h }],
      }),
    );
    expect(error.code).toBe("APPDATA_MIGRATION_INVALID");
    await runtime.shutdown();
  });

  it("缺一步声明过的路径就隔离那一行，不自己想办法", async () => {
    const seeded = await seedV1();
    await seeded.shutdown();

    const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }) });
    runtime.collections.register({ id: "projects", shapeVersion: 3, sensitivity: "header-only" });
    // 只声明了 2→3，缺 1→2。
    const receipt = await runtime.migrate({
      collectionId: "projects",
      targetVersion: 3,
      migrators: [{ from: 2, to: 3, migrate: (h) => h }],
    });
    expect(receipt.migrated).toEqual([]);
    expect(receipt.quarantined).toHaveLength(3);
    expect(receipt.quarantined[0]?.why).toContain("no declared migrator from version 1");
    await runtime.shutdown();
  });
});
