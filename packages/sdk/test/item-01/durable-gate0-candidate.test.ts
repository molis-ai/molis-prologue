import { execFileSync } from "node:child_process";
import { mkdtemp, lstat, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildSdkRc } from "../../../../scripts/build-sdk-rc.mjs";

const ROOT = join(import.meta.dirname, "../../../..");
const BUILD_ID = "item-01-113-gate0";
const TARBALL_NAME = "prologue-sdk-1.0.0-rc.3.tgz";
const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("WO-ITEM-01-113 durable Gate 0 VERIFIED candidate", () => {
  it("leaves a 623-path VERIFIED staging readable after shipped buildSdkRc returns", async () => {
    const previous = process.cwd();
    const scratch = await realpath(await mkdtemp(join(tmpdir(), "prologue-rc-m2-gate0-")));
    temporaryRoots.push(scratch);
    process.chdir(ROOT);
    let built: Awaited<ReturnType<typeof buildSdkRc>>;
    try {
      built = await buildSdkRc({ scratchRoot: scratch, buildId: BUILD_ID });
    } finally {
      process.chdir(previous);
    }

    const staging = join(scratch, "staging", BUILD_ID);
    const tarballPath = join(staging, TARBALL_NAME);
    const verifiedPath = join(staging, "VERIFIED");
    const locatorPath = join(staging, "rc-candidate-locator.json");

    expect((await lstat(verifiedPath)).isFile()).toBe(true);
    expect((await lstat(tarballPath)).isFile()).toBe(true);
    expect((await lstat(locatorPath)).isFile()).toBe(true);
    expect(built.status).toBe("verified");
    expect(built.buildId).toBe(BUILD_ID);

    const paths = execFileSync("tar", ["-tzf", tarballPath], { encoding: "utf8" })
      .split("\n")
      .filter((line) => line !== "");
    expect(paths).toHaveLength(623);
    expect(paths).toContain("package/dist/composition/m2-runtime.js");
    expect(paths).toContain("package/dist/model/adapters/model-catalog-admin-registration.js");
    expect(paths).toContain("package/dist/model/adapters/model-resolution-freeze.js");
    expect(paths).toContain("package/dist/model/adapters/model-resolution-credential.js");
    expect(paths).toContain("package/dist/model/adapters/provider-adapter-registry.js");
    expect(paths).toContain("package/dist/model/adapters/credential-admin-registration.js");
    expect(paths).toContain("package/dist/model/adapters/credential-host-tauri.js");
    expect(paths).toContain("package/dist/model/adapters/openai.js");
    expect(paths).toContain("package/dist/model/adapters/openai-chat-completions-core.js");
    expect(paths).toContain("package/dist/policy/adapters/m2-memory-policy-receipt.js");
    expect(paths.some((path) => path.startsWith("package/native/"))).toBe(false);

    const locator = JSON.parse(await readFile(locatorPath, "utf8")) as {
      schemaVersion: unknown;
      artifacts?: { tarball?: { path?: unknown } };
    };
    expect(locator.schemaVersion).toBe(1);
    expect(locator.artifacts?.tarball?.path).toBe(TARBALL_NAME);
  }, 300_000);
});
