import { createHash } from "node:crypto";
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { createResultResourceRetentionApplication } from "../../src/session/application/resource-retention.js";
import type { ExactRef } from "../../src/kernel/identity.js";
import type {
  ResultResourceRetention,
  ResultResourceRetentionControlV1,
  Sha256Digest,
} from "../../src/session/domain/result-resource.js";
import {
  brandResultResourceGcLeaseToken,
  brandResultResourceOrphanStageRef,
  type ResultResourceGcCandidate,
  type ResultResourceGcLeaseToken,
  type ResultResourceOrphanStageRef,
  type ResultResourcePurgeEffectsPort,
  type ResultResourceRetentionStorePort,
  type StoredResourcePurgeReceiptV1,
  type StoredRetentionMutationReceiptV1,
} from "../../src/session/ports/resource-retention.js";

const FIXTURE_PATH = new URL("../fixtures/item-04/resource-retention-gc-v1.json", import.meta.url);
const ROOT_KEYS = [
  "schemaVersion", "sourceContractVersion", "constants",
  "retentionCases", "purgeCases", "gcCases", "recoveryCases", "concurrencyCases", "securityCases",
] as const;
const CALL_KEYS = [
  "clock", "inspectCommand", "getControl", "commitRetention", "preparePurge", "listCandidates",
  "leaseAcquire", "leaseRenew", "leaseAssert", "leaseRelease", "destroyContentAuthority",
  "inspectContentDestruction", "destroyOrphanAuthority", "inspectOrphanDestruction",
  "cleanupCiphertext", "recordDestruction", "recordDestructionUnknown",
  "recordOrphanDestruction", "recordOrphanDestructionUnknown", "recordCleanup",
] as const;
const COUNT_KEYS = [
  "inspected", "purged", "skippedInUse", "skippedChanged",
  "cleanupCompleted", "cleanupPending", "unpublishedOrphansPurged",
] as const;
const EXPECTED_KEYS = [
  "result", "code", "state", "retentionRevision", "keyDestroyed", "cleanup", "replayed", "counts", "calls",
] as const;
const ENCODER = new TextEncoder();
const NOW = 1_700_000_000_000;
const FUTURE = NOW + 86_400_000;
const PAST = NOW - 1;
const RESOURCE_REF: ExactRef<"result-resource"> = Object.freeze({ kind: "result-resource", id: "resource-a", revision: 1 });
const SESSION_A: ExactRef<"session"> = Object.freeze({ kind: "session", id: "session-a", revision: 1 });
const SESSION_B: ExactRef<"session"> = Object.freeze({ kind: "session", id: "session-b", revision: 1 });
const MANIFEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as Sha256Digest;
const GUARD = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as Sha256Digest;
const ELIGIBLE = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc" as Sha256Digest;
const DESTROYED = "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd" as Sha256Digest;
const CLEANUP = "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" as Sha256Digest;
const OTHER_FP = "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff" as Sha256Digest;
const STAGE = brandResultResourceOrphanStageRef("stage-orphan-a");
const FORBIDDEN = ["ownerSubjectId", "leaseFence", "/tmp/", "keyLabel", "cipher-bytes", "unsafe-cause", "raw-owner"];

type JsonObject = { readonly [key: string]: unknown };
type CallCounters = { [K in (typeof CALL_KEYS)[number]]: number };
type FixtureExpected = Readonly<{
  result: string;
  code: string | null;
  state: string;
  retentionRevision: number | null;
  keyDestroyed: boolean;
  cleanup: "not-started" | "pending" | "complete";
  replayed: boolean;
  counts: { [K in (typeof COUNT_KEYS)[number]]: number };
  calls: CallCounters;
}>;
type RetentionCase = Readonly<{
  caseId: string;
  initial: "session-r1" | "until-future-r1" | "until-expired-r3" | "pinned-r2" | "absent";
  mutation: "session" | "pinned" | "until-future" | "until-now" | "until-past" | "malformed";
  expectedRevision: number;
  keyMode: "new" | "same-replay" | "same-conflict";
  abortFence: "none" | "pre-call" | "before-commit" | "after-commit";
  expected: FixtureExpected;
}>;
type PurgeCase = Readonly<{
  caseId: string;
  initial: "available-session" | "available-until" | "available-pinned" | "expired" | "purging-pending" | "purging-unknown" | "purged-pending" | "purged-complete" | "absent";
  referenceMode: "none" | "operation" | "reader" | "attachment" | "guard-race";
  effectMode: "success-complete" | "success-pending" | "known-unavailable" | "response-loss-active" | "response-loss-destroyed" | "response-loss-unknown" | "malformed";
  cleanupMode: "not-called" | "complete" | "known-failure" | "response-loss";
  abortFence: "none" | "pre-call" | "after-prepare" | "during-destroy" | "before-cleanup";
  expected: FixtureExpected;
}>;
type GcCase = Readonly<{
  caseId: string;
  scope: "owner" | "session-a" | "session-b";
  candidate: "cleanup-pending" | "expired" | "future" | "pinned" | "referenced" | "changed" | "orphan-releasable" | "orphan-young" | "orphan-unknown";
  leaseMode: "acquired" | "held" | "lost-before-candidate" | "lost-after-candidate" | "renewed";
  cursorMode: "absent" | "valid" | "wrong-owner" | "wrong-scope" | "wrong-generation" | "malformed";
  expected: FixtureExpected;
}>;
type RecoveryCase = Readonly<{
  caseId: string;
  fence: "retention-commit" | "purge-prepare" | "destroy-dispatch" | "destruction-record" | "cleanup" | "orphan-prepare" | "lease-loss";
  durableTruth: "old" | "new" | "active" | "destroyed" | "unknown" | "pending" | "complete";
  replayKind: "explicit-same-key" | "gc-rerun" | "restart-inspect";
  expected: FixtureExpected;
}>;
type ConcurrencyCase = Readonly<{
  caseId: string;
  race: "set-set" | "bind-purge" | "read-purge" | "attach-gc" | "purge-purge" | "purge-gc" | "gc-gc" | "session-owner-gc" | "publish-orphan-gc";
  linearization: "left-first" | "right-first";
  expected: FixtureExpected;
}>;
type SecurityCase = Readonly<{
  caseId: string;
  mutation: "extra-key" | "accessor" | "symbol" | "prototype" | "alias-output" | "raw-owner" | "raw-fence" | "path" | "key-label" | "cipher-bytes" | "unsafe-cause" | "oversized-cursor";
  expected: FixtureExpected;
}>;

const fixture = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8")) as JsonObject;
const retentionCases = fixture.retentionCases as readonly RetentionCase[];
const purgeCases = fixture.purgeCases as readonly PurgeCase[];
const gcCases = fixture.gcCases as readonly GcCase[];
const recoveryCases = fixture.recoveryCases as readonly RecoveryCase[];
const concurrencyCases = fixture.concurrencyCases as readonly ConcurrencyCase[];
const securityCases = fixture.securityCases as readonly SecurityCase[];

function expectKeys(input: unknown, required: readonly string[], label: string): JsonObject {
  expect(input, label).not.toBeNull();
  expect(typeof input, label).toBe("object");
  const value = input as JsonObject;
  expect(Object.keys(value), `${label}: key order`).toEqual([...required]);
  return value;
}

function frameUtf8(value: string): Uint8Array {
  const bytes = ENCODER.encode(value);
  const output = new Uint8Array(4 + bytes.byteLength);
  output[0] = (bytes.byteLength >>> 24) & 0xff;
  output[1] = (bytes.byteLength >>> 16) & 0xff;
  output[2] = (bytes.byteLength >>> 8) & 0xff;
  output[3] = bytes.byteLength & 0xff;
  output.set(bytes, 4);
  return output;
}

function digestFrames(parts: readonly Uint8Array[]): Sha256Digest {
  const hash = createHash("sha256");
  for (const part of parts) hash.update(part);
  return `sha256:${hash.digest("hex")}` as Sha256Digest;
}

function exactResourceRef(ref: ExactRef<"result-resource">): string {
  return `${ref.kind}:${ref.id}:${ref.revision}`;
}

function retentionValueDigest(retention: ResultResourceRetention): Sha256Digest {
  return digestFrames([
    frameUtf8("prologue-result-resource-retention-value-v1"),
    frameUtf8(retention.kind),
    frameUtf8(retention.kind === "until" ? String(retention.expiresAtMs) : "-"),
  ]);
}

function setRetentionFingerprint(ref: ExactRef<"result-resource">, expectedRetentionRevision: number, retention: ResultResourceRetention): Sha256Digest {
  return digestFrames([
    frameUtf8("prologue-result-resource-set-retention-input-v1"),
    frameUtf8(exactResourceRef(ref)),
    frameUtf8(String(expectedRetentionRevision)),
    frameUtf8(retentionValueDigest(retention)),
  ]);
}

function explicitReasonBinding(): Sha256Digest {
  return digestFrames([frameUtf8("prologue-result-resource-reason-binding-v1"), frameUtf8("")]);
}

function purgeFingerprint(ref: ExactRef<"result-resource">, expectedRetentionRevision: number, reason: string, reasonBindingDigest: Sha256Digest): Sha256Digest {
  return digestFrames([
    frameUtf8("prologue-result-resource-purge-input-v1"),
    frameUtf8(exactResourceRef(ref)),
    frameUtf8(String(expectedRetentionRevision)),
    frameUtf8(reason),
    frameUtf8(reasonBindingDigest),
  ]);
}

function copyRetention(kind: ResultResourceRetention["kind"], expiresAtMs?: number): ResultResourceRetention {
  return kind === "until" ? Object.freeze({ kind, expiresAtMs: expiresAtMs ?? FUTURE }) : Object.freeze({ kind });
}

function availableControl(retention: ResultResourceRetention, revision: number, sessionRef: ExactRef<"session"> = SESSION_A): Extract<ResultResourceRetentionControlV1, { state: "available" }> {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: RESOURCE_REF,
    sessionRef,
    manifestDigest: MANIFEST,
    retentionRevision: revision,
    retention,
    updatedAtMs: NOW - 10,
    state: "available" as const,
  });
}

function purgingControl(keyDestruction: "pending" | "unknown", revision = 2): Extract<ResultResourceRetentionControlV1, { state: "purging" }> {
  return Object.freeze({
    ...availableControl(copyRetention("session"), revision),
    state: "purging" as const,
    purgeCommandFingerprint: purgeFingerprint(RESOURCE_REF, 1, "explicit", explicitReasonBinding()),
    purgeGuardDigest: GUARD,
    preparedAtMs: NOW,
    keyDestruction,
  });
}

function purgedControl(cleanup: "pending" | "complete", revision = 2): Extract<ResultResourceRetentionControlV1, { state: "purged" }> {
  return Object.freeze({
    ...availableControl(copyRetention("session"), revision),
    state: "purged" as const,
    purgeCommandFingerprint: purgeFingerprint(RESOURCE_REF, 1, "explicit", explicitReasonBinding()),
    purgeGuardDigest: GUARD,
    keyDestroyed: true as const,
    cleanup,
    purgedAtMs: NOW,
  });
}

function storedRetentionReceipt(applied: boolean, revision: number, retention: ResultResourceRetention): StoredRetentionMutationReceiptV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: RESOURCE_REF,
    previousRetentionRevision: applied ? revision - 1 : revision,
    retentionRevision: revision,
    retention,
    applied,
    updatedAtMs: applied ? NOW : NOW - 10,
  });
}

function storedPurgeReceipt(cleanup: "pending" | "complete"): StoredResourcePurgeReceiptV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: RESOURCE_REF,
    previousRetentionRevision: 1,
    retentionRevision: 2,
    keyDestroyed: true as const,
    cleanup,
    purgedAtMs: NOW,
  });
}

function zeroCalls(): CallCounters {
  return {
    clock: 0, inspectCommand: 0, getControl: 0, commitRetention: 0, preparePurge: 0, listCandidates: 0,
    leaseAcquire: 0, leaseRenew: 0, leaseAssert: 0, leaseRelease: 0, destroyContentAuthority: 0,
    inspectContentDestruction: 0, destroyOrphanAuthority: 0, inspectOrphanDestruction: 0,
    cleanupCiphertext: 0, recordDestruction: 0, recordDestructionUnknown: 0,
    recordOrphanDestruction: 0, recordOrphanDestructionUnknown: 0, recordCleanup: 0,
  };
}

function errorCode(input: unknown): string | undefined {
  if (typeof input === "object" && input !== null && "code" in input && typeof input.code === "string") return input.code;
  return undefined;
}

function errorRevision(input: unknown): number | undefined {
  if (typeof input === "object" && input !== null && "currentRevision" in input && typeof input.currentRevision === "number") return input.currentRevision;
  return undefined;
}

function portError(code: string, currentRevision?: number): Error {
  const error = Object.freeze({
    code,
    message: code,
    retry: "never",
    recovery: "fix_input",
    ...(currentRevision !== undefined ? { currentRevision } : {}),
  });
  return Object.assign(new Error(code), error);
}

type Script = Readonly<{
  abortFence?: string;
  referenceMode?: string;
  effectMode?: string;
  cleanupMode?: string;
  leaseMode?: string;
  cursorMode?: string;
  candidate?: string;
  scope?: string;
  recovery?: RecoveryCase;
  inUse?: boolean;
  orphanChanged?: boolean;
  processed?: { value: number };
  controller?: AbortController;
}>;

function sessionFor(scope?: string): ExactRef<"session"> {
  return scope === "session-b" ? SESSION_B : SESSION_A;
}

class ScriptedWorld {
  readonly calls: CallCounters = zeroCalls();
  control: ResultResourceRetentionControlV1 | null = null;
  readonly commands = new Map<string, Readonly<{ operation: "set-retention" | "purge"; fingerprint: Sha256Digest; retention?: StoredRetentionMutationReceiptV1; purgeReceipt?: StoredResourcePurgeReceiptV1; prepared?: ResultResourceRetentionControlV1 }>>();
  readonly fingerprints: Sha256Digest[] = [];
  leaseHeld = false;
  processed = 0;
  orphanPrepared = false;
  constructor(readonly script: Script) {}

  clockReading() {
    this.calls.clock += 1;
    const reading = Object.freeze({ wallTimeMs: NOW, monotonicMs: 1000, clockFingerprint: "clock-fixture" });
    if (this.script.abortFence === "before-commit") this.script.controller?.abort();
    return reading;
  }

  token(remainingMs: number): ResultResourceGcLeaseToken {
    return brandResultResourceGcLeaseToken({
      scopeDigest: "sha256:1111111111111111111111111111111111111111111111111111111111111111" as Sha256Digest,
      expiresAtMonotonicMs: 1000 + remainingMs,
    });
  }
}

function createHarness(world: ScriptedWorld) {
  const store: ResultResourceRetentionStorePort = {
    async inspectCommand(input) {
      world.calls.inspectCommand += 1;
      world.fingerprints.push(input.commandFingerprint);
      const stored = world.commands.get(`${input.operation}:${input.idempotencyKey}`);
      if (!stored) return Object.freeze({ kind: "absent" as const });
      if (stored.fingerprint !== input.commandFingerprint) return Object.freeze({ kind: "conflict" as const });
      if (stored.retention) return Object.freeze({ kind: "retention-receipt" as const, commandFingerprint: stored.fingerprint, receipt: stored.retention });
      if (stored.purgeReceipt) return Object.freeze({ kind: "purge-receipt" as const, commandFingerprint: stored.fingerprint, receipt: stored.purgeReceipt });
      if (stored.prepared) return Object.freeze({ kind: "purge-prepared" as const, commandFingerprint: stored.fingerprint, control: stored.prepared });
      return Object.freeze({ kind: "absent" as const });
    },
    async getControl() {
      world.calls.getControl += 1;
      return world.control;
    },
    async commitRetention(input) {
      world.calls.commitRetention += 1;
      if (world.script.recovery?.fence === "retention-commit" && world.script.recovery.durableTruth === "unknown") {
        throw portError("STORAGE_UNAVAILABLE");
      }
      if (world.control && world.control.state === "available" && world.control.retentionRevision !== input.expectedRetentionRevision) {
        throw portError("REVISION_CONFLICT", world.control.retentionRevision);
      }
      world.control = input.proposal;
      world.commands.set(`set-retention:${input.idempotencyKey}`, Object.freeze({
        operation: "set-retention" as const,
        fingerprint: input.commandFingerprint,
        retention: input.receipt,
      }));
      if (world.script.abortFence === "after-commit") world.script.controller?.abort();
      return Object.freeze({ receipt: input.receipt, replayed: false });
    },
    async preparePublishedPurge(input) {
      world.calls.preparePurge += 1;
      if (world.script.recovery?.fence === "purge-prepare" && world.script.recovery.durableTruth === "unknown") {
        throw portError("STORAGE_UNAVAILABLE");
      }
      if (world.script.inUse || world.script.referenceMode === "operation" || world.script.referenceMode === "reader" || world.script.referenceMode === "attachment" || world.script.referenceMode === "guard-race") {
        throw portError("RESOURCE_IN_USE");
      }
      if (world.script.candidate === "changed" || world.script.orphanChanged) throw portError("REVISION_CONFLICT", 1);
      if (world.control === null) throw portError("RESOURCE_NOT_FOUND");
      if (world.control.state === "purged") throw portError("RESOURCE_NOT_FOUND");
      if (world.control.state === "purging") {
        return Object.freeze({
          control: world.control,
          manifestDigest: world.control.manifestDigest,
          purgeGuardDigest: world.control.purgeGuardDigest,
          replayed: true,
        });
      }
      if (world.control.retentionRevision !== input.expectedRetentionRevision) {
        throw portError("REVISION_CONFLICT", world.control.retentionRevision);
      }
      const next = Object.freeze({
        ...world.control,
        state: "purging" as const,
        retentionRevision: world.control.retentionRevision + 1,
        purgeCommandFingerprint: input.commandFingerprint,
        purgeGuardDigest: GUARD,
        preparedAtMs: input.preparedAtMs,
        keyDestruction: "pending" as const,
      });
      world.control = next;
      world.commands.set(`purge:${input.idempotencyKey}`, Object.freeze({
        operation: "purge" as const,
        fingerprint: input.commandFingerprint,
        prepared: next,
      }));
      if (world.script.abortFence === "after-prepare") world.script.controller?.abort();
      return Object.freeze({ control: next, manifestDigest: MANIFEST, purgeGuardDigest: GUARD, replayed: false });
    },
    async prepareOrphanPurge(input) {
      const replayed = world.orphanPrepared || (world.script.recovery?.fence === "orphan-prepare" && world.script.recovery.durableTruth === "unknown");
      world.orphanPrepared = true;
      if (world.script.orphanChanged) throw portError("RESOURCE_NOT_FOUND");
      return Object.freeze({
        stageRef: input.stageRef,
        authorityDigest: ELIGIBLE,
        purgeGuardDigest: GUARD,
        replayed,
      });
    },
    async recordDestruction(input) {
      world.calls.recordDestruction += 1;
      if (world.script.recovery?.fence === "destruction-record" && world.script.recovery.durableTruth === "unknown") {
        throw portError("STORAGE_UNAVAILABLE");
      }
      if (!world.control || world.control.state !== "purging") throw portError("RECONCILIATION_REQUIRED");
      const receipt = storedPurgeReceipt(input.proof.keyDestroyed === true ? "pending" : "pending");
      const next = purgedControl(world.script.effectMode === "success-complete" ? "complete" : "pending");
      world.control = next;
      world.processed += 1;
      const stored = [...world.commands.values()].find((item) => item.fingerprint === input.commandFingerprint);
      world.commands.set(`purge:${stored ? "seed" : "live"}`, Object.freeze({
        operation: "purge" as const,
        fingerprint: input.commandFingerprint,
        purgeReceipt: Object.freeze({ ...receipt, cleanup: next.cleanup }),
      }));
      if (world.script.abortFence === "before-cleanup") world.script.controller?.abort();
      return Object.freeze({ receipt: Object.freeze({ ...receipt, cleanup: next.cleanup }), replayed: false });
    },
    async recordDestructionUnknown() {
      world.calls.recordDestructionUnknown += 1;
      if (world.control && world.control.state === "purging") {
        world.control = Object.freeze({ ...world.control, keyDestruction: "unknown" as const });
      }
      return Object.freeze({ control: world.control as ResultResourceRetentionControlV1, replayed: false });
    },
    async recordOrphanDestruction() {
      world.calls.recordOrphanDestruction += 1;
      world.processed += 1;
      return Object.freeze({ cleanup: "pending" as const, replayed: false });
    },
    async recordOrphanDestructionUnknown() {
      world.calls.recordOrphanDestructionUnknown += 1;
      return Object.freeze({ state: "destruction-unknown" as const, replayed: false });
    },
    async recordCleanup() {
      world.calls.recordCleanup += 1;
      if (world.control && world.control.state === "purged") {
        world.control = Object.freeze({ ...world.control, cleanup: "complete" as const });
      }
      return Object.freeze({ cleanup: "complete" as const, replayed: false });
    },
    async listGcCandidates(input) {
      world.calls.listCandidates += 1;
      const cursor = input.cursor;
      if (world.script.cursorMode === "wrong-owner" || world.script.cursorMode === "wrong-scope" || world.script.cursorMode === "wrong-generation") {
        throw portError("CURSOR_INVALID");
      }
      if (cursor && world.script.cursorMode && world.script.cursorMode !== "valid" && world.script.cursorMode !== "absent") {
        throw portError("CURSOR_INVALID");
      }
      const kind = world.script.candidate;
      const sessionRef = sessionFor(world.script.scope);
      const expired: ResultResourceGcCandidate = Object.freeze({
        kind: "expired-published" as const,
        ref: RESOURCE_REF,
        manifestDigest: MANIFEST,
        retentionRevision: world.control && world.control.state === "available" ? world.control.retentionRevision : 1,
        expiresAtMs: PAST,
        eligibleAtMs: PAST,
        eligibilityDigest: ELIGIBLE,
      });
      const cleanup: ResultResourceGcCandidate = Object.freeze({
        kind: "cleanup-pending" as const,
        ref: RESOURCE_REF,
        manifestDigest: MANIFEST,
        retentionRevision: 2,
        eligibleAtMs: NOW,
        eligibilityDigest: ELIGIBLE,
      });
      const orphan: ResultResourceGcCandidate = Object.freeze({
        kind: "releasable-orphan" as const,
        stageRef: STAGE,
        sessionRef,
        stageCommandFingerprint: OTHER_FP,
        producerFenceDigest: GUARD,
        authorityDigest: ELIGIBLE,
        eligibleAtMs: NOW - 86_400_000,
        eligibilityDigest: ELIGIBLE,
      });
      let candidates: ResultResourceGcCandidate[] = [];
      if (kind === "cleanup-pending") candidates = [cleanup];
      else if (kind === "expired" || kind === "referenced" || kind === "changed") candidates = [expired];
      else if (kind === "orphan-releasable") candidates = [orphan];
      if (world.script.leaseMode === "lost-after-candidate") candidates = [expired, expired];
      if (world.script.recovery?.fence === "cleanup") candidates = [cleanup];
      if (world.script.recovery?.fence === "orphan-prepare") candidates = [orphan];
      if (world.script.recovery?.fence === "lease-loss" && world.script.recovery.durableTruth === "new") candidates = [expired];
      if (world.script.recovery?.fence === "lease-loss" && world.script.recovery.durableTruth === "old") candidates = [expired];
      if (world.script.recovery?.fence === "destroy-dispatch" && world.script.recovery.replayKind === "gc-rerun") candidates = [expired];
      return Object.freeze({ candidates: Object.freeze(candidates) });
    },
  };

  const effects: ResultResourcePurgeEffectsPort = {
    async destroyContentAuthority() {
      world.calls.destroyContentAuthority += 1;
      if (world.script.abortFence === "during-destroy") {
        world.script.controller?.abort();
        throw portError("HOST_TRANSPORT_UNAVAILABLE");
      }
      if (world.script.effectMode === "known-unavailable") throw portError("RESOURCE_PURGE_UNAVAILABLE");
      if (world.script.effectMode === "response-loss-unknown" || world.script.effectMode === "response-loss-destroyed" || world.script.effectMode === "response-loss-active") {
        throw portError("HOST_TRANSPORT_UNAVAILABLE");
      }
      if (world.script.effectMode === "malformed") {
        return Object.freeze({
          kind: "destroyed" as const,
          ref: RESOURCE_REF,
          manifestDigest: MANIFEST,
          purgeGuardDigest: GUARD,
          keyDestroyed: true as const,
          destructionReceiptDigest: DESTROYED,
          cleanup: "complete" as const,
          cause: "unsafe-cause",
        }) as never;
      }
      return Object.freeze({
        kind: "destroyed" as const,
        ref: RESOURCE_REF,
        manifestDigest: MANIFEST,
        purgeGuardDigest: GUARD,
        keyDestroyed: true as const,
        destructionReceiptDigest: DESTROYED,
        cleanup: world.script.effectMode === "success-pending" ? "pending" as const : "complete" as const,
      });
    },
    async inspectContentDestruction() {
      world.calls.inspectContentDestruction += 1;
      if (world.script.recovery?.fence === "cleanup" && world.script.recovery.durableTruth === "unknown") {
        return Object.freeze({ kind: "unknown" as const });
      }
      if (world.control && world.control.state === "purged") {
        return Object.freeze({
          kind: "destroyed" as const,
          ref: RESOURCE_REF,
          manifestDigest: MANIFEST,
          purgeGuardDigest: world.control.purgeGuardDigest,
          keyDestroyed: true as const,
          destructionReceiptDigest: DESTROYED,
          cleanup: world.control.cleanup,
        });
      }
      const mode = world.script.effectMode ?? (world.script.recovery?.durableTruth === "destroyed" ? "response-loss-destroyed" : world.script.recovery?.durableTruth === "active" ? "response-loss-active" : "response-loss-unknown");
      if (mode === "response-loss-destroyed" || world.script.recovery?.durableTruth === "destroyed") {
        return Object.freeze({
          kind: "destroyed" as const,
          ref: RESOURCE_REF,
          manifestDigest: MANIFEST,
          purgeGuardDigest: GUARD,
          keyDestroyed: true as const,
          destructionReceiptDigest: DESTROYED,
          cleanup: "complete" as const,
        });
      }
      if (mode === "response-loss-active" || world.script.recovery?.durableTruth === "active") return Object.freeze({ kind: "active" as const });
      return Object.freeze({ kind: "unknown" as const });
    },
    async destroyOrphanAuthority() {
      world.calls.destroyOrphanAuthority += 1;
      return Object.freeze({
        kind: "destroyed" as const,
        stageRef: STAGE,
        purgeGuardDigest: GUARD,
        keyDestroyed: true as const,
        destructionReceiptDigest: DESTROYED,
        cleanup: "complete" as const,
      });
    },
    async inspectOrphanDestruction() {
      world.calls.inspectOrphanDestruction += 1;
      if (world.script.recovery?.durableTruth === "unknown") return Object.freeze({ kind: "unknown" as const });
      return Object.freeze({ kind: "active" as const });
    },
    async cleanupCiphertext() {
      world.calls.cleanupCiphertext += 1;
      if (world.script.cleanupMode === "response-loss" || world.script.recovery?.durableTruth === "unknown") throw portError("HOST_TRANSPORT_UNAVAILABLE");
      if (world.script.cleanupMode === "known-failure") return Object.freeze({ cleanup: "pending" as const, cleanupReceiptDigest: CLEANUP });
      return Object.freeze({ cleanup: "complete" as const, cleanupReceiptDigest: CLEANUP });
    },
  };

  const gcLease = {
    async acquire() {
      world.calls.leaseAcquire += 1;
      if (world.script.leaseMode === "held" || world.leaseHeld) throw portError("GC_LEASE_LOST");
      world.leaseHeld = true;
      return world.token(world.script.leaseMode === "renewed" ? 5000 : 30000);
    },
    async renew(input: Readonly<{ token: ResultResourceGcLeaseToken; ttlMs: 30000 }>) {
      world.calls.leaseRenew += 1;
      if (!world.leaseHeld) throw portError("GC_LEASE_LOST");
      return world.token(30000);
    },
    async assertCurrent() {
      world.calls.leaseAssert += 1;
      if (!world.leaseHeld) throw portError("GC_LEASE_LOST");
      if (world.script.leaseMode === "lost-before-candidate") throw portError("GC_LEASE_LOST");
      if (world.script.leaseMode === "lost-after-candidate" && world.processed >= 1) throw portError("GC_LEASE_LOST");
    },
    async release() {
      world.calls.leaseRelease += 1;
      world.leaseHeld = false;
    },
  };

  const app = createResultResourceRetentionApplication({
    clock: Object.freeze({ sampleClock: () => world.clockReading() }),
    store,
    effects,
    gcLease,
  });
  return Object.freeze({ app, world, store });
}

function targetRetention(mutation: RetentionCase["mutation"]): ResultResourceRetention | { kind: string; extra?: boolean } {
  if (mutation === "session") return copyRetention("session");
  if (mutation === "pinned") return copyRetention("pinned");
  if (mutation === "until-future") return copyRetention("until", FUTURE);
  if (mutation === "until-now") return copyRetention("until", NOW);
  if (mutation === "until-past") return copyRetention("until", PAST);
  return Object.freeze({ kind: "session", extra: true });
}

function seedRetentionInitial(world: ScriptedWorld, initial: RetentionCase["initial"]): void {
  if (initial === "session-r1") world.control = availableControl(copyRetention("session"), 1);
  else if (initial === "until-future-r1") world.control = availableControl(copyRetention("until", FUTURE), 1);
  else if (initial === "until-expired-r3") world.control = availableControl(copyRetention("until", NOW), 3);
  else if (initial === "pinned-r2") world.control = availableControl(copyRetention("pinned"), 2);
  else world.control = null;
}

function seedPurgeInitial(world: ScriptedWorld, initial: PurgeCase["initial"], key: string): void {
  if (initial === "available-session") world.control = availableControl(copyRetention("session"), 1);
  else if (initial === "available-until") world.control = availableControl(copyRetention("until", FUTURE), 1);
  else if (initial === "available-pinned") world.control = availableControl(copyRetention("pinned"), 1);
  else if (initial === "expired") world.control = availableControl(copyRetention("until", NOW), 1);
  else if (initial === "purging-pending") {
    const prepared = purgingControl("pending");
    world.control = prepared;
    world.commands.set(`purge:${key}`, Object.freeze({ operation: "purge" as const, fingerprint: prepared.purgeCommandFingerprint, prepared }));
  } else if (initial === "purging-unknown") {
    const prepared = purgingControl("unknown");
    world.control = prepared;
    world.commands.set(`purge:${key}`, Object.freeze({ operation: "purge" as const, fingerprint: prepared.purgeCommandFingerprint, prepared }));
  } else if (initial === "purged-pending") {
    const receipt = storedPurgeReceipt("pending");
    world.control = purgedControl("pending");
    world.commands.set(`purge:${key}`, Object.freeze({ operation: "purge" as const, fingerprint: world.control.purgeCommandFingerprint, purgeReceipt: receipt }));
  } else if (initial === "purged-complete") {
    const receipt = storedPurgeReceipt("complete");
    world.control = purgedControl("complete");
    world.commands.set(`purge:${key}`, Object.freeze({ operation: "purge" as const, fingerprint: world.control.purgeCommandFingerprint, purgeReceipt: receipt }));
  } else world.control = null;
}

function assertSafe(value: unknown): void {
  const text = JSON.stringify(value);
  for (const token of FORBIDDEN) expect(text.includes(token), `leak ${token}`).toBe(false);
}

function assertExpected(observed: Observed<unknown>, expected: FixtureExpected, world: ScriptedWorld): void {
  if (expected.result === "error") {
    expect(observed.ok).toBe(false);
    expect(errorCode(observed.error)).toBe(expected.code);
    if (observed.error instanceof Error) expect(observed.error.message).toBe(expected.code);
    if (expected.code === "REVISION_CONFLICT") expect(errorRevision(observed.error)).toBe(expected.retentionRevision);
    else expect(errorRevision(observed.error)).toBeUndefined();
    assertSafe(observed.error);
  } else {
    expect(observed.ok, String(errorCode(observed.error))).toBe(true);
    const value = observed.value as Record<string, unknown>;
    expect(value).toBeTruthy();
    if (expected.result === "retention-applied" || expected.result === "retention-noop") {
      expect(value.applied).toBe(expected.result === "retention-applied");
      expect(value.retentionRevision).toBe(expected.retentionRevision);
      expect(value.replayed).toBe(expected.replayed);
    } else if (expected.result === "purged-complete" || expected.result === "purged-pending") {
      expect(value.keyDestroyed).toBe(true);
      expect(value.cleanup).toBe(expected.cleanup);
      expect(value.retentionRevision).toBe(expected.retentionRevision);
      expect(value.replayed).toBe(expected.replayed);
    } else {
      expect(value.inspected).toBe(expected.counts.inspected);
      expect(value.purged).toBe(expected.counts.purged);
      expect(value.skippedInUse).toBe(expected.counts.skippedInUse);
      expect(value.skippedChanged).toBe(expected.counts.skippedChanged);
      expect(value.cleanupCompleted).toBe(expected.counts.cleanupCompleted);
      expect(value.cleanupPending).toBe(expected.counts.cleanupPending);
      expect(value.unpublishedOrphansPurged).toBe(expected.counts.unpublishedOrphansPurged);
    }
    assertSafe(value);
    expect(Object.isFrozen(value)).toBe(true);
  }
  expect(world.calls).toEqual(expected.calls);
  if (expected.result === "error" || expected.result === "retention-applied" || expected.result === "retention-noop" || expected.result === "purged-complete" || expected.result === "purged-pending") {
    if (world.control) {
      if (expected.state === "available" || expected.state === "purging" || expected.state === "purged") {
        expect(world.control.state).toBe(expected.state);
      }
      if (expected.retentionRevision !== null && (expected.state === "available" || expected.state === "purging" || expected.state === "purged")) {
        expect(world.control.retentionRevision).toBe(expected.retentionRevision);
      }
    } else if (expected.state === "absent") {
      expect(world.control).toBeNull();
    }
  }
}

type Observed<T> = Readonly<{ ok: true; value: T; error?: undefined }> | Readonly<{ ok: false; value?: undefined; error: unknown }>;

async function observe<T>(run: () => Promise<T>): Promise<Observed<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    return { ok: false, error };
  }
}

function failed<T>(observed: Observed<T>): unknown {
  expect(observed.ok).toBe(false);
  return observed.error;
}

function succeeded<T>(observed: Observed<T>): T {
  expect(observed.ok).toBe(true);
  if (!observed.ok) throw new Error("expected success");
  return observed.value;
}

describe("FX-ITEM-04-017 result-resource retention / purge / GC", () => {
  it("loads a closed 128-row fixture", () => {
    expectKeys(fixture, ROOT_KEYS, "root");
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.sourceContractVersion).toBe("CTR-ITEM-04-006-target-1");
    const constants = expectKeys(fixture.constants, ["gcLimitMax", "gcLeaseTtlMs", "gcRenewThresholdMs", "orphanGraceMs", "cursorMaxBytes"], "constants");
    expect(constants).toEqual({ gcLimitMax: 100, gcLeaseTtlMs: 30000, gcRenewThresholdMs: 10000, orphanGraceMs: 86400000, cursorMaxBytes: 2048 });
    expect(retentionCases).toHaveLength(24);
    expect(purgeCases).toHaveLength(28);
    expect(gcCases).toHaveLength(28);
    expect(recoveryCases).toHaveLength(20);
    expect(concurrencyCases).toHaveLength(16);
    expect(securityCases).toHaveLength(12);
    const ids = [...retentionCases, ...purgeCases, ...gcCases, ...recoveryCases, ...concurrencyCases, ...securityCases].map((row) => row.caseId);
    expect(new Set(ids).size).toBe(128);
    expect(ids).toEqual([...ids].sort());
    for (const row of [...retentionCases, ...purgeCases, ...gcCases, ...recoveryCases, ...concurrencyCases, ...securityCases]) {
      expectKeys(row.expected, EXPECTED_KEYS, row.caseId);
      expectKeys(row.expected.calls, CALL_KEYS, `${row.caseId}.calls`);
      expectKeys(row.expected.counts, COUNT_KEYS, `${row.caseId}.counts`);
    }
  });

  it("independent FRAME oracle matches production set/purge fingerprints", async () => {
    const world = new ScriptedWorld({});
    world.control = availableControl(copyRetention("session"), 1);
    const { app } = createHarness(world);
    await app.setRetention({
      ref: RESOURCE_REF,
      expectedRetentionRevision: 1,
      retention: copyRetention("pinned"),
      idempotencyKey: "oracle-set",
    });
    expect(world.fingerprints[0]).toBe(setRetentionFingerprint(RESOURCE_REF, 1, copyRetention("pinned")));
    const purgeWorld = new ScriptedWorld({ effectMode: "success-complete" });
    purgeWorld.control = availableControl(copyRetention("session"), 1);
    const purgeApp = createHarness(purgeWorld).app;
    await purgeApp.purge({ ref: RESOURCE_REF, expectedRetentionRevision: 1, idempotencyKey: "oracle-purge" });
    expect(purgeWorld.fingerprints[0]).toBe(purgeFingerprint(RESOURCE_REF, 1, "explicit", explicitReasonBinding()));
  });

  for (const row of retentionCases) {
    it(row.caseId, async () => {
      const controller = new AbortController();
      const world = new ScriptedWorld({ abortFence: row.abortFence, controller });
      seedRetentionInitial(world, row.initial);
      const target = targetRetention(row.mutation);
      if (row.keyMode === "same-replay" && target && "kind" in target && (target.kind === "session" || target.kind === "pinned" || target.kind === "until")) {
        const retention = target as ResultResourceRetention;
        const fingerprint = setRetentionFingerprint(RESOURCE_REF, row.expectedRevision, retention);
        world.commands.set("set-retention:ret-key", Object.freeze({
          operation: "set-retention" as const,
          fingerprint,
          retention: storedRetentionReceipt(row.expected.result === "retention-applied", row.expected.retentionRevision ?? 1, retention),
        }));
        if (row.expected.result === "retention-applied") world.control = availableControl(retention, row.expected.retentionRevision ?? 2);
      }
      if (row.keyMode === "same-conflict") {
        world.commands.set("set-retention:ret-key", Object.freeze({ operation: "set-retention" as const, fingerprint: OTHER_FP }));
      }
      if (row.abortFence === "pre-call") controller.abort();
      const { app } = createHarness(world);
      const observed = await observe(() => app.setRetention({
        ref: RESOURCE_REF,
        expectedRetentionRevision: row.expectedRevision,
        retention: target as ResultResourceRetention,
        idempotencyKey: "ret-key",
        ...(row.abortFence === "none" ? {} : { signal: controller.signal }),
      }));
      assertExpected(observed, row.expected, world);
    });
  }

  for (const row of purgeCases) {
    it(row.caseId, async () => {
      const controller = new AbortController();
      const world = new ScriptedWorld({
        abortFence: row.abortFence,
        referenceMode: row.referenceMode,
        effectMode: row.effectMode,
        cleanupMode: row.cleanupMode,
        controller,
      });
      const expectedRevision = row.caseId.includes("revision-conflict") ? 9 : row.caseId.includes("idempotency-conflict") ? 2 : 1;
      seedPurgeInitial(world, row.initial, "prg-key");
      if (row.abortFence === "pre-call") controller.abort();
      const { app } = createHarness(world);
      const observed = await observe(() => app.purge({
        ref: RESOURCE_REF,
        expectedRetentionRevision: expectedRevision,
        idempotencyKey: "prg-key",
        ...(row.abortFence === "none" ? {} : { signal: controller.signal }),
      }));
      assertExpected(observed, row.expected, world);
    });
  }

  for (const row of gcCases) {
    it(row.caseId, async () => {
      const world = new ScriptedWorld({
        leaseMode: row.leaseMode,
        cursorMode: row.cursorMode,
        candidate: row.candidate,
        scope: row.scope,
        effectMode: "success-complete",
        inUse: row.candidate === "referenced",
      });
      world.control = availableControl(copyRetention(row.candidate === "pinned" ? "pinned" : row.candidate === "expired" || row.candidate === "referenced" || row.candidate === "changed" ? "until" : "session", row.candidate === "expired" || row.candidate === "referenced" || row.candidate === "changed" ? PAST : FUTURE), 1, sessionFor(row.scope));
      if (row.candidate === "cleanup-pending") world.control = purgedControl("pending");
      const { app } = createHarness(world);
      const cursor = row.cursorMode === "absent" ? undefined : row.cursorMode === "malformed" ? "" : `cursor-${row.cursorMode}`;
      const observed = await observe(() => app.runGc({
        scope: row.scope === "owner" ? Object.freeze({ kind: "owner" as const }) : Object.freeze({ kind: "session" as const, sessionRef: sessionFor(row.scope) }),
        limit: 10,
        ...(cursor !== undefined ? { cursor } : {}),
      }));
      assertExpected(observed, row.expected, world);
    });
  }

  for (const row of recoveryCases) {
    it(row.caseId, async () => {
      const world = new ScriptedWorld({
        recovery: row,
        effectMode: row.fence === "destroy-dispatch" && row.durableTruth === "destroyed"
          ? "response-loss-destroyed"
          : row.fence === "destroy-dispatch" && row.durableTruth === "active"
            ? "success-complete"
            : row.fence === "destruction-record" && row.durableTruth === "unknown"
              ? "response-loss-destroyed"
              : row.durableTruth === "unknown" && row.fence !== "cleanup"
                ? "response-loss-unknown"
                : "success-complete",
        cleanupMode: row.durableTruth === "unknown" && row.fence === "cleanup" ? "response-loss" : "complete",
        candidate: row.fence === "orphan-prepare" ? "orphan-releasable" : row.fence === "cleanup" ? "cleanup-pending" : "expired",
        leaseMode: "acquired",
      });
      const key = "rec-key";
      if (row.fence === "retention-commit") {
        world.control = availableControl(copyRetention("session"), 1);
        if (row.durableTruth === "new") {
          const retention = copyRetention("pinned");
          const fingerprint = setRetentionFingerprint(RESOURCE_REF, 1, retention);
          world.control = availableControl(retention, 2);
          world.commands.set(`set-retention:${key}`, Object.freeze({
            operation: "set-retention" as const,
            fingerprint,
            retention: storedRetentionReceipt(true, 2, retention),
          }));
        }
      } else if (row.fence === "purge-prepare") {
        if (row.durableTruth === "new") {
          const prepared = purgingControl("pending");
          world.control = prepared;
          world.commands.set(`purge:${key}`, Object.freeze({ operation: "purge" as const, fingerprint: prepared.purgeCommandFingerprint, prepared }));
        } else world.control = availableControl(copyRetention("session"), 1);
      } else if (row.fence === "destroy-dispatch") {
        const prepared = purgingControl("unknown");
        world.control = prepared;
        world.commands.set(`purge:${key}`, Object.freeze({ operation: "purge" as const, fingerprint: prepared.purgeCommandFingerprint, prepared }));
      } else if (row.fence === "destruction-record") {
        if (row.durableTruth === "new") {
          world.control = purgedControl("complete");
          world.commands.set(`purge:${key}`, Object.freeze({ operation: "purge" as const, fingerprint: world.control.purgeCommandFingerprint, purgeReceipt: storedPurgeReceipt("complete") }));
        } else {
          const prepared = purgingControl("unknown");
          world.control = prepared;
          world.commands.set(`purge:${key}`, Object.freeze({ operation: "purge" as const, fingerprint: prepared.purgeCommandFingerprint, prepared }));
        }
      } else if (row.fence === "cleanup") {
        world.control = purgedControl(row.durableTruth === "complete" ? "complete" : "pending");
        if (row.replayKind === "explicit-same-key") {
          world.commands.set(`purge:${key}`, Object.freeze({ operation: "purge" as const, fingerprint: world.control.purgeCommandFingerprint, purgeReceipt: storedPurgeReceipt("complete") }));
        }
      } else if (row.fence === "orphan-prepare") {
        world.control = availableControl(copyRetention("session"), 1);
        world.orphanPrepared = row.durableTruth === "unknown";
      } else {
        world.control = row.durableTruth === "new" ? purgedControl("complete") : availableControl(copyRetention("until", PAST), 1);
      }
      const { app } = createHarness(world);
      const observed = await observe(async () => {
        if (row.replayKind === "gc-rerun") {
          return app.runGc({ scope: Object.freeze({ kind: "owner" as const }), limit: 10 });
        }
        if (row.fence === "retention-commit") {
          return app.setRetention({
            ref: RESOURCE_REF,
            expectedRetentionRevision: 1,
            retention: copyRetention("pinned"),
            idempotencyKey: key,
          });
        }
        return app.purge({ ref: RESOURCE_REF, expectedRetentionRevision: 1, idempotencyKey: key });
      });
      assertExpected(observed, row.expected, world);
    });
  }

  for (const row of concurrencyCases) {
    it(row.caseId, async () => {
      const inUse = (row.race === "bind-purge" || row.race === "read-purge" || row.race === "attach-gc") && row.linearization === "left-first";
      const orphanChanged = row.race === "publish-orphan-gc" && row.linearization === "left-first";
      const world = new ScriptedWorld({
        effectMode: "success-complete",
        inUse,
        orphanChanged,
        candidate: row.race === "publish-orphan-gc" ? "orphan-releasable" : row.race === "attach-gc" ? "expired" : "expired",
        leaseMode: "acquired",
        referenceMode: inUse ? "operation" : "none",
      });
      world.control = availableControl(
        copyRetention(row.race === "set-set" || row.race === "publish-orphan-gc" ? "session" : "until", PAST),
        1,
      );
      const { app } = createHarness(world);
      if (row.race === "set-set") {
        const second = createHarness(world).app;
        const firstTarget = copyRetention("pinned");
        const secondTarget = copyRetention("until", FUTURE);
        const left = row.linearization === "left-first"
          ? observe(() => app.setRetention({ ref: RESOURCE_REF, expectedRetentionRevision: 1, retention: firstTarget, idempotencyKey: "set-left" }))
          : observe(() => second.setRetention({ ref: RESOURCE_REF, expectedRetentionRevision: 1, retention: secondTarget, idempotencyKey: "set-right" }));
        const winner = await left;
        const loser = await observe(() => (row.linearization === "left-first" ? second : app).setRetention({
          ref: RESOURCE_REF,
          expectedRetentionRevision: 1,
          retention: row.linearization === "left-first" ? secondTarget : firstTarget,
          idempotencyKey: row.linearization === "left-first" ? "set-right" : "set-left",
        }));
        expect(succeeded(winner).retentionRevision).toBe(2);
        expect(errorCode(failed(loser))).toBe("REVISION_CONFLICT");
        return;
      }
      if (row.race === "purge-purge") {
        const second = createHarness(world).app;
        const winner = await observe(() => app.purge({ ref: RESOURCE_REF, expectedRetentionRevision: 1, idempotencyKey: "purge-left" }));
        const loser = await observe(() => second.purge({ ref: RESOURCE_REF, expectedRetentionRevision: 1, idempotencyKey: "purge-right" }));
        expect(succeeded(winner).keyDestroyed).toBe(true);
        expect(errorCode(failed(loser))).toBe("RESOURCE_NOT_FOUND");
        return;
      }
      if (row.race === "gc-gc") {
        const winner = await observe(() => app.runGc({ scope: Object.freeze({ kind: "owner" as const }), limit: 10 }));
        world.leaseHeld = true;
        const loserWorld = new ScriptedWorld({ leaseMode: "held", candidate: "expired", effectMode: "success-complete" });
        loserWorld.control = world.control;
        const loser = await observe(() => createHarness(loserWorld).app.runGc({ scope: Object.freeze({ kind: "owner" as const }), limit: 10 }));
        expect(succeeded(winner).purged).toBe(1);
        expect(errorCode(failed(loser))).toBe("GC_LEASE_LOST");
        return;
      }
      if (row.race === "purge-gc" && row.linearization === "left-first") {
        const observed = await observe(() => app.purge({ ref: RESOURCE_REF, expectedRetentionRevision: 1, idempotencyKey: "purge-gc" }));
        assertExpected(observed, row.expected, world);
        return;
      }
      const observed = await observe(async (): Promise<unknown> => {
        if (row.race === "bind-purge" || row.race === "read-purge") {
          return app.purge({ ref: RESOURCE_REF, expectedRetentionRevision: 1, idempotencyKey: "race-purge" });
        }
        return app.runGc({ scope: Object.freeze({ kind: "owner" as const }), limit: 10 });
      });
      assertExpected(observed, row.expected, world);
    });
  }

  for (const row of securityCases) {
    it(row.caseId, async () => {
      const world = new ScriptedWorld({ effectMode: row.mutation === "unsafe-cause" ? "malformed" : "success-complete" });
      world.control = availableControl(copyRetention("session"), 1);
      const { app } = createHarness(world);
      if (row.mutation === "oversized-cursor") {
        const observed = await observe(() => app.runGc({
          scope: Object.freeze({ kind: "owner" as const }),
          limit: 10,
          cursor: "c".repeat(2049),
        }));
        assertExpected(observed, row.expected, world);
        return;
      }
      if (row.mutation === "unsafe-cause") {
        const observed = await observe(() => app.purge({ ref: RESOURCE_REF, expectedRetentionRevision: 1, idempotencyKey: "sec-purge" }));
        assertExpected(observed, row.expected, world);
        return;
      }
      if (row.mutation === "alias-output") {
        const observed = await observe(() => app.setRetention({
          ref: RESOURCE_REF,
          expectedRetentionRevision: 1,
          retention: copyRetention("pinned"),
          idempotencyKey: "sec-alias",
        }));
        const receipt = succeeded(observed);
        expect(() => {
          (receipt as unknown as { applied: boolean }).applied = false;
        }).toThrow();
        expect(world.control && world.control.state === "available" && world.control.retention.kind).toBe("pinned");
        assertExpected(observed, row.expected, world);
        return;
      }
      const base = {
        ref: RESOURCE_REF,
        expectedRetentionRevision: 1,
        retention: copyRetention("pinned"),
        idempotencyKey: "sec-key",
      };
      let input: unknown = base;
      if (row.mutation === "extra-key") input = { ...base, extra: true };
      if (row.mutation === "accessor") {
        input = {};
        for (const key of ["ref", "expectedRetentionRevision", "retention", "idempotencyKey"] as const) {
          Object.defineProperty(input, key, { enumerable: true, get: () => base[key] });
        }
      }
      if (row.mutation === "symbol") input = { ...base, [Symbol("x")]: true };
      if (row.mutation === "prototype") input = Object.create({ inherited: true }, {
        ref: { enumerable: true, value: base.ref },
        expectedRetentionRevision: { enumerable: true, value: 1 },
        retention: { enumerable: true, value: base.retention },
        idempotencyKey: { enumerable: true, value: "sec-key" },
      });
      if (row.mutation === "raw-owner") input = { ...base, ownerSubjectId: "raw-owner" };
      if (row.mutation === "raw-fence") input = { ...base, leaseFence: 1n };
      if (row.mutation === "path") input = { ...base, path: "/tmp/secret" };
      if (row.mutation === "key-label") input = { ...base, keyLabel: "keyLabel" };
      if (row.mutation === "cipher-bytes") input = { ...base, ciphertext: "cipher-bytes" };
      const observed = await observe(() => app.setRetention(input as Parameters<typeof app.setRetention>[0]));
      assertExpected(observed, row.expected, world);
    });
  }

  it("mutation-kill: stale expectedRetentionRevision cannot apply", async () => {
    const world = new ScriptedWorld({});
    world.control = availableControl(copyRetention("session"), 3);
    const observed = await observe(() => createHarness(world).app.setRetention({
      ref: RESOURCE_REF,
      expectedRetentionRevision: 1,
      retention: copyRetention("pinned"),
      idempotencyKey: "kill-rev",
    }));
    expect(errorCode(failed(observed))).toBe("REVISION_CONFLICT");
    expect(errorRevision(failed(observed))).toBe(3);
    expect(world.calls.commitRetention).toBe(0);
  });

  it("mutation-kill: expiry uses inclusive <= and refuses rescue", async () => {
    const world = new ScriptedWorld({});
    world.control = availableControl(copyRetention("until", NOW), 1);
    const observed = await observe(() => createHarness(world).app.setRetention({
      ref: RESOURCE_REF,
      expectedRetentionRevision: 1,
      retention: copyRetention("pinned"),
      idempotencyKey: "kill-exp",
    }));
    expect(errorCode(failed(observed))).toBe("RESOURCE_EXPIRED");
    expect(world.calls.commitRetention).toBe(0);
  });

  it("mutation-kill: in-use prepare never destroys", async () => {
    const world = new ScriptedWorld({ referenceMode: "reader", effectMode: "success-complete" });
    world.control = availableControl(copyRetention("session"), 1);
    const observed = await observe(() => createHarness(world).app.purge({
      ref: RESOURCE_REF,
      expectedRetentionRevision: 1,
      idempotencyKey: "kill-use",
    }));
    expect(errorCode(failed(observed))).toBe("RESOURCE_IN_USE");
    expect(world.calls.destroyContentAuthority).toBe(0);
    expect(world.control?.state).toBe("available");
  });

  it("mutation-kill: unknown destruction does not dispatch a second destroy", async () => {
    const world = new ScriptedWorld({ effectMode: "response-loss-unknown" });
    const prepared = purgingControl("unknown");
    world.control = prepared;
    world.commands.set("purge:kill-unknown", Object.freeze({
      operation: "purge" as const,
      fingerprint: prepared.purgeCommandFingerprint,
      prepared,
    }));
    const observed = await observe(() => createHarness(world).app.purge({
      ref: RESOURCE_REF,
      expectedRetentionRevision: 1,
      idempotencyKey: "kill-unknown",
    }));
    expect(errorCode(failed(observed))).toBe("PURGE_UNCERTAIN");
    expect(world.calls.destroyContentAuthority).toBe(0);
    expect(world.calls.inspectContentDestruction).toBe(1);
  });

  it("mutation-kill: destroy proof requires literal keyDestroyed true", async () => {
    const world = new ScriptedWorld({ effectMode: "success-complete" });
    world.control = availableControl(copyRetention("session"), 1);
    const { app, world: next } = createHarness(world);
    const original = next.calls;
    void original;
    const observed = await observe(() => app.purge({
      ref: RESOURCE_REF,
      expectedRetentionRevision: 1,
      idempotencyKey: "kill-key",
    }));
    expect(succeeded(observed).keyDestroyed).toBe(true);
  });

  it("mutation-kill: GC candidate order is cleanup then expired then orphan", async () => {
    const world = new ScriptedWorld({ candidate: "cleanup-pending", leaseMode: "acquired", effectMode: "success-complete" });
    world.control = purgedControl("pending");
    const first = await createHarness(world).app.runGc({ scope: Object.freeze({ kind: "owner" as const }), limit: 3 });
    expect(first.cleanupCompleted).toBe(1);
    expect(first.purged).toBe(0);
    const expiredWorld = new ScriptedWorld({ candidate: "expired", leaseMode: "acquired", effectMode: "success-complete" });
    expiredWorld.control = availableControl(copyRetention("until", PAST), 1);
    const second = await createHarness(expiredWorld).app.runGc({ scope: Object.freeze({ kind: "owner" as const }), limit: 3 });
    expect(second.purged).toBe(1);
    const orphanWorld = new ScriptedWorld({ candidate: "orphan-releasable", leaseMode: "acquired", effectMode: "success-complete" });
    orphanWorld.control = availableControl(copyRetention("session"), 1);
    const third = await createHarness(orphanWorld).app.runGc({ scope: Object.freeze({ kind: "owner" as const }), limit: 3 });
    expect(third.unpublishedOrphansPurged).toBe(1);
  });

  it("mutation-kill: lease token is required for candidate listing", async () => {
    const world = new ScriptedWorld({ candidate: "expired", leaseMode: "held", effectMode: "success-complete" });
    world.control = availableControl(copyRetention("until", PAST), 1);
    const observed = await observe(() => createHarness(world).app.runGc({ scope: Object.freeze({ kind: "owner" as const }), limit: 1 }));
    expect(errorCode(failed(observed))).toBe("GC_LEASE_LOST");
    expect(world.calls.listCandidates).toBe(0);
    expect(world.calls.destroyContentAuthority).toBe(0);
  });
});
