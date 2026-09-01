import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createRuntime } from "../../src/composition/m2-runtime.js";
import { createContractRepositoryAdapterV1 } from "../../src/function/adapters/contract-admin-repository.js";
import { createProductFunctionRepositoryAdapterV1 } from "../../src/function/adapters/product-function-admin-repository.js";
import { compileProductFunctionDefinitionV1 } from "../../src/function/core/domain/product-function.js";
import { createProviderAdapterBinding } from "../../src/model/core/index.js";
import { createMemoryHost } from "../../src/testing/memory-host.js";

const FIXTURE = JSON.parse(readFileSync(new URL("../fixtures/item-03/m2-model-catalog-resolution-compose-v1.json", import.meta.url), "utf8")) as {
  fixtureId: string;
  emptyCatalogPurposeCode: string;
  emptyCatalogExactFunctionCode: string;
  emptyCatalogExactIssueCode: string;
  missingCredentialCode: string;
  missingProviderLeaseCode: string;
  seededModelMaxOutputTokens: number;
  seededFunctionForbiddenIssueCode: string;
  seededFunctionRunCode: string;
  leftoverPinMethods: readonly string[];
  callSourceMethods: readonly string[];
  authorizeUseFunctionRunKind: string;
  authorizeUseFunctionRunStage: string;
  authorizeUseFunctionRunCode: string;
  authorizeUseFunctionModelCode: string;
  authorizeUseFunctionIssuePath: string;
};
const RUNTIME_SOURCE = readFileSync(new URL("../../src/composition/m2-runtime.ts", import.meta.url), "utf8");
const D = `sha256:${"1".repeat(64)}` as const;
const LIVE_HOST_CAPABILITIES = Object.freeze([
  "clock.monotonic@1",
  "secure-content-stage@1",
  "secure-content@1",
  "storage.atomic@1",
  "storage.journal@1",
  "storage.lease@1",
  "storage.schema-migration@1",
] as const);

type PublicModel = {
  start(input: unknown): Promise<{ kind: string; code?: string; operationRef?: { kind: string } }>;
  prepare(input: unknown): Promise<{ kind: string; code?: string; operationRef?: { kind: string } }>;
  create(input: unknown): Promise<{
    ref: { kind: "model"; id: string; revision: number };
    snapshot: { ref: { kind: "model"; id: string; revision: number } };
  }>;
  bindPurpose(input: unknown): Promise<unknown>;
  attachProvider(input: unknown): {
    schemaVersion: 1;
    ref: { kind: "provider-adapter"; id: string; revision: number };
    runtimeInstanceId: string;
    descriptorDigest: string;
    implementationFingerprint: string;
    receiptDigest: string;
  };
  createCredential(input: unknown): Promise<{ ref: { kind: "credential"; id: string; revision: number } }>;
  createOpenAIProvider(): {
    descriptor: Parameters<typeof createProviderAdapterBinding>[0];
    adapter: unknown;
  };
};

function liveHost() {
  return createMemoryHost(Object.freeze({
    schemaVersion: 1,
    seed: D,
    ownerSubjectId: "owner-1",
    platform: "macos",
    capabilities: LIVE_HOST_CAPABILITIES,
    secureContentMode: "opaque_test_vault",
    clock: Object.freeze({
      now: () => Object.freeze({ wallTimeMs: 10_000, monotonicMs: 5_000, clockFingerprint: "clock-test" }),
    }),
  }));
}

function runtimeOptions(host: ReturnType<typeof liveHost>) {
  return Object.freeze({
    app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    host,
    startup: Object.freeze({ deadlineMs: 5_000 }),
    composition: Object.freeze({ preset: "finite_ai_workflow" as const }),
  });
}

function modelPrepareInput(sessionRef: unknown, suffix: string) {
  return Object.freeze({
    schemaVersion: 1,
    sessionRef,
    operationId: `operation.${suffix}`,
    attemptId: `attempt.${suffix}`,
    selection: Object.freeze({ kind: "purpose", purpose: "chat" }),
    requiredCapabilities: Object.freeze({
      schemaVersion: 1,
      input: Object.freeze(["text"]),
      toolCalls: false,
      nativeStructuredOutput: false,
      reasoning: "none",
      options: Object.freeze({ seed: false, parallelToolCalls: false }),
    }),
    options: Object.freeze({}),
    structuredMode: Object.freeze({ kind: "none" }),
    timeouts: Object.freeze({ connectMs: 1_000, idleMs: 1_000, totalMs: 5_000 }),
    idempotencyKey: `model.${suffix}`,
    callerInputFingerprint: D,
  });
}

function closedModelDefinition(
  credentialRef: Readonly<{ kind: "credential"; id: string; revision: number }>,
  descriptor: Parameters<typeof createProviderAdapterBinding>[0],
) {
  return Object.freeze({
    modelId: "model-1",
    provider: createProviderAdapterBinding(descriptor),
    credentialRef: Object.freeze({
      kind: credentialRef.kind,
      id: credentialRef.id,
      revision: credentialRef.revision,
    }),
    providerModelName: "gpt-test",
    capabilities: Object.freeze({
      input: Object.freeze(["text"]),
      toolCalls: false,
      nativeStructuredOutput: false,
      reasoning: "none",
      maxOutputTokens: FIXTURE.seededModelMaxOutputTokens,
      options: Object.freeze({
        seed: false,
        toolChoice: Object.freeze(["none"]),
        parallelToolCalls: false,
        reasoningEfforts: Object.freeze([]),
      }),
    }),
    enabled: true,
  });
}

const CONTRACT_LIMITS = Object.freeze({
  maxSchemaBytes: 32768,
  maxSchemaDepth: 16,
  maxSchemaNodes: 256,
  maxSchemaProperties: 256,
  maxValueBytes: 65536,
  maxDepth: 16,
  maxNodes: 4096,
  maxObjectProperties: 512,
  maxArrayItems: 512,
  maxStringUtf8Bytes: 32768,
  maxIssues: 32,
});

describe("WO-ITEM-03-044 public Model catalog/Provider/Resolution leftover-pin", () => {
  it("assembles Resolution in composition and wraps Credential Admin authorizeUse", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-075");
    expect(RUNTIME_SOURCE).toContain("createModelResolutionService");
    expect(RUNTIME_SOURCE).toContain("createModelResolutionCredentialAdapter");
    expect(RUNTIME_SOURCE).toContain("createProviderAdapterRegistry");
    expect(RUNTIME_SOURCE).toContain("createModelInputService");
    expect(RUNTIME_SOURCE).toContain('from "../model/adapters/openai.js"');
    expect(RUNTIME_SOURCE).toContain("createOpenAIProvider");
    expect(RUNTIME_SOURCE).toContain("Reflect.apply(credentials.authorizeUse, credentials, [input])");
    expect(RUNTIME_SOURCE).toContain("createPolicyReceiptService");
    expect(RUNTIME_SOURCE).toContain('approvalPolicy: "untrusted"');
    expect(RUNTIME_SOURCE).toContain('sandboxMode: "read_only"');
    expect(RUNTIME_SOURCE).not.toContain('kind: "disabled"');
    expect(RUNTIME_SOURCE).not.toContain('kind: "none"');
    expect(RUNTIME_SOURCE).not.toContain("bindMockSandboxHostV1");
    expect(RUNTIME_SOURCE).toContain("createM2MemoryPolicyReceiptPortV1");
    expect(RUNTIME_SOURCE).toContain("createM2MemorySandboxLeasePortV1");
    expect(RUNTIME_SOURCE).toContain("compileApplySandboxIntentV1");
    expect(RUNTIME_SOURCE).toContain("createM2MemoryDispatchFencePortV1");
    expect(RUNTIME_SOURCE).toContain("compileIssueDispatchFenceIntentV1");
    expect(RUNTIME_SOURCE).toContain("computeModelNetworkGuardDigestV1");
    expect(RUNTIME_SOURCE).toContain("computeModelNetworkDispatchFingerprintV1");
    expect(RUNTIME_SOURCE).toContain("createM2MemoryModelNetworkPreparePortV1");
    expect(RUNTIME_SOURCE).not.toContain("createTauriModelNetworkHostPort");
    expect(RUNTIME_SOURCE).toContain("createM2MemoryDispatchAuthorityPortV1");
    expect(RUNTIME_SOURCE).not.toContain("createTauriModelNetworkDurableDispatchAuthorityPortV1");
    expect(RUNTIME_SOURCE).toContain("rule.network.allow");
    expect(RUNTIME_SOURCE).not.toContain("createM2HonestNoneSandboxPortV1");
    expect(RUNTIME_SOURCE).not.toContain("createTauriDispatchFencePort");
    expect(RUNTIME_SOURCE).not.toContain('async authorizeUse() { throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE"); }');
    expect(RUNTIME_SOURCE).not.toMatch(
      /resolution: Object\.freeze\(\{\s*async resolve\(\) \{ throw createRuntimeHostError\("RUNTIME_CAPABILITY_UNAVAILABLE"\); \}/,
    );
    expect(RUNTIME_SOURCE).not.toMatch(
      /async prepareUse\(\) \{ throw createRuntimeHostError\("RUNTIME_CAPABILITY_UNAVAILABLE"\); \}/,
    );
    expect(RUNTIME_SOURCE).not.toMatch(/providerRegistry\.attach\(/);
    expect(RUNTIME_SOURCE).not.toContain("runtime.models");
    expect(RUNTIME_SOURCE).toContain('async bindForUse() {\n                throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE");');
    expect(RUNTIME_SOURCE).toContain('async resolveForUse() { throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE"); }');
    expect(RUNTIME_SOURCE).toContain('async resolve() { throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE"); }');
    expect(RUNTIME_SOURCE).toContain('async create() { throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE"); }');
    expect(RUNTIME_SOURCE).toContain('async commit() { throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE"); }');
    expect(RUNTIME_SOURCE).toContain('async finalize() { throw createRuntimeHostError("RUNTIME_CAPABILITY_UNAVAILABLE"); }');
    expect(RUNTIME_SOURCE.match(/createOpenAIChatCompletionsAdapter/g)?.length).toBe(2);
    expect(readFileSync(new URL(import.meta.url), "utf8")).not.toMatch(/^import .*openai\.js/m);
  });

  it("returns MODEL_RESOLUTION_AMBIGUOUS for empty-catalog purpose chat start", async () => {
    const runtime = await createRuntime(runtimeOptions(liveHost()));
    const session = await (runtime.session as { createSession: (input: unknown) => Promise<{ ref: unknown }> }).createSession(Object.freeze({
      sessionId: "session.empty-catalog",
      persistence: "ephemeral",
      idempotencyKey: "session.empty-catalog",
    }));
    const model = runtime.model as PublicModel;
    for (const name of [...FIXTURE.callSourceMethods, ...FIXTURE.leftoverPinMethods]) {
      expect(typeof Reflect.get(model, name)).toBe("function");
    }
    const terminal = await model.prepare(modelPrepareInput(session.ref, "empty-catalog"));
    expect(terminal).toMatchObject({ kind: "terminal_without_context", code: FIXTURE.emptyCatalogPurposeCode });
    expect(terminal).not.toMatchObject({ code: "ATTACHMENT_MISSING" });
    await runtime.shutdown(Object.freeze({ deadlineMs: 1_000 }));
  });

  it("projects empty-catalog exact functions.run as PROMPT_BUILDER_MISSING", async () => {
    const host = liveHost();
    const runtime = await createRuntime(runtimeOptions(host));
    const owner = Object.freeze({
      appId: runtime.identity.app.appId,
      ownerSubjectId: runtime.identity.ownerSubjectId,
    });
    const referenceTruth = Object.freeze({
      async inspect(input: { targetRef: unknown; commandFingerprint: unknown }) {
        return Object.freeze({
          targetRef: input.targetRef,
          guardRevision: 1,
          referenceCount: 0,
          referenceSetDigest: D,
        });
      },
      async commitTombstone() {
        throw new Error("unused");
      },
    });
    const functions = createProductFunctionRepositoryAdapterV1(Object.freeze({
      owner,
      store: host.atomicStore,
      clock: host.clock,
      referenceTruth,
    }));
    const contracts = createContractRepositoryAdapterV1(Object.freeze({
      owner,
      store: host.atomicStore,
      clock: host.clock,
      referenceTruth,
    }));
    const definition = Object.freeze({
      functionId: "catalog.get",
      inputContractRef: Object.freeze({ kind: "contract" as const, id: "contract.fn.input", revision: 1 }),
      outputContractRef: Object.freeze({ kind: "contract" as const, id: "contract.fn.output", revision: 1 }),
      promptBuilder: Object.freeze({
        kind: "prompt_builder_v1" as const,
        key: "catalog",
        version: "1",
        fingerprint: D,
      }),
      modelSelection: Object.freeze({
        kind: "exact" as const,
        modelRef: Object.freeze({ kind: "model" as const, id: "model:model-1", revision: 1 }),
      }),
      structuredMode: Object.freeze({ kind: "none" as const }),
      timeouts: Object.freeze({ builderMs: 1000, modelTotalMs: 5000, validatorMs: 1000, operationTotalMs: 8000 }),
      budget: Object.freeze({ maxOutputTokens: 256 }),
      resultPolicy: Object.freeze({ kind: "inline_bounded" as const, maxEncodedBytes: 4096 }),
      retryOverrides: Object.freeze([] as const),
    });
    expect(compileProductFunctionDefinitionV1(definition).definitionFingerprint).toMatch(/^sha256:/);
    const publicFunctions = runtime.functions as {
      create: (input: unknown) => Promise<{ ref: { kind: string; id: string; revision: number } }>;
      createContract: (input: unknown) => Promise<{ ref: { kind: string; id: string; revision: number } }>;
      run: (input: unknown) => Promise<{ kind: string; code?: string; issueRefs?: readonly { code: string; path: string }[] }>;
    };
    const created = await publicFunctions.create(Object.freeze({
      definition,
      idempotencyKey: "fn-create-catalog-stale",
    }));
    expect((await functions.get(created.ref)).state).toBe("active");
    const session = await (runtime.session as { createSession: (input: unknown) => Promise<{ ref: unknown }> }).createSession(Object.freeze({
      sessionId: "session-catalog-stale",
      persistence: "ephemeral",
      idempotencyKey: "session-catalog-stale",
    }));
    await publicFunctions.createContract(Object.freeze({
      definition: Object.freeze({
        contractId: "contract.fn.input",
        direction: "input",
        schemaDialect: "prologue-json-schema-2020-12@1",
        schema: Object.freeze({
          type: "object",
          properties: Object.freeze({ q: Object.freeze({ type: "string" }) }),
          required: Object.freeze(["q"]),
          additionalProperties: false,
        }),
        limits: CONTRACT_LIMITS,
      }),
      idempotencyKey: "contract-create-input-stale",
    }));
    await publicFunctions.createContract(Object.freeze({
      definition: Object.freeze({
        contractId: "contract.fn.output",
        direction: "output",
        schemaDialect: "prologue-json-schema-2020-12@1",
        schema: Object.freeze({
          type: "object",
          properties: Object.freeze({ n: Object.freeze({ type: "integer" }) }),
          required: Object.freeze(["n"]),
          additionalProperties: false,
        }),
        limits: CONTRACT_LIMITS,
      }),
      idempotencyKey: "contract-create-output-stale",
    }));
    expect((await contracts.get(Object.freeze({ kind: "contract", id: "contract.fn.input", revision: 1 }))).state).toBe("active");
    const terminal = await publicFunctions.run(Object.freeze({
      schemaVersion: 1,
      sessionRef: session.ref,
      functionRef: created.ref,
      modelOperationId: "operation-catalog-stale",
      modelAttemptId: "attempt-catalog-stale",
      input: Object.freeze({ q: "hi" }),
      idempotencyKey: "fn-run-catalog-stale",
    }));
    expect(terminal).toMatchObject({
      kind: "failed",
      code: FIXTURE.emptyCatalogExactFunctionCode,
    });
    expect(terminal).not.toMatchObject({ kind: "failed", code: "PROMPT_BUILDER_THREW" });
    expect(terminal).not.toMatchObject({
      issueRefs: [Object.freeze({ code: FIXTURE.emptyCatalogExactIssueCode, path: "/model" })],
    });
    expect(terminal).not.toMatchObject({ kind: "failed", code: "ATTACHMENT_MISSING" });
    await runtime.shutdown(Object.freeze({ deadlineMs: 1_000 }));
  });

  it("create+bindPurpose leaves purpose chat off MODEL_RESOLUTION_AMBIGUOUS", async () => {
    const runtime = await createRuntime(runtimeOptions(liveHost()));
    const session = await (runtime.session as { createSession: (input: unknown) => Promise<{ ref: unknown }> }).createSession(Object.freeze({
      sessionId: "session.create-bind",
      persistence: "ephemeral",
      idempotencyKey: "session.create-bind",
    }));
    const model = runtime.model as PublicModel;
    const openai = model.createOpenAIProvider();
    const created = await model.create(Object.freeze({
      definition: closedModelDefinition(Object.freeze({ kind: "credential", id: "credential:alpha", revision: 1 }), openai.descriptor),
      idempotencyKey: "model-create-bind",
    }));
    expect(created.snapshot.ref).toEqual({ kind: "model", id: "model:model-1", revision: 1 });
    expect(created.ref).toEqual(created.snapshot.ref);
    await model.bindPurpose(Object.freeze({
      purpose: "chat",
      modelRef: created.snapshot.ref,
      expectedBindingRevision: 0,
      idempotencyKey: "bind-chat",
    }));
    const terminal = await model.prepare(modelPrepareInput(session.ref, "create-bind"));
    expect(terminal).not.toMatchObject({ code: FIXTURE.emptyCatalogPurposeCode });
    expect(terminal).toMatchObject({ kind: "terminal_without_context", code: FIXTURE.missingCredentialCode });
    await runtime.shutdown(Object.freeze({ deadlineMs: 1_000 }));
  });

  it("create+bind+credential without attach is BEH-034 ATTACHMENT_MISSING", async () => {
    const runtime = await createRuntime(runtimeOptions(liveHost()));
    const session = await (runtime.session as { createSession: (input: unknown) => Promise<{ ref: unknown }> }).createSession(Object.freeze({
      sessionId: "session.missing-lease",
      persistence: "ephemeral",
      idempotencyKey: "session.missing-lease",
    }));
    const model = runtime.model as PublicModel;
    const credential = await model.createCredential(Object.freeze({
      providerId: "openai",
      credentialId: "alpha",
      label: "test",
      secret: Object.freeze({ plaintext: new TextEncoder().encode("sk-test") }),
      idempotencyKey: "credential-create-alpha",
    }));
    expect(credential.ref.kind).toBe("credential");
    expect(JSON.stringify(credential)).not.toContain("sk-test");
    const openai = model.createOpenAIProvider();
    expect(Object.keys(openai)).toEqual(["descriptor", "adapter"]);
    expect(Object.isFrozen(openai)).toBe(true);
    expect(openai.descriptor.providerId).toBe("openai");
    expect(openai.descriptor.implementationFingerprint).toBe(
      "sha256:bfb5653717578fd8fdb104487afe8e7e246d9d341411bff0121d2064ca92cd39",
    );
    const created = await model.create(Object.freeze({
      definition: closedModelDefinition(credential.ref, openai.descriptor),
      idempotencyKey: "model-create-lease",
    }));
    await model.bindPurpose(Object.freeze({
      purpose: "chat",
      modelRef: created.snapshot.ref,
      expectedBindingRevision: 0,
      idempotencyKey: "bind-chat-lease",
    }));
    const prepared = await model.prepare(modelPrepareInput(session.ref, "missing-lease"));
    expect(prepared.kind).toBe("ready");
    expect(prepared).not.toMatchObject({ code: FIXTURE.emptyCatalogPurposeCode });
    expect(prepared).not.toMatchObject({ code: FIXTURE.missingCredentialCode });
    const receipt = model.attachProvider(openai);
    expect(receipt).toMatchObject({
      schemaVersion: 1,
      runtimeInstanceId: runtime.identity.runtimeInstanceId,
      ref: Object.freeze({ kind: "provider-adapter" }),
    });
    expect(receipt.receiptDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(receipt.descriptorDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    await runtime.shutdown(Object.freeze({ deadlineMs: 1_000 }));
  });

  it("seeded catalog functions.run is not MODEL_CAPABILITY_MISMATCH", async () => {
    expect(FIXTURE.seededModelMaxOutputTokens).toBe(256);
    const runtime = await createRuntime(runtimeOptions(liveHost()));
    const session = await (runtime.session as { createSession: (input: unknown) => Promise<{ ref: unknown }> }).createSession(Object.freeze({
      sessionId: "session.seeded-capability",
      persistence: "ephemeral",
      idempotencyKey: "session.seeded-capability",
    }));
    const model = runtime.model as PublicModel;
    const credential = await model.createCredential(Object.freeze({
      providerId: "openai",
      credentialId: "alpha",
      label: "test",
      secret: Object.freeze({ plaintext: new TextEncoder().encode("sk-test") }),
      idempotencyKey: "credential-create-seeded",
    }));
    const openai = model.createOpenAIProvider();
    const created = await model.create(Object.freeze({
      definition: closedModelDefinition(credential.ref, openai.descriptor),
      idempotencyKey: "model-create-seeded",
    }));
    expect(created.snapshot.ref).toEqual({ kind: "model", id: "model:model-1", revision: 1 });
    await model.bindPurpose(Object.freeze({
      purpose: "chat",
      modelRef: created.snapshot.ref,
      expectedBindingRevision: 0,
      idempotencyKey: "bind-chat-seeded",
    }));
    const publicFunctions = runtime.functions as {
      create: (input: unknown) => Promise<{ ref: { kind: string; id: string; revision: number } }>;
      createContract: (input: unknown) => Promise<{ ref: { kind: string; id: string; revision: number } }>;
      run: (input: unknown) => Promise<{
        kind: string;
        code?: string;
        issueRefs?: readonly { code: string; path: string }[];
        evidence?: { modelCode?: string };
      }>;
    };
    const definition = Object.freeze({
      functionId: "catalog.get",
      inputContractRef: Object.freeze({ kind: "contract" as const, id: "contract.fn.input", revision: 1 }),
      outputContractRef: Object.freeze({ kind: "contract" as const, id: "contract.fn.output", revision: 1 }),
      promptBuilder: Object.freeze({
        kind: "prompt_builder_v1" as const,
        key: "catalog",
        version: "1",
        fingerprint: D,
      }),
      modelSelection: Object.freeze({
        kind: "exact" as const,
        modelRef: Object.freeze({ kind: "model" as const, id: "model:model-1", revision: 1 }),
      }),
      structuredMode: Object.freeze({ kind: "none" as const }),
      timeouts: Object.freeze({ builderMs: 1000, modelTotalMs: 5000, validatorMs: 1000, operationTotalMs: 8000 }),
      budget: Object.freeze({ maxOutputTokens: FIXTURE.seededModelMaxOutputTokens }),
      resultPolicy: Object.freeze({ kind: "inline_bounded" as const, maxEncodedBytes: 4096 }),
      retryOverrides: Object.freeze([] as const),
    });
    const createdFunction = await publicFunctions.create(Object.freeze({
      definition,
      idempotencyKey: "fn-create-catalog-seeded",
    }));
    await publicFunctions.createContract(Object.freeze({
      definition: Object.freeze({
        contractId: "contract.fn.input",
        direction: "input",
        schemaDialect: "prologue-json-schema-2020-12@1",
        schema: Object.freeze({
          type: "object",
          properties: Object.freeze({ q: Object.freeze({ type: "string" }) }),
          required: Object.freeze(["q"]),
          additionalProperties: false,
        }),
        limits: CONTRACT_LIMITS,
      }),
      idempotencyKey: "contract-create-input-seeded",
    }));
    await publicFunctions.createContract(Object.freeze({
      definition: Object.freeze({
        contractId: "contract.fn.output",
        direction: "output",
        schemaDialect: "prologue-json-schema-2020-12@1",
        schema: Object.freeze({
          type: "object",
          properties: Object.freeze({ n: Object.freeze({ type: "integer" }) }),
          required: Object.freeze(["n"]),
          additionalProperties: false,
        }),
        limits: CONTRACT_LIMITS,
      }),
      idempotencyKey: "contract-create-output-seeded",
    }));
    const terminal = await publicFunctions.run(Object.freeze({
      schemaVersion: 1,
      sessionRef: session.ref,
      functionRef: createdFunction.ref,
      modelOperationId: "operation-catalog-seeded",
      modelAttemptId: "attempt-catalog-seeded",
      input: Object.freeze({ q: "hi" }),
      idempotencyKey: "fn-run-catalog-seeded",
    }));
    expect(terminal.issueRefs ?? []).not.toContainEqual(Object.freeze({
      code: FIXTURE.seededFunctionForbiddenIssueCode,
      path: "/model",
    }));
    expect(terminal.evidence?.modelCode).not.toBe(FIXTURE.seededFunctionForbiddenIssueCode);
    expect(JSON.stringify(terminal)).not.toContain(FIXTURE.seededFunctionForbiddenIssueCode);
    expect(terminal).toMatchObject({ kind: "failed", code: FIXTURE.seededFunctionRunCode });
    await runtime.shutdown(Object.freeze({ deadlineMs: 1_000 }));
  });

  it("createCredential+attach then functions.run is not stub ATTACHMENT_MISSING", async () => {
    const runtime = await createRuntime(runtimeOptions(liveHost()));
    const session = await (runtime.session as { createSession: (input: unknown) => Promise<{ ref: unknown }> }).createSession(Object.freeze({
      sessionId: "session.authorize-use",
      persistence: "ephemeral",
      idempotencyKey: "session.authorize-use",
    }));
    const model = runtime.model as PublicModel;
    const credential = await model.createCredential(Object.freeze({
      providerId: "openai",
      credentialId: "alpha",
      label: "test",
      secret: Object.freeze({ plaintext: new TextEncoder().encode("sk-test") }),
      idempotencyKey: "credential-create-authorize",
    }));
    const openai = model.createOpenAIProvider();
    const created = await model.create(Object.freeze({
      definition: closedModelDefinition(credential.ref, openai.descriptor),
      idempotencyKey: "model-create-authorize",
    }));
    await model.bindPurpose(Object.freeze({
      purpose: "chat",
      modelRef: created.snapshot.ref,
      expectedBindingRevision: 0,
      idempotencyKey: "bind-chat-authorize",
    }));
    model.attachProvider(openai);
    const publicFunctions = runtime.functions as {
      create: (input: unknown) => Promise<{ ref: { kind: string; id: string; revision: number } }>;
      createContract: (input: unknown) => Promise<{ ref: { kind: string; id: string; revision: number } }>;
      attachPromptBuilder: (input: unknown) => Promise<{ receiptDigest: string }>;
      run: (input: unknown) => Promise<{
        kind: string;
        code?: string;
        stage?: string;
        issueRefs?: readonly { code: string; path: string }[];
        evidence?: { modelCode?: string };
      }>;
    };
    const definition = Object.freeze({
      functionId: "catalog.get",
      inputContractRef: Object.freeze({ kind: "contract" as const, id: "contract.fn.input", revision: 1 }),
      outputContractRef: Object.freeze({ kind: "contract" as const, id: "contract.fn.output", revision: 1 }),
      promptBuilder: Object.freeze({
        kind: "prompt_builder_v1" as const,
        key: "catalog",
        version: "1",
        fingerprint: D,
      }),
      modelSelection: Object.freeze({
        kind: "exact" as const,
        modelRef: Object.freeze({ kind: "model" as const, id: "model:model-1", revision: 1 }),
      }),
      structuredMode: Object.freeze({ kind: "none" as const }),
      timeouts: Object.freeze({ builderMs: 1000, modelTotalMs: 5000, validatorMs: 1000, operationTotalMs: 8000 }),
      budget: Object.freeze({ maxOutputTokens: FIXTURE.seededModelMaxOutputTokens }),
      resultPolicy: Object.freeze({ kind: "inline_bounded" as const, maxEncodedBytes: 4096 }),
      retryOverrides: Object.freeze([] as const),
    });
    const createdFunction = await publicFunctions.create(Object.freeze({
      definition,
      idempotencyKey: "fn-create-catalog-authorize",
    }));
    await publicFunctions.createContract(Object.freeze({
      definition: Object.freeze({
        contractId: "contract.fn.input",
        direction: "input",
        schemaDialect: "prologue-json-schema-2020-12@1",
        schema: Object.freeze({
          type: "object",
          properties: Object.freeze({ q: Object.freeze({ type: "string" }) }),
          required: Object.freeze(["q"]),
          additionalProperties: false,
        }),
        limits: CONTRACT_LIMITS,
      }),
      idempotencyKey: "contract-create-input-authorize",
    }));
    await publicFunctions.createContract(Object.freeze({
      definition: Object.freeze({
        contractId: "contract.fn.output",
        direction: "output",
        schemaDialect: "prologue-json-schema-2020-12@1",
        schema: Object.freeze({
          type: "object",
          properties: Object.freeze({ n: Object.freeze({ type: "integer" }) }),
          required: Object.freeze(["n"]),
          additionalProperties: false,
        }),
        limits: CONTRACT_LIMITS,
      }),
      idempotencyKey: "contract-create-output-authorize",
    }));
    await publicFunctions.attachPromptBuilder(Object.freeze({
      functionRef: createdFunction.ref,
      descriptor: definition.promptBuilder,
      builder: async () => Object.freeze({
        schemaVersion: 1 as const,
        messages: Object.freeze([
          Object.freeze({
            role: "user" as const,
            parts: Object.freeze([Object.freeze({ kind: "text" as const, text: "hello" })]),
          }),
        ]),
      }),
    }));
    const terminal = await publicFunctions.run(Object.freeze({
      schemaVersion: 1,
      sessionRef: session.ref,
      functionRef: createdFunction.ref,
      modelOperationId: "operation-catalog-authorize",
      modelAttemptId: "attempt-catalog-authorize",
      input: Object.freeze({ q: "hi" }),
      idempotencyKey: "fn-run-catalog-authorize",
    }));
    expect(terminal).not.toMatchObject({ code: "ATTACHMENT_MISSING" });
    expect(terminal).not.toMatchObject({ kind: "failed", code: "CREDENTIAL_UNAVAILABLE" });
    expect(terminal).not.toMatchObject({ kind: "failed", code: "PROMPT_BUILDER_MISSING" });
    expect(terminal).not.toMatchObject({ kind: "failed", code: "NETWORK_ENFORCEMENT_UNAVAILABLE" });
    expect(JSON.stringify(terminal)).not.toContain("RUNTIME_CAPABILITY_UNAVAILABLE");
    expect(terminal).toMatchObject({
      kind: FIXTURE.authorizeUseFunctionRunKind,
      stage: FIXTURE.authorizeUseFunctionRunStage,
    });
    await runtime.shutdown(Object.freeze({ deadlineMs: 1_000 }));
  });

  it("leftover-pin methods throw Admin/registry/credential errors instead of ModelCall terminals", async () => {
    const runtime = await createRuntime(runtimeOptions(liveHost()));
    const model = runtime.model as PublicModel;
    await expect(model.create(Object.freeze({
      definition: Object.freeze({ modelId: "model-1" }),
      idempotencyKey: "model-create-invalid",
    }))).rejects.toMatchObject({ code: "MODEL_INPUT_INVALID" });
    const openai = model.createOpenAIProvider();
    await expect(model.create(Object.freeze({
      definition: closedModelDefinition(Object.freeze({ kind: "credential", id: "credential:alpha", revision: 1 }), openai.descriptor),
      idempotencyKey: "model-create-extra",
      extra: true,
    }))).rejects.toMatchObject({ code: "MODEL_INPUT_INVALID" });
    await expect(model.bindPurpose(Object.freeze({
      purpose: "chat",
      extra: true,
    }))).rejects.toMatchObject({ code: "MODEL_INPUT_INVALID" });
    try {
      model.attachProvider(Object.freeze({
        descriptor: openai.descriptor,
      }));
      throw new Error("expected attachProvider to throw");
    } catch (error) {
      expect(error).toMatchObject({ code: "PROVIDER_INVALID" });
      expect(error).not.toMatchObject({ kind: "failed" });
    }
    await expect(model.createCredential(Object.freeze({
      providerId: "openai",
      credentialId: "alpha",
      label: "test",
      idempotencyKey: "credential-missing-secret",
    }))).rejects.toMatchObject({ code: "CREDENTIAL_INVALID" });
    await runtime.shutdown(Object.freeze({ deadlineMs: 1_000 }));
  });
});
