import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  createIgnoreRules,
  createRuntime,
  type PrologueError,
  type Runtime,
  type WorkspaceGrant,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

let a: string;
let b: string;
const stores: string[] = [];

beforeEach(() => {
  a = mkdtempSync(join(tmpdir(), "prologue-grant-a-"));
  b = mkdtempSync(join(tmpdir(), "prologue-grant-b-"));
  mkdirSync(join(a, "src"));
  writeFileSync(join(a, "src", "one.ts"), "export const one = 1;\n");
  writeFileSync(join(a, ".gitignore"), "secret.txt\n");
  writeFileSync(join(a, "secret.txt"), "token=must-not-be-seen\n");
  writeFileSync(join(b, "other.ts"), "export const other = 2;\n");
});

afterEach(() => {
  for (const dir of [a, b, ...stores.splice(0)]) {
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

async function live(sandbox: "read-only" | "workspace-write" = "workspace-write"): Promise<{
  runtime: Runtime;
  host: ReturnType<typeof createNodeHost>;
}> {
  const storageRoot = mkdtempSync(join(tmpdir(), "prologue-grant-store-"));
  stores.push(storageRoot);
  const host = createNodeHost({ storageRoot });
  const runtime = await createRuntime({
    app: APP,
    host,
    require: ["workspace.read"],
    preset: "local-agent",
    posture: { sandbox },
  });
  return { runtime, host };
}

describe("workspace.adopt 消费 Host 已签发的授权", () => {
  it("W-07：authorize / adopt 可以在授权时就带上人给的信任；不给照旧不信任", async () => {
    const { runtime, host } = await live("workspace-write");
    const adopted = await runtime.workspace.adopt(await host.authorizeRoot({ path: a }), { trusted: true });
    expect(adopted.trusted).toBe(true);
    expect(() => runtime.workspace.assertTrusted(adopted.ref, "A hook")).not.toThrow();
    const authorized = await runtime.workspace.authorize({ path: b, trusted: true });
    expect(runtime.workspace.get(authorized.ref)?.trusted).toBe(true);
    const plain = await runtime.workspace.authorize({ path: b });
    expect(plain.trusted).toBe(false);
    await runtime.shutdown();
  });

  it("Host 签发后 adopt 可 list/read，忽略规则与默认不信任与 authorize 一致", async () => {
    const { runtime, host } = await live("workspace-write");
    const grant = await host.authorizeRoot({ path: a });
    const adopted = await runtime.workspace.adopt(grant);

    expect(adopted.trusted).toBe(false);
    expect(adopted.workingDirectory).toBe(".");
    expect(adopted.posture).toBe("workspace-write");
    expect(adopted.displayName.length).toBeGreaterThan(0);
    expect(adopted.ignoreLines).toContain("secret.txt");
    expect(runtime.workspace.roots()).toHaveLength(1);
    expect(runtime.workspace.roots()[0]?.ref.id).toBe(grant.ref.id);
    expect(runtime.workspace.get(grant.ref)?.trusted).toBe(false);
    expect(JSON.stringify(adopted)).not.toContain(a);

    const listed = await runtime.workspace.reader(adopted.ref, runtime.workspace.ignoreFor(adopted.ref)).list({
      path: ".",
    });
    expect(listed.entries.map((one) => one.path)).toContain("src");
    expect(listed.entries.map((one) => one.path)).not.toContain("secret.txt");

    const read = await runtime.workspace
      .reader(adopted.ref, createIgnoreRules())
      .read({ path: "src/one.ts" });
    expect(read.text).toBe("export const one = 1;\n");

    // 忽略规则只管默认集合：列不出来，但点名照读（W-01）。
    const named = await runtime.workspace.reader(adopted.ref, runtime.workspace.ignoreFor(adopted.ref)).read({
      path: "secret.txt",
    });
    expect(named.text).toBe("token=must-not-be-seen\n");

    const outside = await failure(() =>
      runtime.workspace.reader(adopted.ref, createIgnoreRules()).read({ path: "../other.ts" }),
    );
    expect(outside.code).toBe("ROOT_PATH_DENIED");

    const viaAuthorize = await runtime.workspace.authorize({ path: b, posture: "read-only" });
    expect(viaAuthorize.trusted).toBe(false);
    expect(viaAuthorize.posture).toBe("read-only");
    expect(runtime.workspace.roots()).toHaveLength(2);
    expect(runtime.workspace.canWrite(adopted.ref, "src/one.ts")).toBe(true);
    expect(runtime.workspace.canWrite(viaAuthorize.ref, "other.ts")).toBe(false);
    await runtime.shutdown();
  });

  it("两个真实临时目录不混读", async () => {
    const { runtime, host } = await live();
    const grantA = await host.authorizeRoot({ path: a });
    const grantB = await host.authorizeRoot({ path: b });
    const rootA = await runtime.workspace.adopt(grantA);
    const rootB = await runtime.workspace.adopt(grantB, { posture: "read-only" });

    expect(rootA.ref.id).not.toBe(rootB.ref.id);
    expect(runtime.workspace.roots()).toHaveLength(2);
    expect(runtime.workspace.roots().map((one) => one.ref.id).sort()).toEqual(
      [rootA.ref.id, rootB.ref.id].sort(),
    );

    const fromA = await runtime.workspace.reader(rootA.ref, createIgnoreRules()).read({
      path: "src/one.ts",
    });
    expect(fromA.text).toBe("export const one = 1;\n");
    const fromB = await runtime.workspace.reader(rootB.ref, createIgnoreRules()).read({
      path: "other.ts",
    });
    expect(fromB.text).toBe("export const other = 2;\n");

    const mixed = await failure(() =>
      runtime.workspace.reader(rootA.ref, createIgnoreRules()).read({ path: "other.ts" }),
    );
    expect(mixed.code).toBe("ROOT_NOT_FOUND");
    expect(runtime.workspace.roots()).toHaveLength(2);
    await runtime.shutdown();
  });

  it("伪造、跨 Host、失效根拒绝且无新域根；既有根不受影响", async () => {
    const first = await live();
    const existing = await first.runtime.workspace.authorize({ path: a });
    expect(first.runtime.workspace.roots()).toHaveLength(1);

    const malformed = await failure(() =>
      first.runtime.workspace.adopt({
        ref: { kind: "run", id: "run-1", revision: 1 },
        displayName: "forged",
      } as unknown as WorkspaceGrant),
    );
    expect(malformed.code).toBe("RUNTIME_OPTIONS_INVALID");
    expect(first.runtime.workspace.roots()).toHaveLength(1);
    expect(first.runtime.workspace.roots()[0]?.ref.id).toBe(existing.ref.id);

    const missingShape = await failure(() =>
      first.runtime.workspace.adopt({ displayName: "no-ref" } as unknown as WorkspaceGrant),
    );
    expect(missingShape.code).toBe("RUNTIME_OPTIONS_INVALID");
    expect(first.runtime.workspace.roots()).toHaveLength(1);

    const forged = await failure(() =>
      first.runtime.workspace.adopt({
        ref: { kind: "authorized-root", id: "root-never-issued", revision: 1 },
        displayName: "ghost",
      }),
    );
    expect(forged.code).toBe("ROOT_NOT_FOUND");
    expect(first.runtime.workspace.roots()).toHaveLength(1);
    expect(first.runtime.workspace.get(existing.ref)?.displayName).toBe(existing.displayName);

    const other = await live();
    const foreignGrant = await first.host.authorizeRoot({ path: b });
    const crossed = await failure(() => other.runtime.workspace.adopt(foreignGrant));
    expect(crossed.code).toBe("ROOT_NOT_FOUND");
    expect(other.runtime.workspace.roots()).toEqual([]);
    expect(JSON.stringify(crossed)).not.toContain(b);

    const staleStore = mkdtempSync(join(tmpdir(), "prologue-grant-stale-"));
    stores.push(staleStore);
    const staleHost = createNodeHost({ storageRoot: staleStore });
    const staleRuntime = await createRuntime({
      app: APP,
      host: staleHost,
      require: ["workspace.read"],
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
    });
    const staleGrant = await first.host.authorizeRoot({ path: a });
    const stale = await failure(() => staleRuntime.workspace.adopt(staleGrant));
    expect(stale.code).toBe("ROOT_NOT_FOUND");
    expect(staleRuntime.workspace.roots()).toEqual([]);
    expect(first.runtime.workspace.roots()).toHaveLength(1);

    await first.runtime.shutdown();
    await other.runtime.shutdown();
    await staleRuntime.shutdown();
  });

  it("传入对象修改不能改变已登记根", async () => {
    const { runtime, host } = await live();
    const issued = await host.authorizeRoot({ path: a });
    const grant: WorkspaceGrant = {
      ref: { kind: issued.ref.kind, id: issued.ref.id, revision: issued.ref.revision },
      displayName: issued.displayName,
    };
    const adopted = await runtime.workspace.adopt(grant);
    const originalName = adopted.displayName;
    const originalId = adopted.ref.id;

    (grant as { displayName: string }).displayName = "mutated-name";
    (grant.ref as { id: string }).id = "mutated-id";

    expect(runtime.workspace.get(adopted.ref)?.displayName).toBe(originalName);
    expect(runtime.workspace.get(adopted.ref)?.ref.id).toBe(originalId);
    expect(runtime.workspace.roots()).toHaveLength(1);
    expect(runtime.workspace.roots()[0]?.ref.id).toBe(originalId);
    expect(runtime.workspace.roots()[0]?.displayName).toBe(originalName);
    await runtime.shutdown();
  });
});
