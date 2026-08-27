import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { sha256Digest } from "../../../src/kernel/sha256.js";
import {
  canonicalizeToolAttachmentDescriptor,
  matchToolAttachment,
  type CanonicalToolAttachmentDescriptorV1,
  type ToolAttachmentState,
} from "../../../src/tool/core/domain/tool-attachment.js";
import {
  canonicalizeToolManifest,
  createToolManifestError,
  type CanonicalToolManifestV1,
  type ToolManifestResultV1,
} from "../../../src/tool/core/domain/tool-manifest.js";

type Operation = "canonicalize-manifest" | "canonicalize-descriptor" | "match";

type ValidExpected = Readonly<{ status: "valid" }>;
type MatchExpected = Readonly<{ state: ToolAttachmentState }>;
type InvalidExpected = Readonly<{
  status: "invalid";
  code: string;
  reasonCode: string;
  field: string;
  limit?: number;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: Operation;
  input: unknown;
  expected: ValidExpected | MatchExpected | InvalidExpected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-14-001";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

type CompiledSchemaFixture = Readonly<{
  cases: readonly Readonly<{ caseId: string; input: unknown }>[];
}>;

const FIXTURE_URL = new URL("../../fixtures/item-14/manifest-attachment.v1.json", import.meta.url);
const COMPILED_SCHEMA_URL = new URL("../../fixtures/item-05/compiled-schema-v1.json", import.meta.url);
const FIXTURE = JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as Fixture;
const COMPILED_SCHEMA_FIXTURE = JSON.parse(readFileSync(COMPILED_SCHEMA_URL, "utf8")) as CompiledSchemaFixture;

function compiledSchemaInput(caseId: string): unknown {
  const row = COMPILED_SCHEMA_FIXTURE.cases.find((entry) => entry.caseId === caseId);
  if (row === undefined) throw new Error(`missing compiled schema case ${caseId}`);
  return row.input;
}

const SCHEMA_NULL = compiledSchemaInput("valid-scalar-null");
const SCHEMA_OBJECT = compiledSchemaInput("valid-object-closed-reversed");
const FP_A = "sha256:0000000000000000000000000000000000000000000000000000000000000001" as const;
const FP_B = "sha256:0000000000000000000000000000000000000000000000000000000000000002" as const;
const CAP_PATH_READ = Object.freeze({ kind: "path" as const, operation: "read" as const });
const CAP_NET = Object.freeze({ kind: "network" as const, operation: "connect" as const });
const SECRET_TOKEN = "SECRET_TOOL_TITLE_TOKEN";

const MANIFEST_MIN = Object.freeze({
  schemaVersion: 1 as const,
  id: "tool.example",
  semanticVersion: "1.0.0",
  title: "Example",
  inputSchema: SCHEMA_NULL,
  outputSchema: SCHEMA_NULL,
  effectClass: "safe_read" as const,
  timeoutMs: 1000,
  concurrency: Object.freeze({ kind: "parallel" as const }),
  requiredCapabilities: Object.freeze([] as const),
  implementationKey: "tool-example",
  implementationFingerprint: FP_A,
});

const DESCRIPTOR_MIN = Object.freeze({
  implementationKey: "tool-example",
  implementationFingerprint: FP_A,
});

const REQUIRED_IDS = Object.freeze([
  "manifest-min",
  "manifest-capabilities-sorted",
  "manifest-capabilities-unsorted",
  "manifest-schema-object",
  "descriptor-min",
  "match-attached",
  "match-missing",
  "match-fingerprint-mismatch",
  "match-key-mismatch",
  "manifest-unknown-key",
  "manifest-missing-id",
  "manifest-semver-build",
  "manifest-effect-alias",
  "manifest-timeout-low",
  "manifest-timeout-high",
  "manifest-capabilities-overflow",
  "manifest-capabilities-duplicate",
  "manifest-schema-invalid",
  "manifest-forbidden-owner",
  "manifest-forbidden-callback",
  "manifest-title-not-in-error",
]);

const FINGERPRINT_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 16,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

const FORBIDDEN_VALUE_KEYS = Object.freeze([
  "owner",
  "callback",
  "execute",
  "executor",
  "attachment",
  "validateInput",
  "validateOutput",
  "permissionSnapshotRef",
  "latest",
  "version",
  "manifestFingerprint",
]);

function schemaFingerprintOf(schema: unknown): string {
  if (typeof schema !== "object" || schema === null) {
    throw new Error("compiled schema missing fingerprint");
  }
  const descriptor = Object.getOwnPropertyDescriptor(schema, "schemaFingerprint");
  if (descriptor === undefined || typeof descriptor.value !== "string") {
    throw new Error("compiled schema missing fingerprint");
  }
  return descriptor.value;
}

function independentManifestFingerprint(fields: Readonly<{
  id: string;
  semanticVersion: string;
  title: string;
  inputSchemaFingerprint: string;
  outputSchemaFingerprint: string;
  effectClass: string;
  timeoutMs: number;
  concurrency: Readonly<{ kind: "parallel" | "serial" }>;
  requiredCapabilities: readonly Readonly<{ kind: string; operation: string }>[];
  implementationKey: string;
  implementationFingerprint: string;
}>): `sha256:${string}` {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      id: fields.id,
      semanticVersion: fields.semanticVersion,
      title: fields.title,
      inputSchemaFingerprint: fields.inputSchemaFingerprint,
      outputSchemaFingerprint: fields.outputSchemaFingerprint,
      effectClass: fields.effectClass,
      timeoutMs: fields.timeoutMs,
      concurrency: fields.concurrency,
      requiredCapabilities: fields.requiredCapabilities,
      implementationKey: fields.implementationKey,
      implementationFingerprint: fields.implementationFingerprint,
    },
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") {
    throw new Error("independent fingerprint encode failed");
  }
  const prefixBytes = new TextEncoder().encode("prologue-tool-manifest-v1\0");
  const bytes = new Uint8Array(prefixBytes.byteLength + encoded.bytes.byteLength);
  bytes.set(prefixBytes, 0);
  bytes.set(encoded.bytes, prefixBytes.byteLength);
  return sha256Digest(bytes);
}

const FINGERPRINT_MIN = independentManifestFingerprint({
  id: MANIFEST_MIN.id,
  semanticVersion: MANIFEST_MIN.semanticVersion,
  title: MANIFEST_MIN.title,
  inputSchemaFingerprint: schemaFingerprintOf(SCHEMA_NULL),
  outputSchemaFingerprint: schemaFingerprintOf(SCHEMA_NULL),
  effectClass: MANIFEST_MIN.effectClass,
  timeoutMs: MANIFEST_MIN.timeoutMs,
  concurrency: MANIFEST_MIN.concurrency,
  requiredCapabilities: [],
  implementationKey: MANIFEST_MIN.implementationKey,
  implementationFingerprint: MANIFEST_MIN.implementationFingerprint,
});

const FINGERPRINT_CAPS = independentManifestFingerprint({
  id: MANIFEST_MIN.id,
  semanticVersion: MANIFEST_MIN.semanticVersion,
  title: MANIFEST_MIN.title,
  inputSchemaFingerprint: schemaFingerprintOf(SCHEMA_NULL),
  outputSchemaFingerprint: schemaFingerprintOf(SCHEMA_NULL),
  effectClass: MANIFEST_MIN.effectClass,
  timeoutMs: MANIFEST_MIN.timeoutMs,
  concurrency: MANIFEST_MIN.concurrency,
  requiredCapabilities: [CAP_NET, CAP_PATH_READ],
  implementationKey: MANIFEST_MIN.implementationKey,
  implementationFingerprint: MANIFEST_MIN.implementationFingerprint,
});

const FINGERPRINT_OBJECT = independentManifestFingerprint({
  id: MANIFEST_MIN.id,
  semanticVersion: MANIFEST_MIN.semanticVersion,
  title: MANIFEST_MIN.title,
  inputSchemaFingerprint: schemaFingerprintOf(SCHEMA_NULL),
  outputSchemaFingerprint: schemaFingerprintOf(SCHEMA_OBJECT),
  effectClass: MANIFEST_MIN.effectClass,
  timeoutMs: MANIFEST_MIN.timeoutMs,
  concurrency: MANIFEST_MIN.concurrency,
  requiredCapabilities: [],
  implementationKey: MANIFEST_MIN.implementationKey,
  implementationFingerprint: MANIFEST_MIN.implementationFingerprint,
});

function isMatchExpected(expected: FixtureCase["expected"]): expected is MatchExpected {
  return Object.prototype.hasOwnProperty.call(expected, "state");
}

function readMatchArgs(input: unknown): {
  manifest: CanonicalToolManifestV1;
  descriptor: CanonicalToolAttachmentDescriptorV1 | undefined;
} {
  if (typeof input !== "object" || input === null) {
    throw new Error("match fixture input must be an object");
  }
  const record = input as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(record, "manifest")) {
    throw new Error("match fixture input must include manifest");
  }
  return {
    manifest: record.manifest as CanonicalToolManifestV1,
    descriptor: Object.prototype.hasOwnProperty.call(record, "descriptor")
      ? record.descriptor as CanonicalToolAttachmentDescriptorV1
      : undefined,
  };
}

function runCase(row: FixtureCase): ToolManifestResultV1 | ToolAttachmentState | ReturnType<typeof canonicalizeToolAttachmentDescriptor> {
  if (row.operation === "canonicalize-manifest") return canonicalizeToolManifest(row.input);
  if (row.operation === "canonicalize-descriptor") return canonicalizeToolAttachmentDescriptor(row.input);
  const args = readMatchArgs(row.input);
  return matchToolAttachment(args.manifest, args.descriptor);
}

function assertDeepFrozen(value: unknown): void {
  if (value === null || typeof value !== "object") return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor) {
      assertDeepFrozen(descriptor.value);
    }
  }
}

function assertInvalidError(
  actual: ToolManifestResultV1 | ReturnType<typeof canonicalizeToolAttachmentDescriptor>,
  expected: InvalidExpected,
): void {
  expect(actual.status).toBe("invalid");
  if (actual.status !== "invalid") return;
  expect("value" in actual).toBe(false);
  expect("manifestFingerprint" in actual).toBe(false);
  const error = actual.error;
  expect(error).not.toBeInstanceOf(Error);
  expect(error.name).toBe("ToolManifestError");
  expect(error.code).toBe(expected.code);
  expect(error.category).toBe("validation");
  expect(error.retryable).toBe(false);
  expect(error.recovery).toBe("none");
  expect(error.safeContext.reasonCode).toBe(expected.reasonCode);
  if (expected.reasonCode === "schema_invalid") {
    expect(error.safeContext.field.startsWith(expected.field)).toBe(true);
  } else {
    expect(error.safeContext.field).toBe(expected.field);
  }
  expect("stack" in error).toBe(false);
  expect("ref" in error).toBe(false);
  expect("refKind" in error.safeContext).toBe(false);
  if (expected.limit !== undefined) {
    expect(error.safeContext.limit).toBe(expected.limit);
  } else {
    expect("limit" in error.safeContext).toBe(false);
  }
  assertDeepFrozen(actual);
  const serialized = JSON.stringify(error);
  expect(serialized).not.toContain(SECRET_TOKEN);
  expect(serialized).not.toContain("\u0000");
}

function fixtureInputOf(id: string): unknown {
  const row = FIXTURE.cases.find((entry) => entry.id === id);
  if (row === undefined) throw new Error(`missing fixture case ${id}`);
  return row.input;
}

function manifestRecord(input: unknown): Record<string, unknown> {
  if (typeof input !== "object" || input === null) {
    throw new Error("expected manifest object");
  }
  return input as Record<string, unknown>;
}

describe("WO-ITEM-14-001 manifest-attachment fixture", () => {
  it("has the frozen fixture header and every listed case id", () => {
    expect(Object.keys(FIXTURE).sort()).toEqual(["cases", "contractVersion", "fixtureId", "schemaVersion"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-14-001");
    expect(FIXTURE.contractVersion).toBe(1);
    const ids = FIXTURE.cases.map((row) => row.id);
    expect(ids).toEqual([...REQUIRED_IDS]);
    expect(ids).not.toContain("manifest-timeout-negative-zero");
  });

  it("copies compiled schema literals from the accepted ITEM-05 fixture", () => {
    const min = manifestRecord(fixtureInputOf("manifest-min"));
    const objectCase = manifestRecord(fixtureInputOf("manifest-schema-object"));
    expect(min.inputSchema).toEqual(SCHEMA_NULL);
    expect(min.outputSchema).toEqual(SCHEMA_NULL);
    expect(objectCase.outputSchema).toEqual(SCHEMA_OBJECT);
    expect(schemaFingerprintOf(min.inputSchema)).toBe(schemaFingerprintOf(SCHEMA_NULL));
    expect(schemaFingerprintOf(objectCase.outputSchema)).toBe(schemaFingerprintOf(SCHEMA_OBJECT));
  });

  it("drives every fixture row through the production functions", () => {
    for (const row of FIXTURE.cases) {
      expect(
        row.operation === "canonicalize-manifest" ||
        row.operation === "canonicalize-descriptor" ||
        row.operation === "match",
      ).toBe(true);
      const actual = runCase(row);
      const expected = row.expected;
      if (row.operation === "match" || isMatchExpected(expected)) {
        expect(isMatchExpected(expected)).toBe(true);
        if (!isMatchExpected(expected)) continue;
        expect(actual).toBe(expected.state);
        continue;
      }
      if (expected.status === "valid") {
        expect(actual).toMatchObject({ status: "valid" });
        if (typeof actual !== "object" || actual === null || actual.status !== "valid") continue;
        expect("error" in actual).toBe(false);
        if (row.operation === "canonicalize-manifest") {
          const manifestResult = actual as ToolManifestResultV1 & { status: "valid" };
          expect(manifestResult.manifestFingerprint.startsWith("sha256:")).toBe(true);
          expect(Object.keys(manifestResult).sort()).toEqual(["manifestFingerprint", "status", "value"]);
          for (const key of FORBIDDEN_VALUE_KEYS) {
            expect(Object.prototype.hasOwnProperty.call(manifestResult.value, key)).toBe(false);
          }
        }
        assertDeepFrozen(actual);
      } else {
        assertInvalidError(
          actual as ToolManifestResultV1 | ReturnType<typeof canonicalizeToolAttachmentDescriptor>,
          expected,
        );
      }
    }
  });

  it("matches independent fingerprints and sorts capabilities before hashing", () => {
    const min = canonicalizeToolManifest(fixtureInputOf("manifest-min"));
    const sorted = canonicalizeToolManifest(fixtureInputOf("manifest-capabilities-sorted"));
    const unsorted = canonicalizeToolManifest(fixtureInputOf("manifest-capabilities-unsorted"));
    const objectSchema = canonicalizeToolManifest(fixtureInputOf("manifest-schema-object"));
    expect(min.status).toBe("valid");
    expect(sorted.status).toBe("valid");
    expect(unsorted.status).toBe("valid");
    expect(objectSchema.status).toBe("valid");
    if (
      min.status !== "valid" ||
      sorted.status !== "valid" ||
      unsorted.status !== "valid" ||
      objectSchema.status !== "valid"
    ) {
      return;
    }
    expect(min.manifestFingerprint).toBe(FINGERPRINT_MIN);
    expect(sorted.manifestFingerprint).toBe(FINGERPRINT_CAPS);
    expect(unsorted.manifestFingerprint).toBe(FINGERPRINT_CAPS);
    expect(unsorted.manifestFingerprint).toBe(sorted.manifestFingerprint);
    expect(unsorted.value.requiredCapabilities).toEqual([CAP_NET, CAP_PATH_READ]);
    expect(objectSchema.manifestFingerprint).toBe(FINGERPRINT_OBJECT);
    expect(objectSchema.manifestFingerprint).not.toBe(min.manifestFingerprint);
  });
});

describe("WO-ITEM-14-001 test-local and hostile inputs", () => {
  it("rejects timeoutMs -0 as invalid_value without a limit", () => {
    const input = {
      schemaVersion: 1,
      id: "tool.example",
      semanticVersion: "1.0.0",
      title: "Example",
      inputSchema: SCHEMA_NULL,
      outputSchema: SCHEMA_NULL,
      effectClass: "safe_read",
      concurrency: { kind: "parallel" },
      requiredCapabilities: [],
      implementationKey: "tool-example",
      implementationFingerprint: FP_A,
    };
    Object.defineProperty(input, "timeoutMs", {
      configurable: true,
      enumerable: true,
      writable: true,
      value: -0,
    });
    assertInvalidError(canonicalizeToolManifest(input), {
      status: "invalid",
      code: "TOOL_INPUT_INVALID",
      reasonCode: "invalid_value",
      field: "/input/timeoutMs",
    });
  });

  it("does not invoke getters and rejects accessor, symbol, inherited, null-prototype, and sparse inputs", () => {
    let getterCalls = 0;
    const withGetter = {
      schemaVersion: 1,
      id: "tool.example",
      semanticVersion: "1.0.0",
      title: "Example",
      inputSchema: SCHEMA_NULL,
      outputSchema: SCHEMA_NULL,
      effectClass: "safe_read",
      timeoutMs: 1000,
      concurrency: { kind: "parallel" },
      requiredCapabilities: [],
      implementationKey: "tool-example",
      implementationFingerprint: FP_A,
      get extra() {
        getterCalls += 1;
        return true;
      },
    };
    const getterResult = canonicalizeToolManifest(withGetter);
    expect(getterCalls).toBe(0);
    assertInvalidError(getterResult, {
      status: "invalid",
      code: "TOOL_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    });

    const withSymbol = { ...MANIFEST_MIN, [Symbol("extra")]: 1 };
    assertInvalidError(canonicalizeToolManifest(withSymbol), {
      status: "invalid",
      code: "TOOL_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    });

    const inherited = Object.assign(Object.create({ inherited: 1 }), MANIFEST_MIN);
    assertInvalidError(canonicalizeToolManifest(inherited), {
      status: "invalid",
      code: "TOOL_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    });

    const nullProto = Object.assign(Object.create(null), MANIFEST_MIN);
    assertInvalidError(canonicalizeToolManifest(nullProto), {
      status: "invalid",
      code: "TOOL_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    });

    const sparse: unknown[] = [];
    sparse[1] = CAP_PATH_READ;
    sparse.length = 2;
    assertInvalidError(canonicalizeToolManifest({ ...MANIFEST_MIN, requiredCapabilities: sparse }), {
      status: "invalid",
      code: "TOOL_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input/requiredCapabilities",
    });
  });

  it("does not throw on throwing or revoked proxies", () => {
    const throwing = new Proxy(MANIFEST_MIN, {
      ownKeys(): never {
        throw new Error("/Users/secret/path");
      },
    });
    const revoked = Proxy.revocable({ ...MANIFEST_MIN }, {});
    revoked.revoke();
    const throwingResult = canonicalizeToolManifest(throwing);
    const revokedResult = canonicalizeToolManifest(revoked.proxy);
    assertInvalidError(throwingResult, {
      status: "invalid",
      code: "TOOL_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    });
    assertInvalidError(revokedResult, {
      status: "invalid",
      code: "TOOL_INPUT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    });
    expect(JSON.stringify(throwingResult)).not.toContain("/Users/secret/path");
    expect(JSON.stringify(revokedResult)).not.toContain("/Users/secret/path");
  });

  it("isolates aliases after caller mutation and reruns the same literal", () => {
    const capabilities: Array<{ kind: "path"; operation: "read" }> = [];
    const input = {
      schemaVersion: 1 as const,
      id: "tool.example",
      semanticVersion: "1.0.0",
      title: "Example",
      inputSchema: SCHEMA_NULL,
      outputSchema: SCHEMA_NULL,
      effectClass: "safe_read" as const,
      timeoutMs: 1000,
      concurrency: { kind: "parallel" as const },
      requiredCapabilities: capabilities,
      implementationKey: "tool-example",
      implementationFingerprint: FP_A,
    };
    const first = canonicalizeToolManifest(input);
    input.title = "changed";
    input.implementationKey = "changed-key";
    capabilities.push({ kind: "path", operation: "read" });
    expect(first.status).toBe("valid");
    if (first.status !== "valid") return;
    expect(first.value.title).toBe("Example");
    expect(first.value.implementationKey).toBe("tool-example");
    expect(first.value.requiredCapabilities).toEqual([]);
    expect(first.value.requiredCapabilities).not.toBe(capabilities);

    const second = canonicalizeToolManifest(MANIFEST_MIN);
    const third = canonicalizeToolManifest(MANIFEST_MIN);
    expect(second.status).toBe("valid");
    expect(third.status).toBe("valid");
    if (second.status !== "valid" || third.status !== "valid") return;
    expect(second).toEqual(first);
    expect(second).toEqual(third);
    expect(second).not.toBe(third);
    expect(second.value).not.toBe(third.value);
    expect(second.manifestFingerprint).toBe(third.manifestFingerprint);
    expect(JSON.stringify(second)).toBe(JSON.stringify(third));
  });
});

describe("WO-ITEM-14-001 error factory and descriptor match", () => {
  it("returns a frozen POJO and falls back on illegal factory input", () => {
    const legal = createToolManifestError({
      code: "TOOL_INPUT_INVALID",
      reasonCode: "unknown_key",
      field: "/input/extra",
    });
    expect(legal).not.toBeInstanceOf(Error);
    expect(legal.name).toBe("ToolManifestError");
    expect(legal.code).toBe("TOOL_INPUT_INVALID");
    expect(legal.safeContext.reasonCode).toBe("unknown_key");
    expect(legal.safeContext.field).toBe("/input/extra");
    expect("stack" in legal).toBe(false);
    assertDeepFrozen(legal);

    const withLimit = createToolManifestError({
      code: "TOOL_INPUT_INVALID",
      reasonCode: "list_limit_exceeded",
      field: "/input/requiredCapabilities",
      limit: 16,
    });
    expect(withLimit.safeContext.limit).toBe(16);

    const fallbacks = [
      createToolManifestError(undefined),
      createToolManifestError({ code: "TOOL_INPUT_INVALID" }),
      createToolManifestError(new Error("nope")),
      createToolManifestError({
        code: "TOOL_INPUT_INVALID",
        reasonCode: "list_limit_exceeded",
        field: "/input/requiredCapabilities",
      }),
    ];
    for (const error of fallbacks) {
      expect(error).toEqual({
        name: "ToolManifestError",
        code: "TOOL_INPUT_INVALID",
        category: "validation",
        retryable: false,
        recovery: "none",
        safeContext: { reasonCode: "invalid_shape", field: "/input" },
      });
    }
  });

  it("matches attachment identity without comparing object identity", () => {
    const manifest = canonicalizeToolManifest(MANIFEST_MIN);
    const descriptor = canonicalizeToolAttachmentDescriptor(DESCRIPTOR_MIN);
    expect(manifest.status).toBe("valid");
    expect(descriptor.status).toBe("valid");
    if (manifest.status !== "valid" || descriptor.status !== "valid") return;
    expect(matchToolAttachment(manifest.value, descriptor.value)).toBe("attached");
    expect(matchToolAttachment(manifest.value, { ...descriptor.value })).toBe("attached");
    expect(matchToolAttachment(manifest.value, undefined)).toBe("missing");
    expect(matchToolAttachment(manifest.value, { ...descriptor.value, implementationFingerprint: FP_B })).toBe(
      "fingerprint-mismatch",
    );
    expect(matchToolAttachment(manifest.value, { ...descriptor.value, implementationKey: "other-key" })).toBe(
      "fingerprint-mismatch",
    );
  });
});
