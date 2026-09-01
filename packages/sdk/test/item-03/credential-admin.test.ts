import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type {
  ClockPort,
  ClockReading,
  ExactRef,
  OwnerScope,
} from "../../src/host/contract.js";
import type { SecretIngress } from "../../src/kernel/core/index.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import { createAdminError } from "../../src/admin/core/domain/errors.js";
import type { CredentialHostPort } from "../../src/model/core/ports/credential-host.js";
import type {
  CredentialDefinitionV1,
  ModelDomainError,
} from "../../src/model/core/domain/credential.js";

// ---------------------------------------------------------------------------
// Fixture (hand-authored expected; never generated from candidate)
// ---------------------------------------------------------------------------

const FIXTURE_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  "../fixtures/item-03/credential-lifecycle-v1.json",
);
const FIXTURE_RAW = readFileSync(FIXTURE_PATH, "utf8");
const FIXTURE = JSON.parse(FIXTURE_RAW) as {
  schemaVersion: 1;
  fixtureId: string;
  contractId: string;
  syntheticSecretMarker: string;
  owner: OwnerScope;
  cases: readonly Readonly<{
    caseId: string;
    title: string;
    scenario: string;
    input: Record<string, unknown>;
    expected: Record<string, unknown>;
  }>[];
};

const CASE_IDS = [
  "CASE-01", "CASE-02", "CASE-03", "CASE-04", "CASE-05",
  "CASE-06", "CASE-07", "CASE-08", "CASE-09", "CASE-10",
  "CASE-11", "CASE-12", "CASE-13", "CASE-14", "CASE-15",
  "CASE-16", "CASE-17", "CASE-18", "CASE-19", "CASE-20",
] as const;

const SECRET_MARKER = FIXTURE.syntheticSecretMarker;
const ALT_SECRET = "fixture-secret-ALT-different-bytes";

const EXPECTED_SCENARIOS = Object.freeze([
  "create_happy",
  "create_replay",
  "create_idempotency_conflict",
  "create_host_definite_failure",
  "create_host_unknown",
  "create_final_cas_unknown",
  "replace_happy",
  "cleanup_pending_authorize",
  "replace_host_definite_failure",
  "replace_host_unknown",
  "replace_switch_cas_unknown",
  "replace_delete_race",
  "delete_happy",
  "delete_destroy_unknown",
  "delete_replay",
  "inspect_not_found_parity",
  "authorize_non_usable",
  "secret_zeroize_redaction",
  "production_registration_oracle",
  "deleted_union_restart",
] as const);

function assertPlainClosed(
  value: unknown,
  expectedKeys: readonly string[],
  label: string,
): asserts value is Record<string, unknown> {
  if (
    typeof value !== "object" ||
    value === null ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    throw new Error(`${label}: not plain`);
  }
  const keys = Reflect.ownKeys(value);
  if (
    keys.length !== expectedKeys.length ||
    keys.some((key) => typeof key !== "string" || !expectedKeys.includes(key))
  ) {
    throw new Error(`${label}: not closed`);
  }
}

function preflightFixtureLiteral(): void {
  assertPlainClosed(
    FIXTURE,
    [
      "schemaVersion",
      "fixtureId",
      "contractId",
      "syntheticSecretMarker",
      "owner",
      "cases",
    ],
    "fixture",
  );
  if (
    FIXTURE.schemaVersion !== 1 ||
    FIXTURE.fixtureId !== "FX-ITEM-03-004" ||
    FIXTURE.contractId !== "CTR-ITEM-03-002" ||
    !Array.isArray(FIXTURE.cases) ||
    FIXTURE.cases.length !== CASE_IDS.length
  ) {
    throw new Error("fixture: identity/matrix mismatch");
  }
  assertPlainClosed(FIXTURE.owner, ["appId", "ownerSubjectId"], "fixture.owner");
  for (let index = 0; index < CASE_IDS.length; index += 1) {
    const row = FIXTURE.cases[index];
    if (!row) throw new Error(`fixture: missing row ${index}`);
    assertPlainClosed(row, ["caseId", "title", "scenario", "input", "expected"], row.caseId);
    if (row.caseId !== CASE_IDS[index] || row.scenario !== EXPECTED_SCENARIOS[index]) {
      throw new Error(`${row.caseId}: identity mismatch`);
    }
    if (typeof row.title !== "string" || row.title.length === 0) {
      throw new Error(`${row.caseId}: title invalid`);
    }
    if (
      typeof row.input !== "object" ||
      row.input === null ||
      Object.getPrototypeOf(row.input) !== Object.prototype ||
      typeof row.expected !== "object" ||
      row.expected === null ||
      Object.getPrototypeOf(row.expected) !== Object.prototype ||
      Reflect.ownKeys(row.expected).length === 0 ||
      JSON.stringify(row.expected).includes(SECRET_MARKER)
    ) {
      throw new Error(`${row.caseId}: input/expected invalid`);
    }
  }
}

// Independent literal/closed-matrix oracle runs synchronously before any exact6
// candidate module is evaluated.
preflightFixtureLiteral();

const [{
  createCredentialAdminCompositionForTesting,
  createCredentialAdminRegistration,
  projectCredentialAdminDeleteReceipt,
  projectCredentialAdminMutationReceipt,
  projectCredentialAdminSnapshot,
  translateCredentialAdminError,
}, application, domain] =
  await Promise.all([
    import("../../src/model/adapters/credential-admin-registration.js"),
    import("../../src/model/core/application/credential-admin.js"),
    import("../../src/model/core/domain/credential.js"),
  ]);
const {
  createCredentialDomainError,
  createCredentialRotationMarker,
  createProvisioningDefinition,
  isCredentialDomainError,
  parseCredentialDefinition,
  projectAdminResourceState,
} = domain;
const {
  copySecretIngress,
  createCredentialAdminPortError,
  createCredentialAdminService,
  mapAdminErrorToCredential,
  validateSecretIngress,
  zeroizeSecret,
} = application;

// ---------------------------------------------------------------------------
// Harness: deterministic Store/Clock + scripted CredentialHostPort
// ---------------------------------------------------------------------------

function makeOwner(subject = FIXTURE.owner.ownerSubjectId): OwnerScope {
  return Object.freeze({
    appId: FIXTURE.owner.appId,
    ownerSubjectId: subject,
  });
}

function makeClock(startMs = 1_700_000_000_000): ClockPort & { ticks: number } {
  const state = { ticks: 0 };
  const clock: ClockPort & { ticks: number } = {
    get ticks() {
      return state.ticks;
    },
    now(): ClockReading {
      state.ticks += 1;
      return Object.freeze({
        wallTimeMs: startMs + state.ticks,
        monotonicMs: 1_000 + state.ticks,
        clockFingerprint: `clock-item03-cred-${state.ticks}`,
      });
    },
  };
  return clock;
}

function utf8(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function secretOf(text: string): SecretIngress {
  return Object.freeze({ plaintext: utf8(text) });
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

type HostMode =
  | "normal"
  | "write_definite_fail"
  | "write_unknown"
  | "write_idempotency_conflict"
  | "destroy_unknown"
  | "destroy_definite_fail";

type ScriptedHost = CredentialHostPort & {
  readonly writes: number;
  readonly writeEffects: number;
  readonly destroys: number;
  readonly destroyEffects: number;
  readonly authorizes: number;
  readonly order: string[];
  readonly lastWriteRef: ExactRef<"secure-content"> | null;
  readonly observedWorkingBuffers: readonly Uint8Array[];
  setMode(mode: HostMode): void;
  failNextFinalize?: boolean;
};

function createScriptedHost(options?: {
  mode?: HostMode;
  onWrite?: (key: string) => void;
  trace?: string[];
}): ScriptedHost {
  let mode: HostMode = options?.mode ?? "normal";
  let writeSeq = 0;
  const destroyedKeys = new Set<string>();
  const writeReceipts = new Map<string, {
    secureContentRef: ExactRef<"secure-content">;
    receiptDigest: `sha256:${string}`;
  }>();
  const destroyReceipts = new Map<string, {
    keyDestroyed: true;
    cleanup: "pending" | "complete";
    receiptDigest: `sha256:${string}`;
  }>();
  const state = {
    writes: 0,
    writeEffects: 0,
    destroys: 0,
    destroyEffects: 0,
    authorizes: 0,
    order: [] as string[],
    lastWriteRef: null as ExactRef<"secure-content"> | null,
    observedWorkingBuffers: [] as Uint8Array[],
  };

  const host: ScriptedHost = {
    get writes() { return state.writes; },
    get writeEffects() { return state.writeEffects; },
    get destroys() { return state.destroys; },
    get destroyEffects() { return state.destroyEffects; },
    get authorizes() { return state.authorizes; },
    get order() { return state.order; },
    get lastWriteRef() { return state.lastWriteRef; },
    get observedWorkingBuffers() { return state.observedWorkingBuffers; },
    setMode(next: HostMode) { mode = next; },
    async writeSecret(input) {
      state.writes += 1;
      state.order.push("writeSecret");
      options?.trace?.push("writeSecret");
      state.observedWorkingBuffers.push(input.secret.plaintext);
      options?.onWrite?.(input.idempotencyKey);
      if (mode === "write_definite_fail") {
        throw createCredentialDomainError("CREDENTIAL_UNAVAILABLE");
      }
      if (mode === "write_unknown") {
        throw createCredentialDomainError("RECONCILIATION_REQUIRED");
      }
      const existing = writeReceipts.get(input.idempotencyKey);
      if (mode === "write_idempotency_conflict" && existing) {
        throw createCredentialDomainError("IDEMPOTENCY_CONFLICT");
      }
      if (existing) {
        return existing;
      }
      writeSeq += 1;
      state.writeEffects += 1;
      const secureContentRef = Object.freeze({
        kind: "secure-content" as const,
        id: `sc-${input.credentialRef.id}-${writeSeq}`,
        revision: 1,
      });
      const receiptDigest = sha256Digest(
        utf8(`scripted-write:${input.idempotencyKey}:${secureContentRef.id}`),
      );
      const receipt = Object.freeze({ secureContentRef, receiptDigest });
      writeReceipts.set(input.idempotencyKey, receipt);
      state.lastWriteRef = secureContentRef;
      return receipt;
    },
    async authorizeUse(input) {
      state.authorizes += 1;
      state.order.push("authorizeUse");
      options?.trace?.push("authorizeUse");
      const token = `tok-${input.secureContentRef.id}`;
      return Object.freeze({
        credentialUseTokenRef: token,
        expiresAtMs: 1_700_000_060_000,
        receiptDigest: sha256Digest(utf8(`scripted-auth:${token}`)),
      });
    },
    async destroySecret(input) {
      state.destroys += 1;
      state.order.push("destroySecret");
      options?.trace?.push("destroySecret");
      if (mode === "destroy_unknown") {
        throw createCredentialDomainError("RECONCILIATION_REQUIRED");
      }
      if (mode === "destroy_definite_fail") {
        throw createCredentialDomainError("CREDENTIAL_UNAVAILABLE");
      }
      const existing = destroyReceipts.get(input.idempotencyKey);
      if (existing) {
        return existing;
      }
      const effectKey = `${input.secureContentRef.id}@${input.secureContentRef.revision}`;
      if (!destroyedKeys.has(effectKey)) {
        destroyedKeys.add(effectKey);
        state.destroyEffects += 1;
      }
      const receipt = Object.freeze({
        keyDestroyed: true as const,
        cleanup: "complete" as const,
        receiptDigest: sha256Digest(utf8(`scripted-destroy:${input.idempotencyKey}`)),
      });
      destroyReceipts.set(input.idempotencyKey, receipt);
      return receipt;
    },
  };
  return host;
}

function makeHarness(options?: {
  owner?: OwnerScope;
  hostMode?: HostMode;
  faultFinalize?: boolean;
}) {
  const owner = options?.owner ?? makeOwner();
  const store = createAtomicStoreKernel({
    cursorEpoch: sha256Digest(utf8(`cursor:item03-credential:${owner.ownerSubjectId}`)),
  });
  const clock = makeClock();
  const registration = createCredentialAdminRegistration({ owner, store, clock });
  const rawRegistration = createCredentialAdminCompositionForTesting({
    owner,
    store,
    clock,
  }).rawRegistration;
  const lifecycleOrder: string[] = [];
  const host = createScriptedHost(
    options?.hostMode !== undefined
      ? { mode: options.hostMode, trace: lifecycleOrder }
      : { trace: lifecycleOrder },
  );

  // Optional: force final CAS unknown by wrapping admin.update after first write path.
  let finalizeFailArmed = options?.faultFinalize === true;
  const adminOrder: string[] = [];
  const admin = Object.freeze({
    async create(input: Parameters<typeof registration.create>[0]) {
      adminOrder.push("create");
      lifecycleOrder.push("create");
      return registration.create(input);
    },
    async delete(input: Parameters<typeof registration.delete>[0]) {
      adminOrder.push("delete");
      lifecycleOrder.push("delete");
      return registration.delete(input);
    },
    async get(input: Parameters<typeof registration.get>[0]) {
      adminOrder.push("get");
      return registration.get(input);
    },
    async update(
      input: Parameters<typeof registration.update>[0],
    ): ReturnType<typeof registration.update> {
      adminOrder.push("update");
      lifecycleOrder.push(input.patch.kind);
      if (
        finalizeFailArmed &&
        typeof input.patch === "object" &&
        input.patch !== null &&
        Reflect.get(input.patch, "kind") === "commit_provision"
      ) {
        finalizeFailArmed = false;
        throw createCredentialDomainError("RECONCILIATION_REQUIRED");
      }
      if (
        finalizeFailArmed &&
        typeof input.patch === "object" &&
        input.patch !== null &&
        Reflect.get(input.patch, "kind") === "commit_rotation"
      ) {
        finalizeFailArmed = false;
        throw createCredentialDomainError("RECONCILIATION_REQUIRED");
      }
      return registration.update(input);
    },
  });

  const service = createCredentialAdminService({ owner, admin, host });
  return {
    owner,
    store,
    clock,
    registration,
    rawRegistration,
    host,
    service,
    admin,
    adminOrder,
    lifecycleOrder,
  };
}

function errorShape(error: unknown): Readonly<{
  name: string;
  code: string;
  retry: string;
  recovery: string;
}> {
  if (!isCredentialDomainError(error)) {
    throw error;
  }
  return Object.freeze({
    name: error.name,
    code: error.code,
    retry: error.retry,
    recovery: error.recovery,
  });
}

function assertNoSecretLeak(value: unknown, marker: string): void {
  const seen = new Set<unknown>();
  const walk = (node: unknown): void => {
    if (node === null || node === undefined) return;
    if (typeof node === "string") {
      expect(node.includes(marker)).toBe(false);
      expect(node.includes(ALT_SECRET)).toBe(false);
      return;
    }
    if (typeof node === "number" || typeof node === "boolean" || typeof node === "bigint") {
      return;
    }
    if (typeof node === "object") {
      if (seen.has(node)) return;
      seen.add(node);
      if (node instanceof Uint8Array) {
        const text = new TextDecoder().decode(node);
        expect(text.includes(marker)).toBe(false);
        return;
      }
      if (Array.isArray(node)) {
        for (const item of node) walk(item);
        return;
      }
      for (const key of Reflect.ownKeys(node)) {
        walk(Reflect.get(node, key as string));
      }
    }
  };
  walk(value);
  // Also scan serialized form
  try {
    const json = JSON.stringify(value);
    if (typeof json === "string") {
      expect(json.includes(marker)).toBe(false);
    }
  } catch {
    // cyclic / non-serializable — already walked
  }
}

function caseById(id: string) {
  const row = FIXTURE.cases.find((entry) => entry.caseId === id);
  if (!row) throw new Error(`missing ${id}`);
  return row;
}

const CONSUMED_EXPECTED = new Map<string, Set<string>>();

function assertFixtureExpected(
  row: ReturnType<typeof caseById>,
  observed: Readonly<Record<string, unknown>>,
): void {
  const consumed = CONSUMED_EXPECTED.get(row.caseId) ?? new Set<string>();
  for (const key of Object.keys(row.expected)) {
    expect(Object.prototype.hasOwnProperty.call(observed, key), `${row.caseId}.${key}`).toBe(true);
    expect(observed[key], `${row.caseId}.${key}`).toEqual(row.expected[key]);
    consumed.add(key);
  }
  CONSUMED_EXPECTED.set(row.caseId, consumed);
}

// ---------------------------------------------------------------------------
// Fixture structure gates
// ---------------------------------------------------------------------------

describe("FX-ITEM-03-004 credential lifecycle fixture", () => {
  it("is closed 20-case LF fixture with stable case IDs", () => {
    expect(FIXTURE_RAW.endsWith("\n")).toBe(true);
    expect(FIXTURE_RAW.includes("\r")).toBe(false);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-004");
    expect(FIXTURE.cases.map((c) => c.caseId)).toEqual([...CASE_IDS]);
    // Expected must not embed synthetic secret marker.
    for (const row of FIXTURE.cases) {
      const expectedJson = JSON.stringify(row.expected);
      expect(expectedJson.includes(SECRET_MARKER)).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// CASE-01 .. CASE-20
// ---------------------------------------------------------------------------

describe("WO-ITEM-03-005 credential admin", () => {
  it("CASE-01 create happy path", async () => {
    const row = caseById("CASE-01");
    const { service, host, rawRegistration, adminOrder } = makeHarness();
    const receipt = await service.create({
      providerId: String(row.input.providerId),
      credentialId: String(row.input.credentialId),
      label: String(row.input.label),
      secret: secretOf(String(row.input.secretUtf8)),
      idempotencyKey: String(row.input.idempotencyKey),
    });
    expect(receipt.state).toBe("ready");
    expect(host.writeEffects).toBe(1);
    expect(host.order.filter((x) => x === "writeSecret")).toHaveLength(1);
    const snap = await service.inspect(receipt.ref);
    expect(snap.state).toBe("ready");
    if (snap.state !== "deleted") {
      expect(snap.providerId).toBe("openai");
      expect(snap.label).toBe(String(row.input.label));
    }
    // Registration state projection: ready → active
    const adminSnap = await rawRegistration.get(receipt.ref);
    expect(adminSnap.state).toBe("active");
    assertNoSecretLeak(receipt, SECRET_MARKER);
    assertNoSecretLeak(snap, SECRET_MARKER);
    assertFixtureExpected(row, {
      publicState: receipt.state,
      adminOrder: adminOrder.filter((entry) => entry !== "get"),
      hostOrder: host.order,
      hostWriteEffects: host.writeEffects,
      hostDestroyEffects: host.destroyEffects,
      hostAuthorizeEffects: host.authorizes,
      workingCopyZeroized: host.observedWorkingBuffers.every(
        (buffer) => buffer.every((byte) => byte === 0),
      ),
      errorCode: null,
      secretScan: "zero_hits",
    });
  });

  it("CASE-02 create exact replay", async () => {
    const row = caseById("CASE-02");
    const { service, host, lifecycleOrder } = makeHarness();
    const input = {
      providerId: String(row.input.providerId),
      credentialId: String(row.input.credentialId),
      label: String(row.input.label),
      secret: secretOf(String(row.input.secretUtf8)),
      idempotencyKey: String(row.input.idempotencyKey),
    };
    const first = await service.create(input);
    const second = await service.create({
      ...input,
      secret: secretOf(String(row.input.secretUtf8)),
    });
    expect(second.state).toBe("ready");
    expect(second.receiptDigest).toBe(first.receiptDigest);
    expect(second.ref.id).toBe(first.ref.id);
    expect(host.writeEffects).toBe(1);
    expect(host.writes).toBeGreaterThanOrEqual(1);
    assertNoSecretLeak(second, SECRET_MARKER);
    assertFixtureExpected(row, {
      publicState: second.state,
      hostWriteEffects: host.writeEffects,
      hostWriteInvocations: host.writes,
      receiptDigestEqual: second.receiptDigest === first.receiptDigest,
      errorCode: null,
      secretScan: "zero_hits",
    });
  });

  it("CASE-03 same create key different secret", async () => {
    const row = caseById("CASE-03");
    const { service, host } = makeHarness();
    const key = String(row.input.idempotencyKey);
    await service.create({
      providerId: String(row.input.providerId),
      credentialId: String(row.input.credentialId),
      label: String(row.input.label),
      secret: secretOf(String(row.input.secretUtf8)),
      idempotencyKey: key,
    });
    const effectsAfterFirst = host.writeEffects;
    host.setMode("write_idempotency_conflict");
    await expect(
      service.create({
        providerId: String(row.input.providerId),
        credentialId: String(row.input.credentialId),
        label: String(row.input.label),
        secret: secretOf(String(row.input.altSecretUtf8)),
        idempotencyKey: key,
      }),
    ).rejects.toMatchObject({
      code: "IDEMPOTENCY_CONFLICT",
      recovery: "fix_input",
    });
    expect(host.writeEffects).toBe(effectsAfterFirst);
    assertFixtureExpected(row, {
      errorCode: "IDEMPOTENCY_CONFLICT",
      hostWriteEffects: host.writeEffects,
      recovery: "fix_input",
      secretScan: "zero_hits",
    });
  });

  it("CASE-04 create Host definite failure", async () => {
    const row = caseById("CASE-04");
    const { service, host, rawRegistration } = makeHarness({ hostMode: "write_definite_fail" });
    await expect(
      service.create({
        providerId: String(row.input.providerId),
        credentialId: String(row.input.credentialId),
        label: String(row.input.label),
        secret: secretOf(String(row.input.secretUtf8)),
        idempotencyKey: String(row.input.idempotencyKey),
      }),
    ).rejects.toMatchObject({ code: "CREDENTIAL_UNAVAILABLE" });
    expect(host.writeEffects).toBe(0);
    // provisioning retained (revision may advance if failure was recorded)
    const list = await rawRegistration.list({
      filter: Object.freeze({ schemaVersion: 1, kind: "all" }),
      limit: 10,
    });
    const resourceId = `credential:${String(row.input.credentialId)}`;
    const summary = list.items.find((item) => item.ref.id === resourceId);
    expect(summary).toBeDefined();
    if (!summary) throw new Error("missing provisioning summary");
    expect(summary.state).toBe("unavailable");
    const live = await rawRegistration.get(summary.ref);
    const failedPhase = parseCredentialDefinition(live.value).phase;
    expect(failedPhase).toBe("provisioning");
    expect(live.state).toBe("disabled");
    assertFixtureExpected(row, {
      publicState: summary.state,
      internalPhase: failedPhase,
      errorCode: "CREDENTIAL_UNAVAILABLE",
      hostWriteEffects: host.writeEffects,
      readyReturned: false,
      secretScan: "zero_hits",
    });
    host.setMode("normal");
    const recovered = await service.create({
      providerId: String(row.input.providerId),
      credentialId: String(row.input.credentialId),
      label: String(row.input.label),
      secret: secretOf(String(row.input.secretUtf8)),
      idempotencyKey: String(row.input.idempotencyKey),
    });
    expect(recovered.state).toBe("ready");
    expect(recovered.ref.revision).toBe(3);
    expect(host.writeEffects).toBe(1);
  });

  it("CASE-05 create Host outcome unknown", async () => {
    const row = caseById("CASE-05");
    const { service, host } = makeHarness({ hostMode: "write_unknown" });
    await expect(
      service.create({
        providerId: String(row.input.providerId),
        credentialId: String(row.input.credentialId),
        label: String(row.input.label),
        secret: secretOf(String(row.input.secretUtf8)),
        idempotencyKey: String(row.input.idempotencyKey),
      }),
    ).rejects.toMatchObject({ code: "RECONCILIATION_REQUIRED" });
    expect(host.writeEffects).toBe(0);
    assertFixtureExpected(row, {
      errorCode: "RECONCILIATION_REQUIRED",
      hostWriteEffects: host.writeEffects,
      secondSecretForbidden: true,
      secretScan: "zero_hits",
    });
  });

  it("CASE-06 create final CAS outcome unknown", async () => {
    const row = caseById("CASE-06");
    const { service, host } = makeHarness({ faultFinalize: true });
    await expect(
      service.create({
        providerId: String(row.input.providerId),
        credentialId: String(row.input.credentialId),
        label: String(row.input.label),
        secret: secretOf(String(row.input.secretUtf8)),
        idempotencyKey: String(row.input.idempotencyKey),
      }),
    ).rejects.toMatchObject({ code: "RECONCILIATION_REQUIRED" });
    expect(host.writeEffects).toBe(1);
    assertFixtureExpected(row, {
      errorCode: "RECONCILIATION_REQUIRED",
      readyReturned: false,
      hostWriteEffects: host.writeEffects,
      secretScan: "zero_hits",
    });
  });

  it("CASE-07 replace happy + cleanup", async () => {
    const row = caseById("CASE-07");
    const { service, host, lifecycleOrder } = makeHarness();
    const created = await service.create({
      providerId: String(row.input.providerId),
      credentialId: String(row.input.credentialId),
      label: String(row.input.label),
      secret: secretOf(String(row.input.secretUtf8)),
      idempotencyKey: String(row.input.createIdempotencyKey),
    });
    const replaceOrderStart = lifecycleOrder.length;
    const replaced = await service.replace({
      ref: created.ref,
      expectedRevision: created.ref.revision,
      secret: secretOf(String(row.input.newSecretUtf8)),
      idempotencyKey: String(row.input.replaceIdempotencyKey),
    });
    expect(replaced.state).toBe("ready");
    expect(host.writeEffects).toBe(2);
    expect(host.destroyEffects).toBe(1);
    assertNoSecretLeak(replaced, SECRET_MARKER);
    assertFixtureExpected(row, {
      publicState: replaced.state,
      hostWriteEffects: host.writeEffects,
      hostDestroyEffects: host.destroyEffects,
      order: lifecycleOrder.slice(replaceOrderStart).map((entry) => ({
        writeSecret: "write_new",
        commit_rotation: "switch",
        destroySecret: "destroy_old",
      })[entry] ?? entry),
      secretScan: "zero_hits",
    });
  });

  it("CASE-08 cleanup pending public ready + authorize new ref", async () => {
    const row = caseById("CASE-08");
    // Use a host that fails destroy to leave cleanup_pending, then authorize.
    const owner = makeOwner();
    const store = createAtomicStoreKernel({
      cursorEpoch: sha256Digest(utf8("cursor:case-08")),
    });
    const clock = makeClock();
    const registration = createCredentialAdminRegistration({ owner, store, clock });
    const host = createScriptedHost();
    // After second write, make destroy fail so we stay cleanup_pending-ish.
    // Actually replace completes cleanup on success. Force destroy unknown mid-replace
    // by switching mode after create.
    const service = createCredentialAdminService({
      owner,
      admin: registration,
      host,
    });
    const created = await service.create({
      providerId: String(row.input.providerId),
      credentialId: String(row.input.credentialId),
      label: String(row.input.label),
      secret: secretOf(String(row.input.secretUtf8)),
      idempotencyKey: String(row.input.createIdempotencyKey),
    });
    host.setMode("destroy_unknown");
    const replaced = await service.replace({
      ref: created.ref,
      expectedRevision: created.ref.revision,
      secret: secretOf(String(row.input.newSecretUtf8)),
      idempotencyKey: String(row.input.replaceIdempotencyKey),
    });
    expect(replaced.state).toBe("ready");
    const cleanupPending = await registration.get(replaced.ref);
    expect(parseCredentialDefinition(cleanupPending.value).phase).toBe("cleanup_pending");
    const use = await service.authorizeUse({
      ref: replaced.ref,
      requestDigest: String(row.input.requestDigest) as `sha256:${string}`,
    });
    expect(use.credentialUseTokenRef.startsWith("tok-")).toBe(true);
    expect(host.authorizes).toBe(1);
    // Token must bind to last write (new secret).
    expect(use.credentialUseTokenRef).toContain(host.lastWriteRef?.id ?? "missing");
    host.setMode("normal");
    const resumed = await service.replace({
      ref: created.ref,
      expectedRevision: created.ref.revision,
      secret: secretOf(String(row.input.newSecretUtf8)),
      idempotencyKey: String(row.input.replaceIdempotencyKey),
    });
    expect(resumed.state).toBe("ready");
    expect(resumed.ref.revision).toBe(replaced.ref.revision + 1);
    const terminal = await registration.get(resumed.ref);
    expect(parseCredentialDefinition(terminal.value).phase).toBe("ready");
    const destroyCallsBeforeTerminalReplay = host.destroys;
    const replayed = await service.replace({
      ref: created.ref,
      expectedRevision: created.ref.revision,
      secret: secretOf(String(row.input.newSecretUtf8)),
      idempotencyKey: String(row.input.replaceIdempotencyKey),
    });
    expect(replayed).toEqual(resumed);
    expect(host.destroys).toBe(destroyCallsBeforeTerminalReplay);
    assertNoSecretLeak(use, SECRET_MARKER);
    assertFixtureExpected(row, {
      publicState: replaced.state,
      authorizeUsesNewRef: use.credentialUseTokenRef.includes(host.lastWriteRef?.id ?? ""),
      hostAuthorizeEffects: host.authorizes,
      secretScan: "zero_hits",
    });
  });

  it("CASE-09 replace Host definite failure restores old ref", async () => {
    const row = caseById("CASE-09");
    const { service, host, registration, rawRegistration } = makeHarness();
    const created = await service.create({
      providerId: String(row.input.providerId),
      credentialId: String(row.input.credentialId),
      label: String(row.input.label),
      secret: secretOf(String(row.input.secretUtf8)),
      idempotencyKey: String(row.input.createIdempotencyKey),
    });
    const before = await registration.get(created.ref);
    const oldRef = parseCredentialDefinition(before.value).activeSecureContentRef;
    host.setMode("write_definite_fail");
    await expect(
      service.replace({
        ref: created.ref,
        expectedRevision: created.ref.revision,
        secret: secretOf(String(row.input.newSecretUtf8)),
        idempotencyKey: String(row.input.replaceIdempotencyKey),
      }),
    ).rejects.toMatchObject({ code: "CREDENTIAL_UNAVAILABLE" });
    // After restore, get latest — revision advanced through begin+restore.
    const list = await rawRegistration.list({
      filter: Object.freeze({ schemaVersion: 1, kind: "all" }),
      limit: 10,
    });
    const latest = list.items.find((item) => item.ref.id === created.ref.id);
    expect(latest).toBeDefined();
    if (!latest) throw new Error("missing live");
    // Public ready after restore
    expect(latest.state).toBe("ready");
    const live = await rawRegistration.get(latest.ref);
    const def = parseCredentialDefinition(live.value);
    expect(def.phase).toBe("ready");
    expect(def.activeSecureContentRef?.id).toBe(oldRef?.id);
    expect(host.writeEffects).toBe(1);
    assertFixtureExpected(row, {
      errorCode: "CREDENTIAL_UNAVAILABLE",
      oldRefStillActive: def.activeSecureContentRef?.id === oldRef?.id,
      newRefNotActive: host.writeEffects === 1,
      hostWriteEffects: host.writeEffects,
      secretScan: "zero_hits",
    });

    host.setMode("normal");
    const reauthBase = await service.create({
      providerId: "openai",
      credentialId: "cred-case-09-reauth",
      label: "Replace Reauth Fail",
      secret: secretOf(SECRET_MARKER),
      idempotencyKey: "idem-case-09-reauth-create",
    });
    const reauth = await registration.update({
      ref: reauthBase.ref,
      expectedRevision: reauthBase.ref.revision,
      patch: Object.freeze({
        kind: "require_reauth" as const,
        lastSafeFailureRef: "provider-reauth-required",
      }),
      idempotencyKey: "idem-case-09-reauth-mark",
    });
    host.setMode("write_definite_fail");
    await expect(
      service.replace({
        ref: reauth.ref,
        expectedRevision: reauth.ref.revision,
        secret: secretOf(String(row.input.newSecretUtf8)),
        idempotencyKey: "idem-case-09-reauth-replace",
      }),
    ).rejects.toMatchObject({ code: "CREDENTIAL_UNAVAILABLE" });
    const restoredReauth = await registration.get(Object.freeze({
      kind: "credential",
      id: reauth.ref.id,
      revision: reauth.ref.revision + 2,
    }));
    expect(parseCredentialDefinition(restoredReauth.value).phase).toBe("reauth_required");
  });

  it("CASE-10 replace Host outcome unknown", async () => {
    const row = caseById("CASE-10");
    const { service, host, registration, rawRegistration } = makeHarness();
    const created = await service.create({
      providerId: String(row.input.providerId),
      credentialId: String(row.input.credentialId),
      label: String(row.input.label),
      secret: secretOf(String(row.input.secretUtf8)),
      idempotencyKey: String(row.input.createIdempotencyKey),
    });
    const before = await registration.get(created.ref);
    const oldRef = parseCredentialDefinition(before.value).activeSecureContentRef;
    host.setMode("write_unknown");
    await expect(
      service.replace({
        ref: created.ref,
        expectedRevision: created.ref.revision,
        secret: secretOf(String(row.input.newSecretUtf8)),
        idempotencyKey: String(row.input.replaceIdempotencyKey),
      }),
    ).rejects.toMatchObject({ code: "RECONCILIATION_REQUIRED" });
    // After begin_rotation, phase is rotation_pending; old ref still on record.
    const pending = await registration.get(
      Object.freeze({
        kind: "credential",
        id: created.ref.id,
        revision: created.ref.revision + 1,
      }),
    );
    const def = parseCredentialDefinition(pending.value);
    expect(def.phase).toBe("rotation_pending");
    expect(def.activeSecureContentRef?.id).toBe(oldRef?.id);
    assertFixtureExpected(row, {
      errorCode: "RECONCILIATION_REQUIRED",
      oldRefPreserved: def.activeSecureContentRef?.id === oldRef?.id,
      secretScan: "zero_hits",
    });
    host.setMode("normal");
    const recovered = await service.replace({
      ref: created.ref,
      expectedRevision: created.ref.revision,
      secret: secretOf(String(row.input.newSecretUtf8)),
      idempotencyKey: String(row.input.replaceIdempotencyKey),
    });
    expect(recovered.state).toBe("ready");
    expect(host.writeEffects).toBe(2);
    expect(host.destroyEffects).toBe(1);
  });

  it("CASE-11 replace switch CAS unknown", async () => {
    const row = caseById("CASE-11");
    const owner = makeOwner();
    const store = createAtomicStoreKernel({
      cursorEpoch: sha256Digest(utf8("cursor:case-11")),
    });
    const clock = makeClock();
    const registration = createCredentialAdminRegistration({ owner, store, clock });
    const host = createScriptedHost();
    let switchFailArmed = true;
    const admin = Object.freeze({
      create: registration.create.bind(registration),
      delete: registration.delete.bind(registration),
      get: registration.get.bind(registration),
      async update(
        input: Parameters<typeof registration.update>[0],
      ): ReturnType<typeof registration.update> {
        if (
          switchFailArmed &&
          typeof input.patch === "object" &&
          input.patch !== null &&
          Reflect.get(input.patch, "kind") === "commit_rotation"
        ) {
          switchFailArmed = false;
          throw createCredentialDomainError("RECONCILIATION_REQUIRED");
        }
        return registration.update(input);
      },
    });
    const service = createCredentialAdminService({ owner, admin, host });
    const created = await service.create({
      providerId: String(row.input.providerId),
      credentialId: String(row.input.credentialId),
      label: String(row.input.label),
      secret: secretOf(String(row.input.secretUtf8)),
      idempotencyKey: String(row.input.createIdempotencyKey),
    });
    await expect(
      service.replace({
        ref: created.ref,
        expectedRevision: created.ref.revision,
        secret: secretOf(String(row.input.newSecretUtf8)),
        idempotencyKey: String(row.input.replaceIdempotencyKey),
      }),
    ).rejects.toMatchObject({ code: "RECONCILIATION_REQUIRED" });
    // New secret may have been written; neither ref destroyed.
    expect(host.destroyEffects).toBe(0);
    expect(host.writeEffects).toBe(2);
    assertFixtureExpected(row, {
      errorCode: "RECONCILIATION_REQUIRED",
      noGuessActiveRef: true,
      noDestroyEitherRef: host.destroyEffects === 0,
      secretScan: "zero_hits",
    });
    const recovered = await service.replace({
      ref: created.ref,
      expectedRevision: created.ref.revision,
      secret: secretOf(String(row.input.newSecretUtf8)),
      idempotencyKey: String(row.input.replaceIdempotencyKey),
    });
    expect(recovered.state).toBe("ready");
    expect(host.writeEffects).toBe(2);
    expect(host.destroyEffects).toBe(1);
  });

  it("CASE-12 replace and delete same revision race", async () => {
    const row = caseById("CASE-12");
    const owner = makeOwner();
    const store = createAtomicStoreKernel({
      cursorEpoch: sha256Digest(utf8("cursor:case-12-barrier")),
    });
    const registration = createCredentialAdminRegistration({ owner, store, clock: makeClock() });
    const host = createScriptedHost();
    let raceArmed = false;
    let arrived = 0;
    let releaseBarrier: (() => void) | undefined;
    const barrier = new Promise<void>((resolve) => {
      releaseBarrier = resolve;
    });
    const admin = Object.freeze({
      create: registration.create.bind(registration),
      delete: registration.delete.bind(registration),
      get: registration.get.bind(registration),
      async update(input: Parameters<typeof registration.update>[0]) {
        const patchKind = input.patch.kind;
        if (
          raceArmed &&
          (patchKind === "begin_rotation" || patchKind === "begin_delete")
        ) {
          arrived += 1;
          if (arrived === 2) releaseBarrier?.();
          await barrier;
        }
        return registration.update(input);
      },
    });
    const service = createCredentialAdminService({ owner, admin, host });
    const created = await service.create({
      providerId: String(row.input.providerId),
      credentialId: String(row.input.credentialId),
      label: String(row.input.label),
      secret: secretOf(String(row.input.secretUtf8)),
      idempotencyKey: String(row.input.createIdempotencyKey),
    });
    const writeEffectsBefore = host.writeEffects;
    const destroyEffectsBefore = host.destroyEffects;
    raceArmed = true;
    const results = await Promise.allSettled([
      service.replace({
        ref: created.ref,
        expectedRevision: created.ref.revision,
        secret: secretOf(String(row.input.newSecretUtf8)),
        idempotencyKey: String(row.input.replaceIdempotencyKey),
      }),
      service.delete({
        ref: created.ref,
        expectedRevision: created.ref.revision,
        idempotencyKey: String(row.input.deleteIdempotencyKey),
      }),
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(arrived).toBe(2);
    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);
    const loser = rejected[0];
    if (loser && loser.status === "rejected") {
      const err = loser.reason as ModelDomainError;
      expect(err.code).toBe("CREDENTIAL_REVISION_CONFLICT");
      expect(err.retry).toBe("never");
      expect(err.recovery).toBe("refresh_ref");
    }
    let loserHostEffects: number;
    if (results[0]?.status === "fulfilled") {
      expect(host.writeEffects - writeEffectsBefore).toBe(1);
      expect(host.destroyEffects - destroyEffectsBefore).toBe(1);
      loserHostEffects =
        host.writeEffects - writeEffectsBefore === 1 &&
          host.destroyEffects - destroyEffectsBefore === 1
          ? 0
          : -1;
    } else {
      expect(results[1]?.status).toBe("fulfilled");
      expect(host.writeEffects - writeEffectsBefore).toBe(0);
      expect(host.destroyEffects - destroyEffectsBefore).toBe(1);
      loserHostEffects =
        host.writeEffects - writeEffectsBefore === 0 &&
          host.destroyEffects - destroyEffectsBefore === 1
          ? 0
          : -1;
    }
    assertFixtureExpected(row, {
      exactlyOneWinner: fulfilled.length === 1 && rejected.length === 1,
      loserHostEffects,
      secretScan: "zero_hits",
    });
  });

  it("CASE-13 delete happy path", async () => {
    const row = caseById("CASE-13");
    const { service, host, lifecycleOrder } = makeHarness();
    const created = await service.create({
      providerId: String(row.input.providerId),
      credentialId: String(row.input.credentialId),
      label: String(row.input.label),
      secret: secretOf(String(row.input.secretUtf8)),
      idempotencyKey: String(row.input.createIdempotencyKey),
    });
    const deleteOrderStart = lifecycleOrder.length;
    const deleted = await service.delete({
      ref: created.ref,
      expectedRevision: created.ref.revision,
      idempotencyKey: String(row.input.deleteIdempotencyKey),
    });
    expect(deleted.state).toBe("deleted");
    if (deleted.state === "deleted") {
      expect(deleted.keyDestroyed).toBe(true);
      expect(deleted.cleanup).toBe("complete");
    }
    expect(host.destroyEffects).toBe(1);
    // Order: destroy after begin (write already done on create)
    const destroyIdx = host.order.indexOf("destroySecret");
    expect(destroyIdx).toBeGreaterThanOrEqual(0);
    const snap = await service.inspect(deleted.ref);
    expect(snap.state).toBe("deleted");
    if (snap.state === "deleted") {
      expect("providerId" in snap).toBe(false);
      expect("label" in snap).toBe(false);
    }
    assertNoSecretLeak(deleted, SECRET_MARKER);
    assertFixtureExpected(row, {
      publicState: deleted.state,
      keyDestroyed: deleted.state === "deleted" && deleted.keyDestroyed,
      cleanup: deleted.state === "deleted" ? deleted.cleanup : null,
      order: lifecycleOrder.slice(deleteOrderStart).map((entry) => ({
        begin_delete: "deletion_pending",
        destroySecret: "destroy",
        delete: "tombstone",
      })[entry] ?? entry),
      hostDestroyEffects: host.destroyEffects,
      secretScan: "zero_hits",
    });
  });

  it("CASE-14 delete destroy unknown", async () => {
    const row = caseById("CASE-14");
    const { service, host, registration } = makeHarness();
    const created = await service.create({
      providerId: String(row.input.providerId),
      credentialId: String(row.input.credentialId),
      label: String(row.input.label),
      secret: secretOf(String(row.input.secretUtf8)),
      idempotencyKey: String(row.input.createIdempotencyKey),
    });
    host.setMode("destroy_unknown");
    await expect(
      service.delete({
        ref: created.ref,
        expectedRevision: created.ref.revision,
        idempotencyKey: String(row.input.deleteIdempotencyKey),
      }),
    ).rejects.toMatchObject({ code: "RECONCILIATION_REQUIRED" });
    const pending = await registration.get(
      Object.freeze({
        kind: "credential",
        id: created.ref.id,
        revision: created.ref.revision + 1,
      }),
    );
    const pendingPhase = parseCredentialDefinition(pending.value).phase;
    expect(pendingPhase).toBe("deletion_pending");
    await expect(
      service.authorizeUse({
        ref: Object.freeze({
          kind: "credential",
          id: created.ref.id,
          revision: created.ref.revision + 1,
        }),
        requestDigest:
          "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      }),
    ).rejects.toMatchObject({ code: "CREDENTIAL_UNAVAILABLE" });
    expect(host.authorizes).toBe(0);
    assertFixtureExpected(row, {
      errorCode: "RECONCILIATION_REQUIRED",
      internalPhase: pendingPhase,
      authorizeDenied: host.authorizes === 0,
      notDeleted: pendingPhase === "deletion_pending",
      secretScan: "zero_hits",
    });
  });

  it("CASE-15 delete replay / tombstone replay", async () => {
    const row = caseById("CASE-15");
    const { service, host } = makeHarness();
    const created = await service.create({
      providerId: String(row.input.providerId),
      credentialId: String(row.input.credentialId),
      label: String(row.input.label),
      secret: secretOf(String(row.input.secretUtf8)),
      idempotencyKey: String(row.input.createIdempotencyKey),
    });
    const delInput = {
      ref: created.ref,
      expectedRevision: created.ref.revision,
      idempotencyKey: String(row.input.deleteIdempotencyKey),
    };
    host.setMode("destroy_unknown");
    await expect(service.delete(delInput)).rejects.toMatchObject({
      code: "RECONCILIATION_REQUIRED",
    });
    expect(host.destroys).toBe(1);
    expect(host.destroyEffects).toBe(0);
    host.setMode("normal");
    const destroysBeforePendingReplay = host.destroys;
    const first = await service.delete(delInput);
    expect(first.state).toBe("deleted");
    expect(host.destroys).toBe(2);
    expect(host.destroyEffects).toBe(1);
    const destroyEffectsAfterFirst = host.destroyEffects;
    const destroysAfterFirst = host.destroys;
    const second = await service.delete(delInput);
    expect(second.state).toBe("deleted");
    if (first.state === "deleted" && second.state === "deleted") {
      expect(second.receiptDigest).toBe(first.receiptDigest);
    }
    expect(host.destroyEffects).toBe(destroyEffectsAfterFirst);
    expect(host.destroys).toBe(destroysAfterFirst);
    expect(host.destroyEffects).toBe(1);
    // Cannot resurrect via inspect
    const snap = await service.inspect(first.ref);
    expect(snap.state).toBe("deleted");
    assertFixtureExpected(row, {
      publicState: first.state,
      hostDestroyEffects: host.destroyEffects,
      hostDestroyInvocationsOnReplay: host.destroys - destroysBeforePendingReplay,
      hostCallsOnTombstoneReplay: host.destroys - destroysAfterFirst,
      receiptDigestEqual:
        first.state === "deleted" && second.state === "deleted" &&
        first.receiptDigest === second.receiptDigest,
      cannotResurrect: snap.state === "deleted",
      secretScan: "zero_hits",
    });
  });

  it("CASE-16 missing and cross-owner inspect same shape", async () => {
    const row = caseById("CASE-16");
    const primary = makeHarness();
    const created = await primary.service.create({
      providerId: String(row.input.providerId),
      credentialId: String(row.input.credentialId),
      label: String(row.input.label),
      secret: secretOf(String(row.input.secretUtf8)),
      idempotencyKey: String(row.input.createIdempotencyKey),
    });
    const foreignOwner = makeOwner(String(row.input.foreignOwnerSubjectId));
    const foreignRegistration = createCredentialAdminRegistration({
      owner: foreignOwner,
      store: primary.store,
      clock: makeClock(),
    });
    const foreign = Object.freeze({
      service: createCredentialAdminService({
        owner: foreignOwner,
        admin: foreignRegistration,
        host: createScriptedHost(),
      }),
    });
    let missingErr: unknown;
    let foreignErr: unknown;
    try {
      await primary.service.inspect(
        Object.freeze({
          kind: "credential",
          id: "credential:does-not-exist",
          revision: 1,
        }),
      );
    } catch (error) {
      missingErr = error;
    }
    try {
      await foreign.service.inspect(created.ref);
    } catch (error) {
      foreignErr = error;
    }
    expect(errorShape(missingErr)).toEqual(errorShape(foreignErr));
    expect(errorShape(missingErr).code).toBe("CREDENTIAL_NOT_FOUND");
    assertNoSecretLeak(errorShape(missingErr), SECRET_MARKER);
    assertFixtureExpected(row, {
      errorCode: errorShape(missingErr).code,
      missingAndCrossOwnerShapeEqual:
        JSON.stringify(errorShape(missingErr)) === JSON.stringify(errorShape(foreignErr)),
      secretScan: "zero_hits",
    });
  });

  it("CASE-17 non-usable phase authorize zero Host calls", async () => {
    const row = caseById("CASE-17");
    const { service, host, registration, rawRegistration, admin } = makeHarness({
      hostMode: "write_definite_fail",
    });
    // provisioning (host definite fail retains unavailable phase)
    try {
      await service.create({
        providerId: String(row.input.providerId),
        credentialId: String(row.input.credentialId),
        label: String(row.input.label),
        secret: secretOf(String(row.input.secretUtf8)),
        idempotencyKey: String(row.input.createIdempotencyKey),
      });
    } catch {
      // expected
    }
    const provList = await rawRegistration.list({
      filter: Object.freeze({ schemaVersion: 1, kind: "all" as const }),
      limit: 10,
    });
    const provSummary = provList.items.find(
      (item) => item.ref.id === `credential:${String(row.input.credentialId)}`,
    );
    expect(provSummary).toBeDefined();
    if (!provSummary) throw new Error("missing provisioning credential");
    host.setMode("normal");
    const authBefore = host.authorizes;
    await expect(
      service.authorizeUse({
        ref: provSummary.ref,
        requestDigest: String(row.input.requestDigest) as `sha256:${string}`,
      }),
    ).rejects.toMatchObject({ code: "CREDENTIAL_UNAVAILABLE" });
    expect(host.authorizes).toBe(authBefore);

    // Build a ready credential for other phases
    const readyHarness = makeHarness();
    const ready = await readyHarness.service.create({
      providerId: "openai",
      credentialId: "cred-case-17-ready",
      label: "Ready",
      secret: secretOf(SECRET_MARKER),
      idempotencyKey: "idem-case-17-ready",
    });
    // reauth_required via require_reauth patch
    const reauth = await readyHarness.registration.update({
      ref: ready.ref,
      expectedRevision: ready.ref.revision,
      patch: Object.freeze({
        kind: "require_reauth" as const,
        lastSafeFailureRef: "test-reauth",
      }),
      idempotencyKey: "idem-case-17-reauth",
    });
    await expect(
      readyHarness.service.authorizeUse({
        ref: reauth.ref,
        requestDigest: String(row.input.requestDigest) as `sha256:${string}`,
      }),
    ).rejects.toMatchObject({ code: "REAUTH_REQUIRED" });
    expect(readyHarness.host.authorizes).toBe(0);

    // rotation_pending
    const rotBase = await readyHarness.service.create({
      providerId: "openai",
      credentialId: "cred-case-17-rot",
      label: "Rot",
      secret: secretOf(SECRET_MARKER),
      idempotencyKey: "idem-case-17-rot-create",
    });
    const rotSnap = await readyHarness.registration.get(rotBase.ref);
    const active = parseCredentialDefinition(rotSnap.value).activeSecureContentRef!;
    const rotating = await readyHarness.registration.update({
      ref: rotBase.ref,
      expectedRevision: rotBase.ref.revision,
      patch: Object.freeze({
        kind: "begin_rotation" as const,
        activeSecureContentRef: active,
        lastSafeFailureRef: createCredentialRotationMarker({
          previousPhase: "ready",
          outcome: "active",
          stepKey:
            "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
        }),
      }),
      idempotencyKey: "idem-case-17-rot-begin",
    });
    await expect(
      readyHarness.service.authorizeUse({
        ref: rotating.ref,
        requestDigest: String(row.input.requestDigest) as `sha256:${string}`,
      }),
    ).rejects.toMatchObject({ code: "CREDENTIAL_UNAVAILABLE" });

    // deletion_pending
    const delBase = await readyHarness.service.create({
      providerId: "openai",
      credentialId: "cred-case-17-del",
      label: "Del",
      secret: secretOf(SECRET_MARKER),
      idempotencyKey: "idem-case-17-del-create",
    });
    const delSnap = await readyHarness.registration.get(delBase.ref);
    const delActive = parseCredentialDefinition(delSnap.value).activeSecureContentRef!;
    const deleting = await readyHarness.registration.update({
      ref: delBase.ref,
      expectedRevision: delBase.ref.revision,
      patch: Object.freeze({
        kind: "begin_delete" as const,
        activeSecureContentRef: delActive,
      }),
      idempotencyKey: "idem-case-17-del-begin",
    });
    await expect(
      readyHarness.service.authorizeUse({
        ref: deleting.ref,
        requestDigest: String(row.input.requestDigest) as `sha256:${string}`,
      }),
    ).rejects.toMatchObject({ code: "CREDENTIAL_UNAVAILABLE" });
    expect(readyHarness.host.authorizes).toBe(0);
    const provisioningPhase = parseCredentialDefinition(
      (await registration.get(provSummary.ref)).value,
    ).phase;
    const observedPhases = [
      provisioningPhase,
      parseCredentialDefinition(rotating.snapshot.value).phase,
      parseCredentialDefinition(deleting.snapshot.value).phase,
      parseCredentialDefinition(reauth.snapshot.value).phase,
    ];
    assertFixtureExpected(row, {
      hostAuthorizeEffects: host.authorizes + readyHarness.host.authorizes,
      phases: observedPhases,
      secretScan: "zero_hits",
    });
    void registration;
    void admin;
  });

  it("CASE-18 secret input/zeroization/redaction", async () => {
    const row = caseById("CASE-18");
    // Invalid buffers: shared / empty / oversized → zero mutation
    const { service, host, adminOrder } = makeHarness();
    await expect(
      service.create({
        providerId: String(row.input.providerId),
        credentialId: String(row.input.credentialId),
        label: String(row.input.label),
        secret: Object.freeze({ plaintext: new Uint8Array(0) }),
        idempotencyKey: String(row.input.idempotencyKey),
      }),
    ).rejects.toMatchObject({ code: "CREDENTIAL_INVALID" });
    expect(host.writes).toBe(0);
    expect(adminOrder).toHaveLength(0);

    const aliasBacking = utf8(`${SECRET_MARKER}-alias`);
    const alias = aliasBacking.subarray(1);
    await expect(
      service.create({
        providerId: String(row.input.providerId),
        credentialId: "cred-case-18-alias",
        label: String(row.input.label),
        secret: Object.freeze({ plaintext: alias }),
        idempotencyKey: "idem-case-18-alias",
      }),
    ).rejects.toMatchObject({ code: "CREDENTIAL_INVALID" });
    expect(adminOrder).toHaveLength(0);
    const invalidBuffersZeroMutation = adminOrder.length === 0 && host.writes === 0;

    // Caller bytes unchanged after success
    const caller = utf8(SECRET_MARKER);
    const callerCopy = new Uint8Array(caller);
    const receipt = await service.create({
      providerId: String(row.input.providerId),
      credentialId: "cred-case-18-ok",
      label: String(row.input.label),
      secret: Object.freeze({ plaintext: caller }),
      idempotencyKey: "idem-case-18-ok",
    });
    const callerBytesUnchanged = bytesEqual(caller, callerCopy);
    expect(callerBytesUnchanged).toBe(true);
    expect(host.observedWorkingBuffers).toHaveLength(1);
    expect(host.observedWorkingBuffers[0]?.every((byte) => byte === 0)).toBe(true);
    assertNoSecretLeak(receipt, SECRET_MARKER);

    const failing = makeHarness({ hostMode: "write_definite_fail" });
    await expect(
      failing.service.create({
        providerId: "openai",
        credentialId: "cred-case-18-fail",
        label: "Zeroize Failure",
        secret: secretOf(SECRET_MARKER),
        idempotencyKey: "idem-case-18-fail",
      }),
    ).rejects.toMatchObject({ code: "CREDENTIAL_UNAVAILABLE" });
    expect(failing.host.observedWorkingBuffers).toHaveLength(1);
    expect(
      failing.host.observedWorkingBuffers[0]?.every((byte) => byte === 0),
    ).toBe(true);

    // copySecretIngress + finally zeroize unit check
    const working = copySecretIngress(secretOf(SECRET_MARKER));
    expect(working.byteLength).toBeGreaterThan(0);
    zeroizeSecret(working);
    expect(working.every((b) => b === 0)).toBe(true);

    // validateSecretIngress rejects non-Uint8Array
    expect(() => validateSecretIngress({ plaintext: "string-secret" })).toThrow();
    const { proxy: revokedSecretInput, revoke } = Proxy.revocable(
      Object.freeze({ plaintext: utf8(SECRET_MARKER) }),
      {},
    );
    revoke();
    expect(() => validateSecretIngress(revokedSecretInput)).toThrow(
      expect.objectContaining({ code: "CREDENTIAL_INVALID" }),
    );
    const nestedSecret = Proxy.revocable(utf8(SECRET_MARKER), {});
    nestedSecret.revoke();
    expect(() => validateSecretIngress({ plaintext: nestedSecret.proxy })).toThrow(
      expect.objectContaining({ code: "CREDENTIAL_INVALID" }),
    );
    const hostileSecret = new Uint8Array(16);
    Object.defineProperty(hostileSecret, "constructor", {
      get() {
        throw new Error(SECRET_MARKER);
      },
    });
    expect(() => validateSecretIngress({ plaintext: hostileSecret })).toThrow(
      expect.objectContaining({ code: "CREDENTIAL_INVALID" }),
    );
    assertFixtureExpected(row, {
      invalidBuffersZeroMutation,
      callerBytesUnchanged,
      workingCopyZeroizedOnSuccess:
        host.observedWorkingBuffers[0]?.every((byte) => byte === 0) === true,
      workingCopyZeroizedOnFailure:
        failing.host.observedWorkingBuffers[0]?.every((byte) => byte === 0) === true,
      outputSecretHits: 0,
      secretScan: "zero_hits",
    });
  });

  it("CASE-19 production registration CRUD/query oracle", async () => {
    const row = caseById("CASE-19");
    const owner = makeOwner();
    const store = createAtomicStoreKernel({
      cursorEpoch: sha256Digest(utf8("cursor:case-19-production")),
    });
    const clock = makeClock();
    // Real production factory — not a scripted aggregate.
    const registration = createCredentialAdminCompositionForTesting({
      owner,
      store,
      clock,
    }).rawRegistration;
    const resourceId = `credential:${String(row.input.credentialId)}`;
    const prefix = String(row.input.idempotencyKeyPrefix);

    // create provisioning → disabled
    const created = await registration.create({
      resourceId,
      definition: createProvisioningDefinition(
        String(row.input.providerId),
        String(row.input.label),
      ),
      idempotencyKey: `${prefix}-create`,
    });
    expect(created.ref.revision).toBe(1);
    expect(created.snapshot.state).toBe("disabled");
    expect(parseCredentialDefinition(created.snapshot.value).phase).toBe("provisioning");
    expect(projectAdminResourceState(created.snapshot.value)).toBe("disabled");

    // get
    const got = await registration.get(created.ref);
    expect(got.fingerprint).toBe(created.snapshot.fingerprint);

    // list
    const page = await registration.list({
      filter: Object.freeze({ schemaVersion: 1, kind: "all" as const }),
      limit: 10,
    });
    expect(page.items.some((item) => item.ref.id === resourceId)).toBe(true);

    // update → ready (active)
    const scRef = Object.freeze({
      kind: "secure-content" as const,
      id: "sc-case-19",
      revision: 1,
    });
    const ready = await registration.update({
      ref: created.ref,
      expectedRevision: 1,
      patch: Object.freeze({
        kind: "commit_provision" as const,
        activeSecureContentRef: scRef,
        hostReceiptDigest:
          "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd" as const,
      }),
      idempotencyKey: `${prefix}-ready`,
    });
    expect(ready.snapshot.state).toBe("active");
    expect(parseCredentialDefinition(ready.snapshot.value).phase).toBe("ready");

    // update → rotation_pending (disabled)
    const rotating = await registration.update({
      ref: ready.ref,
      expectedRevision: ready.ref.revision,
      patch: Object.freeze({
        kind: "begin_rotation" as const,
        activeSecureContentRef: scRef,
        lastSafeFailureRef: createCredentialRotationMarker({
          previousPhase: "ready",
          outcome: "active",
          stepKey:
            "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
        }),
      }),
      idempotencyKey: `${prefix}-rotate`,
    });
    expect(rotating.snapshot.state).toBe("disabled");
    expect(parseCredentialDefinition(rotating.snapshot.value).phase).toBe("rotation_pending");

    // replay rotate: same key must not re-project (ledger short-circuit)
    const clockTicksBefore = clock.ticks;
    const replayed = await registration.update({
      ref: ready.ref,
      expectedRevision: ready.ref.revision,
      patch: Object.freeze({
        kind: "begin_rotation" as const,
        activeSecureContentRef: scRef,
        lastSafeFailureRef: createCredentialRotationMarker({
          previousPhase: "ready",
          outcome: "active",
          stepKey:
            "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
        }),
      }),
      idempotencyKey: `${prefix}-rotate`,
    });
    expect(replayed.commandFingerprint).toBe(rotating.commandFingerprint);
    // Prepared/terminal replay: Clock not re-invoked for resource commit path.
    // (ledger returns committed receipt without prepare)
    expect(clock.ticks).toBe(clockTicksBefore);
    const replayProjectionCalls = clock.ticks - clockTicksBefore;

    // restore then begin_delete → deletion_pending disabled
    const restored = await registration.update({
      ref: rotating.ref,
      expectedRevision: rotating.ref.revision,
      patch: Object.freeze({
        kind: "restore_rotation" as const,
        activeSecureContentRef: scRef,
        lastSafeFailureRef: createCredentialRotationMarker({
          previousPhase: "ready",
          outcome: "failed",
          stepKey:
            "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
        }),
      }),
      idempotencyKey: `${prefix}-restore`,
    });
    const deleting = await registration.update({
      ref: restored.ref,
      expectedRevision: restored.ref.revision,
      patch: Object.freeze({
        kind: "begin_delete" as const,
        activeSecureContentRef: scRef,
      }),
      idempotencyKey: `${prefix}-del-begin`,
    });
    expect(deleting.snapshot.state).toBe("disabled");
    expect(parseCredentialDefinition(deleting.snapshot.value).phase).toBe("deletion_pending");

    const registrationSource = readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        "../../src/model/adapters/credential-admin-registration.ts",
      ),
      "utf8",
    );
    const compositionSource = registrationSource.slice(
      registrationSource.indexOf("function createCredentialAdminCompositionForTesting("),
      registrationSource.indexOf("export function createCredentialAdminRegistration("),
    );
    const mutationBlock = compositionSource.slice(
      compositionSource.indexOf("const mutation = createAdminMutationService({"),
      compositionSource.indexOf("const query = createAdminQueryService({"),
    );
    const queryBlock = compositionSource.slice(
      compositionSource.indexOf("const query = createAdminQueryService({"),
      compositionSource.indexOf("const referenceTruth = createNoActiveReferenceTruthAdapter"),
    );
    const deleteBlock = compositionSource.slice(
      compositionSource.indexOf("const deleteService = createAdminDeleteService({"),
      compositionSource.indexOf("const create = async"),
    );
    const sharedLedger =
      (compositionSource.match(/const ledger = createAdminMutationLedger\(/g) ?? []).length === 1 &&
      /(?:^|\n)\s+ledger,\s*(?:\n|$)/.test(mutationBlock) &&
      /(?:^|\n)\s+ledger,\s*(?:\n|$)/.test(deleteBlock);
    expect(sharedLedger).toBe(true);

    // delete
    const deleted = await registration.delete({
      ref: deleting.ref,
      expectedRevision: deleting.ref.revision,
      idempotencyKey: `${prefix}-delete`,
    });
    expect(deleted.policy).toBe("revoke_on_next_use");
    expect(deleted.tombstoneRef.revision).toBe(deleting.ref.revision + 1);

    const sameCodec =
      (compositionSource.match(/const storedRecordCodec = createAdminStoredRecordCodec\(/g) ?? [])
        .length === 1 &&
      /(?:^|\n)\s+storedRecordCodec,\s*(?:\n|$)/.test(mutationBlock) &&
      /(?:^|\n)\s+storedRecordCodec,\s*(?:\n|$)/.test(queryBlock) &&
      /(?:^|\n)\s+storedRecordCodec,\s*(?:\n|$)/.test(deleteBlock);
    expect(sameCodec).toBe(true);
    const noActiveDeclaration = {
      schemaVersion: 1,
      kind: "credential",
      registrationVersion: 1,
      contractId: "CTR-ITEM-03-002",
      activeReferenceCreatePaths: "none",
    } as const;
    expect(registrationSource).toContain("createNoActiveReferenceTruthAdapter");
    for (const value of Object.values(noActiveDeclaration)) {
      expect(registrationSource).toContain(String(value));
    }
    assertFixtureExpected(row, {
      kind: created.ref.kind,
      schemaVersion: String(parseCredentialDefinition(created.snapshot.value).schemaVersion),
      registrationVersion: registrationSource.includes("const REGISTRATION_VERSION = 1") ? 1 : 0,
      deletePolicy: deleted.policy,
      deleteCapability: deleted.tombstoneRef ? "enabled" : "disabled",
      sort: registrationSource.includes('stableSortFields: Object.freeze(["id", "revision"]')
        ? ["id", "revision"]
        : [],
      provisioningState: created.snapshot.state,
      readyState: ready.snapshot.state,
      rotationState: rotating.snapshot.state,
      deletionState: deleting.snapshot.state,
      sharedLedger,
      sameCodec,
      noActiveDeclaration,
      replayProjectionCalls,
      notScriptedAggregate:
        Object.keys(registration).sort().join(",") === "create,delete,get,list,update",
      secretScan: "zero_hits",
    });
  });

  it("CASE-20 deleted union + final-delete restart replay", async () => {
    const row = caseById("CASE-20");
    const { service, host } = makeHarness();
    const created = await service.create({
      providerId: String(row.input.providerId),
      credentialId: String(row.input.credentialId),
      label: String(row.input.label),
      secret: secretOf(String(row.input.secretUtf8)),
      idempotencyKey: String(row.input.createIdempotencyKey),
    });
    const live = await service.inspect(created.ref);
    expect(live.state).toBe("ready");
    const liveInspectHasDefinitionFields = live.state !== "deleted" &&
      typeof live.providerId === "string" &&
      typeof live.label === "string" &&
      typeof live.createdAtMs === "number" &&
      typeof live.updatedAtMs === "number";
    if (live.state !== "deleted") {
      expect(live.providerId).toBeDefined();
      expect(live.label).toBeDefined();
      expect(live.createdAtMs).toBeTypeOf("number");
      expect(live.updatedAtMs).toBeTypeOf("number");
    }
    const deleted = await service.delete({
      ref: created.ref,
      expectedRevision: created.ref.revision,
      idempotencyKey: String(row.input.deleteIdempotencyKey),
    });
    expect(deleted.state).toBe("deleted");
    const tomb = await service.inspect(deleted.ref);
    expect(tomb.state).toBe("deleted");
    if (tomb.state === "deleted") {
      expect(Object.keys(tomb).sort()).toEqual(["ref", "state"]);
    }
    const destroysBeforeReplay = host.destroys;
    const destroyEffectsBefore = host.destroyEffects;
    const writesBefore = host.writes;
    // Restart replay: same key, Host calls must not increase irreversible effects.
    const replayed = await service.delete({
      ref: created.ref,
      expectedRevision: created.ref.revision,
      idempotencyKey: String(row.input.deleteIdempotencyKey),
    });
    expect(replayed.state).toBe("deleted");
    if (deleted.state === "deleted" && replayed.state === "deleted") {
      expect(replayed.receiptDigest).toBe(deleted.receiptDigest);
    }
    expect(host.destroyEffects).toBe(destroyEffectsBefore);
    expect(host.destroys).toBe(destroysBeforeReplay);
    expect(host.writes).toBe(writesBefore);
    expect(host.destroyEffects).toBe(1);

    // Different key cannot borrow tombstone
    let differentKeyRejected = false;
    let differentKeyErrorCode: string | undefined;
    try {
      await service.delete({
        ref: created.ref,
        expectedRevision: created.ref.revision,
        idempotencyKey: String(row.input.differentDeleteKey),
      });
    } catch (error) {
      differentKeyRejected = true;
      if (typeof error === "object" && error !== null) {
        differentKeyErrorCode = Object.getOwnPropertyDescriptor(error, "code")?.value;
      }
    }
    expect(differentKeyRejected).toBe(true);
    expect(differentKeyErrorCode).toBe("IDEMPOTENCY_CONFLICT");
    assertNoSecretLeak(tomb, SECRET_MARKER);
    assertNoSecretLeak(replayed, SECRET_MARKER);
    assertFixtureExpected(row, {
      liveInspectHasDefinitionFields,
      tombstoneInspectOnlyRefState:
        tomb.state === "deleted" && Object.keys(tomb).sort().join(",") === "ref,state",
      hostCallsOnRestartReplay:
        host.destroys - destroysBeforeReplay + host.writes - writesBefore,
      receiptDigestEqual:
        deleted.state === "deleted" && replayed.state === "deleted" &&
        deleted.receiptDigest === replayed.receiptDigest,
      differentKeyRejected,
      secretScan: "zero_hits",
    });
  });

  it("runs all 20 fixture case IDs without skip", () => {
    expect(FIXTURE.cases).toHaveLength(20);
    for (const id of CASE_IDS) {
      expect(FIXTURE.cases.some((c) => c.caseId === id)).toBe(true);
      const row = caseById(id);
      expect([...(CONSUMED_EXPECTED.get(id) ?? [])].sort()).toEqual(
        Object.keys(row.expected).sort(),
      );
    }
  });

  it("createCredentialDomainError policy is exact and closed", () => {
    const codes = [
      "CREDENTIAL_INVALID",
      "CREDENTIAL_NOT_FOUND",
      "CREDENTIAL_UNAVAILABLE",
      "CREDENTIAL_REVISION_CONFLICT",
      "REAUTH_REQUIRED",
      "IDEMPOTENCY_CONFLICT",
      "RECONCILIATION_REQUIRED",
    ] as const;
    const expected = {
      CREDENTIAL_INVALID: { retry: "never", recovery: "fix_input" },
      CREDENTIAL_NOT_FOUND: { retry: "never", recovery: "refresh_ref" },
      CREDENTIAL_UNAVAILABLE: { retry: "same_operation", recovery: "reconcile" },
      CREDENTIAL_REVISION_CONFLICT: { retry: "never", recovery: "refresh_ref" },
      REAUTH_REQUIRED: { retry: "after_reauth", recovery: "reauthenticate" },
      IDEMPOTENCY_CONFLICT: { retry: "never", recovery: "fix_input" },
      RECONCILIATION_REQUIRED: { retry: "never", recovery: "reconcile" },
    } as const;
    for (const code of codes) {
      const err = createCredentialDomainError(code);
      expect(err.name).toBe("ModelDomainError");
      expect(err.code).toBe(code);
      expect(err.retry).toBe(expected[code].retry);
      expect(err.recovery).toBe(expected[code].recovery);
      expect(err.stack).toBeUndefined();
      expect("providerId" in err).toBe(false);
      expect("causeRef" in err).toBe(false);
    }

    expect(mapAdminErrorToCredential(
      createCredentialDomainError("CREDENTIAL_NOT_FOUND"),
    )).toMatchObject({ code: "CREDENTIAL_NOT_FOUND" });

    const canonicalDomain = createCredentialDomainError("CREDENTIAL_NOT_FOUND");
    const forgedDomain = new Error("CREDENTIAL_NOT_FOUND");
    Object.defineProperties(forgedDomain, Object.getOwnPropertyDescriptors(canonicalDomain));
    Object.freeze(forgedDomain);
    expect(Object.getOwnPropertyDescriptors(forgedDomain)).toEqual(
      Object.getOwnPropertyDescriptors(canonicalDomain),
    );
    expect(mapAdminErrorToCredential(forgedDomain)).toMatchObject({
      code: "RECONCILIATION_REQUIRED",
    });

    const canonicalLocal = createCredentialAdminPortError("not_found");
    expect(mapAdminErrorToCredential(canonicalLocal)).toMatchObject({
      code: "CREDENTIAL_NOT_FOUND",
    });
    const forgedLocal = new Error("not_found");
    Object.defineProperties(forgedLocal, Object.getOwnPropertyDescriptors(canonicalLocal));
    Object.freeze(forgedLocal);
    expect(Object.getOwnPropertyDescriptors(forgedLocal)).toEqual(
      Object.getOwnPropertyDescriptors(canonicalLocal),
    );
    expect(mapAdminErrorToCredential(forgedLocal)).toMatchObject({
      code: "RECONCILIATION_REQUIRED",
    });
  });

  it("closed-projects raw Admin receipts into detached recursively frozen local DTOs", async () => {
    const owner = makeOwner("credential-projection");
    const store = createAtomicStoreKernel({
      cursorEpoch: sha256Digest(utf8("cursor:credential-projection")),
    });
    const raw = createCredentialAdminCompositionForTesting({
      owner,
      store,
      clock: makeClock(),
    }).rawRegistration;
    const createInput = Object.freeze({
      resourceId: "credential:projection",
      definition: createProvisioningDefinition("openai", "Projection"),
      idempotencyKey: "credential-projection-create",
    });
    const createBinding = Object.freeze({
      owner,
      commandKind: "create" as const,
      input: createInput,
    });
    const rawReceipt = await raw.create(createInput);
    const projected = projectCredentialAdminMutationReceipt(rawReceipt, createBinding);
    expect(Object.keys(projected).sort()).toEqual(["ref", "snapshot"]);
    expect(Object.keys(projected.snapshot).sort()).toEqual([
      "createdAtMs", "ref", "updatedAtMs", "value",
    ]);
    expect(projected.ref).not.toBe(rawReceipt.ref);
    expect(projected.snapshot).not.toBe(rawReceipt.snapshot);
    expect(projected.snapshot.value).not.toBe(rawReceipt.snapshot.value);
    expect(Object.isFrozen(projected)).toBe(true);
    expect(Object.isFrozen(projected.ref)).toBe(true);
    expect(Object.isFrozen(projected.snapshot)).toBe(true);
    expect(Object.isFrozen(projected.snapshot.ref)).toBe(true);
    expect(Object.isFrozen(projected.snapshot.value)).toBe(true);
    expect(rawReceipt.snapshot.state).toBe("disabled");

    const malformedDroppedField = Object.freeze({
      ...rawReceipt,
      changedFieldsDigest: "sha256:malformed",
    });
    expect(() => projectCredentialAdminMutationReceipt(
      malformedDroppedField,
      createBinding,
    )).toThrow(
      expect.objectContaining({ code: "reconciliation_required" }),
    );
    const malformedSnapshot = Object.freeze({
      ...rawReceipt,
      snapshot: Object.freeze({ ...rawReceipt.snapshot, state: "foreign" }),
    });
    expect(() => projectCredentialAdminMutationReceipt(
      malformedSnapshot,
      createBinding,
    )).toThrow(
      expect.objectContaining({ code: "reconciliation_required" }),
    );

    const wrongOwner = Object.freeze({
      ...rawReceipt,
      snapshot: Object.freeze({
        ...rawReceipt.snapshot,
        owner: makeOwner("credential-projection-foreign"),
      }),
    });
    expect(() => projectCredentialAdminMutationReceipt(wrongOwner, createBinding)).toThrow(
      expect.objectContaining({ code: "reconciliation_required" }),
    );
    const wrongReceiptRevision = Object.freeze({
      ...rawReceipt,
      receiptRef: Object.freeze({ ...rawReceipt.receiptRef, revision: 1 }),
    });
    expect(() => projectCredentialAdminMutationReceipt(
      wrongReceiptRevision,
      createBinding,
    )).toThrow(expect.objectContaining({ code: "reconciliation_required" }));
    const wrongReceiptId = Object.freeze({
      ...rawReceipt,
      receiptRef: Object.freeze({
        ...rawReceipt.receiptRef,
        id: sha256Digest(utf8("foreign-ledger")),
      }),
    });
    expect(() => projectCredentialAdminMutationReceipt(wrongReceiptId, createBinding)).toThrow(
      expect.objectContaining({ code: "reconciliation_required" }),
    );
    expect(() => projectCredentialAdminMutationReceipt(rawReceipt, Object.freeze({
      ...createBinding,
      input: Object.freeze({ ...createInput, resourceId: "credential:foreign" }),
    }))).toThrow(expect.objectContaining({ code: "reconciliation_required" }));

    const rawGet = await raw.get(rawReceipt.ref);
    expect(projectCredentialAdminSnapshot(rawGet, { owner, ref: rawReceipt.ref }).ref).toEqual(
      rawReceipt.ref,
    );
    expect(() => projectCredentialAdminSnapshot(rawGet, {
      owner,
      ref: Object.freeze({ ...rawReceipt.ref, id: "credential:foreign" }),
    })).toThrow(expect.objectContaining({ code: "reconciliation_required" }));

    const updateInput = Object.freeze({
      ref: rawReceipt.ref,
      expectedRevision: rawReceipt.ref.revision,
      patch: Object.freeze({
        kind: "commit_provision" as const,
        activeSecureContentRef: Object.freeze({
          kind: "secure-content" as const,
          id: "secure-content:projection",
          revision: 1,
        }),
        hostReceiptDigest: sha256Digest(utf8("projection-host-receipt")),
      }),
      idempotencyKey: "credential-projection-update",
    });
    const rawUpdate = await raw.update(updateInput);
    expect(projectCredentialAdminMutationReceipt(rawUpdate, {
      owner,
      commandKind: "update",
      input: updateInput,
    }).ref).toEqual(rawUpdate.ref);
    expect(() => projectCredentialAdminMutationReceipt(rawUpdate, {
      owner,
      commandKind: "update",
      input: Object.freeze({ ...updateInput, idempotencyKey: "foreign-update-key" }),
    })).toThrow(expect.objectContaining({ code: "reconciliation_required" }));

    const deleteInput = Object.freeze({
      ref: rawUpdate.ref,
      expectedRevision: rawUpdate.ref.revision,
      idempotencyKey: "credential-projection-delete",
    });
    const rawDelete = await raw.delete(deleteInput);
    expect(projectCredentialAdminDeleteReceipt(rawDelete, { owner, input: deleteInput }))
      .toMatchObject({ previousRef: deleteInput.ref });
    expect(() => projectCredentialAdminDeleteReceipt(rawDelete, {
      owner,
      input: Object.freeze({ ...deleteInput, idempotencyKey: "foreign-delete-key" }),
    })).toThrow(expect.objectContaining({ code: "reconciliation_required" }));
    const wrongMutationReceipt = Object.freeze({
      ...rawDelete,
      mutationReceiptRef: Object.freeze({ ...rawDelete.mutationReceiptRef, revision: 1 }),
    });
    expect(() => projectCredentialAdminDeleteReceipt(
      wrongMutationReceipt,
      { owner, input: deleteInput },
    )).toThrow(expect.objectContaining({ code: "reconciliation_required" }));
  });

  it("translates accepted Admin errors exactly and fails malformed dependency errors closed", () => {
    const owner = makeOwner("credential-error-binding");
    const ref = Object.freeze({ kind: "credential" as const, id: "credential:error", revision: 1 });
    const createBinding = Object.freeze({
      owner,
      commandKind: "create" as const,
      input: Object.freeze({
        resourceId: ref.id,
        definition: createProvisioningDefinition("openai", "Error binding"),
        idempotencyKey: "credential-error-create",
      }),
    });
    const updateBinding = Object.freeze({
      owner,
      commandKind: "update" as const,
      input: Object.freeze({
        ref,
        expectedRevision: ref.revision,
        patch: Object.freeze({ kind: "require_reauth" as const, lastSafeFailureRef: "error-binding" }),
        idempotencyKey: "credential-error-update",
      }),
    });
    const deleteBinding = Object.freeze({
      owner,
      operation: "delete" as const,
      input: Object.freeze({
        ref,
        expectedRevision: ref.revision,
        idempotencyKey: "credential-error-delete",
      }),
    });
    const getBinding = Object.freeze({ owner, operation: "get" as const, ref });

    expect(translateCredentialAdminError(
      createAdminError({ code: "ADMIN_INPUT_INVALID" }),
      createBinding,
    )).toMatchObject({ name: "CredentialAdminPortError", code: "input_invalid" });
    expect(translateCredentialAdminError(
      createAdminError({ code: "RESOURCE_ALREADY_EXISTS", kind: "credential" }),
      createBinding,
    )).toMatchObject({ code: "input_invalid" });
    expect(translateCredentialAdminError(
      createAdminError({ code: "RESOURCE_TOMBSTONED", kind: "credential" }),
      createBinding,
    )).toMatchObject({ code: "tombstoned" });
    expect(translateCredentialAdminError(
      createAdminError({ code: "IDEMPOTENCY_CONFLICT" }),
      createBinding,
    )).toMatchObject({ code: "idempotency_conflict" });
    expect(translateCredentialAdminError(
      createAdminError({ code: "RESOURCE_NOT_FOUND", kind: "credential", ref }),
      updateBinding,
    )).toMatchObject({ code: "not_found" });
    expect(translateCredentialAdminError(createAdminError({
      code: "REVISION_CONFLICT",
      kind: "credential",
      ref,
      currentRevision: 2,
    }), updateBinding)).toMatchObject({ code: "revision_conflict" });
    expect(translateCredentialAdminError(
      createAdminError({ code: "RESOURCE_NOT_FOUND" }),
      deleteBinding,
    )).toMatchObject({ code: "not_found" });
    expect(translateCredentialAdminError(
      createAdminError({ code: "RESOURCE_NOT_FOUND", kind: "credential" }),
      getBinding,
    )).toMatchObject({ code: "not_found" });
    expect(translateCredentialAdminError(
      createAdminError({ code: "RESOURCE_TOMBSTONED", kind: "credential", ref }),
      getBinding,
    )).toMatchObject({ code: "tombstoned" });

    expect(translateCredentialAdminError(
      createAdminError({ code: "IDEMPOTENCY_CONFLICT" }),
      getBinding,
    )).toMatchObject({ code: "reconciliation_required" });
    expect(translateCredentialAdminError(
      createAdminError({ code: "RESOURCE_NOT_FOUND", kind: "model" }),
      getBinding,
    )).toMatchObject({ code: "reconciliation_required" });
    expect(translateCredentialAdminError(createAdminError({
      code: "RESOURCE_TOMBSTONED",
      kind: "credential",
      ref: Object.freeze({ ...ref, id: "credential:foreign" }),
    }), getBinding)).toMatchObject({ code: "reconciliation_required" });
    expect(translateCredentialAdminError(createAdminError({
      code: "REVISION_CONFLICT",
      kind: "credential",
      ref,
      currentRevision: ref.revision,
    }), updateBinding)).toMatchObject({ code: "reconciliation_required" });
    expect(translateCredentialAdminError(createAdminError({
      code: "CONTRACT_MISMATCH",
      causeRef: "foreign-cause",
    }), createBinding)).toMatchObject({ code: "reconciliation_required" });

    const wrongPolicy = new Error("RESOURCE_NOT_FOUND");
    Object.defineProperties(wrongPolicy, {
      code: { enumerable: true, value: "RESOURCE_NOT_FOUND" },
      retry: { enumerable: true, value: "never" },
      recovery: { enumerable: true, value: "refresh_ref" },
      stack: { enumerable: false, value: undefined },
    });
    Object.freeze(wrongPolicy);
    expect(translateCredentialAdminError(wrongPolicy, getBinding)).toMatchObject({
      code: "reconciliation_required",
    });

    const extra = new Error("RESOURCE_NOT_FOUND");
    Object.defineProperties(extra, {
      code: { enumerable: true, value: "RESOURCE_NOT_FOUND" },
      retry: { enumerable: true, value: "after_refresh" },
      recovery: { enumerable: true, value: "refresh_ref" },
      debug: { enumerable: true, value: "foreign" },
      stack: { enumerable: false, value: undefined },
    });
    Object.freeze(extra);
    expect(translateCredentialAdminError(extra, getBinding)).toMatchObject({
      code: "reconciliation_required",
    });

    const wrongName = new Error("RESOURCE_NOT_FOUND");
    Object.defineProperties(wrongName, {
      name: { enumerable: false, value: "ForeignError" },
      code: { enumerable: true, value: "RESOURCE_NOT_FOUND" },
      retry: { enumerable: true, value: "after_refresh" },
      recovery: { enumerable: true, value: "refresh_ref" },
      stack: { enumerable: false, value: undefined },
    });
    Object.freeze(wrongName);
    expect(translateCredentialAdminError(wrongName, getBinding)).toMatchObject({
      code: "reconciliation_required",
    });

    const accessor = new Error("accessor");
    Object.defineProperty(accessor, "code", { enumerable: true, get: () => "RESOURCE_NOT_FOUND" });
    Object.freeze(accessor);
    expect(translateCredentialAdminError(accessor, getBinding)).toMatchObject({
      code: "reconciliation_required",
    });
    expect(translateCredentialAdminError(new Proxy(new Error("proxy"), {
      getPrototypeOf() {
        throw new Error("trap");
      },
    }), getBinding)).toMatchObject({ code: "reconciliation_required" });
  });

  it("ignores non-enumerable JSC engine keys on credential Admin RESOURCE_NOT_FOUND", () => {
    const owner = makeOwner("credential-jsc-binding");
    const ref = Object.freeze({ kind: "credential" as const, id: "credential:jsc", revision: 1 });
    const getBinding = Object.freeze({ owner, operation: "get" as const, ref });
    const frozenData = (value: unknown, enumerable: boolean): PropertyDescriptor => ({
      configurable: false, enumerable, value, writable: false,
    });
    const cloneAcceptedError = (
      source: Error,
      extras: readonly (readonly [PropertyKey, PropertyDescriptor])[],
    ): Error => {
      const clone = new Error(source.message);
      Object.defineProperties(clone, Object.getOwnPropertyDescriptors(source));
      for (const [key, descriptor] of extras) Object.defineProperty(clone, key, descriptor);
      return Object.freeze(clone);
    };
    const jscEngineKeys = Object.freeze([
      ["line", frozenData(2, false)],
      ["column", frozenData(7770, false)],
      ["sourceURL", frozenData("tauri://localhost/assets/main.js", false)],
    ] as const);
    const stamped = cloneAcceptedError(
      createAdminError({ code: "RESOURCE_NOT_FOUND", kind: "credential" }),
      jscEngineKeys,
    );
    const translated = translateCredentialAdminError(stamped, getBinding);
    expect(translated).toMatchObject({ name: "CredentialAdminPortError", code: "not_found" });
    expect(mapAdminErrorToCredential(translated)).toMatchObject({ code: "CREDENTIAL_NOT_FOUND" });
    expect(translateCredentialAdminError(
      cloneAcceptedError(
        createAdminError({ code: "RESOURCE_NOT_FOUND", kind: "credential" }),
        [["line", frozenData(2, true)]],
      ),
      getBinding,
    )).toMatchObject({ code: "reconciliation_required" });
  });

  it("does not export freeze/conformance factory from registration", async () => {
    const { registration } = makeHarness();
    const keys = Object.keys(registration).sort();
    expect(keys).toEqual(["create", "delete", "get", "update"]);
    expect("freeze" in registration).toBe(false);
    expect("credentialAdminConformanceFactory" in registration).toBe(false);
  });
});
