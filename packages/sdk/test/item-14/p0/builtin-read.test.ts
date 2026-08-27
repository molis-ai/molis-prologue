import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type {
  BoundedText,
  FileReadError,
  FileReadPort,
  GrepResultPage,
  OpaquePathPage,
  OpaquePathRef,
} from "../../../src/agent/core/ports/file-port.js";
import { fingerprintPolicyTarget } from "../../../src/policy/core/index.js";
import { createReadFileBuiltin } from "../../../src/tool/adapters/builtin/read-file.js";
import { createSearchFilesBuiltin } from "../../../src/tool/adapters/builtin/search-files.js";

type Calls = Readonly<{
  list: number;
  find: number;
  grep: number;
  readText: number;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "read-file" | "search-files" | "factory";
  input: Record<string, unknown>;
  expected: Readonly<{
    kind?: "text" | "page" | "grep";
    code?: string;
    calls: Calls;
  }>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-14-009";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE_URL = new URL("../../fixtures/item-14/builtin-read.v1.json", import.meta.url);
const FIXTURE = JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as Fixture;
const READ_SOURCE = readFileSync(
  new URL("../../../src/tool/adapters/builtin/read-file.ts", import.meta.url),
  "utf8",
);
const SEARCH_SOURCE = readFileSync(
  new URL("../../../src/tool/adapters/builtin/search-files.ts", import.meta.url),
  "utf8",
);

const ROOT = Object.freeze({
  kind: "authorized-root" as const,
  id: "root:item14-read",
  revision: 1,
});
const RECEIPT = Object.freeze({
  kind: "policy-receipt" as const,
  id: "receipt:item14-read",
  revision: 1,
});
const LEASE = Object.freeze({
  kind: "sandbox-lease" as const,
  id: "lease:item14-read",
  revision: 1,
});

const CASE_IDS = [
  "read-ok",
  "list-ok",
  "find-ok",
  "grep-ok",
  "read-empty-segments",
  "list-with-query",
  "find-without-query",
  "unknown-mode",
  "extra-key",
  "fingerprint-mismatch",
  "file-policy-denied",
  "factory-missing-files",
] as const;

function assertDeepFrozen(value: unknown): void {
  expect(Object.isFrozen(value)).toBe(true);
  if (typeof value !== "object" || value === null) return;
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor && typeof descriptor.value === "object" && descriptor.value !== null) {
      assertDeepFrozen(descriptor.value);
    }
  }
}

function opaquePath(display: string): OpaquePathRef {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: Object.freeze({
      kind: "opaque-path" as const,
      id: `path:${display.replaceAll("/", ".")}`,
      revision: 1,
    }),
    rootRef: ROOT,
    grantRevision: 1,
    kind: display.includes(".") ? ("file" as const) : ("directory" as const),
    sizeClass: "bounded" as const,
    mtimeMs: 1,
    identityFingerprint: `sha256:${"a".repeat(64)}` as const,
    safeRelativeDisplay: display,
  });
}

function filePolicyDenied(): FileReadError {
  return Object.assign(new Error("FILE_POLICY_DENIED"), {
    name: "FileReadError",
    code: "FILE_POLICY_DENIED" as const,
    retry: "never" as const,
    recovery: "none" as const,
    operation: "readText" as const,
  });
}

function createScriptedPort(options: {
  throwCode?: string | undefined;
} = {}): { port: FileReadPort; calls: Calls; snapshot: () => Calls } {
  const counts = { list: 0, find: 0, grep: 0, readText: 0 };
  const port: FileReadPort = {
    async list() {
      counts.list += 1;
      if (options.throwCode) throw filePolicyDenied();
      return Object.freeze({
        schemaVersion: 1,
        items: Object.freeze([opaquePath("alpha.txt")]),
        nextCursor: null,
        exhausted: true,
        scannedFileCount: 1,
        scannedByteCount: 9,
      });
    },
    async find() {
      counts.find += 1;
      if (options.throwCode) throw filePolicyDenied();
      return Object.freeze({
        schemaVersion: 1,
        items: Object.freeze([opaquePath("notes/readme.txt")]),
        nextCursor: null,
        exhausted: true,
        scannedFileCount: 1,
        scannedByteCount: 8,
      });
    },
    async grep() {
      counts.grep += 1;
      if (options.throwCode) throw filePolicyDenied();
      return Object.freeze({
        schemaVersion: 1,
        items: Object.freeze([
          Object.freeze({
            schemaVersion: 1 as const,
            path: opaquePath("notes/readme.txt"),
            line: 1,
            column: 1,
            excerpt: "needle",
          }),
        ]),
        nextCursor: null,
        exhausted: true,
        scannedFileCount: 1,
        scannedByteCount: 6,
      });
    },
    async readText() {
      counts.readText += 1;
      if (options.throwCode) throw filePolicyDenied();
      return Object.freeze({
        kind: "text" as const,
        schemaVersion: 1 as const,
        path: opaquePath("alpha.txt"),
        text: "hello",
        byteLength: 5,
        truncated: false as const,
      });
    },
  };
  return {
    port,
    calls: counts,
    snapshot: () => ({ ...counts }),
  };
}

function buildInvokeInput(row: FixtureCase): unknown {
  const segments = Array.isArray(row.input.segments)
    ? (row.input.segments as readonly string[])
    : [];
  const targetFingerprint =
    typeof row.input.targetFingerprint === "string"
      ? row.input.targetFingerprint
      : fingerprintPolicyTarget({
          kind: "path",
          rootRef: ROOT,
          relativeSegments: segments,
        });
  const base: Record<string, unknown> = {
    schemaVersion: 1,
    rootRef: ROOT,
    relativeSegments: segments,
    targetFingerprint,
    policyReceiptRef: RECEIPT,
    sandboxLeaseRef: LEASE,
    byteBudget: row.input.byteBudget,
    cursor: null,
  };
  if (typeof row.input.limit === "number") base.limit = row.input.limit;
  if (row.input.query !== undefined) base.query = row.input.query;
  if (row.input.owner !== undefined) base.owner = row.input.owner;
  if (typeof row.input.mode === "string") base.mode = row.input.mode;
  if (row.operation === "read-file") delete base.cursor;
  return base;
}

async function runCase(row: FixtureCase): Promise<{
  result?: unknown;
  error?: { code: string };
  calls: Calls;
}> {
  const throwCode = typeof row.input.portError === "string" ? row.input.portError : undefined;
  const scripted = createScriptedPort(throwCode === undefined ? {} : { throwCode });
  try {
    if (row.operation === "factory") {
      createReadFileBuiltin(row.input);
      return { calls: scripted.snapshot() };
    }
    const builtin =
      row.operation === "read-file"
        ? createReadFileBuiltin({ files: scripted.port })
        : createSearchFilesBuiltin({ files: scripted.port });
    const result = await builtin.invoke(buildInvokeInput(row));
    return { result, calls: scripted.snapshot() };
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String((error as { code?: unknown }).code)
        : "UNKNOWN";
    return { error: { code }, calls: scripted.snapshot() };
  }
}

describe("FX-ITEM-14-009 readonly file builtins", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-14-009");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const observed = await runCase(row);
    expect(observed.calls).toEqual(row.expected.calls);
    if (row.expected.code) {
      expect(observed.error?.code).toBe(row.expected.code);
      expect(observed.result).toBeUndefined();
      return;
    }
    expect(observed.error).toBeUndefined();
    assertDeepFrozen(observed.result);
    if (row.expected.kind === "text") {
      expect((observed.result as BoundedText).kind).toBe("text");
      expect((observed.result as BoundedText).truncated).toBe(false);
    }
    if (row.expected.kind === "page") {
      expect(Array.isArray((observed.result as OpaquePathPage).items)).toBe(true);
    }
    if (row.expected.kind === "grep") {
      expect(Array.isArray((observed.result as GrepResultPage).items)).toBe(true);
    }
    const encoded = JSON.stringify(observed.result);
    expect(encoded).not.toContain("/Users/");
    expect(encoded).not.toContain("callback");
    expect(encoded).not.toContain("execute");
  });

  it("does not touch object getters while reading invoke input", async () => {
    const scripted = createScriptedPort({});
    const builtin = createReadFileBuiltin({ files: scripted.port });
    let gets = 0;
    const segments = ["alpha.txt"];
    const input = new Proxy(
      {
        schemaVersion: 1,
        rootRef: ROOT,
        relativeSegments: segments,
        targetFingerprint: fingerprintPolicyTarget({
          kind: "path",
          rootRef: ROOT,
          relativeSegments: segments,
        }),
        policyReceiptRef: RECEIPT,
        sandboxLeaseRef: LEASE,
        byteBudget: 1048576,
      },
      {
        get(target, key, receiver) {
          gets += 1;
          return Reflect.get(target, key, receiver);
        },
      },
    );
    const result = await builtin.invoke(input);
    expect(gets).toBe(0);
    expect((result as BoundedText).kind).toBe("text");
    expect(scripted.snapshot()).toEqual({ list: 0, find: 0, grep: 0, readText: 1 });
  });

  it("repeats invoke without memoizing Port calls", async () => {
    const scripted = createScriptedPort({});
    const builtin = createReadFileBuiltin({ files: scripted.port });
    const input = buildInvokeInput(FIXTURE.cases[0]!);
    await builtin.invoke(input);
    await builtin.invoke(input);
    expect(scripted.snapshot().readText).toBe(2);
  });

  it("source stays a readonly adapter", () => {
    const joined = `${READ_SOURCE}\n${SEARCH_SOURCE}`;
    expect(joined).toContain("createReadFileBuiltin");
    expect(joined).toContain("createSearchFilesBuiltin");
    expect(joined).not.toContain("createWriteFile");
    expect(joined).not.toContain("createEditFile");
    expect(joined).not.toContain("createRunCommand");
    expect(joined).not.toContain("createScriptBuiltin");
    expect(joined).not.toContain("preparePatch");
    expect(joined).not.toContain("commitPatch");
    expect(joined).not.toContain("Date.now");
    expect(joined).not.toContain("node:fs");
    expect(joined).not.toContain("fetch(");
    expect(READ_SOURCE).not.toContain("policy/");
    expect(SEARCH_SOURCE).not.toContain("policy/");
    expect(READ_SOURCE).not.toContain("host/");
    expect(SEARCH_SOURCE).not.toContain("host/");
  });
});
