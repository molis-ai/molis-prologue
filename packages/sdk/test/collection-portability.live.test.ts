import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type CollectionExport, type PrologueError, type Runtime } from "../src/index.js";
import { exportCollection, importCollection } from "../src/experimental.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let store: string;

beforeEach(() => {
  store = mkdtempSync(join(tmpdir(), "port-store-"));
});
afterEach(() => rmSync(store, { recursive: true, force: true }));

async function ready(shapeVersion = 1): Promise<Runtime> {
  const runtime = await createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: mkdtempSync(join(store, "port-")) }),
    preset: "local-agent",
    network: { model: true },
  });
  runtime.collections.register({ id: "notes", shapeVersion, sensitivity: "header-only" });
  return runtime;
}

const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("导出", () => {
  it("**密钥引用和授权根引用不进包**", async () => {
    // 它们绑这台机器。搬过去之后指向的东西不存在，而包里那个 id
    // 看起来仍然像一个有效引用——那比缺了它更难查。
    const runtime = await ready();
    const notes = runtime.collections.open("notes");
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const root = await runtime.workspace.authorize({ path: store });
    await notes.create({
      id: "n1",
      header: { title: "keep me", key: cred.ref, folder: root.ref },
    });

    const held = await exportCollection({ collection: notes });
    const row = held.rows[0];
    expect(row?.header["title"]).toBe("keep me");
    expect(row?.header["key"]).toBeUndefined();
    expect(row?.header["folder"]).toBeUndefined();
    // 整份包里一个字都没有。
    expect(JSON.stringify(held)).not.toContain(cred.ref.id);
    expect(JSON.stringify(held)).not.toContain(root.ref.id);
  });

  it("带 schema 版本，有界，超了说出来", async () => {
    const runtime = await ready();
    const notes = runtime.collections.open("notes");
    for (const id of ["a", "b", "c"]) {
      await notes.create({ id, header: { title: id } });
    }
    const held = await exportCollection({ collection: notes, maxRows: 2 });
    expect(held.schemaVersion).toBe(1);
    expect(held.rows).toHaveLength(2);
    expect(held.omitted).toBe(1);
  });
});

describe("导入", () => {
  async function packOf(): Promise<CollectionExport> {
    const source = await ready();
    const notes = source.collections.open("notes");
    await notes.create({ id: "n1", header: { title: "one" } });
    await notes.create({ id: "n2", header: { title: "two" } });
    return exportCollection({ collection: notes });
  }

  it("导入锁定未写的行，单行无法复制也能继续", async () => {
    const runtime = await ready();
    const notes = runtime.collections.open("notes");
    const row = { id: "n2", header: { nested: { title: "two" } } };
    const rows = [{ id: "n1", header: { title: "one" } }, { id: "bad", header: { invalid: () => 0 } }, row];
    const importing = importCollection({ collection: notes, operationPrefix: "snapshot", held: { ...await packOf(), rows } });
    row.header.nested.title = "late";
    rows.pop();
    expect(await importing).toMatchObject({ written: 2, rejected: [{ id: "bad" }] });
    expect((await notes.get("n2"))?.header).toEqual({ nested: { title: "two" } });
    await runtime.shutdown();
  });

  it("导出再导入，内容对得上", async () => {
    const held = await packOf();
    const target = await ready();
    const notes = target.collections.open("notes");
    const receipt = await importCollection({
      collection: notes,
      held,
      operationPrefix: "import-1",
    });
    expect(receipt.written).toBe(2);
    expect(receipt.rejected).toEqual([]);
    expect((await notes.get("n1"))?.header["title"]).toBe("one");
  });

  it("**导入两次不产生重复行**", async () => {
    const held = await packOf();
    const target = await ready();
    const notes = target.collections.open("notes");
    await importCollection({ collection: notes, held, operationPrefix: "import-1" });
    const again = await importCollection({ collection: notes, held, operationPrefix: "import-1" });
    // 同一份包重放落地的是同一批。
    expect(again.written).toBe(2);
    expect(again.rejected).toEqual([]);
    expect((await notes.list()).rows).toHaveLength(2);
  });

  it("**别的版本戳和认不得的键照常导入**", async () => {
    const held = { ...(await packOf()), schemaVersion: 99, extension: true };
    const target = await ready();
    const receipt = await importCollection({
      collection: target.collections.open("notes"),
      held,
      operationPrefix: "import-1",
    });
    expect(receipt.written).toBe(2);
    expect(receipt.rejected).toEqual([]);
  });

  it("**缺核心内容才整份拒绝**", async () => {
    const { rows: _rows, ...withoutRows } = await packOf();
    const target = await ready();
    const failed = await failure(() =>
      importCollection({
        collection: target.collections.open("notes"),
        held: withoutRows as unknown as Awaited<ReturnType<typeof packOf>>,
        operationPrefix: "import-1",
      }),
    );
    expect(failed.code).toBe("APPDATA_IMPORT_UNSUPPORTED");
    // 一行都没落地。
    expect((await target.collections.open("notes").list()).rows).toEqual([]);
  });

  it("拿错集合的包也整份拒绝", async () => {
    const held = { ...(await packOf()), collectionId: "somewhere-else" };
    const target = await ready();
    expect(
      (
        await failure(() =>
          importCollection({
            collection: target.collections.open("notes"),
            held,
            operationPrefix: "import-1",
          }),
        )
      ).code,
    ).toBe("APPDATA_IMPORT_UNSUPPORTED");
  });

  it("**单条形状不合只拒那一条，并报出是哪一条**", async () => {
    // 一份三千行的包因为一行不合而整份退回，人得自己去找是哪一行。
    const base = await packOf();
    const held: CollectionExport = {
      ...base,
      rows: [base.rows[0] as never, { id: "old", header: { title: "stale" }, shapeVersion: 0 }, { id: "broken", header: [] as never }],
    };
    const target = await ready();
    const notes = target.collections.open("notes");
    const receipt = await importCollection({ collection: notes, held, operationPrefix: "i-2" });
    expect(receipt.written).toBe(2);
    expect(receipt.rejected.map((one) => one.id)).toEqual(["broken"]);
    expect(await notes.get("old")).toMatchObject({ shapeVersion: 0, header: { title: "stale" } });
    // 好的那一条照常落地。
    expect(await notes.get("n1")).toBeDefined();
  });
});

it("exports beyond 10000 on disk and applies only the supplied row budget", async () => {
  const rt = await ready();
  try {
    const collection = rt.collections.open("notes");
    const count = 10001;
    for (let i = 0; i < count; i += 100) {
      await collection.writeBatch(Array.from({ length: Math.min(100, count - i) }, (_, k) => ({
        id: "n" + String(i + k).padStart(5, "0"), expectedVersion: 0, header: { position: i + k },
      })));
    }
    const all = await exportCollection({ collection });
    expect(all.omitted).toBe(0);
    expect(all.rows.map(row => row.header.position)).toEqual(Array.from({ length: count }, (_, i) => i));
    expect(await exportCollection({ collection, maxRows: 0 })).toMatchObject({ rows: [], omitted: count });
  } finally { await rt.shutdown(); }
}, 30000);

it("retains 75 nested levels and an absent shape label through export and import", async () => {
  const a = await ready(), b = await ready(4);
  try {
    let tree: Record<string, unknown> = { keep: "last", hidden: { kind: "credential", id: "local" } };
    for (let i = 0; i < 75; i++) tree = { child: tree };
    const from = a.collections.open("notes"), to = b.collections.open("notes");
    await from.create({ id: "deep", header: tree });
    const held = await exportCollection({ collection: from });
    const unlabelled = { id: "other", header: { title: "source" } };
    await importCollection({ collection: to, held: { ...held, rows: [...held.rows, unlabelled] }, operationPrefix: "test" });
    expect((await to.get("other"))?.shapeVersion).toBeUndefined();
    let value = (await to.get("deep"))!.header;
    for (let i = 0; i < 75; i++) value = value.child as Record<string, unknown>;
    expect(value).toEqual({ keep: "last" });
  } finally { await a.shutdown(); await b.shutdown(); }
});

it("does not accept array properties that disappear in JSON", async () => {
  const rt = await ready(), notes = rt.collections.open("notes");
  try {
    const header = { values: Object.assign([1, 2], { label: "lost" }) };
    await expect(notes.create({ id: "a", header })).rejects.toMatchObject({ code: "APPDATA_HEADER_UNSAFE" });
    await expect(notes.writeBatch([{ id: "b", header, expectedVersion: 0 }])).rejects.toMatchObject({ code: "APPDATA_HEADER_UNSAFE" });
    expect((await notes.list()).rows).toEqual([]);
  } finally { await rt.shutdown(); }
});

it.each(["cancel", "unknown", "guard"])("stops dispatch at the second row on %s", async mode => {
  const controller = new AbortController(), hold = Promise.withResolvers<void>();
  const root = mkdtempSync(join(store, "import-"));
  const host = createNodeHost({ storageRoot: root });
  const rt = await createRuntime({ app: APP, host, storageGuard: { beforeWrite({ entries }) {
    if (mode === "guard" && entries.some(row => row.id === "b")) throw new Error("application failure");
    if (mode === "cancel" && entries.some(row => row.id === "b")) {
      controller.abort();
      return hold.promise;
    }
  } } });
  rt.collections.register({ id: "notes", sensitivity: "header-only" });
  const commit = host.storage.commit.bind(host.storage), read = host.storage.get.bind(host.storage);
  let lost = false;
  host.storage.commit = async request => {
    const result = await commit(request);
    if (mode === "unknown" && request.id === "b") { lost = true; throw new Error("lost"); }
    return result;
  };
  host.storage.get = async request => {
    if (lost && request.id === "b") throw new Error("read back failed");
    return read(request);
  };
  try {
    const rows = ["a","b","c"].map(id => ({ id, header: { value: id } }));
    const result = await importCollection({ collection: rt.collections.open("notes"), operationPrefix: mode, signal: controller.signal,
      held: { schemaVersion: 1, collectionId: "notes", rows, omitted: 0 } });
    expect(result).toMatchObject({ written: 1, rejected: [], stopped: { index: 1, id: "b",
      code: mode === "cancel" ? "CANCELLED" : mode === "guard" ? "STORAGE_UNAVAILABLE" : "STORAGE_RECONCILE_REQUIRED" } });
  } finally { hold.resolve(); await rt.shutdown(); }
  const again = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
  try {
    again.collections.register({ id: "notes", sensitivity: "header-only" });
    const page = await again.collections.open("notes").list();
    expect(page.rows.map(row => row.id)).toEqual(mode !== "unknown" ? ["a"] : ["a", "b"]);
  } finally { await again.shutdown(); }
});

it("stops a queued same-key import independently of the active writer", async () => {
  const gate = Promise.withResolvers<void>(), entered = Promise.withResolvers<void>();
  const controller = new AbortController();
  let attempts = 0;
  const rt = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }), storageGuard: {
    beforeWrite({ entries }) {
      if (entries.some(e => e.id === "queued")) { attempts++; entered.resolve(); return gate.promise; }
    },
  } });
  rt.collections.register({ id: "notes", sensitivity: "header-only" });
  const collection = rt.collections.open("notes");
  const input = { collection, operationPrefix: "same", held: {
    schemaVersion: 1 as const, collectionId: "notes", omitted: 0, rows: [{ id: "queued", header: { mode: "test" } }],
  } };
  const first = importCollection(input);
  try {
    await entered.promise;
    const waiting = importCollection({ ...input, signal: controller.signal });
    await new Promise(resolve => setTimeout(resolve, 30));
    controller.abort();
    const settled = await Promise.race([waiting, new Promise(resolve => setTimeout(() => resolve("blocked"), 500))]);
    expect(settled).toMatchObject({ written: 0, stopped: { index: 0, id: "queued", code: "CANCELLED" } });
    expect(await collection.get("queued")).toBeUndefined();
  } finally {
    gate.resolve();
    expect(await first).toMatchObject({ written: 1 });
    expect((await collection.get("queued"))?.version).toBe(1);
    expect(attempts).toBe(1);
    await rt.shutdown();
  }
});
