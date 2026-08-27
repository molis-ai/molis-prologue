import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compileScriptExecutionSpecV1 } from "../../../src/agent/core/domain/script-execution-spec.js";

type Expected = Readonly<{
  status: "ok" | "error";
  media?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: string;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-13-050";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-13/script-execution-spec.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/script-execution-spec.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-javascript",
  "legal-python",
  "dash-e-extra",
  "cwd-file-kind",
  "timeout-neg-zero",
  "output-directory",
  "shell-extra",
]);
const DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const ROOT_REF = Object.freeze({ kind: "authorized-root" as const, id: "root-1", revision: 1 });
const CWD_REF = Object.freeze({ kind: "opaque-path" as const, id: "cwd-1", revision: 1 });
const OUT_REF = Object.freeze({ kind: "opaque-path" as const, id: "out-1", revision: 1 });

function pathRef(
  ref: Readonly<{ kind: "opaque-path"; id: string; revision: number }>,
  kind: "directory" | "file" | "absent-leaf",
  display: string,
) {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref,
    rootRef: ROOT_REF,
    grantRevision: 1,
    kind,
    sizeClass: "empty" as const,
    mtimeMs: null,
    identityFingerprint: DIGEST,
    safeRelativeDisplay: display,
  });
}

function legalInput(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    interpreterRef: Object.freeze({
      kind: "script-interpreter" as const,
      id: "node-1",
      revision: 1,
    }),
    sourceRef: Object.freeze({
      kind: "result-resource" as const,
      id: "source-1",
      revision: 1,
    }),
    sourceMediaType: "text/javascript",
    argv: Object.freeze(["--check"]),
    cwdRef: pathRef(CWD_REF, "directory", "workspace"),
    env: Object.freeze({}),
    declaredOutputRefs: Object.freeze([pathRef(OUT_REF, "file", "out.js")]),
    timeoutMs: 1000,
    outputLimitBytes: 1024,
    ...overrides,
  });
}

describe("WO-ITEM-13-007 leftover compileScriptExecutionSpecV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-050");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("compileScriptExecutionSpecV1");
    expect(SOURCE).toContain("requireExactRef");
    expect(SOURCE).toContain("COMMAND_INTENT_INVALID");
    expect(SOURCE).not.toContain("file-port");
    expect(SOURCE).not.toContain("execute-program-intent");
    expect(SOURCE).not.toContain("compileExecuteProgramIntentV1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("FX-ITEM-13-005");
    expect(SOURCE).not.toContain("tool/adapters");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    let input: unknown = legalInput();
    if (row.operation === "legal-py") {
      input = legalInput({ sourceMediaType: "text/x-python" });
    } else if (row.operation === "dash-e") {
      input = legalInput({ "-e": "1" });
    } else if (row.operation === "cwd-file") {
      input = legalInput({ cwdRef: pathRef(CWD_REF, "file", "workspace") });
    } else if (row.operation === "timeout-neg-zero") {
      input = legalInput({ timeoutMs: -0 });
    } else if (row.operation === "output-directory") {
      input = legalInput({
        declaredOutputRefs: Object.freeze([pathRef(OUT_REF, "directory", "out.js")]),
      });
    } else if (row.operation === "shell") {
      input = legalInput({ shell: "bash" });
    }
    const result = compileScriptExecutionSpecV1(input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      if (result.status !== "error") return;
      expect(result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") return;
    expect(result.value.sourceMediaType).toBe(row.expected.media);
    expect(result.value.cwdRef.kind).toBe("directory");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.argv)).toBe(true);
    expect(Object.isFrozen(result.value.declaredOutputRefs)).toBe(true);
  });
});
