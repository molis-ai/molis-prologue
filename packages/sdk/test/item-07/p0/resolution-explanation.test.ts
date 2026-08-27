import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  createAgentExplanationError,
  projectResolutionExplanationV1,
  type AgentExplainResultV1,
} from "../../../src/agent/core/application/project-resolution-explanation.js";
import { mergeResolutionV1 } from "../../../src/agent/core/application/resolution-merge.js";
import { canonicalizeAgentStartInput } from "../../../src/agent/core/domain/start-input.js";
import {
  buildCommittedReceipt,
  type AgentResolutionReceiptV1,
} from "../../../src/agent/core/domain/resolution-receipt.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";
import { deriveOwnerNamespaceDigest } from "../../../src/kernel/identity.js";
import { sha256Digest, sha256Hex } from "../../../src/kernel/sha256.js";

type Operation = "explain-resolution";

type ExplainedExpected = Readonly<{
  status: "explained";
  selected: readonly unknown[];
  removed: readonly unknown[];
  truncated: boolean;
}>;

type RejectedExpected = Readonly<{
  status: "rejected";
  code: string;
  reasonCode: string;
  field: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: Operation;
  input: Readonly<Record<string, unknown>>;
  expected: ExplainedExpected | RejectedExpected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-07-001-explain";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE_URL = new URL("../../fixtures/item-07/resolution-explanation.v1.json", import.meta.url);
const FIXTURE = JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as Fixture;

const START_MIN = Object.freeze({
  schemaVersion: 1,
  sessionRef: Object.freeze({ kind: "session" as const, id: "session.example", revision: 1 }),
  idempotencyKey: "start-min-key",
  prompt: Object.freeze({ kind: "text" as const, text: "ok" }),
});
const SKILL_A = Object.freeze({ kind: "skill" as const, id: "skill.a", revision: 1 });
const SKILL_B = Object.freeze({ kind: "skill" as const, id: "skill.b", revision: 1 });
const TOOL_A = Object.freeze({ kind: "tool" as const, id: "tool.a", revision: 1 });
const TOOL_B = Object.freeze({ kind: "tool" as const, id: "tool.b", revision: 1 });
const BUDGET_8 = Object.freeze({
  maxIterations: 8,
  maxInputTokens: 1,
  maxOutputTokens: 1,
  wallTimeMs: 1000,
});
const BUDGET_1 = Object.freeze({
  maxIterations: 1,
  maxInputTokens: 1,
  maxOutputTokens: 1,
  wallTimeMs: 1000,
});
const EXEC_DEFAULT = Object.freeze({ kind: "default" as const });
const POLICY_ABSENT = Object.freeze({ kind: "absent" as const });
const LAYER_EMPTY = Object.freeze({ schemaVersion: 1 as const });
const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const KEY = START_MIN.idempotencyKey;
const REDACT = Object.freeze({ schemaVersion: 1 as const, profile: "standard" as const });
const SESSION_REF = START_MIN.sessionRef;
const SECRET = "SECRET";
const UTF8 = new TextEncoder();

const REQUIRED_IDS = Object.freeze([
  "explain-min",
  "tool-allow-narrow",
  "skill-replace",
  "tool-deny-unavailable",
  "budget-clip",
  "owner-mismatch",
  "receipt-mismatch",
  "fingerprint-tamper",
  "merge-rejected",
  "prompt-not-in-error",
]);

const TEST_LOCAL_IDS = Object.freeze([
  "replay-explain-min",
  "concurrent-explain-min",
  "redaction-private",
  "receipt-not-committed",
]);

const CONFLICT_REASONS = new Set([
  "receipt_not_committed",
  "receipt_mismatch",
  "receipt_fingerprint_mismatch",
  "merge_not_committed",
]);

const FINGERPRINT_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

const RUNTIME_CEILING_KEYS = Object.freeze([
  "skillRefs",
  "toolRefs",
  "toolDenylist",
  "unavailableToolRefs",
  "mcpServerRefs",
  "artifactRefs",
  "contextSourceRefs",
  "collaboratorCharacterRefs",
  "allowedModelRefs",
  "allowedPurposes",
  "memory",
  "mode",
  "refinement",
  "permissionProfile",
  "budget",
] as const);

const EXPLAINED_KEYS = Object.freeze([
  "receiptRef",
  "removed",
  "runtimeCeilingHash",
  "schemaVersion",
  "selected",
  "truncated",
]);

function env(extras?: Readonly<{
  owner?: unknown;
  command?: unknown;
  executor?: unknown;
  policySource?: unknown;
  layers?: unknown;
  redaction?: unknown;
  idempotencyKey?: unknown;
  extra?: Readonly<Record<string, unknown>>;
}>): Record<string, unknown> {
  return {
    owner: extras?.owner ?? OWNER,
    command: extras?.command ?? START_MIN,
    executor: extras?.executor ?? EXEC_DEFAULT,
    policySource: extras?.policySource ?? POLICY_ABSENT,
    layers: extras?.layers ?? Object.freeze({ runtime: LAYER_EMPTY, host: LAYER_EMPTY }),
    redaction: extras?.redaction ?? REDACT,
    idempotencyKey: extras?.idempotencyKey ?? KEY,
    ...(extras?.extra ?? {}),
  };
}

function prefixedHash(prefix: string, bytes: Uint8Array, branded: true): `sha256:${string}`;
function prefixedHash(prefix: string, bytes: Uint8Array, branded: false): string;
function prefixedHash(prefix: string, bytes: Uint8Array, branded: boolean): string {
  const prefixBytes = UTF8.encode(prefix);
  const combined = new Uint8Array(prefixBytes.byteLength + bytes.byteLength);
  combined.set(prefixBytes, 0);
  combined.set(bytes, prefixBytes.byteLength);
  return branded ? sha256Digest(combined) : sha256Hex(combined);
}

function expectedReceiptRef(
  owner: typeof OWNER,
  sessionRef: typeof SESSION_REF,
  idempotencyKey: string,
): { kind: "agent-resolution-receipt"; id: string; revision: 1 } {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      ownerNamespaceDigest: deriveOwnerNamespaceDigest(owner),
      sessionRef: { kind: sessionRef.kind, id: sessionRef.id, revision: sessionRef.revision },
      idempotencyKey,
    },
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("expected row-id encode");
  return {
    kind: "agent-resolution-receipt",
    id: prefixedHash("prologue-agent-resolution-receipt-row-v1\0", encoded.bytes, false),
    revision: 1,
  };
}

function expectedRuntimeCeilingHash(runtime: object): `sha256:${string}` {
  const present = new Set(
    Reflect.ownKeys(runtime).filter((key): key is string => typeof key === "string"),
  );
  const value: Record<string, unknown> = {};
  for (const key of RUNTIME_CEILING_KEYS) {
    if (!present.has(key)) continue;
    const descriptor = Object.getOwnPropertyDescriptor(runtime, key);
    if (descriptor === undefined || !("value" in descriptor)) continue;
    value[key] = descriptor.value;
  }
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value,
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("expected ceiling encode");
  return prefixedHash("prologue-agent-runtime-ceiling-v1\0", encoded.bytes, true);
}

function independentReceiptFingerprint(input: {
  sessionRef: AgentResolutionReceiptV1["sessionRef"];
  executor: AgentResolutionReceiptV1["executor"];
  skillRefs: AgentResolutionReceiptV1["skillRefs"];
  toolRefs: AgentResolutionReceiptV1["toolRefs"];
  mcpServerRefs: AgentResolutionReceiptV1["mcpServerRefs"];
  contextMountRefs: AgentResolutionReceiptV1["contextMountRefs"];
  mode: AgentResolutionReceiptV1["mode"];
  inputFingerprint: AgentResolutionReceiptV1["inputFingerprint"];
  budget?: AgentResolutionReceiptV1["budget"];
}): `sha256:${string}` {
  const facts: {
    schemaVersion: 1;
    sessionRef: AgentResolutionReceiptV1["sessionRef"];
    state: "committed";
    executor: AgentResolutionReceiptV1["executor"];
    skillRefs: AgentResolutionReceiptV1["skillRefs"];
    toolRefs: AgentResolutionReceiptV1["toolRefs"];
    mcpServerRefs: AgentResolutionReceiptV1["mcpServerRefs"];
    contextMountRefs: AgentResolutionReceiptV1["contextMountRefs"];
    mode: AgentResolutionReceiptV1["mode"];
    inputFingerprint: AgentResolutionReceiptV1["inputFingerprint"];
    budget?: AgentResolutionReceiptV1["budget"];
  } = {
    schemaVersion: 1,
    sessionRef: input.sessionRef,
    state: "committed",
    executor: input.executor,
    skillRefs: input.skillRefs,
    toolRefs: input.toolRefs,
    mcpServerRefs: input.mcpServerRefs,
    contextMountRefs: input.contextMountRefs,
    mode: input.mode,
    inputFingerprint: input.inputFingerprint,
  };
  if (input.budget !== undefined) facts.budget = input.budget;
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: facts,
    limits: FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("expected fingerprint encode");
  return prefixedHash("prologue-agent-resolution-receipt-v1\0", encoded.bytes, true);
}

function buildReceipt(
  command: unknown,
  executor: unknown,
  policySource: unknown,
  layers: unknown,
  owner: typeof OWNER = OWNER,
): AgentResolutionReceiptV1 {
  const canonical = canonicalizeAgentStartInput(command, { schemaVersion: 1, owner });
  if (canonical.status !== "valid") {
    throw new Error(`expected valid command: ${JSON.stringify(canonical)}`);
  }
  const merged = mergeResolutionV1({
    schemaVersion: 1,
    command,
    executor,
    policySource,
    layers,
  });
  if (merged.status !== "merged") {
    throw new Error(`expected merged resolution: ${JSON.stringify(merged)}`);
  }
  const input = {
    owner,
    sessionRef: SESSION_REF,
    idempotencyKey: canonical.value.idempotencyKey,
    executor: merged.executor,
    skillRefs: merged.skillRefs,
    toolRefs: merged.toolRefs,
    mcpServerRefs: merged.mcpServerRefs,
    contextMountRefs: merged.contextSourceRefs,
    mode: merged.mode,
    inputFingerprint: canonical.inputFingerprint,
  };
  return buildCommittedReceipt(
    merged.budget === undefined ? input : { ...input, budget: merged.budget },
  );
}

function copyReceipt(
  receipt: AgentResolutionReceiptV1,
  patch?: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const copied: Record<string, unknown> = {
    ref: receipt.ref,
    sessionRef: receipt.sessionRef,
    state: receipt.state,
    executor: receipt.executor,
    skillRefs: receipt.skillRefs,
    toolRefs: receipt.toolRefs,
    mcpServerRefs: receipt.mcpServerRefs,
    contextMountRefs: receipt.contextMountRefs,
    mode: receipt.mode,
    inputFingerprint: receipt.inputFingerprint,
    receiptFingerprint: receipt.receiptFingerprint,
    schemaVersion: receipt.schemaVersion,
  };
  if (receipt.budget !== undefined) copied.budget = receipt.budget;
  return { ...copied, ...(patch ?? {}) };
}

function receiptForCase(row: FixtureCase): unknown {
  if (Object.prototype.hasOwnProperty.call(row.input, "receipt")) {
    return row.input.receipt;
  }
  if (row.id === "merge-rejected") {
    return buildReceipt(START_MIN, EXEC_DEFAULT, POLICY_ABSENT, {
      runtime: LAYER_EMPTY,
      host: LAYER_EMPTY,
    });
  }
  const built = buildReceipt(
    row.input.command,
    row.input.executor,
    row.input.policySource,
    row.input.layers,
    OWNER,
  );
  if (row.id === "receipt-mismatch") {
    const fingerprint = independentReceiptFingerprint({
      sessionRef: built.sessionRef,
      executor: built.executor,
      skillRefs: built.skillRefs,
      toolRefs: [TOOL_B],
      mcpServerRefs: built.mcpServerRefs,
      contextMountRefs: built.contextMountRefs,
      mode: built.mode,
      inputFingerprint: built.inputFingerprint,
    });
    return copyReceipt(built, {
      toolRefs: [TOOL_B],
      receiptFingerprint: fingerprint,
    });
  }
  if (row.id === "fingerprint-tamper") {
    return copyReceipt(built, {
      receiptFingerprint: sha256Digest(UTF8.encode("tampered-receipt-fingerprint")),
    });
  }
  return built;
}

function projectorInput(row: FixtureCase): Record<string, unknown> {
  return {
    schemaVersion: 1,
    owner: row.input.owner,
    receipt: receiptForCase(row),
    command: row.input.command,
    executor: row.input.executor,
    policySource: row.input.policySource,
    layers: row.input.layers,
    redaction: row.input.redaction,
    idempotencyKey: row.input.idempotencyKey,
  };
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

function expectedCategory(code: string, reasonCode: string): string {
  if (code === "EXPLANATION_NOT_AUTHORIZED") return "policy";
  return CONFLICT_REASONS.has(reasonCode) ? "conflict" : "validation";
}

function collectOwnKeysAndKinds(value: unknown, keys: string[], kinds: string[]): void {
  if (value === null || typeof value !== "object") return;
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key === "string") keys.push(key);
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor === undefined || !("value" in descriptor)) continue;
    if (key === "kind" && typeof descriptor.value === "string") kinds.push(descriptor.value);
    collectOwnKeysAndKinds(descriptor.value, keys, kinds);
  }
}

function assertRejected(actual: AgentExplainResultV1, expected: RejectedExpected): void {
  expect(actual.status).toBe("rejected");
  if (actual.status !== "rejected") return;
  expect("explanation" in actual).toBe(false);
  expect(Object.keys(actual).sort()).toEqual(["error", "status"]);
  const error = actual.error;
  expect(error).not.toBeInstanceOf(Error);
  expect(error.name).toBe("AgentExplanationError");
  expect(error.code).toBe(expected.code);
  expect(error.category).toBe(expectedCategory(expected.code, expected.reasonCode));
  expect(error.retryable).toBe(false);
  expect(error.recovery).toBe("none");
  expect(error.safeContext.field).toBe(expected.field);
  expect(error.safeContext.reasonCode).toBe(expected.reasonCode);
  expect("stack" in error).toBe(false);
  expect("limit" in error.safeContext).toBe(false);
  expect("refKind" in error.safeContext).toBe(false);
  expect("refId" in error.safeContext).toBe(false);
  expect("refRevision" in error.safeContext).toBe(false);
  assertDeepFrozen(actual);
  const serialized = JSON.stringify(error);
  expect(serialized).not.toContain(SECRET);
  expect(serialized).not.toContain("\u0000");
}

function assertExplained(
  actual: AgentExplainResultV1,
  expected: ExplainedExpected,
  layers: unknown,
  owner: typeof OWNER,
  idempotencyKey: string,
): void {
  expect(actual.status).toBe("explained");
  if (actual.status !== "explained") return;
  expect("error" in actual).toBe(false);
  expect(Object.keys(actual).sort()).toEqual(["explanation", "status"]);
  const explanation = actual.explanation;
  expect(Object.keys(explanation).sort()).toEqual([...EXPLAINED_KEYS]);
  expect(explanation.schemaVersion).toBe(1);
  expect(explanation.selected).toEqual(expected.selected);
  expect(explanation.removed).toEqual(expected.removed);
  expect(explanation.truncated).toBe(expected.truncated);
  expect(explanation.receiptRef).toEqual(expectedReceiptRef(owner, SESSION_REF, idempotencyKey));
  const runtime = (layers as { runtime: object }).runtime;
  expect(explanation.runtimeCeilingHash).toBe(expectedRuntimeCeilingHash(runtime));
  expect(explanation.runtimeCeilingHash.startsWith("sha256:")).toBe(true);
  const keys: string[] = [];
  const kinds: string[] = [];
  collectOwnKeysAndKinds(explanation, keys, kinds);
  expect(keys).not.toContain("permission-snapshot");
  expect(keys).not.toContain("current");
  expect(kinds).not.toContain("permission-snapshot");
  expect(kinds).not.toContain("current");
  expect(JSON.stringify(explanation)).not.toContain(SECRET);
  expect(JSON.stringify(explanation)).not.toContain("owner.example");
  assertDeepFrozen(actual);
}

describe("WO-ITEM-07-007 resolution-explanation fixture", () => {
  it("has the frozen fixture header and every listed case id", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-07-001-explain");
    expect(FIXTURE.contractVersion).toBe(1);
    const ids = FIXTURE.cases.map((row) => row.id);
    expect(ids).toEqual([...REQUIRED_IDS]);
    for (const localId of TEST_LOCAL_IDS) {
      expect(ids).not.toContain(localId);
    }
  });

  it("drives every fixture row through the production function", () => {
    for (const row of FIXTURE.cases) {
      expect(row.operation).toBe("explain-resolution");
      const actual = projectResolutionExplanationV1(projectorInput(row));
      if (row.expected.status === "explained") {
        assertExplained(
          actual,
          row.expected,
          row.input.layers,
          OWNER,
          String(row.input.idempotencyKey),
        );
      } else {
        assertRejected(actual, row.expected);
      }
    }
  });
});

describe("WO-ITEM-07-007 test-local and hostile inputs", () => {
  it("replays explain-min as byte-equivalent detached results", () => {
    const row = FIXTURE.cases.find((item) => item.id === "explain-min");
    expect(row).toBeDefined();
    if (row === undefined) return;
    const input = projectorInput(row);
    const first = projectResolutionExplanationV1(input);
    const second = projectResolutionExplanationV1(input);
    expect(first.status).toBe("explained");
    expect(second.status).toBe("explained");
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(first).not.toBe(second);
    if (first.status === "explained" && second.status === "explained") {
      expect(first.explanation).not.toBe(second.explanation);
      expect(first.explanation.selected).not.toBe(second.explanation.selected);
      expect(first.explanation.removed).not.toBe(second.explanation.removed);
      expect(first.explanation.receiptRef).not.toBe(second.explanation.receiptRef);
    }
  });

  it("projects two synchronous explain-min calls without aliasing", () => {
    const row = FIXTURE.cases.find((item) => item.id === "explain-min");
    expect(row).toBeDefined();
    if (row === undefined) return;
    const left = projectResolutionExplanationV1(projectorInput(row));
    const right = projectResolutionExplanationV1(projectorInput(row));
    expect(JSON.stringify(left)).toBe(JSON.stringify(right));
    expect(left).not.toBe(right);
    if (left.status === "explained" && right.status === "explained") {
      expect(left.explanation).not.toBe(right.explanation);
      expect(left.explanation.selected).not.toBe(right.explanation.selected);
    }
  });

  it("does not invoke getters and rejects accessor, symbol, inherited, and null-prototype nodes", () => {
    let envelopeGets = 0;
    const envelopeWithGetter = {
      schemaVersion: 1,
      owner: OWNER,
      receipt: buildReceipt(START_MIN, EXEC_DEFAULT, POLICY_ABSENT, {
        runtime: LAYER_EMPTY,
        host: LAYER_EMPTY,
      }),
      command: START_MIN,
      executor: EXEC_DEFAULT,
      policySource: POLICY_ABSENT,
      get layers() {
        envelopeGets += 1;
        return { runtime: LAYER_EMPTY, host: LAYER_EMPTY };
      },
      redaction: REDACT,
      idempotencyKey: KEY,
    };
    const envelopeResult = projectResolutionExplanationV1(envelopeWithGetter);
    expect(envelopeGets).toBe(0);
    assertRejected(envelopeResult, {
      status: "rejected",
      code: "RESOLUTION_RECEIPT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    });

    const commandWithSymbol = { ...START_MIN, [Symbol("extra")]: 1 };
    const symbolInput = {
      schemaVersion: 1,
      ...env({ command: commandWithSymbol }),
      receipt: buildReceipt(START_MIN, EXEC_DEFAULT, POLICY_ABSENT, {
        runtime: LAYER_EMPTY,
        host: LAYER_EMPTY,
      }),
    };
    assertRejected(projectResolutionExplanationV1(symbolInput), {
      status: "rejected",
      code: "RESOLUTION_RECEIPT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input/command",
    });

    const inheritedCommand = Object.assign(Object.create({ inherited: 1 }), START_MIN);
    const inheritedInput = {
      schemaVersion: 1,
      ...env({ command: inheritedCommand }),
      receipt: buildReceipt(START_MIN, EXEC_DEFAULT, POLICY_ABSENT, {
        runtime: LAYER_EMPTY,
        host: LAYER_EMPTY,
      }),
    };
    assertRejected(projectResolutionExplanationV1(inheritedInput), {
      status: "rejected",
      code: "RESOLUTION_RECEIPT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input/command",
    });

    const nullProtoCommand = Object.assign(Object.create(null), START_MIN);
    const nullInput = {
      schemaVersion: 1,
      ...env({ command: nullProtoCommand }),
      receipt: buildReceipt(START_MIN, EXEC_DEFAULT, POLICY_ABSENT, {
        runtime: LAYER_EMPTY,
        host: LAYER_EMPTY,
      }),
    };
    assertRejected(projectResolutionExplanationV1(nullInput), {
      status: "rejected",
      code: "RESOLUTION_RECEIPT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input/command",
    });
  });

  it("does not throw on throwing or revoked proxies", () => {
    const minReceipt = buildReceipt(START_MIN, EXEC_DEFAULT, POLICY_ABSENT, {
      runtime: LAYER_EMPTY,
      host: LAYER_EMPTY,
    });
    const throwingEnvelope = new Proxy({
      schemaVersion: 1,
      ...env(),
      receipt: minReceipt,
    }, {
      ownKeys(): never {
        throw new Error("/Users/secret/path");
      },
    });
    const revokedEnvelope = Proxy.revocable({
      schemaVersion: 1,
      ...env(),
      receipt: minReceipt,
    }, {});
    revokedEnvelope.revoke();
    const throwingResult = projectResolutionExplanationV1(throwingEnvelope);
    const revokedResult = projectResolutionExplanationV1(revokedEnvelope.proxy);
    assertRejected(throwingResult, {
      status: "rejected",
      code: "RESOLUTION_RECEIPT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    });
    assertRejected(revokedResult, {
      status: "rejected",
      code: "RESOLUTION_RECEIPT_INVALID",
      reasonCode: "invalid_shape",
      field: "/input",
    });
    expect(JSON.stringify(throwingResult)).not.toContain("/Users/secret/path");
  });

  it("rejects a private redaction profile as invalid_value", () => {
    const input = {
      schemaVersion: 1,
      ...env({ redaction: { schemaVersion: 1, profile: "private" } }),
      receipt: buildReceipt(START_MIN, EXEC_DEFAULT, POLICY_ABSENT, {
        runtime: LAYER_EMPTY,
        host: LAYER_EMPTY,
      }),
    };
    assertRejected(projectResolutionExplanationV1(input), {
      status: "rejected",
      code: "RESOLUTION_RECEIPT_INVALID",
      reasonCode: "invalid_value",
      field: "/input/redaction/profile",
    });
  });

  it("rejects a receipt whose state is not committed", () => {
    const receipt = buildReceipt(START_MIN, EXEC_DEFAULT, POLICY_ABSENT, {
      runtime: LAYER_EMPTY,
      host: LAYER_EMPTY,
    });
    const input = {
      schemaVersion: 1,
      ...env(),
      receipt: copyReceipt(receipt, { state: "rejected" }),
    };
    assertRejected(projectResolutionExplanationV1(input), {
      status: "rejected",
      code: "RESOLUTION_RECEIPT_INVALID",
      reasonCode: "receipt_not_committed",
      field: "/input/receipt",
    });
  });

  it("keeps permission-snapshot and current out of tool-allow-narrow output", () => {
    const row = FIXTURE.cases.find((item) => item.id === "tool-allow-narrow");
    expect(row).toBeDefined();
    if (row === undefined) return;
    const actual = projectResolutionExplanationV1(projectorInput(row));
    expect(actual.status).toBe("explained");
    if (actual.status !== "explained") return;
    const keys: string[] = [];
    const kinds: string[] = [];
    collectOwnKeysAndKinds(actual, keys, kinds);
    expect(keys).not.toContain("permission-snapshot");
    expect(keys).not.toContain("current");
    expect(kinds).not.toContain("permission-snapshot");
    expect(kinds).not.toContain("current");
    for (const entry of [...actual.explanation.selected, ...actual.explanation.removed]) {
      if (entry.ref !== undefined) {
        expect(entry.ref.kind).not.toBe("permission-snapshot");
      }
    }
  });
});

describe("WO-ITEM-07-007 error factory", () => {
  it("returns a frozen POJO and falls back on illegal factory input", () => {
    const legal = createAgentExplanationError({
      code: "EXPLANATION_NOT_AUTHORIZED",
      reasonCode: "not_authorized",
      field: "/input/owner",
    });
    expect(legal).not.toBeInstanceOf(Error);
    expect(legal.name).toBe("AgentExplanationError");
    expect(legal.code).toBe("EXPLANATION_NOT_AUTHORIZED");
    expect(legal.category).toBe("policy");
    expect(legal.retryable).toBe(false);
    expect(legal.recovery).toBe("none");
    expect(legal.safeContext.reasonCode).toBe("not_authorized");
    expect(legal.safeContext.field).toBe("/input/owner");
    expect("limit" in legal.safeContext).toBe(false);
    expect("refKind" in legal.safeContext).toBe(false);
    assertDeepFrozen(legal);

    const withLimit = createAgentExplanationError({
      code: "RESOLUTION_RECEIPT_INVALID",
      reasonCode: "invalid_value",
      field: "/input/redaction/profile",
      limit: 1,
    });
    expect(withLimit.category).toBe("validation");
    expect(withLimit.safeContext.limit).toBe(1);

    const conflict = createAgentExplanationError({
      code: "RESOLUTION_RECEIPT_INVALID",
      reasonCode: "receipt_mismatch",
      field: "/input/receipt/toolRefs",
    });
    expect(conflict.category).toBe("conflict");

    const fallback = createAgentExplanationError("nope");
    expect(fallback.code).toBe("RESOLUTION_RECEIPT_INVALID");
    expect(fallback.safeContext.reasonCode).toBe("invalid_shape");
    expect(fallback.safeContext.field).toBe("/input");
    expect(fallback).not.toBeInstanceOf(Error);

    const pairedWrong = createAgentExplanationError({
      code: "EXPLANATION_NOT_AUTHORIZED",
      reasonCode: "invalid_shape",
      field: "/input/owner",
    });
    expect(pairedWrong.safeContext.reasonCode).toBe("invalid_shape");
    expect(pairedWrong.code).toBe("RESOLUTION_RECEIPT_INVALID");

    const notAuthorizedWithRef = createAgentExplanationError({
      code: "EXPLANATION_NOT_AUTHORIZED",
      reasonCode: "not_authorized",
      field: "/input/owner",
      refKind: "tool",
      refId: "tool.a",
      refRevision: 1,
    });
    expect(notAuthorizedWithRef.safeContext.reasonCode).toBe("invalid_shape");
    expect(notAuthorizedWithRef.safeContext.field).toBe("/input");
  });
});

describe("WO-ITEM-07-007 reused 003 literals stay aligned", () => {
  it("keeps the frozen 003/004 literals used by the projector cases", () => {
    expect(START_MIN.idempotencyKey).toBe(KEY);
    expect(SKILL_A.id).toBe("skill.a");
    expect(SKILL_B.id).toBe("skill.b");
    expect(TOOL_A.id).toBe("tool.a");
    expect(TOOL_B.id).toBe("tool.b");
    expect(BUDGET_8.maxIterations).toBe(8);
    expect(BUDGET_1.maxIterations).toBe(1);
    expect(LAYER_EMPTY).toEqual({ schemaVersion: 1 });
    expect(EXEC_DEFAULT).toEqual({ kind: "default" });
    expect(POLICY_ABSENT).toEqual({ kind: "absent" });
    expect(OWNER).toEqual({ appId: "app.example", ownerSubjectId: "owner.example" });
  });
});
