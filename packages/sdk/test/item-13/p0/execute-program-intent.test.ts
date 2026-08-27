import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compileExecuteProgramIntentV1 } from "../../../src/agent/core/domain/execute-program-intent.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: string;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-13-049";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-13/execute-program-intent.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/execute-program-intent.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "shell-extra",
  "eval-extra",
  "cwd-file-kind",
  "timeout-neg-zero",
  "basename-slash",
  "argv-too-many",
  "env-origin-key",
]);
const DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const ROOT_REF = Object.freeze({ kind: "authorized-root" as const, id: "root-1", revision: 1 });
const PATH_REF = Object.freeze({ kind: "opaque-path" as const, id: "cwd-1", revision: 1 });

function cwdRef(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: PATH_REF,
    rootRef: ROOT_REF,
    grantRevision: 1,
    kind: "directory" as const,
    sizeClass: "empty" as const,
    mtimeMs: null,
    identityFingerprint: DIGEST,
    safeRelativeDisplay: "workspace",
    ...overrides,
  });
}

function spec(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    executable: Object.freeze({ basename: "node" }),
    argv: Object.freeze(["--version"]),
    cwdRef: cwdRef(),
    env: Object.freeze({}),
    timeoutMs: 1000,
    outputLimitBytes: 1024,
    ...overrides,
  });
}

function legalInput(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    kind: "execute-program" as const,
    spec: spec(),
    ...overrides,
  });
}

describe("WO-ITEM-13-006 leftover compileExecuteProgramIntentV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-049");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("compileExecuteProgramIntentV1");
    expect(SOURCE).toContain("requireExactRef");
    expect(SOURCE).toContain("COMMAND_INTENT_INVALID");
    expect(SOURCE).not.toContain("file-port");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("FX-ITEM-13-005");
    expect(SOURCE).not.toContain("tool/adapters");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    let input: unknown = legalInput();
    if (row.operation === "shell") {
      input = legalInput({ shell: "bash -lc" });
    } else if (row.operation === "eval") {
      input = legalInput({ eval: "1+1" });
    } else if (row.operation === "cwd-file") {
      input = legalInput({ spec: spec({ cwdRef: cwdRef({ kind: "file" }) }) });
    } else if (row.operation === "timeout-neg-zero") {
      input = legalInput({ spec: spec({ timeoutMs: -0 }) });
    } else if (row.operation === "basename-slash") {
      input = legalInput({ spec: spec({ executable: Object.freeze({ basename: "bin/node" }) }) });
    } else if (row.operation === "argv-too-many") {
      input = legalInput({ spec: spec({ argv: Object.freeze(Array.from({ length: 65 }, (_, i) => `a${i}`)) }) });
    } else if (row.operation === "env-origin") {
      input = legalInput({ spec: spec({ env: Object.freeze({ origin: "https://example.invalid" }) }) });
    }
    const result = compileExecuteProgramIntentV1(input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      if (result.status !== "error") return;
      expect(result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") return;
    expect(result.value.kind).toBe("execute-program");
    expect(result.value.spec.executable.basename).toBe("node");
    expect(result.value.spec.cwdRef.kind).toBe("directory");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.spec)).toBe(true);
  });
});
