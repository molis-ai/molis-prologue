import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type {
  CanonicalStoreCodec,
  ClockPort,
  ClockReading,
  OwnerScope,
} from "../../src/host/contract.js";
import { createRuntimeHostError } from "../../src/kernel/runtime-error.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import {
  canonicalizeAdminCreateCommand,
  canonicalizeAdminDeleteCommand,
  canonicalizeAdminUpdateCommand,
  type AdminMutationDigest,
  type DeletePolicy,
} from "../../src/admin/core/domain/commands.js";
import { createAdminError } from "../../src/admin/core/domain/errors.js";
import {
  createAdminMutationLedger,
  createAdminMutationService,
  type AdminMutationStateProjection,
} from "../../src/admin/core/application/mutation-service.js";
import {
  canonicalizeAdminDefinition,
  createImmutableAdminSnapshot,
  type AdminSnapshot,
  type AdminSnapshotCodec,
  type CanonicalAdminDefinition,
} from "../../src/admin/core/domain/snapshot.js";
import {
  createAdminStoredRecordCodec,
  createLiveAdminStoredRecord,
  createTombstoneAdminStoredRecord,
  type AdminTombstone,
} from "../../src/admin/core/domain/stored-record.js";

// ---------------------------------------------------------------------------
// Fixture load + placeholder/zero scan (must be empty)
// ---------------------------------------------------------------------------

const FIXTURE_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  "../fixtures/item-06/mutation-model-v1.json",
);
const FIXTURE_RAW = readFileSync(FIXTURE_PATH, "utf8");
type FixtureCallCounts = Readonly<{
  ledgerGet: number;
  ledgerCommit: number;
  resourceGet: number;
  resourceCommit: number;
  clockNow: number;
  prepare: number;
  apply: number;
}>;

const FIXTURE = JSON.parse(FIXTURE_RAW) as {
  schemaVersion: 1;
  fixtureId: string;
  phaseCodecs: readonly Readonly<{
    caseId: string;
    commandKind: string;
    codecId: string;
    codecVersion: number;
    maxIntentBytes: number;
    maxReceiptBytes: number;
    intentPrefixHex: string;
    receiptPrefixHex: string;
    ledgerPrefixHex: string;
  }>[];
  commandVectors: readonly Readonly<{
    caseId: string;
    commandKind: string;
    input: Record<string, unknown>;
    expected: Readonly<{
      targetHex: string;
      typedPayloadFingerprint: string;
      changedFieldsDigest: string;
      commandFingerprint: string;
      ledgerId: string;
      resourcePhaseKey: string;
    }>;
  }>[];
  storedRecordVectors: readonly Readonly<{
    caseId: string;
    outerBytesHex: string;
    nestedBytesHex: string;
  }>[];
  ledgerCases: readonly Readonly<{
    caseId: string;
    commandVectorIds: readonly string[];
    phaseCodecCaseId: string;
    prepareOutcome: Readonly<{ outcome: string; intentHex: string | null }>;
    applyOutcome: Readonly<{ outcome: string; receiptHex: string | null }>;
    expectedLedgerStates: readonly string[];
    expectedHeaderJsonHexes: readonly (string | null)[];
    expectedPhaseJsonHexes: readonly (string | null)[];
    expectedErrorJsonHexes: readonly (string | null)[];
    expectedLedgerHexes: readonly (string | null)[];
    expectedIntentHexes: readonly (string | null)[];
    expectedReceiptHexes: readonly (string | null)[];
    expectedLedgerStoreInputFingerprints: readonly string[];
  }>[];
  resourceCasCases: readonly Readonly<{
    caseId: string;
    commandVectorId: string;
    phaseCodecCaseId: string;
    thrownRuntimeCode: string;
    expectedAdminCode: string;
    expectedAdminContext: Record<string, unknown>;
    expectedLedgerState: string;
    expectedHeaderJsonHex: string;
    expectedErrorJsonHex: string;
    expectedLedgerHex: string;
    expectedLedgerStoreInputFingerprint: string;
    thrownCurrentRevision: number;
    expectedCalls: FixtureCallCounts;
  }> [];
  crashCases: readonly Readonly<{
    caseId: string;
    commandVectorId: string;
    faultPoint: "after_prepare" | "after_resource_commit" | "after_finalize";
    firstAttempt: string;
    retryAttempt: string;
    expectedLedgerStates: readonly string[];
    expectedReceiptHex: string;
    expectedTerminalKind: string;
    expectedResourceRevisions: readonly (number | null)[];
  }> [];
  concurrencyCases: readonly Readonly<{
    caseId: string;
    schedule: string;
    commandVectorIds: readonly string[];
    expectedOutcomes: readonly string[];
    expectedLedgerStates: readonly string[];
    expectedResourceRevisions: readonly number[];
    expectedReceiptHexes: readonly (string | null)[];
    expectedErrorCodes: readonly (string | null)[];
    expectedCalls: Readonly<{
      callerA: FixtureCallCounts;
      callerB: FixtureCallCounts;
      total: FixtureCallCounts;
    }>;
  }>[];
  invalidCases: readonly Readonly<{
    caseId: string;
    expectedCode: string;
  }>[];
};

const CLOSED_FIXTURE_KEYS = Object.freeze({
  root: [
    "schemaVersion", "fixtureId", "phaseCodecs", "commandVectors", "storedRecordVectors", "ledgerCases",
    "resourceCasCases", "crashCases", "concurrencyCases", "invalidCases",
  ],
  phaseCodecs: [
    "caseId", "commandKind", "codecId", "codecVersion", "maxIntentBytes", "maxReceiptBytes",
    "intentPrefixHex", "receiptPrefixHex", "ledgerPrefixHex",
  ],
  commandVectors: ["caseId", "baseCaseId", "commandKind", "input", "expected"],
  commandExpected: [
    "targetHex", "typedPayloadFingerprint", "changedFieldsDigest", "commandFingerprint", "ledgerId", "resourcePhaseKey",
  ],
  storedRecordVectors: [
    "caseId", "recordType", "kind", "registrationVersion", "expectedRef", "nestedCodecId", "nestedCodecVersion", "outerBytesHex", "nestedBytesHex",
  ],
  ledgerCases: [
    "caseId", "commandVectorIds", "phaseCodecCaseId", "initialResource", "prepareOutcome", "applyOutcome",
    "expectedLedgerStates", "expectedHeaderJsonHexes", "expectedPhaseJsonHexes", "expectedIntentHexes",
    "expectedReceiptHexes", "expectedErrorJsonHexes", "expectedLedgerHexes", "expectedLedgerStoreInputFingerprints",
    "expectedTerminalKinds", "expectedResourceRevisions", "expectedErrorCodes", "expectedCalls",
  ],
  resourceCasCases: [
    "caseId", "commandVectorId", "phaseCodecCaseId", "thrownRuntimeCode", "thrownCurrentRevision", "expectedAdminCode",
    "expectedAdminContext", "expectedLedgerState", "expectedHeaderJsonHex", "expectedErrorJsonHex", "expectedLedgerHex",
    "expectedLedgerStoreInputFingerprint", "expectedCalls",
  ],
  crashCases: [
    "caseId", "commandVectorId", "faultPoint", "firstAttempt", "retryAttempt", "expectedLedgerStates",
    "expectedReceiptHex", "expectedTerminalKind", "expectedResourceRevisions", "expectedCalls",
  ],
  concurrencyCases: [
    "caseId", "schedule", "commandVectorIds", "expectedOutcomes", "expectedLedgerStates", "expectedResourceRevisions",
    "expectedReceiptHexes", "expectedErrorCodes", "expectedCalls",
  ],
  invalidCases: [
    "caseId", "target", "mutation", "expectedCode", "expectedLedgerState", "expectedCalls", "expectedProbeCalls", "privateMarker",
  ],
});

function asFixtureObject(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null ||
    (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    throw new Error(`${label}: expected plain object`);
  }
  return value as Record<string, unknown>;
}

function assertClosedFixtureKeys(value: unknown, expected: readonly string[], label: string): Record<string, unknown> {
  const object = asFixtureObject(value, label);
  const actual = Object.keys(object).sort();
  const expectedSorted = [...expected].sort();
  if (actual.length !== expectedSorted.length || actual.some((key, index) => key !== expectedSorted[index])) {
    throw new Error(`${label}: unexpected or missing key`);
  }
  return object;
}

function assertFixtureCaseIds(rows: readonly unknown[], expectedIds: readonly string[], label: string): void {
  const actualIds = rows.map((row) => {
    const caseId = asFixtureObject(row, label).caseId;
    if (typeof caseId !== "string") throw new Error(`${label}: missing caseId`);
    return caseId;
  });
  if (actualIds.length !== expectedIds.length || actualIds.some((id, index) => id !== expectedIds[index])) {
    throw new Error(`${label}: case IDs do not match the closed fixture schema`);
  }
}

function assertClosedFixtureModel(): void {
  if (!FIXTURE_RAW.endsWith("\n") || FIXTURE_RAW.includes("\r")) {
    throw new Error("fixture is not canonical LF text");
  }
  const fixture = assertClosedFixtureKeys(FIXTURE, CLOSED_FIXTURE_KEYS.root, "fixture");
  const rows = (section: keyof Omit<typeof CLOSED_FIXTURE_KEYS, "root">): readonly unknown[] => {
    const value = fixture[section];
    if (!Array.isArray(value)) throw new Error(`fixture.${section}: expected array`);
    return value;
  };
  for (const row of rows("phaseCodecs")) assertClosedFixtureKeys(row, CLOSED_FIXTURE_KEYS.phaseCodecs, "phaseCodec");
  for (const row of rows("commandVectors")) {
    const command = assertClosedFixtureKeys(row, CLOSED_FIXTURE_KEYS.commandVectors, "commandVector");
    assertClosedFixtureKeys(command.expected, CLOSED_FIXTURE_KEYS.commandExpected, "commandVector.expected");
  }
  for (const section of [
    "storedRecordVectors", "ledgerCases", "resourceCasCases", "crashCases", "concurrencyCases", "invalidCases",
  ] as const) {
    for (const row of rows(section)) assertClosedFixtureKeys(row, CLOSED_FIXTURE_KEYS[section], section);
  }
  assertFixtureCaseIds(rows("phaseCodecs"), ["PHASE-01-create", "PHASE-02-update"], "phaseCodecs");
  assertFixtureCaseIds(rows("commandVectors"), [
    "CMD-01-create-base", "CMD-02-update-base", "CMD-03-delete-base", "CMD-04-owner", "CMD-05-resource-kind",
    "CMD-06-target-id", "CMD-07-target-revision", "CMD-08-payload", "CMD-09-policy", "CMD-10-capability",
    "CMD-11-idempotency-key", "CMD-12-changed-fields",
  ], "commandVectors");
  assertFixtureCaseIds(rows("storedRecordVectors"), ["REC-01-live", "REC-02-tombstone"], "storedRecordVectors");
  assertFixtureCaseIds(rows("ledgerCases"), [
    "LED-01-create-commit", "LED-02-update-commit", "LED-03-delete-commit", "LED-04-create-reject",
    "LED-05-update-reject", "LED-06-delete-reject", "LED-07-a-b-a",
  ], "ledgerCases");
  assertFixtureCaseIds(rows("resourceCasCases"), ["CAS-01-create-resource-conflict", "CAS-02-update-resource-conflict"], "resourceCasCases");
  assertFixtureCaseIds(rows("crashCases"), [
    "CRASH-01-after-prepare", "CRASH-02-after-resource-commit", "CRASH-03-after-finalize",
  ], "crashCases");
  assertFixtureCaseIds(rows("concurrencyCases"), ["CONC-01-same-ledger-key", "CONC-02-different-update-keys"], "concurrencyCases");
  assertFixtureCaseIds(rows("invalidCases"), [
    "INV-01-input-extra", "INV-02-input-accessor", "INV-03-input-hostile-proxy", "INV-04-public-authority-override",
    "INV-05-forged-admin-error", "INV-06-admin-error-accessor", "INV-07-admin-error-hostile-proxy",
    "INV-08-runtime-error-hostile-proxy", "INV-09-malformed-clock-return", "INV-10-malformed-store-success",
    "INV-11-revision-max", "INV-12-ledger-get-revision-conflict", "INV-13-resource-get-revision-conflict",
    "INV-14-clock-revision-conflict", "INV-15-resource-conflict-invalid-current",
  ], "invalidCases");
}

function assertNoPlaceholderLiterals(): void {
  const bad: string[] = [];
  const walk = (value: unknown, path: string): void => {
    if (typeof value === "string") {
      if (value === "placeholder" || value === "00") {
        bad.push(`${path}=${value}`);
      }
    } else if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, `${path}[${index}]`));
    } else if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        walk(child, `${path}.${key}`);
      }
    }
  };
  walk(FIXTURE, "$");
  expect(bad).toEqual([]);
}

// ---------------------------------------------------------------------------
// Test-owned independent oracle (Node createHash only — never production sha256)
// ---------------------------------------------------------------------------

const encoder = new TextEncoder();
const utf8 = (s: string) => encoder.encode(s);
const nodeSha = (b: Uint8Array | string): AdminMutationDigest =>
  `sha256:${createHash("sha256").update(b).digest("hex")}` as AdminMutationDigest;
const nodeHex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const frame = (b: Uint8Array) => {
  const out = new Uint8Array(4 + b.byteLength);
  const length = b.byteLength;
  out[0] = (length >>> 24) & 0xff;
  out[1] = (length >>> 16) & 0xff;
  out[2] = (length >>> 8) & 0xff;
  out[3] = length & 0xff;
  out.set(b, 4);
  return out;
};
const cat = (...parts: Uint8Array[]) => {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
};

function oracleOwnerJson(owner: OwnerScope): string {
  return `{"appId":${JSON.stringify(owner.appId)},"ownerSubjectId":${JSON.stringify(owner.ownerSubjectId)}}`;
}
function oracleOwnerDigest(owner: OwnerScope): AdminMutationDigest {
  return nodeSha(utf8(`prologue-owner-namespace-v1\0${oracleOwnerJson(owner)}`));
}
function oracleExactRefBytes(kind: string, id: string, revision: number): Uint8Array {
  return utf8(
    `prologue-exact-ref-v1\0{"kind":${JSON.stringify(kind)},"id":${JSON.stringify(id)},"revision":${revision}}`,
  );
}
function oracleCreateTarget(kind: string, id: string): Uint8Array {
  return utf8(
    `prologue-admin-create-target-v1\0{"kind":${JSON.stringify(kind)},"id":${JSON.stringify(id)},"revision":0}`,
  );
}
function oracleDefFingerprint(kind: string, label: string): AdminMutationDigest {
  const canonical = utf8(JSON.stringify({ label }));
  return nodeSha(cat(
    utf8("prologue-admin-definition-v1\0"),
    frame(utf8(kind)),
    frame(utf8("1")),
    frame(canonical),
  ));
}
function oracleCommandFingerprint(input: {
  owner: OwnerScope;
  commandKind: string;
  targetBytes: Uint8Array;
  typedPayloadFingerprint: string;
  expectedRevision: number;
  deletePolicy: string;
  capabilityToken: string;
  idempotencyKey: string;
  changedFieldsDigest: string;
}): AdminMutationDigest {
  return nodeSha(cat(
    utf8("prologue-admin-command-v1\0"),
    frame(utf8(oracleOwnerJson(input.owner))),
    frame(utf8(input.commandKind)),
    frame(input.targetBytes),
    frame(utf8(input.typedPayloadFingerprint)),
    frame(utf8(String(input.expectedRevision))),
    frame(utf8(input.deletePolicy)),
    frame(utf8(input.capabilityToken)),
    frame(utf8(input.idempotencyKey)),
    frame(utf8(input.changedFieldsDigest)),
  ));
}
function oracleLedgerId(owner: OwnerScope, commandKind: string, key: string): AdminMutationDigest {
  return nodeSha(utf8(
    "prologue-admin-mutation-key-v1\0" +
      `{"appId":${JSON.stringify(owner.appId)},"ownerSubjectId":${JSON.stringify(owner.ownerSubjectId)},"commandKind":${JSON.stringify(commandKind)},"idempotencyKey":${JSON.stringify(key)}}`,
  ));
}
function oraclePhaseKey(ledgerId: string, commandFingerprint: string): AdminMutationDigest {
  return nodeSha(utf8(`prologue-admin-resource-phase-v1\0${ledgerId}\0${commandFingerprint}`));
}

// ---------------------------------------------------------------------------
// Production harness
// ---------------------------------------------------------------------------

const OWNER: OwnerScope = Object.freeze({
  appId: "app.fixture",
  ownerSubjectId: "owner-subject-1",
});
const KIND = "synthetic-admin-resource" as const;
const CURSOR_EPOCH =
  "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" as const;
const CHANGED =
  "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as AdminMutationDigest;

const executedCases = new Set<string>();
function mark(caseId: string): void {
  executedCases.add(caseId);
}

type DefValue = Readonly<{ label: string }>;

function makeDefinitionCodec(kind: string): AdminSnapshotCodec<string, DefValue> {
  return Object.freeze({
    kind,
    schemaVersion: "1",
    maxCanonicalBytes: 4096,
    parse: (input: unknown): DefValue => {
      if (typeof input !== "object" || input === null) throw new Error("bad");
      const label = (input as { label?: unknown }).label;
      if (typeof label !== "string") throw new Error("bad");
      return Object.freeze({ label });
    },
    canonicalBytes: (value: Readonly<DefValue>): Uint8Array =>
      encoder.encode(JSON.stringify({ label: value.label })),
  });
}

function makeSnapshotStoreCodec(
  kind: string,
): CanonicalStoreCodec<AdminSnapshot<string, DefValue>> {
  return Object.freeze({
    codecId: "synthetic-snapshot",
    codecVersion: 1,
    encode(value: Readonly<AdminSnapshot<string, DefValue>>): Uint8Array {
      // Fixed key order must match fixture generator nestedSnapshotBytes.
      return encoder.encode(JSON.stringify({
        ref: value.ref,
        owner: value.owner,
        state: value.state,
        fingerprint: value.fingerprint,
        value: value.value,
        createdAtMs: value.createdAtMs,
        updatedAtMs: value.updatedAtMs,
      }));
    },
    decode(bytes: Uint8Array): Readonly<AdminSnapshot<string, DefValue>> {
      const parsed = JSON.parse(new TextDecoder().decode(bytes)) as AdminSnapshot<string, DefValue>;
      return Object.freeze({
        ref: Object.freeze({ ...parsed.ref }),
        owner: Object.freeze({ ...parsed.owner }),
        state: parsed.state,
        fingerprint: parsed.fingerprint,
        value: Object.freeze({ ...parsed.value }),
        createdAtMs: parsed.createdAtMs,
        updatedAtMs: parsed.updatedAtMs,
      });
    },
  });
}

function makeTombstoneCodec() {
  return Object.freeze({
    codecId: "synthetic-tombstone",
    codecVersion: 1 as const,
    encode(value: Readonly<AdminTombstone<string>>): Uint8Array {
      return encoder.encode(JSON.stringify(value));
    },
    decode(bytes: Uint8Array): Readonly<AdminTombstone<string>> {
      return Object.freeze(JSON.parse(new TextDecoder().decode(bytes)) as AdminTombstone<string>);
    },
  });
}

function makeDefinition(label: string, kind: string = KIND): CanonicalAdminDefinition<string, DefValue> {
  return canonicalizeAdminDefinition({ label }, makeDefinitionCodec(kind));
}

function makeClock(reading: ClockReading = CREATE_CLOCK): ClockPort {
  return Object.freeze({ now: () => reading });
}

function makeStore() {
  return createAtomicStoreKernel({ cursorEpoch: CURSOR_EPOCH });
}

type CommitSpy = {
  ledgerPrepare: number;
  ledgerFinalize: number;
  resourceCommit: number;
  ledgerGet: number;
  resourceGet: number;
  commits: CapturedCommit[];
  successfulCommits: CapturedCommit[];
};

type CapturedCommit = {
  readonly kind: string;
  readonly expectedRevision: number;
  readonly id: string;
  readonly inputFingerprint: string;
  readonly valueHex: string | null;
};

function wrapStore(
  base: ReturnType<typeof makeStore>,
  options?: {
    onBeforeCommit?: (input: CapturedCommit, spy: CommitSpy) => void | Promise<void>;
    onAfterCommit?: (input: CapturedCommit, spy: CommitSpy) => void | Promise<void>;
    onBeforeGet?: (input: { kind: string }, spy: CommitSpy) => void;
  },
) {
  const spy: CommitSpy = {
    ledgerPrepare: 0,
    ledgerFinalize: 0,
    resourceCommit: 0,
    ledgerGet: 0,
    resourceGet: 0,
    commits: [],
    successfulCommits: [],
  };
  return {
    spy,
    store: {
      get: async (input: Parameters<typeof base.get>[0]) => {
        options?.onBeforeGet?.(input, spy);
        if (input.kind === "admin-mutation-receipt") spy.ledgerGet += 1;
        if (input.kind === KIND) spy.resourceGet += 1;
        return base.get(input);
      },
      list: base.list.bind(base),
      commit: async (input: Parameters<typeof base.commit>[0]) => {
        const view: CapturedCommit = {
          kind: input.kind,
          expectedRevision: input.expectedRevision,
          id: input.id,
          inputFingerprint: input.inputFingerprint,
          valueHex: input.value === null ? null : nodeHex(input.codec.encode(input.value)),
        };
        spy.commits.push(view);
        await options?.onBeforeCommit?.(view, spy);
        if (input.kind === "admin-mutation-receipt" && input.expectedRevision === 0) {
          spy.ledgerPrepare += 1;
        } else if (input.kind === "admin-mutation-receipt" && input.expectedRevision === 1) {
          spy.ledgerFinalize += 1;
        } else if (input.kind === KIND) {
          spy.resourceCommit += 1;
        }
        const receipt = await base.commit(input);
        spy.successfulCommits.push(view);
        await options?.onAfterCommit?.(view, spy);
        return receipt;
      },
    },
  };
}

function observedCallCounts(
  spy: CommitSpy,
  input: Readonly<{
    clockNow: number;
    prepare: number;
    resourceCommit?: number;
    apply?: number;
  }>,
): FixtureCallCounts {
  const resourceCommit = input.resourceCommit ?? spy.resourceCommit;
  return Object.freeze({
    ledgerGet: spy.ledgerGet,
    ledgerCommit: spy.ledgerPrepare + spy.ledgerFinalize,
    resourceGet: spy.resourceGet,
    resourceCommit,
    clockNow: input.clockNow,
    prepare: input.prepare,
    apply: input.apply ?? resourceCommit,
  });
}

function sumCallCounts(left: FixtureCallCounts, right: FixtureCallCounts): FixtureCallCounts {
  return Object.freeze({
    ledgerGet: left.ledgerGet + right.ledgerGet,
    ledgerCommit: left.ledgerCommit + right.ledgerCommit,
    resourceGet: left.resourceGet + right.resourceGet,
    resourceCommit: left.resourceCommit + right.resourceCommit,
    clockNow: left.clockNow + right.clockNow,
    prepare: left.prepare + right.prepare,
    apply: left.apply + right.apply,
  });
}

function makeService(options?: {
  store?: ReturnType<typeof wrapStore>["store"] | ReturnType<typeof makeStore>;
  clock?: ClockPort;
  stateProjection?: AdminMutationStateProjection<DefValue>;
}) {
  const store = options?.store ?? makeStore();
  const clock = options?.clock ?? makeClock();
  const storedRecordCodec = createAdminStoredRecordCodec({
    kind: KIND,
    registrationVersion: 1,
    snapshotCodec: makeSnapshotStoreCodec(KIND),
    tombstoneCodec: makeTombstoneCodec(),
  });
  const ledger = createAdminMutationLedger({ owner: OWNER, store: store as never });
  const service = createAdminMutationService({
    owner: OWNER,
    resourceKind: KIND,
    deletePolicy: "preserve_frozen_snapshot" as DeletePolicy,
    ledger,
    store: store as never,
    clock,
    storedRecordCodec,
    ...(options?.stateProjection !== undefined
      ? { stateProjection: options.stateProjection }
      : {}),
  });
  return { store, clock, ledger, service, storedRecordCodec };
}

function makePhaseProjection(
  projectState: (definition: Readonly<DefValue>) => "active" | "disabled",
): Readonly<{
  projection: AdminMutationStateProjection<DefValue>;
  calls: number;
  definitions: DefValue[];
}> {
  const state = { calls: 0, definitions: [] as DefValue[] };
  const projection: AdminMutationStateProjection<DefValue> = Object.freeze({
    projectState: (definition: Readonly<DefValue>) => {
      state.calls += 1;
      state.definitions.push(Object.freeze({ label: definition.label }));
      return projectState(definition);
    },
  });
  return Object.defineProperties(state, {
    projection: { enumerable: true, value: projection },
  }) as Readonly<{
    projection: AdminMutationStateProjection<DefValue>;
    calls: number;
    definitions: DefValue[];
  }>;
}

function cmdById(caseId: string) {
  const row = FIXTURE.commandVectors.find((entry) => entry.caseId === caseId);
  if (!row) throw new Error(`missing ${caseId}`);
  return row;
}

function bytesFromHex(hex: string): Uint8Array {
  if (!/^(?:[0-9a-f]{2})+$/.test(hex)) throw new Error("fixture hex must be lowercase and byte-aligned");
  const out = new Uint8Array(hex.length / 2);
  for (let index = 0; index < out.byteLength; index += 1) {
    out[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return out;
}

const fixtureDecoder = new TextDecoder("utf-8", { fatal: true });

function startsWithBytes(source: Uint8Array, prefix: Uint8Array): boolean {
  return source.byteLength >= prefix.byteLength && prefix.every((byte, index) => source[index] === byte);
}

function readFixtureFrame(
  source: Uint8Array,
  offset: number,
): Readonly<{ bytes: Uint8Array; next: number }> {
  if (offset + 4 > source.byteLength) throw new Error("fixture durable frame is truncated");
  const length = (((source[offset] ?? 0) << 24) | ((source[offset + 1] ?? 0) << 16) |
    ((source[offset + 2] ?? 0) << 8) | (source[offset + 3] ?? 0)) >>> 0;
  const start = offset + 4;
  const end = start + length;
  if (end > source.byteLength) throw new Error("fixture durable frame length is invalid");
  return Object.freeze({ bytes: source.slice(start, end), next: end });
}

function readFixtureJson(bytes: Uint8Array, label: string): Record<string, unknown> {
  try {
    return asFixtureObject(JSON.parse(fixtureDecoder.decode(bytes)), label);
  } catch {
    throw new Error(`${label}: invalid fixture JSON`);
  }
}

type FixtureIntent = Readonly<{
  clock: ClockReading;
  storedRecordBytesHex: string;
  resourceCommitInputFingerprint: string;
}>;

function readFixtureIntent(intentHex: string): FixtureIntent {
  const source = bytesFromHex(intentHex);
  const phase = FIXTURE.phaseCodecs.find((entry) => startsWithBytes(source, bytesFromHex(entry.intentPrefixHex)));
  if (!phase) throw new Error("fixture intent has an unknown prefix");
  const prefix = bytesFromHex(phase.intentPrefixHex);
  let offset = prefix.byteLength;
  const jsonFrame = readFixtureFrame(source, offset);
  offset = jsonFrame.next;
  const recordFrame = readFixtureFrame(source, offset);
  offset = recordFrame.next;
  if (offset !== source.byteLength) throw new Error("fixture intent has trailing bytes");
  const intent = readFixtureJson(jsonFrame.bytes, "fixture durable intent");
  assertClosedFixtureKeys(intent, [
    "schemaVersion", "commandKind", "resourceKind", "resourceId", "expectedRevision", "targetRevision", "clock",
    "storedRecordCodecId", "storedRecordCodecVersion", "storedRecordDigest", "resourcePhaseKey", "resourceCommitInputFingerprint",
  ], "fixture durable intent");
  const clock = asFixtureObject(intent.clock, "fixture durable intent clock");
  assertClosedFixtureKeys(clock, ["wallTimeMs", "monotonicMs", "clockFingerprint"], "fixture durable intent clock");
  if (typeof clock.wallTimeMs !== "number" || typeof clock.monotonicMs !== "number" ||
    typeof clock.clockFingerprint !== "string" || typeof intent.resourceCommitInputFingerprint !== "string") {
    throw new Error("fixture durable intent has invalid fields");
  }
  return Object.freeze({
    clock: Object.freeze({
      wallTimeMs: clock.wallTimeMs,
      monotonicMs: clock.monotonicMs,
      clockFingerprint: clock.clockFingerprint,
    }),
    storedRecordBytesHex: nodeHex(recordFrame.bytes),
    resourceCommitInputFingerprint: intent.resourceCommitInputFingerprint,
  });
}

type FixtureCreateUpdateIntentValue = Readonly<{
  commandKind: "create" | "update";
  resourceKind: string;
  resourceId: string;
  expectedRevision: number;
  targetRevision: number;
  clock: ClockReading;
  storedRecordCodecId: string;
  storedRecordCodecVersion: number;
  storedRecordDigest: AdminMutationDigest;
  resourcePhaseKey: AdminMutationDigest;
  resourceCommitInputFingerprint: AdminMutationDigest;
  storedRecordBytes: Uint8Array;
}>;

function readFixtureCreateUpdateIntentValue(intentHex: string): FixtureCreateUpdateIntentValue {
  const source = bytesFromHex(intentHex);
  const phase = FIXTURE.phaseCodecs.find((entry) => startsWithBytes(source, bytesFromHex(entry.intentPrefixHex)));
  if (!phase) throw new Error("fixture intent has an unknown prefix");
  let offset = bytesFromHex(phase.intentPrefixHex).byteLength;
  const jsonFrame = readFixtureFrame(source, offset);
  offset = jsonFrame.next;
  const recordFrame = readFixtureFrame(source, offset);
  if (recordFrame.next !== source.byteLength) throw new Error("fixture intent has trailing bytes");
  const intent = readFixtureJson(jsonFrame.bytes, "fixture durable intent value");
  const clock = asFixtureObject(intent.clock, "fixture durable intent value clock");
  if ((intent.commandKind !== "create" && intent.commandKind !== "update") ||
    typeof intent.resourceKind !== "string" || typeof intent.resourceId !== "string" ||
    typeof intent.expectedRevision !== "number" || typeof intent.targetRevision !== "number" ||
    typeof intent.storedRecordCodecId !== "string" || typeof intent.storedRecordCodecVersion !== "number" ||
    typeof intent.storedRecordDigest !== "string" || typeof intent.resourcePhaseKey !== "string" ||
    typeof intent.resourceCommitInputFingerprint !== "string" || typeof clock.wallTimeMs !== "number" ||
    typeof clock.monotonicMs !== "number" || typeof clock.clockFingerprint !== "string") {
    throw new Error("fixture durable intent value has invalid fields");
  }
  return Object.freeze({
    commandKind: intent.commandKind,
    resourceKind: intent.resourceKind,
    resourceId: intent.resourceId,
    expectedRevision: intent.expectedRevision,
    targetRevision: intent.targetRevision,
    clock: Object.freeze({
      wallTimeMs: clock.wallTimeMs,
      monotonicMs: clock.monotonicMs,
      clockFingerprint: clock.clockFingerprint,
    }),
    storedRecordCodecId: intent.storedRecordCodecId,
    storedRecordCodecVersion: intent.storedRecordCodecVersion,
    storedRecordDigest: intent.storedRecordDigest as AdminMutationDigest,
    resourcePhaseKey: intent.resourcePhaseKey as AdminMutationDigest,
    resourceCommitInputFingerprint: intent.resourceCommitInputFingerprint as AdminMutationDigest,
    storedRecordBytes: recordFrame.bytes.slice(),
  });
}

type FixtureLedgerHeader = Readonly<{
  commandKind: "create" | "update" | "delete";
  resourceKind: string;
  resourceId: string;
  expectedRevision: number;
  idempotencyKey: string;
  typedPayloadFingerprint: string;
  changedFieldsDigest: string;
}>;

function readFixtureLedgerHeader(ledgerHex: string): FixtureLedgerHeader {
  const source = bytesFromHex(ledgerHex);
  const prefix = bytesFromHex(FIXTURE.phaseCodecs[0]!.ledgerPrefixHex);
  if (!startsWithBytes(source, prefix)) throw new Error("fixture ledger has an unknown prefix");
  const header = readFixtureJson(readFixtureFrame(source, prefix.byteLength).bytes, "fixture ledger header");
  assertClosedFixtureKeys(header, [
    "schemaVersion", "state", "ledgerRevision", "appId", "ownerSubjectId", "ledgerId", "commandKind", "idempotencyKey",
    "commandFingerprint", "resourceKind", "resourceId", "expectedRevision", "typedPayloadFingerprint", "deletePolicy",
    "capabilityToken", "changedFieldsDigest", "resourcePhaseKey",
  ], "fixture ledger header");
  if ((header.commandKind !== "create" && header.commandKind !== "update" && header.commandKind !== "delete") ||
    typeof header.resourceKind !== "string" || typeof header.resourceId !== "string" ||
    typeof header.expectedRevision !== "number" || typeof header.idempotencyKey !== "string" ||
    typeof header.typedPayloadFingerprint !== "string" || typeof header.changedFieldsDigest !== "string") {
    throw new Error("fixture ledger header has invalid fields");
  }
  return Object.freeze({
    commandKind: header.commandKind,
    resourceKind: header.resourceKind,
    resourceId: header.resourceId,
    expectedRevision: header.expectedRevision,
    idempotencyKey: header.idempotencyKey,
    typedPayloadFingerprint: header.typedPayloadFingerprint,
    changedFieldsDigest: header.changedFieldsDigest,
  });
}

function readFixtureLedgerReceiptHex(ledgerHex: string): string | null {
  const source = bytesFromHex(ledgerHex);
  const prefix = bytesFromHex(FIXTURE.phaseCodecs[0]!.ledgerPrefixHex);
  if (!startsWithBytes(source, prefix)) throw new Error("fixture ledger has an unknown prefix");
  let offset = prefix.byteLength;
  const headerFrame = readFixtureFrame(source, offset);
  offset = headerFrame.next;
  const phaseOrError = readFixtureFrame(source, offset);
  offset = phaseOrError.next;
  const header = readFixtureJson(headerFrame.bytes, "fixture ledger header");
  if (header.state === "rejected") {
    if (offset !== source.byteLength) throw new Error("fixture rejected ledger has trailing bytes");
    return null;
  }
  const intentFrame = readFixtureFrame(source, offset);
  offset = intentFrame.next;
  if (header.state === "prepared") {
    if (offset !== source.byteLength) throw new Error("fixture prepared ledger has trailing bytes");
    return null;
  }
  const receiptFrame = readFixtureFrame(source, offset);
  offset = receiptFrame.next;
  if (offset !== source.byteLength) throw new Error("fixture committed ledger has trailing bytes");
  return nodeHex(receiptFrame.bytes);
}

function readFixtureLedgerState(ledgerHex: string): string {
  const source = bytesFromHex(ledgerHex);
  const prefix = bytesFromHex(FIXTURE.phaseCodecs[0]!.ledgerPrefixHex);
  if (!startsWithBytes(source, prefix)) throw new Error("fixture ledger has an unknown prefix");
  const header = readFixtureJson(readFixtureFrame(source, prefix.byteLength).bytes, "fixture ledger header");
  if (typeof header.state !== "string" || typeof header.ledgerRevision !== "number") {
    throw new Error("fixture ledger header has invalid state");
  }
  return `${header.state}-r${header.ledgerRevision}`;
}

function readRejectedLedgerJsonHexes(ledgerHex: string): Readonly<{
  headerHex: string;
  errorHex: string;
}> {
  const source = bytesFromHex(ledgerHex);
  const prefix = bytesFromHex(FIXTURE.phaseCodecs[0]!.ledgerPrefixHex);
  if (!startsWithBytes(source, prefix)) throw new Error("fixture ledger has an unknown prefix");
  const headerFrame = readFixtureFrame(source, prefix.byteLength);
  const errorFrame = readFixtureFrame(source, headerFrame.next);
  if (errorFrame.next !== source.byteLength) throw new Error("rejected ledger has trailing frames");
  const header = readFixtureJson(headerFrame.bytes, "fixture rejected ledger header");
  if (header.state !== "rejected") throw new Error("fixture ledger is not rejected");
  return Object.freeze({
    headerHex: nodeHex(headerFrame.bytes),
    errorHex: nodeHex(errorFrame.bytes),
  });
}

const CREATE_LEDGER = FIXTURE.ledgerCases.find((row) => row.caseId === "LED-01-create-commit");
const UPDATE_LEDGER = FIXTURE.ledgerCases.find((row) => row.caseId === "LED-02-update-commit");
if (!CREATE_LEDGER?.expectedIntentHexes[0] || !UPDATE_LEDGER?.expectedIntentHexes[0]) {
  throw new Error("fixture is missing durable create/update intents");
}
const CREATE_INTENT = readFixtureIntent(CREATE_LEDGER.expectedIntentHexes[0]);
const UPDATE_INTENT = readFixtureIntent(UPDATE_LEDGER.expectedIntentHexes[0]);
const CREATE_CLOCK: ClockReading = CREATE_INTENT.clock;
const UPDATE_CLOCK: ClockReading = UPDATE_INTENT.clock;

// ---------------------------------------------------------------------------
// 17 cases
// ---------------------------------------------------------------------------

describe("WO-ITEM-06-002 mutation ledger service", () => {
  it("CASE-01 create: durable create matches fixture intent/receipt/ledger literals", async () => {
    mark("CASE-01");
    assertClosedFixtureModel();
    assertNoPlaceholderLiterals();
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-06-001");

    const led = CREATE_LEDGER!;
    const preparedLedgerHex = led.expectedLedgerHexes[0]!;
    const committedLedgerHex = led.expectedLedgerHexes[1]!;
    const expectedReceiptHex = led.expectedReceiptHexes[1]!;
    const base = makeStore();
    const wrapped = wrapStore(base);
    const { service } = makeService({ store: wrapped.store, clock: makeClock(CREATE_CLOCK) });
    const definition = makeDefinition("definition-a");
    // Independent oracle: definition fingerprint matches fixture CMD-01 typed payload.
    expect(oracleDefFingerprint(KIND, "definition-a")).toBe(
      cmdById("CMD-01-create-base").expected.typedPayloadFingerprint,
    );
    expect(definition.definitionFingerprint).toBe(
      cmdById("CMD-01-create-base").expected.typedPayloadFingerprint,
    );

    const receipt = await service.create({
      resourceId: "resource-1",
      definition,
      changedFieldsDigest: CHANGED,
      idempotencyKey: "key-create-1",
    });
    expect(receipt.ref.revision).toBe(1);
    expect(receipt.receiptRef.revision).toBe(2);
    expect(receipt.receiptRef.id).toBe(cmdById("CMD-01-create-base").expected.ledgerId);
    expect(receipt.commandFingerprint).toBe(
      cmdById("CMD-01-create-base").expected.commandFingerprint,
    );
    expect(receipt.snapshot.createdAtMs).toBe(CREATE_CLOCK.wallTimeMs);
    expect(receipt.snapshot.updatedAtMs).toBe(CREATE_CLOCK.wallTimeMs);

    // Captures are the test-owned Store's actual commit inputs, compared to closed fixture literals.
    expect(wrapped.spy.commits).toEqual([
      {
        kind: "admin-mutation-receipt",
        expectedRevision: 0,
        id: cmdById("CMD-01-create-base").expected.ledgerId,
        inputFingerprint: led.expectedLedgerStoreInputFingerprints[0],
        valueHex: preparedLedgerHex,
      },
      {
        kind: KIND,
        expectedRevision: 0,
        id: "resource-1",
        inputFingerprint: CREATE_INTENT.resourceCommitInputFingerprint,
        valueHex: CREATE_INTENT.storedRecordBytesHex,
      },
      {
        kind: "admin-mutation-receipt",
        expectedRevision: 1,
        id: cmdById("CMD-01-create-base").expected.ledgerId,
        inputFingerprint: led.expectedLedgerStoreInputFingerprints[1],
        valueHex: committedLedgerHex,
      },
    ]);
    expect(led.prepareOutcome.intentHex).toBe(led.expectedIntentHexes[0]);
    expect(led.applyOutcome.receiptHex).toBe(expectedReceiptHex);
    expect(readFixtureLedgerReceiptHex(committedLedgerHex)).toBe(expectedReceiptHex);

    // Subcase: factory-fixed projection may write create as disabled (not fixture path).
    const phase = makePhaseProjection(() => "disabled");
    let clockCalls = 0;
    const disabledClock: ClockPort = Object.freeze({
      now: () => {
        clockCalls += 1;
        return CREATE_CLOCK;
      },
    });
    const disabledBase = makeStore();
    const disabledWrapped = wrapStore(disabledBase);
    const disabledService = makeService({
      store: disabledWrapped.store,
      clock: disabledClock,
      stateProjection: phase.projection,
    }).service;
    const disabledReceipt = await disabledService.create({
      resourceId: "resource-disabled-1",
      definition: makeDefinition("definition-a"),
      changedFieldsDigest: CHANGED,
      idempotencyKey: "key-create-disabled-1",
    });
    expect(disabledReceipt.snapshot.state).toBe("disabled");
    expect(phase.calls).toBe(1);
    expect(clockCalls).toBe(1);
    const stored = await disabledBase.get({
      owner: OWNER,
      kind: KIND,
      id: "resource-disabled-1",
      codec: createAdminStoredRecordCodec({
        kind: KIND,
        registrationVersion: 1,
        snapshotCodec: makeSnapshotStoreCodec(KIND),
        tombstoneCodec: makeTombstoneCodec(),
      }),
    });
    expect(stored?.value.recordType).toBe("live");
    if (stored?.value.recordType === "live") {
      expect(stored.value.snapshot.state).toBe("disabled");
    }
  });

  it("CASE-02 update: resource r2 preserves createdAt; fingerprint literals from fixture", async () => {
    mark("CASE-02");
    const led = UPDATE_LEDGER!;
    const preparedLedgerHex = led.expectedLedgerHexes[0]!;
    const committedLedgerHex = led.expectedLedgerHexes[1]!;
    const base = makeStore();
    const { service, storedRecordCodec } = makeService({
      store: base,
      clock: makeClock(CREATE_CLOCK),
    });
    const defA = makeDefinition("definition-a");
    await service.create({
      resourceId: "resource-1",
      definition: defA,
      changedFieldsDigest: CHANGED,
      idempotencyKey: "key-create-1",
    });
    const wrapped = wrapStore(base);
    const service2 = createAdminMutationService({
      owner: OWNER,
      resourceKind: KIND,
      deletePolicy: "preserve_frozen_snapshot",
      ledger: createAdminMutationLedger({ owner: OWNER, store: wrapped.store as never }),
      store: wrapped.store as never,
      clock: makeClock(UPDATE_CLOCK),
      storedRecordCodec,
    });
    const defB = makeDefinition("definition-b");
    const cmd02 = cmdById("CMD-02-update-base");
    const receipt = await service2.update({
      ref: { kind: KIND, id: "resource-1", revision: 1 },
      expectedRevision: 1,
      typedPayloadFingerprint: cmd02.expected.typedPayloadFingerprint as AdminMutationDigest,
      changedFieldsDigest: cmd02.expected.changedFieldsDigest as AdminMutationDigest,
      idempotencyKey: "key-update-1",
      prepareNextDefinition: async () => ({ outcome: "ready", definition: defB }),
    });
    expect(receipt.ref.revision).toBe(2);
    expect(receipt.snapshot.createdAtMs).toBe(CREATE_CLOCK.wallTimeMs);
    expect(receipt.snapshot.updatedAtMs).toBe(UPDATE_CLOCK.wallTimeMs);
    expect(receipt.commandFingerprint).toBe(cmd02.expected.commandFingerprint);
    expect(wrapped.spy.commits).toEqual([
      {
        kind: "admin-mutation-receipt",
        expectedRevision: 0,
        id: cmd02.expected.ledgerId,
        inputFingerprint: led.expectedLedgerStoreInputFingerprints[0],
        valueHex: preparedLedgerHex,
      },
      {
        kind: KIND,
        expectedRevision: 1,
        id: "resource-1",
        inputFingerprint: UPDATE_INTENT.resourceCommitInputFingerprint,
        valueHex: UPDATE_INTENT.storedRecordBytesHex,
      },
      {
        kind: "admin-mutation-receipt",
        expectedRevision: 1,
        id: cmd02.expected.ledgerId,
        inputFingerprint: led.expectedLedgerStoreInputFingerprints[1],
        valueHex: committedLedgerHex,
      },
    ]);
    expect(led.prepareOutcome.intentHex).toBe(led.expectedIntentHexes[0]);
    expect(readFixtureLedgerReceiptHex(committedLedgerHex)).toBe(led.expectedReceiptHexes[1]);

    // Subcase: same typed service proves disabled → active → disabled via next-definition projection.
    const phase = makePhaseProjection((definition) => {
      if (definition.label.endsWith("-disabled")) return "disabled";
      return "active";
    });
    const cycleBase = makeStore();
    const cycleService = makeService({
      store: cycleBase,
      clock: makeClock(CREATE_CLOCK),
      stateProjection: phase.projection,
    }).service;
    const createDisabled = await cycleService.create({
      resourceId: "resource-cycle",
      definition: makeDefinition("phase-disabled"),
      changedFieldsDigest: CHANGED,
      idempotencyKey: "key-cycle-create",
    });
    expect(createDisabled.snapshot.state).toBe("disabled");
    expect(phase.calls).toBe(1);

    const activeDef = makeDefinition("phase-active");
    const toActive = await cycleService.update({
      ref: { kind: KIND, id: "resource-cycle", revision: 1 },
      expectedRevision: 1,
      typedPayloadFingerprint: activeDef.definitionFingerprint,
      changedFieldsDigest: CHANGED,
      idempotencyKey: "key-cycle-to-active",
      prepareNextDefinition: async (current) => {
        expect(current.state).toBe("disabled");
        return { outcome: "ready", definition: activeDef };
      },
    });
    expect(toActive.snapshot.state).toBe("active");
    expect(toActive.ref.revision).toBe(2);
    expect(phase.calls).toBe(2);
    expect(phase.definitions[1]?.label).toBe("phase-active");

    const disabledAgain = makeDefinition("phase-again-disabled");
    const toDisabled = await cycleService.update({
      ref: { kind: KIND, id: "resource-cycle", revision: 2 },
      expectedRevision: 2,
      typedPayloadFingerprint: disabledAgain.definitionFingerprint,
      changedFieldsDigest: CHANGED,
      idempotencyKey: "key-cycle-to-disabled",
      prepareNextDefinition: async (current) => {
        expect(current.state).toBe("active");
        return { outcome: "ready", definition: disabledAgain };
      },
    });
    expect(toDisabled.snapshot.state).toBe("disabled");
    expect(toDisabled.ref.revision).toBe(3);
    expect(phase.calls).toBe(3);
    expect(phase.definitions[2]?.label).toBe("phase-again-disabled");
  });

  it("CASE-03 command vectors: production matches fixture expected; fixture matches independent oracle", async () => {
    mark("CASE-03");
    expect(FIXTURE.commandVectors.map((row) => row.caseId)).toHaveLength(12);

    for (const row of FIXTURE.commandVectors) {
      const expected = row.expected;
      // Fixture integrity via independent oracle (not production).
      if (row.commandKind === "create") {
        const input = row.input as {
          owner: OwnerScope;
          resourceKind: string;
          resourceId: string;
          definitionLabel: string;
          changedFieldsDigest: string;
          deletePolicy: string;
          idempotencyKey: string;
        };
        const typed = oracleDefFingerprint(input.resourceKind, input.definitionLabel);
        const target = oracleCreateTarget(input.resourceKind, input.resourceId);
        const cfp = oracleCommandFingerprint({
          owner: input.owner,
          commandKind: "create",
          targetBytes: target,
          typedPayloadFingerprint: typed,
          expectedRevision: 0,
          deletePolicy: input.deletePolicy,
          capabilityToken: "not-applicable",
          idempotencyKey: input.idempotencyKey,
          changedFieldsDigest: input.changedFieldsDigest,
        });
        const lid = oracleLedgerId(input.owner, "create", input.idempotencyKey);
        expect(expected.targetHex).toBe(nodeHex(target));
        expect(expected.typedPayloadFingerprint).toBe(typed);
        expect(expected.commandFingerprint).toBe(cfp);
        expect(expected.ledgerId).toBe(lid);
        expect(expected.resourcePhaseKey).toBe(oraclePhaseKey(lid, cfp));

        // Production must match fixture literals.
        const def = makeDefinition(input.definitionLabel, input.resourceKind);
        const produced = canonicalizeAdminCreateCommand({
          owner: input.owner,
          resourceKind: input.resourceKind as typeof KIND,
          resourceId: input.resourceId,
          definition: def as CanonicalAdminDefinition<typeof KIND, DefValue>,
          changedFieldsDigest: input.changedFieldsDigest as AdminMutationDigest,
          deletePolicy: input.deletePolicy as DeletePolicy,
          idempotencyKey: input.idempotencyKey,
        });
        expect(produced.commandFingerprint).toBe(expected.commandFingerprint);
        expect(produced.ledgerId).toBe(expected.ledgerId);
        expect(produced.resourcePhaseKey).toBe(expected.resourcePhaseKey);
        expect(produced.typedPayloadFingerprint).toBe(expected.typedPayloadFingerprint);
      } else if (row.commandKind === "update") {
        const input = row.input as {
          owner: OwnerScope;
          resourceKind: string;
          ref: { kind: string; id: string; revision: number };
          expectedRevision: number;
          typedPayloadFingerprint: string;
          changedFieldsDigest: string;
          deletePolicy: string;
          idempotencyKey: string;
        };
        const target = oracleExactRefBytes(
          input.ref.kind,
          input.ref.id,
          input.ref.revision,
        );
        const cfp = oracleCommandFingerprint({
          owner: input.owner,
          commandKind: "update",
          targetBytes: target,
          typedPayloadFingerprint: input.typedPayloadFingerprint,
          expectedRevision: input.expectedRevision,
          deletePolicy: input.deletePolicy,
          capabilityToken: "not-applicable",
          idempotencyKey: input.idempotencyKey,
          changedFieldsDigest: input.changedFieldsDigest,
        });
        const lid = oracleLedgerId(input.owner, "update", input.idempotencyKey);
        expect(expected.targetHex).toBe(nodeHex(target));
        expect(expected.commandFingerprint).toBe(cfp);
        expect(expected.ledgerId).toBe(lid);
        const produced = canonicalizeAdminUpdateCommand({
          owner: input.owner,
          resourceKind: input.resourceKind,
          ref: input.ref,
          expectedRevision: input.expectedRevision,
          typedPayloadFingerprint: input.typedPayloadFingerprint as AdminMutationDigest,
          changedFieldsDigest: input.changedFieldsDigest as AdminMutationDigest,
          deletePolicy: input.deletePolicy as DeletePolicy,
          idempotencyKey: input.idempotencyKey,
        });
        expect(produced.commandFingerprint).toBe(expected.commandFingerprint);
        expect(produced.ledgerId).toBe(expected.ledgerId);
      } else {
        const input = row.input as {
          owner: OwnerScope;
          resourceKind: string;
          ref: { kind: string; id: string; revision: number };
          expectedRevision: number;
          deleteCapability: string;
          deletePolicy: string;
          idempotencyKey: string;
        };
        const target = oracleExactRefBytes(
          input.ref.kind,
          input.ref.id,
          input.ref.revision,
        );
        const typed = nodeSha(cat(
          utf8("prologue-admin-delete-payload-v1\0"),
          frame(target),
          frame(utf8(input.deletePolicy)),
        ));
        const changed = nodeSha(utf8("prologue-admin-delete-changed-fields-v1\0live-to-tombstone"));
        const cfp = oracleCommandFingerprint({
          owner: input.owner,
          commandKind: "delete",
          targetBytes: target,
          typedPayloadFingerprint: typed,
          expectedRevision: input.expectedRevision,
          deletePolicy: input.deletePolicy,
          capabilityToken: input.deleteCapability,
          idempotencyKey: input.idempotencyKey,
          changedFieldsDigest: changed,
        });
        expect(expected.typedPayloadFingerprint).toBe(typed);
        expect(expected.changedFieldsDigest).toBe(changed);
        expect(expected.commandFingerprint).toBe(cfp);
        const produced = canonicalizeAdminDeleteCommand({
          owner: input.owner,
          resourceKind: input.resourceKind,
          ref: input.ref,
          expectedRevision: input.expectedRevision,
          deleteCapability: input.deleteCapability as "enabled" | "disabled",
          deletePolicy: input.deletePolicy as DeletePolicy,
          idempotencyKey: input.idempotencyKey,
        });
        expect(produced.commandFingerprint).toBe(expected.commandFingerprint);
        expect(produced.ledgerId).toBe(expected.ledgerId);
      }
    }
  });

  it("CASE-04 malformed/extra/proxy input → ADMIN_INPUT_INVALID", async () => {
    mark("CASE-04");
    const invalid = FIXTURE.invalidCases.find((row) => row.caseId === "INV-01-input-extra")!;
    expect(invalid.expectedCode).toBe("ADMIN_INPUT_INVALID");
    try {
      canonicalizeAdminCreateCommand({
        owner: OWNER,
        resourceKind: KIND,
        resourceId: "resource-1",
        definition: makeDefinition("definition-a"),
        changedFieldsDigest: CHANGED,
        deletePolicy: "preserve_frozen_snapshot",
        idempotencyKey: "key-create-1",
        extra: true,
      } as never);
      expect.fail("expected invalid");
    } catch (error) {
      expect((error as { code: string }).code).toBe(invalid.expectedCode);
    }

  });

  it("CASE-05 stored-record live/tombstone outer bytes match fixture literals", async () => {
    mark("CASE-05");
    const recLive = FIXTURE.storedRecordVectors.find((row) => row.caseId === "REC-01-live");
    const recTomb = FIXTURE.storedRecordVectors.find((row) => row.caseId === "REC-02-tombstone");
    expect(recLive).toBeDefined();
    expect(recTomb).toBeDefined();
    const codec = createAdminStoredRecordCodec({
      kind: KIND,
      registrationVersion: 1,
      snapshotCodec: makeSnapshotStoreCodec(KIND),
      tombstoneCodec: makeTombstoneCodec(),
    });
    const def = makeDefinition("definition-a");
    const snapshot = createImmutableAdminSnapshot({
      ref: { kind: KIND, id: "resource-1", revision: 1 },
      owner: OWNER,
      state: "active",
      definition: def,
      createdAtMs: CREATE_CLOCK.wallTimeMs,
      updatedAtMs: CREATE_CLOCK.wallTimeMs,
    });
    const live = createLiveAdminStoredRecord(snapshot);
    const bytes = codec.encode(live);
    expect(nodeHex(bytes)).toBe(recLive!.outerBytesHex);
    const decoded = codec.decode(bytesFromHex(recLive!.outerBytesHex));
    expect(decoded.recordType).toBe("live");
    expect(() => codec.decode(Uint8Array.of(0))).toThrow(
      expect.objectContaining({ code: "STORAGE_CORRUPT" }),
    );

    const tombstone = Object.freeze({
      schemaVersion: 1 as const,
      ref: Object.freeze({ kind: KIND, id: "resource-1", revision: 2 }),
      previousRef: Object.freeze({ kind: KIND, id: "resource-1", revision: 1 }),
      previousFingerprint: snapshot.fingerprint as AdminMutationDigest,
      policy: "preserve_frozen_snapshot" as DeletePolicy,
      referenceCountAtCommit: 0,
      commandFingerprint: CHANGED,
      mutationReceiptRef: Object.freeze({
        kind: "admin-mutation-receipt" as const,
        id: cmdById("CMD-01-create-base").expected.ledgerId,
        revision: 2,
      }),
      tombstoneFingerprint: CHANGED,
    });
    const tombRecord = createTombstoneAdminStoredRecord(tombstone);
    expect(nodeHex(codec.encode(tombRecord))).toBe(recTomb!.outerBytesHex);
  });

  it("CASE-06 create existing / update absent → stable rejected codes", async () => {
    mark("CASE-06");
    const { service } = makeService();
    const def = makeDefinition("definition-a");
    await service.create({
      resourceId: "resource-1",
      definition: def,
      changedFieldsDigest: CHANGED,
      idempotencyKey: "key-create-1",
    });
    try {
      await service.create({
        resourceId: "resource-1",
        definition: def,
        changedFieldsDigest: CHANGED,
        idempotencyKey: "key-create-dup",
      });
      expect.fail("expected exists");
    } catch (error) {
      expect((error as { code: string }).code).toBe("RESOURCE_ALREADY_EXISTS");
    }
    try {
      await service.update({
        ref: { kind: KIND, id: "missing", revision: 1 },
        expectedRevision: 1,
        typedPayloadFingerprint: def.definitionFingerprint as AdminMutationDigest,
        changedFieldsDigest: CHANGED,
        idempotencyKey: "key-update-missing",
        prepareNextDefinition: async () => ({ outcome: "ready", definition: def }),
      });
      expect.fail("expected not found");
    } catch (error) {
      expect((error as { code: string }).code).toBe("RESOURCE_NOT_FOUND");
    }

    // Registration-owned deterministic invalid transition: exact current is
    // observed once, then the prepare verdict becomes durable rejected-r1.
    const invalidBase = makeStore();
    const seed = makeService({ store: invalidBase, clock: makeClock(CREATE_CLOCK) });
    await seed.service.create({
      resourceId: "resource-update-invalid",
      definition: def,
      changedFieldsDigest: CHANGED,
      idempotencyKey: "key-seed-update-invalid",
    });
    const invalidWrapped = wrapStore(invalidBase);
    const invalidProjection = makePhaseProjection(() => "disabled");
    let invalidClockCalls = 0;
    const invalidService = makeService({
      store: invalidWrapped.store,
      clock: Object.freeze({
        now: () => {
          invalidClockCalls += 1;
          return UPDATE_CLOCK;
        },
      }),
      stateProjection: invalidProjection.projection,
    }).service;
    const invalidRef = Object.freeze({
      kind: KIND,
      id: "resource-update-invalid",
      revision: 1,
    });
    const invalidDefinition = makeDefinition("definition-invalid");
    const reducerInvalid = createAdminError({
      code: "ADMIN_INPUT_INVALID",
      kind: KIND,
      ref: invalidRef,
    });
    let invalidReducerCalls = 0;
    let firstInvalidError: unknown;
    try {
      await invalidService.update({
        ref: invalidRef,
        expectedRevision: 1,
        typedPayloadFingerprint: invalidDefinition.definitionFingerprint,
        changedFieldsDigest: CHANGED,
        idempotencyKey: "key-update-invalid",
        prepareNextDefinition: async (current) => {
          invalidReducerCalls += 1;
          expect(current.ref).toEqual(invalidRef);
          expect(current.value.label).toBe("definition-a");
          return { outcome: "rejected" as const, error: reducerInvalid };
        },
      });
      expect.fail("expected deterministic invalid rejection");
    } catch (error) {
      firstInvalidError = error;
    }
    expect(firstInvalidError).not.toBe(reducerInvalid);
    expect(firstInvalidError).toMatchObject({
      code: "ADMIN_INPUT_INVALID",
      retry: "never",
      recovery: "fix_input",
      kind: KIND,
      ref: invalidRef,
    });
    expect((firstInvalidError as { currentRevision?: number }).currentRevision).toBeUndefined();
    expect((firstInvalidError as { causeRef?: string }).causeRef).toBeUndefined();
    expect(invalidReducerCalls).toBe(1);
    expect(invalidClockCalls).toBe(0);
    expect(invalidProjection.calls).toBe(0);
    expect(invalidWrapped.spy.ledgerGet).toBe(1);
    expect(invalidWrapped.spy.resourceGet).toBe(1);
    expect(invalidWrapped.spy.ledgerPrepare).toBe(1);
    expect(invalidWrapped.spy.ledgerFinalize).toBe(0);
    expect(invalidWrapped.spy.resourceCommit).toBe(0);
    expect(invalidWrapped.spy.successfulCommits).toHaveLength(1);
    const invalidLedgerHex = invalidWrapped.spy.successfulCommits[0]!.valueHex!;
    expect(readFixtureLedgerState(invalidLedgerHex)).toBe("rejected-r1");
    const invalidErrorHex = readRejectedLedgerJsonHexes(invalidLedgerHex).errorHex;
    expect(readFixtureJson(bytesFromHex(invalidErrorHex), "update invalid ledger error")).toEqual({
      schemaVersion: 1,
      errorType: "AdminError",
      phase: "prepare",
      code: "ADMIN_INPUT_INVALID",
      message: "ADMIN_INPUT_INVALID",
      retry: "never",
      recovery: "fix_input",
      kind: KIND,
      ref: invalidRef,
      currentRevision: null,
      causeRef: null,
    });
    const unchanged = await invalidBase.get({
      owner: OWNER,
      kind: KIND,
      id: invalidRef.id,
      codec: seed.storedRecordCodec,
    });
    expect(unchanged?.ref.revision).toBe(1);
    expect(unchanged?.value.recordType).toBe("live");
    if (unchanged?.value.recordType === "live") {
      expect(unchanged.value.snapshot.value.label).toBe("definition-a");
    }

    // Same command is terminal-read-only; same ledger identity with payload
    // drift reports idempotency conflict before resource/reducer access.
    let replayReducerCalls = 0;
    let replayError: unknown;
    try {
      await invalidService.update({
        ref: invalidRef,
        expectedRevision: 1,
        typedPayloadFingerprint: invalidDefinition.definitionFingerprint,
        changedFieldsDigest: CHANGED,
        idempotencyKey: "key-update-invalid",
        prepareNextDefinition: async () => {
          replayReducerCalls += 1;
          throw new Error("terminal replay must not run reducer");
        },
      });
      expect.fail("expected replayed invalid rejection");
    } catch (error) {
      replayError = error;
    }
    expect(replayError).toMatchObject({
      code: "ADMIN_INPUT_INVALID",
      retry: "never",
      recovery: "fix_input",
    });
    expect(replayReducerCalls).toBe(0);
    let conflictReducerCalls = 0;
    await expect(invalidService.update({
      ref: invalidRef,
      expectedRevision: 1,
      typedPayloadFingerprint: makeDefinition("definition-drift").definitionFingerprint,
      changedFieldsDigest: CHANGED,
      idempotencyKey: "key-update-invalid",
      prepareNextDefinition: async () => {
        conflictReducerCalls += 1;
        throw new Error("fingerprint conflict must not run reducer");
      },
    })).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    expect(conflictReducerCalls).toBe(0);
    expect(invalidWrapped.spy.ledgerGet).toBe(3);
    expect(invalidWrapped.spy.resourceGet).toBe(1);
    expect(invalidWrapped.spy.successfulCommits).toHaveLength(1);
    expect(invalidClockCalls).toBe(0);
    expect(invalidProjection.calls).toBe(0);

    // Forged, malformed, accessor, and extra-key variants remain fresh,
    // nonterminal CONTRACT_MISMATCH results with no durable write.
    const makeForgedInvalid = (retry: "never" | "after_refresh", extra = false): Error => {
      const error = new Error("ADMIN_INPUT_INVALID");
      Object.defineProperty(error, "stack", {
        configurable: false,
        enumerable: false,
        value: undefined,
        writable: false,
      });
      Object.defineProperties(error, {
        code: { configurable: false, enumerable: true, value: "ADMIN_INPUT_INVALID", writable: false },
        retry: { configurable: false, enumerable: true, value: retry, writable: false },
        recovery: { configurable: false, enumerable: true, value: "fix_input", writable: false },
        ...(extra
          ? { extra: { configurable: false, enumerable: true, value: "private", writable: false } }
          : {}),
      });
      return Object.freeze(error);
    };
    let invalidAccessorReads = 0;
    const accessoredInvalid = Object.create(Error.prototype);
    Object.defineProperties(accessoredInvalid, {
      stack: { configurable: false, enumerable: false, value: undefined, writable: false },
      message: { configurable: false, enumerable: false, value: "ADMIN_INPUT_INVALID", writable: false },
      code: {
        configurable: false,
        enumerable: true,
        get: () => {
          invalidAccessorReads += 1;
          return "ADMIN_INPUT_INVALID";
        },
      },
      retry: { configurable: false, enumerable: true, value: "never", writable: false },
      recovery: { configurable: false, enumerable: true, value: "fix_input", writable: false },
    });
    Object.freeze(accessoredInvalid);
    const rejectedCandidates: readonly unknown[] = [
      makeForgedInvalid("after_refresh"),
      makeForgedInvalid("never", true),
      accessoredInvalid,
      { code: "ADMIN_INPUT_INVALID", retry: "never", recovery: "fix_input" },
      createAdminError({
        code: "ADMIN_INPUT_INVALID",
        kind: KIND,
        ref: Object.freeze({ kind: KIND, id: "wrong-resource", revision: 1 }),
      }),
    ];
    const hostileWrapped = wrapStore(invalidBase);
    const hostileService = makeService({
      store: hostileWrapped.store,
      clock: Object.freeze({
        now: () => {
          invalidClockCalls += 1;
          return UPDATE_CLOCK;
        },
      }),
      stateProjection: invalidProjection.projection,
    }).service;
    for (let index = 0; index < rejectedCandidates.length; index += 1) {
      const candidate = rejectedCandidates[index];
      let callbackCalls = 0;
      let contractError: unknown;
      try {
        await hostileService.update({
          ref: invalidRef,
          expectedRevision: 1,
          typedPayloadFingerprint: invalidDefinition.definitionFingerprint,
          changedFieldsDigest: CHANGED,
          idempotencyKey: `key-update-invalid-hostile-${index}`,
          prepareNextDefinition: async () => {
            callbackCalls += 1;
            return { outcome: "rejected" as const, error: candidate as never };
          },
        });
        expect.fail("expected hostile invalid rejection to stay nonterminal");
      } catch (error) {
        contractError = error;
      }
      expect(contractError).not.toBe(candidate);
      expect(contractError).toMatchObject({ code: "CONTRACT_MISMATCH" });
      expect(callbackCalls).toBe(1);
    }
    expect(invalidAccessorReads).toBe(0);
    expect(hostileWrapped.spy.ledgerGet).toBe(rejectedCandidates.length);
    expect(hostileWrapped.spy.resourceGet).toBe(rejectedCandidates.length);
    expect(hostileWrapped.spy.commits).toEqual([]);
    expect(invalidClockCalls).toBe(0);
    expect(invalidProjection.calls).toBe(0);
  });

  it("CASE-07 same-key replay returns original terminal without new revision", async () => {
    mark("CASE-07");
    const phase = makePhaseProjection(() => "disabled");
    const { service } = makeService({ stateProjection: phase.projection });
    const def = makeDefinition("definition-a");
    const first = await service.create({
      resourceId: "resource-1",
      definition: def,
      changedFieldsDigest: CHANGED,
      idempotencyKey: "key-create-1",
    });
    expect(first.snapshot.state).toBe("disabled");
    expect(phase.calls).toBe(1);
    const second = await service.create({
      resourceId: "resource-1",
      definition: def,
      changedFieldsDigest: CHANGED,
      idempotencyKey: "key-create-1",
    });
    expect(second.receiptRef.id).toBe(first.receiptRef.id);
    expect(second.commandFingerprint).toBe(
      cmdById("CMD-01-create-base").expected.commandFingerprint,
    );
    expect(second.ref.revision).toBe(1);
    expect(second.snapshot.state).toBe("disabled");
    // Terminal replay consumes durable receipt; projection is not re-evaluated.
    expect(phase.calls).toBe(1);
  });

  it("CASE-08 same ledger identity / different fingerprint → IDEMPOTENCY_CONFLICT", async () => {
    mark("CASE-08");
    const { service } = makeService();
    const def = makeDefinition("definition-a");
    await service.create({
      resourceId: "resource-1",
      definition: def,
      changedFieldsDigest: CHANGED,
      idempotencyKey: "key-create-1",
    });
    try {
      await service.create({
        resourceId: "resource-2",
        definition: def,
        changedFieldsDigest: CHANGED,
        idempotencyKey: "key-create-1",
      });
      expect.fail("expected conflict");
    } catch (error) {
      expect((error as { code: string }).code).toBe("IDEMPOTENCY_CONFLICT");
    }
  });

  it("CASE-09 same-key concurrent create shares one winner receipt", async () => {
    mark("CASE-09");
    const concurrent = FIXTURE.concurrencyCases.find((row) => row.caseId === "CONC-01-same-ledger-key")!;
    expect(concurrent.schedule).toBe("same_ledger_key");
    expect(concurrent.commandVectorIds).toEqual(["CMD-01-create-base", "CMD-01-create-base"]);
    const base = makeStore();
    const wrapped = wrapStore(base);
    const { service } = makeService({ store: wrapped.store, clock: makeClock(CREATE_CLOCK) });
    const def = makeDefinition("definition-a");
    const results = await Promise.allSettled([
      service.create({
        resourceId: "resource-1",
        definition: def,
        changedFieldsDigest: CHANGED,
        idempotencyKey: "key-create-1",
      }),
      service.create({
        resourceId: "resource-1",
        definition: def,
        changedFieldsDigest: CHANGED,
        idempotencyKey: "key-create-1",
      }),
    ]);
    expect(results.map((row) => row.status === "fulfilled" ? "committed" : "rejected"))
      .toEqual(concurrent.expectedOutcomes);
    const receipts = results.map((row) => row.status === "fulfilled" ? row.value : null);
    expect(receipts.map((receipt) => receipt?.ref.revision ?? 0)).toEqual(concurrent.expectedResourceRevisions);
    expect(results.map((row) => row.status === "rejected" ? (row.reason as { code?: string }).code ?? null : null))
      .toEqual(concurrent.expectedErrorCodes);
    const terminalLedger = wrapped.spy.successfulCommits.find(
      (commit) => commit.kind === "admin-mutation-receipt" && commit.expectedRevision === 1,
    )!;
    expect([readFixtureLedgerState(terminalLedger.valueHex!), readFixtureLedgerState(terminalLedger.valueHex!)])
      .toEqual(concurrent.expectedLedgerStates);
    expect([readFixtureLedgerReceiptHex(terminalLedger.valueHex!), readFixtureLedgerReceiptHex(terminalLedger.valueHex!)])
      .toEqual(concurrent.expectedReceiptHexes);
  });

  it("CASE-10 resource CAS: coherent REVISION_CONFLICT maps to Admin verdict at resource commit fence", async () => {
    mark("CASE-10");
    const cas = FIXTURE.resourceCasCases.find((row) => row.caseId === "CAS-01-create-resource-conflict")!;
    const header = readFixtureLedgerHeader(cas.expectedLedgerHex);
    const source = cmdById(cas.commandVectorId).input as { definitionLabel: string };
    expect(header.commandKind).toBe("create");
    expect(header.resourceKind).toBe(KIND);
    expect(makeDefinition(source.definitionLabel).definitionFingerprint).toBe(header.typedPayloadFingerprint);
    const base = makeStore();
    let resourceCommits = 0;
    const { store, spy } = wrapStore(base, {
      onBeforeCommit: (input) => {
        if (input.kind === KIND) {
          resourceCommits += 1;
          if (resourceCommits === 1) {
            throw createRuntimeHostError("REVISION_CONFLICT", {
              currentRevision: cas!.thrownCurrentRevision,
            });
          }
        }
      },
    });
    const service = createAdminMutationService({
      owner: OWNER,
      resourceKind: KIND,
      deletePolicy: "preserve_frozen_snapshot",
      ledger: createAdminMutationLedger({ owner: OWNER, store: store as never }),
      store: store as never,
      clock: makeClock(CREATE_CLOCK),
      storedRecordCodec: createAdminStoredRecordCodec({
        kind: KIND,
        registrationVersion: 1,
        snapshotCodec: makeSnapshotStoreCodec(KIND),
        tombstoneCodec: makeTombstoneCodec(),
      }),
    });
    try {
      await service.create({
        resourceId: header.resourceId,
        definition: makeDefinition(source.definitionLabel),
        changedFieldsDigest: header.changedFieldsDigest as AdminMutationDigest,
        idempotencyKey: header.idempotencyKey,
      });
      expect.fail("expected mapped admin error");
    } catch (error) {
      expect((error as { code: string }).code).toBe(cas.expectedAdminCode);
      expect((error as { kind?: string }).kind).toBe(KIND);
      expect(resourceCommits).toBe(1);
      const rejected = spy.commits.at(-1);
      expect(rejected).toMatchObject({
        kind: "admin-mutation-receipt",
        expectedRevision: 1,
        inputFingerprint: cas.expectedLedgerStoreInputFingerprint,
        valueHex: cas.expectedLedgerHex,
      });
    }

    const updateCas = FIXTURE.resourceCasCases.find(
      (row) => row.caseId === "CAS-02-update-resource-conflict",
    )!;
    expect(updateCas.phaseCodecCaseId).toBe("PHASE-02-update");
    expect(updateCas.thrownRuntimeCode).toBe("REVISION_CONFLICT");
    const updateInput = cmdById(updateCas.commandVectorId).input as {
      ref: { kind: typeof KIND; id: string; revision: number };
      expectedRevision: number;
      typedPayloadFingerprint: string;
      changedFieldsDigest: string;
      idempotencyKey: string;
    };
    const updateBase = makeStore();
    await makeService({ store: updateBase, clock: makeClock(CREATE_CLOCK) }).service.create({
      resourceId: "resource-1",
      definition: makeDefinition("definition-a"),
      changedFieldsDigest: CHANGED,
      idempotencyKey: "key-create-1",
    });
    const thrownUpdateConflict = createRuntimeHostError("REVISION_CONFLICT", {
      currentRevision: updateCas.thrownCurrentRevision,
    });
    let updateResourceCommits = 0;
    const updateWrapped = wrapStore(updateBase, {
      onBeforeCommit: (input) => {
        if (input.kind === KIND) {
          updateResourceCommits += 1;
          throw thrownUpdateConflict;
        }
      },
    });
    let updateClockCalls = 0;
    const updateClock: ClockPort = Object.freeze({
      now: () => {
        updateClockCalls += 1;
        return UPDATE_CLOCK;
      },
    });
    const updateHarness = makeService({ store: updateWrapped.store, clock: updateClock });
    let updatePrepareCalls = 0;
    let updateError: unknown;
    try {
      await updateHarness.service.update({
        ref: updateInput.ref,
        expectedRevision: updateInput.expectedRevision,
        typedPayloadFingerprint: updateInput.typedPayloadFingerprint as AdminMutationDigest,
        changedFieldsDigest: updateInput.changedFieldsDigest as AdminMutationDigest,
        idempotencyKey: updateInput.idempotencyKey,
        prepareNextDefinition: async () => {
          updatePrepareCalls += 1;
          return { outcome: "ready" as const, definition: makeDefinition("definition-b") };
        },
      });
    } catch (error) {
      updateError = error;
    }
    expect(updateError).toBeDefined();
    expect(updateError).not.toBe(thrownUpdateConflict);
    expect(Object.isFrozen(updateError)).toBe(true);
    const projectedUpdateError = updateError as {
      code: string;
      kind?: string;
      ref?: { kind: string; id: string; revision: number };
      currentRevision?: number;
    };
    expect(projectedUpdateError.code).toBe(updateCas.expectedAdminCode);
    expect({
      kind: projectedUpdateError.kind ?? null,
      ref: projectedUpdateError.ref ?? null,
      currentRevision: projectedUpdateError.currentRevision ?? null,
    }).toEqual(updateCas.expectedAdminContext);
    const updateRejected = updateWrapped.spy.successfulCommits.filter(
      (commit) => commit.kind === "admin-mutation-receipt" && commit.expectedRevision === 1,
    ).at(-1)!;
    expect(updateRejected.valueHex).toBe(updateCas.expectedLedgerHex);
    expect(updateRejected.inputFingerprint).toBe(updateCas.expectedLedgerStoreInputFingerprint);
    expect(readFixtureLedgerState(updateRejected.valueHex!)).toBe(updateCas.expectedLedgerState);
    expect(readRejectedLedgerJsonHexes(updateRejected.valueHex!)).toEqual({
      headerHex: updateCas.expectedHeaderJsonHex,
      errorHex: updateCas.expectedErrorJsonHex,
    });
    const retainedResource = await updateBase.get({
      owner: OWNER,
      kind: KIND,
      id: "resource-1",
      codec: updateHarness.storedRecordCodec,
    });
    expect(retainedResource?.ref.revision).toBe(1);
    expect(updateWrapped.spy.ledgerFinalize).toBe(1);
    expect(observedCallCounts(updateWrapped.spy, {
      clockNow: updateClockCalls,
      prepare: updatePrepareCalls,
      resourceCommit: updateResourceCommits,
      apply: updateResourceCommits,
    })).toEqual(updateCas.expectedCalls);

    const concurrent = FIXTURE.concurrencyCases.find(
      (row) => row.caseId === "CONC-02-different-update-keys",
    )!;
    expect(concurrent.schedule).toBe("different_keys_same_revision");
    expect(concurrent.commandVectorIds).toEqual(["CMD-02-update-base", "CMD-07-target-revision"]);
    const concurrencyBase = makeStore();
    await makeService({ store: concurrencyBase, clock: makeClock(CREATE_CLOCK) }).service.create({
      resourceId: "resource-1",
      definition: makeDefinition("definition-a"),
      changedFieldsDigest: CHANGED,
      idempotencyKey: "key-create-1",
    });
    let releaseWinnerCommit!: () => void;
    const winnerCommitted = new Promise<void>((resolve) => {
      releaseWinnerCommit = resolve;
    });
    const callerAStore = wrapStore(concurrencyBase, {
      onAfterCommit: (input) => {
        if (input.kind === KIND) releaseWinnerCommit();
      },
    });
    const callerBStore = wrapStore(concurrencyBase, {
      onBeforeCommit: async (input) => {
        if (input.kind === KIND) await winnerCommitted;
      },
    });
    let callerAClock = 0;
    let callerBClock = 0;
    const callerA = makeService({
      store: callerAStore.store,
      clock: Object.freeze({
        now: () => {
          callerAClock += 1;
          return UPDATE_CLOCK;
        },
      }),
    }).service;
    const callerB = makeService({
      store: callerBStore.store,
      clock: Object.freeze({
        now: () => {
          callerBClock += 1;
          return UPDATE_CLOCK;
        },
      }),
    }).service;
    let releasePrepared!: () => void;
    const bothPrepared = new Promise<void>((resolve) => {
      releasePrepared = resolve;
    });
    let preparedAtBarrier = 0;
    let callerAPrepare = 0;
    let callerBPrepare = 0;
    const nextDefinition = async (caller: "A" | "B") => {
      if (caller === "A") callerAPrepare += 1;
      else callerBPrepare += 1;
      preparedAtBarrier += 1;
      if (preparedAtBarrier === 2) releasePrepared();
      await bothPrepared;
      return { outcome: "ready" as const, definition: makeDefinition("definition-b") };
    };
    const concurrentResults = await Promise.allSettled([
      callerA.update({
        ref: updateInput.ref,
        expectedRevision: updateInput.expectedRevision,
        typedPayloadFingerprint: updateInput.typedPayloadFingerprint as AdminMutationDigest,
        changedFieldsDigest: updateInput.changedFieldsDigest as AdminMutationDigest,
        idempotencyKey: updateInput.idempotencyKey,
        prepareNextDefinition: async () => nextDefinition("A"),
      }),
      callerB.update({
        ref: updateInput.ref,
        expectedRevision: updateInput.expectedRevision,
        typedPayloadFingerprint: updateInput.typedPayloadFingerprint as AdminMutationDigest,
        changedFieldsDigest: updateInput.changedFieldsDigest as AdminMutationDigest,
        idempotencyKey: "key-update-2",
        prepareNextDefinition: async () => nextDefinition("B"),
      }),
    ]);
    expect(concurrentResults.map((result) => result.status === "fulfilled" ? "committed" : "rejected"))
      .toEqual(concurrent.expectedOutcomes);
    expect(concurrentResults.map((result) => {
      if (result.status === "fulfilled") return result.value.ref.revision;
      return (result.reason as { ref?: { revision?: number } }).ref?.revision ?? null;
    })).toEqual(concurrent.expectedResourceRevisions);
    expect(concurrentResults.map((result) =>
      result.status === "rejected" ? (result.reason as { code?: string }).code ?? null : null,
    )).toEqual(concurrent.expectedErrorCodes);
    const callerAFinal = callerAStore.spy.successfulCommits.find(
      (commit) => commit.kind === "admin-mutation-receipt" && commit.expectedRevision === 1,
    )!;
    const callerBFinal = callerBStore.spy.successfulCommits.find(
      (commit) => commit.kind === "admin-mutation-receipt" && commit.expectedRevision === 1,
    )!;
    expect([readFixtureLedgerState(callerAFinal.valueHex!), readFixtureLedgerState(callerBFinal.valueHex!)])
      .toEqual(concurrent.expectedLedgerStates);
    expect([readFixtureLedgerReceiptHex(callerAFinal.valueHex!), readFixtureLedgerReceiptHex(callerBFinal.valueHex!)])
      .toEqual(concurrent.expectedReceiptHexes);
    const callerACalls = observedCallCounts(callerAStore.spy, {
      clockNow: callerAClock,
      prepare: callerAPrepare,
    });
    const callerBCalls = observedCallCounts(callerBStore.spy, {
      clockNow: callerBClock,
      prepare: callerBPrepare,
    });
    expect(callerACalls).toEqual(concurrent.expectedCalls.callerA);
    expect(callerBCalls).toEqual(concurrent.expectedCalls.callerB);
    expect(sumCallCounts(callerACalls, callerBCalls)).toEqual(concurrent.expectedCalls.total);
    const concurrencyResource = await concurrencyBase.get({
      owner: OWNER,
      kind: KIND,
      id: "resource-1",
      codec: updateHarness.storedRecordCodec,
    });
    expect(concurrencyResource?.ref.revision).toBe(2);
    expect(concurrentResults[1]?.status).toBe("rejected");
    if (concurrentResults[1]?.status === "rejected") {
      expect(concurrentResults[1].reason).toMatchObject({
        code: "REVISION_CONFLICT",
        ref: { kind: KIND, id: "resource-1", revision: 1 },
        currentRevision: 2,
      });
    }
  });

  it("CASE-11 CRASH-01 after_prepare: fault after ledger prepare fence; retry apply only", async () => {
    mark("CASE-11");
    const crash = FIXTURE.crashCases.find((row) => row.caseId === "CRASH-01-after-prepare")!;
    expect(crash.commandVectorId).toBe("CMD-01-create-base");
    expect(crash.faultPoint).toBe("after_prepare");
    const base = makeStore();
    let attempt = 0;
    const { store, spy } = wrapStore(base, {
      onBeforeCommit: (input) => {
        // After prepare is durable, first resource commit faults (response loss after prepare).
        if (input.kind === KIND && attempt === 0) {
          attempt += 1;
          throw createRuntimeHostError("STORAGE_UNAVAILABLE");
        }
      },
    });
    // Default path (no projection) keeps fixture durable bytes / receipt hex exact.
    const service = createAdminMutationService({
      owner: OWNER,
      resourceKind: KIND,
      deletePolicy: "preserve_frozen_snapshot",
      ledger: createAdminMutationLedger({ owner: OWNER, store: store as never }),
      store: store as never,
      clock: makeClock(),
      storedRecordCodec: createAdminStoredRecordCodec({
        kind: KIND,
        registrationVersion: 1,
        snapshotCodec: makeSnapshotStoreCodec(KIND),
        tombstoneCodec: makeTombstoneCodec(),
      }),
    });
    const def = makeDefinition("definition-a");
    try {
      await service.create({
        resourceId: "resource-1",
        definition: def,
        changedFieldsDigest: CHANGED,
        idempotencyKey: "key-create-1",
      });
      expect.fail("expected first-attempt fault");
    } catch (error) {
      expect((error as { code: string }).code).toBe("STORAGE_UNAVAILABLE");
    }
    // Prepare fence must have fired; finalize must not have.
    expect(spy.ledgerPrepare).toBeGreaterThanOrEqual(1);
    expect(spy.ledgerFinalize).toBe(0);
    expect(spy.successfulCommits
      .filter((commit) => commit.kind === "admin-mutation-receipt")
      .map((commit) => readFixtureLedgerState(commit.valueHex!)))
      .toEqual([crash.expectedLedgerStates[0]]);

    // Retry: skip prepare, apply durable intent, finalize.
    const prepBefore = spy.ledgerPrepare;
    const receipt = await service.create({
      resourceId: "resource-1",
      definition: def,
      changedFieldsDigest: CHANGED,
      idempotencyKey: "key-create-1",
    });
    expect(spy.ledgerPrepare).toBe(prepBefore); // no new prepare
    expect(spy.ledgerFinalize).toBeGreaterThanOrEqual(1);
    expect(receipt.commandFingerprint).toBe(
      cmdById("CMD-01-create-base").expected.commandFingerprint,
    );
    expect(receipt.receiptRef.id).toBe(cmdById("CMD-01-create-base").expected.ledgerId);
    const durableLedgerCommits = spy.successfulCommits.filter(
      (commit) => commit.kind === "admin-mutation-receipt",
    );
    expect(durableLedgerCommits.map((commit) => readFixtureLedgerState(commit.valueHex!)))
      .toEqual(crash.expectedLedgerStates);
    expect(readFixtureLedgerReceiptHex(durableLedgerCommits.at(-1)!.valueHex!)).toBe(crash.expectedReceiptHex);
    expect([null, receipt.ref.revision]).toEqual(crash.expectedResourceRevisions);

    // Subcase: prepared recovery never re-calls projection; durable intent state is frozen.
    const phase = makePhaseProjection(() => "disabled");
    const recoverBase = makeStore();
    let recoverAttempt = 0;
    const recoverWrapped = wrapStore(recoverBase, {
      onBeforeCommit: (input) => {
        if (input.kind === KIND && recoverAttempt === 0) {
          recoverAttempt += 1;
          throw createRuntimeHostError("STORAGE_UNAVAILABLE");
        }
      },
    });
    let recoverClock = 0;
    const recoverService = makeService({
      store: recoverWrapped.store,
      clock: Object.freeze({
        now: () => {
          recoverClock += 1;
          return CREATE_CLOCK;
        },
      }),
      stateProjection: phase.projection,
    }).service;
    try {
      await recoverService.create({
        resourceId: "resource-recover",
        definition: makeDefinition("definition-a"),
        changedFieldsDigest: CHANGED,
        idempotencyKey: "key-create-recover",
      });
      expect.fail("expected first-attempt fault");
    } catch (error) {
      expect((error as { code: string }).code).toBe("STORAGE_UNAVAILABLE");
    }
    expect(phase.calls).toBe(1);
    expect(recoverClock).toBe(1);
    const preparedCommit = recoverWrapped.spy.successfulCommits.find(
      (commit) => commit.kind === "admin-mutation-receipt" && commit.expectedRevision === 0,
    );
    expect(preparedCommit?.valueHex).toBeTruthy();
    const preparedIntentState = (() => {
      const source = bytesFromHex(preparedCommit!.valueHex!);
      const prefix = bytesFromHex(FIXTURE.phaseCodecs[0]!.ledgerPrefixHex);
      let offset = prefix.byteLength;
      offset = readFixtureFrame(source, offset).next; // header
      offset = readFixtureFrame(source, offset).next; // phase
      const intentFrame = readFixtureFrame(source, offset);
      const intent = readFixtureIntent(nodeHex(intentFrame.bytes));
      const record = createAdminStoredRecordCodec({
        kind: KIND,
        registrationVersion: 1,
        snapshotCodec: makeSnapshotStoreCodec(KIND),
        tombstoneCodec: makeTombstoneCodec(),
      }).decode(bytesFromHex(intent.storedRecordBytesHex));
      if (record.recordType !== "live") throw new Error("expected live intent record");
      return record.snapshot.state;
    })();
    expect(preparedIntentState).toBe("disabled");

    const recoverReceipt = await recoverService.create({
      resourceId: "resource-recover",
      definition: makeDefinition("definition-a"),
      changedFieldsDigest: CHANGED,
      idempotencyKey: "key-create-recover",
    });
    expect(recoverReceipt.snapshot.state).toBe("disabled");
    // Recovery apply uses durable intent; projection and Clock stay at prepare-time counts.
    expect(phase.calls).toBe(1);
    expect(recoverClock).toBe(1);
  });

  it("CASE-12 CRASH-02 after_resource_commit: fault at finalize fence; retry completes", async () => {
    mark("CASE-12");
    const crash = FIXTURE.crashCases.find((row) => row.caseId === "CRASH-02-after-resource-commit")!;
    expect(crash.commandVectorId).toBe("CMD-01-create-base");
    expect(crash.faultPoint).toBe("after_resource_commit");
    const base = makeStore();
    let finalizeFaults = 0;
    const { store, spy } = wrapStore(base, {
      onBeforeCommit: (input) => {
        // Resource commit succeeds; first finalize throws (response loss after resource commit).
        if (input.kind === "admin-mutation-receipt" && input.expectedRevision === 1) {
          if (finalizeFaults === 0) {
            finalizeFaults += 1;
            throw createRuntimeHostError("STORAGE_UNAVAILABLE");
          }
        }
      },
    });
    const service = createAdminMutationService({
      owner: OWNER,
      resourceKind: KIND,
      deletePolicy: "preserve_frozen_snapshot",
      ledger: createAdminMutationLedger({ owner: OWNER, store: store as never }),
      store: store as never,
      clock: makeClock(),
      storedRecordCodec: createAdminStoredRecordCodec({
        kind: KIND,
        registrationVersion: 1,
        snapshotCodec: makeSnapshotStoreCodec(KIND),
        tombstoneCodec: makeTombstoneCodec(),
      }),
    });
    const def = makeDefinition("definition-a");
    try {
      await service.create({
        resourceId: "resource-1",
        definition: def,
        changedFieldsDigest: CHANGED,
        idempotencyKey: "key-create-1",
      });
      expect.fail("expected finalize fault");
    } catch (error) {
      expect((error as { code: string }).code).toBe("STORAGE_UNAVAILABLE");
    }
    expect(spy.resourceCommit).toBeGreaterThanOrEqual(1);
    expect(spy.ledgerPrepare).toBeGreaterThanOrEqual(1);
    expect(finalizeFaults).toBe(1);
    expect(spy.successfulCommits
      .filter((commit) => commit.kind === "admin-mutation-receipt")
      .map((commit) => readFixtureLedgerState(commit.valueHex!)))
      .toEqual([crash.expectedLedgerStates[0]]);

    const resourceBefore = spy.resourceCommit;
    const receipt = await service.create({
      resourceId: "resource-1",
      definition: def,
      changedFieldsDigest: CHANGED,
      idempotencyKey: "key-create-1",
    });
    // Retry re-applies (resource commit may re-enter idempotent path) and finalizes once.
    expect(spy.resourceCommit).toBeGreaterThanOrEqual(resourceBefore);
    expect(receipt.ref.revision).toBe(1);
    expect(receipt.receiptRef.revision).toBe(2);
    const durableLedgerCommits = spy.successfulCommits.filter(
      (commit) => commit.kind === "admin-mutation-receipt",
    );
    expect(durableLedgerCommits.map((commit) => readFixtureLedgerState(commit.valueHex!)))
      .toEqual(crash.expectedLedgerStates);
    expect(readFixtureLedgerReceiptHex(durableLedgerCommits.at(-1)!.valueHex!)).toBe(crash.expectedReceiptHex);
    expect([1, receipt.ref.revision]).toEqual(crash.expectedResourceRevisions);
  });

  it("CASE-13 CRASH-03 after_finalize: retry is terminal read only", async () => {
    mark("CASE-13");
    const crash = FIXTURE.crashCases.find((row) => row.caseId === "CRASH-03-after-finalize")!;
    expect(crash.commandVectorId).toBe("CMD-01-create-base");
    expect(crash.faultPoint).toBe("after_finalize");
    const base = makeStore();
    const { store, spy } = wrapStore(base);
    const service = createAdminMutationService({
      owner: OWNER,
      resourceKind: KIND,
      deletePolicy: "preserve_frozen_snapshot",
      ledger: createAdminMutationLedger({ owner: OWNER, store: store as never }),
      store: store as never,
      clock: makeClock(),
      storedRecordCodec: createAdminStoredRecordCodec({
        kind: KIND,
        registrationVersion: 1,
        snapshotCodec: makeSnapshotStoreCodec(KIND),
        tombstoneCodec: makeTombstoneCodec(),
      }),
    });
    const def = makeDefinition("definition-a");
    const first = await service.create({
      resourceId: "resource-1",
      definition: def,
      changedFieldsDigest: CHANGED,
      idempotencyKey: "key-create-1",
    });
    expect(spy.ledgerFinalize).toBeGreaterThanOrEqual(1);
    const prepareAfterFirst = spy.ledgerPrepare;
    const resourceAfterFirst = spy.resourceCommit;
    const finalizeAfterFirst = spy.ledgerFinalize;

    const second = await service.create({
      resourceId: "resource-1",
      definition: def,
      changedFieldsDigest: CHANGED,
      idempotencyKey: "key-create-1",
    });
    // Terminal replay: no new prepare/resource/finalize commits.
    expect(spy.ledgerPrepare).toBe(prepareAfterFirst);
    expect(spy.resourceCommit).toBe(resourceAfterFirst);
    expect(spy.ledgerFinalize).toBe(finalizeAfterFirst);
    expect(second.receiptRef.id).toBe(first.receiptRef.id);
    expect(second.commandFingerprint).toBe(first.commandFingerprint);
    const durableLedger = spy.successfulCommits.find(
      (commit) => commit.kind === "admin-mutation-receipt" && commit.expectedRevision === 1,
    )!;
    expect([readFixtureLedgerState(durableLedger.valueHex!), readFixtureLedgerState(durableLedger.valueHex!)])
      .toEqual(crash.expectedLedgerStates);
    expect(readFixtureLedgerReceiptHex(durableLedger.valueHex!)).toBe(crash.expectedReceiptHex);
    expect([first.ref.revision, second.ref.revision]).toEqual(crash.expectedResourceRevisions);
  });

  it("CASE-14 synthetic delete phase through shared ledger with fixture command identity", async () => {
    mark("CASE-14");
    const store = makeStore();
    const ledger = createAdminMutationLedger({ owner: OWNER, store });
    const delExpected = cmdById("CMD-03-delete-base").expected;
    const del = canonicalizeAdminDeleteCommand({
      owner: OWNER,
      resourceKind: KIND,
      ref: { kind: KIND, id: "resource-1", revision: 1 },
      expectedRevision: 1,
      deleteCapability: "enabled",
      deletePolicy: "deny_while_referenced",
      idempotencyKey: "key-delete-1",
    });
    expect(del.commandFingerprint).toBe(delExpected.commandFingerprint);
    expect(del.ledgerId).toBe(delExpected.ledgerId);
    type DelIntent = Readonly<{ token: string }>;
    type DelReceipt = Readonly<{ token: string; ok: true }>;
    const phaseCodec = Object.freeze({
      codecId: "admin-mutation-delete-phase-synthetic",
      codecVersion: 1 as const,
      maxIntentBytes: 1024,
      maxReceiptBytes: 1024,
      encodeIntent: (intent: Readonly<DelIntent>) => encoder.encode(JSON.stringify(intent)),
      decodeIntent: (bytes: Uint8Array) =>
        Object.freeze(JSON.parse(new TextDecoder().decode(bytes)) as DelIntent),
      encodeReceipt: (receipt: Readonly<DelReceipt>) => encoder.encode(JSON.stringify(receipt)),
      decodeReceipt: (bytes: Uint8Array) =>
        Object.freeze(JSON.parse(new TextDecoder().decode(bytes)) as DelReceipt),
    });
    const receipt = await ledger.execute({
      command: del,
      phaseCodec,
      prepare: async () => ({
        outcome: "prepared" as const,
        intent: Object.freeze({ token: "delete-intent" }),
      }),
      apply: async (intent) => ({
        outcome: "committed" as const,
        receipt: Object.freeze({ token: intent.token, ok: true as const }),
      }),
    });
    expect(receipt.ok).toBe(true);
    const led = FIXTURE.ledgerCases.find((row) => row.caseId === "LED-03-delete-commit");
    expect(led?.expectedIntentHexes[0]).toBe(
      nodeHex(encoder.encode(JSON.stringify({ token: "delete-intent" }))),
    );
    const replay = await ledger.execute({
      command: del,
      phaseCodec,
      prepare: async () => {
        throw new Error("must not prepare on terminal replay");
      },
      apply: async () => {
        throw new Error("must not apply on terminal replay");
      },
    });
    expect(replay.token).toBe("delete-intent");

    // Update apply remains closed: ADMIN_INPUT_INVALID cannot terminalize after
    // prepared-r1, and an otherwise canonical forged apply-phase row is corrupt.
    const updateRow = cmdById("CMD-02-update-base");
    const updateInput = updateRow.input as {
      ref: { kind: typeof KIND; id: string; revision: number };
      expectedRevision: number;
      typedPayloadFingerprint: AdminMutationDigest;
      changedFieldsDigest: AdminMutationDigest;
      deletePolicy: DeletePolicy;
      idempotencyKey: string;
    };
    const updateCommand = canonicalizeAdminUpdateCommand({
      owner: OWNER,
      resourceKind: KIND,
      ref: updateInput.ref,
      expectedRevision: updateInput.expectedRevision,
      typedPayloadFingerprint: updateInput.typedPayloadFingerprint,
      changedFieldsDigest: updateInput.changedFieldsDigest,
      deletePolicy: updateInput.deletePolicy,
      idempotencyKey: updateInput.idempotencyKey,
    });
    expect(updateCommand.commandFingerprint).toBe(updateRow.expected.commandFingerprint);
    const updatePhaseRow = FIXTURE.phaseCodecs.find((row) => row.caseId === "PHASE-02-update")!;
    const updateIntentHex = UPDATE_LEDGER!.expectedIntentHexes[0]!;
    const updateIntent = readFixtureCreateUpdateIntentValue(updateIntentHex);
    type UpdateNegativeReceipt = Readonly<{ ok: true }>;
    const updatePhaseCodec = Object.freeze({
      codecId: updatePhaseRow.codecId,
      codecVersion: 1 as const,
      maxIntentBytes: updatePhaseRow.maxIntentBytes,
      maxReceiptBytes: updatePhaseRow.maxReceiptBytes,
      encodeIntent: (_intent: Readonly<FixtureCreateUpdateIntentValue>) => bytesFromHex(updateIntentHex),
      decodeIntent: (bytes: Uint8Array) => {
        if (nodeHex(bytes) !== updateIntentHex) throw new Error("unexpected update intent bytes");
        return readFixtureCreateUpdateIntentValue(updateIntentHex);
      },
      encodeReceipt: (value: Readonly<UpdateNegativeReceipt>) => encoder.encode(JSON.stringify(value)),
      decodeReceipt: (bytes: Uint8Array) =>
        Object.freeze(JSON.parse(new TextDecoder().decode(bytes)) as UpdateNegativeReceipt),
    });
    const applyBase = makeStore();
    const applyWrapped = wrapStore(applyBase);
    const applyLedger = createAdminMutationLedger({ owner: OWNER, store: applyWrapped.store as never });
    let updatePrepareCalls = 0;
    let updateApplyCalls = 0;
    await expect(applyLedger.execute({
      command: updateCommand,
      phaseCodec: updatePhaseCodec,
      prepare: async () => {
        updatePrepareCalls += 1;
        return { outcome: "prepared" as const, intent: updateIntent };
      },
      apply: async () => {
        updateApplyCalls += 1;
        return {
          outcome: "rejected" as const,
          error: createAdminError({
            code: "ADMIN_INPUT_INVALID",
            kind: KIND,
            ref: updateCommand.ref,
          }),
        };
      },
    })).rejects.toMatchObject({ code: "CONTRACT_MISMATCH" });
    expect(updatePrepareCalls).toBe(1);
    expect(updateApplyCalls).toBe(1);
    expect(applyWrapped.spy.ledgerPrepare).toBe(1);
    expect(applyWrapped.spy.ledgerFinalize).toBe(0);
    expect(applyWrapped.spy.successfulCommits).toHaveLength(1);
    expect(readFixtureLedgerState(applyWrapped.spy.successfulCommits[0]!.valueHex!)).toBe("prepared-r1");

    const forgedApplyStore = {
      get: async (input: Parameters<typeof applyBase.get>[0]) => {
        const existing = await applyBase.get(input);
        if (input.kind !== "admin-mutation-receipt" || !existing ||
          typeof existing.value !== "object" || existing.value === null) {
          return existing;
        }
        const prepared = existing.value as Readonly<{
          form: string;
          header: Readonly<Record<string, unknown>>;
        }>;
        if (prepared.form !== "prepared") throw new Error("expected prepared update ledger");
        const forgedValue = Object.freeze({
          form: "rejected" as const,
          header: Object.freeze({
            ...prepared.header,
            state: "rejected" as const,
            ledgerRevision: 2,
          }),
          error: Object.freeze({
            schemaVersion: 1 as const,
            errorType: "AdminError" as const,
            phase: "apply" as const,
            code: "ADMIN_INPUT_INVALID" as const,
            message: "ADMIN_INPUT_INVALID",
            retry: "never" as const,
            recovery: "fix_input" as const,
            kind: KIND,
            ref: Object.freeze({ ...updateCommand.ref }),
            currentRevision: null,
            causeRef: null,
          }),
        });
        const valueDigest = nodeSha(input.codec.encode(forgedValue as never));
        return Object.freeze({
          ...existing,
          ref: Object.freeze({ ...existing.ref, revision: 2 }),
          value: forgedValue,
          valueDigest,
        }) as never;
      },
      list: applyBase.list.bind(applyBase),
      commit: applyBase.commit.bind(applyBase),
    };
    const forgedApplyLedger = createAdminMutationLedger({ owner: OWNER, store: forgedApplyStore as never });
    let forgedPrepareCalls = 0;
    let forgedApplyCalls = 0;
    await expect(forgedApplyLedger.execute({
      command: updateCommand,
      phaseCodec: updatePhaseCodec,
      prepare: async () => {
        forgedPrepareCalls += 1;
        throw new Error("forged terminal must stop before prepare");
      },
      apply: async () => {
        forgedApplyCalls += 1;
        throw new Error("forged terminal must stop before apply");
      },
    })).rejects.toMatchObject({ code: "STORAGE_CORRUPT" });
    expect(forgedPrepareCalls).toBe(0);
    expect(forgedApplyCalls).toBe(0);
  });

  it("CASE-15 site matrix: non-resource Runtime conflicts do not Admin-map", async () => {
    mark("CASE-15");
    const invalid = FIXTURE.invalidCases.find((row) => row.caseId === "INV-12-ledger-get-revision-conflict")!;
    expect(invalid.expectedCode).toBe("STORAGE_CORRUPT");
    const base = makeStore();
    const store = {
      get: async (input: Parameters<typeof base.get>[0]) => {
        if (input.kind === "admin-mutation-receipt") {
          throw createRuntimeHostError("REVISION_CONFLICT", { currentRevision: 3 });
        }
        return base.get(input);
      },
      list: base.list.bind(base),
      commit: base.commit.bind(base),
    };
    const service = createAdminMutationService({
      owner: OWNER,
      resourceKind: KIND,
      deletePolicy: "preserve_frozen_snapshot",
      ledger: createAdminMutationLedger({ owner: OWNER, store: store as never }),
      store: store as never,
      clock: makeClock(),
      storedRecordCodec: createAdminStoredRecordCodec({
        kind: KIND,
        registrationVersion: 1,
        snapshotCodec: makeSnapshotStoreCodec(KIND),
        tombstoneCodec: makeTombstoneCodec(),
      }),
    });
    try {
      await service.create({
        resourceId: "resource-1",
        definition: makeDefinition("definition-a"),
        changedFieldsDigest: CHANGED,
        idempotencyKey: "key-create-1",
      });
      expect.fail("expected storage corrupt");
    } catch (error) {
      expect((error as { code: string }).code).toBe(invalid.expectedCode);
    }

    // Two finite adversarial durable-boundary probes: bad bytes never become an intent,
    // and a valid record under a drifted envelope owner never becomes a replay receipt.
    const hostileBase = makeStore();
    const hostileStore = {
      get: async (input: Parameters<typeof hostileBase.get>[0]) => {
        if (input.kind === "admin-mutation-receipt") {
          const hostile = bytesFromHex(CREATE_LEDGER!.expectedLedgerHexes[1]!);
          const last = hostile.byteLength - 1;
          if (last < 0) throw new Error("fixture committed ledger is unexpectedly empty");
          hostile[last] = (hostile[last] ?? 0) ^ 0x01;
          return input.codec.decode(hostile) as never;
        }
        return hostileBase.get(input);
      },
      list: hostileBase.list.bind(hostileBase),
      commit: hostileBase.commit.bind(hostileBase),
    };
    const hostile = makeService({ store: hostileStore as never, clock: makeClock(CREATE_CLOCK) }).service;
    await expect(hostile.create({
      resourceId: "resource-1",
      definition: makeDefinition("definition-a"),
      changedFieldsDigest: CHANGED,
      idempotencyKey: "key-create-1",
    })).rejects.toMatchObject({ code: "STORAGE_CORRUPT" });

    const ownerDriftBase = makeStore();
    const seed = makeService({ store: ownerDriftBase, clock: makeClock(CREATE_CLOCK) }).service;
    await seed.create({
      resourceId: "resource-1",
      definition: makeDefinition("definition-a"),
      changedFieldsDigest: CHANGED,
      idempotencyKey: "key-create-1",
    });
    const ownerDriftStore = {
      get: async (input: Parameters<typeof ownerDriftBase.get>[0]) => {
        const value = await ownerDriftBase.get(input);
        if (input.kind === "admin-mutation-receipt" && value) {
          return Object.freeze({
            ...value,
            ownerDigest: `sha256:${"0".repeat(64)}`,
          });
        }
        return value;
      },
      list: ownerDriftBase.list.bind(ownerDriftBase),
      commit: ownerDriftBase.commit.bind(ownerDriftBase),
    };
    const ownerDrift = makeService({ store: ownerDriftStore as never, clock: makeClock(CREATE_CLOCK) }).service;
    await expect(ownerDrift.create({
      resourceId: "resource-1",
      definition: makeDefinition("definition-a"),
      changedFieldsDigest: CHANGED,
      idempotencyKey: "key-create-1",
    })).rejects.toMatchObject({ code: "STORAGE_CORRUPT" });

    // Subcase: projection throw / illegal returns are fresh nonterminal CONTRACT_MISMATCH.
    // resource get may run; Clock / resource commit / ledger commit stay 0; ledger remains absent.
    const invalidReturns: readonly unknown[] = [
      "tombstoned",
      Promise.resolve("active"),
      "ready",
      null,
      undefined,
      1,
      { state: "active" },
    ];
    for (let index = 0; index < invalidReturns.length; index += 1) {
      const bad = invalidReturns[index];
      let clockCalls = 0;
      const phase = makePhaseProjection(() => bad as "active");
      const wrapped = wrapStore(makeStore());
      const service = makeService({
        store: wrapped.store,
        clock: Object.freeze({
          now: () => {
            clockCalls += 1;
            return CREATE_CLOCK;
          },
        }),
        stateProjection: phase.projection,
      }).service;
      await expect(service.create({
        resourceId: "resource-proj-bad",
        definition: makeDefinition("definition-a"),
        changedFieldsDigest: CHANGED,
        // Key must match closed ID pattern (no spaces/brackets from String(object)).
        idempotencyKey: `key-proj-bad-${index}`,
      })).rejects.toMatchObject({ code: "CONTRACT_MISMATCH" });
      expect(phase.calls).toBe(1);
      expect(clockCalls).toBe(0);
      expect(wrapped.spy.ledgerPrepare).toBe(0);
      expect(wrapped.spy.ledgerFinalize).toBe(0);
      expect(wrapped.spy.resourceCommit).toBe(0);
      expect(wrapped.spy.resourceGet).toBe(1);
      expect(wrapped.spy.ledgerGet).toBe(1);
    }

    {
      let clockCalls = 0;
      const phase = makePhaseProjection(() => {
        throw new Error("projection boom");
      });
      const wrapped = wrapStore(makeStore());
      const service = makeService({
        store: wrapped.store,
        clock: Object.freeze({
          now: () => {
            clockCalls += 1;
            return CREATE_CLOCK;
          },
        }),
        stateProjection: phase.projection,
      }).service;
      await expect(service.create({
        resourceId: "resource-proj-throw",
        definition: makeDefinition("definition-a"),
        changedFieldsDigest: CHANGED,
        idempotencyKey: "key-proj-throw",
      })).rejects.toMatchObject({ code: "CONTRACT_MISMATCH" });
      expect(phase.calls).toBe(1);
      expect(clockCalls).toBe(0);
      expect(wrapped.spy.ledgerPrepare).toBe(0);
      expect(wrapped.spy.resourceCommit).toBe(0);
    }

    // Malformed descriptor is factory-time ADMIN_INPUT_INVALID with zero I/O.
    const malformedDescriptors: readonly unknown[] = [
      null,
      undefined,
      "active",
      { projectState: "not-callable" },
      { projectState: () => "active", extra: true },
      Object.create(null),
      Object.defineProperty({}, "projectState", {
        enumerable: false,
        value: () => "active",
      }),
      Object.defineProperty({}, "projectState", {
        enumerable: true,
        get: () => () => "active",
      }),
    ];
    for (const malformed of malformedDescriptors) {
      const store = makeStore();
      let clockCalls = 0;
      const clock: ClockPort = Object.freeze({
        now: () => {
          clockCalls += 1;
          return CREATE_CLOCK;
        },
      });
      expect(() => createAdminMutationService({
        owner: OWNER,
        resourceKind: KIND,
        deletePolicy: "preserve_frozen_snapshot",
        ledger: createAdminMutationLedger({ owner: OWNER, store: store as never }),
        store: store as never,
        clock,
        storedRecordCodec: createAdminStoredRecordCodec({
          kind: KIND,
          registrationVersion: 1,
          snapshotCodec: makeSnapshotStoreCodec(KIND),
          tombstoneCodec: makeTombstoneCodec(),
        }),
        stateProjection: malformed as never,
      })).toThrow(expect.objectContaining({ code: "ADMIN_INPUT_INVALID" }));
      expect(clockCalls).toBe(0);
    }

    // Projection must only receive the detached immutable snapshot value. A
    // forged command definition passes the older command fence but must stop
    // before its raw value getter, Clock, or any durable write.
    {
      let forgedValueReads = 0;
      const validFingerprint = makeDefinition("definition-forged-create").definitionFingerprint;
      const forgedDefinition = Object.freeze(Object.create(null, {
        kind: { enumerable: true, value: KIND },
        schemaVersion: { enumerable: true, value: "1" },
        definitionFingerprint: { enumerable: true, value: validFingerprint },
        value: {
          enumerable: true,
          get: () => {
            forgedValueReads += 1;
            return Object.freeze({ label: "forged-create" });
          },
        },
      })) as unknown as CanonicalAdminDefinition<typeof KIND, DefValue>;
      const phase = makePhaseProjection(() => "active");
      let clockCalls = 0;
      const wrapped = wrapStore(makeStore());
      const service = makeService({
        store: wrapped.store,
        clock: Object.freeze({
          now: () => {
            clockCalls += 1;
            return CREATE_CLOCK;
          },
        }),
        stateProjection: phase.projection,
      }).service;
      await expect(service.create({
        resourceId: "resource-forged-create",
        definition: forgedDefinition,
        changedFieldsDigest: CHANGED,
        idempotencyKey: "key-forged-create",
      })).rejects.toMatchObject({ code: "CONTRACT_MISMATCH" });
      expect(forgedValueReads).toBe(0);
      expect(phase.calls).toBe(0);
      expect(clockCalls).toBe(0);
      expect(wrapped.spy.ledgerGet).toBe(1);
      expect(wrapped.spy.resourceGet).toBe(1);
      expect(wrapped.spy.ledgerPrepare).toBe(0);
      expect(wrapped.spy.ledgerFinalize).toBe(0);
      expect(wrapped.spy.resourceCommit).toBe(0);
      expect(wrapped.spy.commits).toEqual([]);
    }

    // Every malformed ready result closes before projection. Each subcase uses
    // a fresh update ledger key, so zero ledger commits proves it stays absent.
    {
      const base = makeStore();
      await makeService({ store: base, clock: makeClock(CREATE_CLOCK) }).service.create({
        resourceId: "resource-update-extra",
        definition: makeDefinition("definition-a"),
        changedFieldsDigest: CHANGED,
        idempotencyKey: "key-seed-update-extra",
      });
      const wrapped = wrapStore(base);
      const phase = makePhaseProjection(() => "active");
      let clockCalls = 0;
      const service = makeService({
        store: wrapped.store,
        clock: Object.freeze({
          now: () => {
            clockCalls += 1;
            return UPDATE_CLOCK;
          },
        }),
        stateProjection: phase.projection,
      }).service;
      const nextDefinition = makeDefinition("definition-update-extra");
      await expect(service.update({
        ref: { kind: KIND, id: "resource-update-extra", revision: 1 },
        expectedRevision: 1,
        typedPayloadFingerprint: nextDefinition.definitionFingerprint,
        changedFieldsDigest: CHANGED,
        idempotencyKey: "key-update-extra",
        prepareNextDefinition: async () => ({
          outcome: "ready",
          definition: nextDefinition,
          extra: true,
        } as never),
      })).rejects.toMatchObject({ code: "CONTRACT_MISMATCH" });
      expect(phase.calls).toBe(0);
      expect(clockCalls).toBe(0);
      expect(wrapped.spy.ledgerGet).toBe(1);
      expect(wrapped.spy.resourceGet).toBe(1);
      expect(wrapped.spy.ledgerPrepare).toBe(0);
      expect(wrapped.spy.ledgerFinalize).toBe(0);
      expect(wrapped.spy.resourceCommit).toBe(0);
      expect(wrapped.spy.commits).toEqual([]);
    }

    {
      const base = makeStore();
      await makeService({ store: base, clock: makeClock(CREATE_CLOCK) }).service.create({
        resourceId: "resource-update-accessor",
        definition: makeDefinition("definition-a"),
        changedFieldsDigest: CHANGED,
        idempotencyKey: "key-seed-update-accessor",
      });
      const wrapped = wrapStore(base);
      const phase = makePhaseProjection(() => "active");
      let clockCalls = 0;
      let definitionReads = 0;
      const accessoredReady = Object.defineProperties({}, {
        outcome: { enumerable: true, value: "ready" },
        definition: {
          enumerable: true,
          get: () => {
            definitionReads += 1;
            return makeDefinition("definition-update-accessor");
          },
        },
      });
      const service = makeService({
        store: wrapped.store,
        clock: Object.freeze({
          now: () => {
            clockCalls += 1;
            return UPDATE_CLOCK;
          },
        }),
        stateProjection: phase.projection,
      }).service;
      await expect(service.update({
        ref: { kind: KIND, id: "resource-update-accessor", revision: 1 },
        expectedRevision: 1,
        typedPayloadFingerprint: makeDefinition("definition-update-accessor").definitionFingerprint,
        changedFieldsDigest: CHANGED,
        idempotencyKey: "key-update-accessor",
        prepareNextDefinition: async () => accessoredReady as never,
      })).rejects.toMatchObject({ code: "CONTRACT_MISMATCH" });
      expect(definitionReads).toBe(0);
      expect(phase.calls).toBe(0);
      expect(clockCalls).toBe(0);
      expect(wrapped.spy.ledgerGet).toBe(1);
      expect(wrapped.spy.resourceGet).toBe(1);
      expect(wrapped.spy.ledgerPrepare).toBe(0);
      expect(wrapped.spy.ledgerFinalize).toBe(0);
      expect(wrapped.spy.resourceCommit).toBe(0);
      expect(wrapped.spy.commits).toEqual([]);
    }

    {
      const base = makeStore();
      await makeService({ store: base, clock: makeClock(CREATE_CLOCK) }).service.create({
        resourceId: "resource-update-forged",
        definition: makeDefinition("definition-a"),
        changedFieldsDigest: CHANGED,
        idempotencyKey: "key-seed-update-forged",
      });
      let forgedValueReads = 0;
      const validFingerprint = makeDefinition("definition-forged-update").definitionFingerprint;
      const forgedDefinition = Object.freeze(Object.create(null, {
        kind: { enumerable: true, value: KIND },
        schemaVersion: { enumerable: true, value: "1" },
        definitionFingerprint: { enumerable: true, value: validFingerprint },
        value: {
          enumerable: true,
          get: () => {
            forgedValueReads += 1;
            return Object.freeze({ label: "forged-update" });
          },
        },
      })) as unknown as CanonicalAdminDefinition<typeof KIND, DefValue>;
      const wrapped = wrapStore(base);
      const phase = makePhaseProjection(() => "active");
      let clockCalls = 0;
      const service = makeService({
        store: wrapped.store,
        clock: Object.freeze({
          now: () => {
            clockCalls += 1;
            return UPDATE_CLOCK;
          },
        }),
        stateProjection: phase.projection,
      }).service;
      await expect(service.update({
        ref: { kind: KIND, id: "resource-update-forged", revision: 1 },
        expectedRevision: 1,
        typedPayloadFingerprint: validFingerprint,
        changedFieldsDigest: CHANGED,
        idempotencyKey: "key-update-forged",
        prepareNextDefinition: async () => ({
          outcome: "ready",
          definition: forgedDefinition,
        }),
      })).rejects.toMatchObject({ code: "CONTRACT_MISMATCH" });
      expect(forgedValueReads).toBe(0);
      expect(phase.calls).toBe(0);
      expect(clockCalls).toBe(0);
      expect(wrapped.spy.ledgerGet).toBe(1);
      expect(wrapped.spy.resourceGet).toBe(1);
      expect(wrapped.spy.ledgerPrepare).toBe(0);
      expect(wrapped.spy.ledgerFinalize).toBe(0);
      expect(wrapped.spy.resourceCommit).toBe(0);
      expect(wrapped.spy.commits).toEqual([]);
    }
  });

  it("CASE-16 update revision max rejected before clock/ledger", async () => {
    mark("CASE-16");
    const invalid = FIXTURE.invalidCases.find((row) => row.caseId === "INV-11-revision-max")!;
    try {
      canonicalizeAdminUpdateCommand({
        owner: OWNER,
        resourceKind: KIND,
        ref: { kind: KIND, id: "resource-1", revision: 2_147_483_647 },
        expectedRevision: 2_147_483_647,
        typedPayloadFingerprint: CHANGED,
        changedFieldsDigest: CHANGED,
        deletePolicy: "preserve_frozen_snapshot",
        idempotencyKey: "key-max",
      });
      expect.fail("expected reject");
    } catch (error) {
      expect((error as { code: string }).code).toBe(invalid.expectedCode);
    }
  });

  it("CASE-17 source scan + prior 16 cases + placeholder scan zero", async () => {
    mark("CASE-17");
    assertNoPlaceholderLiterals();
    const commandsSrc = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../../src/admin/core/domain/commands.ts"),
      "utf8",
    );
    const mutationSrc = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../../src/admin/core/application/mutation-service.ts"),
      "utf8",
    );
    expect(commandsSrc).toMatch(/sha256Digest/);
    expect(mutationSrc).toMatch(/createAdminMutationLedger/);
    expect(mutationSrc).not.toMatch(/Date\.now|Math\.random|node:crypto/);
    // Public create/update method inputs must not accept state/projection/Store/owner overrides.
    expect(mutationSrc).toMatch(
      /create\(input: Readonly<\{\s*resourceId: string;\s*definition: CanonicalAdminDefinition<K, T>;\s*changedFieldsDigest: AdminMutationDigest;\s*idempotencyKey: string;\s*\}>/,
    );
    expect(mutationSrc).toMatch(
      /update\(input: Readonly<\{\s*ref: ExactRef<K>;\s*expectedRevision: number;\s*typedPayloadFingerprint: AdminMutationDigest;\s*changedFieldsDigest: AdminMutationDigest;\s*idempotencyKey: string;\s*prepareNextDefinition/,
    );
    expect(mutationSrc).not.toMatch(
      /create\(input: Readonly<\{[^}]*\b(state|stateProjection|store|owner)\b/,
    );
    expect(mutationSrc).not.toMatch(
      /update\(input: Readonly<\{[^}]*\b(state|stateProjection|store|owner)\b/,
    );
    // No second ledger / state cache / Map as mutation owner.
    expect(mutationSrc).not.toMatch(/\bnew Map\b|\bWeakMap\b|\bMap</);
    expect(mutationSrc).toMatch(/stateProjection\?: AdminMutationStateProjection<T>/);
    expect(mutationSrc).toMatch(/projectLiveSnapshotState/);
    for (let index = 1; index <= 16; index += 1) {
      expect(executedCases.has(`CASE-${String(index).padStart(2, "0")}`)).toBe(true);
    }
  });
});
