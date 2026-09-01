import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAdminError, type AdminErrorCode } from "../../src/admin/core/domain/errors.js";
import { createRuntimeHostError, type RuntimeHostErrorCode } from "../../src/kernel/runtime-error.js";
import type { ExactRef, OwnerScope } from "../../src/kernel/identity.js";
import {
  createCredentialDomainError,
  type CredentialErrorCode,
} from "../../src/model/core/domain/credential.js";
import {
  createModelResolutionError,
  createProviderProtocolError,
  mapAttachmentError,
  parseModelCatalogDefinition,
  providerAdapterDescriptorDigest,
  type ModelResolutionErrorCode,
} from "../../src/model/core/index.js";
import { createProviderAdapterRegistry } from "../../src/model/adapters/provider-adapter-registry.js";
import { OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR } from "../../src/model/adapters/openai.js";

const rawFreeze = vi.hoisted(() => ({
  factoryInput: undefined as unknown,
  service: null as object | null,
  freezeInputs: [] as unknown[],
  readInputs: [] as unknown[],
  commandKeyInputs: [] as unknown[],
  useInputs: [] as unknown[],
  receivers: [] as boolean[],
  freezeImpl: async (_input: unknown): Promise<unknown> => undefined,
  readImpl: async (_input: unknown): Promise<unknown> => undefined,
  commandKeyImpl: async (_input: unknown): Promise<unknown> => undefined,
  useImpl: async (_input: unknown): Promise<unknown> => undefined,
}));

vi.mock("../../src/admin/core/application/freeze-service.js", () => ({
  createAdminFreezeService(factoryInput: unknown) {
    rawFreeze.factoryInput = factoryInput;
    const service = Object.freeze({
      async freeze(input: unknown) {
        rawFreeze.freezeInputs.push(input);
        rawFreeze.receivers.push(this === service);
        return Reflect.apply(rawFreeze.freezeImpl, this, [input]);
      },
      async readBundle(input: unknown) {
        rawFreeze.readInputs.push(input);
        rawFreeze.receivers.push(this === service);
        return Reflect.apply(rawFreeze.readImpl, this, [input]);
      },
      async readBundleByCommandKey(input: unknown) {
        rawFreeze.commandKeyInputs.push(input);
        rawFreeze.receivers.push(this === service);
        return Reflect.apply(rawFreeze.commandKeyImpl, this, [input]);
      },
      async resolveForUse(input: unknown) {
        rawFreeze.useInputs.push(input);
        rawFreeze.receivers.push(this === service);
        return Reflect.apply(rawFreeze.useImpl, this, [input]);
      },
    });
    rawFreeze.service = service;
    return service;
  },
}));

import { createModelResolutionFreezeAdapter } from "../../src/model/adapters/model-resolution-freeze.js";
import { createModelResolutionCredentialAdapter } from "../../src/model/adapters/model-resolution-credential.js";
import { computeCapabilityContextDigestFromInput } from "../../src/model/core/index.js";

const fixture = JSON.parse(readFileSync(
  new URL("../fixtures/item-03/model-resolution-v1.json", import.meta.url),
  "utf8",
)) as Readonly<{ models: readonly Readonly<{ definition: unknown }>[] }>;

const D1 = ("sha256:" + "1".repeat(64)) as `sha256:${string}`;
const D2 = ("sha256:" + "2".repeat(64)) as `sha256:${string}`;
const D3 = ("sha256:" + "3".repeat(64)) as `sha256:${string}`;
const OWNER = deepFreeze({ appId: "app:resolution-adapter", ownerSubjectId: "owner:resolution-adapter" });
const FOREIGN_OWNER = deepFreeze({ appId: "app:foreign", ownerSubjectId: "owner:foreign" });
const SESSION_REF = ref("session", "session:resolution-adapter");
const OPERATION_REF = ref("operation", "operation:resolution-adapter");
const MODEL_REF = ref("model", "model:gpt-4");
const OTHER_MODEL_REF = ref("model", "model:other");
const BUNDLE_REF = ref("frozen-resource-bundle", "bundle:resolution-adapter");
const OTHER_BUNDLE_REF = ref("frozen-resource-bundle", "bundle:other");
const CREDENTIAL_REF = ref("credential", "credential:resolution-adapter");
const OTHER_CREDENTIAL_REF = ref("credential", "credential:other");

function deepFreeze<T>(input: T): T {
  if (typeof input !== "object" || input === null || Object.isFrozen(input)) return input;
  for (const key of Reflect.ownKeys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (descriptor && "value" in descriptor) deepFreeze(descriptor.value);
  }
  return Object.freeze(input);
}

function ref<K extends string>(kind: K, id: string, revision = 1): ExactRef<K> {
  return deepFreeze({ kind, id, revision });
}

const definition = parseModelCatalogDefinition(deepFreeze({
  schemaVersion: 1,
  entryType: "model",
  model: fixture.models[0]!.definition,
}));

const snapshot = deepFreeze({
  ref: MODEL_REF,
  owner: OWNER,
  state: "active" as const,
  fingerprint: D1,
  value: definition,
  createdAtMs: 10,
  updatedAtMs: 20,
});

const rawReceipt = deepFreeze({
  bundleRef: BUNDLE_REF,
  sessionRef: SESSION_REF,
  resources: [{ snapshot, deletePolicy: "preserve_frozen_snapshot" as const }],
  capabilityContextDigest: D2,
  issuedAtMs: 30,
  commandFingerprint: D3,
  receiptDigest: D1,
});

const rawUse = deepFreeze({
  bundleRef: BUNDLE_REF,
  receiptDigest: D1,
  resourceRef: MODEL_REF,
  snapshot,
  observedRecord: {
    ref: ref("model", MODEL_REF.id, 2),
    valueDigest: D3,
    recordType: "live" as const,
  },
  capabilityContextDigest: D2,
  useDigest: D3,
});

const freezeInput = deepFreeze({
  sessionRef: SESSION_REF,
  resources: [{ ref: MODEL_REF, expectedFingerprint: D1 }],
  capabilityContextDigest: D2,
  idempotencyKey: "resolution-adapter-freeze",
});

const readInput = deepFreeze({
  bundleRef: BUNDLE_REF,
  expectedReceiptDigest: D1,
  sessionRef: SESSION_REF,
  capabilityContextDigest: D2,
});

const useInput = deepFreeze({
  bundleRef: BUNDLE_REF,
  expectedReceiptDigest: D1,
  sessionRef: SESSION_REF,
  resourceRef: MODEL_REF,
  capabilityContextDigest: D2,
});

const factoryStore = deepFreeze({
  get: async () => null,
  list: async () => deepFreeze({ items: [], snapshotDigest: D1 }),
  commit: async () => { throw new Error("unused"); },
});
const factoryClock = deepFreeze({
  now: () => deepFreeze({ wallTimeMs: 30, monotonicMs: 30, clockFingerprint: D3 }),
});

function newFreezePort() {
  return createModelResolutionFreezeAdapter({ owner: OWNER, store: factoryStore, clock: factoryClock });
}

async function expectResolution(
  action: () => Promise<unknown>,
  code: ModelResolutionErrorCode,
): Promise<unknown> {
  let caught: unknown;
  try {
    await action();
  } catch (error) {
    caught = error;
  }
  const canonical = createModelResolutionError(code);
  expect(caught).toBeInstanceOf(Error);
  expect(caught).toMatchObject({
    name: canonical.name,
    code,
    retry: canonical.retry,
    recovery: canonical.recovery,
  });
  expect(Object.keys(caught as object).sort()).toEqual(Object.keys(canonical).sort());
  expect(JSON.stringify(caught)).not.toMatch(/cause|ownerSubjectId|raw|secret|stack|\/Users\//i);
  return caught;
}

type Hostile = Readonly<{ label: string; value: unknown; accessorCalls: () => number }>;

function hostileShapes(base: Readonly<Record<string, unknown>>, accessorKey: string): readonly Hostile[] {
  let calls = 0;
  const accessor = { ...base };
  Object.defineProperty(accessor, accessorKey, {
    get() { calls += 1; return base[accessorKey]; },
    enumerable: true,
    configurable: true,
  });
  const withSymbol = { ...base };
  Object.defineProperty(withSymbol, Symbol("foreign"), { value: true, enumerable: true });
  const inherited = Object.assign(Object.create({ inherited: true }), base);
  return Object.freeze([
    { label: "accessor", value: Object.freeze(accessor), accessorCalls: () => calls },
    {
      label: "throwing Proxy",
      value: new Proxy(base, { getPrototypeOf() { throw new Error("proxy trap"); } }),
      accessorCalls: () => 0,
    },
    { label: "extra", value: Object.freeze({ ...base, extra: true }), accessorCalls: () => 0 },
    { label: "symbol", value: Object.freeze(withSymbol), accessorCalls: () => 0 },
    { label: "inherited/class", value: Object.freeze(inherited), accessorCalls: () => 0 },
    { label: "mutable", value: { ...base }, accessorCalls: () => 0 },
  ]);
}

function replaceReceipt(overrides: Readonly<Record<string, unknown>>): unknown {
  return deepFreeze({ ...rawReceipt, ...overrides });
}

function replaceSnapshot(overrides: Readonly<Record<string, unknown>>): unknown {
  return deepFreeze({ ...snapshot, ...overrides });
}

function receiptWithSnapshot(nextSnapshot: unknown): unknown {
  return replaceReceipt({
    resources: deepFreeze([{ snapshot: nextSnapshot, deletePolicy: "preserve_frozen_snapshot" }]),
  });
}

function replaceUse(overrides: Readonly<Record<string, unknown>>): unknown {
  return deepFreeze({ ...rawUse, ...overrides });
}

const commandRequirement = deepFreeze({
  schemaVersion: 1 as const,
  input: ["text"],
  toolCalls: false,
  nativeStructuredOutput: false,
  reasoning: "none" as const,
  options: { seed: false, parallelToolCalls: false },
});
const commandSelection = deepFreeze({ kind: "exact" as const, modelRef: MODEL_REF });
const commandKeyInput = deepFreeze({
  sessionRef: SESSION_REF,
  operationRef: OPERATION_REF,
  selection: commandSelection,
  requiredCapabilities: commandRequirement,
  idempotencyKey: "resolution-adapter-command-key",
});
const commandDigest = computeCapabilityContextDigestFromInput(deepFreeze({
  schemaVersion: 1 as const,
  sessionRef: SESSION_REF,
  operationRef: OPERATION_REF,
  selection: commandSelection,
  requiredCapabilities: commandRequirement,
  idempotencyKey: "resolution-adapter-command-key",
}));
const commandReceipt = deepFreeze({
  ...rawReceipt,
  operationRef: OPERATION_REF,
  capabilityContextDigest: commandDigest,
});
const commandPresent = deepFreeze({
  kind: "present" as const,
  receipt: commandReceipt,
});
const commandAbsent = deepFreeze({ kind: "absent" as const });

beforeEach(() => {
  rawFreeze.factoryInput = undefined;
  rawFreeze.service = null;
  rawFreeze.freezeInputs.length = 0;
  rawFreeze.readInputs.length = 0;
  rawFreeze.commandKeyInputs.length = 0;
  rawFreeze.useInputs.length = 0;
  rawFreeze.receivers.length = 0;
  rawFreeze.freezeImpl = async () => rawReceipt;
  rawFreeze.readImpl = async () => rawReceipt;
  rawFreeze.commandKeyImpl = async () => commandAbsent;
  rawFreeze.useImpl = async () => rawUse;
});

describe("WO-ITEM-03-027 Model Resolution adapters", () => {
  it("projects freeze/readBundle/resolveForUse with exact copied inputs and captured receivers", async () => {
    const port = newFreezePort();
    const frozen = await port.freeze(freezeInput);
    await expect(port.readBundle(readInput)).resolves.toBeUndefined();
    const use = await port.resolveForUse(useInput);

    expect(rawFreeze.receivers).toEqual([true, true, true]);
    expect(rawFreeze.freezeInputs).toHaveLength(1);
    expect(rawFreeze.readInputs).toHaveLength(1);
    expect(rawFreeze.useInputs).toHaveLength(1);
    expect(rawFreeze.freezeInputs[0]).not.toBe(freezeInput);
    expect(rawFreeze.readInputs[0]).not.toBe(readInput);
    expect(rawFreeze.useInputs[0]).not.toBe(useInput);
    expect(Object.keys(rawFreeze.freezeInputs[0] as object).sort()).toEqual([
      "capabilityContextDigest", "idempotencyKey", "resources", "sessionRef",
    ]);
    expect(Object.keys(rawFreeze.readInputs[0] as object).sort()).toEqual([
      "bundleRef", "capabilityContextDigest", "expectedReceiptDigest", "sessionRef",
    ]);
    expect(Object.keys(rawFreeze.useInputs[0] as object).sort()).toEqual([
      "bundleRef", "capabilityContextDigest", "expectedReceiptDigest", "resourceRef", "sessionRef",
    ]);
    expect(Object.isFrozen(rawFreeze.freezeInputs[0])).toBe(true);
    expect(Object.isFrozen(rawFreeze.readInputs[0])).toBe(true);
    expect(Object.isFrozen(rawFreeze.useInputs[0])).toBe(true);

    expect(Object.keys(frozen).sort()).toEqual(["bundleRef", "receiptDigest", "resources"]);
    expect(Object.keys(frozen.resources[0]!).sort()).toEqual(["snapshot"]);
    expect(Object.keys(frozen.resources[0]!.snapshot).sort()).toEqual([
      "createdAtMs", "fingerprint", "ref", "updatedAtMs", "value",
    ]);
    expect(Object.keys(use).sort()).toEqual(["snapshot", "useDigest"]);
    expect(Object.isFrozen(frozen)).toBe(true);
    expect(Object.isFrozen(use)).toBe(true);
    expect(Object.keys(rawFreeze.factoryInput as object).sort()).toEqual([
      "clock", "deletePolicy", "owner", "resourceKind", "store", "storedRecordCodec",
    ]);
    expect(rawFreeze.factoryInput).toMatchObject({
      resourceKind: "model",
      deletePolicy: "preserve_frozen_snapshot",
    });
  });

  it("copies and cross-links the operation-scoped branch for all three freeze methods", async () => {
    const operationReceipt = deepFreeze({ ...rawReceipt, operationRef: OPERATION_REF });
    rawFreeze.freezeImpl = async () => operationReceipt;
    rawFreeze.readImpl = async () => operationReceipt;
    const operationFreeze = deepFreeze({ ...freezeInput, operationRef: OPERATION_REF });
    const operationRead = deepFreeze({ ...readInput, operationRef: OPERATION_REF });
    const operationUse = deepFreeze({ ...useInput, operationRef: OPERATION_REF });
    const port = newFreezePort();
    await expect(port.freeze(operationFreeze)).resolves.toMatchObject({ bundleRef: BUNDLE_REF });
    await expect(port.readBundle(operationRead)).resolves.toBeUndefined();
    await expect(port.resolveForUse(operationUse)).resolves.toMatchObject({ useDigest: D3 });
    for (const captured of [rawFreeze.freezeInputs[0], rawFreeze.readInputs[0], rawFreeze.useInputs[0]]) {
      expect(Object.keys(captured as object)).toContain("operationRef");
      expect((captured as { operationRef: unknown }).operationRef).toEqual(OPERATION_REF);
      expect((captured as { operationRef: unknown }).operationRef).not.toBe(OPERATION_REF);
    }
    expect(rawFreeze.receivers).toEqual([true, true, true]);
  });

  it("captures Credential inspect once, preserves receiver, and projects live/deleted exact DTOs", async () => {
    const calls: unknown[] = [];
    const credentials = {
      async inspect(input: unknown) {
        calls.push({ receiver: this === credentials, input });
        return calls.length === 1
          ? deepFreeze({
              ref: CREDENTIAL_REF,
              providerId: "openai",
              label: "Resolution credential",
              state: "ready" as const,
              createdAtMs: 10,
              updatedAtMs: 20,
            })
          : deepFreeze({ ref: CREDENTIAL_REF, state: "deleted" as const });
      },
    };
    const port = createModelResolutionCredentialAdapter({ credentials });
    credentials.inspect = async () => { throw new Error("replacement must not be called"); };
    const ready = await port.inspect(CREDENTIAL_REF);
    const deleted = await port.inspect(CREDENTIAL_REF);
    expect(calls).toHaveLength(2);
    expect(calls).toEqual([
      { receiver: true, input: expect.not.objectContaining({ label: expect.anything() }) },
      { receiver: true, input: expect.not.objectContaining({ label: expect.anything() }) },
    ]);
    expect((calls[0] as { input: unknown }).input).not.toBe(CREDENTIAL_REF);
    expect(Object.keys((calls[0] as { input: object }).input).sort()).toEqual(["id", "kind", "revision"]);
    expect(Object.isFrozen((calls[0] as { input: object }).input)).toBe(true);
    expect(ready).toEqual({ ref: CREDENTIAL_REF, state: "ready", providerId: "openai" });
    expect(deleted).toEqual({ ref: CREDENTIAL_REF, state: "deleted" });
    expect(Object.keys(ready).sort()).toEqual(["providerId", "ref", "state"]);
    expect(Object.keys(deleted).sort()).toEqual(["ref", "state"]);
    expect(Object.isFrozen(ready)).toBe(true);
    expect(Object.isFrozen(deleted)).toBe(true);
  });

  const adminMappings: readonly [AdminErrorCode, ModelResolutionErrorCode][] = [
    ["ADMIN_INPUT_INVALID", "MODEL_INPUT_INVALID"],
    ["RESOURCE_ALREADY_EXISTS", "RECONCILIATION_REQUIRED"],
    ["RESOURCE_NOT_FOUND", "RECONCILIATION_REQUIRED"],
    ["REVISION_CONFLICT", "RECONCILIATION_REQUIRED"],
    ["RESOURCE_TOMBSTONED", "MODEL_REF_STALE"],
    ["RESOURCE_IN_USE", "RECONCILIATION_REQUIRED"],
    ["DELETE_NOT_ALLOWED", "RECONCILIATION_REQUIRED"],
    ["RESOURCE_REVOKED", "MODEL_REF_STALE"],
    ["QUERY_INVALID", "RECONCILIATION_REQUIRED"],
    ["CURSOR_INVALID", "RECONCILIATION_REQUIRED"],
    ["REF_STALE", "MODEL_REF_STALE"],
    ["FINGERPRINT_MISMATCH", "MODEL_REF_STALE"],
    ["RESOURCE_DISABLED", "MODEL_RESOLUTION_DENIED"],
    ["RESOLUTION_DENIED", "MODEL_RESOLUTION_DENIED"],
    ["ATTACHMENT_MISSING", "ATTACHMENT_MISSING"],
    ["ATTACHMENT_MISMATCH", "ATTACHMENT_MISMATCH"],
    ["ATTACHMENT_DUPLICATE", "ATTACHMENT_MISMATCH"],
    ["IDEMPOTENCY_CONFLICT", "IDEMPOTENCY_CONFLICT"],
    ["CONFORMANCE_SETUP_INVALID", "RECONCILIATION_REQUIRED"],
    ["CONTRACT_MISMATCH", "RECONCILIATION_REQUIRED"],
    ["SECURITY_CLAIM_INVALID", "RECONCILIATION_REQUIRED"],
  ];

  it.each(adminMappings)("maps strict Admin %s to %s", async (source, expected) => {
    rawFreeze.freezeImpl = async () => { throw createAdminError({ code: source }); };
    await expectResolution(() => newFreezePort().freeze(freezeInput), expected);
    expect(rawFreeze.freezeInputs).toHaveLength(1);
  });

  const runtimeCodes: readonly RuntimeHostErrorCode[] = [
    "RUNTIME_OPTIONS_INVALID", "RUNTIME_IDENTITY_REJECTED", "STORAGE_OPEN_FAILED",
    "RUNTIME_FAILED", "RUNTIME_CANCELLED", "RUNTIME_STARTUP_TIMEOUT",
    "RUNTIME_CAPABILITY_UNAVAILABLE", "HOST_PROTOCOL_INCOMPATIBLE", "HOST_MANIFEST_INVALID",
    "HOST_CAPABILITY_MISSING", "HOST_COMMAND_MISSING", "HOST_TRANSPORT_UNAVAILABLE",
    "HOST_RESPONSE_INVALID", "NOT_FOUND", "REVISION_CONFLICT", "CURSOR_INVALID",
    "STORAGE_CORRUPT", "STORAGE_UNAVAILABLE", "SEQUENCE_CONFLICT", "LEASE_HELD", "LEASE_LOST",
    "CLOCK_UNSAFE", "SECURE_CONTENT_UNAVAILABLE", "AAD_MISMATCH", "KEY_NOT_FOUND",
    "PURGE_UNCERTAIN", "IDEMPOTENCY_CONFLICT", "SHUTDOWN_TIMEOUT", "SHUTDOWN_INCOMPLETE",
    "RUNTIME_NOT_READY", "SCHEMA_NEWER_THAN_RUNTIME", "SCHEMA_PATH_UNAVAILABLE",
    "MIGRATION_LEASE_LOST", "MIGRATION_STEP_FAILED",
  ];

  it.each(runtimeCodes)("maps strict Runtime %s without raw context", async (source) => {
    const rawError = createRuntimeHostError(
      source,
      source === "REVISION_CONFLICT" ? deepFreeze({ currentRevision: 2 }) : undefined,
    );
    rawFreeze.freezeImpl = async () => { throw rawError; };
    await expectResolution(
      () => newFreezePort().freeze(freezeInput),
      source === "RUNTIME_OPTIONS_INVALID" ? "MODEL_INPUT_INVALID" : "RECONCILIATION_REQUIRED",
    );
    expect(rawFreeze.freezeInputs).toHaveLength(1);
  });

  const credentialMappings: readonly [CredentialErrorCode, ModelResolutionErrorCode][] = [
    ["CREDENTIAL_NOT_FOUND", "CREDENTIAL_NOT_FOUND"],
    ["REAUTH_REQUIRED", "REAUTH_REQUIRED"],
    ["CREDENTIAL_UNAVAILABLE", "CREDENTIAL_UNAVAILABLE"],
    ["CREDENTIAL_INVALID", "MODEL_INPUT_INVALID"],
    ["IDEMPOTENCY_CONFLICT", "IDEMPOTENCY_CONFLICT"],
    ["CREDENTIAL_REVISION_CONFLICT", "RECONCILIATION_REQUIRED"],
    ["RECONCILIATION_REQUIRED", "RECONCILIATION_REQUIRED"],
  ];

  it.each(credentialMappings)("maps strict Credential %s to %s", async (source, expected) => {
    let calls = 0;
    const port = createModelResolutionCredentialAdapter({
      credentials: {
        async inspect() { calls += 1; throw createCredentialDomainError(source); },
      },
    });
    await expectResolution(() => port.inspect(CREDENTIAL_REF), expected);
    expect(calls).toBe(1);
  });

  function frozenData(value: unknown, enumerable: boolean): PropertyDescriptor {
    return { configurable: false, enumerable, value, writable: false };
  }

  function cloneAcceptedError(
    source: Error,
    extras: readonly (readonly [PropertyKey, PropertyDescriptor])[] = [],
  ): Error {
    const clone = new Error(source.message);
    Object.defineProperties(clone, Object.getOwnPropertyDescriptors(source));
    for (const [key, descriptor] of extras) Object.defineProperty(clone, key, descriptor);
    return Object.freeze(clone);
  }

  const jscEngineKeys = Object.freeze([
    ["line", frozenData(2, false)],
    ["column", frozenData(7770, false)],
    ["sourceURL", frozenData("tauri://localhost/assets/main.js", false)],
  ] as const);

  it("maps JSC-stamped CREDENTIAL_NOT_FOUND without treating engine keys as extra", async () => {
    const stamped = cloneAcceptedError(
      createCredentialDomainError("CREDENTIAL_NOT_FOUND"),
      jscEngineKeys,
    );
    const port = createModelResolutionCredentialAdapter({
      credentials: { async inspect() { throw stamped; } },
    });
    await expectResolution(() => port.inspect(CREDENTIAL_REF), "CREDENTIAL_NOT_FOUND");
  });

  it("still reconciles enumerable JSC-named extra keys on credential errors", async () => {
    const stamped = cloneAcceptedError(
      createCredentialDomainError("CREDENTIAL_NOT_FOUND"),
      [["line", frozenData(2, true)]],
    );
    const port = createModelResolutionCredentialAdapter({
      credentials: { async inspect() { throw stamped; } },
    });
    await expectResolution(() => port.inspect(CREDENTIAL_REF), "RECONCILIATION_REQUIRED");
  });

  it("maps JSC-stamped Provider ATTACHMENT_MISSING without treating engine keys as extra", () => {
    const stamped = cloneAcceptedError(
      createProviderProtocolError("ATTACHMENT_MISSING"),
      jscEngineKeys,
    );
    try {
      mapAttachmentError(stamped);
      throw new Error("expected ATTACHMENT_MISSING");
    } catch (error) {
      expect(error).toMatchObject({ name: "ModelDomainError", code: "ATTACHMENT_MISSING" });
    }
  });

  it("still reconciles enumerable JSC-named extra keys on Provider ATTACHMENT_MISSING", () => {
    const stamped = cloneAcceptedError(
      createProviderProtocolError("ATTACHMENT_MISSING"),
      [["line", frozenData(2, true)]],
    );
    try {
      mapAttachmentError(stamped);
      throw new Error("expected RECONCILIATION_REQUIRED");
    } catch (error) {
      expect(error).toMatchObject({ code: "RECONCILIATION_REQUIRED" });
    }
  });

  it("maps JSC-stamped owner ATTACHMENT_MISSING through registry resolveUseLease", () => {
    const ownerMissing = new Error("ATTACHMENT_MISSING");
    Object.defineProperties(ownerMissing, {
      message: frozenData("ATTACHMENT_MISSING", false),
      stack: frozenData(undefined, false),
      code: frozenData("ATTACHMENT_MISSING", true),
      retry: frozenData("after_refresh", true),
      recovery: frozenData("reattach", true),
    });
    for (const [key, descriptor] of jscEngineKeys) {
      Object.defineProperty(ownerMissing, key, descriptor);
    }
    Object.freeze(ownerMissing);
    const registry = createProviderAdapterRegistry({
      attachments: {
        attach() { throw new Error("unused attach"); },
        resolveUseLease() { throw ownerMissing; },
        detach() { throw new Error("unused detach"); },
      },
    });
    try {
      registry.resolveUseLease(Object.freeze({
        descriptor: OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR,
        expectedDescriptorDigest: providerAdapterDescriptorDigest(OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR),
      }));
      throw new Error("expected ATTACHMENT_MISSING");
    } catch (error) {
      expect(error).toMatchObject({ name: "ProviderProtocolError", code: "ATTACHMENT_MISSING" });
    }
  });

  it.each(hostileShapes(rawReceipt, "bundleRef"))(
    "rejects freeze raw receipt hostile $label without invoking accessors",
    async ({ value, accessorCalls }) => {
      rawFreeze.freezeImpl = async () => value;
      await expectResolution(() => newFreezePort().freeze(freezeInput), "RECONCILIATION_REQUIRED");
      expect(accessorCalls()).toBe(0);
      expect(rawFreeze.freezeInputs).toHaveLength(1);
    },
  );

  it.each(hostileShapes(rawReceipt, "receiptDigest"))(
    "rejects readBundle raw receipt hostile $label without invoking accessors",
    async ({ value, accessorCalls }) => {
      rawFreeze.readImpl = async () => value;
      await expectResolution(() => newFreezePort().readBundle(readInput), "RECONCILIATION_REQUIRED");
      expect(accessorCalls()).toBe(0);
      expect(rawFreeze.readInputs).toHaveLength(1);
    },
  );

  it.each([
    ["freeze", () => newFreezePort().freeze(freezeInput), () => rawFreeze.freezeInputs.length],
    ["readBundle", () => newFreezePort().readBundle(readInput), () => rawFreeze.readInputs.length],
  ] as const)("maps %s null raw receipt to stable reconciliation", async (_method, action, calls) => {
    rawFreeze.freezeImpl = async () => null;
    rawFreeze.readImpl = async () => null;
    const caught = await expectResolution(action, "RECONCILIATION_REQUIRED");
    expect((caught as Error).message).toBe("RECONCILIATION_REQUIRED");
    expect(calls()).toBe(1);
  });

  it.each([
    ["freeze", () => newFreezePort().freeze(freezeInput), () => rawFreeze.freezeInputs.length],
    ["readBundle", () => newFreezePort().readBundle(readInput), () => rawFreeze.readInputs.length],
  ] as const)(
    "contains a throwing getOwnPropertyDescriptor trap from %s raw receipt",
    async (_method, action, calls) => {
      let descriptorCalls = 0;
      const trapped = new Proxy(rawReceipt, {
        getOwnPropertyDescriptor() {
          descriptorCalls += 1;
          throw new Error("raw receipt descriptor trap");
        },
      });
      rawFreeze.freezeImpl = async () => trapped;
      rawFreeze.readImpl = async () => trapped;
      const caught = await expectResolution(action, "RECONCILIATION_REQUIRED");
      expect((caught as Error).message).toBe("RECONCILIATION_REQUIRED");
      expect(JSON.stringify(caught)).not.toContain("raw receipt descriptor trap");
      expect(descriptorCalls).toBe(1);
      expect(calls()).toBe(1);
    },
  );

  it.each(hostileShapes(rawUse, "resourceRef"))(
    "rejects resolveForUse raw DTO hostile $label without invoking accessors",
    async ({ value, accessorCalls }) => {
      rawFreeze.useImpl = async () => value;
      await expectResolution(() => newFreezePort().resolveForUse(useInput), "RECONCILIATION_REQUIRED");
      expect(accessorCalls()).toBe(0);
      expect(rawFreeze.useInputs).toHaveLength(1);
    },
  );

  const readyCredential = deepFreeze({
    ref: CREDENTIAL_REF,
    providerId: "openai",
    label: "Resolution credential",
    state: "ready" as const,
    createdAtMs: 10,
    updatedAtMs: 20,
  });

  it.each(hostileShapes(readyCredential, "providerId"))(
    "rejects Credential raw snapshot hostile $label without invoking accessors",
    async ({ value, accessorCalls }) => {
      const port = createModelResolutionCredentialAdapter({ credentials: { async inspect() { return value as never; } } });
      await expectResolution(() => port.inspect(CREDENTIAL_REF), "RECONCILIATION_REQUIRED");
      expect(accessorCalls()).toBe(0);
    },
  );

  const freezeCrossLinks: readonly [string, () => unknown][] = [
    ["wrong session", () => replaceReceipt({ sessionRef: ref("session", "session:other") })],
    ["unexpected operation", () => replaceReceipt({ operationRef: OPERATION_REF })],
    ["wrong context", () => replaceReceipt({ capabilityContextDigest: D3 })],
    ["wrong owner", () => receiptWithSnapshot(replaceSnapshot({ owner: FOREIGN_OWNER }))],
    ["wrong snapshot ref", () => receiptWithSnapshot(replaceSnapshot({ ref: OTHER_MODEL_REF }))],
    ["wrong fingerprint", () => receiptWithSnapshot(replaceSnapshot({ fingerprint: D3 }))],
    ["wrong policy", () => replaceReceipt({ resources: deepFreeze([{ snapshot, deletePolicy: "deny_while_referenced" }]) })],
    ["attachment present", () => replaceReceipt({ resources: deepFreeze([{
      snapshot,
      deletePolicy: "preserve_frozen_snapshot",
      attachment: deepFreeze({ descriptor: "foreign" }),
    }]) })],
  ];

  it.each(freezeCrossLinks)("rejects freeze raw %s cross-link", async (_label, build) => {
    rawFreeze.freezeImpl = async () => build();
    await expectResolution(() => newFreezePort().freeze(freezeInput), "RECONCILIATION_REQUIRED");
  });

  const readCrossLinks: readonly [string, () => unknown][] = [
    ["wrong bundle", () => replaceReceipt({ bundleRef: OTHER_BUNDLE_REF })],
    ["wrong receipt", () => replaceReceipt({ receiptDigest: D3 })],
    ["wrong session", () => replaceReceipt({ sessionRef: ref("session", "session:other") })],
    ["unexpected operation", () => replaceReceipt({ operationRef: OPERATION_REF })],
    ["wrong context", () => replaceReceipt({ capabilityContextDigest: D3 })],
    ["wrong owner", () => receiptWithSnapshot(replaceSnapshot({ owner: FOREIGN_OWNER }))],
    ["wrong policy", () => replaceReceipt({ resources: deepFreeze([{ snapshot, deletePolicy: "deny_while_referenced" }]) })],
    ["attachment present", () => replaceReceipt({ resources: deepFreeze([{
      snapshot,
      deletePolicy: "preserve_frozen_snapshot",
      attachment: deepFreeze({ descriptor: "foreign" }),
    }]) })],
  ];

  it.each(readCrossLinks)("rejects readBundle raw %s cross-link", async (_label, build) => {
    rawFreeze.readImpl = async () => build();
    await expectResolution(() => newFreezePort().readBundle(readInput), "RECONCILIATION_REQUIRED");
  });

  const useCrossLinks: readonly [string, () => unknown][] = [
    ["wrong bundle", () => replaceUse({ bundleRef: OTHER_BUNDLE_REF })],
    ["wrong receipt", () => replaceUse({ receiptDigest: D3 })],
    ["wrong resource", () => replaceUse({ resourceRef: OTHER_MODEL_REF })],
    ["wrong context", () => replaceUse({ capabilityContextDigest: D3 })],
    ["wrong owner", () => replaceUse({ snapshot: replaceSnapshot({ owner: FOREIGN_OWNER }) })],
    ["observed id", () => replaceUse({ observedRecord: deepFreeze({
      ref: OTHER_MODEL_REF, valueDigest: D3, recordType: "live",
    }) })],
    ["observed revision", () => replaceUse({ observedRecord: deepFreeze({
      ref: ref("model", MODEL_REF.id, 0), valueDigest: D3, recordType: "live",
    }) })],
  ];

  it.each(useCrossLinks)("rejects resolveForUse raw %s cross-link", async (_label, build) => {
    rawFreeze.useImpl = async () => build();
    await expectResolution(() => newFreezePort().resolveForUse(useInput), "RECONCILIATION_REQUIRED");
  });

  const credentialCrossLinks: readonly [string, unknown][] = [
    ["wrong ref", deepFreeze({ ...readyCredential, ref: OTHER_CREDENTIAL_REF })],
    ["wrong state", deepFreeze({ ...readyCredential, state: "provisioning" })],
    ["wrong provider", deepFreeze({ ...readyCredential, providerId: "OpenAI" })],
    ["wrong created time", deepFreeze({ ...readyCredential, createdAtMs: -1 })],
    ["reversed time", deepFreeze({ ...readyCredential, updatedAtMs: 9 })],
  ];

  it.each(credentialCrossLinks)("rejects Credential raw %s cross-link", async (_label, value) => {
    const port = createModelResolutionCredentialAdapter({ credentials: { async inspect() { return value as never; } } });
    await expectResolution(() => port.inspect(CREDENTIAL_REF), "RECONCILIATION_REQUIRED");
  });

  it("rejects malformed dependency errors without invoking accessors", async () => {
    let adminAccessorCalls = 0;
    const malformedAdmin = Object.freeze(Object.defineProperty({}, "code", {
      get() { adminAccessorCalls += 1; return "REF_STALE"; },
      enumerable: true,
    }));
    rawFreeze.freezeImpl = async () => { throw malformedAdmin; };
    await expectResolution(() => newFreezePort().freeze(freezeInput), "RECONCILIATION_REQUIRED");
    expect(adminAccessorCalls).toBe(0);

    let credentialAccessorCalls = 0;
    const malformedCredential = Object.freeze(Object.defineProperty(Object.create(Error.prototype), "code", {
      get() { credentialAccessorCalls += 1; return "CREDENTIAL_NOT_FOUND"; },
      enumerable: true,
    }));
    const credential = createModelResolutionCredentialAdapter({
      credentials: { async inspect() { throw malformedCredential; } },
    });
    await expectResolution(() => credential.inspect(CREDENTIAL_REF), "RECONCILIATION_REQUIRED");
    expect(credentialAccessorCalls).toBe(0);
  });

  it("does not accept a foreign Model-owned error across either raw dependency boundary", async () => {
    rawFreeze.freezeImpl = async () => { throw createModelResolutionError("ATTACHMENT_MISSING"); };
    await expectResolution(() => newFreezePort().freeze(freezeInput), "RECONCILIATION_REQUIRED");
    const credential = createModelResolutionCredentialAdapter({
      credentials: {
        async inspect() { throw createModelResolutionError("ATTACHMENT_MISSING"); },
      },
    });
    await expectResolution(() => credential.inspect(CREDENTIAL_REF), "RECONCILIATION_REQUIRED");
  });

  it("captures readBundleByCommandKey method+receiver and passes only the three Admin keys", async () => {
    rawFreeze.commandKeyImpl = async () => commandPresent;
    const port = newFreezePort();
    const result = await port.readByCommandKey(commandKeyInput);
    expect(rawFreeze.receivers).toEqual([true]);
    expect(rawFreeze.commandKeyInputs).toHaveLength(1);
    const captured = rawFreeze.commandKeyInputs[0] as object;
    expect(captured).not.toBe(commandKeyInput);
    expect(Object.keys(captured).sort()).toEqual(["idempotencyKey", "operationId", "sessionRef"]);
    expect(captured).toEqual({
      sessionRef: SESSION_REF,
      operationId: OPERATION_REF.id,
      idempotencyKey: "resolution-adapter-command-key",
    });
    expect(Object.prototype.hasOwnProperty.call(captured, "operationRef")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(captured, "capabilityContextDigest")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(captured, "selection")).toBe(false);
    expect(Object.isFrozen(captured)).toBe(true);
    expect(result).toEqual({
      kind: "present",
      bundle: {
        bundleRef: BUNDLE_REF,
        resources: [{ snapshot: expect.objectContaining({ ref: MODEL_REF, fingerprint: D1 }) }],
        receiptDigest: D1,
      },
      historicalSessionRef: SESSION_REF,
      historicalOperationRef: OPERATION_REF,
      capabilityContextDigest: commandDigest,
    });
    expect(Object.keys(result).sort()).toEqual([
      "bundle", "capabilityContextDigest", "historicalOperationRef", "historicalSessionRef", "kind",
    ]);
  });

  it("maps Admin command-key absent without rewriting corrupt results to absent", async () => {
    const absent = await newFreezePort().readByCommandKey(commandKeyInput);
    expect(absent).toEqual({ kind: "absent" });
    expect(rawFreeze.commandKeyInputs).toHaveLength(1);
    rawFreeze.commandKeyImpl = async () => { throw createAdminError({ code: "IDEMPOTENCY_CONFLICT" }); };
    await expectResolution(() => newFreezePort().readByCommandKey(commandKeyInput), "IDEMPOTENCY_CONFLICT");
    rawFreeze.commandKeyImpl = async () => { throw createRuntimeHostError("STORAGE_CORRUPT"); };
    await expectResolution(() => newFreezePort().readByCommandKey(commandKeyInput), "RECONCILIATION_REQUIRED");
    rawFreeze.commandKeyImpl = async () => { throw createRuntimeHostError("STORAGE_UNAVAILABLE"); };
    await expectResolution(() => newFreezePort().readByCommandKey(commandKeyInput), "RECONCILIATION_REQUIRED");
    rawFreeze.commandKeyImpl = async () => deepFreeze({ kind: "present" });
    await expectResolution(() => newFreezePort().readByCommandKey(commandKeyInput), "RECONCILIATION_REQUIRED");
    rawFreeze.commandKeyImpl = async () => deepFreeze({ kind: "absent", extra: true });
    await expectResolution(() => newFreezePort().readByCommandKey(commandKeyInput), "RECONCILIATION_REQUIRED");
    rawFreeze.commandKeyImpl = async () => null;
    await expectResolution(() => newFreezePort().readByCommandKey(commandKeyInput), "RECONCILIATION_REQUIRED");
  });

  it("maps real adapter selection and digest drift to owner conflict", async () => {
    rawFreeze.commandKeyImpl = async () => commandPresent;
    const driftedSelection = deepFreeze({
      ...commandKeyInput,
      selection: deepFreeze({ kind: "exact" as const, modelRef: OTHER_MODEL_REF }),
    });
    await expectResolution(
      () => newFreezePort().readByCommandKey(driftedSelection),
      "IDEMPOTENCY_CONFLICT",
    );
    const driftedRequirements = deepFreeze({
      ...commandKeyInput,
      requiredCapabilities: deepFreeze({
        ...commandRequirement,
        toolCalls: true,
      }),
    });
    await expectResolution(
      () => newFreezePort().readByCommandKey(driftedRequirements),
      "IDEMPOTENCY_CONFLICT",
    );
    expect(rawFreeze.commandKeyInputs).toHaveLength(2);
  });

  it.each(hostileShapes(commandKeyInput, "idempotencyKey"))(
    "rejects readByCommandKey input hostile $label without invoking accessors",
    async ({ value, accessorCalls }) => {
      await expectResolution(
        () => newFreezePort().readByCommandKey(value as typeof commandKeyInput),
        "MODEL_INPUT_INVALID",
      );
      expect(accessorCalls()).toBe(0);
      expect(rawFreeze.commandKeyInputs).toHaveLength(0);
    },
  );

  it.each(hostileShapes(commandPresent, "receipt"))(
    "rejects readByCommandKey raw result hostile $label without invoking accessors",
    async ({ value, accessorCalls }) => {
      rawFreeze.commandKeyImpl = async () => value;
      await expectResolution(() => newFreezePort().readByCommandKey(commandKeyInput), "RECONCILIATION_REQUIRED");
      expect(accessorCalls()).toBe(0);
      expect(rawFreeze.commandKeyInputs).toHaveLength(1);
    },
  );

  it("allows historical operation revision drift on command-key present", async () => {
    const laterOperation = ref("operation", OPERATION_REF.id, 9);
    const laterDigest = computeCapabilityContextDigestFromInput(deepFreeze({
      schemaVersion: 1 as const,
      sessionRef: SESSION_REF,
      operationRef: laterOperation,
      selection: commandSelection,
      requiredCapabilities: commandRequirement,
      idempotencyKey: "resolution-adapter-command-key",
    }));
    const laterReceipt = deepFreeze({
      ...commandReceipt,
      operationRef: laterOperation,
      capabilityContextDigest: laterDigest,
    });
    rawFreeze.commandKeyImpl = async () => deepFreeze({ kind: "present" as const, receipt: laterReceipt });
    const result = await newFreezePort().readByCommandKey(commandKeyInput);
    expect(result.kind).toBe("present");
    if (result.kind !== "present") return;
    expect(result.historicalOperationRef).toEqual(laterOperation);
    expect(result.historicalOperationRef.revision).not.toBe(OPERATION_REF.revision);
    expect(result.capabilityContextDigest).toBe(laterDigest);
    expect(result.capabilityContextDigest).not.toBe(commandDigest);
    const captured = rawFreeze.commandKeyInputs[0] as { operationId: string };
    expect(captured.operationId).toBe(OPERATION_REF.id);
    expect(Object.keys(captured).includes("revision")).toBe(false);
  });
});
