import { DatabaseSync } from "node:sqlite";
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

  it("头里不许夹带裸字节；字段名不被当成密钥猜", async () => {
    const trips = runtime.collections.open("trips");
    const header = { title: "x", tokenCount: 1200, maxTokens: 4096, sortKey: "day", keyPoints: ["temple"] };
    expect((await trips.create({ id: "t1", header })).header).toEqual(header);
    expect(
      (await failure(() => trips.create({ id: "t2", header: { title: "x", blob: new Uint8Array([1]) } })))
        .code,
    ).toBe("APPDATA_HEADER_UNSAFE");
    expect((await trips.get("t1"))?.header).toEqual(header);
    expect(await trips.get("t2")).toBeUndefined();
  });

  it("嵌套 JSON 可往返；任意层非 JSON 值拒绝且零写入", async () => {
    const trips = runtime.collections.open("trips");
    const header = { profile: { title: "Kyoto", tags: ["trip", { days: 5 }, null] } };
    await trips.create({ id: "valid", header });
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    for (const bad of [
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
        { id: "b", expectedVersion: 0, header: { when: new Date() } },
      ]),
    );
    expect(error.code).toBe("APPDATA_HEADER_UNSAFE");
    expect(await trips.get("a")).toBeUndefined();
  });

  it("翻页按 key 的稳定键集走：中间有无关写入照样翻完，已有的行不重不漏", async () => {
    const trips = runtime.collections.open("trips");
    for (let i = 0; i < 5; i += 1) {
      await trips.create({ id: `t${i}`, header: { n: i } });
    }
    const first = await trips.list({ limit: 2 });
    expect(first.rows.map(row => row.id)).toEqual(["t0", "t1"]);
    expect(first.cursor).toBeDefined();

    // 中间有人写了几条：改一条已翻过的、改一条还没翻到的、再新建一条。
    await trips.update({ id: "t0", expectedVersion: first.rows[0]!.version, header: { n: 100 } });
    const t3 = await trips.get("t3");
    await trips.update({ id: "t3", expectedVersion: t3!.version, header: { n: 300 } });
    await trips.create({ id: "t9", header: { n: 9 } });

    const seen = [...first.rows.map(row => row.id)];
    let cursor = first.cursor;
    while (cursor !== undefined) {
      const page = await trips.list({ limit: 2, cursor });
      seen.push(...page.rows.map(row => row.id));
      cursor = page.cursor;
    }
    expect(seen).toEqual(["t0", "t1", "t2", "t3", "t4", "t9"]);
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

  it("迁移生成嵌套非 JSON 值时隔离，磁盘保留原版本", async () => {
    const runtime = await seedV1();
    const receipt = await runtime.migrate({
      collectionId: "projects", targetVersion: 2,
      migrators: [{ from: 1, to: 2, migrate: h => ({ ...h, profile: [{ bytes: new Uint8Array([1]) }] }) }],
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

  it.each([null, undefined])("迁移器抛 %s 隔离一行，重启后只扫描未处理行", async (reason) => {
    const seeded = await seedV1();
    await seeded.shutdown();
    const start = async () => {
      const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }) });
      runtime.collections.register({ id: "projects", shapeVersion: 2, sensitivity: "header-only" });
      return runtime;
    };
    const runtime = await start();
    const input = { collectionId: "projects", targetVersion: 2, batchSize: 1,
      migrators: [{ ...toV2, migrate(header: Readonly<Record<string, unknown>>) {
        if (header.name === "p0") throw reason;
        return toV2.migrate(header);
      } }],
    };
    expect((await runtime.migrate({ ...input, batchSize: 0 })).migrated).toEqual([]);
    const first = await runtime.migrate(input);
    expect(first).toMatchObject({ quarantined: [{ id: "p0" }], migrated: ["p1"], stoppedAtSafePoint: true });
    expect(first.cursor).toBeTruthy();
    await runtime.shutdown();
    const next = await start();
    const second = await next.migrate({ ...input, cursor: first.cursor! });
    expect(second).toMatchObject({ migrated: ["p2"], alreadyCurrent: [], quarantined: [], stoppedAtSafePoint: false });
    expect(second.cursor).toBeUndefined();
    expect(await next.collections.open("projects").get("p2")).toMatchObject({ shapeVersion: 2, header: { name: "p2", archived: false } });
    await next.shutdown();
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

  it("未声明编号也能保存可枚举业务字段，坏封套单独报告", async () => {
    const rt = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }) });
    try {
      rt.collections.register({ id: "letters", sensitivity: "header-only" });
      const table = rt.collections.open("letters");
      class Point { x = 3; distance() { return this.x; } }
      const point = new Point();
      const first = table.create({ id: "p1", header: { point } });
      point.x = 9;
      await first;
      await table.create({ id: "p2", header: { nested: { x: 2 } } });
      const db = new DatabaseSync(join(store, "records.sqlite"));
      try {
        expect(db.prepare("UPDATE records SET envelope=? WHERE kind=? AND id=?").run(Buffer.from("{}"), APP.appId + "~app.letters", "p2").changes).toBe(1);
      } finally { db.close(); }
      const page = await table.list();
      expect(page.rows).toEqual([{ id: "p1", version: 1, header: { point: { x: 3 } }, hasSecureBody: false }]);
      expect(page.quarantined.map(row => row.id)).toEqual(["p2"]);
    } finally { await rt.shutdown(); }
  });

  it("较新编号的记录可读取，不自动改写或降级", async () => {
    // 用 v2 写下去，再用只认识 v1 的代码打开——相当于代码退了版本。
    const newer = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }) });
    newer.collections.register({ id: "projects", shapeVersion: 2, sensitivity: "header-only" });
    await newer.collections.open("projects").create({ id: "p1", header: { name: "x", archived: false } });
    await newer.shutdown();

    const older = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }) });
    older.collections.register({ id: "projects", shapeVersion: 1, sensitivity: "header-only" });
    const projects = older.collections.open("projects");
    const original = await projects.get("p1");
    expect(original).toMatchObject({ version: 1, shapeVersion: 2, header: { name: "x", archived: false } });
    expect(await projects.list()).toMatchObject({ rows: [original], quarantined: [] });
    await expect(projects.update({ id: "p1", expectedVersion: 2, header: {} })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect(await projects.get("p1")).toEqual(original);
    await older.shutdown();
  });

  it("迁移器可以跨版本跳（n → n+k），走不通的远跳会退回能到目标的那条路", async () => {
    const seeded = await seedV1();
    await seeded.shutdown();

    const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }) });
    runtime.collections.register({ id: "projects", shapeVersion: 4, sensitivity: "header-only" });
    const receipt = await runtime.migrate({
      collectionId: "projects",
      targetVersion: 4,
      migrators: [
        // 1→3 跳得最远，但 3 之后没有路；1→2→4 才到得了。
        { from: 1, to: 3, migrate: (h) => ({ ...h, via: "1-3" }) },
        { from: 1, to: 2, migrate: (h) => ({ ...h, via: "1-2" }) },
        { from: 2, to: 4, migrate: (h) => ({ ...h, via: `${String(h.via)}-4` }) },
      ],
    });
    expect([...receipt.migrated].sort()).toEqual(["p0", "p1", "p2"]);
    const rows = (await runtime.collections.open("projects").list()).rows;
    expect(rows.every((row) => row.shapeVersion === 4 && row.header.via === "1-2-4")).toBe(true);
    await runtime.shutdown();
  });

  it("往回或原地的迁移器是声明错误，当场说出来", async () => {
    const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }) });
    runtime.collections.register({ id: "projects", shapeVersion: 3, sensitivity: "header-only" });
    const error = await failure(() =>
      runtime.migrate({
        collectionId: "projects",
        targetVersion: 3,
        migrators: [{ from: 2, to: 2, migrate: (h) => h }],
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
    expect(receipt.quarantined[0]?.why).toContain("no declared migrator path from version 1");
    await runtime.shutdown();
  });
});

it("same-name application data, migration, and purge never address Session records", async () => {
  const root = mkdtempSync(join(tmpdir(), "isolated-collection-"));
  const start = () => createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
  let runtime: Runtime | undefined;
  try {
    runtime = await start();
    const session = await runtime.sessions.create();
    await session.setObjective({ description: "keep this session", conditions: [{ kind: "changed-files" }] });
    const id = session.ref.id;
    const registration: { id: string; sensitivity: "header-only" | "secure-body"; shapeVersion: number } =
      { id: "sessions", shapeVersion: 1, sensitivity: "secure-body" };
    runtime.collections.register(registration);
    registration.id = "effects"; registration.shapeVersion = 9; registration.sensitivity = "header-only";
    const records = runtime.collections.open("sessions");
    expect((await records.list()).rows).toEqual([]);
    expect(await records.get(id)).toBeUndefined();
    const body = new Uint8Array([4, 7, 9]);
    await records.writeBatch([{ id, expectedVersion: 0, header: { title: "app" }, body },
      { id: "other", expectedVersion: 0, header: { title: "separate" } }]);
    const saved = await records.get(id);
    expect(saved).toMatchObject({ shapeVersion: 1, version: 1, header: { title: "app" } });
    const migrated = await runtime.migrate({ collectionId: "sessions", targetVersion: 2,
      migrators: [{ from: 1, to: 2, migrate: header => ({ ...header, migrated: true }) }] });
    expect([...migrated.migrated].sort()).toEqual([id, "other"].sort());
    expect(migrated.quarantined).toEqual([]);
    await runtime.shutdown();
    runtime = await start();
    runtime.collections.register({ id: "sessions", shapeVersion: 2, sensitivity: "secure-body" });
    const again = runtime.collections.open("sessions");
    expect((await again.get(id))?.header).toEqual({ title: "app", migrated: true });
    expect(await again.readBody(id)).toEqual(body);
    await again.remove({ id, expectedVersion: 2 });
    await again.purge(id);
    expect(await again.get(id)).toBeUndefined();
    await runtime.shutdown();
    runtime = await start();
    const live = await runtime.sessions.open(session.ref);
    expect((await live?.objective())?.description).toBe("keep this session");
  } finally {
    await runtime?.shutdown();
    rmSync(root, { recursive: true, force: true });
  }
});

it("keeps sensitivity and operation receipts independent of mutable callers", async () => {
  const root = mkdtempSync(join(tmpdir(), "receipt-snapshot-"));
  const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
  try {
    const registration: { id: string; sensitivity: "header-only" | "secure-body"; shapeVersion: number } =
      { id: "notes", sensitivity: "header-only", shapeVersion: 1 };
    runtime.collections.register(registration);
    registration.sensitivity = "secure-body";
    const notes = runtime.collections.open("notes");
    await expect(notes.create({ id: "n1", header: {}, body: new Uint8Array([7]) })).rejects.toMatchObject({ code: "APPDATA_HEADER_UNSAFE" });
    const input = { id: "n1", operationId: "one", header: { tags: ["a"] } };
    const created = await notes.create(input);
    (created.header.tags as string[]).push("edited");
    const repeated = await notes.create(input);
    expect(repeated.header).toEqual({ tags: ["a"] });
    (repeated.header.tags as string[]).push("edited");
    expect((await notes.writeBatch([{ ...input, expectedVersion: 0 }]))[0]?.header).toEqual({ tags: ["a"] });
    expect((await notes.get("n1"))?.version).toBe(1);
  } finally {
    await runtime.shutdown();
    rmSync(root, { recursive: true, force: true });
  }
});

it("confirms lost acknowledgements, including encrypted bodies and every member of a batch, without replay", async () => {
  const root = mkdtempSync(join(tmpdir(), "collection-confirm-"));
  const host = createNodeHost({ storageRoot: root });
  const runtime = await createRuntime({ app: APP, host });
  try {
    runtime.collections.register({ id: "items", shapeVersion: 1, sensitivity: "secure-body" });
    const records = runtime.collections.open("items");
    const commit = host.storage.commit.bind(host.storage), batch = host.storage.commitBatch.bind(host.storage);
    let calls = 0;
    host.storage.commit = async row => {
      const result = await commit(row);
      if (row.kind.endsWith("~app.items")) { calls++; throw new Error("lost acknowledgement"); }
      return result;
    };
    host.storage.commitBatch = async rows => {
      const result = await batch(rows);
      if (rows[0]?.kind.endsWith("~app.items")) { calls++; throw new Error("lost batch acknowledgement"); }
      return result;
    };
    const one = { id: "one", operationId: "one", header: { owner: "shop" }, body: new Uint8Array([1, 3, 7]) };
    const saved = await records.create(one);
    expect(saved.version).toBe(1);
    expect(await records.create(one)).toEqual(saved);
    const items = [{ ...one, id: "two", operationId: "two", expectedVersion: 0 },
      { id: "three", operationId: "three", expectedVersion: 0, header: { owner: "other" } }];
    const initial = await records.writeBatch(items);
    expect(initial.map(row => [row.id, row.version])).toEqual([["two", 1], ["three", 1]]);
    expect(await records.writeBatch(items)).toEqual(initial);
    expect(await records.readBody("two")).toEqual(one.body);
    expect(calls).toBe(2);
    await expect(records.create({ id: one.id, header: one.header, body: one.body })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    const actualRead = host.storage.readSecure.bind(host.storage);
    host.storage.readSecure = async input => input.id === "four" ? new Uint8Array([1, 3, 0]) : actualRead(input);
    await expect(records.writeBatch([{ ...one, id: "four", operationId: "four", expectedVersion: 0 },
      { ...one, id: "five", operationId: "five", expectedVersion: 0 }])).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    expect(calls).toBe(3);
    expect((await records.get("five"))?.version).toBe(1);
  } finally {
    await runtime.shutdown();
    rmSync(root, { recursive: true, force: true });
  }
});

it("checks the complete storage address before publishing a collection, and snapshots migration across I/O", async () => {
  const root = mkdtempSync(join(tmpdir(), "collection-migration-"));
  const host = createNodeHost({ storageRoot: root });
  const runtime = await createRuntime({ app: APP, host });
  try {
    const oversized = "a".repeat(128);
    expect(() => runtime.collections.register({ id: oversized, shapeVersion: 1, sensitivity: "secure-body" })).toThrow();
    expect(runtime.collections.list()).toHaveLength(0);
    await expect(runtime.migrate({ collectionId: oversized, targetVersion: 1, migrators: [] })).rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
    runtime.collections.register({ id: "dates", shapeVersion: 1, sensitivity: "secure-body" });
    await runtime.collections.open("dates").create({ id: "day", header: {}, body: new Uint8Array([1]) });
    const list = host.storage.list.bind(host.storage), read = host.storage.readSecure.bind(host.storage);
    const listing = Promise.withResolvers<void>(), go = Promise.withResolvers<void>();
    const reading = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>();
    host.storage.list = async query => {
      if (query.kind.endsWith("~app.dates")) { listing.resolve(); await go.promise; }
      return list(query);
    };
    host.storage.readSecure = async query => {
      if (query.id === "day") { reading.resolve(); await finish.promise; }
      return read(query);
    };
    const result = { tag: ["initial"] };
    const step = { from: 1, to: 2, migrate: () => result };
    const active = runtime.migrate({ collectionId: "dates", targetVersion: 2, migrators: [step] });
    await listing.promise; step.migrate = () => ({ tag: ["late function"] }); go.resolve();
    await reading.promise; result.tag.push("late output"); finish.resolve();
    expect((await active).migrated).toEqual(["day"]);
    await runtime.shutdown();
    const next = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
    try {
      next.collections.register({ id: "dates", shapeVersion: 2, sensitivity: "secure-body" });
      expect((await next.collections.open("dates").get("day"))?.header).toEqual({ tag: ["initial"] });
    } finally { await next.shutdown(); }
  } finally {
    if (runtime.state !== "stopped") await runtime.shutdown();
    rmSync(root, { recursive: true, force: true });
  }
});
