import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createRuntime } from "../../src/composition/m2-runtime.js";
import { createMemoryHost } from "../../src/testing/memory-host.js";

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

describe("WO-ITEM-05-026 PromptBuilder lifecycle leftover-pin", () => {
  it("wraps the registry Port with the accepted PromptBuilder lifecycle", () => {
    expect(RUNTIME_SOURCE).toContain("createPromptBuilderAttachmentLifecycleV1");
    expect(RUNTIME_SOURCE).toContain("createPromptBuilderRegistryPortV1");
    expect(RUNTIME_SOURCE).not.toMatch(
      /promptBuilders:\s*createPromptBuilderRegistryPortV1\(\s*promptRegistry\s*\)/,
    );
  });

  it("returns PROMPT_BUILDER_MISSING for unattached functions.run", async () => {
    const runtime = await createRuntime(Object.freeze({
      app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
      host: liveHost(),
      startup: Object.freeze({ deadlineMs: 5_000 }),
      composition: Object.freeze({ preset: "finite_ai_workflow" as const }),
    }));
    const publicFunctions = runtime.functions as {
      create: (input: unknown) => Promise<{ ref: { kind: string; id: string; revision: number } }>;
      createContract: (input: unknown) => Promise<{ ref: { kind: string; id: string; revision: number } }>;
      attachPromptBuilder: (input: unknown) => Promise<{ receiptDigest: string }>;
      run: (input: unknown) => Promise<{ kind: string; code?: string }>;
    };
    const created = await publicFunctions.create(Object.freeze({
      definition: Object.freeze({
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
      }),
      idempotencyKey: "fn-create-catalog-missing",
    }));
    const session = await (runtime.session as { createSession: (input: unknown) => Promise<{ ref: unknown }> }).createSession(Object.freeze({
      sessionId: "session-catalog-missing",
      persistence: "ephemeral",
      idempotencyKey: "session-catalog-missing",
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
      idempotencyKey: "contract-create-input-missing",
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
      idempotencyKey: "contract-create-output-missing",
    }));
    const terminal = await publicFunctions.run(Object.freeze({
      schemaVersion: 1,
      sessionRef: session.ref,
      functionRef: created.ref,
      modelOperationId: "operation-catalog-missing",
      modelAttemptId: "attempt-catalog-missing",
      input: Object.freeze({ q: "hi" }),
      idempotencyKey: "fn-run-catalog-missing",
    }));
    expect(terminal).toMatchObject({ kind: "failed", code: "PROMPT_BUILDER_MISSING" });
    expect(terminal).not.toMatchObject({ code: "PROMPT_BUILDER_THREW" });
    expect(terminal).not.toMatchObject({ code: "MODEL_RESOLUTION_FAILED" });
    await expect(publicFunctions.attachPromptBuilder(Object.freeze({
      functionRef: created.ref,
      descriptor: Object.freeze({
        kind: "prompt_builder_v1",
        key: "catalog",
        version: "1",
        fingerprint: D,
      }),
      extra: true,
    }))).rejects.toMatchObject({ code: "FUNCTION_INVALID" });
    const receipt = await publicFunctions.attachPromptBuilder(Object.freeze({
      functionRef: created.ref,
      descriptor: Object.freeze({
        kind: "prompt_builder_v1",
        key: "catalog",
        version: "1",
        fingerprint: D,
      }),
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
    expect(receipt.receiptDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    const attached = await publicFunctions.run(Object.freeze({
      schemaVersion: 1,
      sessionRef: session.ref,
      functionRef: created.ref,
      modelOperationId: "operation-catalog-attached",
      modelAttemptId: "attempt-catalog-attached",
      input: Object.freeze({ q: "hi" }),
      idempotencyKey: "fn-run-catalog-attached",
    }));
    expect(attached).not.toMatchObject({ code: "PROMPT_BUILDER_MISSING" });
    expect(attached).not.toMatchObject({ code: "PROMPT_BUILDER_THREW" });
    await runtime.shutdown(Object.freeze({ deadlineMs: 1_000 }));
  });
});
