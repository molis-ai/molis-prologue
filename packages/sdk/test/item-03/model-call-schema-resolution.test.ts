import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { AtomicStorePort } from "../../src/host/contract.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type OwnerScope } from "../../src/kernel/identity.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import {
  createM2AcceptedModelRuntimeBindingV1,
  createM2ModelCallSourceV1,
} from "../../src/model/adapters/m2-model-call-source.js";
import { createAtomicStoreKernel } from "../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../src/testing/virtual-clock.js";
import {
  createToolAdminRegistration,
  createToolFreezeService,
} from "../../src/tool/adapters/admin-registration.js";
import type { CanonicalToolManifestV1 } from "../../src/tool/core/domain/tool-manifest.js";
import {
  compileContractDefinitionV1,
  createContractAdminServiceV1,
  createOutputContractSchemaResolverV1,
  type ContractDefinition,
  type ContractRepositoryPortV1,
  type ContractSnapshot,
} from "../../src/function/core/index.js";
import {
  createM2FrozenToolSchemaResolverV1,
  createM2StructuredOutputContractResolverV1,
} from "../../src/model/adapters/m2-model-call-schema-resolution.js";

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: string;
  tool: Readonly<{ id: string; title: string }>;
  contracts: readonly Readonly<{ id: string; direction: "input" | "output" }>[];
}>;

const FIXTURE = JSON.parse(readFileSync(new URL("../fixtures/item-03/model-call-schema-resolution.v1.json", import.meta.url), "utf8")) as Fixture;
const SCHEMAS = JSON.parse(readFileSync(new URL("../fixtures/item-05/compiled-schema-v1.json", import.meta.url), "utf8")) as { cases: readonly Readonly<{ caseId: string; input: CanonicalToolManifestV1["inputSchema"] }>[] };
const COMPILED_NULL = SCHEMAS.cases.find((entry) => entry.caseId === "valid-scalar-null")!.input;
const D = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc" as const;
const OWNER: OwnerScope = Object.freeze({ appId: "prologue.test", ownerSubjectId: "owner.model-schema" });
const SESSION = Object.freeze({ kind: "session" as const, id: "session:model-schema", revision: 1 });
const OPERATION = Object.freeze({ kind: "operation" as const, id: "operation:model-schema", revision: 1 });
const OPERATION_WITH_ATTEMPT = Object.freeze({ ...OPERATION, revision: 2 });
const OPERATION_SETTLED = Object.freeze({ ...OPERATION, revision: 3 });
const ATTEMPT = Object.freeze({ kind: "attempt" as const, id: "attempt:model-schema", revision: 1 });
const ATTEMPT_SETTLED = Object.freeze({ ...ATTEMPT, revision: 2 });
const MODEL = Object.freeze({ kind: "model" as const, id: "model:model-schema", revision: 1 });
const CREDENTIAL = Object.freeze({ kind: "credential" as const, id: "credential:model-schema", revision: 1 });
const ADAPTER = Object.freeze({ kind: "provider-adapter" as const, id: `provider-adapter:${"a".repeat(64)}`, revision: 1 });
const FROZEN_MODELS = Object.freeze({ kind: "frozen-resource-bundle" as const, id: "bundle:model-schema", revision: 1 });
const HOSTILE_OUTPUT_CONTRACT_MUTATIONS: readonly ("missing" | "wrong-kind" | "wrong-revision")[] = Object.freeze([
  "missing",
  "wrong-kind",
  "wrong-revision",
]);

function manifest(): CanonicalToolManifestV1 {
  return Object.freeze({
    schemaVersion: 1,
    id: FIXTURE.tool.id,
    semanticVersion: "1.0.0",
    title: FIXTURE.tool.title,
    inputSchema: COMPILED_NULL,
    outputSchema: COMPILED_NULL,
    effectClass: "safe_read",
    timeoutMs: 1000,
    concurrency: Object.freeze({ kind: "parallel" as const }),
    requiredCapabilities: Object.freeze([]),
    implementationKey: "model-schema-tool",
    implementationFingerprint: D,
  });
}

async function toolOwner(operationScoped = false) {
  const store: AtomicStorePort = createAtomicStoreKernel({ cursorEpoch: sha256Digest(new TextEncoder().encode(`model-schema-${operationScoped}`)) });
  const virtual = createVirtualClock({ schemaVersion: 1, seed: D, wallTimeMs: 1_700_000_000_000, monotonicMs: 1_000 });
  const clock = Object.freeze({ now() { virtual.advanceBy(1); return virtual.now(); } });
  const admin = createToolAdminRegistration({ owner: OWNER, store, clock });
  const service = createToolFreezeService({ owner: OWNER, store, clock });
  const snapshot = await admin.create({ definition: manifest(), idempotencyKey: `tool-create-${operationScoped}` });
  const freezeInput = Object.freeze({ sessionRef: SESSION, ...(operationScoped ? { operationRef: OPERATION } : {}), resources: Object.freeze([Object.freeze({ ref: snapshot.ref, expectedFingerprint: snapshot.fingerprint })]), capabilityContextDigest: D, idempotencyKey: `tool-freeze-${operationScoped}` });
  const receipt = await service.freeze(freezeInput);
  const useInput = Object.freeze({ bundleRef: receipt.bundleRef, expectedReceiptDigest: receipt.receiptDigest, sessionRef: SESSION, ...(operationScoped ? { operationRef: OPERATION } : {}), resourceRef: snapshot.ref, capabilityContextDigest: D });
  const lease = await service.resolveForUse(useInput);
  const entry = receipt.resources[0]!;
  const bundle = Object.freeze({ schemaVersion: 1 as const, bundleRef: receipt.bundleRef, receiptDigest: receipt.receiptDigest, capabilityContextDigest: D, entries: Object.freeze([Object.freeze({ ref: snapshot.ref, revision: snapshot.ref.revision, name: manifest().id, description: manifest().title, inputSchemaFingerprint: manifest().inputSchema.schemaFingerprint, outputSchemaFingerprint: manifest().outputSchema.schemaFingerprint, snapshotDigest: entry.snapshot.fingerprint, useDigest: lease.useDigest })]) });
  const tools = Object.freeze([Object.freeze({ ref: snapshot.ref, name: manifest().id, description: manifest().title, inputSchemaFingerprint: manifest().inputSchema.schemaFingerprint, outputSchemaFingerprint: manifest().outputSchema.schemaFingerprint })]);
  return { service, bundle, tools };
}

function definition(id: string, direction: "input" | "output"): ContractDefinition {
  return Object.freeze({
    contractId: id,
    direction,
    schemaDialect: "prologue-json-schema-2020-12@1",
    schema: Object.freeze({ type: "null" as const }),
    limits: Object.freeze({ maxSchemaBytes: 32768, maxSchemaDepth: 16, maxSchemaNodes: 256, maxSchemaProperties: 256, maxValueBytes: 65536, maxDepth: 16, maxNodes: 4096, maxObjectProperties: 512, maxArrayItems: 512, maxStringUtf8Bytes: 32768, maxIssues: 32 }),
  });
}

function contractOwner(raw: ContractDefinition) {
  const compiled = compileContractDefinitionV1(raw);
  const ref = Object.freeze({ kind: "contract" as const, id: raw.contractId, revision: 1 });
  const snapshot: ContractSnapshot<unknown> = Object.freeze({ ref, definition: compiled.definition, schemaFingerprint: compiled.compiledSchema.schemaFingerprint, limitsFingerprint: compiled.limitsFingerprint, definitionFingerprint: compiled.definitionFingerprint, state: "active" });
  const unavailable = async (): Promise<never> => { throw new Error("unexpected mutation"); };
  let gets = 0;
  const repository: ContractRepositoryPortV1 = Object.freeze({ create: unavailable, update: unavailable, delete: unavailable, async get(candidate: ExactRef<"contract">) { gets += 1; if (candidate.id !== ref.id || candidate.revision !== ref.revision) throw Object.assign(new Error("not found"), { code: "CONTRACT_NOT_FOUND" }); return snapshot; }, async list() { throw new Error("unexpected list"); } });
  const service = createContractAdminServiceV1({ repository });
  const outputContractSchemas = createOutputContractSchemaResolverV1(Object.freeze({
    schemaVersion: 1,
    contracts: service,
  }));
  return { ref, service, outputContractSchemas, compiled, gets: () => gets };
}

function sourceSchemaHarness(
  contractSchemas: ReturnType<typeof createM2StructuredOutputContractResolverV1>,
  structuredMode: Readonly<{ kind: "none" }> | Readonly<{
    kind: "native_required";
    outputContract: ExactRef<"contract">;
  }>,
) {
  const calls: string[] = [];
  const operation = (
    ref: ExactRef<"operation">,
    attemptRefs: readonly ExactRef<"attempt">[],
    state: "running" | "failed" = "running",
  ) => Object.freeze({
    ref,
    kind: "model_call" as const,
    sessionRef: SESSION,
    state,
    inputFingerprint: D,
    attemptRefs: Object.freeze(attemptRefs),
    createdAtMs: 1,
    updatedAtMs: 2,
  });
  const receipt = (
    commandKind: "prepare-operation" | "prepare-attempt" | "settle-attempt",
    ref: ExactRef<"operation">,
    attemptRefs: readonly ExactRef<"attempt">[],
    changedAttemptRef?: ExactRef<"attempt">,
  ) => Object.freeze({
    disposition: "applied" as const,
    commandKind,
    commandFingerprint: D,
    committedOperationRef: ref,
    ...(changedAttemptRef ? { changedAttemptRef } : {}),
    operation: operation(ref, attemptRefs, commandKind === "settle-attempt" ? "failed" : "running"),
  });
  const operations = Object.freeze({
    async prepare() {
      calls.push("operation.prepare");
      return receipt("prepare-operation", OPERATION, Object.freeze([]));
    },
    async prepareAttempt() {
      calls.push("operation.prepareAttempt");
      return receipt("prepare-attempt", OPERATION_WITH_ATTEMPT, Object.freeze([ATTEMPT]), ATTEMPT);
    },
    async markDispatched(): Promise<never> {
      calls.push("operation.markDispatched");
      throw new Error("unexpected mark");
    },
    async settleAttempt() {
      calls.push("operation.settleAttempt");
      return receipt("settle-attempt", OPERATION_SETTLED, Object.freeze([ATTEMPT_SETTLED]), ATTEMPT_SETTLED);
    },
    async markAttemptUnknown(): Promise<never> {
      calls.push("operation.markAttemptUnknown");
      throw new Error("unexpected unknown");
    },
    async cancel(): Promise<never> {
      calls.push("operation.cancel");
      throw new Error("unexpected cancel");
    },
    async replayTerminal(): Promise<never> {
      calls.push("operation.replayTerminal");
      throw Object.freeze(Object.assign(new Error("INVALID_TRANSITION"), { code: "INVALID_TRANSITION" }));
    },
  });
  const authorityPreparation = Object.freeze({
    async prepare(): Promise<never> {
      calls.push("authority.prepare");
      throw new Error("unexpected authority prepare");
    },
    async inspectBinding(): Promise<never> {
      calls.push("authority.inspectBinding");
      throw Object.freeze(Object.assign(new Error("MODEL_NETWORK_NOT_FOUND"), { code: "MODEL_NETWORK_NOT_FOUND" }));
    },
    async recoverPrepared(): Promise<never> {
      calls.push("authority.recoverPrepared");
      throw new Error("unexpected recovery");
    },
    async complete(): Promise<never> {
      calls.push("authority.complete");
      throw new Error("unexpected completion");
    },
  });
  const modelNetworkHost = Object.freeze({
    async prepare(): Promise<never> { calls.push("host.prepare"); throw new Error("unexpected Host prepare"); },
    async execute(): Promise<never> { calls.push("host.execute"); throw new Error("unexpected Host execute"); },
    async inspect(): Promise<never> { calls.push("host.inspect"); throw new Error("unexpected Host inspect"); },
    async cancel(): Promise<never> { calls.push("host.cancel"); throw new Error("unexpected Host cancel"); },
  });
  const runtimeIdentity = Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    ownerSubjectId: "owner.model-schema-source",
    runtimeInstanceId: "runtime.model-schema-source",
    namespaceDigest: deriveOwnerNamespaceDigest({
      appId: "prologue.test",
      ownerSubjectId: "owner.model-schema-source",
    }),
  });
  const runtimeBinding = createM2AcceptedModelRuntimeBindingV1(Object.freeze({
    schemaVersion: 1,
    runtimeIdentity,
    verifiedHostIdentity: Object.freeze({
      ownerSubjectId: runtimeIdentity.ownerSubjectId,
      runtimeInstanceId: runtimeIdentity.runtimeInstanceId,
      hostInstanceId: "host.model-schema-source",
      proofRef: "proof.model-schema-source",
    }),
    modelNetworkHost,
    authorityPreparation,
    effectLineage: Object.freeze({
      async inspectCurrent(): Promise<never> {
        calls.push("effect.inspectCurrent");
        throw new Error("unexpected Effect inspection");
      },
    }),
  }));
  const provider = Object.freeze({
    descriptor: Object.freeze({ providerId: "openai" }),
    prepare(): never {
      calls.push("provider.prepare");
      throw Object.freeze(Object.assign(new Error("PROVIDER_INVALID"), { code: "PROVIDER_INVALID" }));
    },
    consume(): never { throw new Error("unexpected Provider consume"); },
    cancel(): never { throw new Error("unexpected Provider cancel"); },
    finalize(): never { throw new Error("unexpected Provider finalize"); },
    classify(): never { throw new Error("unexpected Provider classify"); },
  });
  const resolutionReceipt = Object.freeze({
    schemaVersion: 1,
    sessionRef: SESSION,
    operationRef: OPERATION_WITH_ATTEMPT,
    source: "purpose_binding",
    modelRef: MODEL,
    modelFingerprint: D,
    providerId: "openai",
    credentialRef: CREDENTIAL,
    adapterRef: ADAPTER,
    adapterDescriptorDigest: D,
    providerModelName: "model-schema",
    capabilityRequirementDigest: D,
    capabilityFingerprint: D,
    frozenBundleRef: FROZEN_MODELS,
    frozenBundleReceiptDigest: D,
    receiptDigest: D,
  });
  const source = createM2ModelCallSourceV1(Object.freeze({
    schemaVersion: 1,
    runtimeBinding,
    operations,
    resolution: Object.freeze({
      async resolve() {
        calls.push("resolution.resolve");
        return resolutionReceipt;
      },
      async prepareUse() {
        calls.push("resolution.prepareUse");
        return Object.freeze({
          schemaVersion: 1,
          receipt: resolutionReceipt,
          frozenModel: Object.freeze({}),
          modelUseDigest: D,
          providerLeaseDigest: D,
          providerUseLease: Object.freeze({
            schemaVersion: 1,
            ref: ADAPTER,
            runtimeInstanceId: runtimeIdentity.runtimeInstanceId,
            descriptorDigest: D,
            implementationFingerprint: D,
            attachmentReceiptDigest: D,
            leaseDigest: D,
            adapter: provider,
          }),
        });
      },
    }),
    modelInput: Object.freeze({
      async resolve() {
        calls.push("modelInput.resolve");
        return Object.freeze({
          schemaVersion: 1,
          sessionRef: SESSION,
          messages: Object.freeze([Object.freeze({
            role: "user",
            parts: Object.freeze([Object.freeze({ kind: "text", text: "hello" })]),
          })]),
          resourceBindings: Object.freeze([]),
          batchGuardDigest: D,
          messageIntentFingerprint: D,
          messagesFingerprint: D,
        });
      },
    }),
    toolSchemas: Object.freeze({
      async resolve(): Promise<never> {
        calls.push("toolSchemas.resolve");
        throw new Error("unexpected Tool resolver");
      },
    }),
    contractSchemas,
    credential: Object.freeze({
      async authorizeUse(): Promise<never> {
        calls.push("credential.authorizeUse");
        throw new Error("unexpected Credential");
      },
    }),
    resultResources: Object.freeze({
      async create(): Promise<never> { throw new Error("unexpected Resource"); },
    }),
    usage: Object.freeze({
      async commit(): Promise<never> { throw new Error("unexpected Usage"); },
    }),
    structuredOutput: Object.freeze({
      async finalize(): Promise<never> { throw new Error("unexpected Structured Output"); },
    }),
  }));
  const input = Object.freeze({
    schemaVersion: 1 as const,
    sessionRef: SESSION,
    operationId: OPERATION.id,
    attemptId: ATTEMPT.id,
    selection: Object.freeze({ kind: "purpose" as const, purpose: "openai" }),
    requiredCapabilities: Object.freeze({
      schemaVersion: 1 as const,
      input: Object.freeze(["text" as const]),
      toolCalls: false,
      nativeStructuredOutput: structuredMode.kind !== "none",
      reasoning: "none" as const,
      options: Object.freeze({ seed: false, parallelToolCalls: false }),
    }),
    messages: Object.freeze([Object.freeze({
      role: "user" as const,
      parts: Object.freeze([Object.freeze({ kind: "text" as const, text: "hello" })]),
    })]),
    options: Object.freeze({ toolChoice: Object.freeze({ kind: "none" as const }) }),
    structuredMode,
    timeouts: Object.freeze({ connectMs: 1_000, idleMs: 1_000, totalMs: 5_000 }),
    idempotencyKey: "model-schema-source",
  });
  return Object.freeze({ source, input, calls });
}

async function captureRejected(action: () => Promise<unknown>): Promise<unknown> {
  try {
    await action();
  } catch (error) {
    return error;
  }
  throw new Error("expected rejection");
}

function captureThrown(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error("expected throw");
}

function assertSafeModelError(error: unknown, code: string): void {
  expect(error).toBeInstanceOf(Error);
  expect(Object.isFrozen(error)).toBe(true);
  expect(error).toMatchObject({ name: "ModelDomainError", code });
  expect(String((error as Error).message)).toBe(code);
  expect((error as Error).stack).toBeUndefined();
  expect(JSON.stringify(error)).not.toMatch(/PRIVATE|secret|raw|cause|\/Users\//i);
}

function foreignError(
  code: string,
  retry: string,
  recovery: string,
  marker = "PRIVATE_FOREIGN_BODY",
): Error {
  const error = new Error(marker);
  Object.defineProperties(error, {
    code: { enumerable: true, value: code },
    retry: { enumerable: true, value: retry },
    recovery: { enumerable: true, value: recovery },
    cause: { enumerable: false, value: Object.freeze({ marker }) },
  });
  return error;
}

describe("WO-ITEM-03-029 schema owner parity", () => {
  it("resolves a session-scoped frozen tool through the actual ITEM-14 owner service", async () => {
    const owner = await toolOwner();
    let calls = 0;
    const resolver = createM2FrozenToolSchemaResolverV1(Object.freeze({ schemaVersion: 1, toolUse: Object.freeze({ resolveForUse: async (input: never) => { calls += 1; return owner.service.resolveForUse(input); } }) }));
    const result = await resolver.resolve(Object.freeze({ schemaVersion: 1, sessionRef: SESSION, bundle: owner.bundle, tools: owner.tools }));
    expect(calls).toBe(1);
    expect(result.toolDefinitions).toHaveLength(1);
    expect(result.toolDefinitions[0]).toMatchObject({ toolRef: owner.tools[0]!.ref, name: FIXTURE.tool.id, description: FIXTURE.tool.title, inputSchema: COMPILED_NULL });
  });

  it("does not guess an operation scope for an operation-scoped owner bundle", async () => {
    const owner = await toolOwner(true);
    const resolver = createM2FrozenToolSchemaResolverV1(Object.freeze({ schemaVersion: 1, toolUse: Object.freeze({ resolveForUse: (input: never) => owner.service.resolveForUse(input) }) }));
    await expect(resolver.resolve(Object.freeze({ schemaVersion: 1, sessionRef: SESSION, bundle: owner.bundle, tools: owner.tools }))).rejects.toMatchObject({ code: "MODEL_TOOL_DEFINITION_STALE" });
  });

  it("injects the actual ITEM-05 resolver as an unknown object and closed-decodes its five-key result", async () => {
    for (const row of FIXTURE.contracts) {
      const owner = contractOwner(definition(row.id, row.direction));
      const injected: unknown = owner.outputContractSchemas;
      const resolver = createM2StructuredOutputContractResolverV1(Object.freeze({
        schemaVersion: 1,
        outputContractSchemas: injected,
      }));
      if (row.direction === "output") {
        const result = await resolver.resolve(Object.freeze({ schemaVersion: 1, outputContract: owner.ref }));
        expect(Object.keys(result)).toEqual([
          "schemaVersion",
          "outputContract",
          "compiledSchema",
          "schemaFingerprint",
          "definitionFingerprint",
        ]);
        expect(result).toEqual({
          schemaVersion: 1,
          outputContract: owner.ref,
          compiledSchema: owner.compiled.compiledSchema,
          schemaFingerprint: owner.compiled.compiledSchema.schemaFingerprint,
          definitionFingerprint: owner.compiled.definitionFingerprint,
        });
        expect(result.outputContract).not.toBe(owner.ref);
        expect(result.compiledSchema).not.toBe(owner.compiled.compiledSchema);
        expect(Object.isFrozen(result)).toBe(true);
        expect(Object.isFrozen(result.outputContract)).toBe(true);
        expect(Object.isFrozen(result.compiledSchema)).toBe(true);
      } else {
        assertSafeModelError(
          await captureRejected(() => resolver.resolve(Object.freeze({ schemaVersion: 1, outputContract: owner.ref }))),
          "M2_SCHEMA_OWNER_RELATION_MISMATCH",
        );
      }
      expect(owner.gets()).toBe(1);
    }
  });

  it("stops the production source before Provider, Credential, authority prepare, and network for actual input-direction output resolution", async () => {
    const inputOwner = contractOwner(definition("contract.model.source-input", "input"));
    const inputResolver = createM2StructuredOutputContractResolverV1(Object.freeze({
      schemaVersion: 1,
      outputContractSchemas: inputOwner.outputContractSchemas as unknown,
    }));
    const inputHarness = sourceSchemaHarness(inputResolver, Object.freeze({
      kind: "native_required",
      outputContract: inputOwner.ref,
    }));
    await expect(inputHarness.source.start(inputHarness.input)).resolves.toMatchObject({
      kind: "reconciliation_required",
      stage: "input",
    });
    expect(inputOwner.gets()).toBe(1);
    expect(inputHarness.calls).toContain("authority.inspectBinding");
    expect(inputHarness.calls).not.toEqual(expect.arrayContaining([
      "provider.prepare",
      "credential.authorizeUse",
      "authority.prepare",
      "host.prepare",
      "host.execute",
    ]));

    const noneOwner = contractOwner(definition("contract.model.source-none", "output"));
    const noneResolver = createM2StructuredOutputContractResolverV1(Object.freeze({
      schemaVersion: 1,
      outputContractSchemas: noneOwner.outputContractSchemas as unknown,
    }));
    const noneHarness = sourceSchemaHarness(noneResolver, Object.freeze({ kind: "none" }));
    await noneHarness.source.start(noneHarness.input);
    expect(noneOwner.gets()).toBe(0);
    expect(noneHarness.calls.filter((call) => call === "provider.prepare")).toHaveLength(1);
  });

  it("captures the foreign resolve method and original receiver synchronously", async () => {
    const owner = contractOwner(definition("contract.model.receiver", "output"));
    let calls = 0;
    let replacementCalls = 0;
    let expectedReceiver: object | undefined;
    const resolve = async function (this: object, input: never) {
      calls += 1;
      expect(this).toBe(expectedReceiver);
      return owner.outputContractSchemas.resolve(input);
    };
    const outputContractSchemas = { resolve };
    expectedReceiver = outputContractSchemas;
    const root = { schemaVersion: 1, outputContractSchemas };
    const resolver = createM2StructuredOutputContractResolverV1(root);
    outputContractSchemas.resolve = async (input: never) => {
      replacementCalls += 1;
      return owner.outputContractSchemas.resolve(input);
    };
    root.outputContractSchemas = Object.freeze({ resolve: outputContractSchemas.resolve });

    await expect(resolver.resolve(Object.freeze({
      schemaVersion: 1,
      outputContract: owner.ref,
    }))).resolves.toMatchObject({ outputContract: owner.ref });
    expect(calls).toBe(1);
    expect(replacementCalls).toBe(0);
    expect(owner.gets()).toBe(1);
  });

  it("rejects hostile factory roots and resolver objects without invoking accessors", () => {
    const owner = contractOwner(definition("contract.model.factory-hostile", "output"));
    let getterCalls = 0;
    const accessorRoot = { schemaVersion: 1 };
    Object.defineProperty(accessorRoot, "outputContractSchemas", {
      enumerable: true,
      get() {
        getterCalls += 1;
        return owner.outputContractSchemas;
      },
    });
    const symbolRoot = { schemaVersion: 1, outputContractSchemas: owner.outputContractSchemas };
    Object.defineProperty(symbolRoot, Symbol("extra"), { enumerable: true, value: true });
    const throwingRoot = new Proxy(
      { schemaVersion: 1, outputContractSchemas: owner.outputContractSchemas },
      { ownKeys(): never { throw new Error("PRIVATE_ROOT_TRAP"); } },
    );
    const accessorResolver = {};
    Object.defineProperty(accessorResolver, "resolve", {
      enumerable: true,
      get() {
        getterCalls += 1;
        return owner.outputContractSchemas.resolve;
      },
    });
    const symbolResolver = { resolve: owner.outputContractSchemas.resolve };
    Object.defineProperty(symbolResolver, Symbol("extra"), { enumerable: true, value: true });
    const throwingResolver = new Proxy(
      { resolve: owner.outputContractSchemas.resolve },
      { getOwnPropertyDescriptor(): never { throw new Error("PRIVATE_RESOLVER_TRAP"); } },
    );
    const invalid: readonly unknown[] = [
      {},
      { schemaVersion: 2, outputContractSchemas: owner.outputContractSchemas },
      { schemaVersion: 1, outputContractSchemas: owner.outputContractSchemas, extra: true },
      { schemaVersion: 1, contracts: owner.service },
      symbolRoot,
      accessorRoot,
      Object.assign(Object.create({ schemaVersion: 1 }), {
        outputContractSchemas: owner.outputContractSchemas,
      }),
      throwingRoot,
      { schemaVersion: 1, outputContractSchemas: {} },
      { schemaVersion: 1, outputContractSchemas: { resolve: 1 } },
      { schemaVersion: 1, outputContractSchemas: { resolve: owner.outputContractSchemas.resolve, extra: true } },
      { schemaVersion: 1, outputContractSchemas: symbolResolver },
      { schemaVersion: 1, outputContractSchemas: accessorResolver },
      { schemaVersion: 1, outputContractSchemas: Object.assign(Object.create({ resolve: owner.outputContractSchemas.resolve }), {}) },
      { schemaVersion: 1, outputContractSchemas: throwingResolver },
    ];
    for (const candidate of invalid) {
      expect(() => createM2StructuredOutputContractResolverV1(candidate)).toThrowError(
        expect.objectContaining({ code: "M2_SCHEMA_OWNER_RELATION_MISMATCH" }),
      );
    }
    expect(getterCalls).toBe(0);
    expect(owner.gets()).toBe(0);
  });

  it("fails closed on a revoked factory root without leaking the Proxy TypeError", () => {
    const owner = contractOwner(definition("contract.model.revoked-factory", "output"));
    const revoked = Proxy.revocable(
      { schemaVersion: 1, outputContractSchemas: owner.outputContractSchemas },
      {},
    );
    revoked.revoke();
    assertSafeModelError(
      captureThrown(() => createM2StructuredOutputContractResolverV1(revoked.proxy)),
      "M2_SCHEMA_OWNER_RELATION_MISMATCH",
    );
    expect(owner.gets()).toBe(0);
  });

  it("fails closed on a revoked outputContractSchemas object before foreign resolve or Contract get", () => {
    const owner = contractOwner(definition("contract.model.revoked-resolver", "output"));
    let foreignResolveCalls = 0;
    const revoked = Proxy.revocable({
      async resolve(input: never) {
        foreignResolveCalls += 1;
        return owner.outputContractSchemas.resolve(input);
      },
    }, {});
    revoked.revoke();
    assertSafeModelError(
      captureThrown(() => createM2StructuredOutputContractResolverV1(Object.freeze({
        schemaVersion: 1,
        outputContractSchemas: revoked.proxy,
      }))),
      "M2_SCHEMA_OWNER_RELATION_MISMATCH",
    );
    expect(foreignResolveCalls).toBe(0);
    expect(owner.gets()).toBe(0);
  });

  it("rejects hostile resolve inputs before the captured foreign owner", async () => {
    let calls = 0;
    let getterCalls = 0;
    const owner = contractOwner(definition("contract.model.input-hostile", "output"));
    const outputContractSchemas = Object.freeze({
      async resolve(input: never) {
        calls += 1;
        return owner.outputContractSchemas.resolve(input);
      },
    });
    const resolver = createM2StructuredOutputContractResolverV1(Object.freeze({
      schemaVersion: 1,
      outputContractSchemas,
    }));
    const accessorInput = { schemaVersion: 1 };
    Object.defineProperty(accessorInput, "outputContract", {
      enumerable: true,
      get() {
        getterCalls += 1;
        return owner.ref;
      },
    });
    const symbolInput = { schemaVersion: 1, outputContract: owner.ref };
    Object.defineProperty(symbolInput, Symbol("extra"), { enumerable: true, value: true });
    const throwingInput = new Proxy(
      { schemaVersion: 1, outputContract: owner.ref },
      { ownKeys(): never { throw new Error("PRIVATE_INPUT_TRAP"); } },
    );
    const accessorRef = { kind: "contract", revision: 1 };
    Object.defineProperty(accessorRef, "id", {
      enumerable: true,
      get() {
        getterCalls += 1;
        return owner.ref.id;
      },
    });
    const invalid: readonly unknown[] = [
      {},
      { schemaVersion: 2, outputContract: owner.ref },
      { schemaVersion: 1, outputContract: owner.ref, extra: true },
      symbolInput,
      accessorInput,
      Object.assign(Object.create({ schemaVersion: 1 }), { outputContract: owner.ref }),
      throwingInput,
      { schemaVersion: 1, outputContract: { ...owner.ref, extra: true } },
      { schemaVersion: 1, outputContract: accessorRef },
    ];
    for (const candidate of invalid) {
      assertSafeModelError(
        await captureRejected(() => resolver.resolve(candidate as never)),
        "M2_SCHEMA_OWNER_RELATION_MISMATCH",
      );
    }
    expect(calls).toBe(0);
    expect(getterCalls).toBe(0);
    expect(owner.gets()).toBe(0);
  });

  it("fails closed on a revoked resolve input before foreign resolve, Contract get, or downstream", async () => {
    const owner = contractOwner(definition("contract.model.revoked-input", "output"));
    let foreignResolveCalls = 0;
    let downstreamCalls = 0;
    const resolver = createM2StructuredOutputContractResolverV1(Object.freeze({
      schemaVersion: 1,
      outputContractSchemas: Object.freeze({
        async resolve(input: never) {
          foreignResolveCalls += 1;
          return owner.outputContractSchemas.resolve(input);
        },
      }),
    }));
    const revoked = Proxy.revocable({ schemaVersion: 1, outputContract: owner.ref }, {});
    revoked.revoke();
    const error = await captureRejected(async () => {
      const result = await resolver.resolve(revoked.proxy as never);
      downstreamCalls += 1;
      return result;
    });
    assertSafeModelError(error, "M2_SCHEMA_OWNER_RELATION_MISMATCH");
    expect(foreignResolveCalls).toBe(0);
    expect(owner.gets()).toBe(0);
    expect(downstreamCalls).toBe(0);
  });

  it("closed-decodes hostile success objects and fingerprint relation drift after one foreign call", async () => {
    const owner = contractOwner(definition("contract.model.success-hostile", "output"));
    const valid = await owner.outputContractSchemas.resolve(Object.freeze({
      schemaVersion: 1,
      outputContract: owner.ref,
    }));
    let getterCalls = 0;
    const missing = { ...valid } as Record<string, unknown>;
    delete missing.definitionFingerprint;
    const { outputContract: omittedOutputContract, ...missingOutputContract } = valid;
    void omittedOutputContract;
    const symbol = { ...valid };
    Object.defineProperty(symbol, Symbol("extra"), { enumerable: true, value: true });
    const accessor = { ...valid } as Record<string, unknown>;
    Object.defineProperty(accessor, "compiledSchema", {
      enumerable: true,
      get() {
        getterCalls += 1;
        return valid.compiledSchema;
      },
    });
    const throwing = new Proxy(
      { ...valid },
      { getOwnPropertyDescriptor(): never { throw new Error("PRIVATE_SUCCESS_TRAP"); } },
    );
    const invalid: readonly unknown[] = [
      missing,
      missingOutputContract,
      { ...valid, extra: true },
      symbol,
      accessor,
      Object.assign(Object.create({ schemaVersion: 1 }), {
        outputContract: valid.outputContract,
        compiledSchema: valid.compiledSchema,
        schemaFingerprint: valid.schemaFingerprint,
        definitionFingerprint: valid.definitionFingerprint,
      }),
      throwing,
      { ...valid, outputContract: { kind: "model", id: valid.outputContract.id, revision: valid.outputContract.revision } },
      { ...valid, outputContract: { ...valid.outputContract, id: "contract.model.foreign" } },
      { ...valid, outputContract: { ...valid.outputContract, revision: valid.outputContract.revision + 1 } },
      { ...valid, schemaFingerprint: D },
      { ...valid, definitionFingerprint: "not-a-digest" },
    ];
    for (const candidate of invalid) {
      let calls = 0;
      const resolver = createM2StructuredOutputContractResolverV1(Object.freeze({
        schemaVersion: 1,
        outputContractSchemas: Object.freeze({ async resolve() { calls += 1; return candidate; } }),
      }));
      assertSafeModelError(
        await captureRejected(() => resolver.resolve(Object.freeze({ schemaVersion: 1, outputContract: owner.ref }))),
        "M2_SCHEMA_OWNER_RELATION_MISMATCH",
      );
      expect(calls).toBe(1);
    }
    expect(getterCalls).toBe(0);
  });

  it.each(HOSTILE_OUTPUT_CONTRACT_MUTATIONS)("projects hostile schema owner $mutation outputContract to input reconciliation before side effects", async (mutation) => {
    const owner = contractOwner(definition(`contract.model.hostile-${mutation}`, "output"));
    const valid = await owner.outputContractSchemas.resolve(Object.freeze({
      schemaVersion: 1,
      outputContract: owner.ref,
    }));
    let candidate: unknown;
    if (mutation === "missing") {
      const { outputContract: omittedOutputContract, ...missing } = valid;
      void omittedOutputContract;
      candidate = missing;
    } else if (mutation === "wrong-kind") {
      candidate = Object.freeze({
        ...valid,
        outputContract: Object.freeze({ kind: "model", id: owner.ref.id, revision: owner.ref.revision }),
      });
    } else {
      candidate = Object.freeze({
        ...valid,
        outputContract: Object.freeze({ ...owner.ref, revision: owner.ref.revision + 1 }),
      });
    }
    let foreignResolveCalls = 0;
    const resolver = createM2StructuredOutputContractResolverV1(Object.freeze({
      schemaVersion: 1,
      outputContractSchemas: Object.freeze({
        async resolve() {
          foreignResolveCalls += 1;
          return candidate;
        },
      }),
    }));
    const h = sourceSchemaHarness(resolver, Object.freeze({ kind: "native_required", outputContract: owner.ref }));
    await expect(h.source.start(h.input)).resolves.toMatchObject({ kind: "reconciliation_required", stage: "input" });
    expect(foreignResolveCalls).toBe(1);
    expect(h.calls).not.toEqual(expect.arrayContaining([
      "provider.prepare", "credential.authorizeUse", "authority.prepare", "host.prepare", "host.execute", "operation.settleAttempt",
    ]));
  });

  it("maps only the accepted stale triple to MODEL_INPUT_RESOURCE_STALE and never leaks foreign errors", async () => {
    const ref = Object.freeze({ kind: "contract" as const, id: "contract.model.error", revision: 1 });
    const accepted = [
      ["OUTPUT_CONTRACT_STALE", "never", "refresh_ref", "MODEL_INPUT_RESOURCE_STALE"],
      ["OUTPUT_CONTRACT_RESOLVER_INVALID", "never", "recompose_runtime", "M2_SCHEMA_OWNER_RELATION_MISMATCH"],
      ["OUTPUT_CONTRACT_INPUT_INVALID", "never", "fix_input", "M2_SCHEMA_OWNER_RELATION_MISMATCH"],
      ["OUTPUT_CONTRACT_RELATION_MISMATCH", "never", "reconcile", "M2_SCHEMA_OWNER_RELATION_MISMATCH"],
    ] as const;
    for (const [code, retry, recovery, expected] of accepted) {
      let calls = 0;
      const resolver = createM2StructuredOutputContractResolverV1(Object.freeze({
        schemaVersion: 1,
        outputContractSchemas: Object.freeze({ async resolve() { calls += 1; throw foreignError(code, retry, recovery); } }),
      }));
      assertSafeModelError(
        await captureRejected(() => resolver.resolve(Object.freeze({ schemaVersion: 1, outputContract: ref }))),
        expected,
      );
      expect(calls).toBe(1);
    }

    let getterCalls = 0;
    const accessorError = new Error("PRIVATE_ACCESSOR_ERROR");
    Object.defineProperties(accessorError, {
      code: { enumerable: true, get() { getterCalls += 1; return "OUTPUT_CONTRACT_STALE"; } },
      retry: { enumerable: true, value: "never" },
      recovery: { enumerable: true, value: "refresh_ref" },
    });
    const symbolError = foreignError("OUTPUT_CONTRACT_STALE", "never", "refresh_ref");
    Object.defineProperty(symbolError, Symbol("extra"), { enumerable: true, value: true });
    const hostileError = new Proxy(foreignError("OUTPUT_CONTRACT_STALE", "never", "refresh_ref"), {
      ownKeys(): never { throw new Error("PRIVATE_ERROR_TRAP"); },
    });
    const malformed: readonly unknown[] = [
      foreignError("OUTPUT_CONTRACT_STALE", "same_operation", "refresh_ref"),
      Object.assign(foreignError("OUTPUT_CONTRACT_STALE", "never", "refresh_ref"), { extra: true }),
      symbolError,
      accessorError,
      hostileError,
      new Error("PRIVATE_UNKNOWN_ERROR"),
      "PRIVATE_STRING_THROW",
    ];
    for (const error of malformed) {
      const resolver = createM2StructuredOutputContractResolverV1(Object.freeze({
        schemaVersion: 1,
        outputContractSchemas: Object.freeze({ async resolve() { throw error; } }),
      }));
      assertSafeModelError(
        await captureRejected(() => resolver.resolve(Object.freeze({ schemaVersion: 1, outputContract: ref }))),
        "M2_SCHEMA_OWNER_RELATION_MISMATCH",
      );
    }
    expect(getterCalls).toBe(0);
  });

  it("contains no Function specifier, Contract reader, compiler, or fingerprint lookup table", () => {
    const source = readFileSync(new URL("../../src/model/adapters/m2-model-call-schema-resolution.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/function\/core|ContractAdminServiceV1|compileContractDefinitionV1|\bcontracts\b|snapshot\.definition|limitsFingerprint|definitionValues/);
    expect(source).not.toMatch(/ToolStore|ContractStore|Repository|schemaFingerprint\s*=>|fingerprintToSchema/);
    expect(source).toMatch(/outputContractSchemas|Reflect\.apply|validateCompiledJsonSchemaOutputV1|M2_SCHEMA_OWNER_RELATION_MISMATCH|MODEL_INPUT_RESOURCE_STALE/);
  });
});
