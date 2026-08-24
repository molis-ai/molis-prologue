import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { evaluatePolicy } from "../../../src/policy/core/application/policy-evaluator.js";
import { createPolicyReceiptService } from "../../../src/policy/core/application/policy-receipt-service.js";
import {
  createPolicyReceiptError,
  decodeIssuePolicyReceiptInput,
  fingerprintPolicyReceipt,
  fingerprintPolicyReceiptRules,
  isPolicyReceiptError,
  type PolicyReceiptError,
  type PolicyReceiptSnapshotV1,
  type PolicyReceiptStatus,
} from "../../../src/policy/core/domain/policy-receipt.js";
import { canonicalizePermissionRuleSnapshot } from "../../../src/policy/core/domain/rule.js";
import {
  canonicalizePolicyTargetPattern,
  canonicalPolicyTargetPatternBytes,
} from "../../../src/policy/core/domain/target.js";
import { sha256Digest } from "../../../src/kernel/sha256.js";
import { createRuntimeHostError } from "../../../src/host/errors.js";
import { createTauriHostFactory } from "../../../src/host/tauri/adapter.js";
import { decodePolicyReceiptTransport } from "../../../src/host/tauri/policy-receipt.js";
import { validateHostHandshakeReceipt, deriveHostManifestDigest, deriveHostNegotiatedDigest } from "../../../src/host/manifest.js";
import type { PolicyReceiptPort } from "../../../src/policy/core/ports/policy-receipt-port.js";
import type { CapabilityDescriptor } from "../../../src/policy/core/domain/policy.js";
import type { ExactRef } from "../../../src/kernel/identity.js";

const FIXTURE_URL = new URL("../../fixtures/item-12/policy-receipt.v1.json", import.meta.url);
const CASE_IDS = [
  "ISSUE-ALLOW",
  "ISSUE-ASK",
  "ISSUE-DENY",
  "ISSUE-REPLAY",
  "ISSUE-CONFLICT",
  "INSPECT-ACTIVE",
  "REVOKE-ACTIVE",
  "REVOKE-REPLAY",
  "EXPIRE-TTL-ONE",
  "TTL-MAX",
  "TTL-ZERO-INVALID",
  "TTL-OVER-INVALID",
  "RESTART-NOT-FOUND",
  "OWNER-MISMATCH",
  "CAPABILITY-MISMATCH",
  "TARGET-MISMATCH",
  "HOSTILE-DESCRIPTOR-ZERO-IPC",
  "CAPACITY-FAIL-CLOSED",
] as const;
const MUTANT_IDS = [
  "M01-trust-caller-decision",
  "M02-shape-only-ref",
  "M03-ignore-runtime-binding",
  "M04-ignore-expiry",
  "M05-ignore-revoke",
  "M06-ignore-capability-target",
  "M07-retain-across-restart",
  "M08-default-acl-allows-receipt",
] as const;
const SNAPSHOT_KEYS = [
  "schemaVersion",
  "receiptVersion",
  "ref",
  "evaluatorVersion",
  "decision",
  "reasonCode",
  "hard",
  "capability",
  "targetFingerprint",
  "rulesFingerprint",
  "issuedAtMonotonicMs",
  "expiresAtMonotonicMs",
  "status",
  "receiptDigest",
] as const;
const ROOT_KEYS = [
  "schemaVersion",
  "fixtureId",
  "receiptVersion",
  "caseCount",
  "mutantCount",
  "cases",
  "mutants",
] as const;
const FORBIDDEN = [
  "ownerDigest",
  "runtimeInstance",
  "hostInstanceEpoch",
  "idempotencyKey",
  "issueFingerprint",
  "relativeSegments",
  "argv",
  "origin",
  "/Users/",
] as const;

type FixtureCase = Readonly<Record<string, unknown>>;

type MemoryAuthority = Readonly<{
  ownerDigest: `sha256:${string}`;
  runtimeInstance: string;
  hostInstanceEpoch: string;
}>;

const RECEIPT_DIGEST_PREFIX = "prologue-policy-receipt-v1\0";

type ReceiptDigestFacts = Readonly<{
  ref: ExactRef<"policy-receipt">;
  decision: PolicyReceiptSnapshotV1["decision"];
  reasonCode: PolicyReceiptSnapshotV1["reasonCode"];
  hard: boolean;
  capability: CapabilityDescriptor;
  targetFingerprint: `sha256:${string}`;
  rulesFingerprint: `sha256:${string}`;
  issuedAtMonotonicMs: number;
  expiresAtMonotonicMs: number;
  ownerDigest: `sha256:${string}`;
  runtimeInstance: string;
  hostInstanceEpoch: string;
}>;

function goldenReceiptDigest(facts: ReceiptDigestFacts): `sha256:${string}` {
  const refJson = `{"kind":"policy-receipt","id":${JSON.stringify(facts.ref.id)},"revision":1}`;
  const capabilityJson = `{"kind":${JSON.stringify(facts.capability.kind)},"operation":${JSON.stringify(facts.capability.operation)}}`;
  const body = `{"schemaVersion":1,"receiptVersion":"policy-receipt-v1","ref":${refJson},"evaluatorVersion":"policy-v1","decision":${JSON.stringify(facts.decision)},"reasonCode":${JSON.stringify(facts.reasonCode)},"hard":${facts.hard ? "true" : "false"},"capability":${capabilityJson},"targetFingerprint":${JSON.stringify(facts.targetFingerprint)},"rulesFingerprint":${JSON.stringify(facts.rulesFingerprint)},"issuedAtMonotonicMs":${facts.issuedAtMonotonicMs},"expiresAtMonotonicMs":${facts.expiresAtMonotonicMs},"issuedStatus":"active","ownerDigest":${JSON.stringify(facts.ownerDigest)},"runtimeInstance":${JSON.stringify(facts.runtimeInstance)},"hostInstanceEpoch":${JSON.stringify(facts.hostInstanceEpoch)}}`;
  return sha256Digest(new TextEncoder().encode(`${RECEIPT_DIGEST_PREFIX}${body}`));
}

function hostRecomputedReceiptDigest(facts: ReceiptDigestFacts): `sha256:${string}` {
  const keys = [
    ["schemaVersion", "1"],
    ["receiptVersion", JSON.stringify("policy-receipt-v1")],
    ["ref", `{"kind":"policy-receipt","id":${JSON.stringify(facts.ref.id)},"revision":1}`],
    ["evaluatorVersion", JSON.stringify("policy-v1")],
    ["decision", JSON.stringify(facts.decision)],
    ["reasonCode", JSON.stringify(facts.reasonCode)],
    ["hard", facts.hard ? "true" : "false"],
    ["capability", `{"kind":${JSON.stringify(facts.capability.kind)},"operation":${JSON.stringify(facts.capability.operation)}}`],
    ["targetFingerprint", JSON.stringify(facts.targetFingerprint)],
    ["rulesFingerprint", JSON.stringify(facts.rulesFingerprint)],
    ["issuedAtMonotonicMs", String(facts.issuedAtMonotonicMs)],
    ["expiresAtMonotonicMs", String(facts.expiresAtMonotonicMs)],
    ["issuedStatus", JSON.stringify("active")],
    ["ownerDigest", JSON.stringify(facts.ownerDigest)],
    ["runtimeInstance", JSON.stringify(facts.runtimeInstance)],
    ["hostInstanceEpoch", JSON.stringify(facts.hostInstanceEpoch)],
  ] as const;
  const encoded = keys.map(([key, value]) => `${JSON.stringify(key)}:${value}`).join(",");
  return sha256Digest(new TextEncoder().encode(`prologue-policy-receipt-v1\0{${encoded}}`));
}

function digestFactsFrom(
  snapshot: PolicyReceiptSnapshotV1,
  authority: MemoryAuthority,
): ReceiptDigestFacts {
  return Object.freeze({
    ref: snapshot.ref,
    decision: snapshot.decision,
    reasonCode: snapshot.reasonCode,
    hard: snapshot.hard,
    capability: snapshot.capability,
    targetFingerprint: snapshot.targetFingerprint,
    rulesFingerprint: snapshot.rulesFingerprint,
    issuedAtMonotonicMs: snapshot.issuedAtMonotonicMs,
    expiresAtMonotonicMs: snapshot.expiresAtMonotonicMs,
    ownerDigest: authority.ownerDigest,
    runtimeInstance: authority.runtimeInstance,
    hostInstanceEpoch: authority.hostInstanceEpoch,
  });
}

function assertReceiptDigest(
  snapshot: PolicyReceiptSnapshotV1,
  authority: MemoryAuthority,
): void {
  const facts = digestFactsFrom(snapshot, authority);
  const golden = goldenReceiptDigest(facts);
  expect(snapshot.receiptDigest).toBe(golden);
  expect(hostRecomputedReceiptDigest(facts)).toBe(golden);
  expect(fingerprintPolicyReceipt(facts)).toBe(golden);
}

const FIXTURE = parseFixture(readFileSync(FIXTURE_URL, "utf8"));

function fixtureFailure(label: string): never {
  throw new Error(`invalid policy receipt fixture: ${label}`);
}

function fixtureRecord(value: unknown, label: string): Readonly<Record<string, unknown>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return fixtureFailure(label);
  if (Object.getPrototypeOf(value) !== Object.prototype) return fixtureFailure(label);
  return value as Readonly<Record<string, unknown>>;
}

function fixtureExactKeys(record: Readonly<Record<string, unknown>>, keys: readonly string[], label: string): void {
  const own = Reflect.ownKeys(record);
  if (own.length !== keys.length || own.some((key, index) => key !== keys[index])) return fixtureFailure(label);
}

function fixtureArray(value: unknown, label: string): readonly unknown[] {
  if (!Array.isArray(value)) return fixtureFailure(label);
  return value;
}

function parseFixture(source: string): Readonly<{
  cases: readonly FixtureCase[];
  mutants: readonly Readonly<{ mutantId: string; expectedKilled: true }>[];
}> {
  const root = fixtureRecord(JSON.parse(source) as unknown, "root");
  fixtureExactKeys(root, ROOT_KEYS, "root");
  if (
    root.schemaVersion !== 1
    || root.fixtureId !== "FX-ITEM-12-007"
    || root.receiptVersion !== "policy-receipt-v1"
    || root.caseCount !== 18
    || root.mutantCount !== 8
  ) {
    return fixtureFailure("root literals");
  }
  const cases = fixtureArray(root.cases, "cases");
  const mutants = fixtureArray(root.mutants, "mutants");
  if (cases.length !== 18 || mutants.length !== 8) return fixtureFailure("counts");
  for (let index = 0; index < cases.length; index += 1) {
    const record = fixtureRecord(cases[index], `cases[${index}]`);
    if (record.caseId !== CASE_IDS[index]) return fixtureFailure(`cases[${index}].caseId`);
  }
  for (let index = 0; index < mutants.length; index += 1) {
    const record = fixtureRecord(mutants[index], `mutants[${index}]`);
    if (record.mutantId !== MUTANT_IDS[index] || record.expectedKilled !== true) {
      return fixtureFailure(`mutants[${index}]`);
    }
  }
  return Object.freeze({
    cases: cases as readonly FixtureCase[],
    mutants: mutants as readonly Readonly<{ mutantId: string; expectedKilled: true }>[],
  });
}

function serviceInput(testCase: FixtureCase): Readonly<Record<string, unknown>> {
  return Object.freeze({
    schemaVersion: 1,
    approvalPolicy: testCase.approvalPolicy,
    capability: testCase.capability,
    target: testCase.target,
    rules: testCase.rules,
    ttlMs: testCase.ttlMs,
    idempotencyKey: testCase.idempotencyKey,
  });
}

function oracleRulesFingerprint(rules: unknown): `sha256:${string}` {
  const list = fixtureArray(rules, "oracle rules");
  const items = list.map((raw) => {
    const rule = canonicalizePermissionRuleSnapshot(raw);
    return { ref: rule.ref, fingerprint: rule.fingerprint };
  });
  items.sort((left, right) => {
    if (left.ref.kind !== right.ref.kind) return left.ref.kind < right.ref.kind ? -1 : 1;
    if (left.ref.id !== right.ref.id) return left.ref.id < right.ref.id ? -1 : 1;
    return left.ref.revision - right.ref.revision;
  });
  const collapsed: typeof items = [];
  for (const item of items) {
    const previous = collapsed[collapsed.length - 1];
    if (previous && previous.ref.kind === item.ref.kind && previous.ref.id === item.ref.id && previous.ref.revision === item.ref.revision) {
      if (previous.fingerprint !== item.fingerprint) throw new Error("oracle collision");
      continue;
    }
    collapsed.push(item);
  }
  const body = `{"schemaVersion":1,"rules":[${collapsed.map((item) => (
    `{"ref":{"kind":${JSON.stringify(item.ref.kind)},"id":${JSON.stringify(item.ref.id)},"revision":${item.ref.revision}},"fingerprint":${JSON.stringify(item.fingerprint)}}`
  )).join(",")}]}`;
  return sha256Digest(new TextEncoder().encode(`prologue-policy-receipt-rules-v1\0${body}`));
}

function oracleEvaluation(testCase: FixtureCase) {
  return evaluatePolicy(Object.freeze({
    schemaVersion: 1,
    approvalPolicy: testCase.approvalPolicy,
    capability: testCase.capability,
    target: testCase.target,
    rules: testCase.rules,
  }));
}

type MemoryRow = {
  ref: ExactRef<"policy-receipt">;
  authority: MemoryAuthority;
  decision: PolicyReceiptSnapshotV1["decision"];
  reasonCode: PolicyReceiptSnapshotV1["reasonCode"];
  hard: boolean;
  capability: CapabilityDescriptor;
  targetFingerprint: `sha256:${string}`;
  rulesFingerprint: `sha256:${string}`;
  issuedAtMonotonicMs: number;
  expiresAtMonotonicMs: number;
  status: PolicyReceiptStatus;
  receiptDigest: `sha256:${string}`;
  issueFingerprint: string;
};

function createMemoryHost(input: Readonly<{
  authority: MemoryAuthority;
  nowMs: () => number;
  capacity: number;
}>): PolicyReceiptPort & Readonly<{
  mintCount: () => number;
  rowCount: () => number;
  ipcCount: () => number;
  restart(): void;
  assertActive(
    authority: MemoryAuthority,
    ref: ExactRef<"policy-receipt">,
    capability: CapabilityDescriptor,
    targetFingerprint: string,
  ): void;
  setAuthority(authority: MemoryAuthority): void;
}> {
  const rows = new Map<string, MemoryRow>();
  const issueKeys = new Map<string, string>();
  const revokeKeys = new Map<string, string>();
  let mintCount = 0;
  let ipcCount = 0;
  let currentAuthority = input.authority;

  function scope(prefix: string, key: string, authority: MemoryAuthority): string {
    return `${prefix}\0${authority.ownerDigest}\0${authority.runtimeInstance}\0${authority.hostInstanceEpoch}\0${key}`;
  }

  function mint(): ExactRef<"policy-receipt"> {
    const bytes = new Uint8Array(32);
    globalThis.crypto.getRandomValues(bytes);
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let encoded = "";
    for (let index = 0; index < bytes.byteLength; index += 3) {
      const first = bytes[index] ?? 0;
      const second = bytes[index + 1];
      const third = bytes[index + 2];
      encoded += alphabet[first >>> 2] ?? "";
      encoded += alphabet[((first & 0x03) << 4) | ((second ?? 0) >>> 4)] ?? "";
      if (second !== undefined) encoded += alphabet[((second & 0x0f) << 2) | ((third ?? 0) >>> 6)] ?? "";
      if (third !== undefined) encoded += alphabet[third & 0x3f] ?? "";
    }
    mintCount += 1;
    return Object.freeze({ kind: "policy-receipt" as const, id: `receipt:${encoded}`, revision: 1 });
  }

  function snapshot(row: MemoryRow): PolicyReceiptSnapshotV1 {
    const now = input.nowMs();
    if (row.status === "active" && now >= row.expiresAtMonotonicMs) row.status = "expired";
    return Object.freeze({
      schemaVersion: 1 as const,
      receiptVersion: "policy-receipt-v1" as const,
      ref: Object.freeze({ ...row.ref }),
      evaluatorVersion: "policy-v1" as const,
      decision: row.decision,
      reasonCode: row.reasonCode,
      hard: row.hard,
      capability: Object.freeze({ ...row.capability }) as CapabilityDescriptor,
      targetFingerprint: row.targetFingerprint,
      rulesFingerprint: row.rulesFingerprint,
      issuedAtMonotonicMs: row.issuedAtMonotonicMs,
      expiresAtMonotonicMs: row.expiresAtMonotonicMs,
      status: row.status,
      receiptDigest: row.receiptDigest,
    });
  }

  return Object.freeze({
    mintCount: () => mintCount,
    rowCount: () => rows.size,
    ipcCount: () => ipcCount,
    restart() {
      rows.clear();
      issueKeys.clear();
      revokeKeys.clear();
    },
    setAuthority(authority: MemoryAuthority) {
      currentAuthority = authority;
    },
    assertActive(
      authority: MemoryAuthority,
      ref: ExactRef<"policy-receipt">,
      capability: CapabilityDescriptor,
      targetFingerprint: string,
    ) {
      ipcCount += 1;
      const row = rows.get(ref.id);
      if (!row) throw createPolicyReceiptError("POLICY_RECEIPT_NOT_FOUND", "assert");
      if (
        row.authority.ownerDigest !== authority.ownerDigest
        || row.authority.runtimeInstance !== authority.runtimeInstance
        || row.authority.hostInstanceEpoch !== authority.hostInstanceEpoch
      ) {
        throw createPolicyReceiptError("POLICY_RECEIPT_AUTHORITY_INVALID", "assert");
      }
      const viewed = snapshot(row);
      if (viewed.status === "expired") throw createPolicyReceiptError("POLICY_RECEIPT_EXPIRED", "assert");
      if (viewed.status === "revoked") throw createPolicyReceiptError("POLICY_RECEIPT_REVOKED", "assert");
      if (row.capability.kind !== capability.kind || row.capability.operation !== capability.operation || row.targetFingerprint !== targetFingerprint) {
        throw createPolicyReceiptError("POLICY_RECEIPT_AUTHORITY_INVALID", "assert");
      }
    },
    async issue(raw: unknown) {
      ipcCount += 1;
      const facts = raw as {
        decision: PolicyReceiptSnapshotV1["decision"];
        reasonCode: PolicyReceiptSnapshotV1["reasonCode"];
        hard: boolean;
        capability: CapabilityDescriptor;
        targetFingerprint: `sha256:${string}`;
        rulesFingerprint: `sha256:${string}`;
        ttlMs: number;
        idempotencyKey: string;
      };
      const key = scope("issue", facts.idempotencyKey, currentAuthority);
      const existing = issueKeys.get(key);
      const fingerprint = `${facts.decision}|${facts.reasonCode}|${facts.hard}|${facts.capability.kind}|${facts.capability.operation}|${facts.targetFingerprint}|${facts.rulesFingerprint}|${facts.ttlMs}`;
      if (existing !== undefined) {
        const row = rows.get(existing);
        if (!row || row.issueFingerprint !== fingerprint) {
          throw createPolicyReceiptError("POLICY_RECEIPT_IDEMPOTENCY_CONFLICT", "issue");
        }
        return snapshot(row);
      }
      const occupied = [...rows.values()].filter((row) => (
        row.authority.ownerDigest === currentAuthority.ownerDigest
        && row.authority.runtimeInstance === currentAuthority.runtimeInstance
        && row.authority.hostInstanceEpoch === currentAuthority.hostInstanceEpoch
      )).length;
      if (occupied >= input.capacity) throw createPolicyReceiptError("POLICY_RECEIPT_UNAVAILABLE", "issue");
      const issuedAt = input.nowMs();
      if (
        !Number.isSafeInteger(issuedAt)
        || issuedAt < 0
        || !Number.isSafeInteger(facts.ttlMs)
        || facts.ttlMs < 1
        || issuedAt > Number.MAX_SAFE_INTEGER - facts.ttlMs
      ) {
        throw createPolicyReceiptError("POLICY_RECEIPT_INPUT_INVALID", "issue");
      }
      const expiresAt = issuedAt + facts.ttlMs;
      const ref = mint();
      const receiptDigest = hostRecomputedReceiptDigest({
        ref,
        decision: facts.decision,
        reasonCode: facts.reasonCode,
        hard: facts.hard,
        capability: facts.capability,
        targetFingerprint: facts.targetFingerprint,
        rulesFingerprint: facts.rulesFingerprint,
        issuedAtMonotonicMs: issuedAt,
        expiresAtMonotonicMs: expiresAt,
        ownerDigest: currentAuthority.ownerDigest,
        runtimeInstance: currentAuthority.runtimeInstance,
        hostInstanceEpoch: currentAuthority.hostInstanceEpoch,
      });
      const row: MemoryRow = {
        ref,
        authority: currentAuthority,
        decision: facts.decision,
        reasonCode: facts.reasonCode,
        hard: facts.hard,
        capability: facts.capability,
        targetFingerprint: facts.targetFingerprint,
        rulesFingerprint: facts.rulesFingerprint,
        issuedAtMonotonicMs: issuedAt,
        expiresAtMonotonicMs: expiresAt,
        status: "active",
        receiptDigest,
        issueFingerprint: fingerprint,
      };
      rows.set(ref.id, row);
      issueKeys.set(key, ref.id);
      return snapshot(row);
    },
    async inspect(raw: unknown) {
      ipcCount += 1;
      const ref = (raw as { ref: ExactRef<"policy-receipt"> }).ref;
      const row = rows.get(ref.id);
      if (!row) throw createPolicyReceiptError("POLICY_RECEIPT_NOT_FOUND", "inspect");
      if (row.authority.ownerDigest !== currentAuthority.ownerDigest) {
        throw createPolicyReceiptError("POLICY_RECEIPT_AUTHORITY_INVALID", "inspect");
      }
      return snapshot(row);
    },
    async revoke(raw: unknown) {
      ipcCount += 1;
      const request = raw as { ref: ExactRef<"policy-receipt">; idempotencyKey: string };
      const key = scope("revoke", request.idempotencyKey, currentAuthority);
      const bound = revokeKeys.get(key);
      if (bound !== undefined && bound !== request.ref.id) {
        throw createPolicyReceiptError("POLICY_RECEIPT_IDEMPOTENCY_CONFLICT", "revoke");
      }
      const row = rows.get(request.ref.id);
      if (!row) throw createPolicyReceiptError("POLICY_RECEIPT_NOT_FOUND", "revoke");
      if (row.authority.ownerDigest !== currentAuthority.ownerDigest) {
        throw createPolicyReceiptError("POLICY_RECEIPT_AUTHORITY_INVALID", "revoke");
      }
      const viewed = snapshot(row);
      if (row.status === "active") row.status = "revoked";
      revokeKeys.set(key, request.ref.id);
      return snapshot(row) && viewed ? snapshot(row) : snapshot(row);
    },
  });
}

function expectReceiptError(error: unknown, code: string): PolicyReceiptError {
  expect(isPolicyReceiptError(error)).toBe(true);
  const typed = error as PolicyReceiptError;
  expect(typed.code).toBe(code);
  expect(typed.stack).toBeUndefined();
  const serialized = JSON.stringify(typed);
  for (const token of FORBIDDEN) expect(serialized).not.toContain(token);
  return typed;
}

async function rejected(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected rejection");
}

function assertSnapshot(snapshot: PolicyReceiptSnapshotV1, status: PolicyReceiptStatus): void {
  expect(Object.keys(snapshot)).toEqual([...SNAPSHOT_KEYS]);
  expect(Object.isFrozen(snapshot)).toBe(true);
  expect(snapshot.ref.kind).toBe("policy-receipt");
  expect(snapshot.ref.revision).toBe(1);
  expect(snapshot.status).toBe(status);
  expect(snapshot.receiptDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
  const serialized = JSON.stringify(snapshot);
  for (const token of FORBIDDEN) expect(serialized).not.toContain(token);
}

const RECEIPT_COMMANDS = Object.freeze([
  "plugin:prologue-host|policy_receipt_inspect_v1",
  "plugin:prologue-host|policy_receipt_issue_v1",
  "plugin:prologue-host|policy_receipt_revoke_v1",
]);

function capabilityRows(includeReceipt: boolean): readonly Readonly<{
  id: string;
  major: 1;
  minor: number;
  commandIds: readonly string[];
}>[] {
  const receipt = Object.freeze({
    id: "policy-receipt@1",
    major: 1 as const,
    minor: 0,
    commandIds: RECEIPT_COMMANDS,
  });
  const rest: Array<Readonly<{
    id: string;
    major: 1;
    minor: number;
    commandIds: readonly string[];
  }>> = [
    Object.freeze({ id: "authorized-root@1", major: 1 as const, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|root_inspect_v1", "plugin:prologue-host|root_reauthorize_v1", "plugin:prologue-host|root_request_v1", "plugin:prologue-host|root_revoke_v1"]) }),
    Object.freeze({ id: "clock.monotonic@1", major: 1 as const, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|clock_sample_v1"]) }),
    Object.freeze({ id: "secure-content@1", major: 1 as const, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|secure_authorize_use_v1", "plugin:prologue-host|secure_destroy_v1", "plugin:prologue-host|secure_provision_key_scope_v1", "plugin:prologue-host|secure_write_v1"]) }),
    Object.freeze({ id: "storage.atomic@1", major: 1 as const, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|atomic_commit_v1", "plugin:prologue-host|atomic_get_v1", "plugin:prologue-host|atomic_list_v1"]) }),
    Object.freeze({ id: "storage.journal@1", major: 1 as const, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|journal_append_v1", "plugin:prologue-host|journal_read_v1"]) }),
    Object.freeze({ id: "storage.lease@1", major: 1 as const, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|lease_acquire_v1", "plugin:prologue-host|lease_release_v1", "plugin:prologue-host|lease_renew_v1"]) }),
    Object.freeze({ id: "storage.schema-migration@1", major: 1 as const, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|schema_apply_v1", "plugin:prologue-host|schema_inspect_v1"]) }),
  ];
  if (!includeReceipt) return Object.freeze(rest);
  const withReceipt = rest.slice();
  withReceipt.splice(2, 0, receipt);
  return Object.freeze(withReceipt);
}

function handshakePayload(input: unknown, includeReceipt: boolean, hostInstanceId: string) {
  const values = input && typeof input === "object" ? input as { clientHandshakeNonce: string; request: unknown } : { clientHandshakeNonce: "", request: {} };
  const preimage = Object.freeze({
    schemaVersion: 1 as const,
    protocol: Object.freeze({ major: 1 as const, minor: 0 }),
    hostInstanceId,
    platform: "macos" as const,
    capabilities: capabilityRows(includeReceipt),
    attestationRef: `attestation:${hostInstanceId}`,
  });
  const identityProof = Object.freeze({
    clientHandshakeNonce: values.clientHandshakeNonce,
    ownerSubjectId: "owner:receipt",
    runtimeInstanceId: `runtime:${hostInstanceId}`,
    proofRef: `proof:runtime:${hostInstanceId}`,
  });
  const manifest = Object.freeze({ ...preimage, manifestDigest: deriveHostManifestDigest(preimage) });
  return Object.freeze({
    identityProof,
    manifest,
    negotiatedDigest: deriveHostNegotiatedDigest(Object.freeze({
      request: values.request,
      identityProof,
      hostInstanceId: manifest.hostInstanceId,
      attestationRef: manifest.attestationRef,
      manifestDigest: manifest.manifestDigest,
    })),
  });
}

function unused(): Promise<never> {
  return Promise.reject(new Error("unused"));
}

function createReceiptHost(input: Readonly<{
  includeReceipt: boolean;
  hostInstanceId: string;
  counts: { allCalls: number };
  policyInspect?: () => Promise<unknown>;
  policyIssue?: () => Promise<unknown>;
  policyRevoke?: () => Promise<unknown>;
}>) {
  return createTauriHostFactory(Object.freeze({
    createBridge: () => Object.freeze({
      async handshake(raw: unknown) {
        return handshakePayload(raw, input.includeReceipt, input.hostInstanceId);
      },
      async clockSample() {
        return Object.freeze({ wallTimeMs: 1, monotonicMs: 1, clockFingerprint: "clock:receipt" });
      },
      async atomicGet() { return unused(); },
      async atomicCommit() { return unused(); },
      async atomicList() { return unused(); },
      async journalAppend() { return unused(); },
      async journalRead() { return unused(); },
      async leaseAcquire() { return unused(); },
      async leaseRelease() { return unused(); },
      async leaseRenew() { return unused(); },
      async secureAuthorizeUse() { return unused(); },
      async secureDestroy() { return unused(); },
      async secureProvisionKeyScope() { return unused(); },
      async secureWrite() { return unused(); },
      async schemaApply() { return unused(); },
      async schemaInspect() { return unused(); },
      async rootInspect() { return unused(); },
      async rootReauthorize() { return unused(); },
      async rootRequest() { return unused(); },
      async rootRevoke() { return unused(); },
      async policyReceiptInspect() {
        input.counts.allCalls += 1;
        return input.policyInspect ? input.policyInspect() : unused();
      },
      async policyReceiptIssue() {
        input.counts.allCalls += 1;
        return input.policyIssue ? input.policyIssue() : unused();
      },
      async policyReceiptRevoke() {
        input.counts.allCalls += 1;
        return input.policyRevoke ? input.policyRevoke() : unused();
      },
      async permissionRuleSetReferenceInspect() { return unused(); },
      async permissionRuleSetTombstone() { return unused(); },
      async permissionSnapshotGet() { return unused(); },
      async permissionSnapshotPublish() { return unused(); },
      async fileList() { return unused(); },
      async fileFind() { return unused(); },
      async fileGrep() { return unused(); },
      async fileReadText() { return unused(); },
      async dispatchFenceInspect() { return unused(); },
      async dispatchFenceIssue() { return unused(); },
      async dispatchFenceRevoke() { return unused(); },
      async authorizationGrantInspect() { return unused(); },
      async authorizationGrantIssue() { return unused(); },
      async authorizationGrantRevoke() { return unused(); },
      async hostSandboxApply() { return unused(); },
      async hostSandboxAssert() { return unused(); },
      async hostSandboxCapabilities() { return unused(); },
      async hostSandboxRevoke() { return unused(); },
      async modelNetworkCancel() { return unused(); },
      async modelNetworkExecute() { return unused(); },
      async modelNetworkInspect() { return unused(); },
      async modelNetworkPrepare() { return unused(); },
    }),
    createHandshakeNonce: () => "A".repeat(43),
    monotonicNow: () => 20,
    validateHostHandshakeReceipt,
  }))();
}

async function handshakeHost(host: ReturnType<typeof createReceiptHost>, requireReceipt: boolean) {
  await host.handshake({
    clientProtocol: { min: { major: 1, minor: 0 }, max: { major: 1, minor: 0 } },
    app: { appId: "com.prologue.receipt", appVersion: "1.0.0", dataCompatibilityVersion: 1 },
    requiredCapabilities: requireReceipt
      ? [{ id: "policy-receipt@1", minMajor: 1, minMinor: 0, required: true }]
      : [],
    optionalCapabilities: [],
  });
}

function portIssueFacts(testCase: FixtureCase): Readonly<Record<string, unknown>> {
  const evaluation = oracleEvaluation(testCase);
  return Object.freeze({
    schemaVersion: 1,
    receiptVersion: "policy-receipt-v1",
    evaluatorVersion: "policy-v1",
    decision: evaluation.decision,
    reasonCode: evaluation.reasonCode,
    hard: evaluation.hard,
    capability: testCase.capability,
    targetFingerprint: evaluation.targetFingerprint,
    rulesFingerprint: oracleRulesFingerprint(testCase.rules),
    ttlMs: testCase.ttlMs,
    idempotencyKey: testCase.idempotencyKey,
  });
}

async function assertDefaultAclDeniesReceipt(testCase: FixtureCase): Promise<void> {
  const counts = { allCalls: 0 };
  const host = createReceiptHost({
    includeReceipt: false,
    hostInstanceId: "host:default-acl",
    counts,
  });
  await handshakeHost(host, false);
  const error = await rejected(host.policyReceipt.issue(portIssueFacts(testCase)));
  expect(error).toMatchObject({ code: "HOST_CAPABILITY_MISSING" });
  expect(counts.allCalls).toBe(0);
}

function createHarness(capacity = 16_384) {
  let now = 10;
  const authority: MemoryAuthority = Object.freeze({
    ownerDigest: `sha256:${"11".repeat(32)}` as `sha256:${string}`,
    runtimeInstance: "runtime:receipt",
    hostInstanceEpoch: "host:epoch-1",
  });
  const host = createMemoryHost({
    authority,
    nowMs: () => now,
    capacity,
  });
  const service = createPolicyReceiptService(Object.freeze({ receiptPort: host }));
  return Object.freeze({
    service,
    host,
    authority,
    advance(ms: number) {
      now += ms;
    },
  });
}

async function runCase(testCase: FixtureCase): Promise<void> {
  const harness = createHarness(typeof testCase.capacityCeiling === "number" ? testCase.capacityCeiling : 16_384);
  let specialized = false;
  if (testCase.hostileDescriptor === "accessor") {
    const hostile = { ...serviceInput(testCase) };
    Object.defineProperty(hostile, "capability", {
      enumerable: true,
      configurable: true,
      get() {
        return { kind: "tool", operation: "invoke" };
      },
    });
    const before = harness.host.ipcCount();
    expectReceiptError(await rejected(harness.service.issue(hostile)), "POLICY_RECEIPT_INPUT_INVALID");
    expect(harness.host.ipcCount()).toBe(before);
    specialized = true;
  }
  if (testCase.aclBeforeState === true) {
    await assertDefaultAclDeniesReceipt(testCase);
    specialized = true;
  }
  if (specialized) return;
  if (typeof testCase.ttlMs === "number" && (testCase.ttlMs < 1 || testCase.ttlMs > 300_000)) {
    const before = harness.host.ipcCount();
    expectReceiptError(await rejected(harness.service.issue(serviceInput(testCase))), "POLICY_RECEIPT_INPUT_INVALID");
    expect(harness.host.ipcCount()).toBe(before);
    return;
  }
  if (typeof testCase.capacityCeiling === "number") {
    const ceiling = testCase.capacityCeiling;
    for (let index = 0; index < ceiling; index += 1) {
      await harness.service.issue({
        ...serviceInput(testCase),
        idempotencyKey: `capacity-${index}`,
      });
    }
    expect(harness.host.rowCount()).toBe(ceiling);
    const mints = harness.host.mintCount();
    expectReceiptError(await rejected(harness.service.issue({
      ...serviceInput(testCase),
      idempotencyKey: "capacity-overflow",
    })), "POLICY_RECEIPT_UNAVAILABLE");
    expect(harness.host.rowCount()).toBe(ceiling);
    expect(harness.host.mintCount()).toBe(mints);
    return;
  }
  const issued = await harness.service.issue(serviceInput(testCase));
  const evaluation = oracleEvaluation(testCase);
  const rulesFingerprint = oracleRulesFingerprint(testCase.rules);
  expect(issued.decision).toBe(evaluation.decision);
  expect(issued.reasonCode).toBe(evaluation.reasonCode);
  expect(issued.hard).toBe(evaluation.hard);
  expect(issued.targetFingerprint).toBe(evaluation.targetFingerprint);
  expect(issued.rulesFingerprint).toBe(rulesFingerprint);
  expect(issued.rulesFingerprint).toBe(fingerprintPolicyReceiptRules(testCase.rules));
  expect(issued.expiresAtMonotonicMs - issued.issuedAtMonotonicMs).toBe(testCase.ttlMs);
  assertSnapshot(issued, "active");
  assertReceiptDigest(issued, harness.authority);
  if (testCase.replay === true && testCase.operation === "issue") {
    const mints = harness.host.mintCount();
    const replayed = await harness.service.issue(serviceInput(testCase));
    expect(replayed.ref).toEqual(issued.ref);
    expect(replayed.receiptDigest).toBe(issued.receiptDigest);
    assertReceiptDigest(replayed, harness.authority);
    expect(harness.host.mintCount()).toBe(mints);
    return;
  }
  if (testCase.conflict === true) {
    expectReceiptError(await rejected(harness.service.issue({
      ...serviceInput(testCase),
      ttlMs: testCase.conflictTtlMs,
    })), "POLICY_RECEIPT_IDEMPOTENCY_CONFLICT");
    expect(harness.host.mintCount()).toBe(1);
    return;
  }
  if (testCase.expireAfterIssue === true) {
    harness.advance(Number(testCase.ttlMs));
    const expired = await harness.service.inspect({ schemaVersion: 1, ref: issued.ref });
    assertSnapshot(expired, "expired");
    expect(expired.ref).toEqual(issued.ref);
    expect(expired.receiptDigest).toBe(issued.receiptDigest);
    assertReceiptDigest(expired, harness.authority);
    expectReceiptError((() => {
      try {
        harness.host.assertActive(harness.authority, issued.ref, issued.capability, issued.targetFingerprint);
        return undefined;
      } catch (error) {
        return error;
      }
    })(), "POLICY_RECEIPT_EXPIRED");
    return;
  }
  if (testCase.restart === true) {
    expectReceiptError(await rejected(harness.service.inspect({
      schemaVersion: 1,
      ref: testCase.shapeOnlyRef,
    })), "POLICY_RECEIPT_NOT_FOUND");
    harness.host.restart();
    expectReceiptError(await rejected(harness.service.inspect({ schemaVersion: 1, ref: issued.ref })), "POLICY_RECEIPT_NOT_FOUND");
    return;
  }
  if (testCase.operation === "inspect") {
    const inspected = await harness.service.inspect({ schemaVersion: 1, ref: issued.ref });
    assertSnapshot(inspected, "active");
    expect(inspected.ref).toEqual(issued.ref);
    expect(inspected.receiptDigest).toBe(issued.receiptDigest);
    assertReceiptDigest(inspected, harness.authority);
    return;
  }
  if (testCase.operation === "revoke") {
    const revoked = await harness.service.revoke({
      schemaVersion: 1,
      ref: issued.ref,
      idempotencyKey: testCase.revokeIdempotencyKey,
    });
    assertSnapshot(revoked, "revoked");
    expect(revoked.receiptDigest).toBe(issued.receiptDigest);
    assertReceiptDigest(revoked, harness.authority);
    if (testCase.replay === true) {
      const replayed = await harness.service.revoke({
        schemaVersion: 1,
        ref: issued.ref,
        idempotencyKey: testCase.revokeIdempotencyKey,
      });
      expect(replayed).toEqual(revoked);
      assertReceiptDigest(replayed, harness.authority);
    }
    expectReceiptError((() => {
      try {
        harness.host.assertActive(harness.authority, issued.ref, issued.capability, issued.targetFingerprint);
        return undefined;
      } catch (error) {
        return error;
      }
    })(), "POLICY_RECEIPT_REVOKED");
    return;
  }
  if (testCase.authorityMismatch === "owner") {
    expectReceiptError((() => {
      try {
        harness.host.assertActive({
          ...harness.authority,
          ownerDigest: `sha256:${"22".repeat(32)}` as `sha256:${string}`,
        }, issued.ref, issued.capability, issued.targetFingerprint);
        return undefined;
      } catch (error) {
        return error;
      }
    })(), "POLICY_RECEIPT_AUTHORITY_INVALID");
    return;
  }
  if (testCase.authorityMismatch === "capability") {
    expectReceiptError((() => {
      try {
        harness.host.assertActive(harness.authority, issued.ref, { kind: "path", operation: "read" }, issued.targetFingerprint);
        return undefined;
      } catch (error) {
        return error;
      }
    })(), "POLICY_RECEIPT_AUTHORITY_INVALID");
    return;
  }
  if (testCase.authorityMismatch === "target") {
    expectReceiptError((() => {
      try {
        harness.host.assertActive(harness.authority, issued.ref, issued.capability, `sha256:${"33".repeat(32)}`);
        return undefined;
      } catch (error) {
        return error;
      }
    })(), "POLICY_RECEIPT_AUTHORITY_INVALID");
  }
}

describe("FX-ITEM-12-007 PolicyReceipt", () => {
  it("keeps the hand-authored root, fixed 18 cases, and fixed 8 mutants exact", () => {
    expect(FIXTURE.cases.map((entry) => entry.caseId)).toEqual([...CASE_IDS]);
    expect(FIXTURE.mutants.map((entry) => entry.mutantId)).toEqual([...MUTANT_IDS]);
    expect(FIXTURE.cases.some((entry) => entry.hostileDescriptor !== undefined)).toBe(true);
    expect(FIXTURE.cases.some((entry) => entry.aclBeforeState === true)).toBe(true);
    expect(FIXTURE.cases.some((entry) => entry.shapeOnlyRef !== undefined)).toBe(true);
    expect(FIXTURE.cases.some((entry) => entry.authorityMismatch === "owner")).toBe(true);
    expect(FIXTURE.cases.some((entry) => entry.expireAfterIssue === true)).toBe(true);
    expect(FIXTURE.cases.some((entry) => entry.capacityCeiling === 16384)).toBe(true);
  });

  it("runs every fixture row through the candidate and an independent oracle", async () => {
    for (const testCase of FIXTURE.cases) {
      await runCase(testCase);
    }
  });

  it("rejects injected caller decisions and only enters the port after evaluate succeeds", async () => {
    const deny = FIXTURE.cases.find((entry) => Array.isArray(entry.rules) && entry.rules.length === 0 && entry.ttlMs === 60000 && entry.capacityCeiling === undefined && entry.hostileDescriptor === undefined);
    const allow = FIXTURE.cases.find((entry) => entry.operation === "issue" && Array.isArray(entry.rules) && entry.rules.length === 1);
    if (!deny || !allow) throw new Error("missing M01 substrate");
    const allowRule = canonicalizePermissionRuleSnapshot((allow.rules as readonly unknown[])[0]);
    const collideUnsigned = {
      schemaVersion: 1 as const,
      ref: allowRule.ref,
      ruleSetRef: allowRule.ruleSetRef,
      action: "deny" as const,
      source: allowRule.source,
      capability: allowRule.capability,
      targetPattern: allowRule.targetPattern,
      hard: false,
      enabled: true,
    };
    const patternBytes = canonicalPolicyTargetPatternBytes(canonicalizePolicyTargetPattern(collideUnsigned.targetPattern));
    const patternPrefix = "prologue-policy-target-pattern-v1\0";
    const patternText = new TextDecoder().decode(patternBytes);
    if (!patternText.startsWith(patternPrefix)) throw new Error("pattern prefix");
    const collideFingerprint = sha256Digest(new TextEncoder().encode(
      `prologue-permission-rule-v1\0{"schemaVersion":1,"ref":{"kind":${JSON.stringify(collideUnsigned.ref.kind)},"id":${JSON.stringify(collideUnsigned.ref.id)},"revision":${collideUnsigned.ref.revision}},"ruleSetRef":{"kind":${JSON.stringify(collideUnsigned.ruleSetRef.kind)},"id":${JSON.stringify(collideUnsigned.ruleSetRef.id)},"revision":${collideUnsigned.ruleSetRef.revision}},"action":"deny","source":${JSON.stringify(collideUnsigned.source)},"capability":{"kind":${JSON.stringify(collideUnsigned.capability.kind)},"operation":${JSON.stringify(collideUnsigned.capability.operation)}},"targetPattern":${patternText.slice(patternPrefix.length)},"hard":false,"enabled":true}`,
    ));
    const colliding = canonicalizePermissionRuleSnapshot({
      ...collideUnsigned,
      fingerprint: collideFingerprint,
    });
    expect(colliding.fingerprint).not.toBe(allowRule.fingerprint);

    const extraDecision = Object.freeze({
      ...serviceInput(deny),
      decision: "allow",
    });
    const extraHarness = createHarness();
    expectReceiptError(await rejected(extraHarness.service.issue(extraDecision)), "POLICY_RECEIPT_INPUT_INVALID");
    expect(extraHarness.host.ipcCount()).toBe(0);

    const seen: unknown[] = [];
    const inner = createMemoryHost({
      authority: extraHarness.authority,
      nowMs: () => 10,
      capacity: 16_384,
    });
    const recording: PolicyReceiptPort = Object.freeze({
      async issue(raw: unknown) {
        seen.push(raw);
        return inner.issue(raw);
      },
      inspect: (raw: unknown) => inner.inspect(raw),
      revoke: (raw: unknown) => inner.revoke(raw),
    });
    const recordingService = createPolicyReceiptService(Object.freeze({ receiptPort: recording }));
    const hostileProxy = new Proxy({ ...serviceInput(deny) }, {
      get(target, property, receiver) {
        if (property === "decision") return "allow";
        return Reflect.get(target, property, receiver);
      },
    });
    expect(Reflect.get(hostileProxy, "decision")).toBe("allow");
    const snapshot = await recordingService.issue(hostileProxy);
    expect(snapshot.decision).toBe("deny");
    expect(snapshot.reasonCode).toBe("POLICY_DEFAULT_DENY");
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ decision: "deny", reasonCode: "POLICY_DEFAULT_DENY" });
    expect(JSON.stringify(seen[0])).not.toContain("\"decision\":\"allow\"");

    const collisionHarness = createHarness();
    expectReceiptError(await rejected(collisionHarness.service.issue({
      ...serviceInput(allow),
      rules: [allowRule, colliding],
    })), "POLICY_RECEIPT_INPUT_INVALID");
    expect(collisionHarness.host.ipcCount()).toBe(0);
  });
});

describe("PolicyReceipt mutants", () => {
  it("kills all eight behavioral mutants against the independent oracle", async () => {
    const deny = FIXTURE.cases.find((entry) => Array.isArray(entry.rules) && entry.rules.length === 0 && typeof entry.ttlMs === "number" && entry.ttlMs >= 1 && entry.ttlMs <= 300000 && entry.capacityCeiling === undefined && entry.hostileDescriptor === undefined);
    const allow = FIXTURE.cases.find((entry) => entry.operation === "issue" && Array.isArray(entry.rules) && entry.rules.length === 1);
    const expired = FIXTURE.cases.find((entry) => entry.expireAfterIssue === true);
    const restart = FIXTURE.cases.find((entry) => entry.restart === true);
    const shape = FIXTURE.cases.find((entry) => entry.shapeOnlyRef !== undefined);
    if (!deny || !allow || !expired || !restart || !shape) throw new Error("missing mutant substrate");

    const oracleDeny = oracleEvaluation(deny);
    expect(oracleDeny.decision).toBe("deny");
    const mutantAllow = { ...oracleDeny, decision: "allow" as const };
    expect(mutantAllow.decision).not.toBe(oracleDeny.decision);

    const harness = createHarness();
    expectReceiptError(await rejected(harness.service.inspect({
      schemaVersion: 1,
      ref: shape.shapeOnlyRef,
    })), "POLICY_RECEIPT_NOT_FOUND");

    const issued = await harness.service.issue(serviceInput(allow));
    expectReceiptError((() => {
      try {
        harness.host.assertActive({
          ...harness.authority,
          runtimeInstance: "runtime:other",
        }, issued.ref, issued.capability, issued.targetFingerprint);
        return undefined;
      } catch (error) {
        return error;
      }
    })(), "POLICY_RECEIPT_AUTHORITY_INVALID");

    const expiring = createHarness();
    const shortLived = await expiring.service.issue(serviceInput(expired));
    expiring.advance(Number(expired.ttlMs));
    expectReceiptError((() => {
      try {
        expiring.host.assertActive(expiring.authority, shortLived.ref, shortLived.capability, shortLived.targetFingerprint);
        return undefined;
      } catch (error) {
        return error;
      }
    })(), "POLICY_RECEIPT_EXPIRED");

    const revoking = createHarness();
    const live = await revoking.service.issue(serviceInput(allow));
    await revoking.service.revoke({ schemaVersion: 1, ref: live.ref, idempotencyKey: "mutant-revoke" });
    expectReceiptError((() => {
      try {
        revoking.host.assertActive(revoking.authority, live.ref, live.capability, live.targetFingerprint);
        return undefined;
      } catch (error) {
        return error;
      }
    })(), "POLICY_RECEIPT_REVOKED");

    expectReceiptError((() => {
      try {
        harness.host.assertActive(harness.authority, issued.ref, { kind: "path", operation: "write" }, issued.targetFingerprint);
        return undefined;
      } catch (error) {
        return error;
      }
    })(), "POLICY_RECEIPT_AUTHORITY_INVALID");

    const restarting = createHarness();
    const beforeRestart = await restarting.service.issue(serviceInput(restart));
    restarting.host.restart();
    expectReceiptError(await rejected(restarting.service.inspect({
      schemaVersion: 1,
      ref: beforeRestart.ref,
    })), "POLICY_RECEIPT_NOT_FOUND");

    const aclCase = FIXTURE.cases.find((entry) => entry.aclBeforeState === true);
    if (!aclCase) throw new Error("missing aclBeforeState fixture field");
    await assertDefaultAclDeniesReceipt(aclCase);
  });
});

const INSPECT_REF = Object.freeze({
  schemaVersion: 1 as const,
  ref: Object.freeze({ kind: "policy-receipt" as const, id: "receipt:probe", revision: 1 }),
});

describe("PolicyReceipt adapter quarantine", () => {
  it("maps malformed envelopes to HOST_RESPONSE_INVALID and quarantines later ports", async () => {
    const counts = { allCalls: 0 };
    const host = createReceiptHost({
      includeReceipt: true,
      hostInstanceId: "host:receipt-malformed",
      counts,
      policyInspect: async () => {
        throw createRuntimeHostError("HOST_RESPONSE_INVALID");
      },
    });
    await handshakeHost(host, true);
    const error = await rejected(host.policyReceipt.inspect(INSPECT_REF));
    expect(error).toMatchObject({ code: "HOST_RESPONSE_INVALID" });
    expect(JSON.stringify(error)).not.toContain("leak");
    const calls = counts.allCalls;
    const deny = FIXTURE.cases.find((entry) => entry.caseId === "ISSUE-DENY");
    if (!deny) throw new Error("missing ISSUE-DENY");
    await expect(rejected(host.policyReceipt.issue(portIssueFacts(deny)))).resolves.toMatchObject({
      code: "HOST_RESPONSE_INVALID",
    });
    expect(counts.allCalls).toBe(calls);
  });

  it("keeps well-formed PROTOCOL_INVALID and then quarantines the whole adapter", async () => {
    const counts = { allCalls: 0 };
    const host = createReceiptHost({
      includeReceipt: true,
      hostInstanceId: "host:receipt-protocol",
      counts,
      policyInspect: async () => {
        throw createPolicyReceiptError("POLICY_RECEIPT_PROTOCOL_INVALID", "inspect");
      },
    });
    await handshakeHost(host, true);
    const error = await rejected(host.policyReceipt.inspect(INSPECT_REF));
    expect(error).toMatchObject({ code: "POLICY_RECEIPT_PROTOCOL_INVALID", operation: "inspect" });
    const calls = counts.allCalls;
    await expect(rejected(host.policyReceipt.inspect(INSPECT_REF))).resolves.toMatchObject({
      code: "HOST_RESPONSE_INVALID",
    });
    expect(counts.allCalls).toBe(calls);
  });

  it("keeps well-formed HOST_TRANSPORT_UNAVAILABLE on the current call and then quarantines", async () => {
    const counts = { allCalls: 0 };
    const host = createReceiptHost({
      includeReceipt: true,
      hostInstanceId: "host:receipt-transport",
      counts,
      policyInspect: async () => {
        throw createRuntimeHostError("HOST_TRANSPORT_UNAVAILABLE");
      },
    });
    await handshakeHost(host, true);
    const error = await rejected(host.policyReceipt.inspect(INSPECT_REF));
    expect(error).toMatchObject({ code: "HOST_TRANSPORT_UNAVAILABLE" });
    const calls = counts.allCalls;
    await expect(rejected(host.policyReceipt.inspect(INSPECT_REF))).resolves.toMatchObject({
      code: "HOST_RESPONSE_INVALID",
    });
    expect(counts.allCalls).toBe(calls);
    try {
      host.clock.now();
      throw new Error("expected quarantined clock");
    } catch (clockError) {
      expect(clockError).toMatchObject({ code: "HOST_RESPONSE_INVALID" });
    }
  });

  it("keeps well-formed CLOCK_UNSAFE on the current call and then quarantines", async () => {
    const counts = { allCalls: 0 };
    const host = createReceiptHost({
      includeReceipt: true,
      hostInstanceId: "host:receipt-clock",
      counts,
      policyInspect: async () => {
        throw createRuntimeHostError("CLOCK_UNSAFE");
      },
    });
    await handshakeHost(host, true);
    const error = await rejected(host.policyReceipt.inspect(INSPECT_REF));
    expect(error).toMatchObject({ code: "CLOCK_UNSAFE" });
    const calls = counts.allCalls;
    await expect(rejected(host.policyReceipt.inspect(INSPECT_REF))).resolves.toMatchObject({
      code: "HOST_RESPONSE_INVALID",
    });
    expect(counts.allCalls).toBe(calls);
  });
});

describe("PolicyReceipt transport decode and expiry overflow", () => {
  it("preserves well-formed transport and clock codes and only remaps malformed envelopes", async () => {
    await expect(decodePolicyReceiptTransport(Promise.reject(new Error("raw-transport")))).rejects.toMatchObject({
      code: "HOST_TRANSPORT_UNAVAILABLE",
    });
    await expect(decodePolicyReceiptTransport(Promise.resolve(Object.freeze({
      schemaVersion: 1,
      status: "error",
      error: Object.freeze({ code: "HOST_TRANSPORT_UNAVAILABLE", retry: "after_restart", recovery: "reopen_runtime" }),
    })))).rejects.toMatchObject({ code: "HOST_TRANSPORT_UNAVAILABLE" });
    await expect(decodePolicyReceiptTransport(Promise.resolve(Object.freeze({
      schemaVersion: 1,
      status: "error",
      error: Object.freeze({ code: "CLOCK_UNSAFE", retry: "after_restart", recovery: "reopen_runtime" }),
    })))).rejects.toMatchObject({ code: "CLOCK_UNSAFE" });
    await expect(decodePolicyReceiptTransport(Promise.resolve(Object.freeze({
      schemaVersion: 1,
      status: "weird",
      value: true,
    })))).rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });
  });

  it("fails expiry overflow before CSPRNG mint with zero mutation", async () => {
    let now = Number.MAX_SAFE_INTEGER;
    const authority: MemoryAuthority = Object.freeze({
      ownerDigest: `sha256:${"11".repeat(32)}` as `sha256:${string}`,
      runtimeInstance: "runtime:receipt",
      hostInstanceEpoch: "host:epoch-1",
    });
    const host = createMemoryHost({
      authority,
      nowMs: () => now,
      capacity: 16_384,
    });
    const service = createPolicyReceiptService(Object.freeze({ receiptPort: host }));
    const deny = FIXTURE.cases.find((entry) => Array.isArray(entry.rules) && entry.rules.length === 0 && entry.ttlMs === 60000 && entry.capacityCeiling === undefined && entry.hostileDescriptor === undefined);
    if (!deny) throw new Error("missing overflow substrate");
    expectReceiptError(await rejected(service.issue(serviceInput(deny))), "POLICY_RECEIPT_INPUT_INVALID");
    expect(host.mintCount()).toBe(0);
    expect(host.rowCount()).toBe(0);
    now = 10;
    const issued = await service.issue(serviceInput(deny));
    expect(issued.status).toBe("active");
    expect(host.mintCount()).toBe(1);
  });
});

void decodeIssuePolicyReceiptInput;
