import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = resolve(fileURLToPath(new URL("../../../../", import.meta.url)));
const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-01/starter-activation-cut-mismatch.v1.json", import.meta.url), "utf8"),
) as {
  fixtureId: "FX-ITEM-01-107";
  activationCut: readonly string[];
  cases: readonly { id: string }[];
};
const SCRIPT_SOURCE = readFileSync(resolve(ROOT, "scripts/test-starter-matrix.mjs"), "utf8");
const ENTRYPOINT_SOURCE = readFileSync(resolve(ROOT, "scripts/generate-entrypoints.mjs"), "utf8");
const REQUIRED_CUT = Object.freeze([
  "@prologue/sdk",
  "@prologue/sdk/agent",
  "@prologue/sdk/app-data",
  "@prologue/sdk/artifact",
  "@prologue/sdk/function",
  "@prologue/sdk/host/tauri",
  "@prologue/sdk/model",
  "@prologue/sdk/permissions",
  "@prologue/sdk/session",
  "@prologue/sdk/testing",
  "@prologue/sdk/tool",
]);

function runStarterMatrix(args: readonly string[]) {
  return spawnSync(process.execPath, ["scripts/test-starter-matrix.mjs", ...args], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 120000,
    maxBuffer: 1048576,
  });
}

describe("WO-ITEM-01-101 CASE-09 STARTER_ACTIVATION_CUT_MISMATCH", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-107");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["case-09-mismatch", "no-scratch", "source-scan"]);
    expect(FIXTURE.activationCut).toEqual([...REQUIRED_CUT]);
    expect(SCRIPT_SOURCE).toContain('["scripts/generate-entrypoints.mjs", "--verify-only", "--json"]');
    expect(SCRIPT_SOURCE).toContain("STARTER_ACTIVATION_CUT_MISMATCH");
    expect(SCRIPT_SOURCE).not.toContain("mkdtemp");
    expect(SCRIPT_SOURCE).not.toContain("mkdir");
    expect(SCRIPT_SOURCE).not.toContain("createEntrypointPlan");
    expect(SCRIPT_SOURCE).not.toContain("npm");
    expect(SCRIPT_SOURCE).not.toContain("pnpm");
    expect(SCRIPT_SOURCE).not.toContain("prologue-sdk.tgz");
    expect(ENTRYPOINT_SOURCE).not.toContain('specifier === "@prologue/sdk/artifact"');
    expect(ENTRYPOINT_SOURCE).toContain("TESTING_SPECIFIER");
    expect(ENTRYPOINT_SOURCE).toContain("HOST_TAURI_SPECIFIER");
  });

  it("CASE-09 rejects before scratch when current plan is not the 11-cut", () => {
    const result = runStarterMatrix(["--fixture", "FX-ITEM-01-107"]);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout.endsWith("\n")).toBe(true);
    const receipt = JSON.parse(result.stdout) as {
      schemaVersion: number;
      status: string;
      code: string;
      required: readonly string[];
      implemented: readonly string[];
    };
    expect(Object.keys(receipt)).toEqual(["schemaVersion", "status", "code", "required", "implemented"]);
    expect(receipt.schemaVersion).toBe(1);
    expect(receipt.status).toBe("rejected");
    expect(receipt.code).toBe("STARTER_ACTIVATION_CUT_MISMATCH");
    expect(receipt.required).toEqual([...REQUIRED_CUT]);
    expect(receipt.implemented).not.toEqual([...REQUIRED_CUT]);
    expect(receipt.implemented).toContain("@prologue/sdk");
    expect(receipt.implemented).toContain("@prologue/sdk/testing");
    expect(receipt.implemented).toContain("@prologue/sdk/host/tauri");
    expect(receipt.implemented).not.toContain("@prologue/sdk/artifact");
    expect(receipt.implemented.length).toBe(10);
  });

  it("does not accept extra argv or a second fixture path", () => {
    const extra = runStarterMatrix(["--fixture", "FX-ITEM-01-107", "--out", "receipt.json"]);
    expect(extra.status).toBe(1);
    expect(extra.stdout).toBe("");
    expect(extra.stderr).toBe("STARTER_MATRIX_INPUT_INVALID\n");
    const escaped = runStarterMatrix(["--fixture", "../starter-activation-cut-mismatch.v1.json"]);
    expect(escaped.status).toBe(1);
    expect(escaped.stdout).toBe("");
    expect(escaped.stderr).toBe("STARTER_MATRIX_INPUT_INVALID\n");
    expect(dirname(resolve(ROOT, "packages/sdk/test/fixtures/item-01/starter-activation-cut-mismatch.v1.json"))).toContain("item-01");
  });
});
