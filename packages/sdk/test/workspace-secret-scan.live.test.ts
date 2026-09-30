import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type PrologueError, type Runtime } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const AWS = "AKIAIOSFODNN7EXAMPLE";
let project: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "secret-scan-"));
  writeFileSync(join(project, "a.ts"), "export const a = 1;\n");
  writeFileSync(join(project, "keys.ts"), `export const old = "${AWS}";\nexport const b = 1;\n`);
});
afterEach(() => rmSync(project, { recursive: true, force: true }));

async function ready(): Promise<{
  runtime: Runtime;
  rootRef: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"];
}> {
  const runtime = await createRuntime({
    app: APP,
    host: createNodeHost({ storageRoot: mkdtempSync(join(tmpdir(), "secret-scan-store-")) }),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user" as const, effect: "allow" as const, kinds: ["mutate-local" as const] }],
  });
  const grant = await runtime.workspace.authorize({ path: project });
  return { runtime, rootRef: grant.ref };
}

const failure = (run: () => Promise<unknown>): Promise<PrologueError> =>
  run().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

describe("写前扫密钥（真实 Node Host、真实磁盘）", () => {
  it("新加的行带密钥：零提案、零写入，盘上一个字节没动", async () => {
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const error = await failure(() =>
      mutator.preparePatch({ path: "config.ts", nextText: `export const key = "${AWS}";\n` }),
    );
    expect(error.code).toBe("WORKSPACE_SECRET_DETECTED");
    expect(error.message).not.toContain(AWS);
    expect(() => readFileSync(join(project, "config.ts"))).toThrow();
    await runtime.shutdown();
  });

  it("文件里本来就有的密钥行不动，改别的行照常落盘", async () => {
    const { runtime, rootRef } = await ready();
    const reader = runtime.workspace.reader(rootRef, runtime.workspace.ignoreFor(rootRef));
    await reader.read({ path: "keys.ts" });
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const plan = await mutator.preparePatch({
      path: "keys.ts",
      nextText: `export const old = "${AWS}";\nexport const b = 2;\n`,
    });
    const receipt = await mutator.applyPatch(plan, await runtime.readClock());
    expect(receipt.path).toBe("keys.ts");
    expect(readFileSync(join(project, "keys.ts"), "utf8")).toBe(
      `export const old = "${AWS}";\nexport const b = 2;\n`,
    );
    await runtime.shutdown();
  });

  it("不带密钥的写照旧落盘", async () => {
    const { runtime, rootRef } = await ready();
    const mutator = runtime.createMutator({ rootRef, mode: "build" });
    const plan = await mutator.preparePatch({ path: "notes.md", nextText: "plain notes\n" });
    await mutator.applyPatch(plan, await runtime.readClock());
    expect(readFileSync(join(project, "notes.md"), "utf8")).toBe("plain notes\n");
    await runtime.shutdown();
  });
});
