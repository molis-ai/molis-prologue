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
    host: createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "port-")) }),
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
      rows: [base.rows[0] as never, { id: "old", header: { title: "stale" }, shapeVersion: 0 }],
    };
    const target = await ready();
    const notes = target.collections.open("notes");
    const receipt = await importCollection({ collection: notes, held, operationPrefix: "i-2" });
    expect(receipt.written).toBe(1);
    expect(receipt.rejected.map((one) => one.id)).toEqual(["old"]);
    expect(receipt.rejected[0]?.why).toContain("shape 0");
    // 好的那一条照常落地。
    expect(await notes.get("n1")).toBeDefined();
  });
});
