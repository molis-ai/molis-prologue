import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-01-110";
  contractVersion: 1;
  cases: readonly { id: string; operation: "source-scan" }[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-01/ci-workflows-v1.json", import.meta.url), "utf8"),
) as Fixture;
const CI = readFileSync(new URL("../../../../.github/workflows/ci.yml", import.meta.url), "utf8");
const RELEASE = readFileSync(
  new URL("../../../../.github/workflows/release.yml", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["ci-four-jobs", "pins-and-node", "no-publish"]);
const CHECKOUT = "actions/checkout@de0fac2e4500dabe0009e67214ff5f5447ce83dd";
const SETUP_NODE = "actions/setup-node@395ad3262231945c25e8478fd5baf05154b1d79f";
const NODE = "24.14.0";
const PARSER =
  'node -e \'const fs=require("node:fs");const r=JSON.parse(fs.readFileSync("vitest-receipt.json","utf8"));if(!r||typeof r!=="object"||Array.isArray(r)||r.success!==true||r.numFailedTests!==0||typeof r.numPassedTests!=="number"||r.numPassedTests<1||(r.numPendingTests??0)!==0||(r.numTodoTests??0)!==0)process.exit(1);\'';
const JOBS = Object.freeze([
  "architecture",
  "api-report",
  "package-integrity",
  "reproducible-build",
] as const);
const GATES = Object.freeze({
  architecture: "node scripts/check-architecture.mjs --verify-only",
  "api-report": "node scripts/generate-api-report.mjs --verify-baseline",
  "package-integrity": "packages/sdk/test/governance/package-integrity.test.ts",
  "reproducible-build": "node scripts/generate-entrypoints.mjs --verify-only",
});
const PUBLISH = Object.freeze([
  "npm publish",
  "pnpm publish",
  "cargo publish",
  "gh release",
  "twine",
]);

function jobNames(source: string): string[] {
  const block = source.split(/^jobs:\n/m)[1];
  if (block === undefined) return [];
  const names: string[] = [];
  for (const match of block.matchAll(/^  ([A-Za-z0-9-]+):\s*$/gm)) {
    const name = match[1];
    if (name !== undefined) names.push(name);
  }
  return names;
}

describe("WO-ITEM-01-009 CI and release workflows", () => {
  it("fixture identity", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-110");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("ci-four-jobs", () => {
    expect(CI.startsWith("name: ci\n")).toBe(true);
    expect(CI).toContain("pull_request:");
    expect(CI).toContain("types: [opened, synchronize, reopened]");
    expect(CI).toContain("push:");
    expect(CI).toContain("branches: [main]");
    expect(CI).toContain("permissions:\n  contents: read");
    expect(CI).toContain("group: ${{ github.workflow }}-${{ github.ref }}");
    expect(CI).not.toContain("id-token");
    expect(CI).not.toContain("packages:");
    expect(CI).not.toContain("contents: write");
    expect(jobNames(CI)).toEqual([...JOBS]);
    for (const job of JOBS) {
      expect(CI).toContain(`  ${job}:`);
      expect(CI).toContain(`runs-on: macos-15`);
      expect(CI).toContain(GATES[job]);
    }
    expect(CI.split(PARSER).length - 1).toBe(1);
    expect(CI).not.toContain("architecture.test.ts");
    expect(CI).not.toContain("api-report.test.ts");
    expect(CI).not.toContain("reproducible-build.test.ts");
  });

  it("pins-and-node", () => {
    expect(CI).toContain(CHECKOUT);
    expect(CI).toContain(SETUP_NODE);
    expect(CI).toContain(`node-version: "${NODE}"`);
    expect(CI).toContain("corepack pnpm install --frozen-lockfile");
    expect(RELEASE).toContain(CHECKOUT);
    expect(RELEASE).toContain(SETUP_NODE);
    expect(RELEASE).toContain(`node-version: "${NODE}"`);
    expect(RELEASE).toContain("corepack pnpm install --frozen-lockfile");
    expect(RELEASE).toContain("workflow_dispatch:");
    expect(RELEASE).toContain("buildId:");
    expect(RELEASE).toContain("required: true");
    expect(RELEASE).toContain("environment: prologue-release");
    expect(RELEASE).toContain("cancel-in-progress: false");
    expect(RELEASE).toContain("permissions:\n  contents: read");
    expect(RELEASE).toContain(PARSER);
    expect(RELEASE).toContain(GATES.architecture);
    expect(RELEASE).toContain(GATES["api-report"]);
    expect(RELEASE).toContain(GATES["package-integrity"]);
    expect(RELEASE).toContain(GATES["reproducible-build"]);
    expect(RELEASE).not.toContain("build-sdk-rc.mjs");
    expect(RELEASE).not.toContain("release-staging.mjs");
  });

  it("no-publish", () => {
    for (const token of PUBLISH) {
      expect(CI).not.toContain(token);
      expect(RELEASE).not.toContain(token);
    }
    expect(RELEASE).not.toContain("npm publish");
    expect(CI).not.toContain("secrets.");
    expect(RELEASE.startsWith("name: release\n")).toBe(true);
  });
});
