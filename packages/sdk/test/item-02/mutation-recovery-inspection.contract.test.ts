import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import type { AtomicCommitRecoveryInput } from "../../src/host/recovery-inspection.js";
import {
  ATOMIC_COMMIT_RECOVERY_INSPECTION,
  RECOVERY_INSPECTION,
  getMutationRecoveryInspection,
} from "../../src/host/recovery-inspection.js";
import { snapshotSecureDestroyInput } from "../../src/host/secure-content.js";
import { deriveOwnerNamespaceDigest } from "../../src/kernel/identity.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import { ATOMIC_BATCH_STORE } from "../../src/kernel/store.js";
import {
  computeAtomicCommitFingerprint as computeKernelAtomicCommitFingerprint,
} from "../../src/kernel/atomic-commit-fingerprint.js";
import {
  computeAtomicCommitFingerprint,
  createAtomicStoreKernel,
} from "../../src/storage/atomic-store.js";
import { snapshotSchemaApplyInput } from "../../src/storage/schema-migration.js";
import {
  createMemoryHost,
  type CreateMemoryHostOptions,
  type MemoryHostCapabilityId,
} from "../../src/testing/memory-host.js";

const DIGEST = `sha256:${"a".repeat(64)}` as const;
const SEED = `sha256:${"1".repeat(64)}` as const;
const CAPABILITIES = Object.freeze([
  "clock.monotonic@1",
  "secure-content@1",
  "storage.atomic@1",
  "storage.journal@1",
  "storage.lease@1",
  "storage.schema-migration@1",
] as const satisfies readonly MemoryHostCapabilityId[]);
const OWNER = Object.freeze({
  appId: "com.prologue.recovery-inspection",
  ownerSubjectId: "owner:recovery-inspection",
});
const NAMESPACE = deriveOwnerNamespaceDigest(OWNER);
const CODEC = Object.freeze({
  codecId: "utf8",
  codecVersion: 1,
  encode(value: Readonly<string>): Uint8Array {
    return new TextEncoder().encode(value);
  },
  decode(bytes: Uint8Array): Readonly<string> {
    return new TextDecoder().decode(bytes);
  },
});

function makeClock() {
  let calls = 0;
  const clock = Object.freeze({
    now() {
      calls += 1;
      return Object.freeze({
        wallTimeMs: 10_000,
        monotonicMs: 5_000,
        clockFingerprint: "clock:recovery-inspection",
      });
    },
  });
  return Object.freeze({ clock, calls: () => calls });
}

function options(clock: CreateMemoryHostOptions["clock"]): CreateMemoryHostOptions {
  return Object.freeze({
    schemaVersion: 1 as const,
    seed: SEED,
    ownerSubjectId: OWNER.ownerSubjectId,
    platform: "linux" as const,
    capabilities: CAPABILITIES,
    secureContentMode: "opaque_test_vault" as const,
    clock,
  });
}

function request() {
  return Object.freeze({
    clientProtocol: Object.freeze({
      min: Object.freeze({ major: 1 as const, minor: 0 as const }),
      max: Object.freeze({ major: 1 as const, minor: 0 }),
    }),
    app: Object.freeze({
      appId: OWNER.appId,
      appVersion: "1.0.0",
      dataCompatibilityVersion: 1,
    }),
    requiredCapabilities: Object.freeze(CAPABILITIES.map((id) => Object.freeze({
      id,
      minMajor: 1,
      minMinor: 0,
      required: true,
    }))),
    optionalCapabilities: Object.freeze([]),
  });
}

async function readyMemoryHost() {
  const observedClock = makeClock();
  const host = createMemoryHost(options(observedClock.clock));
  await host.handshake(request());
  const recovery = getMutationRecoveryInspection(host);
  if (!recovery) throw new Error("missing recovery companion");
  return Object.freeze({ host, recovery, observedClock });
}

function recoveryInput(
  input: Omit<AtomicCommitRecoveryInput, "inputFingerprint">,
): AtomicCommitRecoveryInput {
  const draft = Object.freeze({ ...input, inputFingerprint: DIGEST });
  return Object.freeze({
    ...input,
    inputFingerprint: computeAtomicCommitFingerprint(draft),
  });
}

function ordinaryFingerprint(input: Readonly<{
  id: string;
  expectedRevision: number;
  value: string | null;
}>): `sha256:${string}` {
  return computeAtomicCommitFingerprint(Object.freeze({
    owner: OWNER,
    kind: "settings",
    id: input.id,
    expectedRevision: input.expectedRevision,
    value: input.value,
    codec: CODEC,
  }));
}

function declarationSpecifier(fromDirectory: string, sourceUrl: URL): string {
  let value = relative(fromDirectory, fileURLToPath(sourceUrl)).replaceAll("\\", "/");
  if (!value.startsWith(".")) value = `./${value}`;
  return value.replace(/\.ts$/, ".js");
}

function emitPublicHostProjection(): string {
  const directory = mkdtempSync(join(tmpdir(), "prologue-recovery-public-projection-"));
  try {
    const sourcePath = join(directory, "projection.ts");
    const memory = declarationSpecifier(
      directory,
      new URL("../../src/testing/memory-host.ts", import.meta.url),
    );
    const tauri = declarationSpecifier(
      directory,
      new URL("../../src/host/tauri.ts", import.meta.url),
    );
    writeFileSync(sourcePath, [
      `export { createMemoryHost } from ${JSON.stringify(memory)};`,
      `export type { MemoryHost } from ${JSON.stringify(memory)};`,
      `export { createTauriHost } from ${JSON.stringify(tauri)};`,
      "",
    ].join("\n"), "utf8");
    const program = ts.createProgram([sourcePath], {
      declaration: true,
      emitDeclarationOnly: true,
      exactOptionalPropertyTypes: true,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      noEmitOnError: true,
      noUncheckedIndexedAccess: true,
      skipLibCheck: false,
      strict: true,
      target: ts.ScriptTarget.ES2024,
      types: ["node"],
    });
    let declaration: string | undefined;
    const result = program.emit(undefined, (path, text) => {
      if (basename(path) === "projection.d.ts") declaration = text;
    });
    const diagnostics = ts.getPreEmitDiagnostics(program).concat(result.diagnostics);
    expect(diagnostics.map((diagnostic) => diagnostic.code)).toEqual([]);
    if (declaration === undefined) throw new Error("public projection declaration was not emitted");
    return declaration;
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
}

describe("ITEM-02 bounded mutation recovery inspection", () => {
  it("MRI-01 keeps the companion source-internal with exact frozen carriers", async () => {
    const { host, recovery } = await readyMemoryHost();
    const descriptor = Object.getOwnPropertyDescriptor(host, RECOVERY_INSPECTION);
    expect(descriptor).toMatchObject({
      configurable: false,
      enumerable: false,
      writable: false,
      value: recovery,
    });
    expect(Object.isFrozen(recovery)).toBe(true);
    expect(Object.getOwnPropertyNames(recovery)).toEqual([
      "inspectAtomicCommit",
      "inspectJournalAppend",
      "inspectSchemaApply",
      "inspectSecureDestroy",
      "inspectSecureStage",
      "inspectSecurePublish",
    ]);
    expect(Object.getOwnPropertySymbols(recovery)).toEqual([]);
    expect(Object.keys(host.atomicStore)).toEqual(["get", "list", "commit"]);
    expect(Object.getOwnPropertySymbols(host.atomicStore)).toEqual([ATOMIC_BATCH_STORE]);
    const memorySource = readFileSync(
      new URL("../../src/testing/memory-host.ts", import.meta.url),
      "utf8",
    );
    const tauriSource = readFileSync(
      new URL("../../src/host/tauri/adapter.ts", import.meta.url),
      "utf8",
    );
    expect(memorySource).toMatch(
      /\): \(options: CreateMemoryHostOptions\) => MemoryHost & RecoveryCapableHost/,
    );
    expect(memorySource).toMatch(
      /export function createMemoryHost\(options: CreateMemoryHostOptions\): MemoryHost/,
    );
    expect(tauriSource).toMatch(/\): \(\) => PrologueHost & RecoveryCapableHost/);
    const declaration = emitPublicHostProjection();
    expect(declaration).toContain("createMemoryHost");
    expect(declaration).toContain("MemoryHost");
    expect(declaration).toContain("createTauriHost");
    expect(declaration).not.toMatch(
      /RecoveryCapableHost|MutationRecoveryInspectionPort|RECOVERY_INSPECTION|createMemoryHostFactory|createTauriHostFactory/,
    );
  });

  it("MRI-02 rejects non-closed input and returns exact frozen Schema/Secure snapshots", () => {
    const schema = snapshotSchemaApplyInput(Object.freeze({
      owner: OWNER,
      namespace: NAMESPACE,
      currentVersion: 0,
      targetVersion: 1,
      stepIds: Object.freeze(["runtime-schema.compat-epoch:0-1"]),
      idempotencyKey: "schema-recovery",
    }), "inspection");
    expect(Reflect.ownKeys(schema)).toEqual([
      "form", "owner", "ownerDigest", "namespace", "currentVersion", "targetVersion",
      "stepIds", "idempotencyKey",
    ]);
    expect(Object.isFrozen(schema)).toBe(true);
    const secure = snapshotSecureDestroyInput(Object.freeze({
      owner: OWNER,
      ref: Object.freeze({ kind: "secure-content" as const, id: "secure:one", revision: 1 }),
      expectedRevision: 1,
      idempotencyKey: "destroy-one",
    }));
    expect(Reflect.ownKeys(secure)).toEqual([
      "owner", "ownerDigest", "ref", "expectedRevision", "idempotencyKey",
    ]);
    expect(Object.isFrozen(secure)).toBe(true);
    expect(() => snapshotSchemaApplyInput({ ...schema, extra: true }, "inspection"))
      .toThrow(expect.objectContaining({ code: "RUNTIME_OPTIONS_INVALID" }));
    expect(() => snapshotSecureDestroyInput({ ...secure, extra: true }))
      .toThrow(expect.objectContaining({ code: "RUNTIME_OPTIONS_INVALID" }));
  });

  it("MRI-03 uses one Atomic fingerprint signature and the frozen caller frame", () => {
    const input = recoveryInput({
      owner: OWNER,
      kind: "settings",
      id: "alpha",
      expectedRevision: 0,
      codecId: "utf8",
      codecVersion: 1,
      valueDigest: DIGEST,
      idempotencyKey: "atomic-alpha",
    });
    const canonical = `{"ownerDigest":${JSON.stringify(NAMESPACE)},"kind":"settings","id":"alpha",`
      + `"expectedRevision":0,"codecId":"utf8","codecVersion":1,"valueDigest":${JSON.stringify(DIGEST)},`
      + `"leaseKey":null,"leaseFence":null}`;
    const expected = "sha256:" + createHash("sha256")
      .update("prologue-atomic-commit-v1\0" + canonical, "utf8")
      .digest("hex");
    expect(input.inputFingerprint).toBe(expected);
    const leased = recoveryInput({
      owner: OWNER,
      kind: "settings",
      id: "leased",
      expectedRevision: 7,
      codecId: "utf8",
      codecVersion: 1,
      valueDigest: null,
      leaseKey: "settings-lease",
      leaseFence: 9n,
      idempotencyKey: "atomic-leased",
    });
    const leasedCanonical = `{"ownerDigest":${JSON.stringify(NAMESPACE)},"kind":"settings","id":"leased",`
      + `"expectedRevision":7,"codecId":"utf8","codecVersion":1,"valueDigest":null,`
      + `"leaseKey":"settings-lease","leaseFence":"9"}`;
    expect(leased.inputFingerprint).toBe("sha256:" + createHash("sha256")
      .update("prologue-atomic-commit-v1\0" + leasedCanonical, "utf8")
      .digest("hex"));
    const source = readFileSync(new URL("../../src/storage/atomic-store.ts", import.meta.url), "utf8");
    expect([...source.matchAll(/^export\s+(?:type|interface|function)\s+(\w+)/gm)].map((row) => row[1])).toEqual([
      "AtomicStoreKernelOptions",
      "createAtomicStoreKernel",
    ]);
    expect(source).toContain(
      "export { computeAtomicCommitFingerprint };",
    );
    expect(source).toContain(
      "export type { AtomicCommitFingerprintInput } from \"../kernel/atomic-commit-fingerprint.js\";",
    );
    expect(source).not.toContain("export function computeAtomicCommitFingerprint");
    expect(computeAtomicCommitFingerprint).toBe(computeKernelAtomicCommitFingerprint);
  });

  it("MRI-04 distinguishes Atomic absent/live/tombstone, committed and conflict", async () => {
    const { host, recovery } = await readyMemoryHost();
    const valueBytes = CODEC.encode("one");
    const valueDigest = sha256Digest(valueBytes);
    const absent = recoveryInput({
      owner: OWNER, kind: "settings", id: "alpha", expectedRevision: 0,
      codecId: CODEC.codecId, codecVersion: CODEC.codecVersion, valueDigest,
      idempotencyKey: "absent-alpha",
    });
    await expect(recovery.inspectAtomicCommit(absent)).resolves.toEqual({
      kind: "absent", current: { kind: "absent" },
    });
    const createFingerprint = ordinaryFingerprint({ id: "alpha", expectedRevision: 0, value: "one" });
    await host.atomicStore.commit(Object.freeze({
      owner: OWNER, kind: "settings", id: "alpha", expectedRevision: 0, value: "one", codec: CODEC,
      idempotencyKey: "create-alpha", inputFingerprint: createFingerprint,
    }));
    const live = recoveryInput({ ...absent, idempotencyKey: "live-alpha" });
    await expect(recovery.inspectAtomicCommit(live)).resolves.toMatchObject({
      kind: "absent",
      current: { kind: "live", revision: 1, codecId: "utf8", codecVersion: 1, valueDigest },
    });
    const committed = recoveryInput({ ...absent, idempotencyKey: "create-alpha" });
    await expect(recovery.inspectAtomicCommit(committed)).resolves.toMatchObject({
      kind: "committed", receipt: { revision: 1, inputFingerprint: committed.inputFingerprint },
    });
    const conflict = recoveryInput({ ...absent, id: "different", idempotencyKey: "create-alpha" });
    await expect(recovery.inspectAtomicCommit(conflict)).resolves.toEqual({ kind: "conflict" });
    const deleteFingerprint = ordinaryFingerprint({ id: "alpha", expectedRevision: 1, value: null });
    await host.atomicStore.commit(Object.freeze({
      owner: OWNER, kind: "settings", id: "alpha", expectedRevision: 1, value: null, codec: CODEC,
      idempotencyKey: "delete-alpha", inputFingerprint: deleteFingerprint,
    }));
    const tombstone = recoveryInput({
      ...absent,
      expectedRevision: 1,
      valueDigest: null,
      idempotencyKey: "tombstone-alpha",
    });
    await expect(recovery.inspectAtomicCommit(tombstone)).resolves.toMatchObject({
      kind: "absent", current: { kind: "tombstone", revision: 2, codecId: "utf8", codecVersion: 1 },
    });
  });

  it("MRI-05 retains the hidden Atomic carrier without widening the public Port", async () => {
    const kernel = createAtomicStoreKernel(Object.freeze({ cursorEpoch: DIGEST }));
    const descriptor = Object.getOwnPropertyDescriptor(kernel, ATOMIC_COMMIT_RECOVERY_INSPECTION);
    expect(descriptor).toMatchObject({
      configurable: false,
      enumerable: false,
      writable: false,
    });
    expect(typeof descriptor?.value).toBe("function");
    expect(Object.keys(kernel)).toEqual(["get", "list", "commit"]);
    const { host } = await readyMemoryHost();
    expect(Object.getOwnPropertySymbols(host.atomicStore)).toEqual([ATOMIC_BATCH_STORE]);
  });

  it("MRI-06 delegates Journal inspection to the accepted retained relation", async () => {
    const { host, recovery } = await readyMemoryHost();
    const identity = Object.freeze({ idempotencyKey: "journal-one", inputFingerprint: DIGEST });
    await host.journalStore.append(Object.freeze({
      owner: OWNER,
      streamKey: "events",
      expectedPhysicalOffset: 0n,
      bytes: new Uint8Array([1, 2, 3]),
      identity,
    }));
    const input = Object.freeze({ owner: OWNER, streamKey: "events", identity });
    expect(await recovery.inspectJournalAppend(input)).toEqual(await host.journalStore.inspectAppend(input));
  });

  it("MRI-07 proves Schema absent then ordered committed without Clock or lease inspection", async () => {
    const { host, recovery } = await readyMemoryHost();
    const input = Object.freeze({
      owner: OWNER,
      namespace: NAMESPACE,
      currentVersion: 0,
      targetVersion: 1,
      stepIds: Object.freeze(["runtime-schema.compat-epoch:0-1"]),
      idempotencyKey: "schema-one",
    });
    await expect(recovery.inspectSchemaApply(input)).resolves.toMatchObject({
      kind: "absent", state: { currentVersion: 0 },
    });
    const lease = await host.leaseStore.acquire(Object.freeze({
      owner: OWNER, key: "runtime-schema", holder: "runtime-one", ttlMs: 60_000,
    }));
    await host.schema.apply(Object.freeze({ ...input, leaseFence: lease.fence }));
    await expect(recovery.inspectSchemaApply(input)).resolves.toMatchObject({
      kind: "committed",
      receipt: {
        currentVersion: 1,
        targetVersion: 1,
        stepReceipts: [{ stepId: "runtime-schema.compat-epoch:0-1", state: "verified" }],
      },
    });
  });

  it("MRI-08 returns all bounded Secure destroy outcomes without authorizeUse", async () => {
    const { host, recovery } = await readyMemoryHost();
    const provisioned = await host.secureContent.provisionKeyScope(Object.freeze({
      owner: OWNER,
      aad: "session:recovery-one",
      purpose: "session" as const,
      idempotencyKey: "provision-one",
    }));
    const input = Object.freeze({
      owner: OWNER,
      ref: provisioned.ref,
      expectedRevision: 1,
      idempotencyKey: "destroy-one",
    });
    await expect(recovery.inspectSecureDestroy(input)).resolves.toEqual({
      kind: "not_committed", activeRevision: 1,
    });
    await host.secureContent.destroy(input);
    await expect(recovery.inspectSecureDestroy(input)).resolves.toMatchObject({
      kind: "committed", receipt: { keyDestroyed: true, idempotencyKey: "destroy-one" },
    });
    const second = await host.secureContent.provisionKeyScope(Object.freeze({
      owner: OWNER,
      aad: "session:recovery-two",
      purpose: "session" as const,
      idempotencyKey: "provision-two",
    }));
    await expect(recovery.inspectSecureDestroy(Object.freeze({ ...input, ref: second.ref })))
      .resolves.toEqual({ kind: "conflict" });
    await expect(recovery.inspectSecureDestroy(Object.freeze({
      ...input,
      ref: Object.freeze({ kind: "secure-content" as const, id: "secure:missing", revision: 1 }),
      idempotencyKey: "destroy-missing",
    }))).resolves.toEqual({ kind: "unknown" });
  });

  it("MRI-09 inspections are frozen and do not sample Clock or create shadow facts", async () => {
    const { recovery, observedClock } = await readyMemoryHost();
    const before = observedClock.calls();
    const atomic = await recovery.inspectAtomicCommit(recoveryInput({
      owner: OWNER, kind: "settings", id: "clock-free", expectedRevision: 0,
      codecId: "utf8", codecVersion: 1, valueDigest: null, idempotencyKey: "clock-free",
    }));
    const schema = await recovery.inspectSchemaApply(Object.freeze({
      owner: OWNER,
      namespace: NAMESPACE,
      currentVersion: 0,
      targetVersion: 1,
      stepIds: Object.freeze(["runtime-schema.compat-epoch:0-1"]),
      idempotencyKey: "clock-free-schema",
    }));
    expect(observedClock.calls()).toBe(before);
    expect(Object.isFrozen(atomic)).toBe(true);
    expect(Object.isFrozen(schema)).toBe(true);
  });

  it("MRI-10 validates the hand-authored literal wire/topology fixture", () => {
    const fixture = JSON.parse(readFileSync(
      new URL("../fixtures/item-02/mutation-recovery-inspection-v1.json", import.meta.url),
      "utf8",
    )) as unknown;
    expect(fixture).toEqual({
      schemaVersion: 1,
      topology: { commandCount: 66, capabilityCount: 20, bridgeMethodCount: 66 },
      variants: [
        {
          operation: "atomic",
          commandId: "plugin:prologue-host|atomic_get_v1",
          bridgeMethod: "atomicGet",
          legacyRequestKeys: ["owner", "kind", "id", "codecId", "codecVersion"],
          inspectRequestKeys: [
            "mode", "owner", "kind", "id", "expectedRevision", "codecId", "codecVersion",
            "valueDigest", "idempotencyKey", "inputFingerprint",
          ],
          inspectLeaseRequestKeys: [
            "mode", "owner", "kind", "id", "expectedRevision", "codecId", "codecVersion",
            "valueDigest", "leaseKey", "leaseFence", "idempotencyKey", "inputFingerprint",
          ],
          inspectionKinds: ["absent", "committed", "conflict"],
          currentKinds: ["absent", "live", "tombstone"],
        },
        {
          operation: "journal",
          commandId: "plugin:prologue-host|journal_append_v1",
          bridgeMethod: "journalAppend",
          legacyRequestKeys: [
            "mode", "owner", "streamKey", "expectedPhysicalOffset", "bytes", "clock",
          ],
          inspectRequestKeys: ["mode", "owner", "streamKey", "identity"],
          inspectionKinds: ["absent", "committed", "conflict"],
        },
        {
          operation: "schema",
          commandId: "plugin:prologue-host|schema_inspect_v1",
          bridgeMethod: "schemaInspect",
          legacyRequestKeys: ["owner", "namespace"],
          inspectRequestKeys: [
            "mode", "owner", "namespace", "currentVersion", "targetVersion", "stepIds",
            "idempotencyKey",
          ],
          inspectionKinds: ["absent", "committed", "conflict"],
        },
        {
          operation: "secure",
          commandId: "plugin:prologue-host|secure_destroy_v1",
          bridgeMethod: "secureDestroy",
          legacyRequestKeys: ["owner", "ref", "expectedRevision", "idempotencyKey"],
          inspectRequestKeys: ["mode", "owner", "ref", "expectedRevision", "idempotencyKey"],
          inspectionKinds: ["committed", "conflict", "not_committed", "unknown"],
        },
        {
          operation: "secure-stage",
          commandId: "plugin:prologue-host|secure_begin_stage_v1",
          bridgeMethod: "secureBeginStage",
          legacyRequestKeys: ["owner", "aad", "plaintext", "idempotencyKey"],
          inspectRequestKeys: [
            "mode", "owner", "aadDigest", "contentDigest", "idempotencyKey", "inputFingerprint",
          ],
          inspectionKinds: ["absent", "committed", "conflict", "unknown"],
          currentStates: ["unpublished", "active", "destroyed"],
        },
        {
          operation: "secure-publish",
          commandId: "plugin:prologue-host|secure_publish_v1",
          bridgeMethod: "securePublish",
          legacyRequestKeys: ["owner", "ref", "expectedRevision", "idempotencyKey"],
          inspectRequestKeys: [
            "mode", "owner", "ref", "expectedRevision", "idempotencyKey", "inputFingerprint",
          ],
          inspectionKinds: ["absent", "committed", "conflict", "unknown"],
        },
      ],
    });
  });

  it("MRI-11 keeps legacy recovery DTOs and appends stage/publish on their owner commands", () => {
    const source = readFileSync(new URL("../../src/host/tauri/adapter.ts", import.meta.url), "utf8");
    expect(source).toContain("active.bridge.atomicGet(Object.freeze({");
    expect(source).toContain("active.bridge.schemaInspect(Object.freeze({");
    expect(source).toContain("active.bridge.secureDestroy(Object.freeze({");
    expect(source).toContain("active.bridge.secureBeginStage(Object.freeze({");
    expect(source).toContain("active.bridge.securePublish(Object.freeze({");
    expect(source).toContain("mode: \"inspect\" as const");
    expect(source).not.toContain("mutationRecoveryInspect");
  });

  it("MRI-12 erases recovery types from package/API surfaces and preserves topology", () => {
    const packageInfo = readFileSync(new URL("../../src/package-info.ts", import.meta.url), "utf8");
    const tauriPublic = readFileSync(new URL("../../src/host/tauri.ts", import.meta.url), "utf8");
    const api = readFileSync(
      new URL("../../../../api-report/@prologue-sdk.api.md", import.meta.url),
      "utf8",
    );
    for (const text of [packageInfo, tauriPublic, api]) {
      expect(text).not.toMatch(/RecoveryCapableHost|MutationRecoveryInspectionPort|RECOVERY_INSPECTION/);
    }
    expect(getMutationRecoveryInspection({} as never)).toBeUndefined();
  });
});
