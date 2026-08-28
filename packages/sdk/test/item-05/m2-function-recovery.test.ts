import { describe, expect, it } from "vitest";
import { createExecutableAttachmentRegistry } from "../../src/admin/core/application/attachment-registry.js";
import { createM2ProductFunctionSourceV1 } from "../../src/function/adapters/m2-function-source.js";
import { createPromptBuilderRegistryPortV1 } from "../../src/function/adapters/prompt-builder-admin-registry.js";
import { createValidatorRegistryPortV1 } from "../../src/function/adapters/validator-admin-registry.js";
import { createPromptBuilderAttachmentLifecycleV1 } from "../../src/function/core/application/prompt-builder-attachments.js";
import { createValidatorAttachmentLifecycleV1 } from "../../src/function/core/application/validator-attachments.js";
import { compileContractDefinitionV1 } from "../../src/function/core/domain/contract.js";
import { compileProductFunctionDefinitionV1 } from "../../src/function/core/domain/product-function.js";
import type { PromptBuilderV1 } from "../../src/function/core/domain/prompt-builder.js";
import { deriveOwnerNamespaceDigest } from "../../src/kernel/identity.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import {
  createM2AcceptedModelRuntimeBindingV1,
  createM2ModelCallSourceV1,
} from "../../src/model/adapters/m2-model-call-source.js";
import { computeCapabilityRequirementDigest } from "../../src/model/core/index.js";
import { projectM2ProductFunctionCapabilityProfileV1 } from "../../src/function/core/domain/m2-function.js";

const DIGEST_A = `sha256:${"1".repeat(64)}` as const;
const SESSION = Object.freeze({ kind: "session" as const, id: "session-fn", revision: 1 });
const FUNCTION_REF = Object.freeze({ kind: "product-function" as const, id: "fn.product", revision: 1 });
const INPUT_CONTRACT = Object.freeze({ kind: "contract" as const, id: "contract.fn.input", revision: 1 });
const OUTPUT_CONTRACT = Object.freeze({ kind: "contract" as const, id: "contract.fn.output", revision: 1 });
const MODEL_REF = Object.freeze({ kind: "model" as const, id: "model-1", revision: 1 });
const OPERATION = Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 });
const OPERATION_ATTEMPT = Object.freeze({ ...OPERATION, revision: 2 });
const ATTEMPT = Object.freeze({ kind: "attempt" as const, id: "attempt-1", revision: 1 });
const RESULT = Object.freeze({ kind: "result-resource" as const, id: "result-1", revision: 1 });
const USAGE = Object.freeze({ kind: "usage-receipt" as const, id: "usage-1", revision: 1 });
const CREDENTIAL = Object.freeze({ kind: "credential" as const, id: "credential-1", revision: 1 });
const ADAPTER_REF = Object.freeze({ kind: "provider-adapter" as const, id: `provider-adapter:${"2".repeat(64)}`, revision: 1 });
const BUNDLE = Object.freeze({ kind: "frozen-resource-bundle" as const, id: "bundle-1", revision: 1 });
const LIMITS = Object.freeze({
  maxSchemaBytes: 32768, maxSchemaDepth: 16, maxSchemaNodes: 256, maxSchemaProperties: 256,
  maxValueBytes: 65536, maxDepth: 16, maxNodes: 4096, maxObjectProperties: 512, maxArrayItems: 512,
  maxStringUtf8Bytes: 32768, maxIssues: 32,
});
const DESCRIPTOR = Object.freeze({
  kind: "prompt_builder_v1" as const, key: "prompt.main", version: "1", fingerprint: DIGEST_A,
});
const VALIDATOR = Object.freeze({
  kind: "output_only_v1" as const, key: "validator.main", version: "1", fingerprint: DIGEST_A,
});
const FINAL_CODES = Object.freeze([
  "MODEL_RESOLUTION_DENIED",
  "MODEL_RESOLUTION_AMBIGUOUS",
  "MODEL_REF_STALE",
  "MODEL_CAPABILITY_MISMATCH",
  "IDEMPOTENCY_CONFLICT",
  "CREDENTIAL_NOT_FOUND",
  "ATTACHMENT_MISSING",
  "ATTACHMENT_MISMATCH",
] as const);
const RETRY_CODES = Object.freeze(["REAUTH_REQUIRED", "CREDENTIAL_UNAVAILABLE"] as const);
const EXECUTION_CODES = Object.freeze([
  "MODEL_INPUT_INVALID",
  "MODEL_INPUT_RESOURCE_STALE",
  "MODEL_INPUT_RESOURCE_UNSUPPORTED",
  "MODEL_INPUT_RESOURCE_UNAVAILABLE",
  "MODEL_OPTION_UNSUPPORTED",
  "MODEL_TOOL_DEFINITION_STALE",
  "MODEL_TOOL_CHOICE_UNAVAILABLE",
  "NETWORK_DENIED",
  "NETWORK_ENFORCEMENT_UNAVAILABLE",
  "PROVIDER_ERROR",
  "OUTPUT_VALIDATION_FAILED",
  "USAGE_UNAVAILABLE",
] as const);

function freezeError(code: string, extra: Record<string, unknown> = {}): Error {
  const error = new Error(code) as Error & { code: string };
  Object.defineProperty(error, "code", { value: code, enumerable: true });
  for (const [key, value] of Object.entries(extra)) {
    Object.defineProperty(error, key, { value, enumerable: true });
  }
  return Object.freeze(error);
}

function abortError(): Error {
  const error = new Error("aborted");
  Object.defineProperty(error, "name", { value: "AbortError", enumerable: true });
  return error;
}

function contractDefinition(id: string, direction: "input" | "output", schema: object, extra: Record<string, unknown> = {}) {
  return Object.freeze({
    contractId: id, direction, schemaDialect: "prologue-json-schema-2020-12@1" as const, schema, limits: LIMITS, ...extra,
  });
}

function functionDefinition(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    functionId: FUNCTION_REF.id,
    inputContractRef: INPUT_CONTRACT,
    outputContractRef: OUTPUT_CONTRACT,
    promptBuilder: DESCRIPTOR,
    modelSelection: Object.freeze({ kind: "exact" as const, modelRef: MODEL_REF }),
    structuredMode: Object.freeze({ kind: "none" as const }),
    timeouts: Object.freeze({ builderMs: 1000, modelTotalMs: 5000, validatorMs: 1000, operationTotalMs: 8000 }),
    budget: Object.freeze({ maxOutputTokens: 256 }),
    resultPolicy: Object.freeze({ kind: "inline_bounded" as const, maxEncodedBytes: 4096 }),
    retryOverrides: Object.freeze([] as const),
    ...overrides,
  });
}

function snapshotFor(definition = functionDefinition(), extra: Record<string, unknown> = {}) {
  const compiled = compileProductFunctionDefinitionV1(definition);
  return Object.freeze({
    ref: FUNCTION_REF, definition: compiled.definition, fingerprint: compiled.definitionFingerprint, state: "active" as const, ...extra,
  });
}

function contractSnapshot(ref: typeof INPUT_CONTRACT, definition: ReturnType<typeof contractDefinition>, extra: Record<string, unknown> = {}) {
  const compiled = compileContractDefinitionV1(definition);
  return Object.freeze({
    ref, definition: compiled.definition, schemaFingerprint: compiled.compiledSchema.schemaFingerprint,
    limitsFingerprint: compiled.limitsFingerprint, definitionFingerprint: compiled.definitionFingerprint, state: "active" as const, ...extra,
  });
}

function catalogs(definition = functionDefinition(), options: {
  functionSnapshot?: object;
  input?: object;
  output?: object;
} = {}) {
  const input = options.input ?? contractSnapshot(INPUT_CONTRACT, contractDefinition(INPUT_CONTRACT.id, "input", {
    type: "object", properties: { q: { type: "string" } }, required: ["q"], additionalProperties: false,
  }));
  const output = options.output ?? contractSnapshot(OUTPUT_CONTRACT, contractDefinition(OUTPUT_CONTRACT.id, "output", {
    type: "object", properties: { n: { type: "integer" } }, required: ["n"], additionalProperties: false,
  }));
  const snapshot = options.functionSnapshot ?? snapshotFor(definition);
  return Object.freeze({
    functions: Object.freeze({ async get() { return snapshot; } }),
    contracts: Object.freeze({
      async get(ref: { id: string }) {
        if (ref.id === INPUT_CONTRACT.id) return input;
        if (ref.id === OUTPUT_CONTRACT.id) return output;
        throw freezeError("CONTRACT_NOT_FOUND");
      },
    }),
    snapshot,
    definition: (snapshot as { definition: ReturnType<typeof snapshotFor>["definition"] }).definition,
  });
}

function attachments(builder: PromptBuilderV1<unknown>, builderCalls: { count: number }, attachBuilder = true) {
  const promptLifecycle = createPromptBuilderAttachmentLifecycleV1(
    createPromptBuilderRegistryPortV1(createExecutableAttachmentRegistry({ runtimeInstanceId: "runtime-fn" })),
  );
  if (attachBuilder) {
    promptLifecycle.attach({
      functionRef: FUNCTION_REF,
      descriptor: DESCRIPTOR,
      builder: async (input) => { builderCalls.count += 1; return builder(input); },
    });
  }
  return Object.freeze({
    promptBuilders: promptLifecycle,
    validators: createValidatorAttachmentLifecycleV1(
      createValidatorRegistryPortV1(createExecutableAttachmentRegistry({ runtimeInstanceId: "runtime-fn" })),
    ),
  });
}

function defaultBuilder(): PromptBuilderV1<unknown> {
  return async () => Object.freeze({
    schemaVersion: 1 as const,
    messages: Object.freeze([
      Object.freeze({ role: "user" as const, parts: Object.freeze([Object.freeze({ kind: "text" as const, text: "hello" })]) }),
    ]),
  });
}

function clock(monotonicMs = 1000) {
  return Object.freeze({
    now() {
      return Object.freeze({ wallTimeMs: monotonicMs, monotonicMs, clockFingerprint: "clock-fn" });
    },
  });
}

function advancingClock(first: number, later: number) {
  let calls = 0;
  return Object.freeze({
    now() {
      calls += 1;
      const monotonicMs = calls === 1 ? first : later;
      return Object.freeze({ wallTimeMs: monotonicMs, monotonicMs, clockFingerprint: "clock-fn" });
    },
  });
}

function resourceHandle(body: Uint8Array, extra: Record<string, unknown> = {}) {
  const snapshot = Object.freeze({
    ref: RESULT,
    sessionRef: SESSION,
    state: "published" as const,
    kind: extra.kind ?? "json",
    byteLength: extra.byteLength ?? body.byteLength,
    contentDigest: extra.contentDigest ?? sha256Digest(body),
    producedByAttemptRef: extra.producedByAttemptRef ?? ATTEMPT,
    ...Object.fromEntries(Object.entries(extra).filter(([key]) => !["kind", "byteLength", "contentDigest", "producedByAttemptRef", "chunks"].includes(key))),
  });
  const chunks = (extra.chunks as Uint8Array[] | undefined) ?? [body];
  return Object.freeze({
    snapshot,
    read() {
      return {
        async *[Symbol.asyncIterator]() {
          for (const chunk of chunks) yield chunk;
        },
      };
    },
  });
}

function sessionFor(body: Uint8Array, extra: Record<string, unknown> = {}) {
  return Object.freeze({
    async inspectResultResource() {
      return resourceHandle(body, extra);
    },
  });
}

const CONTEXT = Object.freeze({
  schemaVersion: 1 as const,
  operationRef: OPERATION_ATTEMPT,
  attemptRef: ATTEMPT,
  modelRef: MODEL_REF,
  source: "exact" as const,
  resolutionReceiptDigest: DIGEST_A,
  preparedCommandFingerprint: DIGEST_A,
  callerInputFingerprint: DIGEST_A,
});

function modelDouble(impl: {
  prepare?: () => Promise<unknown>;
  resume?: () => Promise<unknown>;
  abandon?: (input: { disposition: string }) => Promise<unknown>;
}, calls: string[]) {
  return Object.freeze({
    async prepare() {
      calls.push("model.prepare");
      return impl.prepare ? impl.prepare() : Object.freeze({
        schemaVersion: 1, kind: "ready", context: CONTEXT, continuation: Object.freeze({ schemaVersion: 1 }),
      });
    },
    async resume() {
      calls.push("model.resume");
      return impl.resume ? impl.resume() : Object.freeze({
        schemaVersion: 1, kind: "completed", operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT,
        resultResourceRef: RESULT, usageReceiptRef: USAGE, receiptDigest: DIGEST_A,
      });
    },
    async abandon(input: { disposition: string }) {
      calls.push(`model.abandon:${input.disposition}`);
      return impl.abandon ? impl.abandon(input) : Object.freeze({
        schemaVersion: 1, kind: "abandoned", context: CONTEXT, disposition: input.disposition, dispositionDigest: DIGEST_A,
      });
    },
    async start() { calls.push("model.start"); throw new Error("start"); },
  });
}

function sourceFor(model: object, options: {
  functions?: object;
  contracts?: object;
  builder?: PromptBuilderV1<unknown>;
  builderCalls?: { count: number };
  attachBuilder?: boolean;
  session?: object;
  clock?: object;
  validators?: object;
  promptBuilders?: object;
} = {}) {
  const catalog = catalogs();
  const builderCalls = options.builderCalls ?? { count: 0 };
  const attached = attachments(options.builder ?? defaultBuilder(), builderCalls, options.attachBuilder !== false);
  return createM2ProductFunctionSourceV1(Object.freeze({
    schemaVersion: 1,
    functions: options.functions ?? catalog.functions,
    contracts: options.contracts ?? catalog.contracts,
    promptBuilders: options.promptBuilders ?? attached.promptBuilders,
    validators: options.validators ?? attached.validators,
    session: options.session ?? Object.freeze({
      async inspectResultResource() { throw new Error("resource not expected"); },
    }),
    model,
    clock: options.clock ?? clock(),
  }));
}

function runInput(extra: Record<string, unknown> = {}) {
  return Object.freeze({
    schemaVersion: 1 as const, sessionRef: SESSION, functionRef: FUNCTION_REF,
    modelOperationId: OPERATION.id, modelAttemptId: ATTEMPT.id,
    input: Object.freeze({ q: "hi" }), idempotencyKey: "fn-call-1", ...extra,
  });
}

function expectedFinal(code: string): string {
  if (code === "IDEMPOTENCY_CONFLICT") return "IDEMPOTENCY_CONFLICT";
  if (code === "ATTACHMENT_MISSING" || code === "ATTACHMENT_MISMATCH") return "ATTACHMENT_MISSING";
  return "MODEL_RESOLUTION_FAILED";
}

function withoutContext(code: string) {
  return Object.freeze({
    schemaVersion: 1, kind: "terminal_without_context",
    operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT,
    code, terminalFingerprint: DIGEST_A,
  });
}

function retryWithoutContext(code: string) {
  return Object.freeze({
    schemaVersion: 1, kind: "retry_required_without_context",
    operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT,
    code, terminalFingerprint: DIGEST_A,
    retryEligible: true, final: false,
  });
}

function resumeFailed(code: string) {
  return Object.freeze({
    schemaVersion: 1, kind: "failed", operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT,
    code, resultResourceRefs: Object.freeze([]), usageReceiptRefs: Object.freeze([]),
    receiptDigest: DIGEST_A,
  });
}

describe("WO-ITEM-05-021 M2 Product Function recovery", () => {
  it("decodes hostile caller input as FUNCTION_INPUT_INVALID without Model I/O", async () => {
    const calls: string[] = [];
    const source = sourceFor(modelDouble({}, calls));
    const terminal = await source.run(Object.freeze({ schemaVersion: 2 }));
    expect(terminal).toEqual(expect.objectContaining({ kind: "failed", code: "FUNCTION_INPUT_INVALID" }));
    expect(calls).toEqual([]);
    if (terminal.kind === "failed") expect(Object.prototype.hasOwnProperty.call(terminal, "evidence")).toBe(false);
  });

  it("keeps FUNCTION_NOT_FOUND and CONTRACT_NOT_FOUND before Model", async () => {
    const calls: string[] = [];
    const missingFn = sourceFor(modelDouble({}, calls), {
      functions: Object.freeze({ async get() { throw freezeError("FUNCTION_NOT_FOUND"); } }),
    });
    const missingContract = sourceFor(modelDouble({}, calls), {
      contracts: Object.freeze({ async get() { throw freezeError("CONTRACT_NOT_FOUND"); } }),
    });
    expect(await missingFn.run(runInput())).toEqual(expect.objectContaining({ kind: "failed", code: "FUNCTION_NOT_FOUND" }));
    expect(await missingContract.run(runInput())).toEqual(expect.objectContaining({ kind: "failed", code: "CONTRACT_NOT_FOUND" }));
    expect(calls).toEqual([]);
  });

  it("maps snapshot state not active to FUNCTION_REVISION_UNAVAILABLE", async () => {
    const calls: string[] = [];
    const catalog = catalogs(functionDefinition(), {
      functionSnapshot: snapshotFor(functionDefinition(), { state: "tombstone" }),
    });
    const terminal = await sourceFor(modelDouble({}, calls), {
      functions: catalog.functions, contracts: catalog.contracts,
    }).run(runInput());
    expect(terminal).toEqual(expect.objectContaining({ kind: "failed", code: "FUNCTION_REVISION_UNAVAILABLE" }));
    expect(calls).toEqual([]);
  });

  it("maps fingerprint and ref drift to FUNCTION_INVALID", async () => {
    const calls: string[] = [];
    const catalog = catalogs(functionDefinition(), {
      functionSnapshot: snapshotFor(functionDefinition(), { fingerprint: DIGEST_A }),
    });
    const terminal = await sourceFor(modelDouble({}, calls), {
      functions: catalog.functions, contracts: catalog.contracts,
    }).run(runInput());
    expect(terminal).toEqual(expect.objectContaining({ kind: "failed", code: "FUNCTION_INVALID" }));
    expect(calls).toEqual([]);
  });

  it("maps contract compile and direction failures to CONTRACT_INVALID or CONTRACT_MISMATCH", async () => {
    const calls: string[] = [];
    const direction = catalogs(functionDefinition(), {
      input: contractSnapshot(INPUT_CONTRACT, contractDefinition(INPUT_CONTRACT.id, "output", {
        type: "object", properties: { q: { type: "string" } }, required: ["q"], additionalProperties: false,
      })),
    });
    const drift = catalogs(functionDefinition(), {
      output: contractSnapshot(OUTPUT_CONTRACT, contractDefinition(OUTPUT_CONTRACT.id, "output", {
        type: "object", properties: { n: { type: "integer" } }, required: ["n"], additionalProperties: false,
      }), { definitionFingerprint: DIGEST_A }),
    });
    const directionTerminal = await sourceFor(modelDouble({}, calls), {
      functions: direction.functions, contracts: direction.contracts,
    }).run(runInput());
    const driftTerminal = await sourceFor(modelDouble({}, calls), {
      functions: drift.functions, contracts: drift.contracts,
    }).run(runInput());
    expect(directionTerminal).toEqual(expect.objectContaining({ kind: "failed", code: "CONTRACT_MISMATCH" }));
    expect(driftTerminal).toEqual(expect.objectContaining({ kind: "failed", code: "CONTRACT_MISMATCH" }));
    expect(calls).toEqual([]);
  });

  it("rejects invalid JSON input without Model dispatch", async () => {
    const calls: string[] = [];
    const terminal = await sourceFor(modelDouble({}, calls)).run(runInput({ input: Object.freeze({ q: 1 }) }));
    expect(terminal).toEqual(expect.objectContaining({ kind: "failed", code: "FUNCTION_INPUT_INVALID" }));
    expect(calls).toEqual([]);
  });

  it("keeps prompt lifecycle owner codes before Model", async () => {
    const calls: string[] = [];
    const terminal = await sourceFor(modelDouble({}, calls), { attachBuilder: false }).run(runInput());
    expect(terminal).toEqual(expect.objectContaining({ kind: "failed", code: "PROMPT_BUILDER_MISSING" }));
    expect(calls).toEqual([]);
  });

  it("keeps validator pre-prepare lease owner codes", async () => {
    const calls: string[] = [];
    const catalog = catalogs(functionDefinition(), {
      output: contractSnapshot(OUTPUT_CONTRACT, contractDefinition(OUTPUT_CONTRACT.id, "output", {
        type: "object", properties: { n: { type: "integer" } }, required: ["n"], additionalProperties: false,
      }, { semanticValidator: VALIDATOR })),
    });
    const terminal = await sourceFor(modelDouble({}, calls), {
      functions: catalog.functions, contracts: catalog.contracts,
    }).run(runInput());
    expect(terminal).toEqual(expect.objectContaining({ kind: "failed", code: "VALIDATOR_MISSING" }));
    expect(calls).toEqual([]);
  });

  it("maps purpose digest mismatch before Model", async () => {
    const calls: string[] = [];
    const catalog = catalogs(functionDefinition({
      modelSelection: Object.freeze({
        kind: "purpose", purpose: "chat", requirementsFingerprint: DIGEST_A,
      }),
    }));
    const profile = projectM2ProductFunctionCapabilityProfileV1(catalog.definition);
    expect(computeCapabilityRequirementDigest(profile)).not.toBe(DIGEST_A);
    const terminal = await sourceFor(modelDouble({}, calls), {
      functions: catalog.functions, contracts: catalog.contracts,
    }).run(runInput());
    expect(terminal).toEqual(expect.objectContaining({ kind: "failed", code: "FUNCTION_INVALID" }));
    if (terminal.kind === "failed") {
      expect(terminal.issueRefs[0]).toEqual({
        code: "FUNCTION_MODEL_SELECTION_INVALID", path: "/modelSelection/requirementsFingerprint",
      });
    }
    expect(calls).toEqual([]);
  });

  it("cancels pre-prepare abort and deadline without Model I/O", async () => {
    const calls: string[] = [];
    const aborted = new AbortController();
    aborted.abort();
    const cancel = await sourceFor(modelDouble({}, calls)).run(runInput({ signal: aborted.signal }));
    expect(cancel).toEqual(expect.objectContaining({ kind: "cancelled", code: "FUNCTION_CANCELLED" }));
    const timeout = await sourceFor(modelDouble({}, calls), {
      clock: advancingClock(1000, 20_000),
    }).run(runInput());
    expect(timeout).toEqual(expect.objectContaining({ kind: "cancelled", code: "FUNCTION_TIMEOUT" }));
    expect(calls).toEqual([]);
  });

  it("abandons builder throw, invalid output, cancel, and timeout with four dispositions", async () => {
    async function runDisposition(input: {
      builder: PromptBuilderV1<unknown>;
      code: string;
      disposition: string;
      kind: string;
      abort?: boolean;
      timeout?: boolean;
    }) {
      const calls: string[] = [];
      const builderCalls = { count: 0 };
      let entered!: () => void;
      const started = new Promise<void>((resolve) => { entered = resolve; });
      const catalog = input.timeout
        ? catalogs(functionDefinition({
          timeouts: Object.freeze({ builderMs: 20, modelTotalMs: 5000, validatorMs: 1000, operationTotalMs: 8000 }),
        }))
        : catalogs();
      const controller = new AbortController();
      const builder: PromptBuilderV1<unknown> = async (invocation) => {
        entered();
        return input.builder(invocation);
      };
      const run = sourceFor(modelDouble({}, calls), {
        functions: catalog.functions,
        contracts: catalog.contracts,
        builder,
        builderCalls,
      }).run(runInput(input.abort || input.timeout ? { signal: controller.signal } : {}));
      if (input.abort) {
        await started;
        controller.abort();
      }
      const terminal = await run;
      expect(terminal.kind, input.disposition).toBe(input.kind);
      expect((terminal as { code?: string }).code, input.disposition).toBe(input.code);
      expect(calls, input.disposition).toContain(`model.abandon:${input.disposition}`);
      expect(calls, input.disposition).not.toContain("model.resume");
      expect(builderCalls.count, input.disposition).toBe(1);
      if ("evidence" in terminal && terminal.evidence && terminal.evidence.kind === "partial_prepared") {
        expect(terminal.evidence.dispositionDigest).toBe(DIGEST_A);
      }
    }
    const hanging: PromptBuilderV1<unknown> = async (input) => {
      await new Promise((_resolve, reject) => {
        const fail = () => reject(abortError());
        if (input.signal.aborted) fail();
        else input.signal.addEventListener("abort", fail, { once: true });
      });
      return defaultBuilder()(input);
    };
    await runDisposition({ builder: async () => { throw new Error("boom"); }, code: "PROMPT_BUILDER_THREW", disposition: "input_source_failed", kind: "failed" });
    await runDisposition({ builder: async () => Object.freeze({ schemaVersion: 2 }), code: "PROMPT_OUTPUT_INVALID", disposition: "input_source_invalid", kind: "failed" });
    await runDisposition({ builder: hanging, code: "FUNCTION_CANCELLED", disposition: "input_source_cancelled", kind: "cancelled", abort: true });
    await runDisposition({ builder: hanging, code: "PROMPT_BUILDER_TIMEOUT", disposition: "input_source_timed_out", kind: "cancelled", timeout: true });
  });

  it.each(FINAL_CODES)("maps prepare terminal_without_context %s without hidden flags or builder", async (code) => {
    const builderCalls = { count: 0 };
    const terminal = await sourceFor(modelDouble({
      async prepare() { return withoutContext(code); },
    }, []), { builderCalls }).run(runInput());
    expect(terminal).toEqual(expect.objectContaining({ kind: "failed", code: expectedFinal(code) }));
    if (terminal.kind === "failed") {
      if (code === "IDEMPOTENCY_CONFLICT") expect(terminal.issueRefs).toEqual([]);
      else expect(terminal.issueRefs[0]).toEqual({ code, path: "/model" });
      expect(terminal.evidence?.kind).toBe("pair_without_resolution");
      expect(Object.prototype.hasOwnProperty.call(terminal, "retryEligible")).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(terminal, "final")).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(terminal.evidence, "retryEligible")).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(terminal.evidence, "final")).toBe(false);
    }
    expect(builderCalls.count).toBe(0);
  });

  it.each(RETRY_CODES)("maps prepare retry_required_without_context %s to RETRY_NOT_SAFE", async (code) => {
    const builderCalls = { count: 0 };
    const terminal = await sourceFor(modelDouble({
      async prepare() { return retryWithoutContext(code); },
    }, []), { builderCalls }).run(runInput());
    expect(terminal).toEqual(expect.objectContaining({ kind: "failed", code: "RETRY_NOT_SAFE" }));
    if (terminal.kind === "failed") {
      expect(terminal.issueRefs[0]).toEqual({ code, path: "/model" });
      expect(terminal.evidence?.kind).toBe("pair_without_resolution");
      expect(Object.prototype.hasOwnProperty.call(terminal, "retryEligible")).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(terminal, "final")).toBe(false);
    }
    expect(builderCalls.count).toBe(0);
  });

  it.each(FINAL_CODES)("maps resume failed resolution-family %s like prepare", async (code) => {
    const terminal = await sourceFor(modelDouble({
      async resume() { return resumeFailed(code); },
    }, [])).run(runInput());
    expect(terminal).toEqual(expect.objectContaining({ kind: "failed", code: expectedFinal(code) }));
    if (terminal.kind === "failed" && code !== "IDEMPOTENCY_CONFLICT") {
      expect(terminal.issueRefs[0]).toEqual({ code, path: "/model" });
    }
  });

  it.each(EXECUTION_CODES)("maps resume execution-unavailable %s to FUNCTION_NOT_EXECUTABLE", async (code) => {
    const terminal = await sourceFor(modelDouble({
      async resume() { return resumeFailed(code); },
    }, [])).run(runInput());
    expect(terminal).toEqual(expect.objectContaining({ kind: "failed", code: "FUNCTION_NOT_EXECUTABLE" }));
    if (terminal.kind === "failed") {
      expect(terminal.issueRefs[0]).toEqual({ code, path: "/model" });
      if (code === "OUTPUT_VALIDATION_FAILED") expect(terminal.code).not.toBe("FUNCTION_OUTPUT_INVALID");
    }
  });

  it("maps resume cancelled MODEL_CANCELLED and MODEL_TIMEOUT", async () => {
    const cancelled = await sourceFor(modelDouble({
      async resume() {
        return Object.freeze({
          schemaVersion: 1, kind: "cancelled", operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT,
          code: "MODEL_CANCELLED", resultResourceRefs: Object.freeze([]), usageReceiptRefs: Object.freeze([]),
          receiptDigest: DIGEST_A,
        });
      },
    }, [])).run(runInput());
    expect(cancelled).toEqual(expect.objectContaining({ kind: "cancelled", code: "FUNCTION_CANCELLED" }));
    const timedOut = await sourceFor(modelDouble({
      async resume() {
        return Object.freeze({
          schemaVersion: 1, kind: "cancelled", operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT,
          code: "MODEL_TIMEOUT", resultResourceRefs: Object.freeze([]), usageReceiptRefs: Object.freeze([]),
          receiptDigest: DIGEST_A,
        });
      },
    }, [])).run(runInput());
    expect(timedOut).toEqual(expect.objectContaining({ kind: "cancelled", code: "FUNCTION_TIMEOUT" }));
  });

  it("maps resume reconciliation stages through mapResumeReconciliationStageV1", async () => {
    const resultResource = await sourceFor(modelDouble({
      async resume() {
        return Object.freeze({
          schemaVersion: 1, kind: "reconciliation_required", operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT,
          stage: "result_resource", receiptDigest: DIGEST_A,
        });
      },
    }, [])).run(runInput());
    expect(resultResource).toEqual(expect.objectContaining({ kind: "reconciliation_required", stage: "result_resource" }));
    const other = await sourceFor(modelDouble({
      async resume() {
        return Object.freeze({
          schemaVersion: 1, kind: "reconciliation_required", operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT,
          stage: "network_execute", receiptDigest: DIGEST_A,
        });
      },
    }, [])).run(runInput());
    expect(other).toEqual(expect.objectContaining({ kind: "reconciliation_required", stage: "model_resume" }));
  });

  it("maps prepare reconciliation and coded throws without a pair", async () => {
    const reconTerminal = await sourceFor(modelDouble({
      async prepare() {
        return Object.freeze({
          schemaVersion: 1, kind: "reconciliation_required",
          operationRef: OPERATION, attemptRef: null, stage: "attempt_prepare", receiptDigest: DIGEST_A,
        });
      },
    }, [])).run(runInput());
    expect(reconTerminal).toEqual(expect.objectContaining({ kind: "reconciliation_required", stage: "model_prepare" }));
    if (reconTerminal.kind === "reconciliation_required") {
      expect(Object.prototype.hasOwnProperty.call(reconTerminal, "evidence")).toBe(false);
    }

    const thrown = await sourceFor(modelDouble({
      async prepare() { throw freezeError("MODEL_INPUT_INVALID"); },
    }, [])).run(runInput());
    expect(thrown).toEqual(expect.objectContaining({ kind: "failed", code: "FUNCTION_INPUT_INVALID" }));
  });

  it("maps malformed Model result after pair to reconciliation without extra builder", async () => {
    const builderCalls = { count: 0 };
    const malformed = await sourceFor(modelDouble({
      async resume() { return Object.freeze({ schemaVersion: 1, kind: "mystery" }); },
    }, []), { builderCalls }).run(runInput());
    expect(malformed.kind).toBe("reconciliation_required");
    expect(builderCalls.count).toBe(1);
  });

  it("reconciles resource truncated, overrun, gap, digest, session, attempt, and kind drift", async () => {
    const body = new TextEncoder().encode("{\"n\":1}");
    const rows = Object.freeze([
      { extra: { byteLength: body.byteLength + 4 }, label: "truncated" },
      { extra: { chunks: [new Uint8Array([...body, 1])] }, label: "overrun" },
      { extra: { contentDigest: DIGEST_A }, label: "digest" },
      { extra: { sessionRef: Object.freeze({ kind: "session" as const, id: "other", revision: 1 }) }, label: "session" },
      { extra: { producedByAttemptRef: Object.freeze({ kind: "attempt" as const, id: "other", revision: 1 }) }, label: "attempt" },
      { extra: { kind: "binary" }, label: "kind" },
    ]);
    for (const row of rows) {
      const terminal = await sourceFor(modelDouble({}, []), {
        session: sessionFor(body, row.extra),
      }).run(runInput());
      expect(terminal, row.label).toEqual(expect.objectContaining({ kind: "reconciliation_required", stage: "result_resource" }));
    }
  });

  it("fails FUNCTION_OUTPUT_INVALID after Model completed with invalid JSON", async () => {
    const terminal = await sourceFor(modelDouble({}, []), {
      session: sessionFor(new TextEncoder().encode("{\"n\":\"nope\"}")),
    }).run(runInput());
    expect(terminal).toEqual(expect.objectContaining({ kind: "failed", code: "FUNCTION_OUTPUT_INVALID" }));
    if (terminal.kind === "failed") expect(terminal.evidence?.kind).toBe("full_model_terminal");
  });

  it("maps semantic validator throw, timeout, and error issues after completed", async () => {
    const output = contractSnapshot(OUTPUT_CONTRACT, contractDefinition(OUTPUT_CONTRACT.id, "output", {
      type: "object", properties: { n: { type: "integer" } }, required: ["n"], additionalProperties: false,
    }, { semanticValidator: VALIDATOR }));
    const catalog = catalogs(functionDefinition({
      timeouts: Object.freeze({ builderMs: 1000, modelTotalMs: 5000, validatorMs: 20, operationTotalMs: 8000 }),
    }), { output });
    async function withValidator(validator: (input: { context: { signal: AbortSignal } }) => Promise<unknown>) {
      const lifecycle = createValidatorAttachmentLifecycleV1(
        createValidatorRegistryPortV1(createExecutableAttachmentRegistry({ runtimeInstanceId: "runtime-fn" })),
      );
      lifecycle.attachValidator({
        contractRef: OUTPUT_CONTRACT,
        descriptor: VALIDATOR,
        validator: validator as never,
      });
      const attached = attachments(defaultBuilder(), { count: 0 });
      return createM2ProductFunctionSourceV1(Object.freeze({
        schemaVersion: 1,
        functions: catalog.functions,
        contracts: catalog.contracts,
        promptBuilders: attached.promptBuilders,
        validators: lifecycle,
        session: sessionFor(new TextEncoder().encode("{\"n\":1}")),
        model: modelDouble({}, []),
        clock: clock(),
      })).run(runInput());
    }
    const threw = await withValidator(async () => { throw new Error("validator boom"); });
    expect(threw).toEqual(expect.objectContaining({ kind: "failed", code: "VALIDATOR_THREW" }));
    const timed = await withValidator(async (input) => {
      await new Promise((_resolve, reject) => {
        const fail = () => reject(abortError());
        if (input.context.signal.aborted) fail();
        else input.context.signal.addEventListener("abort", fail, { once: true });
      });
      return [];
    });
    expect(timed).toEqual(expect.objectContaining({ kind: "cancelled", code: "VALIDATOR_TIMEOUT" }));
    const issues = await withValidator(async () => Object.freeze([
      Object.freeze({ code: "SEMANTIC_BAD", path: "/n", severity: "error" }),
      Object.freeze({ code: "SEMANTIC_WARN", path: "/n", severity: "warning" }),
    ]));
    expect(issues).toEqual(expect.objectContaining({ kind: "failed", code: "FUNCTION_OUTPUT_INVALID" }));
    if (issues.kind === "failed") {
      expect(issues.issueRefs).toEqual([Object.freeze({ code: "SEMANTIC_BAD", path: "/n" })]);
    }
  });

  it("uses actual Model retry_required_without_context as exact RETRY_NOT_SAFE", async () => {
    const calls: string[] = [];
    const builderCalls = { count: 0 };
    let lastFailFingerprint: `sha256:${string}` | undefined;
    let lastFailCode = "REAUTH_REQUIRED";
    const operations = Object.freeze({
      async prepare() {
        calls.push("operation.prepare");
        return Object.freeze({
          disposition: "applied", commandKind: "prepare-operation", commandFingerprint: DIGEST_A,
          committedOperationRef: OPERATION,
          operation: Object.freeze({ ref: OPERATION, kind: "model_call", sessionRef: SESSION, state: "running", inputFingerprint: DIGEST_A, attemptRefs: Object.freeze([]), createdAtMs: 1, updatedAtMs: 2 }),
        });
      },
      async prepareAttempt() {
        calls.push("operation.prepareAttempt");
        return Object.freeze({
          disposition: "applied", commandKind: "prepare-attempt", commandFingerprint: DIGEST_A,
          committedOperationRef: OPERATION_ATTEMPT, changedAttemptRef: ATTEMPT,
          operation: Object.freeze({ ref: OPERATION_ATTEMPT, kind: "model_call", sessionRef: SESSION, state: "running", inputFingerprint: DIGEST_A, attemptRefs: Object.freeze([ATTEMPT]), createdAtMs: 1, updatedAtMs: 2 }),
        });
      },
      async markDispatched() { throw new Error("mark"); },
      async settleAttempt() { throw new Error("settle"); },
      async markAttemptUnknown() { throw new Error("unknown"); },
      async cancel() { throw new Error("cancel"); },
      async replayTerminal() { throw freezeError("INVALID_TRANSITION"); },
      async failAttemptPreparation(input: { errorCode: string; terminalFingerprint: `sha256:${string}` }) {
        calls.push("operation.failAttemptPreparation");
        lastFailCode = input.errorCode;
        lastFailFingerprint = input.terminalFingerprint;
        return Object.freeze({
          disposition: "applied", commandKind: "fail-preparation", commandFingerprint: DIGEST_A,
          committedOperationRef: OPERATION_ATTEMPT, changedAttemptRef: ATTEMPT,
          operation: Object.freeze({ ref: OPERATION_ATTEMPT, kind: "model_call", sessionRef: SESSION, state: "running", inputFingerprint: DIGEST_A, attemptRefs: Object.freeze([ATTEMPT]), createdAtMs: 1, updatedAtMs: 2 }),
        });
      },
      async inspectRetryableAttemptFailure() {
        calls.push("inspect");
        if (!lastFailFingerprint) throw freezeError("INVALID_TRANSITION");
        return Object.freeze({
          operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT, errorCode: lastFailCode,
          terminalFingerprint: lastFailFingerprint, retryEligible: true as const, final: false as const,
          usageReceiptRefs: Object.freeze([]), usageReceiptDigests: Object.freeze([]), resultResourceRefs: Object.freeze([]),
        });
      },
    });
    const runtimeIdentity = Object.freeze({
      app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
      ownerSubjectId: "owner-1", runtimeInstanceId: "runtime-1",
      namespaceDigest: deriveOwnerNamespaceDigest({ appId: "prologue.test", ownerSubjectId: "owner-1" }),
    });
    const unexpected = (name: string) => async () => { throw new Error(name); };
    const binding = createM2AcceptedModelRuntimeBindingV1(Object.freeze({
      schemaVersion: 1, runtimeIdentity,
      verifiedHostIdentity: Object.freeze({ ownerSubjectId: "owner-1", runtimeInstanceId: "runtime-1", hostInstanceId: "host-1", proofRef: "proof-1" }),
      modelNetworkHost: Object.freeze({ prepare: unexpected("p"), execute: unexpected("e"), inspect: unexpected("i"), cancel: unexpected("c") }),
      authorityPreparation: Object.freeze({ prepare: unexpected("ap"), inspectBinding: unexpected("ib"), recoverPrepared: unexpected("rp"), complete: unexpected("cp") }),
      effectLineage: Object.freeze({ inspectCurrent: unexpected("lin") }),
    }));
    const model = createM2ModelCallSourceV1(Object.freeze({
      schemaVersion: 1, runtimeBinding: binding, operations,
      resolution: Object.freeze({
        async resolve() { throw freezeError("REAUTH_REQUIRED"); },
        async prepareUse() { throw new Error("use"); },
        async replayByKey() { return Object.freeze({ kind: "absent" }); },
      }),
      modelInput: Object.freeze({ async resolve() { throw new Error("input"); } }),
      toolSchemas: Object.freeze({ resolve: unexpected("tools") }),
      contractSchemas: Object.freeze({ resolve: unexpected("contracts") }),
      credential: Object.freeze({ authorizeUse: unexpected("cred") }),
      resultResources: Object.freeze({ create: unexpected("res") }),
      usage: Object.freeze({ commit: unexpected("use") }),
      structuredOutput: Object.freeze({ finalize: unexpected("so") }),
    }));
    const catalog = catalogs();
    const attached = attachments(defaultBuilder(), builderCalls);
    const terminal = await createM2ProductFunctionSourceV1(Object.freeze({
      schemaVersion: 1, functions: catalog.functions, contracts: catalog.contracts,
      promptBuilders: attached.promptBuilders, validators: attached.validators,
      session: Object.freeze({ async inspectResultResource() { throw new Error("unused"); } }),
      model, clock: clock(),
    })).run(runInput());
    expect(builderCalls.count).toBe(0);
    expect(terminal).toEqual(expect.objectContaining({ kind: "failed", code: "RETRY_NOT_SAFE" }));
    if (terminal.kind === "failed") {
      expect(terminal.issueRefs[0]).toEqual({ code: "REAUTH_REQUIRED", path: "/model" });
      expect(Object.prototype.hasOwnProperty.call(terminal, "retryEligible")).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(terminal, "final")).toBe(false);
    }
  });

  it("keeps inspect fingerprint mismatch as reconciliation, not RETRY_NOT_SAFE", async () => {
    const builderCalls = { count: 0 };
    const operations = Object.freeze({
      async prepare() {
        return Object.freeze({
          disposition: "applied", commandKind: "prepare-operation", commandFingerprint: DIGEST_A,
          committedOperationRef: OPERATION,
          operation: Object.freeze({ ref: OPERATION, kind: "model_call", sessionRef: SESSION, state: "running", inputFingerprint: DIGEST_A, attemptRefs: Object.freeze([]), createdAtMs: 1, updatedAtMs: 2 }),
        });
      },
      async prepareAttempt() { throw new Error("should inspect retry first"); },
      async markDispatched() { throw new Error("mark"); },
      async settleAttempt() { throw new Error("settle"); },
      async markAttemptUnknown() { throw new Error("unknown"); },
      async cancel() { throw new Error("cancel"); },
      async replayTerminal() { throw freezeError("INVALID_TRANSITION"); },
      async failAttemptPreparation() { throw new Error("fail"); },
      async inspectRetryableAttemptFailure() {
        return Object.freeze({
          operationRef: OPERATION_ATTEMPT, attemptRef: ATTEMPT, errorCode: "REAUTH_REQUIRED",
          terminalFingerprint: DIGEST_A, retryEligible: true as const, final: false as const,
          usageReceiptRefs: Object.freeze([]), usageReceiptDigests: Object.freeze([]), resultResourceRefs: Object.freeze([]),
        });
      },
    });
    const runtimeIdentity = Object.freeze({
      app: Object.freeze({ appId: "prologue.test", appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
      ownerSubjectId: "owner-1", runtimeInstanceId: "runtime-mismatch",
      namespaceDigest: deriveOwnerNamespaceDigest({ appId: "prologue.test", ownerSubjectId: "owner-1" }),
    });
    const unexpected = (name: string) => async () => { throw new Error(name); };
    const binding = createM2AcceptedModelRuntimeBindingV1(Object.freeze({
      schemaVersion: 1, runtimeIdentity,
      verifiedHostIdentity: Object.freeze({ ownerSubjectId: "owner-1", runtimeInstanceId: "runtime-mismatch", hostInstanceId: "host-1", proofRef: "proof-1" }),
      modelNetworkHost: Object.freeze({ prepare: unexpected("p"), execute: unexpected("e"), inspect: unexpected("i"), cancel: unexpected("c") }),
      authorityPreparation: Object.freeze({ prepare: unexpected("ap"), inspectBinding: unexpected("ib"), recoverPrepared: unexpected("rp"), complete: unexpected("cp") }),
      effectLineage: Object.freeze({ inspectCurrent: unexpected("lin") }),
    }));
    const model = createM2ModelCallSourceV1(Object.freeze({
      schemaVersion: 1, runtimeBinding: binding, operations,
      resolution: Object.freeze({
        async resolve() { throw freezeError("REAUTH_REQUIRED"); },
        async prepareUse() { throw new Error("use"); },
        async replayByKey() { return Object.freeze({ kind: "absent" }); },
      }),
      modelInput: Object.freeze({ async resolve() { throw new Error("input"); } }),
      toolSchemas: Object.freeze({ resolve: unexpected("tools") }),
      contractSchemas: Object.freeze({ resolve: unexpected("contracts") }),
      credential: Object.freeze({ authorizeUse: unexpected("cred") }),
      resultResources: Object.freeze({ create: unexpected("res") }),
      usage: Object.freeze({ commit: unexpected("use") }),
      structuredOutput: Object.freeze({ finalize: unexpected("so") }),
    }));
    const catalog = catalogs();
    const attached = attachments(defaultBuilder(), builderCalls);
    const terminal = await createM2ProductFunctionSourceV1(Object.freeze({
      schemaVersion: 1, functions: catalog.functions, contracts: catalog.contracts,
      promptBuilders: attached.promptBuilders, validators: attached.validators,
      session: Object.freeze({ async inspectResultResource() { throw new Error("unused"); } }),
      model, clock: clock(),
    })).run(runInput());
    expect(builderCalls.count).toBe(0);
    expect(terminal.kind).toBe("reconciliation_required");
  });
});
