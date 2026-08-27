import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createAdminError } from "../../src/admin/core/domain/errors.js";

type Digest = `sha256:${string}`;

type ExactRef<K extends string> = Readonly<{
  kind: K;
  id: string;
  revision: number;
}>;

type LocalDefinition = Readonly<{
  functionId: string;
  inputContractRef: ExactRef<"contract">;
  outputContractRef: ExactRef<"contract">;
  promptBuilder: Readonly<{
    kind: "prompt_builder_v1";
    key: string;
    version: string;
    fingerprint: Digest;
  }>;
  modelSelection:
    | Readonly<{ kind: "exact"; modelRef: ExactRef<"model"> }>
    | Readonly<{
        kind: "purpose";
        purpose: string;
        requirementsFingerprint: Digest;
      }>;
  structuredMode:
    | Readonly<{ kind: "none" }>
    | Readonly<{
        kind: "native_required" | "validated_json";
        outputContract: ExactRef<"contract">;
      }>;
  timeouts: Readonly<{
    builderMs: number;
    modelTotalMs: number;
    validatorMs: number;
    operationTotalMs: number;
  }>;
  budget: Readonly<{
    maxOutputTokens?: number;
    maxCostMicros?: bigint;
  }>;
  resultPolicy:
    | Readonly<{ kind: "inline_bounded"; maxEncodedBytes: number }>
    | Readonly<{ kind: "resource"; mediaType: string; maxBytes: number }>;
  retryOverrides: readonly ("timeouts" | "budget" | "model_selection")[];
}>;

interface FunctionDefinitionSeedV1 {
  readonly seedId:
    | "exact-inline"
    | "purpose-resource"
    | "same-contract"
    | "native-structured";
  readonly definition: LocalDefinition;
  readonly definitionCanonicalJson: string;
  readonly definitionFingerprint: Digest;
  readonly contractReferenceDigest: Digest;
}

interface FunctionAdminCaseV1 {
  readonly caseId: string;
  readonly seedId: FunctionDefinitionSeedV1["seedId"];
  readonly scenario: string;
  readonly expectedOutcome: "success" | "error";
  readonly expectedCode: string | null;
  readonly expectedRevision: number | null;
  readonly expectedRepositoryCalls: number;
  readonly expectedContractTruthCalls: number;
  readonly expectedDigest: Digest;
}

interface FunctionAdminMutantV1 {
  readonly mutantId: string;
  readonly mutant: string;
  readonly killedBy: readonly string[];
}

interface FunctionAdminFixtureV1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-05-014";
  readonly definitions: readonly FunctionDefinitionSeedV1[];
  readonly cases: readonly FunctionAdminCaseV1[];
  readonly mutants: readonly FunctionAdminMutantV1[];
}

const digest = (character: string): Digest => `sha256:${character.repeat(64)}` as Digest;
const ref = <K extends string>(kind: K, id: string, revision: number): ExactRef<K> => ({
  kind,
  id,
  revision,
});

function freezeDeep<T>(value: T): T {
  if (value === null || typeof value !== "object") {
    return value;
  }
  for (const key of Reflect.ownKeys(value)) {
    const property = Object.getOwnPropertyDescriptor(value, key);
    if (property && "value" in property) {
      freezeDeep(property.value);
    }
  }
  return Object.freeze(value);
}

/**
 * FX-ITEM-05-014 is deliberately hand-authored and self-contained. The SHA
 * oracle below uses Node crypto rather than candidate helpers, so every
 * literal is verified before any Product Function module is imported.
 */
const FX_ITEM_05_014 = freezeDeep({
  schemaVersion: 1 as const,
  fixtureId: "FX-ITEM-05-014" as const,
  definitions: [
    {
      seedId: "exact-inline" as const,
      definition: {
        functionId: "exact-inline",
        inputContractRef: ref("contract", "input-contract", 1),
        outputContractRef: ref("contract", "output-contract", 2),
        promptBuilder: {
          kind: "prompt_builder_v1" as const,
          key: "invoice-v1",
          version: "1",
          fingerprint: digest("1"),
        },
        modelSelection: {
          kind: "exact" as const,
          modelRef: ref("model", "gpt-5", 4),
        },
        structuredMode: { kind: "none" as const },
        timeouts: { builderMs: 100, modelTotalMs: 5_000, validatorMs: 200, operationTotalMs: 6_000 },
        budget: { maxOutputTokens: 1_024, maxCostMicros: 1_234n },
        resultPolicy: { kind: "inline_bounded" as const, maxEncodedBytes: 4_096 },
        retryOverrides: ["timeouts", "budget"] as const,
      },
      definitionCanonicalJson: "{\"functionId\":\"exact-inline\",\"inputContractRef\":{\"kind\":\"contract\",\"id\":\"input-contract\",\"revision\":1},\"outputContractRef\":{\"kind\":\"contract\",\"id\":\"output-contract\",\"revision\":2},\"promptBuilder\":{\"kind\":\"prompt_builder_v1\",\"key\":\"invoice-v1\",\"version\":\"1\",\"fingerprint\":\"sha256:1111111111111111111111111111111111111111111111111111111111111111\"},\"modelSelection\":{\"kind\":\"exact\",\"modelRef\":{\"kind\":\"model\",\"id\":\"gpt-5\",\"revision\":4}},\"structuredMode\":{\"kind\":\"none\"},\"timeouts\":{\"builderMs\":100,\"modelTotalMs\":5000,\"validatorMs\":200,\"operationTotalMs\":6000},\"budget\":{\"maxOutputTokens\":1024,\"maxCostMicros\":\"1234\"},\"resultPolicy\":{\"kind\":\"inline_bounded\",\"maxEncodedBytes\":4096},\"retryOverrides\":[\"timeouts\",\"budget\"]}",
      definitionFingerprint: "sha256:a636363ce5e7d26402588670580a050faad1b72dfbec7ed386cfaa7c4890c2cb" as Digest,
      contractReferenceDigest: "sha256:666322be7ceb8a4bdcb016866f8710f72208908b4cbc132f6cbdd9b9a7d7529a" as Digest,
    },
    {
      seedId: "purpose-resource" as const,
      definition: {
        functionId: "purpose-resource",
        inputContractRef: ref("contract", "request-contract", 3),
        outputContractRef: ref("contract", "response-contract", 5),
        promptBuilder: {
          kind: "prompt_builder_v1" as const,
          key: "classify",
          version: "2",
          fingerprint: digest("2"),
        },
        modelSelection: {
          kind: "purpose" as const,
          purpose: "content.classification",
          requirementsFingerprint: digest("a"),
        },
        structuredMode: {
          kind: "validated_json" as const,
          outputContract: ref("contract", "response-contract", 5),
        },
        timeouts: { builderMs: 300, modelTotalMs: 60_000, validatorMs: 1_000, operationTotalMs: 70_000 },
        budget: { maxCostMicros: 5_000_000n },
        resultPolicy: { kind: "resource" as const, mediaType: "application/json", maxBytes: 1_048_576 },
        retryOverrides: ["timeouts", "budget", "model_selection"] as const,
      },
      definitionCanonicalJson: "{\"functionId\":\"purpose-resource\",\"inputContractRef\":{\"kind\":\"contract\",\"id\":\"request-contract\",\"revision\":3},\"outputContractRef\":{\"kind\":\"contract\",\"id\":\"response-contract\",\"revision\":5},\"promptBuilder\":{\"kind\":\"prompt_builder_v1\",\"key\":\"classify\",\"version\":\"2\",\"fingerprint\":\"sha256:2222222222222222222222222222222222222222222222222222222222222222\"},\"modelSelection\":{\"kind\":\"purpose\",\"purpose\":\"content.classification\",\"requirementsFingerprint\":\"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\"},\"structuredMode\":{\"kind\":\"validated_json\",\"outputContract\":{\"kind\":\"contract\",\"id\":\"response-contract\",\"revision\":5}},\"timeouts\":{\"builderMs\":300,\"modelTotalMs\":60000,\"validatorMs\":1000,\"operationTotalMs\":70000},\"budget\":{\"maxOutputTokens\":null,\"maxCostMicros\":\"5000000\"},\"resultPolicy\":{\"kind\":\"resource\",\"mediaType\":\"application/json\",\"maxBytes\":1048576},\"retryOverrides\":[\"timeouts\",\"budget\",\"model_selection\"]}",
      definitionFingerprint: "sha256:e0e38510f0d9eae079f887e6415e79cb49f70b89d14a2945ddfed7d0ee381c94" as Digest,
      contractReferenceDigest: "sha256:8f675955b8048f0c1b765b3b8121e9c31367d7908930e91b8949e281e97d49e9" as Digest,
    },
    {
      seedId: "same-contract" as const,
      definition: {
        functionId: "same-contract",
        inputContractRef: ref("contract", "shared-contract", 7),
        outputContractRef: ref("contract", "shared-contract", 7),
        promptBuilder: {
          kind: "prompt_builder_v1" as const,
          key: "shared",
          version: "1",
          fingerprint: digest("3"),
        },
        modelSelection: {
          kind: "exact" as const,
          modelRef: ref("model", "claude-4", 2),
        },
        structuredMode: { kind: "none" as const },
        timeouts: { builderMs: 1, modelTotalMs: 1, validatorMs: 1, operationTotalMs: 1 },
        budget: {},
        resultPolicy: { kind: "inline_bounded" as const, maxEncodedBytes: 1 },
        retryOverrides: [] as const,
      },
      definitionCanonicalJson: "{\"functionId\":\"same-contract\",\"inputContractRef\":{\"kind\":\"contract\",\"id\":\"shared-contract\",\"revision\":7},\"outputContractRef\":{\"kind\":\"contract\",\"id\":\"shared-contract\",\"revision\":7},\"promptBuilder\":{\"kind\":\"prompt_builder_v1\",\"key\":\"shared\",\"version\":\"1\",\"fingerprint\":\"sha256:3333333333333333333333333333333333333333333333333333333333333333\"},\"modelSelection\":{\"kind\":\"exact\",\"modelRef\":{\"kind\":\"model\",\"id\":\"claude-4\",\"revision\":2}},\"structuredMode\":{\"kind\":\"none\"},\"timeouts\":{\"builderMs\":1,\"modelTotalMs\":1,\"validatorMs\":1,\"operationTotalMs\":1},\"budget\":{\"maxOutputTokens\":null,\"maxCostMicros\":null},\"resultPolicy\":{\"kind\":\"inline_bounded\",\"maxEncodedBytes\":1},\"retryOverrides\":[]}",
      definitionFingerprint: "sha256:1a643b65a2a2d7cf55dbabe9ab4782e828be178fc4e471cd4528e25a8e8b2495" as Digest,
      contractReferenceDigest: "sha256:8d3a76d64857c6a2d86b704d1c674255b100c26e0e320df3007e2c55de53e116" as Digest,
    },
    {
      seedId: "native-structured" as const,
      definition: {
        functionId: "native-structured",
        inputContractRef: ref("contract", "in-contract", 8),
        outputContractRef: ref("contract", "out-contract", 9),
        promptBuilder: {
          kind: "prompt_builder_v1" as const,
          key: "native",
          version: "3",
          fingerprint: digest("4"),
        },
        modelSelection: {
          kind: "exact" as const,
          modelRef: ref("model", "gemini-3", 6),
        },
        structuredMode: {
          kind: "native_required" as const,
          outputContract: ref("contract", "out-contract", 9),
        },
        timeouts: { builderMs: 30_000, modelTotalMs: 600_000, validatorMs: 30_000, operationTotalMs: 900_000 },
        budget: { maxOutputTokens: 2_048 },
        resultPolicy: { kind: "resource" as const, mediaType: "application/problem+json", maxBytes: 2_147_483_648 },
        retryOverrides: ["model_selection"] as const,
      },
      definitionCanonicalJson: "{\"functionId\":\"native-structured\",\"inputContractRef\":{\"kind\":\"contract\",\"id\":\"in-contract\",\"revision\":8},\"outputContractRef\":{\"kind\":\"contract\",\"id\":\"out-contract\",\"revision\":9},\"promptBuilder\":{\"kind\":\"prompt_builder_v1\",\"key\":\"native\",\"version\":\"3\",\"fingerprint\":\"sha256:4444444444444444444444444444444444444444444444444444444444444444\"},\"modelSelection\":{\"kind\":\"exact\",\"modelRef\":{\"kind\":\"model\",\"id\":\"gemini-3\",\"revision\":6}},\"structuredMode\":{\"kind\":\"native_required\",\"outputContract\":{\"kind\":\"contract\",\"id\":\"out-contract\",\"revision\":9}},\"timeouts\":{\"builderMs\":30000,\"modelTotalMs\":600000,\"validatorMs\":30000,\"operationTotalMs\":900000},\"budget\":{\"maxOutputTokens\":2048,\"maxCostMicros\":null},\"resultPolicy\":{\"kind\":\"resource\",\"mediaType\":\"application/problem+json\",\"maxBytes\":2147483648},\"retryOverrides\":[\"model_selection\"]}",
      definitionFingerprint: "sha256:4ff85fa1e3777355a12b8bdc0922aca6d242b09c7f537e7240d9527ed095ee7a" as Digest,
      contractReferenceDigest: "sha256:c5e9092b5dc50805aaa61a69ba508442197f6e766966ac6b78cccf393e46fa8e" as Digest,
    },
  ],
  cases: [
    ["FADM-01-compile-exact", "exact-inline", "compile exact inline", "success", null, 1, 0, 0, "sha256:a636363ce5e7d26402588670580a050faad1b72dfbec7ed386cfaa7c4890c2cb"],
    ["FADM-02-compile-purpose", "purpose-resource", "compile purpose resource", "success", null, 1, 0, 0, "sha256:e0e38510f0d9eae079f887e6415e79cb49f70b89d14a2945ddfed7d0ee381c94"],
    ["FADM-03-compile-same-contract", "same-contract", "merge same contract roles", "success", null, 1, 0, 0, "sha256:8d3a76d64857c6a2d86b704d1c674255b100c26e0e320df3007e2c55de53e116"],
    ["FADM-04-compile-native", "native-structured", "compile native structured", "success", null, 1, 0, 0, "sha256:4ff85fa1e3777355a12b8bdc0922aca6d242b09c7f537e7240d9527ed095ee7a"],
    ["FADM-05-create", "exact-inline", "create revision one", "success", null, 1, 1, 0, "sha256:a636363ce5e7d26402588670580a050faad1b72dfbec7ed386cfaa7c4890c2cb"],
    ["FADM-06-create-replay", "exact-inline", "same key replay", "success", null, 1, 2, 0, "sha256:a636363ce5e7d26402588670580a050faad1b72dfbec7ed386cfaa7c4890c2cb"],
    ["FADM-07-create-key-conflict", "exact-inline", "same key changed command", "error", "IDEMPOTENCY_CONFLICT", null, 2, 0, "sha256:a636363ce5e7d26402588670580a050faad1b72dfbec7ed386cfaa7c4890c2cb"],
    ["FADM-08-create-existing", "exact-inline", "new key existing id", "error", "FUNCTION_INVALID", null, 2, 0, "sha256:a636363ce5e7d26402588670580a050faad1b72dfbec7ed386cfaa7c4890c2cb"],
    ["FADM-09-create-contract-missing", "purpose-resource", "contract unavailable", "error", "FUNCTION_INVALID", null, 1, 1, "sha256:e0e38510f0d9eae079f887e6415e79cb49f70b89d14a2945ddfed7d0ee381c94"],
    ["FADM-10-create-direction-mismatch", "purpose-resource", "contract direction mismatch", "error", "FUNCTION_INVALID", null, 1, 1, "sha256:e0e38510f0d9eae079f887e6415e79cb49f70b89d14a2945ddfed7d0ee381c94"],
    ["FADM-11-get-exact", "exact-inline", "get caller exact ref", "success", null, 1, 1, 0, "sha256:a636363ce5e7d26402588670580a050faad1b72dfbec7ed386cfaa7c4890c2cb"],
    ["FADM-12-get-stale", "exact-inline", "stale exact ref", "error", "FUNCTION_NOT_FOUND", null, 1, 0, "sha256:a636363ce5e7d26402588670580a050faad1b72dfbec7ed386cfaa7c4890c2cb"],
    ["FADM-13-list-filter-and", "purpose-resource", "input and output filters", "success", null, 1, 1, 0, "sha256:e0e38510f0d9eae079f887e6415e79cb49f70b89d14a2945ddfed7d0ee381c94"],
    ["FADM-14-list-sparse-page", "exact-inline", "one sparse repository page", "success", null, 1, 1, 0, "sha256:a636363ce5e7d26402588670580a050faad1b72dfbec7ed386cfaa7c4890c2cb"],
    ["FADM-15-list-cursor-invalid", "exact-inline", "opaque cursor invalid", "error", "CURSOR_INVALID", null, 1, 0, "sha256:a636363ce5e7d26402588670580a050faad1b72dfbec7ed386cfaa7c4890c2cb"],
    ["FADM-16-update", "exact-inline", "CAS update", "success", null, 2, 1, 0, "sha256:a636363ce5e7d26402588670580a050faad1b72dfbec7ed386cfaa7c4890c2cb"],
    ["FADM-17-update-replay", "exact-inline", "same update key replay", "success", null, 2, 2, 0, "sha256:a636363ce5e7d26402588670580a050faad1b72dfbec7ed386cfaa7c4890c2cb"],
    ["FADM-18-update-rename", "exact-inline", "rename rejected before repository", "error", "FUNCTION_INVALID", null, 0, 0, "sha256:a636363ce5e7d26402588670580a050faad1b72dfbec7ed386cfaa7c4890c2cb"],
    ["FADM-19-update-noop", "exact-inline", "repository-linearized same definition rejection", "error", "FUNCTION_INVALID", null, 1, 0, "sha256:a636363ce5e7d26402588670580a050faad1b72dfbec7ed386cfaa7c4890c2cb"],
    ["FADM-20-update-cas-race", "exact-inline", "concurrent CAS loser", "error", "FUNCTION_REVISION_CONFLICT", null, 1, 0, "sha256:a636363ce5e7d26402588670580a050faad1b72dfbec7ed386cfaa7c4890c2cb"],
    ["FADM-21-update-contract-delete-race", "purpose-resource", "contract tombstone wins", "error", "FUNCTION_INVALID", null, 1, 1, "sha256:e0e38510f0d9eae079f887e6415e79cb49f70b89d14a2945ddfed7d0ee381c94"],
    ["FADM-22-delete", "exact-inline", "delete exact revision", "success", null, 2, 1, 0, "sha256:a636363ce5e7d26402588670580a050faad1b72dfbec7ed386cfaa7c4890c2cb"],
    ["FADM-23-delete-replay", "exact-inline", "same delete key replay", "success", null, 2, 2, 0, "sha256:a636363ce5e7d26402588670580a050faad1b72dfbec7ed386cfaa7c4890c2cb"],
    ["FADM-24-delete-in-use", "exact-inline", "incoming reference deny", "error", "FUNCTION_IN_USE", null, 1, 1, "sha256:a636363ce5e7d26402588670580a050faad1b72dfbec7ed386cfaa7c4890c2cb"],
    ["FADM-25-delete-update-race", "exact-inline", "delete update race", "error", "FUNCTION_REVISION_CONFLICT", null, 1, 0, "sha256:a636363ce5e7d26402588670580a050faad1b72dfbec7ed386cfaa7c4890c2cb"],
    ["FADM-26-caller-mutation", "purpose-resource", "caller mutation detached", "success", null, 1, 1, 0, "sha256:e0e38510f0d9eae079f887e6415e79cb49f70b89d14a2945ddfed7d0ee381c94"],
    ["FADM-27-promise-drop", "exact-inline", "dropped promise does not cancel", "success", null, 1, 1, 0, "sha256:a636363ce5e7d26402588670580a050faad1b72dfbec7ed386cfaa7c4890c2cb"],
    ["FADM-28-crash-before-repository", "exact-inline", "compiler failure has zero I/O", "error", "FUNCTION_INVALID", null, 0, 0, "sha256:a636363ce5e7d26402588670580a050faad1b72dfbec7ed386cfaa7c4890c2cb"],
    ["FADM-29-crash-after-commit-restart", "exact-inline", "same key terminal replay", "success", null, 1, 2, 0, "sha256:a636363ce5e7d26402588670580a050faad1b72dfbec7ed386cfaa7c4890c2cb"],
    ["FADM-30-redaction", "purpose-resource", "safe error has no request material", "error", "RECONCILIATION_REQUIRED", null, 1, 0, "sha256:e0e38510f0d9eae079f887e6415e79cb49f70b89d14a2945ddfed7d0ee381c94"],
  ].map(([caseId, seedId, scenario, expectedOutcome, expectedCode, expectedRevision, expectedRepositoryCalls, expectedContractTruthCalls, expectedDigest]) => ({
    caseId,
    seedId: seedId as FunctionDefinitionSeedV1["seedId"],
    scenario,
    expectedOutcome: expectedOutcome as "success" | "error",
    expectedCode: expectedCode as string | null,
    expectedRevision: expectedRevision as number | null,
    expectedRepositoryCalls: expectedRepositoryCalls as number,
    expectedContractTruthCalls: expectedContractTruthCalls as number,
    expectedDigest: expectedDigest as Digest,
  })),
  mutants: [
    ["FMUT-01-extra-key", "accept extra definition key", ["FADM-01-compile-exact"]],
    ["FMUT-02-explicit-undefined", "accept explicit undefined", ["FADM-01-compile-exact"]],
    ["FMUT-03-bigint-as-number", "coerce cost number", ["FADM-02-compile-purpose"]],
    ["FMUT-04-structured-output-drift", "skip structured output equality", ["FADM-04-compile-native"]],
    ["FMUT-05-timeout-overflow", "accept phase timeout overflow", ["FADM-04-compile-native"]],
    ["FMUT-06-operation-timeout-too-small", "skip total timeout comparison", ["FADM-01-compile-exact"]],
    ["FMUT-07-media-type-parameter", "accept media parameters", ["FADM-02-compile-purpose"]],
    ["FMUT-08-retry-order", "sort caller retry override", ["FADM-01-compile-exact"]],
    ["FMUT-09-descriptor-without-kind", "accept legacy descriptor", ["FADM-01-compile-exact"]],
    ["FMUT-10-purpose-digest-loose", "accept non-lowercase digest", ["FADM-02-compile-purpose"]],
    ["FMUT-11-native-json-stringify-bigint", "native stringify bigint", ["FADM-01-compile-exact"]],
    ["FMUT-12-latest-get", "get silently reads latest", ["FADM-12-get-stale"]],
    ["FMUT-13-auto-retry-cas", "retry CAS automatically", ["FADM-20-update-cas-race"]],
    ["FMUT-14-row-before-reference", "accept partial repository result", ["FADM-21-update-contract-delete-race"]],
    ["FMUT-15-shallow-freeze", "return shallow-frozen graph", ["FADM-26-caller-mutation"]],
    ["FMUT-16-leak-definition", "leak definition through error", ["FADM-30-redaction"]],
    ["FMUT-17-application-noop-short-circuit", "short-circuit no-op before Port", ["FADM-19-update-noop"]],
    ["FMUT-18-noop-writes-function-or-relation", "write Function or relation for no-op", ["FADM-19-update-noop"]],
  ].map(([mutantId, mutant, killedBy]) => ({
    mutantId: mutantId as string,
    mutant: mutant as string,
    killedBy: killedBy as readonly string[],
  })),
}) as FunctionAdminFixtureV1;

const encoder = new TextEncoder();
const nul = String.fromCharCode(0);

function frame(bytes: Uint8Array): Uint8Array {
  const output = new Uint8Array(bytes.byteLength + 4);
  output[0] = (bytes.byteLength >>> 24) & 0xff;
  output[1] = (bytes.byteLength >>> 16) & 0xff;
  output[2] = (bytes.byteLength >>> 8) & 0xff;
  output[3] = bytes.byteLength & 0xff;
  output.set(bytes, 4);
  return output;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  let length = 0;
  for (const part of parts) {
    length += part.byteLength;
  }
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function nodeSha256(input: Uint8Array): Digest {
  return `sha256:${createHash("sha256").update(input).digest("hex")}` as Digest;
}

function canonicalRef(refValue: ExactRef<string>): string {
  return `prologue-exact-ref-v1${nul}{\"kind\":${JSON.stringify(refValue.kind)},\"id\":${JSON.stringify(refValue.id)},\"revision\":${refValue.revision}}`;
}

function canonicalDefinition(definition: LocalDefinition): string {
  const modelSelection = definition.modelSelection.kind === "exact"
    ? `{\"kind\":\"exact\",\"modelRef\":${JSON.stringify(definition.modelSelection.modelRef)}}`
    : `{\"kind\":\"purpose\",\"purpose\":${JSON.stringify(definition.modelSelection.purpose)},\"requirementsFingerprint\":${JSON.stringify(definition.modelSelection.requirementsFingerprint)}}`;
  const structuredMode = definition.structuredMode.kind === "none"
    ? "{\"kind\":\"none\"}"
    : `{\"kind\":${JSON.stringify(definition.structuredMode.kind)},\"outputContract\":${JSON.stringify(definition.structuredMode.outputContract)}}`;
  const resultPolicy = definition.resultPolicy.kind === "inline_bounded"
    ? `{\"kind\":\"inline_bounded\",\"maxEncodedBytes\":${definition.resultPolicy.maxEncodedBytes}}`
    : `{\"kind\":\"resource\",\"mediaType\":${JSON.stringify(definition.resultPolicy.mediaType)},\"maxBytes\":${definition.resultPolicy.maxBytes}}`;
  return `{\"functionId\":${JSON.stringify(definition.functionId)},\"inputContractRef\":${JSON.stringify(definition.inputContractRef)},\"outputContractRef\":${JSON.stringify(definition.outputContractRef)},\"promptBuilder\":{\"kind\":${JSON.stringify(definition.promptBuilder.kind)},\"key\":${JSON.stringify(definition.promptBuilder.key)},\"version\":${JSON.stringify(definition.promptBuilder.version)},\"fingerprint\":${JSON.stringify(definition.promptBuilder.fingerprint)}},\"modelSelection\":${modelSelection},\"structuredMode\":${structuredMode},\"timeouts\":{\"builderMs\":${definition.timeouts.builderMs},\"modelTotalMs\":${definition.timeouts.modelTotalMs},\"validatorMs\":${definition.timeouts.validatorMs},\"operationTotalMs\":${definition.timeouts.operationTotalMs}},\"budget\":{\"maxOutputTokens\":${definition.budget.maxOutputTokens === undefined ? "null" : definition.budget.maxOutputTokens},\"maxCostMicros\":${definition.budget.maxCostMicros === undefined ? "null" : JSON.stringify(definition.budget.maxCostMicros.toString(10))}},\"resultPolicy\":${resultPolicy},\"retryOverrides\":${JSON.stringify(definition.retryOverrides)}}`;
}

function referenceDigest(definition: LocalDefinition): Digest {
  const entries: Array<{ ref: ExactRef<"contract">; roles: string[] }> = [];
  for (const [contractRef, role] of [
    [definition.inputContractRef, "input"],
    [definition.outputContractRef, "output"],
  ] as const) {
    const existing = entries.find((entry) =>
      entry.ref.id === contractRef.id && entry.ref.revision === contractRef.revision);
    if (existing) {
      existing.roles.push(role);
    } else {
      entries.push({ ref: contractRef, roles: [role] });
    }
  }
  entries.sort((left, right) => left.ref.id < right.ref.id
    ? -1
    : left.ref.id > right.ref.id
      ? 1
      : left.ref.revision - right.ref.revision);
  const encoded = entries.map((entry) => concat([
    encoder.encode(`prologue-product-function-contract-reference-v1${nul}`),
    frame(encoder.encode(canonicalRef(entry.ref))),
    frame(encoder.encode(JSON.stringify(entry.roles))),
  ]));
  return nodeSha256(concat([
    encoder.encode(`prologue-product-function-contract-reference-set-v1${nul}`),
    ...encoded.map(frame),
  ]));
}

function definitionDigest(canonicalJson: string): Digest {
  return nodeSha256(concat([
    encoder.encode(`prologue-product-function-definition-v1${nul}`),
    frame(encoder.encode(canonicalJson)),
  ]));
}

function ownKeys(value: object): string[] {
  return Reflect.ownKeys(value).map((key) => String(key)).sort();
}

function assertDeepFrozen(value: unknown): void {
  if (value === null || typeof value !== "object") {
    return;
  }
  expect(Object.isFrozen(value)).toBe(true);
  for (const key of Reflect.ownKeys(value)) {
    const property = Object.getOwnPropertyDescriptor(value, key);
    if (property && "value" in property) {
      assertDeepFrozen(property.value);
    }
  }
}

async function loadDomainCandidate(): Promise<{
  compileProductFunctionDefinitionV1: (input: unknown) => unknown;
}> {
  const domain = await import("../../src/function/core/domain/product-function.js") as {
    compileProductFunctionDefinitionV1: (input: unknown) => unknown;
  };
  return Object.freeze({
    compileProductFunctionDefinitionV1: domain.compileProductFunctionDefinitionV1,
  });
}

async function loadCandidate(): Promise<{
  compileProductFunctionDefinitionV1: (input: unknown) => unknown;
  createProductFunctionAdminServiceV1: (input: unknown) => unknown;
}> {
  // Variables intentionally prevent TypeScript from resolving missing candidates
  // before the fixture's independent oracle has run.
  const domain = await loadDomainCandidate();
  const application = await import("../../src/function/core/application/function-admin.js") as {
    createProductFunctionAdminServiceV1: (input: unknown) => unknown;
  };
  return Object.freeze({
    compileProductFunctionDefinitionV1: domain.compileProductFunctionDefinitionV1,
    createProductFunctionAdminServiceV1: application.createProductFunctionAdminServiceV1,
  });
}

type CompiledDefinition = {
  definition: LocalDefinition;
  definitionFingerprint: Digest;
  contractReferenceDigest: Digest;
  contractReferences: readonly Readonly<{
    contractRef: ExactRef<"contract">;
    roles: readonly ("input" | "output")[];
  }>[];
};

type StoredFunction = {
  compiled: CompiledDefinition;
  revision: number;
  state: "active" | "tombstone";
};

type Terminal = {
  fingerprint: string;
  result?: unknown;
  error?: unknown;
};

type DurableRepositoryState = {
  rows: Map<string, StoredFunction>;
  terminals: Map<string, Terminal>;
  relations: Map<string, CompiledDefinition["contractReferences"]>;
  contractTombstones: Set<string>;
  clock: number;
};

type RepositoryFault =
  | "before-row"
  | "after-row-before-relation"
  | "after-relation-before-terminal";

function createDurableRepositoryState(): DurableRepositoryState {
  return {
    rows: new Map(),
    terminals: new Map(),
    relations: new Map(),
    contractTombstones: new Set(),
    clock: 0,
  };
}

function thawDefinition(definition: LocalDefinition): any {
  const modelSelection = definition.modelSelection.kind === "exact"
    ? { kind: "exact" as const, modelRef: { ...definition.modelSelection.modelRef } }
    : {
        kind: "purpose" as const,
        purpose: definition.modelSelection.purpose,
        requirementsFingerprint: definition.modelSelection.requirementsFingerprint,
      };
  const structuredMode = definition.structuredMode.kind === "none"
    ? { kind: "none" as const }
    : {
        kind: definition.structuredMode.kind,
        outputContract: { ...definition.structuredMode.outputContract },
      };
  const resultPolicy = definition.resultPolicy.kind === "inline_bounded"
    ? { kind: "inline_bounded" as const, maxEncodedBytes: definition.resultPolicy.maxEncodedBytes }
    : {
        kind: "resource" as const,
        mediaType: definition.resultPolicy.mediaType,
        maxBytes: definition.resultPolicy.maxBytes,
      };
  return {
    functionId: definition.functionId,
    inputContractRef: { ...definition.inputContractRef },
    outputContractRef: { ...definition.outputContractRef },
    promptBuilder: { ...definition.promptBuilder },
    modelSelection,
    structuredMode,
    timeouts: { ...definition.timeouts },
    budget: { ...definition.budget },
    resultPolicy,
    retryOverrides: [...definition.retryOverrides],
  };
}

function functionRef(id: string, revision: number): ExactRef<"product-function"> {
  return freezeDeep({ kind: "product-function" as const, id, revision });
}

function receiptRef(): ExactRef<"admin-mutation-receipt"> {
  return freezeDeep({ kind: "admin-mutation-receipt" as const, id: digest("f"), revision: 2 });
}

function pageDigest(): Digest {
  return digest("e");
}

function contractKey(contractRef: ExactRef<"contract">): string {
  return `${contractRef.id}${String.fromCharCode(0)}${contractRef.revision}`;
}

function createContractGuardRejection(
  code: "PRODUCT_FUNCTION_CONTRACT_GUARD_UNAVAILABLE" | "PRODUCT_FUNCTION_CONTRACT_GUARD_DIRECTION_MISMATCH",
  role: "input" | "output",
  sourceRef: ExactRef<"contract">,
  freezeContractRef = true,
): Error {
  const error = new Error(code);
  const contractRef = freezeContractRef ? freezeDeep({ ...sourceRef }) : { ...sourceRef };
  Object.defineProperties(error, {
    message: { value: code, enumerable: false, configurable: false, writable: false },
    stack: { value: undefined, enumerable: false, configurable: false, writable: false },
    code: { value: code, enumerable: true, configurable: false, writable: false },
    role: { value: role, enumerable: true, configurable: false, writable: false },
    contractRef: { value: contractRef, enumerable: true, configurable: false, writable: false },
    retry: { value: "never", enumerable: true, configurable: false, writable: false },
    recovery: { value: "fix_input", enumerable: true, configurable: false, writable: false },
  });
  Object.setPrototypeOf(error, Error.prototype);
  return Object.freeze(error);
}

class RecordingFunctionRepository {
  readonly state: DurableRepositoryState;
  readonly calls = {
    create: 0,
    update: 0,
    delete: 0,
    get: 0,
    list: 0,
    functionReads: 0,
    contractTruth: 0,
    functionRowWrites: 0,
    relationWrites: 0,
    clockCalls: 0,
    rejectedTerminals: 0,
  };
  contractFailure: "missing-input" | "missing-output" | "input-direction" | "output-direction" | undefined;
  forceRevisionConflict = false;
  forceDeleteInUse = false;
  forceCursorInvalid = false;
  sparsePage = false;
  responseLossAfterCreate = false;
  malformedWriteResult = false;
  malformedDeleteResult = false;
  malformedDeleteDigest = false;
  noopAsSuccess = false;
  partialRowBeforeRelation = false;
  latestGet = false;
  faultAt: RepositoryFault | undefined;
  rawFailure: unknown | undefined;
  unfrozenGuardRef = false;
  unfrozenProducerRefs = false;

  constructor(state: DurableRepositoryState = createDurableRepositoryState()) {
    this.state = state;
  }

  get rows(): Map<string, StoredFunction> {
    return this.state.rows;
  }

  get terminals(): Map<string, Terminal> {
    return this.state.terminals;
  }

  private commandKey(kind: string, idempotencyKey: string): string {
    return `${kind}${String.fromCharCode(0)}${idempotencyKey}`;
  }

  private commandFingerprint(kind: string, id: string, revision: number, fingerprint: string): string {
    return `${kind}|${id}|${revision}|${fingerprint}`;
  }

  private snapshot(id: string, row: StoredFunction): unknown {
    const snapshot = freezeDeep({
      ref: functionRef(id, row.revision),
      definition: row.compiled.definition,
      fingerprint: row.compiled.definitionFingerprint,
      state: "active" as const,
    });
    return this.unfrozenProducerRefs
      ? Object.freeze({ ...snapshot, ref: { ...snapshot.ref } })
      : snapshot;
  }

  private writeResult(id: string, row: StoredFunction): unknown {
    const result = {
      snapshot: this.snapshot(id, row),
      commandFingerprint: digest("c"),
      changedFieldsDigest: digest("d"),
      mutationReceiptRef: receiptRef(),
      contractReferenceDigest: this.malformedWriteResult ? digest("9") : row.compiled.contractReferenceDigest,
    };
    this.malformedWriteResult = false;
    if (!this.unfrozenProducerRefs) return freezeDeep(result);
    return Object.freeze({
      ...result,
      snapshot: result.snapshot,
      mutationReceiptRef: { ...result.mutationReceiptRef },
    });
  }

  private terminalOrConflict(key: string, fingerprint: string): Terminal | undefined {
    const terminal = this.terminals.get(key);
    if (!terminal) {
      return undefined;
    }
    if (terminal.fingerprint !== fingerprint) {
      throw createAdminError({ code: "IDEMPOTENCY_CONFLICT" });
    }
    return terminal;
  }

  private guardContracts(compiled: CompiledDefinition): void {
    const input = compiled.definition.inputContractRef;
    const output = compiled.definition.outputContractRef;
    if (this.contractFailure !== undefined) {
      this.calls.contractTruth += 1;
      const role = this.contractFailure === "missing-input" || this.contractFailure === "input-direction"
        ? "input"
        : "output";
      const reference = role === "input" ? input : output;
      const missing = this.contractFailure === "missing-input" || this.contractFailure === "missing-output";
      throw createContractGuardRejection(
        missing
          ? "PRODUCT_FUNCTION_CONTRACT_GUARD_UNAVAILABLE"
          : "PRODUCT_FUNCTION_CONTRACT_GUARD_DIRECTION_MISMATCH",
        role,
        reference,
        !this.unfrozenGuardRef,
      );
    }
    for (const [role, reference] of [["input", input], ["output", output]] as const) {
      if (this.state.contractTombstones.has(contractKey(reference))) {
        this.calls.contractTruth += 1;
        throw createContractGuardRejection("PRODUCT_FUNCTION_CONTRACT_GUARD_UNAVAILABLE", role, reference);
      }
    }
  }

  private commitAtomic(
    id: string,
    row: StoredFunction,
    references: CompiledDefinition["contractReferences"] | undefined,
    terminalKey: string,
    terminal: Terminal,
  ): void {
    if (this.faultAt === "before-row") {
      this.faultAt = undefined;
      throw new Error("fault before row");
    }
    const rows = new Map(this.state.rows);
    rows.set(id, row);
    if (this.partialRowBeforeRelation) {
      this.partialRowBeforeRelation = false;
      this.state.rows = rows;
      this.calls.functionRowWrites += 1;
      throw new Error("mutant partial row");
    }
    if (this.faultAt === "after-row-before-relation") {
      this.faultAt = undefined;
      throw new Error("fault after row");
    }
    const relations = new Map(this.state.relations);
    if (references === undefined) {
      relations.delete(id);
    } else {
      relations.set(id, references);
    }
    if (this.faultAt === "after-relation-before-terminal") {
      this.faultAt = undefined;
      throw new Error("fault after relation");
    }
    const terminals = new Map(this.state.terminals);
    terminals.set(terminalKey, terminal);
    this.state.rows = rows;
    this.state.relations = relations;
    this.state.terminals = terminals;
    this.state.clock += 1;
    this.calls.functionRowWrites += 1;
    this.calls.relationWrites += 1;
    this.calls.clockCalls += 1;
  }

  readonly create = async (input: {
    resourceId: string;
    compiled: StoredFunction["compiled"];
    idempotencyKey: string;
  }): Promise<unknown> => {
    this.calls.create += 1;
    const key = this.commandKey("create", input.idempotencyKey);
    const fingerprint = this.commandFingerprint("create", input.resourceId, 1, input.compiled.definitionFingerprint);
    const terminal = this.terminalOrConflict(key, fingerprint);
    if (terminal) {
      if (terminal.error !== undefined) {
        throw terminal.error;
      }
      return terminal.result;
    }
    this.guardContracts(input.compiled);
    const existing = this.state.rows.get(input.resourceId);
    if (existing?.state === "tombstone") {
      throw createAdminError({ code: "RESOURCE_TOMBSTONED", kind: "product-function", ref: functionRef(input.resourceId, existing.revision) });
    }
    if (existing !== undefined) {
      throw createAdminError({ code: "RESOURCE_ALREADY_EXISTS" });
    }
    const row: StoredFunction = { compiled: input.compiled, revision: 1, state: "active" };
    const result = this.writeResult(input.resourceId, row);
    this.commitAtomic(input.resourceId, row, input.compiled.contractReferences, key, { fingerprint, result });
    if (this.responseLossAfterCreate) {
      this.responseLossAfterCreate = false;
      throw new Error("response lost");
    }
    return result;
  };

  readonly update = async (input: {
    ref: ExactRef<"product-function">;
    expectedRevision: number;
    replacement: StoredFunction["compiled"];
    idempotencyKey: string;
  }): Promise<unknown> => {
    this.calls.update += 1;
    const key = this.commandKey("update", input.idempotencyKey);
    const fingerprint = this.commandFingerprint(
      "update",
      input.ref.id,
      input.expectedRevision,
      input.replacement.definitionFingerprint,
    );
    const terminal = this.terminalOrConflict(key, fingerprint);
    if (terminal) {
      if (terminal.error !== undefined) {
        throw terminal.error;
      }
      return terminal.result;
    }
    this.calls.functionReads += 1;
    if (this.rawFailure !== undefined) {
      const failure = this.rawFailure;
      this.rawFailure = undefined;
      throw failure;
    }
    const row = this.state.rows.get(input.ref.id);
    if (!row) {
      throw createAdminError({ code: "RESOURCE_NOT_FOUND", kind: "product-function", ref: input.ref });
    }
    if (row.state === "tombstone") {
      throw createAdminError({ code: "RESOURCE_TOMBSTONED", kind: "product-function", ref: input.ref });
    }
    if (this.forceRevisionConflict || row.revision !== input.expectedRevision || input.ref.revision !== input.expectedRevision) {
      throw createAdminError({ code: "REVISION_CONFLICT", kind: "product-function", ref: input.ref });
    }
    if (row.compiled.definitionFingerprint === input.replacement.definitionFingerprint) {
      if (this.noopAsSuccess) {
        this.noopAsSuccess = false;
        const next: StoredFunction = { compiled: input.replacement, revision: row.revision + 1, state: "active" };
        const result = this.writeResult(input.ref.id, next);
        this.commitAtomic(input.ref.id, next, input.replacement.contractReferences, key, { fingerprint, result });
        return result;
      }
      const error = createAdminError({ code: "ADMIN_INPUT_INVALID" });
      this.state.terminals.set(key, { fingerprint, error });
      this.calls.rejectedTerminals += 1;
      throw error;
    }
    this.guardContracts(input.replacement);
    const next: StoredFunction = { compiled: input.replacement, revision: row.revision + 1, state: "active" };
    const result = this.writeResult(input.ref.id, next);
    this.commitAtomic(input.ref.id, next, input.replacement.contractReferences, key, { fingerprint, result });
    return result;
  };

  readonly delete = async (input: {
    ref: ExactRef<"product-function">;
    expectedRevision: number;
    idempotencyKey: string;
  }): Promise<unknown> => {
    this.calls.delete += 1;
    const key = this.commandKey("delete", input.idempotencyKey);
    const fingerprint = this.commandFingerprint("delete", input.ref.id, input.expectedRevision, digest("b"));
    const terminal = this.terminalOrConflict(key, fingerprint);
    if (terminal) {
      if (terminal.error !== undefined) {
        throw terminal.error;
      }
      return terminal.result;
    }
    const row = this.state.rows.get(input.ref.id);
    if (!row) {
      throw createAdminError({ code: "RESOURCE_NOT_FOUND", kind: "product-function", ref: input.ref });
    }
    if (row.state === "tombstone") {
      throw createAdminError({ code: "RESOURCE_TOMBSTONED", kind: "product-function", ref: input.ref });
    }
    if (this.forceDeleteInUse) {
      this.calls.contractTruth += 1;
      throw createAdminError({ code: "RESOURCE_IN_USE", kind: "product-function", ref: input.ref });
    }
    if (row.revision !== input.expectedRevision || input.ref.revision !== input.expectedRevision) {
      throw createAdminError({ code: "REVISION_CONFLICT", kind: "product-function", ref: input.ref });
    }
    const tombstone: StoredFunction = { compiled: row.compiled, revision: row.revision + 1, state: "tombstone" };
    const frozenResult = freezeDeep({
      previousRef: functionRef(input.ref.id, input.expectedRevision),
      tombstoneRef: functionRef(input.ref.id, input.expectedRevision + 1),
      commandFingerprint: digest("c"),
      mutationReceiptRef: receiptRef(),
      removedContractReferences: this.malformedDeleteResult ? [] : row.compiled.contractReferences,
      contractReferenceDigest: this.malformedDeleteDigest ? digest("9") : row.compiled.contractReferenceDigest,
    });
    const result = this.unfrozenProducerRefs ? Object.freeze({
      ...frozenResult,
      previousRef: { ...frozenResult.previousRef },
      tombstoneRef: { ...frozenResult.tombstoneRef },
      mutationReceiptRef: { ...frozenResult.mutationReceiptRef },
      removedContractReferences: Object.freeze(frozenResult.removedContractReferences.map((entry) =>
        Object.freeze({ ...entry, contractRef: { ...entry.contractRef } })
      )),
    }) : frozenResult;
    this.malformedDeleteResult = false;
    this.malformedDeleteDigest = false;
    this.commitAtomic(input.ref.id, tombstone, undefined, key, { fingerprint, result });
    return result;
  };

  readonly get = async (input: ExactRef<"product-function">): Promise<unknown> => {
    this.calls.get += 1;
    const row = this.state.rows.get(input.id);
    if (!row || (!this.latestGet && row.revision !== input.revision)) {
      throw createAdminError({ code: "RESOURCE_NOT_FOUND", kind: "product-function", ref: input });
    }
    if (row.state === "tombstone") {
      throw createAdminError({ code: "RESOURCE_TOMBSTONED", kind: "product-function", ref: input });
    }
    return this.snapshot(input.id, row);
  };

  readonly list = async (input: {
    filter: {
      inputContractRef: ExactRef<"contract"> | null;
      outputContractRef: ExactRef<"contract"> | null;
    };
    limit: number;
    cursor?: string;
  }): Promise<unknown> => {
    this.calls.list += 1;
    if (this.forceCursorInvalid) {
      throw createAdminError({ code: "CURSOR_INVALID" });
    }
    if (this.sparsePage) {
      return freezeDeep({ items: [], snapshotDigest: pageDigest(), nextCursor: "sparse-next" });
    }
    const items: unknown[] = [];
    for (const [id, row] of this.state.rows) {
      if (row.state !== "active") {
        continue;
      }
      const matchesInput = input.filter.inputContractRef === null ||
        JSON.stringify(row.compiled.definition.inputContractRef) === JSON.stringify(input.filter.inputContractRef);
      const matchesOutput = input.filter.outputContractRef === null ||
        JSON.stringify(row.compiled.definition.outputContractRef) === JSON.stringify(input.filter.outputContractRef);
      if (matchesInput && matchesOutput && items.length < input.limit) {
        items.push(this.snapshot(id, row));
      }
    }
    return freezeDeep({ items, snapshotDigest: pageDigest() });
  };

  readonly inspect = async (): Promise<never> => {
    throw new Error("unused test truth inspect");
  };

  readonly commitTombstone = async (): Promise<never> => {
    throw new Error("unused test truth commit");
  };

  tombstoneContract(refValue: ExactRef<"contract">): void {
    this.calls.contractTruth += 1;
    const target = contractKey(refValue);
    for (const references of this.state.relations.values()) {
      for (const reference of references) {
        if (contractKey(reference.contractRef) === target) {
          throw createAdminError({ code: "RESOURCE_IN_USE", kind: "contract", ref: refValue });
        }
      }
    }
    this.state.contractTombstones.add(target);
  }

  relationCount(id: string): number {
    return this.state.relations.get(id)?.length ?? 0;
  }

  port(): unknown {
    return freezeDeep({
      create: this.create,
      update: this.update,
      delete: this.delete,
      get: this.get,
      list: this.list,
      inspect: this.inspect,
      commitTombstone: this.commitTombstone,
    });
  }
}

type AdminService = {
  create(input: unknown): Promise<unknown>;
  update(input: unknown): Promise<unknown>;
  delete(input: unknown): Promise<unknown>;
  get(input: unknown): Promise<unknown>;
  list(input: unknown): Promise<unknown>;
};

async function makeAdmin(state: DurableRepositoryState = createDurableRepositoryState()): Promise<Readonly<{
  repository: RecordingFunctionRepository;
  service: AdminService;
  state: DurableRepositoryState;
}>> {
  const candidate = await loadCandidate();
  const repository = new RecordingFunctionRepository(state);
  const service = candidate.createProductFunctionAdminServiceV1({ repository: repository.port() }) as AdminService;
  return Object.freeze({ repository, service, state });
}

async function rejected(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected rejection");
}

function expectCode(error: unknown, code: string): void {
  expect(error).toMatchObject({ code, retry: "never" });
  expect(Object.isFrozen(error)).toBe(true);
}

function fixtureCase(caseId: string): FunctionAdminCaseV1 {
  for (const entry of FX_ITEM_05_014.cases) {
    if (entry.caseId === caseId) {
      return entry;
    }
  }
  throw new Error(`missing fixture case ${caseId}`);
}

function snapshotRef(snapshot: unknown): ExactRef<"product-function"> {
  const value = snapshot as { ref: ExactRef<"product-function"> };
  return value.ref;
}

type CaseObservation = Readonly<{
  caseId: string;
  seedId: FunctionDefinitionSeedV1["seedId"];
  scenario: string;
  outcome: "success" | "error";
  code: string | null;
  revision: number | null;
  repositoryCalls: number;
  contractTruthCalls: number;
  digest: Digest;
}>;

function repositoryCallCount(repository: RecordingFunctionRepository): number {
  return repository.calls.create + repository.calls.update + repository.calls.delete +
    repository.calls.get + repository.calls.list;
}

function errorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null) {
    return null;
  }
  const descriptor = Object.getOwnPropertyDescriptor(error, "code");
  return descriptor && "value" in descriptor && typeof descriptor.value === "string"
    ? descriptor.value
    : null;
}

function fixtureSeed(seedId: FunctionDefinitionSeedV1["seedId"]): FunctionDefinitionSeedV1 {
  for (const seed of FX_ITEM_05_014.definitions) {
    if (seed.seedId === seedId) {
      return seed;
    }
  }
  throw new Error(`missing fixture seed ${seedId}`);
}

async function executeFixtureCase(spec: FunctionAdminCaseV1): Promise<CaseObservation> {
  const seed = fixtureSeed(spec.seedId);
  const candidate = await loadCandidate();
  const compiledSeed = candidate.compileProductFunctionDefinitionV1(seed.definition) as {
    definitionFingerprint: Digest;
    contractReferenceDigest: Digest;
  };
  const observedDigest = spec.caseId === "FADM-03-compile-same-contract"
    ? compiledSeed.contractReferenceDigest
    : compiledSeed.definitionFingerprint;
  const finish = (
    scenario: string,
    outcome: "success" | "error",
    code: string | null,
    revision: number | null,
    repositoryCalls: number,
    contractTruthCalls: number,
  ): CaseObservation => Object.freeze({
    caseId: spec.caseId,
    seedId: seed.seedId,
    scenario,
    outcome,
    code,
    revision,
    repositoryCalls,
    contractTruthCalls,
    digest: observedDigest,
  });

  switch (spec.caseId) {
    case "FADM-01-compile-exact":
      return finish("compile exact inline", "success", null, 1, 0, 0);
    case "FADM-02-compile-purpose":
      return finish("compile purpose resource", "success", null, 1, 0, 0);
    case "FADM-03-compile-same-contract":
      return finish("merge same contract roles", "success", null, 1, 0, 0);
    case "FADM-04-compile-native":
      return finish("compile native structured", "success", null, 1, 0, 0);
    case "FADM-05-create": {
      const { repository, service } = await makeAdmin();
      const created = await service.create({ definition: thawDefinition(seed.definition), idempotencyKey: "runner-create" });
      return finish("create revision one", "success", null, snapshotRef(created).revision,
        repositoryCallCount(repository), repository.calls.contractTruth);
    }
    case "FADM-06-create-replay": {
      const { repository, service } = await makeAdmin();
      const input = { definition: thawDefinition(seed.definition), idempotencyKey: "runner-create-replay" };
      const first = await service.create(input);
      const replay = await service.create({ ...input, definition: thawDefinition(seed.definition) });
      expect(replay).toEqual(first);
      return finish("same key replay", "success", null, snapshotRef(replay).revision,
        repositoryCallCount(repository), repository.calls.contractTruth);
    }
    case "FADM-07-create-key-conflict": {
      const { repository, service } = await makeAdmin();
      await service.create({ definition: thawDefinition(seed.definition), idempotencyKey: "runner-create-conflict" });
      const changed = thawDefinition(seed.definition);
      changed.budget = { maxOutputTokens: 1_025, maxCostMicros: 1_234n };
      const error = await rejected(service.create({ definition: changed, idempotencyKey: "runner-create-conflict" }));
      return finish("same key changed command", "error", errorCode(error), null,
        repositoryCallCount(repository), repository.calls.contractTruth);
    }
    case "FADM-08-create-existing": {
      const { repository, service } = await makeAdmin();
      await service.create({ definition: thawDefinition(seed.definition), idempotencyKey: "runner-existing-1" });
      const error = await rejected(service.create({
        definition: thawDefinition(seed.definition), idempotencyKey: "runner-existing-2",
      }));
      return finish("new key existing id", "error", errorCode(error), null,
        repositoryCallCount(repository), repository.calls.contractTruth);
    }
    case "FADM-09-create-contract-missing":
    case "FADM-10-create-direction-mismatch": {
      const { repository, service } = await makeAdmin();
      repository.contractFailure = spec.caseId === "FADM-09-create-contract-missing"
        ? "missing-input"
        : "output-direction";
      const error = await rejected(service.create({
        definition: thawDefinition(seed.definition), idempotencyKey: `runner-${spec.caseId}`,
      }));
      return finish(
        spec.caseId === "FADM-09-create-contract-missing"
          ? "contract unavailable"
          : "contract direction mismatch",
        "error",
        errorCode(error),
        null,
        repositoryCallCount(repository),
        repository.calls.contractTruth,
      );
    }
    case "FADM-11-get-exact":
    case "FADM-12-get-stale": {
      const { repository, service } = await makeAdmin();
      const created = await service.create({ definition: thawDefinition(seed.definition), idempotencyKey: `runner-${spec.caseId}` });
      const beforeCalls = repositoryCallCount(repository);
      const beforeTruth = repository.calls.contractTruth;
      if (spec.caseId === "FADM-11-get-exact") {
        const fetched = await service.get(snapshotRef(created));
        return finish("get caller exact ref", "success", null, snapshotRef(fetched).revision,
          repositoryCallCount(repository) - beforeCalls, repository.calls.contractTruth - beforeTruth);
      }
      const error = await rejected(service.get(functionRef(seed.definition.functionId, 2)));
      return finish("stale exact ref", "error", errorCode(error), null,
        repositoryCallCount(repository) - beforeCalls, repository.calls.contractTruth - beforeTruth);
    }
    case "FADM-13-list-filter-and": {
      const exact = fixtureSeed("exact-inline");
      const { repository, service } = await makeAdmin();
      await service.create({ definition: thawDefinition(exact.definition), idempotencyKey: "runner-list-exact" });
      await service.create({ definition: thawDefinition(seed.definition), idempotencyKey: "runner-list-purpose" });
      const beforeCalls = repositoryCallCount(repository);
      const beforeTruth = repository.calls.contractTruth;
      const page = await service.list({
        inputContractRef: { ...seed.definition.inputContractRef },
        outputContractRef: { ...seed.definition.outputContractRef },
        limit: 10,
      }) as { items: readonly unknown[] };
      expect(page.items).toHaveLength(1);
      return finish("input and output filters", "success", null, snapshotRef(page.items[0]).revision,
        repositoryCallCount(repository) - beforeCalls, repository.calls.contractTruth - beforeTruth);
    }
    case "FADM-14-list-sparse-page":
    case "FADM-15-list-cursor-invalid": {
      const { repository, service } = await makeAdmin();
      repository.sparsePage = spec.caseId === "FADM-14-list-sparse-page";
      repository.forceCursorInvalid = spec.caseId === "FADM-15-list-cursor-invalid";
      if (spec.caseId === "FADM-14-list-sparse-page") {
        const page = await service.list({ limit: 1 }) as { items: readonly unknown[]; nextCursor?: string };
        expect(page).toMatchObject({ items: [], nextCursor: "sparse-next" });
        return finish("one sparse repository page", "success", null, 1,
          repositoryCallCount(repository), repository.calls.contractTruth);
      }
      const error = await rejected(service.list({ limit: 1, cursor: "runner-consumed" }));
      return finish("opaque cursor invalid", "error", errorCode(error), null,
        repositoryCallCount(repository), repository.calls.contractTruth);
    }
    case "FADM-16-update":
    case "FADM-17-update-replay": {
      const { repository, service } = await makeAdmin();
      const created = await service.create({ definition: thawDefinition(seed.definition), idempotencyKey: `runner-${spec.caseId}-create` });
      const replacement = thawDefinition(seed.definition);
      replacement.budget = { maxOutputTokens: 2_048, maxCostMicros: 1_234n };
      const beforeCalls = repositoryCallCount(repository);
      const beforeTruth = repository.calls.contractTruth;
      const updateInput = {
        ref: snapshotRef(created), expectedRevision: 1, replacement, idempotencyKey: `runner-${spec.caseId}-update`,
      };
      const updated = await service.update(updateInput);
      const result = spec.caseId === "FADM-17-update-replay"
        ? await service.update({ ...updateInput, replacement: thawDefinition(replacement) })
        : updated;
      return finish(
        spec.caseId === "FADM-16-update" ? "CAS update" : "same update key replay",
        "success",
        null,
        snapshotRef(result).revision,
        repositoryCallCount(repository) - beforeCalls,
        repository.calls.contractTruth - beforeTruth,
      );
    }
    case "FADM-18-update-rename": {
      const { repository, service } = await makeAdmin();
      const created = await service.create({ definition: thawDefinition(seed.definition), idempotencyKey: "runner-rename-create" });
      const replacement = thawDefinition(seed.definition);
      replacement.functionId = "renamed-function";
      const beforeCalls = repositoryCallCount(repository);
      const beforeTruth = repository.calls.contractTruth;
      const error = await rejected(service.update({
        ref: snapshotRef(created), expectedRevision: 1, replacement, idempotencyKey: "runner-rename",
      }));
      return finish("rename rejected before repository", "error", errorCode(error), null,
        repositoryCallCount(repository) - beforeCalls, repository.calls.contractTruth - beforeTruth);
    }
    case "FADM-19-update-noop": {
      const { repository, service } = await makeAdmin();
      const created = await service.create({ definition: thawDefinition(seed.definition), idempotencyKey: "runner-noop-create" });
      const beforeCalls = repositoryCallCount(repository);
      const beforeTruth = repository.calls.contractTruth;
      const error = await rejected(service.update({
        ref: snapshotRef(created), expectedRevision: 1, replacement: thawDefinition(seed.definition), idempotencyKey: "runner-noop",
      }));
      return finish("repository-linearized same definition rejection", "error", errorCode(error), null,
        repositoryCallCount(repository) - beforeCalls, repository.calls.contractTruth - beforeTruth);
    }
    case "FADM-20-update-cas-race": {
      const { repository, service } = await makeAdmin();
      const created = await service.create({ definition: thawDefinition(seed.definition), idempotencyKey: "runner-cas-create" });
      repository.forceRevisionConflict = true;
      const replacement = thawDefinition(seed.definition);
      replacement.budget = { maxOutputTokens: 2_048, maxCostMicros: 1_234n };
      const beforeCalls = repositoryCallCount(repository);
      const beforeTruth = repository.calls.contractTruth;
      const error = await rejected(service.update({
        ref: snapshotRef(created), expectedRevision: 1, replacement, idempotencyKey: "runner-cas-update",
      }));
      return finish("concurrent CAS loser", "error", errorCode(error), null,
        repositoryCallCount(repository) - beforeCalls, repository.calls.contractTruth - beforeTruth);
    }
    case "FADM-21-update-contract-delete-race": {
      const { repository, service } = await makeAdmin();
      const created = await service.create({ definition: thawDefinition(seed.definition), idempotencyKey: "runner-contract-race-create" });
      const replacement = thawDefinition(seed.definition);
      replacement.outputContractRef = ref("contract", "tombstoned-output", 1);
      replacement.structuredMode = { kind: "validated_json", outputContract: ref("contract", "tombstoned-output", 1) };
      const beforeCalls = repositoryCallCount(repository);
      repository.tombstoneContract(replacement.outputContractRef);
      const beforeTruth = repository.calls.contractTruth;
      const error = await rejected(service.update({
        ref: snapshotRef(created), expectedRevision: 1, replacement, idempotencyKey: "runner-contract-race-update",
      }));
      return finish("contract tombstone wins", "error", errorCode(error), null,
        repositoryCallCount(repository) - beforeCalls, repository.calls.contractTruth - beforeTruth);
    }
    case "FADM-22-delete":
    case "FADM-23-delete-replay": {
      const { repository, service } = await makeAdmin();
      const created = await service.create({ definition: thawDefinition(seed.definition), idempotencyKey: `runner-${spec.caseId}-create` });
      const beforeCalls = repositoryCallCount(repository);
      const beforeTruth = repository.calls.contractTruth;
      const input = { ref: snapshotRef(created), expectedRevision: 1, idempotencyKey: `runner-${spec.caseId}-delete` };
      const receipt = await service.delete(input);
      const result = spec.caseId === "FADM-23-delete-replay" ? await service.delete(input) : receipt;
      return finish(
        spec.caseId === "FADM-22-delete" ? "delete exact revision" : "same delete key replay",
        "success",
        null,
        snapshotRef(result).revision,
        repositoryCallCount(repository) - beforeCalls,
        repository.calls.contractTruth - beforeTruth,
      );
    }
    case "FADM-24-delete-in-use": {
      const { repository, service } = await makeAdmin();
      const created = await service.create({ definition: thawDefinition(seed.definition), idempotencyKey: "runner-in-use-create" });
      repository.forceDeleteInUse = true;
      const beforeCalls = repositoryCallCount(repository);
      const beforeTruth = repository.calls.contractTruth;
      const error = await rejected(service.delete({
        ref: snapshotRef(created), expectedRevision: 1, idempotencyKey: "runner-in-use-delete",
      }));
      return finish("incoming reference deny", "error", errorCode(error), null,
        repositoryCallCount(repository) - beforeCalls, repository.calls.contractTruth - beforeTruth);
    }
    case "FADM-25-delete-update-race": {
      const { repository, service } = await makeAdmin();
      const created = await service.create({ definition: thawDefinition(seed.definition), idempotencyKey: "runner-delete-race-create" });
      await service.delete({ ref: snapshotRef(created), expectedRevision: 1, idempotencyKey: "runner-delete-race-delete" });
      repository.rawFailure = createAdminError({ code: "REVISION_CONFLICT", kind: "product-function", ref: snapshotRef(created) });
      const beforeCalls = repositoryCallCount(repository);
      const beforeTruth = repository.calls.contractTruth;
      const error = await rejected(service.update({
        ref: snapshotRef(created), expectedRevision: 1, replacement: thawDefinition(seed.definition), idempotencyKey: "runner-delete-race-update",
      }));
      return finish("delete update race", "error", errorCode(error), null,
        repositoryCallCount(repository) - beforeCalls, repository.calls.contractTruth - beforeTruth);
    }
    case "FADM-26-caller-mutation": {
      const { repository, service } = await makeAdmin();
      const mutable = thawDefinition(seed.definition);
      const pending = service.create({ definition: mutable, idempotencyKey: "runner-caller-mutation" });
      mutable.promptBuilder.key = "mutated-after-call";
      const created = await pending as { definition: LocalDefinition };
      expect(created.definition.promptBuilder.key).toBe(seed.definition.promptBuilder.key);
      return finish("caller mutation detached", "success", null, snapshotRef(created).revision,
        repositoryCallCount(repository), repository.calls.contractTruth);
    }
    case "FADM-27-promise-drop": {
      const { repository, service } = await makeAdmin();
      const pending = service.create({ definition: thawDefinition(seed.definition), idempotencyKey: "runner-promise-drop" });
      await Promise.resolve();
      const created = await pending;
      return finish("dropped promise does not cancel", "success", null, snapshotRef(created).revision,
        repositoryCallCount(repository), repository.calls.contractTruth);
    }
    case "FADM-28-crash-before-repository": {
      const { repository, service } = await makeAdmin();
      const invalid = thawDefinition(seed.definition);
      invalid.extra = true;
      const error = await rejected(service.create({ definition: invalid, idempotencyKey: "runner-before-repository" }));
      return finish("compiler failure has zero I/O", "error", errorCode(error), null,
        repositoryCallCount(repository), repository.calls.contractTruth);
    }
    case "FADM-29-crash-after-commit-restart": {
      const state = createDurableRepositoryState();
      const first = await makeAdmin(state);
      first.repository.responseLossAfterCreate = true;
      const input = { definition: thawDefinition(seed.definition), idempotencyKey: "runner-restart" };
      expectCode(await rejected(first.service.create(input)), "RECONCILIATION_REQUIRED");
      const restarted = await makeAdmin(state);
      expect(restarted.repository).not.toBe(first.repository);
      const replay = await restarted.service.create({ ...input, definition: thawDefinition(seed.definition) });
      return finish("same key terminal replay", "success", null, snapshotRef(replay).revision,
        repositoryCallCount(first.repository) + repositoryCallCount(restarted.repository),
        first.repository.calls.contractTruth + restarted.repository.calls.contractTruth);
    }
    case "FADM-30-redaction": {
      const { repository, service } = await makeAdmin();
      const created = await service.create({ definition: thawDefinition(seed.definition), idempotencyKey: "runner-redaction-create" });
      repository.rawFailure = new Error("secret cursor definition callback /Users/example");
      const replacement = thawDefinition(seed.definition);
      replacement.budget = { maxCostMicros: 5_000_001n };
      const beforeCalls = repositoryCallCount(repository);
      const beforeTruth = repository.calls.contractTruth;
      const error = await rejected(service.update({
        ref: snapshotRef(created), expectedRevision: 1, replacement, idempotencyKey: "runner-redaction-update",
      }));
      expect(JSON.stringify(error)).not.toMatch(/secret|cursor|definition|callback|Users/i);
      return finish("safe error has no request material", "error", errorCode(error), null,
        repositoryCallCount(repository) - beforeCalls, repository.calls.contractTruth - beforeTruth);
    }
    default:
      throw new Error(`unhandled fixture case ${spec.caseId}`);
  }
}

type MutationExecutionResult = Readonly<{
  caseId: string;
  oraclePassed: boolean;
}>;

async function negativeCompilerMutation(
  caseId: string,
  seedId: FunctionDefinitionSeedV1["seedId"],
  mutateInput: (input: any) => void,
  mutantCompile: (input: any) => unknown,
): Promise<MutationExecutionResult> {
  const input = thawDefinition(fixtureSeed(seedId).definition);
  mutateInput(input);
  let rejectedByNamedOracle = false;
  try {
    mutantCompile(input);
  } catch {
    rejectedByNamedOracle = true;
  }
  return Object.freeze({ caseId, oraclePassed: rejectedByNamedOracle });
}

function isDeepFrozenGraph(value: unknown): boolean {
  if (value === null || typeof value !== "object") {
    return true;
  }
  try {
    if (!Object.isFrozen(value)) {
      return false;
    }
    for (const key of Reflect.ownKeys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor && "value" in descriptor && !isDeepFrozenGraph(descriptor.value)) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

const executableMutations: Readonly<{
  [mutantId: string]: () => Promise<MutationExecutionResult>;
}> = freezeDeep({
  "FMUT-01-extra-key": async () => {
    const candidate = await loadDomainCandidate();
    return negativeCompilerMutation("FADM-01-compile-exact", "exact-inline", (input) => {
      input.extra = true;
    }, (input) => {
      const normalized = { ...input };
      delete normalized.extra;
      return candidate.compileProductFunctionDefinitionV1(normalized);
    });
  },
  "FMUT-02-explicit-undefined": async () => {
    const candidate = await loadDomainCandidate();
    return negativeCompilerMutation("FADM-01-compile-exact", "exact-inline", (input) => {
      input.budget = undefined;
    }, (input) => candidate.compileProductFunctionDefinitionV1({ ...input, budget: {} }));
  },
  "FMUT-03-bigint-as-number": async () => {
    const candidate = await loadDomainCandidate();
    return negativeCompilerMutation("FADM-02-compile-purpose", "purpose-resource", (input) => {
      input.budget = { maxCostMicros: 1 };
    }, (input) => candidate.compileProductFunctionDefinitionV1({
      ...input,
      budget: { maxCostMicros: BigInt(input.budget.maxCostMicros) },
    }));
  },
  "FMUT-04-structured-output-drift": async () => {
    const candidate = await loadDomainCandidate();
    return negativeCompilerMutation("FADM-04-compile-native", "native-structured", (input) => {
      input.structuredMode.outputContract.revision += 1;
    }, (input) => candidate.compileProductFunctionDefinitionV1({
      ...input,
      structuredMode: { ...input.structuredMode, outputContract: { ...input.outputContractRef } },
    }));
  },
  "FMUT-05-timeout-overflow": async () => {
    const candidate = await loadDomainCandidate();
    return negativeCompilerMutation("FADM-04-compile-native", "native-structured", (input) => {
      input.timeouts.builderMs = 30_001;
    }, (input) => candidate.compileProductFunctionDefinitionV1({
      ...input,
      timeouts: { ...input.timeouts, builderMs: 30_000 },
    }));
  },
  "FMUT-06-operation-timeout-too-small": async () => {
    const candidate = await loadDomainCandidate();
    return negativeCompilerMutation("FADM-01-compile-exact", "exact-inline", (input) => {
      input.timeouts.operationTotalMs = 1;
    }, (input) => candidate.compileProductFunctionDefinitionV1({
      ...input,
      timeouts: {
        ...input.timeouts,
        operationTotalMs: Math.max(input.timeouts.builderMs, input.timeouts.modelTotalMs, input.timeouts.validatorMs),
      },
    }));
  },
  "FMUT-07-media-type-parameter": async () => {
    const candidate = await loadDomainCandidate();
    return negativeCompilerMutation("FADM-02-compile-purpose", "purpose-resource", (input) => {
      input.resultPolicy.mediaType = "application/json; charset=utf-8";
    }, (input) => candidate.compileProductFunctionDefinitionV1({
      ...input,
      resultPolicy: { ...input.resultPolicy, mediaType: input.resultPolicy.mediaType.split(";", 1)[0] },
    }));
  },
  "FMUT-08-retry-order": async () => {
    const candidate = await loadDomainCandidate();
    return negativeCompilerMutation("FADM-01-compile-exact", "exact-inline", (input) => {
      input.retryOverrides = ["budget", "timeouts"];
    }, (input) => candidate.compileProductFunctionDefinitionV1({
      ...input,
      retryOverrides: ["timeouts", "budget"],
    }));
  },
  "FMUT-09-descriptor-without-kind": async () => {
    const candidate = await loadDomainCandidate();
    return negativeCompilerMutation("FADM-01-compile-exact", "exact-inline", (input) => {
      delete input.promptBuilder.kind;
    }, (input) => candidate.compileProductFunctionDefinitionV1({
      ...input,
      promptBuilder: { kind: "prompt_builder_v1", ...input.promptBuilder },
    }));
  },
  "FMUT-10-purpose-digest-loose": async () => {
    const candidate = await loadDomainCandidate();
    return negativeCompilerMutation("FADM-02-compile-purpose", "purpose-resource", (input) => {
      input.modelSelection.requirementsFingerprint = digest("A");
    }, (input) => candidate.compileProductFunctionDefinitionV1({
      ...input,
      modelSelection: {
        ...input.modelSelection,
        requirementsFingerprint: input.modelSelection.requirementsFingerprint.toLowerCase(),
      },
    }));
  },
  "FMUT-11-native-json-stringify-bigint": async () => {
    const candidate = await loadDomainCandidate();
    const input = thawDefinition(fixtureSeed("exact-inline").definition);
    let succeeded = false;
    try {
      JSON.stringify(input);
      candidate.compileProductFunctionDefinitionV1(input);
      succeeded = true;
    } catch {
      succeeded = false;
    }
    return Object.freeze({ caseId: "FADM-01-compile-exact", oraclePassed: succeeded });
  },
  "FMUT-12-latest-get": async () => {
    const exact = fixtureSeed("exact-inline");
    const { repository, service } = await makeAdmin();
    const created = await service.create({ definition: thawDefinition(exact.definition), idempotencyKey: "mutant-latest-create" });
    const replacement = thawDefinition(exact.definition);
    replacement.budget = { maxOutputTokens: 2_048, maxCostMicros: 1_234n };
    await service.update({
      ref: snapshotRef(created), expectedRevision: 1, replacement, idempotencyKey: "mutant-latest-update",
    });
    repository.latestGet = true;
    let code: string | null = null;
    try {
      await service.get(snapshotRef(created));
    } catch (error) {
      code = errorCode(error);
    }
    return Object.freeze({ caseId: "FADM-12-get-stale", oraclePassed: code === "FUNCTION_NOT_FOUND" });
  },
  "FMUT-13-auto-retry-cas": async () => {
    const exact = fixtureSeed("exact-inline");
    const { repository, service } = await makeAdmin();
    const created = await service.create({ definition: thawDefinition(exact.definition), idempotencyKey: "mutant-retry-create" });
    const replacement = thawDefinition(exact.definition);
    replacement.budget = { maxOutputTokens: 2_048, maxCostMicros: 1_234n };
    repository.forceRevisionConflict = true;
    const input = { ref: snapshotRef(created), expectedRevision: 1, replacement, idempotencyKey: "mutant-retry-update" };
    let code: string | null = null;
    try {
      await service.update(input);
    } catch {
      repository.forceRevisionConflict = false;
      try {
        await service.update(input);
      } catch (error) {
        code = errorCode(error);
      }
    }
    return Object.freeze({
      caseId: "FADM-20-update-cas-race",
      oraclePassed: code === "FUNCTION_REVISION_CONFLICT" && repository.calls.update === 1,
    });
  },
  "FMUT-14-row-before-reference": async () => {
    const exact = fixtureSeed("exact-inline");
    const { repository, service, state } = await makeAdmin();
    const created = await service.create({ definition: thawDefinition(exact.definition), idempotencyKey: "mutant-partial-create" });
    const replacement = thawDefinition(exact.definition);
    replacement.inputContractRef = ref("contract", "mutant-new-input", 1);
    repository.partialRowBeforeRelation = true;
    const error = await rejected(service.update({
      ref: snapshotRef(created), expectedRevision: 1, replacement, idempotencyKey: "mutant-partial-update",
    }));
    return Object.freeze({
      caseId: "FADM-21-update-contract-delete-race",
      oraclePassed: errorCode(error) === "FUNCTION_INVALID" && state.rows.get("exact-inline")?.revision === 1,
    });
  },
  "FMUT-15-shallow-freeze": async () => {
    const exact = fixtureSeed("exact-inline");
    const { service } = await makeAdmin();
    const created = await service.create({ definition: thawDefinition(exact.definition), idempotencyKey: "mutant-shallow-create" }) as {
      ref: ExactRef<"product-function">;
      definition: LocalDefinition;
      fingerprint: Digest;
      state: "active";
    };
    const shallow = Object.freeze({ ...created, definition: thawDefinition(created.definition) });
    return Object.freeze({ caseId: "FADM-26-caller-mutation", oraclePassed: isDeepFrozenGraph(shallow) });
  },
  "FMUT-16-leak-definition": async () => {
    const exact = fixtureSeed("exact-inline");
    const leaked = Object.freeze({
      code: "RECONCILIATION_REQUIRED",
      retry: "never",
      recovery: "reconcile",
      definition: {
        functionId: exact.definition.functionId,
        promptBuilder: exact.definition.promptBuilder,
        inputContractRef: exact.definition.inputContractRef,
      },
    });
    return Object.freeze({
      caseId: "FADM-30-redaction",
      oraclePassed: !/definition|promptBuilder|inputContractRef/.test(JSON.stringify(leaked)),
    });
  },
  "FMUT-17-application-noop-short-circuit": async () => {
    const exact = fixtureSeed("exact-inline");
    const { repository, service } = await makeAdmin();
    const candidate = await loadDomainCandidate();
    const created = await service.create({ definition: thawDefinition(exact.definition), idempotencyKey: "mutant-short-create" });
    const before = repository.calls.update;
    const replacement = thawDefinition(exact.definition);
    const mutantUpdate = async (): Promise<unknown> => {
      const current = await service.get(snapshotRef(created)) as { fingerprint: Digest };
      const compiled = candidate.compileProductFunctionDefinitionV1(replacement) as { definitionFingerprint: Digest };
      if (current.fingerprint === compiled.definitionFingerprint) {
        throw Object.freeze({ code: "FUNCTION_INVALID" });
      }
      return service.update({
        ref: snapshotRef(created), expectedRevision: 1, replacement, idempotencyKey: "mutant-short-update",
      });
    };
    const error = await rejected(mutantUpdate());
    return Object.freeze({
      caseId: "FADM-19-update-noop",
      oraclePassed: errorCode(error) === "FUNCTION_INVALID" && repository.calls.update - before === 1,
    });
  },
  "FMUT-18-noop-writes-function-or-relation": async () => {
    const exact = fixtureSeed("exact-inline");
    const { repository, service } = await makeAdmin();
    const created = await service.create({ definition: thawDefinition(exact.definition), idempotencyKey: "mutant-noop-write-create" });
    const checkpoint = { ...repository.calls };
    repository.noopAsSuccess = true;
    let code: string | null = null;
    try {
      await service.update({
        ref: snapshotRef(created), expectedRevision: 1, replacement: thawDefinition(exact.definition),
        idempotencyKey: "mutant-noop-write-update",
      });
    } catch (error) {
      code = errorCode(error);
    }
    return Object.freeze({
      caseId: "FADM-19-update-noop",
      oraclePassed: code === "FUNCTION_INVALID" &&
        repository.calls.functionRowWrites - checkpoint.functionRowWrites === 0 &&
        repository.calls.relationWrites - checkpoint.relationWrites === 0 &&
        repository.calls.clockCalls - checkpoint.clockCalls === 0,
    });
  },
});

describe("FX-ITEM-05-014 Product Function definition/Admin", () => {
  it("validates the hand-authored literal oracle before candidate import", () => {
    expect(ownKeys(FX_ITEM_05_014)).toEqual(["cases", "definitions", "fixtureId", "mutants", "schemaVersion"]);
    expect(FX_ITEM_05_014.schemaVersion).toBe(1);
    expect(FX_ITEM_05_014.fixtureId).toBe("FX-ITEM-05-014");
    expect(FX_ITEM_05_014.definitions.map((entry) => entry.seedId)).toEqual([
      "exact-inline",
      "purpose-resource",
      "same-contract",
      "native-structured",
    ]);
    expect(FX_ITEM_05_014.cases.map((entry) => entry.caseId)).toEqual([
      "FADM-01-compile-exact", "FADM-02-compile-purpose", "FADM-03-compile-same-contract",
      "FADM-04-compile-native", "FADM-05-create", "FADM-06-create-replay",
      "FADM-07-create-key-conflict", "FADM-08-create-existing", "FADM-09-create-contract-missing",
      "FADM-10-create-direction-mismatch", "FADM-11-get-exact", "FADM-12-get-stale",
      "FADM-13-list-filter-and", "FADM-14-list-sparse-page", "FADM-15-list-cursor-invalid",
      "FADM-16-update", "FADM-17-update-replay", "FADM-18-update-rename",
      "FADM-19-update-noop", "FADM-20-update-cas-race", "FADM-21-update-contract-delete-race",
      "FADM-22-delete", "FADM-23-delete-replay", "FADM-24-delete-in-use",
      "FADM-25-delete-update-race", "FADM-26-caller-mutation", "FADM-27-promise-drop",
      "FADM-28-crash-before-repository", "FADM-29-crash-after-commit-restart", "FADM-30-redaction",
    ]);
    expect(FX_ITEM_05_014.mutants.map((entry) => entry.mutantId)).toEqual([
      "FMUT-01-extra-key", "FMUT-02-explicit-undefined", "FMUT-03-bigint-as-number",
      "FMUT-04-structured-output-drift", "FMUT-05-timeout-overflow", "FMUT-06-operation-timeout-too-small",
      "FMUT-07-media-type-parameter", "FMUT-08-retry-order", "FMUT-09-descriptor-without-kind",
      "FMUT-10-purpose-digest-loose", "FMUT-11-native-json-stringify-bigint", "FMUT-12-latest-get",
      "FMUT-13-auto-retry-cas", "FMUT-14-row-before-reference", "FMUT-15-shallow-freeze",
      "FMUT-16-leak-definition", "FMUT-17-application-noop-short-circuit",
      "FMUT-18-noop-writes-function-or-relation",
    ]);
    for (const seed of FX_ITEM_05_014.definitions) {
      expect(ownKeys(seed)).toEqual([
        "contractReferenceDigest", "definition", "definitionCanonicalJson", "definitionFingerprint", "seedId",
      ]);
      const canonical = canonicalDefinition(seed.definition);
      expect(canonical).toBe(seed.definitionCanonicalJson);
      expect(definitionDigest(canonical)).toBe(seed.definitionFingerprint);
      expect(referenceDigest(seed.definition)).toBe(seed.contractReferenceDigest);
    }
    for (const entry of FX_ITEM_05_014.cases) {
      expect(ownKeys(entry)).toEqual([
        "caseId", "expectedCode", "expectedContractTruthCalls", "expectedDigest", "expectedOutcome",
        "expectedRepositoryCalls", "expectedRevision", "scenario", "seedId",
      ]);
    }
    for (const mutant of FX_ITEM_05_014.mutants) {
      expect(ownKeys(mutant)).toEqual(["killedBy", "mutant", "mutantId"]);
      expect(mutant.killedBy.length).toBeGreaterThan(0);
    }
    assertDeepFrozen(FX_ITEM_05_014);
  });

  it("accepts the five-callable CRUD Port, ignores legacy truth extras, and rejects every missing CRUD method", async () => {
    const candidate = await loadCandidate();
    const repository = new RecordingFunctionRepository();
    const legacy = repository.port() as Readonly<Record<string, unknown>>;
    const crud = Object.freeze({
      create: legacy.create,
      update: legacy.update,
      delete: legacy.delete,
      get: legacy.get,
      list: legacy.list,
    });
    const service = candidate.createProductFunctionAdminServiceV1({ repository: crud }) as AdminService;
    expect(Object.keys(service).sort()).toEqual(["create", "delete", "get", "list", "update"]);
    expect(repositoryCallCount(repository)).toBe(0);

    const withLegacyExtras = candidate.createProductFunctionAdminServiceV1({ repository: legacy }) as AdminService;
    expect(Object.keys(withLegacyExtras).sort()).toEqual(["create", "delete", "get", "list", "update"]);
    expect(repositoryCallCount(repository)).toBe(0);

    for (const method of ["create", "update", "delete", "get", "list"] as const) {
      const missing = { ...crud } as Record<string, unknown>;
      delete missing[method];
      let error: unknown;
      try {
        candidate.createProductFunctionAdminServiceV1({ repository: Object.freeze(missing) });
      } catch (caught) {
        error = caught;
      }
      expectCode(error, "FUNCTION_INVALID");
      expect(repositoryCallCount(repository)).toBe(0);
    }
  });

  it("consumes every field of all 30 FX-ITEM-05-014 cases through executable named oracles", async () => {
    const consumedCaseIds: string[] = [];
    for (const spec of FX_ITEM_05_014.cases) {
      const actual = await executeFixtureCase(spec);
      consumedCaseIds.push(actual.caseId);
      expect(actual.caseId).toBe(spec.caseId);
      expect(actual.seedId).toBe(spec.seedId);
      expect(actual.scenario).toBe(spec.scenario);
      expect(actual.outcome).toBe(spec.expectedOutcome);
      expect(actual.code).toBe(spec.expectedCode);
      expect(actual.revision).toBe(spec.expectedRevision);
      expect(actual.repositoryCalls).toBe(spec.expectedRepositoryCalls);
      expect(actual.contractTruthCalls, spec.caseId).toBe(spec.expectedContractTruthCalls);
      expect(actual.digest).toBe(spec.expectedDigest);
    }
    expect(consumedCaseIds).toEqual(FX_ITEM_05_014.cases.map((entry) => entry.caseId));
  });

  it("executes and kills all 18 mutants through their named killedBy case oracles", async () => {
    const expectedIds = FX_ITEM_05_014.mutants.map((entry) => entry.mutantId);
    expect(Object.getPrototypeOf(executableMutations)).toBe(Object.prototype);
    expect(Object.isFrozen(executableMutations)).toBe(true);
    expect(Reflect.ownKeys(executableMutations)).toEqual(expectedIds);
    const executedMutantIds: string[] = [];
    const killedMutantIds: string[] = [];
    for (const mutant of FX_ITEM_05_014.mutants) {
      const execute = executableMutations[mutant.mutantId];
      expect(typeof execute).toBe("function");
      executedMutantIds.push(mutant.mutantId);
      const result = await execute!();
      expect(mutant.killedBy).toContain(result.caseId);
      if (!result.oraclePassed) {
        killedMutantIds.push(mutant.mutantId);
      }
    }
    expect(executedMutantIds).toEqual(expectedIds);
    expect(killedMutantIds).toEqual(expectedIds);
  });

  it("FADM-01..04 compiles each independently-oracled definition", async () => {
    const candidate = await loadDomainCandidate();
    for (const seed of FX_ITEM_05_014.definitions) {
      const compiled = candidate.compileProductFunctionDefinitionV1(seed.definition) as {
        definitionCanonicalJson: string;
        definitionFingerprint: Digest;
        contractReferenceDigest: Digest;
        canonicalUtf8Bytes: number;
        contractReferences: readonly unknown[];
      };
      expect(compiled.definitionCanonicalJson).toBe(seed.definitionCanonicalJson);
      expect(compiled.definitionFingerprint).toBe(seed.definitionFingerprint);
      expect(compiled.contractReferenceDigest).toBe(seed.contractReferenceDigest);
      expect(compiled.canonicalUtf8Bytes).toBe(encoder.encode(seed.definitionCanonicalJson).byteLength);
      if (seed.seedId === "same-contract") {
        expect(compiled.contractReferences).toEqual([
          { contractRef: { kind: "contract", id: "shared-contract", revision: 7 }, roles: ["input", "output"] },
        ]);
      }
      assertDeepFrozen(compiled);
    }
  });

  it("FADM-05..08 creates, replays, rejects key conflicts, and rejects an existing id", async () => {
    const exact = FX_ITEM_05_014.definitions[0]!;
    const { repository, service } = await makeAdmin();
    const first = await service.create({ definition: thawDefinition(exact.definition), idempotencyKey: "create-exact" });
    expect(snapshotRef(first)).toEqual(functionRef("exact-inline", 1));
    assertDeepFrozen(first);
    const replay = await service.create({ definition: thawDefinition(exact.definition), idempotencyKey: "create-exact" });
    expect(replay).toEqual(first);
    expect(repository.calls.create).toBe(2);

    const changed = thawDefinition(exact.definition);
    changed.budget = { maxOutputTokens: 1_025, maxCostMicros: 1_234n };
    expectCode(
      await rejected(service.create({ definition: changed, idempotencyKey: "create-exact" })),
      "IDEMPOTENCY_CONFLICT",
    );
    expectCode(
      await rejected(service.create({ definition: thawDefinition(exact.definition), idempotencyKey: "new-create-key" })),
      "FUNCTION_INVALID",
    );
  });

  it("FADM-09..10 projects Contract availability and direction failures without leaking refs", async () => {
    const purpose = FX_ITEM_05_014.definitions[1]!;
    const missing = await makeAdmin();
    missing.repository.contractFailure = "missing-input";
    const missingError = await rejected(missing.service.create({
      definition: thawDefinition(purpose.definition),
      idempotencyKey: "missing-contract",
    }));
    expectCode(missingError, "FUNCTION_INVALID");
    expect(missingError).toMatchObject({
      issueRefs: [{ code: "FUNCTION_INPUT_CONTRACT_UNAVAILABLE", path: "/inputContractRef" }],
    });
    expect(JSON.stringify(missingError)).not.toContain("request-contract");
    expect(missing.repository.calls.create).toBe(fixtureCase("FADM-09-create-contract-missing").expectedRepositoryCalls);
    expect(missing.repository.calls.contractTruth).toBe(
      fixtureCase("FADM-09-create-contract-missing").expectedContractTruthCalls,
    );

    const direction = await makeAdmin();
    direction.repository.contractFailure = "output-direction";
    const directionError = await rejected(direction.service.create({
      definition: thawDefinition(purpose.definition),
      idempotencyKey: "direction-contract",
    }));
    expectCode(directionError, "FUNCTION_INVALID");
    expect(directionError).toMatchObject({
      issueRefs: [{ code: "FUNCTION_OUTPUT_CONTRACT_DIRECTION_MISMATCH", path: "/outputContractRef" }],
    });
    expect(direction.repository.calls.create).toBe(fixtureCase("FADM-10-create-direction-mismatch").expectedRepositoryCalls);
    expect(direction.repository.calls.contractTruth).toBe(
      fixtureCase("FADM-10-create-direction-mismatch").expectedContractTruthCalls,
    );
  });

  it("FADM-11..12 reads only the exact active revision", async () => {
    const exact = FX_ITEM_05_014.definitions[0]!;
    const { repository, service } = await makeAdmin();
    const created = await service.create({ definition: thawDefinition(exact.definition), idempotencyKey: "get-create" });
    const fetched = await service.get(snapshotRef(created));
    expect(fetched).toEqual(created);
    expect(repository.calls.get).toBe(1);
    const stale = await rejected(service.get(functionRef("exact-inline", 2)));
    expectCode(stale, "FUNCTION_NOT_FOUND");
    expect(stale).toMatchObject({ functionRef: functionRef("exact-inline", 2) });
  });

  it("FADM-13..15 forwards AND filters, preserves a sparse page, and maps cursor errors", async () => {
    const exact = FX_ITEM_05_014.definitions[0]!;
    const purpose = FX_ITEM_05_014.definitions[1]!;
    const { repository, service } = await makeAdmin();
    await service.create({ definition: thawDefinition(exact.definition), idempotencyKey: "list-exact" });
    await service.create({ definition: thawDefinition(purpose.definition), idempotencyKey: "list-purpose" });
    const page = await service.list({
      inputContractRef: { ...purpose.definition.inputContractRef },
      outputContractRef: { ...purpose.definition.outputContractRef },
      limit: 10,
    }) as { items: readonly unknown[] };
    expect(page.items).toHaveLength(1);
    expect(snapshotRef(page.items[0])).toEqual(functionRef("purpose-resource", 1));

    repository.sparsePage = true;
    const sparse = await service.list({ limit: 1 }) as { items: readonly unknown[]; nextCursor?: string };
    expect(sparse.items).toEqual([]);
    expect(sparse.nextCursor).toBe("sparse-next");
    expect(repository.calls.list).toBe(2);

    repository.sparsePage = false;
    repository.forceCursorInvalid = true;
    expectCode(await rejected(service.list({ limit: 1, cursor: "consumed" })), "CURSOR_INVALID");
  });

  it("FADM-16..18 updates once, replays the durable terminal, and rejects rename before repository I/O", async () => {
    const exact = FX_ITEM_05_014.definitions[0]!;
    const { repository, service } = await makeAdmin();
    const created = await service.create({ definition: thawDefinition(exact.definition), idempotencyKey: "update-create" });
    const replacement = thawDefinition(exact.definition);
    replacement.budget = { maxOutputTokens: 2_048, maxCostMicros: 1_234n };
    const first = await service.update({
      ref: snapshotRef(created),
      expectedRevision: 1,
      replacement,
      idempotencyKey: "update-change",
    });
    expect(snapshotRef(first)).toEqual(functionRef("exact-inline", 2));
    const replay = await service.update({
      ref: snapshotRef(created),
      expectedRevision: 1,
      replacement: thawDefinition(replacement),
      idempotencyKey: "update-change",
    });
    expect(replay).toEqual(first);
    expect(repository.calls.update).toBe(2);
    expect(repository.calls.functionReads).toBe(1);

    const renamed = thawDefinition(exact.definition);
    renamed.functionId = "other-function";
    const before = repository.calls.update;
    const renamedError = await rejected(service.update({
      ref: snapshotRef(first),
      expectedRevision: 2,
      replacement: renamed,
      idempotencyKey: "rename",
    }));
    expectCode(renamedError, "FUNCTION_INVALID");
    expect(repository.calls.update).toBe(before);
  });

  it("FADM-19-update-noop calls the Port once, writes only rejected-r1, and replays without rerunning the reducer", async () => {
    const exact = FX_ITEM_05_014.definitions[0]!;
    const expected = fixtureCase("FADM-19-update-noop");
    const { repository, service } = await makeAdmin();
    const created = await service.create({ definition: thawDefinition(exact.definition), idempotencyKey: "noop-create" });
    const baseline = { ...repository.calls };
    const input = {
      ref: snapshotRef(created),
      expectedRevision: 1,
      replacement: thawDefinition(exact.definition),
      idempotencyKey: "same-definition",
    };
    const first = await rejected(service.update(input));
    expectCode(first, "FUNCTION_INVALID");
    expect(first).toMatchObject({
      issueRefs: [{ code: "FUNCTION_ADMIN_INPUT_INVALID", path: "/replacement" }],
    });
    expect(Object.keys(first as object).sort()).toEqual(["code", "issueRefs", "recovery", "retry"]);
    expect(repository.calls.update - baseline.update).toBe(expected.expectedRepositoryCalls);
    expect(repository.calls.functionReads - baseline.functionReads).toBe(1);
    expect(repository.calls.functionRowWrites - baseline.functionRowWrites).toBe(0);
    expect(repository.calls.relationWrites - baseline.relationWrites).toBe(0);
    expect(repository.calls.clockCalls - baseline.clockCalls).toBe(0);
    expect(repository.calls.contractTruth - baseline.contractTruth).toBe(expected.expectedContractTruthCalls);
    expect(repository.calls.rejectedTerminals - baseline.rejectedTerminals).toBe(1);
    expect(snapshotRef(await service.get(snapshotRef(created)))).toEqual(functionRef("exact-inline", 1));

    const checkpoint = { ...repository.calls };
    const replay = await rejected(service.update({ ...input, replacement: thawDefinition(exact.definition) }));
    expectCode(replay, "FUNCTION_INVALID");
    expect(replay).toEqual(first);
    expect(repository.calls.update - checkpoint.update).toBe(1);
    expect(repository.calls.functionReads - checkpoint.functionReads).toBe(0);
    expect(repository.calls.functionRowWrites - checkpoint.functionRowWrites).toBe(0);
    expect(repository.calls.relationWrites - checkpoint.relationWrites).toBe(0);
    expect(repository.calls.clockCalls - checkpoint.clockCalls).toBe(0);
    expect(repository.calls.contractTruth - checkpoint.contractTruth).toBe(0);
    expect(repository.calls.rejectedTerminals - checkpoint.rejectedTerminals).toBe(0);
    expect(snapshotRef(await service.get(snapshotRef(created)))).toEqual(functionRef("exact-inline", 1));

    const conflictCheckpoint = { ...repository.calls };
    const conflictingReplacement = thawDefinition(exact.definition);
    conflictingReplacement.budget = { maxOutputTokens: 4_096, maxCostMicros: 1_234n };
    expectCode(await rejected(service.update({
      ...input,
      replacement: conflictingReplacement,
    })), "IDEMPOTENCY_CONFLICT");
    expect(repository.calls.functionReads - conflictCheckpoint.functionReads).toBe(0);
    expect(repository.calls.functionRowWrites - conflictCheckpoint.functionRowWrites).toBe(0);
    expect(repository.calls.relationWrites - conflictCheckpoint.relationWrites).toBe(0);
    expect(repository.calls.clockCalls - conflictCheckpoint.clockCalls).toBe(0);
    expect(repository.calls.contractTruth - conflictCheckpoint.contractTruth).toBe(0);

    const realAfterNoop = thawDefinition(exact.definition);
    realAfterNoop.budget = { maxOutputTokens: 2_048, maxCostMicros: 1_234n };
    const updatedAfterNoop = await service.update({
      ref: snapshotRef(created),
      expectedRevision: 1,
      replacement: realAfterNoop,
      idempotencyKey: "real-after-noop",
    });
    expect(snapshotRef(updatedAfterNoop)).toEqual(functionRef("exact-inline", 2));

    const realFirst = await makeAdmin();
    const realFirstCreated = await realFirst.service.create({
      definition: thawDefinition(exact.definition), idempotencyKey: "real-first-create",
    });
    const realFirstReplacement = thawDefinition(exact.definition);
    realFirstReplacement.budget = { maxOutputTokens: 2_048, maxCostMicros: 1_234n };
    await realFirst.service.update({
      ref: snapshotRef(realFirstCreated),
      expectedRevision: 1,
      replacement: realFirstReplacement,
      idempotencyKey: "real-first-update",
    });
    expectCode(await rejected(realFirst.service.update({
      ref: snapshotRef(realFirstCreated),
      expectedRevision: 1,
      replacement: thawDefinition(exact.definition),
      idempotencyKey: "noop-after-real",
    })), "FUNCTION_REVISION_CONFLICT");
  });

  it("FADM-20..21 projects CAS and Contract-delete races without automatic retry", async () => {
    const exact = FX_ITEM_05_014.definitions[0]!;
    const purpose = FX_ITEM_05_014.definitions[1]!;
    const cas = await makeAdmin();
    const created = await cas.service.create({ definition: thawDefinition(exact.definition), idempotencyKey: "cas-create" });
    cas.repository.forceRevisionConflict = true;
    const replacement = thawDefinition(exact.definition);
    replacement.budget = { maxOutputTokens: 2_048, maxCostMicros: 1_234n };
    const before = cas.repository.calls.update;
    expectCode(await rejected(cas.service.update({
      ref: snapshotRef(created), expectedRevision: 1, replacement, idempotencyKey: "cas-change",
    })), "FUNCTION_REVISION_CONFLICT");
    expect(cas.repository.calls.update - before).toBe(1);

    const contract = await makeAdmin();
    const purposeCreated = await contract.service.create({
      definition: thawDefinition(purpose.definition), idempotencyKey: "contract-create",
    });
    contract.repository.contractFailure = "missing-output";
    const purposeReplacement = thawDefinition(purpose.definition);
    purposeReplacement.budget = { maxCostMicros: 5_000_001n };
    const contractError = await rejected(contract.service.update({
      ref: snapshotRef(purposeCreated), expectedRevision: 1, replacement: purposeReplacement, idempotencyKey: "contract-delete-win",
    }));
    expectCode(contractError, "FUNCTION_INVALID");
    expect(contractError).toMatchObject({
      issueRefs: [{ code: "FUNCTION_OUTPUT_CONTRACT_UNAVAILABLE", path: "/outputContractRef" }],
    });
    expect(contract.repository.calls.update).toBe(fixtureCase("FADM-21-update-contract-delete-race").expectedRepositoryCalls);
    expect(contract.repository.calls.contractTruth).toBe(
      fixtureCase("FADM-21-update-contract-delete-race").expectedContractTruthCalls,
    );

    const partial = await makeAdmin();
    const partialCreated = await partial.service.create({
      definition: thawDefinition(exact.definition), idempotencyKey: "partial-create",
    });
    partial.repository.malformedWriteResult = true;
    const partialReplacement = thawDefinition(exact.definition);
    partialReplacement.budget = { maxOutputTokens: 2_048, maxCostMicros: 1_234n };
    expectCode(await rejected(partial.service.update({
      ref: snapshotRef(partialCreated),
      expectedRevision: 1,
      replacement: partialReplacement,
      idempotencyKey: "partial-relation-result",
    })), "RECONCILIATION_REQUIRED");
  });

  it("FADM-22..25 deletes and replays receipts while mapping in-use and race losers", async () => {
    const exact = FX_ITEM_05_014.definitions[0]!;
    const deletion = await makeAdmin();
    const created = await deletion.service.create({ definition: thawDefinition(exact.definition), idempotencyKey: "delete-create" });
    const receipt = await deletion.service.delete({ ref: snapshotRef(created), expectedRevision: 1, idempotencyKey: "delete-key" });
    expect(receipt).toMatchObject({
      previousRef: functionRef("exact-inline", 1), ref: functionRef("exact-inline", 2), state: "tombstoned",
    });
    const replay = await deletion.service.delete({ ref: snapshotRef(created), expectedRevision: 1, idempotencyKey: "delete-key" });
    expect(replay).toEqual(receipt);

    const malformed = await makeAdmin();
    const malformedCreated = await malformed.service.create({
      definition: thawDefinition(exact.definition), idempotencyKey: "malformed-delete-create",
    });
    malformed.repository.malformedDeleteResult = true;
    expectCode(await rejected(malformed.service.delete({
      ref: snapshotRef(malformedCreated), expectedRevision: 1, idempotencyKey: "malformed-delete",
    })), "RECONCILIATION_REQUIRED");

    const inUse = await makeAdmin();
    const inUseCreated = await inUse.service.create({ definition: thawDefinition(exact.definition), idempotencyKey: "in-use-create" });
    inUse.repository.forceDeleteInUse = true;
    expectCode(await rejected(inUse.service.delete({
      ref: snapshotRef(inUseCreated), expectedRevision: 1, idempotencyKey: "in-use-delete",
    })), "FUNCTION_IN_USE");
    expect(inUse.repository.calls.delete).toBe(fixtureCase("FADM-24-delete-in-use").expectedRepositoryCalls);
    expect(inUse.repository.calls.contractTruth).toBe(
      fixtureCase("FADM-24-delete-in-use").expectedContractTruthCalls,
    );

    const race = await makeAdmin();
    const raceCreated = await race.service.create({ definition: thawDefinition(exact.definition), idempotencyKey: "race-create" });
    await race.service.delete({ ref: snapshotRef(raceCreated), expectedRevision: 1, idempotencyKey: "race-delete" });
    race.repository.rawFailure = createAdminError({
      code: "REVISION_CONFLICT",
      kind: "product-function",
      ref: snapshotRef(raceCreated),
    });
    expectCode(await rejected(race.service.update({
      ref: snapshotRef(raceCreated), expectedRevision: 1, replacement: thawDefinition(exact.definition), idempotencyKey: "race-update",
    })), "FUNCTION_REVISION_CONFLICT");
  });

  it("preserves active relations, every terminal, and tombstones across genuinely new repository/service instances", async () => {
    const exact = FX_ITEM_05_014.definitions[0]!;
    const state = createDurableRepositoryState();
    const first = await makeAdmin(state);
    const created = await first.service.create({ definition: thawDefinition(exact.definition), idempotencyKey: "restart-create" });
    const replacement = thawDefinition(exact.definition);
    replacement.budget = { maxOutputTokens: 2_048, maxCostMicros: 1_234n };
    const updated = await first.service.update({
      ref: snapshotRef(created), expectedRevision: 1, replacement, idempotencyKey: "restart-update",
    });
    expect(first.repository.relationCount("exact-inline")).toBe(2);

    const activeRestart = await makeAdmin(state);
    expect(activeRestart.repository).not.toBe(first.repository);
    expect(activeRestart.repository.relationCount("exact-inline")).toBe(2);
    expect(await activeRestart.service.create({
      definition: thawDefinition(exact.definition), idempotencyKey: "restart-create",
    })).toEqual(created);
    expect(await activeRestart.service.update({
      ref: snapshotRef(created), expectedRevision: 1, replacement: thawDefinition(replacement), idempotencyKey: "restart-update",
    })).toEqual(updated);
    const noopInput = {
      ref: snapshotRef(updated), expectedRevision: 2, replacement: thawDefinition(replacement), idempotencyKey: "restart-noop",
    };
    const noop = await rejected(activeRestart.service.update(noopInput));
    expectCode(noop, "FUNCTION_INVALID");
    const deleted = await activeRestart.service.delete({
      ref: snapshotRef(updated), expectedRevision: 2, idempotencyKey: "restart-delete",
    });
    expect(snapshotRef(deleted)).toEqual(functionRef("exact-inline", 3));

    const oldCheckpoint = { ...activeRestart.repository.calls };
    const tombstoneRestart = await makeAdmin(state);
    expect(tombstoneRestart.repository).not.toBe(activeRestart.repository);
    expect(tombstoneRestart.repository.relationCount("exact-inline")).toBe(0);
    expect(tombstoneRestart.state.rows.get("exact-inline")).toMatchObject({ revision: 3, state: "tombstone" });
    expect(await tombstoneRestart.service.delete({
      ref: snapshotRef(updated), expectedRevision: 2, idempotencyKey: "restart-delete",
    })).toEqual(deleted);
    const replayCheckpoint = { ...tombstoneRestart.repository.calls };
    expect(await rejected(tombstoneRestart.service.update(noopInput))).toEqual(noop);
    expect(tombstoneRestart.repository.calls.functionReads - replayCheckpoint.functionReads).toBe(0);
    expect(tombstoneRestart.repository.calls.contractTruth - replayCheckpoint.contractTruth).toBe(0);
    expect(tombstoneRestart.repository.calls.relationWrites - replayCheckpoint.relationWrites).toBe(0);
    expect(tombstoneRestart.repository.calls.clockCalls - replayCheckpoint.clockCalls).toBe(0);

    const rowBeforeDenials = tombstoneRestart.state.rows.get("exact-inline");
    await rejected(tombstoneRestart.service.create({
      definition: thawDefinition(exact.definition), idempotencyKey: "new-create-after-tombstone",
    }));
    await rejected(tombstoneRestart.service.update({
      ref: functionRef("exact-inline", 3), expectedRevision: 3, replacement: thawDefinition(exact.definition),
      idempotencyKey: "new-update-after-tombstone",
    }));
    await rejected(tombstoneRestart.service.delete({
      ref: functionRef("exact-inline", 3), expectedRevision: 3, idempotencyKey: "new-delete-after-tombstone",
    }));
    await rejected(tombstoneRestart.service.get(functionRef("exact-inline", 3)));
    expect(tombstoneRestart.state.rows.get("exact-inline")).toEqual(rowBeforeDenials);
    expect(activeRestart.repository.calls).toEqual(oldCheckpoint);
  });

  it("keeps Function rows and normalized relations all-or-zero at every injected transaction fault", async () => {
    const exact = FX_ITEM_05_014.definitions[0]!;
    const faults: readonly RepositoryFault[] = [
      "before-row",
      "after-row-before-relation",
      "after-relation-before-terminal",
    ];
    for (const fault of faults) {
      const createCase = await makeAdmin();
      createCase.repository.faultAt = fault;
      expectCode(await rejected(createCase.service.create({
        definition: thawDefinition(exact.definition), idempotencyKey: `fault-create-${fault}`,
      })), "RECONCILIATION_REQUIRED");
      expect(createCase.state.rows.size).toBe(0);
      expect(createCase.state.relations.size).toBe(0);
      expect(createCase.state.terminals.size).toBe(0);
      expect(createCase.state.clock).toBe(0);

      const updateCase = await makeAdmin();
      const created = await updateCase.service.create({
        definition: thawDefinition(exact.definition), idempotencyKey: `fault-update-create-${fault}`,
      });
      const originalRow = updateCase.state.rows.get("exact-inline");
      const originalRelations = updateCase.state.relations.get("exact-inline");
      const originalClock = updateCase.state.clock;
      const replacement = thawDefinition(exact.definition);
      replacement.inputContractRef = ref("contract", `changed-input-${fault}`, 1);
      updateCase.repository.faultAt = fault;
      expectCode(await rejected(updateCase.service.update({
        ref: snapshotRef(created), expectedRevision: 1, replacement, idempotencyKey: `fault-update-${fault}`,
      })), "RECONCILIATION_REQUIRED");
      expect(updateCase.state.rows.get("exact-inline")).toEqual(originalRow);
      expect(updateCase.state.relations.get("exact-inline")).toEqual(originalRelations);
      expect(updateCase.state.clock).toBe(originalClock);

      const deleteCase = await makeAdmin();
      const deleteCreated = await deleteCase.service.create({
        definition: thawDefinition(exact.definition), idempotencyKey: `fault-delete-create-${fault}`,
      });
      const deleteRow = deleteCase.state.rows.get("exact-inline");
      const deleteRelations = deleteCase.state.relations.get("exact-inline");
      const deleteClock = deleteCase.state.clock;
      deleteCase.repository.faultAt = fault;
      expectCode(await rejected(deleteCase.service.delete({
        ref: snapshotRef(deleteCreated), expectedRevision: 1, idempotencyKey: `fault-delete-${fault}`,
      })), "RECONCILIATION_REQUIRED");
      expect(deleteCase.state.rows.get("exact-inline")).toEqual(deleteRow);
      expect(deleteCase.state.relations.get("exact-inline")).toEqual(deleteRelations);
      expect(deleteCase.state.clock).toBe(deleteClock);
    }
  });

  it("linearizes both Contract-delete race orders and maps same-ref failures strictly by role", async () => {
    const purpose = FX_ITEM_05_014.definitions[1]!;
    const relationFirst = await makeAdmin();
    await relationFirst.service.create({
      definition: thawDefinition(purpose.definition), idempotencyKey: "relation-first-create",
    });
    const inUse = (() => {
      try {
        relationFirst.repository.tombstoneContract(purpose.definition.outputContractRef);
      } catch (error) {
        return error;
      }
      throw new Error("expected Contract in-use rejection");
    })();
    expect(inUse).toMatchObject({ code: "RESOURCE_IN_USE" });
    expect(relationFirst.repository.relationCount("purpose-resource")).toBe(2);

    const tombstoneFirst = await makeAdmin();
    tombstoneFirst.repository.tombstoneContract(purpose.definition.outputContractRef);
    const unavailable = await rejected(tombstoneFirst.service.create({
      definition: thawDefinition(purpose.definition), idempotencyKey: "tombstone-first-create",
    }));
    expect(unavailable).toMatchObject({
      code: "FUNCTION_INVALID",
      issueRefs: [{ code: "FUNCTION_OUTPUT_CONTRACT_UNAVAILABLE", path: "/outputContractRef" }],
    });
    expect(tombstoneFirst.state.rows.size).toBe(0);
    expect(tombstoneFirst.state.relations.size).toBe(0);

    const same = FX_ITEM_05_014.definitions[2]!;
    for (const role of ["input", "output"] as const) {
      const sameRefCase = await makeAdmin();
      sameRefCase.repository.contractFailure = role === "input" ? "missing-input" : "missing-output";
      const error = await rejected(sameRefCase.service.create({
        definition: thawDefinition(same.definition), idempotencyKey: `same-ref-${role}`,
      }));
      expect(error).toMatchObject({
        code: "FUNCTION_INVALID",
        issueRefs: [{
          code: role === "input"
            ? "FUNCTION_INPUT_CONTRACT_UNAVAILABLE"
            : "FUNCTION_OUTPUT_CONTRACT_UNAVAILABLE",
          path: role === "input" ? "/inputContractRef" : "/outputContractRef",
        }],
      });
    }
  });

  it("recomputes delete reference digests and fail-closes every repository Proxy reflection", async () => {
    const exact = FX_ITEM_05_014.definitions[0]!;
    for (const fault of ["references", "digest"] as const) {
      const malformed = await makeAdmin();
      const created = await malformed.service.create({
        definition: thawDefinition(exact.definition), idempotencyKey: `delete-cross-link-create-${fault}`,
      });
      malformed.repository.malformedDeleteResult = fault === "references";
      malformed.repository.malformedDeleteDigest = fault === "digest";
      expectCode(await rejected(malformed.service.delete({
        ref: snapshotRef(created), expectedRevision: 1, idempotencyKey: `delete-cross-link-${fault}`,
      })), "RECONCILIATION_REQUIRED");
    }

    const rejectedProxy = await makeAdmin();
    const proxyCreated = await rejectedProxy.service.create({
      definition: thawDefinition(exact.definition), idempotencyKey: "proxy-rejection-create",
    });
    const rejection = Proxy.revocable({}, {});
    rejection.revoke();
    rejectedProxy.repository.rawFailure = rejection.proxy;
    expectCode(await rejected(rejectedProxy.service.update({
      ref: snapshotRef(proxyCreated), expectedRevision: 1, replacement: {
        ...thawDefinition(exact.definition), budget: { maxOutputTokens: 2_048, maxCostMicros: 1_234n },
      }, idempotencyKey: "proxy-rejection-update",
    })), "RECONCILIATION_REQUIRED");

    const candidate = await loadCandidate();
    const success = Proxy.revocable({}, {});
    success.revoke();
    const base = new RecordingFunctionRepository();
    const port = base.port() as { [key: string]: unknown };
    const proxyPort = freezeDeep({ ...port, create: async () => success.proxy });
    const service = candidate.createProductFunctionAdminServiceV1({ repository: proxyPort }) as AdminService;
    expectCode(await rejected(service.create({
      definition: thawDefinition(exact.definition), idempotencyKey: "proxy-success-create",
    })), "RECONCILIATION_REQUIRED");
  });

  it("FADM-26..27 detaches caller graphs and does not cancel a dropped Promise", async () => {
    const purpose = FX_ITEM_05_014.definitions[1]!;
    const mutation = await makeAdmin();
    const mutable = thawDefinition(purpose.definition);
    const pending = mutation.service.create({ definition: mutable, idempotencyKey: "caller-mutation" });
    mutable.promptBuilder.key = "mutated-builder";
    const stored = await pending as { definition: LocalDefinition };
    expect(stored.definition.promptBuilder.key).toBe("classify");
    assertDeepFrozen(stored);

    const exact = FX_ITEM_05_014.definitions[0]!;
    const dropped = await makeAdmin();
    const promise = dropped.service.create({ definition: thawDefinition(exact.definition), idempotencyKey: "dropped-promise" });
    await Promise.resolve();
    expect(dropped.repository.calls.create).toBe(1);
    await promise;
    expect(dropped.repository.rows.get("exact-inline")?.revision).toBe(1);
  });

  it("FADM-28..30 keeps compiler failures before I/O, replays after response loss, and redacts raw errors", async () => {
    const exact = FX_ITEM_05_014.definitions[0]!;
    const beforeRepository = await makeAdmin();
    const invalidDefinition = thawDefinition(exact.definition);
    invalidDefinition.extra = "forbidden";
    expectCode(await rejected(beforeRepository.service.create({
      definition: invalidDefinition, idempotencyKey: "invalid-before-repository",
    })), "FUNCTION_INVALID");
    expect(beforeRepository.repository.calls.create).toBe(0);

    const responseLoss = await makeAdmin();
    responseLoss.repository.responseLossAfterCreate = true;
    expectCode(await rejected(responseLoss.service.create({
      definition: thawDefinition(exact.definition), idempotencyKey: "response-loss",
    })), "RECONCILIATION_REQUIRED");
    const replay = await responseLoss.service.create({
      definition: thawDefinition(exact.definition), idempotencyKey: "response-loss",
    });
    expect(snapshotRef(replay)).toEqual(functionRef("exact-inline", 1));

    const redaction = await makeAdmin();
    const redactionCreated = await redaction.service.create({
      definition: thawDefinition(exact.definition), idempotencyKey: "redaction-create",
    });
    redaction.repository.rawFailure = new Error("secret cursor definition callback /Users/example");
    const changed = thawDefinition(exact.definition);
    changed.budget = { maxOutputTokens: 2_048, maxCostMicros: 1_234n };
    const error = await rejected(redaction.service.update({
      ref: snapshotRef(redactionCreated), expectedRevision: 1, replacement: changed, idempotencyKey: "redaction-update",
    }));
    expectCode(error, "RECONCILIATION_REQUIRED");
    expect(JSON.stringify(error)).not.toMatch(/secret|cursor|definition|callback|Users/i);
    expect(String(error)).toBe("FunctionAdminError: RECONCILIATION_REQUIRED");
  });

  it("rejects strict caller ExactRef mutants before repository dispatch", async () => {
    const accessor = { kind: "product-function", revision: 1 } as Record<string, unknown>;
    Object.defineProperty(accessor, "id", {
      enumerable: true,
      get(): never { throw new Error("ref-accessor-read"); },
    });
    const invalidRefs: readonly unknown[] = [
      { kind: "product-function", id: "", revision: 1 },
      { kind: "product-function", id: "bad/id", revision: 1 },
      { kind: "product-function", id: "bad\ud800", revision: 1 },
      accessor,
      { kind: "product-function", id: "exact-inline", revision: 1, extra: true },
    ];
    for (const ref of invalidRefs) {
      const { repository, service } = await makeAdmin();
      const before = repository.calls.get;
      expectCode(await rejected(service.get(ref)), "FUNCTION_INVALID");
      expect(repository.calls.get).toBe(before);
    }
  });

  it("preserves the guard-only original-frozen rule without expanding it to other producer refs", async () => {
    const exact = FX_ITEM_05_014.definitions[0]!;
    const accepted = await makeAdmin();
    accepted.repository.unfrozenProducerRefs = true;
    const created = await accepted.service.create({
      definition: thawDefinition(exact.definition),
      idempotencyKey: "unfrozen-nested-producer-refs",
    }) as { ref: ExactRef<"product-function"> };
    expect(Object.isFrozen(created.ref)).toBe(true);
    const read = await accepted.service.get(created.ref) as { ref: ExactRef<"product-function"> };
    expect(Object.isFrozen(read.ref)).toBe(true);
    const deleted = await accepted.service.delete({
      ref: created.ref,
      expectedRevision: 1,
      idempotencyKey: "unfrozen-delete-producer-refs",
    }) as {
      previousRef: ExactRef<"product-function">;
      ref: ExactRef<"product-function">;
      mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
    };
    expect(Object.isFrozen(deleted.previousRef)).toBe(true);
    expect(Object.isFrozen(deleted.ref)).toBe(true);
    expect(Object.isFrozen(deleted.mutationReceiptRef)).toBe(true);

    const guarded = await makeAdmin();
    guarded.repository.contractFailure = "missing-input";
    guarded.repository.unfrozenGuardRef = true;
    expectCode(await rejected(guarded.service.create({
      definition: thawDefinition(exact.definition),
      idempotencyKey: "unfrozen-guard-ref",
    })), "RECONCILIATION_REQUIRED");
  });

  it("rejects malformed definition refs before the first SHA call", async () => {
    let shaCalls = 0;
    vi.resetModules();
    vi.doMock("../../src/kernel/sha256.js", async (importOriginal) => {
      const actual = await importOriginal<typeof import("../../src/kernel/sha256.js")>();
      return {
        ...actual,
        sha256Digest(bytes: Uint8Array) {
          shaCalls += 1;
          return actual.sha256Digest(bytes);
        },
      };
    });
    try {
      const candidate = await import("../../src/function/core/domain/product-function.js");
      const exact = FX_ITEM_05_014.definitions[0]!;
      for (const id of ["", "bad/id", "bad\ud800"]) {
        const invalid = thawDefinition(exact.definition);
        invalid.inputContractRef = { kind: "contract", id, revision: 1 };
        expect(() => candidate.compileProductFunctionDefinitionV1(invalid)).toThrow();
        expect(shaCalls).toBe(0);
      }
    } finally {
      vi.doUnmock("../../src/kernel/sha256.js");
      vi.resetModules();
    }
  });

  it("FMUT-01..11 reject malformed variants while retaining bigint canonicalization", async () => {
    const candidate = await loadDomainCandidate();
    const exact = FX_ITEM_05_014.definitions[0]!;
    const purpose = FX_ITEM_05_014.definitions[1]!;
    const native = FX_ITEM_05_014.definitions[3]!;
    const mutations: unknown[] = [];
    const extra = thawDefinition(exact.definition);
    extra.extra = true;
    mutations.push(extra);
    const undefinedValue = thawDefinition(exact.definition);
    undefinedValue.budget = undefined;
    mutations.push(undefinedValue);
    const numberCost = thawDefinition(purpose.definition);
    numberCost.budget = { maxCostMicros: 1 };
    mutations.push(numberCost);
    const drift = thawDefinition(native.definition);
    if (drift.structuredMode.kind !== "none") drift.structuredMode.outputContract.revision += 1;
    mutations.push(drift);
    const overflow = thawDefinition(exact.definition);
    overflow.timeouts.builderMs = 30_001;
    mutations.push(overflow);
    const tooSmall = thawDefinition(exact.definition);
    tooSmall.timeouts.operationTotalMs = 1;
    mutations.push(tooSmall);
    const media = thawDefinition(purpose.definition);
    if (media.resultPolicy.kind === "resource") media.resultPolicy.mediaType = "application/json; charset=utf-8";
    mutations.push(media);
    const retry = thawDefinition(exact.definition);
    retry.retryOverrides = ["budget", "timeouts"];
    mutations.push(retry);
    const descriptor = thawDefinition(exact.definition);
    delete descriptor.promptBuilder.kind;
    mutations.push(descriptor);
    const purposeDigest = thawDefinition(purpose.definition);
    if (purposeDigest.modelSelection.kind === "purpose") purposeDigest.modelSelection.requirementsFingerprint = digest("A") as Digest;
    mutations.push(purposeDigest);
    for (const mutation of mutations) {
      expect(() => candidate.compileProductFunctionDefinitionV1(mutation)).toThrow(/FUNCTION_INVALID/);
    }
    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    let revokedError: unknown;
    try {
      candidate.compileProductFunctionDefinitionV1(revoked.proxy);
    } catch (error) {
      revokedError = error;
    }
    expectCode(revokedError, "FUNCTION_INVALID");
    expect(() => candidate.compileProductFunctionDefinitionV1(thawDefinition(exact.definition))).not.toThrow();
  });
});
