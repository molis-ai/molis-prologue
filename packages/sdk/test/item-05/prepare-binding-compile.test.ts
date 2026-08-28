import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { digestProductFunctionPreparedInputResourceReceiptV1 } from "../../src/function/core/domain/prepare-input-receipt.js";
import {
  compileProductFunctionPreparationBindingV1,
  verifyCompiledProductFunctionPreparationBindingV1,
} from "../../src/function/core/domain/prepare-binding-compile.js";
import { computeResolutionReceiptDigest } from "../../src/model/core/index.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare-binding-compile";
  input: Record<string, unknown>;
  expected: Readonly<{ status: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-05-074";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-05/prepare-binding-compile.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/function/core/domain/prepare-binding-compile.ts", import.meta.url),
  "utf8",
);
const BINDING_KEYS = Object.freeze([
  "inputResource",
  "inputValidationReceipt",
  "promptBuilder",
  "functionRef",
  "inputContractRef",
  "outputContractRef",
  "functionFingerprint",
  "inputContractFingerprint",
  "outputContractFingerprint",
  "operationDeadlineDigest",
  "functionBundleRef",
  "functionBundleReceiptDigest",
  "contractBundleRef",
  "contractBundleReceiptDigest",
  "modelResolution",
  "schemaVersion",
  "bindingKind",
  "commandFingerprint",
  "preparedFingerprint",
  "bindingDigest",
  "functionResources",
  "contractResources",
]);
const CORE = Object.freeze({
  resourceRef: Object.freeze({ kind: "result-resource" as const, id: "res-1", revision: 1 }),
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess-1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "op-1", revision: 1 }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: "att-1", revision: 1 }),
  canonicalJsonUtf8Bytes: 12,
  valueFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const,
  contentDigest: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc" as const,
});
const DIGEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const;
const FUNCTION_FINGERPRINT = "sha256:6666666666666666666666666666666666666666666666666666666666666666" as const;
const INPUT_CONTRACT_FINGERPRINT = "sha256:7777777777777777777777777777777777777777777777777777777777777777" as const;
const OUTPUT_CONTRACT_FINGERPRINT = "sha256:8888888888888888888888888888888888888888888888888888888888888888" as const;
const FUNCTION_REF = Object.freeze({ kind: "product-function" as const, id: "fn-1", revision: 1 });
const INPUT_CONTRACT_REF = Object.freeze({ kind: "contract" as const, id: "in-1", revision: 1 });
const OUTPUT_CONTRACT_REF = Object.freeze({ kind: "contract" as const, id: "out-1", revision: 1 });
const LEGAL_VALIDATOR = Object.freeze({
  kind: "output_only_v1" as const,
  key: "invoice-v1",
  version: "1",
  fingerprint: DIGEST,
});

function legalReceipt() {
  const base = Object.freeze({
    schemaVersion: 1 as const,
    sessionRef: CORE.sessionRef,
    operationRef: CORE.operationRef,
    source: "exact" as const,
    modelRef: Object.freeze({ kind: "model" as const, id: "model:invoice", revision: 1 }),
    modelFingerprint: DIGEST,
    providerId: "openai",
    credentialRef: Object.freeze({ kind: "credential" as const, id: "cred-1", revision: 1 }),
    adapterRef: Object.freeze({ kind: "provider-adapter" as const, id: "adapter-1", revision: 1 }),
    adapterDescriptorDigest: DIGEST,
    providerModelName: "gpt-4",
    capabilityRequirementDigest: DIGEST,
    capabilityFingerprint: DIGEST,
    frozenBundleRef: Object.freeze({ kind: "frozen-resource-bundle" as const, id: "model-bundle-1", revision: 1 }),
    frozenBundleReceiptDigest: DIGEST,
  });
  return Object.freeze({
    ...base,
    receiptDigest: computeResolutionReceiptDigest(base),
  });
}

function legalInput() {
  const digested = digestProductFunctionPreparedInputResourceReceiptV1(CORE);
  if (digested.status !== "ok") throw new Error("007-E legal digest");
  return Object.freeze({
    sessionRef: CORE.sessionRef,
    operationRef: CORE.operationRef,
    attemptRef: CORE.attemptRef,
    inputResource: Object.freeze({
      schemaVersion: 1 as const,
      resourceRef: CORE.resourceRef,
      sessionRef: CORE.sessionRef,
      operationRef: CORE.operationRef,
      attemptRef: CORE.attemptRef,
      role: "preparation_input" as const,
      mediaType: "application/json" as const,
      canonicalJsonUtf8Bytes: CORE.canonicalJsonUtf8Bytes,
      valueFingerprint: CORE.valueFingerprint,
      contentDigest: CORE.contentDigest,
      receiptDigest: digested.value.preparedInputResourceReceiptDigest,
    }),
    inputValidationReceipt: Object.freeze({
      schemaVersion: 1 as const,
      outcome: "valid" as const,
      completedStage: "schema" as const,
      definitionFingerprint: "sha256:1111111111111111111111111111111111111111111111111111111111111111" as const,
      schemaFingerprint: "sha256:2222222222222222222222222222222222222222222222222222222222222222" as const,
      limitsFingerprint: "sha256:3333333333333333333333333333333333333333333333333333333333333333" as const,
      canonicalJsonUtf8Bytes: CORE.canonicalJsonUtf8Bytes,
      valueFingerprint: CORE.valueFingerprint,
      issues: Object.freeze([]),
      issuesTruncated: false as const,
      issuesDigest: "sha256:4444444444444444444444444444444444444444444444444444444444444444" as const,
      receiptDigest: "sha256:5555555555555555555555555555555555555555555555555555555555555555" as const,
    }),
    promptBuilder: Object.freeze({
      kind: "prompt_builder_v1" as const,
      key: "invoice-v1",
      version: "1",
      fingerprint: DIGEST,
    }),
    functionRef: FUNCTION_REF,
    inputContractRef: INPUT_CONTRACT_REF,
    outputContractRef: OUTPUT_CONTRACT_REF,
    functionFingerprint: FUNCTION_FINGERPRINT,
    inputContractFingerprint: INPUT_CONTRACT_FINGERPRINT,
    outputContractFingerprint: OUTPUT_CONTRACT_FINGERPRINT,
    operationDeadlineDigest: "sha256:9999999999999999999999999999999999999999999999999999999999999999" as const,
    functionBundleRef: Object.freeze({ kind: "frozen-resource-bundle" as const, id: "fn-bundle-1", revision: 1 }),
    functionBundleReceiptDigest: DIGEST,
    contractBundleRef: Object.freeze({ kind: "frozen-resource-bundle" as const, id: "ct-bundle-1", revision: 1 }),
    contractBundleReceiptDigest: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const,
    modelResolution: legalReceipt(),
    schemaVersion: 1 as const,
    bindingKind: "product_function_v1" as const,
    commandFingerprint: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc" as const,
    preparedFingerprint: "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd" as const,
    bindingDigest: "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" as const,
    functionEntries: Object.freeze([
      Object.freeze({
        ref: FUNCTION_REF,
        expectedFingerprint: FUNCTION_FINGERPRINT,
      }),
    ]),
    contractEntries: Object.freeze([
      Object.freeze({
        ref: INPUT_CONTRACT_REF,
        expectedFingerprint: INPUT_CONTRACT_FINGERPRINT,
      }),
      Object.freeze({
        ref: OUTPUT_CONTRACT_REF,
        expectedFingerprint: OUTPUT_CONTRACT_FINGERPRINT,
      }),
    ]),
  });
}

function record(value: unknown): Readonly<Record<string, unknown>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("expected record fixture");
  }
  return value as Readonly<Record<string, unknown>>;
}

function compiledBinding(input: unknown = legalInput()) {
  const result = compileProductFunctionPreparationBindingV1(input);
  if (result.status !== "ok") throw new Error("expected compiled binding fixture");
  return result.value;
}

function replace(value: unknown, key: string, replacement: unknown): Readonly<Record<string, unknown>> {
  return Object.freeze({ ...record(value), [key]: replacement });
}

function omit(value: unknown, omitted: string): Readonly<Record<string, unknown>> {
  return Object.freeze(Object.fromEntries(
    Object.entries(record(value)).filter(([key]) => key !== omitted),
  ));
}

function withAccessor(value: unknown, key: string): object {
  const copy = { ...record(value) };
  Object.defineProperty(copy, key, {
    enumerable: true,
    get: () => {
      throw new Error("foreign accessor must not run");
    },
  });
  return copy;
}

function withSymbol(value: unknown): object {
  const copy = { ...record(value) };
  Object.defineProperty(copy, Symbol("foreign"), { enumerable: true, value: true });
  return copy;
}

function throwingProxy(value: unknown): object {
  return new Proxy(record(value), {
    ownKeys() {
      throw new Error("foreign ownKeys trap");
    },
  });
}

function revokedProxy(value: unknown): object {
  const revocable = Proxy.revocable(record(value), {});
  revocable.revoke();
  return revocable.proxy;
}

function descriptorInvariantProxy(): object {
  const target = Object.defineProperty({}, "locked", {
    configurable: false,
    enumerable: true,
    value: true,
  });
  return new Proxy(target, {
    ownKeys: () => [],
  });
}

function ref(kind: string, id: string): Readonly<{ readonly kind: string; readonly id: string; readonly revision: 1 }> {
  return Object.freeze({ kind, id, revision: 1 });
}

describe("WO-ITEM-05-007-COMPILE compileProductFunctionPreparationBindingV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-05-074");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual(["extra-key"]);
  });

  it("extra-key is CONTRACT_MISMATCH", () => {
    const result = compileProductFunctionPreparationBindingV1(FIXTURE.cases[0]?.input);
    expect(result).toEqual({ status: "error", code: "CONTRACT_MISMATCH" });
  });

  it("compiles an inspectable BindingV1 without entries", () => {
    const input = legalInput();
    const result = compileProductFunctionPreparationBindingV1(input);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.keys(result.value).sort()).toEqual([...BINDING_KEYS].sort());
    expect(result.value.bindingKind).toBe("product_function_v1");
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.functionResources).toEqual(input.functionEntries);
    expect(result.value.contractResources).toEqual(input.contractEntries);
    expect(result.value).not.toHaveProperty("functionEntries");
    expect(result.value).not.toHaveProperty("contractEntries");
    expect(result.value).not.toHaveProperty("sessionRef");
    expect(result.value).not.toHaveProperty("operationRef");
    expect(result.value).not.toHaveProperty("attemptRef");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("rejects a fingerprint mismatch as CONTRACT_MISMATCH", () => {
    const input = legalInput();
    const result = compileProductFunctionPreparationBindingV1({
      ...input,
      functionEntries: [
        {
          ref: FUNCTION_REF,
          expectedFingerprint: "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
        },
      ],
    });
    expect(result).toEqual({ status: "error", code: "CONTRACT_MISMATCH" });
  });

  it("verifies compiled BindingV1 with optional absence or presence as a frozen typed copy", () => {
    for (const validatorPresent of [false, true]) {
      const compilerInput = validatorPresent
        ? Object.freeze({ ...legalInput(), outputSemanticValidator: LEGAL_VALIDATOR })
        : legalInput();
      const compiled = compiledBinding(compilerInput);
      const verified = verifyCompiledProductFunctionPreparationBindingV1(compiled);
      expect(verified.status).toBe("ok");
      if (verified.status !== "ok") continue;
      expect(verified.value).toEqual(compiled);
      expect(verified.value).not.toBe(compiled);
      expect(Object.isFrozen(verified)).toBe(true);
      expect(Object.isFrozen(verified.value)).toBe(true);
      expect(Object.prototype.hasOwnProperty.call(
        verified.value,
        "outputSemanticValidator",
      )).toBe(validatorPresent);
    }
  });

  it("fail-closes compiled BindingV1 root ownership violations", () => {
    const compiled = compiledBinding();
    const cases: readonly unknown[] = Object.freeze([
      Object.freeze({ ...compiled, extra: true }),
      omit(compiled, "commandFingerprint"),
      withSymbol(compiled),
      withAccessor(compiled, "commandFingerprint"),
      throwingProxy(compiled),
      revokedProxy(compiled),
      descriptorInvariantProxy(),
    ]);
    for (const candidate of cases) {
      expect(() => verifyCompiledProductFunctionPreparationBindingV1(candidate)).not.toThrow();
      expect(verifyCompiledProductFunctionPreparationBindingV1(candidate)).toEqual({
        status: "error",
        code: "CONTRACT_MISMATCH",
      });
    }
  });

  it("fail-closes every input-resource ref descriptor, kind, and relation drift", () => {
    const compiled = compiledBinding();
    const inputResource = record(compiled.inputResource);
    const refs = Object.freeze([
      Object.freeze({ key: "sessionRef", wrongKind: "operation", driftId: "sess-other" }),
      Object.freeze({ key: "operationRef", wrongKind: "attempt", driftId: "op-other" }),
      Object.freeze({ key: "attemptRef", wrongKind: "operation", driftId: "att-other" }),
    ]);
    const cases: unknown[] = [];
    for (const entry of refs) {
      cases.push(replace(compiled, "inputResource", omit(inputResource, entry.key)));
      cases.push(replace(compiled, "inputResource", withAccessor(inputResource, entry.key)));
      cases.push(replace(
        compiled,
        "inputResource",
        replace(inputResource, entry.key, ref(entry.wrongKind, entry.driftId)),
      ));
      const original = record(inputResource[entry.key]);
      cases.push(replace(
        compiled,
        "inputResource",
        replace(inputResource, entry.key, Object.freeze({ ...original, id: entry.driftId })),
      ));
    }
    for (const candidate of cases) {
      expect(verifyCompiledProductFunctionPreparationBindingV1(candidate)).toEqual({
        status: "error",
        code: "CONTRACT_MISMATCH",
      });
    }
  });

  it("requires canonical exact function and contract resource tuples", () => {
    const compiled = compiledBinding();
    const functionResource = compiled.functionResources[0];
    const contract0 = compiled.contractResources[0];
    const contract1 = compiled.contractResources[1];
    const cases: readonly unknown[] = Object.freeze([
      replace(compiled, "commandFingerprint", "sha256:x"),
      replace(compiled, "functionResources", Object.freeze([])),
      replace(compiled, "functionResources", Object.freeze([functionResource, functionResource])),
      replace(compiled, "functionResources", Object.freeze([
        Object.freeze({ ...functionResource, ref: ref("contract", FUNCTION_REF.id) }),
      ])),
      replace(compiled, "functionResources", Object.freeze([
        Object.freeze({ ...functionResource, ref: ref("product-function", "fn-other") }),
      ])),
      replace(compiled, "functionResources", Object.freeze([
        Object.freeze({ ...functionResource, expectedFingerprint: "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff" }),
      ])),
      replace(compiled, "contractResources", Object.freeze([contract0])),
      replace(compiled, "contractResources", Object.freeze([contract0, contract1, contract1])),
      replace(compiled, "contractResources", Object.freeze([contract1, contract0])),
      replace(compiled, "contractResources", Object.freeze([
        Object.freeze({ ...contract0, ref: ref("product-function", contract0.ref.id) }),
        contract1,
      ])),
      replace(compiled, "contractResources", Object.freeze([
        Object.freeze({ ...contract0, ref: ref("contract", "contract-other") }),
        contract1,
      ])),
      replace(compiled, "contractResources", Object.freeze([
        Object.freeze({ ...contract0, expectedFingerprint: "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff" }),
        contract1,
      ])),
    ]);
    for (const candidate of cases) {
      expect(verifyCompiledProductFunctionPreparationBindingV1(candidate)).toEqual({
        status: "error",
        code: "CONTRACT_MISMATCH",
      });
    }
  });

  it("accepts contract resources sorted by ref id rather than input/output role", () => {
    const inputRef = Object.freeze({ kind: "contract" as const, id: "z-input", revision: 1 });
    const outputRef = Object.freeze({ kind: "contract" as const, id: "a-output", revision: 1 });
    const compiled = compiledBinding(Object.freeze({
      ...legalInput(),
      inputContractRef: inputRef,
      outputContractRef: outputRef,
      contractEntries: Object.freeze([
        Object.freeze({ ref: outputRef, expectedFingerprint: OUTPUT_CONTRACT_FINGERPRINT }),
        Object.freeze({ ref: inputRef, expectedFingerprint: INPUT_CONTRACT_FINGERPRINT }),
      ]),
    }));
    expect(compiled.contractResources.map((entry) => entry.ref.id)).toEqual([
      "a-output",
      "z-input",
    ]);
    const verified = verifyCompiledProductFunctionPreparationBindingV1(compiled);
    expect(verified).toEqual({ status: "ok", value: compiled });
  });

  it("source stays in function domain and calls AK once", () => {
    expect(SOURCE).toContain("compileProductFunctionPreparationBindingV1");
    expect(SOURCE).toContain("verifyCompiledProductFunctionPreparationBindingV1");
    expect(SOURCE).toContain("verifyProductFunctionPreparationBindingFreezeEntriesV1");
    expect(SOURCE).toContain("CONTRACT_MISMATCH");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("ADMIN_INPUT_INVALID");
    expect(SOURCE).not.toContain("freeze-service");
    expect(SOURCE).not.toContain("createAdminFreezeService");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("callContext");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
  });
});
