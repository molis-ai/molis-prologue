import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getCurrentRuntimeModuleRegistrySnapshot } from "../../src/composition/capability-presets.js";
import {
  inspectAssembledModuleV1,
  PACKAGE_NAME,
  SDK_VERSION,
} from "../../src/package-info.js";

type Expected = Readonly<{
  status: "ok" | "error";
  value?: Readonly<{
    schemaVersion: 1;
    module: string;
    status: "unavailable";
    code: "CAPABILITY_UNAVAILABLE";
  }>;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "inspect-assembled-module";
  input: unknown;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-01-021";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-01/assembled-module-inspect-v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/package-info.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze([
  "model-ok",
  "extra-key",
  "unknown-module",
  "not-object",
]);
const RECEIPT_KEYS = Object.freeze(["schemaVersion", "module", "status", "code"]);

describe("WO-ITEM-01-002 leftover inspectAssembledModuleV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-021");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "input", "expected"]);
      expect(row.operation).toBe("inspect-assembled-module");
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = inspectAssembledModuleV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    expect(result).toEqual({ status: "ok", value: row.expected.value });
    if (result.status !== "ok") return;
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.keys(result.value)).toEqual([...RECEIPT_KEYS]);
  });

  it("current registry rows all project unavailable CAPABILITY_UNAVAILABLE", () => {
    const snapshot = getCurrentRuntimeModuleRegistrySnapshot();
    expect(snapshot.descriptors).toHaveLength(15);
    for (const descriptor of snapshot.descriptors) {
      const result = inspectAssembledModuleV1({
        schemaVersion: 1,
        module: descriptor.module,
      });
      expect(result).toEqual({
        status: "ok",
        value: {
          schemaVersion: 1,
          module: descriptor.module,
          status: "unavailable",
          code: "CAPABILITY_UNAVAILABLE",
        },
      });
    }
  });

  it("accessor, -0 schemaVersion, array, and missing keys fail closed", () => {
    const accessor = { schemaVersion: 1, module: "model" };
    Object.defineProperty(accessor, "origin", {
      configurable: true,
      enumerable: true,
      get() {
        return "https://example.invalid";
      },
    });
    expect(inspectAssembledModuleV1(accessor)).toEqual({
      status: "error",
      code: "CAPABILITY_MODULE_UNKNOWN",
    });
    expect(inspectAssembledModuleV1({ schemaVersion: -0, module: "model" })).toEqual({
      status: "error",
      code: "CAPABILITY_MODULE_UNKNOWN",
    });
    expect(inspectAssembledModuleV1([])).toEqual({
      status: "error",
      code: "CAPABILITY_MODULE_UNKNOWN",
    });
    expect(inspectAssembledModuleV1({ schemaVersion: 1 })).toEqual({
      status: "error",
      code: "CAPABILITY_MODULE_UNKNOWN",
    });
    expect(inspectAssembledModuleV1(null)).toEqual({
      status: "error",
      code: "CAPABILITY_MODULE_UNKNOWN",
    });
  });

  it("root identity constants stay and inspect is the same public function", () => {
    expect(PACKAGE_NAME).toBe("@prologue/sdk");
    expect(SDK_VERSION).toBe("1.0.0-rc.3");
    const result = inspectAssembledModuleV1({ schemaVersion: 1, module: "model" });
    expect(result).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        module: "model",
        status: "unavailable",
        code: "CAPABILITY_UNAVAILABLE",
      },
    });
  });

  it("current registry module set matches inspect and source stays closed", () => {
    const snapshot = getCurrentRuntimeModuleRegistrySnapshot();
    expect(snapshot.descriptors.map((row) => row.module)).toEqual([
      "agent",
      "app-data",
      "artifact",
      "character",
      "function",
      "hooks",
      "mcp",
      "memory",
      "model",
      "permissions",
      "plugin",
      "session",
      "skill",
      "tool",
      "ui-control",
    ]);
    expect(SOURCE).toContain("inspectAssembledModuleV1");
    expect(SOURCE).toContain("CAPABILITY_UNAVAILABLE");
    expect(SOURCE).not.toContain("projectModule");
    expect(SOURCE).not.toContain("createRuntime");
    expect(SOURCE).not.toContain("runtime.models");
    expect(SOURCE).not.toContain("ModelRuntimeP0PartialV1");
    expect(SOURCE).not.toContain("getCurrentRuntimeModuleRegistrySnapshot");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("export *");
    expect(SOURCE).not.toContain("from \"./composition");
    expect(SOURCE).not.toContain("from \"../");
  });
});
