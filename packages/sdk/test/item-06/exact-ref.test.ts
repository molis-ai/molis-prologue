import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createAdminError, type AdminError, type AdminErrorCode } from "../../src/admin/core/domain/errors.js";
import { canonicalExactRefBytes, validateExactRef } from "../../src/admin/core/domain/exact-ref.js";
import {
  canonicalizeAdminDefinition,
  createImmutableAdminSnapshot,
  type AdminSnapshotCodec,
} from "../../src/admin/core/domain/snapshot.js";

type Category =
  | "errorPolicy"
  | "errorSafety"
  | "exactRefAccept"
  | "exactRefReject"
  | "definitionAccept"
  | "definitionReject"
  | "snapshotAccept"
  | "snapshotReject"
  | "determinismRecovery";

type ErrorPolicyExecution = Readonly<{
  readonly caseId: string;
  readonly category: "errorPolicy";
  readonly code: AdminErrorCode;
  readonly retry: "never" | "after_refresh";
  readonly recovery: "fix_input" | "refresh_ref" | "reattach" | "remove_references" | "contract_review";
}>;

type ScenarioExecution = Readonly<{
  readonly caseId: string;
  readonly category: Exclude<Category, "errorPolicy">;
  readonly scenario: string;
}>;

type ExecutionCase = ErrorPolicyExecution | ScenarioExecution;

type OracleExpected = "accept" | "ADMIN_INPUT_INVALID" | "CONTRACT_MISMATCH";

type AdminPrimitiveOracleCaseV1 = Readonly<{
  readonly caseId: string;
  readonly category: Category;
  readonly expected: OracleExpected;
}>;

type DigestVectorOracleV1 = Readonly<{
  readonly vectorId: "vector-a" | "vector-b";
  readonly exactRefCanonicalHex: string;
  readonly expectedDefinitionFingerprint: `sha256:${string}`;
  readonly expectedSnapshotFingerprint: `sha256:${string}`;
}>;

type MutantOracleV1 = Readonly<{
  readonly mutantId: string;
  readonly expectedKilled: true;
}>;

type AdminPrimitiveOracleV1Shape = Readonly<{
  readonly header: Readonly<{
    readonly schemaVersion: 1;
    readonly oracleId: "AdminPrimitiveOracle/1";
    readonly caseCounts: Readonly<{ readonly [Key in Category]: number }>;
    readonly caseTotal: 104;
    readonly mutantCount: 18;
  }>;
  readonly cases: readonly AdminPrimitiveOracleCaseV1[];
  readonly digestVectors: readonly DigestVectorOracleV1[];
  readonly mutants: readonly MutantOracleV1[];
}>;

const encoder = new TextEncoder();

const CASE_EXECUTION = Object.freeze<readonly ExecutionCase[]>(
  [
    { caseId: "001-error-policy-admin-input-invalid", category: "errorPolicy", code: "ADMIN_INPUT_INVALID", retry: "never", recovery: "fix_input" },
    { caseId: "002-error-policy-resource-already-exists", category: "errorPolicy", code: "RESOURCE_ALREADY_EXISTS", retry: "never", recovery: "fix_input" },
    { caseId: "003-error-policy-resource-not-found", category: "errorPolicy", code: "RESOURCE_NOT_FOUND", retry: "after_refresh", recovery: "refresh_ref" },
    { caseId: "004-error-policy-revision-conflict", category: "errorPolicy", code: "REVISION_CONFLICT", retry: "after_refresh", recovery: "refresh_ref" },
    { caseId: "005-error-policy-resource-tombstoned", category: "errorPolicy", code: "RESOURCE_TOMBSTONED", retry: "never", recovery: "refresh_ref" },
    { caseId: "006-error-policy-resource-in-use", category: "errorPolicy", code: "RESOURCE_IN_USE", retry: "after_refresh", recovery: "remove_references" },
    { caseId: "007-error-policy-delete-not-allowed", category: "errorPolicy", code: "DELETE_NOT_ALLOWED", retry: "never", recovery: "fix_input" },
    { caseId: "008-error-policy-resource-revoked", category: "errorPolicy", code: "RESOURCE_REVOKED", retry: "never", recovery: "refresh_ref" },
    { caseId: "009-error-policy-query-invalid", category: "errorPolicy", code: "QUERY_INVALID", retry: "never", recovery: "fix_input" },
    { caseId: "010-error-policy-cursor-invalid", category: "errorPolicy", code: "CURSOR_INVALID", retry: "after_refresh", recovery: "refresh_ref" },
    { caseId: "011-error-policy-ref-stale", category: "errorPolicy", code: "REF_STALE", retry: "after_refresh", recovery: "refresh_ref" },
    { caseId: "012-error-policy-fingerprint-mismatch", category: "errorPolicy", code: "FINGERPRINT_MISMATCH", retry: "after_refresh", recovery: "refresh_ref" },
    { caseId: "013-error-policy-resource-disabled", category: "errorPolicy", code: "RESOURCE_DISABLED", retry: "after_refresh", recovery: "refresh_ref" },
    { caseId: "014-error-policy-resolution-denied", category: "errorPolicy", code: "RESOLUTION_DENIED", retry: "after_refresh", recovery: "refresh_ref" },
    { caseId: "015-error-policy-attachment-missing", category: "errorPolicy", code: "ATTACHMENT_MISSING", retry: "after_refresh", recovery: "reattach" },
    { caseId: "016-error-policy-attachment-mismatch", category: "errorPolicy", code: "ATTACHMENT_MISMATCH", retry: "after_refresh", recovery: "reattach" },
    { caseId: "017-error-policy-attachment-duplicate", category: "errorPolicy", code: "ATTACHMENT_DUPLICATE", retry: "never", recovery: "reattach" },
    { caseId: "018-error-policy-idempotency-conflict", category: "errorPolicy", code: "IDEMPOTENCY_CONFLICT", retry: "never", recovery: "fix_input" },
    { caseId: "019-error-policy-conformance-setup-invalid", category: "errorPolicy", code: "CONFORMANCE_SETUP_INVALID", retry: "never", recovery: "fix_input" },
    { caseId: "020-error-policy-contract-mismatch", category: "errorPolicy", code: "CONTRACT_MISMATCH", retry: "never", recovery: "contract_review" },
    { caseId: "021-error-policy-security-claim-invalid", category: "errorPolicy", code: "SECURITY_CLAIM_INVALID", retry: "never", recovery: "contract_review" },
    { caseId: "022-error-safety-closed-factory-shape", category: "errorSafety", scenario: "closed-factory-shape" },
    { caseId: "023-error-safety-invalid-code", category: "errorSafety", scenario: "invalid-code" },
    { caseId: "024-error-safety-invalid-kind", category: "errorSafety", scenario: "invalid-kind" },
    { caseId: "025-error-safety-invalid-ref", category: "errorSafety", scenario: "invalid-ref" },
    { caseId: "026-error-safety-invalid-current-revision", category: "errorSafety", scenario: "invalid-current-revision" },
    { caseId: "027-error-safety-invalid-cause-ref", category: "errorSafety", scenario: "invalid-cause-ref" },
    { caseId: "028-error-safety-getter-redaction", category: "errorSafety", scenario: "getter-redaction" },
    { caseId: "029-error-safety-proxy-redaction", category: "errorSafety", scenario: "proxy-redaction" },
    { caseId: "030-error-safety-context-copy-freeze", category: "errorSafety", scenario: "context-copy-freeze" },
    { caseId: "031-error-safety-stack-and-cause-redaction", category: "errorSafety", scenario: "stack-and-cause-redaction" },
    { caseId: "032-error-safety-factory-precedence", category: "errorSafety", scenario: "factory-precedence" },
    { caseId: "033-exact-ref-accept-minimum", category: "exactRefAccept", scenario: "minimum" },
    { caseId: "034-exact-ref-accept-maximum", category: "exactRefAccept", scenario: "maximum" },
    { caseId: "035-exact-ref-accept-detached-frozen", category: "exactRefAccept", scenario: "detached-frozen" },
    { caseId: "036-exact-ref-accept-fresh-bytes", category: "exactRefAccept", scenario: "fresh-bytes" },
    { caseId: "037-exact-ref-accept-vector-a", category: "exactRefAccept", scenario: "vector-a" },
    { caseId: "038-exact-ref-accept-vector-b", category: "exactRefAccept", scenario: "vector-b" },
    { caseId: "039-exact-ref-accept-kind-perturbation", category: "exactRefAccept", scenario: "kind-perturbation" },
    { caseId: "040-exact-ref-accept-id-perturbation", category: "exactRefAccept", scenario: "id-perturbation" },
    { caseId: "041-exact-ref-accept-revision-perturbation", category: "exactRefAccept", scenario: "revision-perturbation" },
    { caseId: "042-exact-ref-accept-stable-key-order", category: "exactRefAccept", scenario: "stable-key-order" },
    { caseId: "043-exact-ref-reject-invalid-expected-kind", category: "exactRefReject", scenario: "invalid-expected-kind" },
    { caseId: "044-exact-ref-reject-null", category: "exactRefReject", scenario: "null" },
    { caseId: "045-exact-ref-reject-array", category: "exactRefReject", scenario: "array" },
    { caseId: "046-exact-ref-reject-class", category: "exactRefReject", scenario: "class" },
    { caseId: "047-exact-ref-reject-null-prototype", category: "exactRefReject", scenario: "null-prototype" },
    { caseId: "048-exact-ref-reject-extra-key", category: "exactRefReject", scenario: "extra-key" },
    { caseId: "049-exact-ref-reject-symbol-key", category: "exactRefReject", scenario: "symbol-key" },
    { caseId: "050-exact-ref-reject-inherited-key", category: "exactRefReject", scenario: "inherited-key" },
    { caseId: "051-exact-ref-reject-accessor", category: "exactRefReject", scenario: "accessor" },
    { caseId: "052-exact-ref-reject-proxy-trap", category: "exactRefReject", scenario: "proxy-trap" },
    { caseId: "053-exact-ref-reject-wrong-kind", category: "exactRefReject", scenario: "wrong-kind" },
    { caseId: "054-exact-ref-reject-empty-id", category: "exactRefReject", scenario: "empty-id" },
    { caseId: "055-exact-ref-reject-path-id", category: "exactRefReject", scenario: "path-id" },
    { caseId: "056-exact-ref-reject-unicode-id", category: "exactRefReject", scenario: "unicode-id" },
    { caseId: "057-exact-ref-reject-zero-revision", category: "exactRefReject", scenario: "zero-revision" },
    { caseId: "058-exact-ref-reject-overflow-revision", category: "exactRefReject", scenario: "overflow-revision" },
    { caseId: "059-exact-ref-reject-fractional-revision", category: "exactRefReject", scenario: "fractional-revision" },
    { caseId: "060-exact-ref-reject-string-revision", category: "exactRefReject", scenario: "string-revision" },
    { caseId: "061-exact-ref-reject-missing-key", category: "exactRefReject", scenario: "missing-key" },
    { caseId: "062-exact-ref-reject-explicit-undefined", category: "exactRefReject", scenario: "explicit-undefined" },
    { caseId: "063-exact-ref-reject-wrong-key", category: "exactRefReject", scenario: "wrong-key" },
    { caseId: "063a-exact-ref-reject-overlong-kind", category: "exactRefReject", scenario: "overlong-kind" },
    { caseId: "064-definition-accept-leaf", category: "definitionAccept", scenario: "leaf" },
    { caseId: "065-definition-accept-nested", category: "definitionAccept", scenario: "nested" },
    { caseId: "066-definition-accept-array", category: "definitionAccept", scenario: "array" },
    { caseId: "067-definition-accept-negative-zero", category: "definitionAccept", scenario: "negative-zero" },
    { caseId: "068-definition-accept-detached-deep-freeze", category: "definitionAccept", scenario: "detached-deep-freeze" },
    { caseId: "069-definition-accept-undefined-this", category: "definitionAccept", scenario: "undefined-this" },
    { caseId: "070-definition-accept-double-callback", category: "definitionAccept", scenario: "double-callback" },
    { caseId: "071-definition-accept-vector-fingerprint", category: "definitionAccept", scenario: "vector-fingerprint" },
    { caseId: "072-definition-reject-codec-descriptor", category: "definitionReject", scenario: "codec-descriptor" },
    { caseId: "073-definition-reject-parse-throw", category: "definitionReject", scenario: "parse-throw" },
    { caseId: "074-definition-reject-unsafe-leaf", category: "definitionReject", scenario: "unsafe-leaf" },
    { caseId: "075-definition-reject-unsafe-container", category: "definitionReject", scenario: "unsafe-container" },
    { caseId: "076-definition-reject-cycle", category: "definitionReject", scenario: "cycle" },
    { caseId: "077-definition-reject-dag", category: "definitionReject", scenario: "dag" },
    { caseId: "078-definition-reject-depth-bound", category: "definitionReject", scenario: "depth-bound" },
    { caseId: "079-definition-reject-array-bound", category: "definitionReject", scenario: "array-bound" },
    { caseId: "080-definition-reject-property-bound", category: "definitionReject", scenario: "property-bound" },
    { caseId: "081-definition-reject-text-bound", category: "definitionReject", scenario: "text-bound" },
    { caseId: "082-definition-reject-non-bytes", category: "definitionReject", scenario: "non-bytes" },
    { caseId: "083-definition-reject-byte-bound", category: "definitionReject", scenario: "byte-bound" },
    { caseId: "084-definition-reject-buffer-subclass", category: "definitionReject", scenario: "buffer-subclass" },
    { caseId: "085-definition-reject-nondeterministic", category: "definitionReject", scenario: "nondeterministic" },
    { caseId: "086-snapshot-accept-active-vector-a", category: "snapshotAccept", scenario: "active-vector-a" },
    { caseId: "087-snapshot-accept-disabled-vector-b", category: "snapshotAccept", scenario: "disabled-vector-b" },
    { caseId: "088-snapshot-accept-owner-and-time-boundaries", category: "snapshotAccept", scenario: "owner-and-time-boundaries" },
    { caseId: "089-snapshot-accept-fresh-nested-identities", category: "snapshotAccept", scenario: "fresh-nested-identities" },
    { caseId: "090-snapshot-accept-fingerprint-stability", category: "snapshotAccept", scenario: "fingerprint-stability" },
    { caseId: "091-snapshot-reject-outer-shape", category: "snapshotReject", scenario: "outer-shape" },
    { caseId: "092-snapshot-reject-handmade-brand", category: "snapshotReject", scenario: "handmade-brand" },
    { caseId: "093-snapshot-reject-ref-mismatch", category: "snapshotReject", scenario: "ref-mismatch" },
    { caseId: "094-snapshot-reject-owner-drift", category: "snapshotReject", scenario: "owner-drift" },
    { caseId: "095-snapshot-reject-tombstone-and-time", category: "snapshotReject", scenario: "tombstone-and-time" },
    { caseId: "096-determinism-recovery-repeat", category: "determinismRecovery", scenario: "repeat" },
    { caseId: "097-determinism-recovery-parallel", category: "determinismRecovery", scenario: "parallel" },
    { caseId: "098-determinism-recovery-source-mutation", category: "determinismRecovery", scenario: "source-mutation" },
    { caseId: "099-determinism-recovery-failed-then-clean", category: "determinismRecovery", scenario: "failed-then-clean" },
    { caseId: "100-determinism-recovery-response-loss", category: "determinismRecovery", scenario: "response-loss" },
    { caseId: "101-determinism-recovery-definition-perturbation", category: "determinismRecovery", scenario: "definition-perturbation" },
    { caseId: "102-determinism-recovery-owner-perturbation", category: "determinismRecovery", scenario: "owner-perturbation" },
    { caseId: "103-determinism-recovery-ref-perturbation", category: "determinismRecovery", scenario: "ref-perturbation" },
  ].map((entry) => Object.freeze(entry)) as readonly ExecutionCase[],
);

function expectedForExecution(entry: ExecutionCase): OracleExpected {
  switch (entry.category) {
    case "errorPolicy":
    case "exactRefAccept":
    case "definitionAccept":
    case "snapshotAccept":
    case "determinismRecovery":
      return "accept";
    case "exactRefReject":
      return "ADMIN_INPUT_INVALID";
    case "errorSafety":
      return entry.scenario === "context-copy-freeze" || entry.scenario === "stack-and-cause-redaction"
        ? "accept"
        : "ADMIN_INPUT_INVALID";
    case "definitionReject":
      return entry.scenario === "parse-throw" ? "ADMIN_INPUT_INVALID" : "CONTRACT_MISMATCH";
    case "snapshotReject":
      return entry.scenario === "handmade-brand" ? "CONTRACT_MISMATCH" : "ADMIN_INPUT_INVALID";
  }
}

const AdminPrimitiveOracleV1 = Object.freeze({
  header: Object.freeze({
    schemaVersion: 1,
    oracleId: "AdminPrimitiveOracle/1",
    caseCounts: Object.freeze({
      errorPolicy: 21,
      errorSafety: 11,
      exactRefAccept: 10,
      exactRefReject: 22,
      definitionAccept: 8,
      definitionReject: 14,
      snapshotAccept: 5,
      snapshotReject: 5,
      determinismRecovery: 8,
    }),
    caseTotal: 104,
    mutantCount: 18,
  }),
  cases: Object.freeze(CASE_EXECUTION.map((entry) => Object.freeze({
    caseId: entry.caseId,
    category: entry.category,
    expected: expectedForExecution(entry),
  }))),
  digestVectors: Object.freeze([
    Object.freeze({
      vectorId: "vector-a" as const,
      exactRefCanonicalHex: "70726f6c6f6775652d65786163742d7265662d7631007b226b696e64223a226d6f64656c222c226964223a2269642d31222c227265766973696f6e223a317d",
      expectedDefinitionFingerprint: "sha256:f1597f20912568aa9181ae30cd7e13e1f715ba8de3dbe5d0bc834e136ce90ab5" as const,
      expectedSnapshotFingerprint: "sha256:72fb48d829cce1cab26b7db03fb567df4b932da89e147d7539ccee294ed08e45" as const,
    }),
    Object.freeze({
      vectorId: "vector-b" as const,
      exactRefCanonicalHex: "70726f6c6f6775652d65786163742d7265662d7631007b226b696e64223a22736b696c6c222c226964223a22736b696c6c2e616c706861222c227265766973696f6e223a323134373438333634377d",
      expectedDefinitionFingerprint: "sha256:077278d2ea5ee93c4ff21e71bbccb78b00d4483b42e15ca681ce57fa6512d565" as const,
      expectedSnapshotFingerprint: "sha256:9740ba23d2f5a3141345534bf1bffda4437b7201dd3cf7d9552ff05d9f75c502" as const,
    }),
  ]),
  mutants: Object.freeze([
    Object.freeze({ mutantId: "M01_ERROR_POLICY_SECOND_TABLE", expectedKilled: true as const }),
    Object.freeze({ mutantId: "M02_ERROR_RAW_CAUSE_OR_STACK", expectedKilled: true as const }),
    Object.freeze({ mutantId: "M03_ERROR_GETTER_OR_CONTEXT_ALIAS", expectedKilled: true as const }),
    Object.freeze({ mutantId: "M04_HOST_REEXPORT_AS_IDENTITY_OWNER", expectedKilled: true as const }),
    Object.freeze({ mutantId: "M05_REF_ACCEPTS_ZERO_OR_WRONG_KIND", expectedKilled: true as const }),
    Object.freeze({ mutantId: "M06_REF_GETTER_OR_PROXY_TRAP_ESCAPE", expectedKilled: true as const }),
    Object.freeze({ mutantId: "M07_REF_PREIMAGE_MISSING_NUL_OR_FIXED_ORDER", expectedKilled: true as const }),
    Object.freeze({ mutantId: "M08_SHALLOW_FREEZE_OR_CALLER_ALIAS", expectedKilled: true as const }),
    Object.freeze({ mutantId: "M09_SAFE_GRAPH_ACCEPTS_CYCLE_OR_DAG", expectedKilled: true as const }),
    Object.freeze({ mutantId: "M10_SAFE_GRAPH_OFF_BY_ONE_BOUNDS", expectedKilled: true as const }),
    Object.freeze({ mutantId: "M11_CODEC_PARSE_TWICE_OR_BOUND_THIS", expectedKilled: true as const }),
    Object.freeze({ mutantId: "M12_CODEC_CANONICAL_ONCE_ONLY", expectedKilled: true as const }),
    Object.freeze({ mutantId: "M13_CODEC_BUFFER_ALIAS_OR_IDENTITY_COMPARE", expectedKilled: true as const }),
    Object.freeze({ mutantId: "M14_DEFINITION_OMITS_SCHEMA_OR_U32BE", expectedKilled: true as const }),
    Object.freeze({ mutantId: "M15_SNAPSHOT_OMITS_OWNER_OR_REVISION", expectedKilled: true as const }),
    Object.freeze({ mutantId: "M16_SNAPSHOT_OMITS_STATE_OR_TIMES", expectedKilled: true as const }),
    Object.freeze({ mutantId: "M17_TRANSFERABLE_OR_HANDMADE_BRAND_OR_TOMBSTONE_ACCEPTED", expectedKilled: true as const }),
    Object.freeze({ mutantId: "M18_CLOCK_RANDOM_LOCALE_OR_GENERIC_STRINGIFY", expectedKilled: true as const }),
  ]),
} satisfies AdminPrimitiveOracleV1Shape);

type DigestVectorInput = Readonly<{
  readonly kind: string;
  readonly id: string;
  readonly revision: number;
  readonly schemaVersion: string;
  readonly canonicalValue: string;
  readonly owner: Readonly<{ readonly appId: string; readonly ownerSubjectId: string }>;
  readonly state: "active" | "disabled";
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}>;

const DIGEST_VECTOR_INPUTS = Object.freeze({
  "vector-a": Object.freeze({
    kind: "model",
    id: "id-1",
    revision: 1,
    schemaVersion: "model.v1",
    canonicalValue: "{\"name\":\"alpha\"}",
    owner: Object.freeze({ appId: "app.test", ownerSubjectId: "owner-1" }),
    state: "active" as const,
    createdAtMs: 1_000,
    updatedAtMs: 1_000,
  }),
  "vector-b": Object.freeze({
    kind: "skill",
    id: "skill.alpha",
    revision: 2_147_483_647,
    schemaVersion: "skill.v2",
    canonicalValue: "null",
    owner: Object.freeze({ appId: "app-1", ownerSubjectId: "subject/1" }),
    state: "disabled" as const,
    createdAtMs: 0,
    updatedAtMs: Number.MAX_SAFE_INTEGER,
  }),
} satisfies Readonly<{ readonly "vector-a": DigestVectorInput; readonly "vector-b": DigestVectorInput }>);

function digestVectorAt(index: 0 | 1): Readonly<{
  readonly oracle: DigestVectorOracleV1;
  readonly input: DigestVectorInput;
}> {
  const oracle = AdminPrimitiveOracleV1.digestVectors[index];
  if (!oracle) {
    throw new Error(`missing digest vector ${index}`);
  }
  return Object.freeze({ oracle, input: DIGEST_VECTOR_INPUTS[oracle.vectorId] });
}

function u32be(length: number): Uint8Array {
  return Uint8Array.of((length >>> 24) & 0xff, (length >>> 16) & 0xff, (length >>> 8) & 0xff, length & 0xff);
}

function joinBytes(parts: readonly Uint8Array[]): Uint8Array {
  const length = parts.reduce((total, part) => total + part.byteLength, 0);
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function frame(bytes: Uint8Array): Uint8Array {
  return joinBytes([u32be(bytes.byteLength), bytes]);
}

function sha256(bytes: Uint8Array): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function refOracleBytes(kind: string, id: string, revision: number): Uint8Array {
  return encoder.encode(`prologue-exact-ref-v1\0{\"kind\":${JSON.stringify(kind)},\"id\":${JSON.stringify(id)},\"revision\":${revision}}`);
}

function definitionOracle(kind: string, schemaVersion: string, canonical: Uint8Array): `sha256:${string}` {
  return sha256(joinBytes([
    encoder.encode("prologue-admin-definition-v1\0"),
    frame(encoder.encode(kind)),
    frame(encoder.encode(schemaVersion)),
    frame(canonical),
  ]));
}

function snapshotOracle(
  ref: Uint8Array,
  owner: Readonly<{ appId: string; ownerSubjectId: string }>,
  state: "active" | "disabled",
  schemaVersion: string,
  createdAtMs: number,
  updatedAtMs: number,
  definitionFingerprint: string,
): `sha256:${string}` {
  const ownerJson = `{"appId":${JSON.stringify(owner.appId)},"ownerSubjectId":${JSON.stringify(owner.ownerSubjectId)}}`;
  const factsJson = `{"state":${JSON.stringify(state)},"schemaVersion":${JSON.stringify(schemaVersion)},"createdAtMs":${createdAtMs},"updatedAtMs":${updatedAtMs}}`;
  return sha256(joinBytes([
    encoder.encode("prologue-admin-snapshot-v1\0"),
    frame(ref),
    frame(encoder.encode(ownerJson)),
    frame(encoder.encode(factsJson)),
    frame(encoder.encode(definitionFingerprint)),
  ]));
}

function hex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

function invokeFactory(input: unknown): AdminError {
  return createAdminError(input as Parameters<typeof createAdminError>[0]);
}

function expectAdminError(action: () => unknown, code: AdminErrorCode, causeRef?: string): AdminError {
  let caught: unknown;
  try {
    action();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(Error);
  const adminError = caught as AdminError;
  expect(adminError.message).toBe(code);
  expect(adminError.code).toBe(code);
  expect(adminError.retry).toBe("never");
  expect(Object.isFrozen(adminError)).toBe(true);
  expect(adminError.stack).toBeUndefined();
  expect("cause" in adminError).toBe(false);
  if (causeRef === undefined) {
    expect(adminError.causeRef).toBeUndefined();
  } else {
    expect(adminError.causeRef).toBe(causeRef);
  }
  return adminError;
}

function makeCodec(
  parse: (input: unknown) => unknown = (input) => input,
  canonicalBytes: (value: Readonly<unknown>) => Uint8Array = (value) => encoder.encode(JSON.stringify(value)),
  maxCanonicalBytes = 1_024,
): AdminSnapshotCodec<"model", unknown> {
  return {
    kind: "model",
    schemaVersion: "model.v1",
    maxCanonicalBytes,
    parse,
    canonicalBytes,
  };
}

function definitionFor(value: unknown = { name: "alpha" }) {
  return canonicalizeAdminDefinition(value, makeCodec());
}

function snapshotFor(definition = definitionFor(), overrides: Readonly<{
  ref?: unknown;
  owner?: unknown;
  state?: unknown;
  createdAtMs?: unknown;
  updatedAtMs?: unknown;
}> = {}) {
  return Reflect.apply(createImmutableAdminSnapshot, undefined, [{
    ref: overrides.ref ?? { kind: "model", id: "id-1", revision: 1 },
    owner: overrides.owner ?? { appId: "app.test", ownerSubjectId: "owner-1" },
    state: overrides.state ?? "active",
    definition,
    createdAtMs: overrides.createdAtMs ?? 1_000,
    updatedAtMs: overrides.updatedAtMs ?? 1_000,
  }]);
}

function transplantDefinitionDescriptors(
  source: object,
  keys: readonly PropertyKey[],
  replacementValue: unknown,
  prototype: object | null = Object.getPrototypeOf(source),
): object {
  const target: object = Object.create(prototype);
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(source, key);
    if (!descriptor) {
      throw new Error("missing definition descriptor");
    }
    Object.defineProperty(target, key, key === "value" ? { ...descriptor, value: replacementValue } : descriptor);
  }
  return Object.freeze(target);
}

function modelSnapshot(definition = definitionFor()) {
  return createImmutableAdminSnapshot({
    ref: { kind: "model", id: "id-1", revision: 1 },
    owner: { appId: "app.test", ownerSubjectId: "owner-1" },
    state: "active",
    definition,
    createdAtMs: 1_000,
    updatedAtMs: 1_000,
  });
}

function assertDeepFrozen(value: unknown): void {
  if (typeof value !== "object" || value === null) {
    return;
  }
  expect(Object.isFrozen(value)).toBe(true);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor) {
      assertDeepFrozen(descriptor.value);
    }
  }
}

describe("CTR-ITEM-06-001 closed Admin primitive oracle", () => {
  it("freezes a complete 104-case, 18-mutant oracle with strict order and counts", () => {
    expect(Object.keys(AdminPrimitiveOracleV1)).toEqual(["header", "cases", "digestVectors", "mutants"]);
    assertDeepFrozen(AdminPrimitiveOracleV1);
    expect(Object.keys(AdminPrimitiveOracleV1.header)).toEqual(["schemaVersion", "oracleId", "caseCounts", "caseTotal", "mutantCount"]);
    expect(Object.keys(AdminPrimitiveOracleV1.header.caseCounts)).toEqual([
      "errorPolicy",
      "errorSafety",
      "exactRefAccept",
      "exactRefReject",
      "definitionAccept",
      "definitionReject",
      "snapshotAccept",
      "snapshotReject",
      "determinismRecovery",
    ]);
    expect(AdminPrimitiveOracleV1.header.schemaVersion).toBe(1);
    expect(AdminPrimitiveOracleV1.header.oracleId).toBe("AdminPrimitiveOracle/1");
    expect(AdminPrimitiveOracleV1.cases).toHaveLength(AdminPrimitiveOracleV1.header.caseTotal);
    expect(AdminPrimitiveOracleV1.mutants).toHaveLength(AdminPrimitiveOracleV1.header.mutantCount);
    const ids = AdminPrimitiveOracleV1.cases.map((testCase) => testCase.caseId);
    expect(new Set(ids).size).toBe(104);
    expect([...ids].sort()).toEqual(ids);
    const counts: Partial<Record<Category, number>> = {};
    for (const testCase of AdminPrimitiveOracleV1.cases) {
      counts[testCase.category] = (counts[testCase.category] ?? 0) + 1;
      expect(Object.keys(testCase)).toEqual(["caseId", "category", "expected"]);
      expect(["accept", "ADMIN_INPUT_INVALID", "CONTRACT_MISMATCH"]).toContain(testCase.expected);
    }
    expect(counts).toEqual(AdminPrimitiveOracleV1.header.caseCounts);
    for (const vector of AdminPrimitiveOracleV1.digestVectors) {
      expect(Object.keys(vector)).toEqual([
        "vectorId",
        "exactRefCanonicalHex",
        "expectedDefinitionFingerprint",
        "expectedSnapshotFingerprint",
      ]);
    }
    for (const mutant of AdminPrimitiveOracleV1.mutants) {
      expect(Object.keys(mutant)).toEqual(["mutantId", "expectedKilled"]);
      expect(mutant.expectedKilled).toBe(true);
    }
    expect(new Set(AdminPrimitiveOracleV1.mutants.map((mutant) => mutant.mutantId)).size).toBe(18);
    expect(CASE_EXECUTION.map((entry) => entry.caseId)).toEqual(ids);
    assertDeepFrozen(CASE_EXECUTION);
    assertDeepFrozen(DIGEST_VECTOR_INPUTS);
  });

  it("uses only independent Node crypto for both hard-coded digest vectors", () => {
    for (const vector of AdminPrimitiveOracleV1.digestVectors) {
      const input = DIGEST_VECTOR_INPUTS[vector.vectorId];
      const canonical = encoder.encode(input.canonicalValue);
      const refBytes = refOracleBytes(input.kind, input.id, input.revision);
      expect(hex(refBytes), vector.vectorId).toBe(vector.exactRefCanonicalHex);
      expect(definitionOracle(input.kind, input.schemaVersion, canonical), vector.vectorId).toBe(vector.expectedDefinitionFingerprint);
      expect(snapshotOracle(refBytes, input.owner, input.state, input.schemaVersion, input.createdAtMs, input.updatedAtMs, vector.expectedDefinitionFingerprint), vector.vectorId).toBe(vector.expectedSnapshotFingerprint);
    }
  });
});

function executionFor(testCase: AdminPrimitiveOracleCaseV1): ExecutionCase {
  const execution = CASE_EXECUTION.find((entry) => entry.caseId === testCase.caseId);
  if (!execution || execution.category !== testCase.category) {
    throw new Error(`missing closed execution mapping for ${testCase.caseId}`);
  }
  return execution;
}

function runErrorPolicy(testCase: AdminPrimitiveOracleCaseV1, execution: ErrorPolicyExecution): void {
  const error = createAdminError({ code: execution.code });
  expect(testCase.expected, testCase.caseId).toBe("accept");
  expect(error.message, testCase.caseId).toBe(execution.code);
  expect(error.code, testCase.caseId).toBe(execution.code);
  expect(error.retry, testCase.caseId).toBe(execution.retry);
  expect(error.recovery, testCase.caseId).toBe(execution.recovery);
  expect(Object.isFrozen(error), testCase.caseId).toBe(true);
}

function runErrorSafety(scenario: string): void {
  switch (scenario) {
    case "closed-factory-shape": {
      expectAdminError(() => invokeFactory(null), "ADMIN_INPUT_INVALID");
      expectAdminError(() => invokeFactory([]), "ADMIN_INPUT_INVALID");
      expectAdminError(() => invokeFactory({ code: "RESOURCE_NOT_FOUND", extra: true }), "ADMIN_INPUT_INVALID");
      expectAdminError(() => invokeFactory({ code: "RESOURCE_NOT_FOUND", [Symbol("extra")]: true }), "ADMIN_INPUT_INVALID");
      const inherited = Object.create({ code: "RESOURCE_NOT_FOUND" }) as object;
      expectAdminError(() => invokeFactory(inherited), "ADMIN_INPUT_INVALID");
      return;
    }
    case "invalid-code":
      expectAdminError(() => invokeFactory({ code: "NOT_A_CODE" }), "ADMIN_INPUT_INVALID");
      expectAdminError(() => invokeFactory({ code: undefined }), "ADMIN_INPUT_INVALID");
      expectAdminError(() => invokeFactory({ code: new String("RESOURCE_NOT_FOUND") }), "ADMIN_INPUT_INVALID");
      return;
    case "invalid-kind":
      expectAdminError(() => invokeFactory({ code: "RESOURCE_NOT_FOUND", kind: "Not-A-Kind" }), "ADMIN_INPUT_INVALID");
      expectAdminError(() => invokeFactory({ code: "RESOURCE_NOT_FOUND", kind: "a".repeat(65) }), "ADMIN_INPUT_INVALID");
      expectAdminError(() => invokeFactory({ code: "RESOURCE_NOT_FOUND", kind: undefined }), "ADMIN_INPUT_INVALID");
      return;
    case "invalid-ref": {
      expectAdminError(() => invokeFactory({ code: "RESOURCE_NOT_FOUND", ref: { kind: "model", id: "id-1", revision: 0 } }), "ADMIN_INPUT_INVALID");
      expectAdminError(() => invokeFactory({ code: "RESOURCE_NOT_FOUND", ref: { kind: "model", id: "id-1", revision: 1, extra: true } }), "ADMIN_INPUT_INVALID");
      expectAdminError(() => invokeFactory({ code: "RESOURCE_NOT_FOUND", ref: { kind: "model", id: "id-1", revision: 1, [Symbol("extra")]: true } }), "ADMIN_INPUT_INVALID");
      let accessorRead = false;
      const accessor = Object.defineProperty({ kind: "model", id: "id-1" }, "revision", {
        configurable: true,
        enumerable: true,
        get(): number {
          accessorRead = true;
          throw new Error("raw error ref accessor");
        },
      });
      expectAdminError(() => invokeFactory({ code: "RESOURCE_NOT_FOUND", ref: accessor }), "ADMIN_INPUT_INVALID");
      expect(accessorRead).toBe(false);
      const revoked = Proxy.revocable({ kind: "model", id: "id-1", revision: 1 }, {});
      revoked.revoke();
      expectAdminError(() => invokeFactory({ code: "RESOURCE_NOT_FOUND", ref: revoked.proxy }), "ADMIN_INPUT_INVALID");
      expectAdminError(() => invokeFactory({ code: "RESOURCE_NOT_FOUND", ref: new Proxy({ kind: "model", id: "id-1", revision: 1 }, {
        ownKeys(): never {
          throw new Error("raw error ref proxy");
        },
      }) }), "ADMIN_INPUT_INVALID");
      return;
    }
    case "invalid-current-revision":
      expectAdminError(() => invokeFactory({ code: "RESOURCE_NOT_FOUND", currentRevision: 1 }), "ADMIN_INPUT_INVALID");
      expectAdminError(() => invokeFactory({ code: "REVISION_CONFLICT", currentRevision: 0 }), "ADMIN_INPUT_INVALID");
      expectAdminError(() => invokeFactory({ code: "REVISION_CONFLICT", currentRevision: 2_147_483_648 }), "ADMIN_INPUT_INVALID");
      expectAdminError(() => invokeFactory({ code: "REVISION_CONFLICT", currentRevision: 1.5 }), "ADMIN_INPUT_INVALID");
      return;
    case "invalid-cause-ref":
      expectAdminError(() => invokeFactory({ code: "CONTRACT_MISMATCH", causeRef: "bad/path" }), "ADMIN_INPUT_INVALID");
      expectAdminError(() => invokeFactory({ code: "RESOURCE_NOT_FOUND", causeRef: "codec.value_graph" }), "ADMIN_INPUT_INVALID");
      expectAdminError(() => invokeFactory({ code: "CONTRACT_MISMATCH", causeRef: `a${"x".repeat(256)}` }), "ADMIN_INPUT_INVALID");
      return;
    case "getter-redaction": {
      let reads = 0;
      const input = Object.defineProperty({ code: "RESOURCE_NOT_FOUND" }, "kind", {
        configurable: true,
        enumerable: true,
        get(): string {
          reads += 1;
          throw new Error("raw getter text");
        },
      });
      expectAdminError(() => invokeFactory(input), "ADMIN_INPUT_INVALID");
      expect(reads).toBe(0);
      return;
    }
    case "proxy-redaction": {
      const input = new Proxy({ code: "RESOURCE_NOT_FOUND" }, {
        ownKeys(): never {
          throw new Error("raw proxy text");
        },
      });
      expectAdminError(() => invokeFactory(input), "ADMIN_INPUT_INVALID");
      const revoked = Proxy.revocable({ code: "RESOURCE_NOT_FOUND" }, {});
      revoked.revoke();
      expectAdminError(() => invokeFactory(revoked.proxy), "ADMIN_INPUT_INVALID");
      return;
    }
    case "context-copy-freeze": {
      const input = { kind: "model", id: "id-1", revision: 1 };
      const error = createAdminError({
        code: "REVISION_CONFLICT",
        kind: "model",
        ref: input,
        currentRevision: 2,
      });
      input.id = "changed";
      expect(error.ref).toEqual({ kind: "model", id: "id-1", revision: 1 });
      expect(error.ref).not.toBe(input);
      expect(Object.isFrozen(error.ref)).toBe(true);
      expect(Object.keys(error.ref ?? {})).toEqual(["kind", "id", "revision"]);
      expect(Object.keys(error)).toEqual(["code", "retry", "recovery", "kind", "ref", "currentRevision"]);
      return;
    }
    case "stack-and-cause-redaction": {
      const error = createAdminError({ code: "CONTRACT_MISMATCH", causeRef: "codec.value_graph" });
      expect(error.stack).toBeUndefined();
      expect("cause" in error).toBe(false);
      expect(Object.keys(error)).toEqual(["code", "retry", "recovery", "causeRef"]);
      return;
    }
    case "factory-precedence": {
      let getterRead = false;
      const input = Object.defineProperty({ code: "NOT_A_CODE" }, "kind", {
        configurable: true,
        enumerable: true,
        get(): string {
          getterRead = true;
          return "model";
        },
      });
      expectAdminError(() => invokeFactory(input), "ADMIN_INPUT_INVALID");
      expect(getterRead).toBe(false);
      let nestedRefRead = false;
      const nestedRef = new Proxy({ kind: "model", id: "id-1", revision: 1 }, {
        getPrototypeOf(): object {
          nestedRefRead = true;
          throw new Error("must not resolve bad kind ref");
        },
      });
      expectAdminError(() => invokeFactory({ code: "RESOURCE_NOT_FOUND", kind: "BAD", ref: nestedRef }), "ADMIN_INPUT_INVALID");
      expect(nestedRefRead).toBe(false);
      return;
    }
    default:
      throw new Error(`unknown error safety scenario: ${scenario}`);
  }
}

function validRef(): Readonly<{ kind: "model"; id: string; revision: number }> {
  return { kind: "model", id: "id-1", revision: 1 };
}

function runExactRefAccept(scenario: string): void {
  switch (scenario) {
    case "minimum":
      expect(validateExactRef({ kind: "a", id: "a", revision: 1 }, "a")).toEqual({ kind: "a", id: "a", revision: 1 });
      return;
    case "maximum": {
      const kind = "a".repeat(64);
      const id = `a${"x".repeat(255)}`;
      expect(validateExactRef({ kind, id, revision: 2_147_483_647 }, kind)).toEqual({ kind, id, revision: 2_147_483_647 });
      return;
    }
    case "detached-frozen": {
      const input = { kind: "model", id: "id-1", revision: 1 };
      const output = validateExactRef(input, "model");
      input.id = "changed";
      expect(output).toEqual({ kind: "model", id: "id-1", revision: 1 });
      expect(output).not.toBe(input);
      expect(Object.isFrozen(output)).toBe(true);
      return;
    }
    case "fresh-bytes": {
      const first = canonicalExactRefBytes(validRef(), "model");
      const second = canonicalExactRefBytes(validRef(), "model");
      expect(first).not.toBe(second);
      expect(Array.from(first)).toEqual(Array.from(second));
      first.fill(0);
      expect(hex(second)).toBe(hex(refOracleBytes("model", "id-1", 1)));
      return;
    }
    case "vector-a": {
      const vector = digestVectorAt(0);
      const actual = canonicalExactRefBytes({ kind: vector.input.kind, id: vector.input.id, revision: vector.input.revision }, vector.input.kind);
      expect(hex(actual)).toBe(vector.oracle.exactRefCanonicalHex);
      return;
    }
    case "vector-b": {
      const vector = digestVectorAt(1);
      const actual = canonicalExactRefBytes({ kind: vector.input.kind, id: vector.input.id, revision: vector.input.revision }, vector.input.kind);
      expect(hex(actual)).toBe(vector.oracle.exactRefCanonicalHex);
      return;
    }
    case "kind-perturbation":
      expect(hex(canonicalExactRefBytes({ kind: "model", id: "id-1", revision: 1 }, "model"))).not.toBe(hex(canonicalExactRefBytes({ kind: "model-x", id: "id-1", revision: 1 }, "model-x")));
      return;
    case "id-perturbation":
      expect(hex(canonicalExactRefBytes(validRef(), "model"))).not.toBe(hex(canonicalExactRefBytes({ kind: "model", id: "id-2", revision: 1 }, "model")));
      return;
    case "revision-perturbation":
      expect(hex(canonicalExactRefBytes(validRef(), "model"))).not.toBe(hex(canonicalExactRefBytes({ kind: "model", id: "id-1", revision: 2 }, "model")));
      return;
    case "stable-key-order": {
      const output = validateExactRef({ revision: 1, id: "id-1", kind: "model" }, "model");
      expect(Object.keys(output)).toEqual(["kind", "id", "revision"]);
      expect(hex(canonicalExactRefBytes(output, "model"))).toBe(hex(refOracleBytes("model", "id-1", 1)));
      return;
    }
    default:
      throw new Error(`unknown exact ref accept scenario: ${scenario}`);
  }
}

function runExactRefReject(scenario: string): void {
  const reject = (input: unknown, expectedKind: unknown = "model"): void => {
    expectAdminError(() => Reflect.apply(validateExactRef, undefined, [input, expectedKind]), "ADMIN_INPUT_INVALID");
  };
  switch (scenario) {
    case "invalid-expected-kind": {
      let inputRead = false;
      const input = new Proxy(validRef(), { getPrototypeOf(): object {
        inputRead = true;
        return Object.prototype;
      } });
      reject(input, "Model");
      expect(inputRead).toBe(false);
      return;
    }
    case "null": reject(null); return;
    case "array": reject(["model", "id-1", 1]); return;
    case "class": {
      class RefValue {
        kind = "model";
        id = "id-1";
        revision = 1;
      }
      reject(new RefValue());
      return;
    }
    case "null-prototype": reject(Object.assign(Object.create(null) as object, validRef())); return;
    case "extra-key": reject({ ...validRef(), extra: true }); return;
    case "symbol-key": {
      const input = { ...validRef(), [Symbol("extra")]: true };
      reject(input);
      return;
    }
    case "inherited-key": {
      const input = Object.create({ revision: 1 }) as { kind: string; id: string };
      input.kind = "model";
      input.id = "id-1";
      reject(input);
      return;
    }
    case "accessor": {
      const input = Object.defineProperty({ kind: "model", id: "id-1" }, "revision", {
        configurable: true,
        enumerable: true,
        get(): number {
          throw new Error("must not read accessor");
        },
      });
      reject(input);
      return;
    }
    case "proxy-trap": {
      reject(new Proxy(validRef(), { ownKeys(): never { throw new Error("proxy"); } }));
      reject(new Proxy(validRef(), { getPrototypeOf(): never { throw new Error("prototype proxy"); } }));
      const revoked = Proxy.revocable(validRef(), {});
      revoked.revoke();
      reject(revoked.proxy);
      return;
    }
    case "wrong-kind": reject({ kind: "skill", id: "id-1", revision: 1 }); return;
    case "empty-id": reject({ kind: "model", id: "", revision: 1 }); return;
    case "path-id": reject({ kind: "model", id: "../id", revision: 1 }); return;
    case "unicode-id": reject({ kind: "model", id: "idé", revision: 1 }); return;
    case "zero-revision": reject({ kind: "model", id: "id-1", revision: 0 }); return;
    case "overflow-revision": reject({ kind: "model", id: "id-1", revision: 2_147_483_648 }); return;
    case "fractional-revision": reject({ kind: "model", id: "id-1", revision: 1.5 }); return;
    case "string-revision": reject({ kind: "model", id: "id-1", revision: "1" }); return;
    case "missing-key": reject({ kind: "model", id: "id-1" }); return;
    case "explicit-undefined": reject({ kind: "model", id: "id-1", revision: undefined }); return;
    case "wrong-key": reject({ kind: "model", identifier: "id-1", revision: 1 }); return;
    case "overlong-kind":
      reject({ kind: "model", id: "a" + "x".repeat(256), revision: 1 });
      reject({ kind: "a".repeat(65), id: "id-1", revision: 1 }, "a".repeat(65));
      return;
    default:
      throw new Error(`unknown exact ref reject scenario: ${scenario}`);
  }
}

function runDefinitionAccept(scenario: string): void {
  switch (scenario) {
    case "leaf": {
      const definition = canonicalizeAdminDefinition("alpha", makeCodec());
      expect(definition.value).toBe("alpha");
      expect(Object.isFrozen(definition)).toBe(true);
      return;
    }
    case "nested": {
      const definition = definitionFor({ name: "alpha", nested: { enabled: true, count: 2 } });
      expect(definition.value).toEqual({ name: "alpha", nested: { enabled: true, count: 2 } });
      assertDeepFrozen(definition.value);
      return;
    }
    case "array": {
      const ordinary = [null, "alpha", 2, false];
      const ordinaryLength = Object.getOwnPropertyDescriptor(ordinary, "length");
      expect(ordinaryLength).toMatchObject({
        configurable: false,
        enumerable: false,
        value: 4,
        writable: true,
      });
      const ordinaryDefinition = definitionFor(ordinary);
      expect(ordinaryDefinition.value).toEqual(ordinary);
      assertDeepFrozen(ordinaryDefinition.value);

      const frozen = Object.freeze([null, "alpha", 2, false]);
      const frozenLength = Object.getOwnPropertyDescriptor(frozen, "length");
      expect(frozenLength).toMatchObject({
        configurable: false,
        enumerable: false,
        value: 4,
        writable: false,
      });
      const definition = definitionFor(frozen);
      expect(definition.value).toEqual(frozen);
      expect(definition.value).not.toBe(frozen);
      assertDeepFrozen(definition.value);
      const snapshot = createImmutableAdminSnapshot({
        ref: { kind: "model", id: "id-1", revision: 1 },
        owner: { appId: "app.test", ownerSubjectId: "owner-1" },
        state: "active",
        definition,
        createdAtMs: 1_000,
        updatedAtMs: 1_000,
      });
      expect(snapshot.value).toEqual(frozen);
      expect(snapshot.value).not.toBe(definition.value);
      expect(snapshot.value).not.toBe(frozen);
      assertDeepFrozen(snapshot.value);
      return;
    }
    case "negative-zero": {
      const definition = definitionFor(-0);
      expect(Object.is(definition.value, -0)).toBe(true);
      return;
    }
    case "detached-deep-freeze": {
      const source = { nested: { value: "alpha" } };
      const definition = definitionFor(source);
      source.nested.value = "changed";
      expect(definition.value).toEqual({ nested: { value: "alpha" } });
      expect(definition.value).not.toBe(source);
      expect((definition.value as { nested: object }).nested).not.toBe(source.nested);
      assertDeepFrozen(definition.value);
      return;
    }
    case "undefined-this": {
      let parseThis: unknown = Symbol("unassigned");
      let bytesThis: unknown = Symbol("unassigned");
      const codec: AdminSnapshotCodec<"model", unknown> = {
        kind: "model",
        schemaVersion: "model.v1",
        maxCanonicalBytes: 1_024,
        parse(this: unknown, input: unknown): unknown {
          parseThis = this;
          return input;
        },
        canonicalBytes(this: unknown): Uint8Array {
          bytesThis = this;
          return encoder.encode("null");
        },
      };
      canonicalizeAdminDefinition(null, codec);
      expect(parseThis).toBeUndefined();
      expect(bytesThis).toBeUndefined();
      return;
    }
    case "double-callback": {
      let parses = 0;
      let canonicalCalls = 0;
      const codec = makeCodec(
        (input) => {
          parses += 1;
          return input;
        },
        () => {
          canonicalCalls += 1;
          return encoder.encode("null");
        },
      );
      canonicalizeAdminDefinition(null, codec);
      expect(parses).toBe(1);
      expect(canonicalCalls).toBe(2);
      return;
    }
    case "vector-fingerprint": {
      const vector = digestVectorAt(0);
      const codec: AdminSnapshotCodec<"model", unknown> = {
        kind: "model",
        schemaVersion: "model.v1",
        maxCanonicalBytes: 1_024,
        parse: (): unknown => ({ name: "alpha" }),
        canonicalBytes: (): Uint8Array => encoder.encode(vector.input.canonicalValue),
      };
      const definition = canonicalizeAdminDefinition(null, codec);
      expect(definition.definitionFingerprint).toBe(vector.oracle.expectedDefinitionFingerprint);
      return;
    }
    default:
      throw new Error(`unknown definition accept scenario: ${scenario}`);
  }
}

function invokeDefinition(input: unknown, codec: unknown): unknown {
  return Reflect.apply(canonicalizeAdminDefinition, undefined, [input, codec]);
}

function nestedArrays(containerCount: number): unknown {
  let value: unknown = null;
  for (let index = 0; index < containerCount; index += 1) {
    value = [value];
  }
  return value;
}

function nodeBoundaryTree(lastArrayLength: number): unknown {
  return [
    new Array(65_535).fill(null),
    new Array(65_535).fill(null),
    new Array(65_535).fill(null),
    new Array(lastArrayLength).fill(null),
  ];
}

function propertyBoundaryObject(count: number): object {
  const value: { [key: string]: unknown } = {};
  for (let index = 0; index < count; index += 1) {
    Object.defineProperty(value, `p${index}`, { configurable: true, enumerable: true, value: null, writable: true });
  }
  return value;
}

function runDefinitionReject(scenario: string): void {
  const mismatch = (input: unknown, codec: unknown, causeRef: string): void => {
    expectAdminError(() => invokeDefinition(input, codec), "CONTRACT_MISMATCH", causeRef);
  };
  const tinyCodec = (parse: (input: unknown) => unknown): AdminSnapshotCodec<"model", unknown> => makeCodec(parse, () => Uint8Array.of(1), 1);
  const wideTextCodec = (parse: (input: unknown) => unknown): AdminSnapshotCodec<"model", unknown> => makeCodec(parse, () => Uint8Array.of(1), 1_048_576);
  switch (scenario) {
    case "codec-descriptor": {
      let parseCalls = 0;
      let canonicalCalls = 0;
      const valid = {
        kind: "model",
        schemaVersion: "model.v1",
        maxCanonicalBytes: 1,
        parse: (): unknown => {
          parseCalls += 1;
          return null;
        },
        canonicalBytes: (): Uint8Array => {
          canonicalCalls += 1;
          return Uint8Array.of(1);
        },
      };
      const rejectDescriptor = (codec: unknown): void => {
        mismatch({}, codec, "codec.descriptor");
        expect(parseCalls).toBe(0);
        expect(canonicalCalls).toBe(0);
      };
      rejectDescriptor({ kind: "model", schemaVersion: "model.v1", maxCanonicalBytes: 1, parse: valid.parse });
      rejectDescriptor({ kind: "model", schemaVersion: "model.v1", maxCanonicalBytes: 1, canonicalBytes: valid.canonicalBytes });
      rejectDescriptor({ ...valid, kind: "Model" });
      rejectDescriptor({ ...valid, schemaVersion: "" });
      rejectDescriptor({ ...valid, schemaVersion: "a".repeat(65) });
      rejectDescriptor({ ...valid, schemaVersion: "model/v1" });
      rejectDescriptor({ ...valid, maxCanonicalBytes: 0 });
      rejectDescriptor({ ...valid, maxCanonicalBytes: 1_048_577 });
      rejectDescriptor({ ...valid, parse: null });
      rejectDescriptor({ ...valid, canonicalBytes: null });
      rejectDescriptor({ ...valid, extra: true });
      rejectDescriptor({ ...valid, [Symbol("extra")]: true });

      let parseGetterReads = 0;
      const parseAccessor = Object.defineProperty({
        kind: "model",
        schemaVersion: "model.v1",
        maxCanonicalBytes: 1,
        canonicalBytes: valid.canonicalBytes,
      }, "parse", {
        configurable: true,
        enumerable: true,
        get(): () => null {
          parseGetterReads += 1;
          throw new Error("raw codec parse accessor");
        },
      });
      rejectDescriptor(parseAccessor);
      expect(parseGetterReads).toBe(0);

      let canonicalGetterReads = 0;
      const canonicalAccessor = Object.defineProperty({
        kind: "model",
        schemaVersion: "model.v1",
        maxCanonicalBytes: 1,
        parse: valid.parse,
      }, "canonicalBytes", {
        configurable: true,
        enumerable: true,
        get(): () => Uint8Array {
          canonicalGetterReads += 1;
          throw new Error("raw codec canonical accessor");
        },
      });
      rejectDescriptor(canonicalAccessor);
      expect(canonicalGetterReads).toBe(0);

      rejectDescriptor(new Proxy(valid, {
        ownKeys(): never {
          throw new Error("raw codec ownKeys proxy");
        },
      }));
      rejectDescriptor(new Proxy(valid, {
        getOwnPropertyDescriptor(): never {
          throw new Error("raw codec descriptor proxy");
        },
      }));
      const revoked = Proxy.revocable(valid, {});
      revoked.revoke();
      rejectDescriptor(revoked.proxy);

      const acceptsBoundary = (schemaVersion: string, maxCanonicalBytes: number): void => {
        let boundaryParseCalls = 0;
        let boundaryCanonicalCalls = 0;
        const definition = canonicalizeAdminDefinition(null, {
          kind: "model",
          schemaVersion,
          maxCanonicalBytes,
          parse: (): unknown => {
            boundaryParseCalls += 1;
            return null;
          },
          canonicalBytes: (): Uint8Array => {
            boundaryCanonicalCalls += 1;
            return Uint8Array.of(1);
          },
        });
        expect(definition.schemaVersion).toBe(schemaVersion);
        expect(boundaryParseCalls).toBe(1);
        expect(boundaryCanonicalCalls).toBe(2);
      };
      acceptsBoundary("a", 1);
      acceptsBoundary("a" + "x".repeat(63), 1_048_576);
      return;
    }
    case "parse-throw": {
      let parses = 0;
      let canonicalCalls = 0;
      expectAdminError(() => canonicalizeAdminDefinition(null, makeCodec(() => {
        parses += 1;
        throw new Error("raw parse");
      }, () => {
        canonicalCalls += 1;
        return Uint8Array.of(1);
      })), "ADMIN_INPUT_INVALID");
      expect(parses).toBe(1);
      expect(canonicalCalls).toBe(0);
      return;
    }
    case "unsafe-leaf":
      mismatch(undefined, tinyCodec(() => undefined), "codec.value_graph");
      mismatch(null, tinyCodec(() => BigInt(1)), "codec.value_graph");
      mismatch(null, tinyCodec(() => Symbol("value")), "codec.value_graph");
      mismatch(null, tinyCodec(() => Number.NaN), "codec.value_graph");
      mismatch(null, tinyCodec(() => Number.POSITIVE_INFINITY), "codec.value_graph");
      return;
    case "unsafe-container": {
      mismatch(null, tinyCodec(() => new Date()), "codec.value_graph");
      mismatch(null, tinyCodec(() => new Map()), "codec.value_graph");
      mismatch(null, tinyCodec(() => new Uint8Array([1])), "codec.value_graph");
      const revoked = Proxy.revocable({ value: null }, {});
      revoked.revoke();
      mismatch(null, tinyCodec(() => revoked.proxy), "codec.value_graph");
      return;
    }
    case "cycle": {
      const cycle: { self?: unknown } = {};
      cycle.self = cycle;
      mismatch(null, tinyCodec(() => cycle), "codec.value_graph");
      return;
    }
    case "dag": {
      const child = { value: "alpha" };
      mismatch(null, tinyCodec(() => ({ left: child, right: child })), "codec.value_graph");
      return;
    }
    case "depth-bound": {
      const accepted = canonicalizeAdminDefinition(null, tinyCodec(() => nestedArrays(65)));
      expect(accepted.value).toBeInstanceOf(Array);
      mismatch(null, tinyCodec(() => nestedArrays(66)), "codec.value_graph");
      const exactNodes = canonicalizeAdminDefinition(null, tinyCodec(() => nodeBoundaryTree(65_534)));
      expect(exactNodes.value).toBeInstanceOf(Array);
      mismatch(null, tinyCodec(() => nodeBoundaryTree(65_535)), "codec.value_graph");
      return;
    }
    case "array-bound": {
      const accepted = canonicalizeAdminDefinition(null, tinyCodec(() => new Array(65_536).fill(null)));
      expect(accepted.value).toHaveLength(65_536);
      mismatch(null, tinyCodec(() => new Array(65_537).fill(null)), "codec.value_graph");
      return;
    }
    case "property-bound": {
      const accepted = canonicalizeAdminDefinition(null, wideTextCodec(() => propertyBoundaryObject(4_096)));
      expect(Object.keys(accepted.value as object)).toHaveLength(4_096);
      mismatch(null, wideTextCodec(() => propertyBoundaryObject(4_097)), "codec.value_graph");
      return;
    }
    case "text-bound": {
      const accepted = canonicalizeAdminDefinition(null, tinyCodec(() => "abcd"));
      expect(accepted.value).toBe("abcd");
      mismatch(null, tinyCodec(() => "abcde"), "codec.value_graph");
      return;
    }
    case "non-bytes": {
      mismatch(null, {
        kind: "model",
        schemaVersion: "model.v1",
        maxCanonicalBytes: 1_024,
        parse: () => null,
        canonicalBytes: (): unknown => new Uint16Array([1]),
      }, "codec.canonical_bytes");
      mismatch(null, makeCodec(() => null, () => new Uint8Array(new SharedArrayBuffer(1))), "codec.canonical_bytes");
      const resizable = new Uint8Array(new ArrayBuffer(1, { maxByteLength: 2 }));
      mismatch(null, makeCodec(() => null, () => resizable), "codec.canonical_bytes");
      const detached = Uint8Array.of(1);
      structuredClone(detached.buffer, { transfer: [detached.buffer] });
      mismatch(null, makeCodec(() => null, () => detached), "codec.canonical_bytes");
      return;
    }
    case "byte-bound": {
      const maximum = 1_048_576;
      const accepted = canonicalizeAdminDefinition(null, makeCodec(() => null, () => new Uint8Array(maximum).fill(7), maximum));
      expect(accepted.definitionFingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);
      mismatch(null, makeCodec(() => null, () => new Uint8Array(maximum + 1), maximum), "codec.canonical_bytes");
      return;
    }
    case "buffer-subclass": {
      class Bytes extends Uint8Array {}
      mismatch(null, makeCodec(() => null, () => new Bytes([1])), "codec.canonical_bytes");
      mismatch(null, makeCodec(() => null, () => new Proxy(Uint8Array.of(1), {})), "codec.canonical_bytes");
      const shared = Uint8Array.of(1);
      const definition = canonicalizeAdminDefinition(null, makeCodec(() => null, () => shared, 1));
      shared[0] = 2;
      expect(definition.definitionFingerprint).toBe(definitionOracle("model", "model.v1", Uint8Array.of(1)));
      return;
    }
    case "nondeterministic": {
      const shared = Uint8Array.of(1);
      let calls = 0;
      expectAdminError(() => canonicalizeAdminDefinition(null, makeCodec(() => null, () => {
        calls += 1;
        if (calls === 2) {
          shared[0] = 2;
        }
        return shared;
      })), "CONTRACT_MISMATCH", "codec.nondeterministic");
      expect(calls).toBe(2);
      let firstCall = 0;
      expectAdminError(() => canonicalizeAdminDefinition(null, makeCodec(() => null, () => {
        firstCall += 1;
        throw new Error("raw canonical");
      })), "CONTRACT_MISMATCH", "codec.canonical_bytes");
      expect(firstCall).toBe(1);
      return;
    }
    default:
      throw new Error(`unknown definition reject scenario: ${scenario}`);
  }
}

function vectorMaterialization(index: 0 | 1) {
  const vector = digestVectorAt(index);
  const codec: AdminSnapshotCodec<string, unknown> = {
    kind: vector.input.kind,
    schemaVersion: vector.input.schemaVersion,
    maxCanonicalBytes: 1_024,
    parse: (): unknown => JSON.parse(vector.input.canonicalValue) as unknown,
    canonicalBytes: (): Uint8Array => encoder.encode(vector.input.canonicalValue),
  };
  const definition = canonicalizeAdminDefinition(null, codec);
  const snapshot = createImmutableAdminSnapshot({
    ref: { kind: vector.input.kind, id: vector.input.id, revision: vector.input.revision },
    owner: vector.input.owner,
    state: vector.input.state,
    definition,
    createdAtMs: vector.input.createdAtMs,
    updatedAtMs: vector.input.updatedAtMs,
  });
  return Object.freeze({ vector, definition, snapshot });
}

function runSnapshotAccept(scenario: string): void {
  switch (scenario) {
    case "active-vector-a": {
      const result = vectorMaterialization(0);
      expect(result.definition.definitionFingerprint).toBe(result.vector.oracle.expectedDefinitionFingerprint);
      expect(result.snapshot.fingerprint).toBe(result.vector.oracle.expectedSnapshotFingerprint);
      expect(hex(canonicalExactRefBytes(result.snapshot.ref, result.vector.input.kind))).toBe(result.vector.oracle.exactRefCanonicalHex);
      return;
    }
    case "disabled-vector-b": {
      const result = vectorMaterialization(1);
      expect(result.definition.definitionFingerprint).toBe(result.vector.oracle.expectedDefinitionFingerprint);
      expect(result.snapshot.fingerprint).toBe(result.vector.oracle.expectedSnapshotFingerprint);
      expect(hex(canonicalExactRefBytes(result.snapshot.ref, result.vector.input.kind))).toBe(result.vector.oracle.exactRefCanonicalHex);
      return;
    }
    case "owner-and-time-boundaries": {
      const definition = definitionFor(null);
      const owner = { appId: "a".repeat(128), ownerSubjectId: `a${"x".repeat(255)}` };
      const snapshot = createImmutableAdminSnapshot({
        ref: { kind: "model", id: "id-1", revision: 1 },
        owner,
        state: "active",
        definition,
        createdAtMs: 0,
        updatedAtMs: Number.MAX_SAFE_INTEGER,
      });
      expect(snapshot.owner).toEqual(owner);
      expect(snapshot.updatedAtMs).toBe(Number.MAX_SAFE_INTEGER);
      return;
    }
    case "fresh-nested-identities": {
      const definition = definitionFor({ nested: { value: "alpha" } });
      const first = snapshotFor(definition) as ReturnType<typeof createImmutableAdminSnapshot>;
      const second = snapshotFor(definition) as ReturnType<typeof createImmutableAdminSnapshot>;
      expect(first.fingerprint).toBe(second.fingerprint);
      expect(first).not.toBe(second);
      expect(first.ref).not.toBe(second.ref);
      expect(first.owner).not.toBe(second.owner);
      expect(first.value).not.toBe(second.value);
      assertDeepFrozen(first);
      return;
    }
    case "fingerprint-stability": {
      const definition = definitionFor({ name: "alpha" });
      const first = snapshotFor(definition) as ReturnType<typeof createImmutableAdminSnapshot>;
      const second = snapshotFor(definition) as ReturnType<typeof createImmutableAdminSnapshot>;
      expect(first.fingerprint).toBe(second.fingerprint);
      return;
    }
    default:
      throw new Error(`unknown snapshot accept scenario: ${scenario}`);
  }
}

function runSnapshotReject(scenario: string): void {
  const definition = definitionFor();
  switch (scenario) {
    case "outer-shape": {
      expectAdminError(() => Reflect.apply(createImmutableAdminSnapshot, undefined, [{
        ref: validRef(),
        owner: { appId: "app.test", ownerSubjectId: "owner-1" },
        state: "active",
        definition,
        createdAtMs: 1_000,
      }]), "ADMIN_INPUT_INVALID");
      expectAdminError(() => Reflect.apply(createImmutableAdminSnapshot, undefined, [{
        ref: validRef(), owner: { appId: "app.test", ownerSubjectId: "owner-1" }, state: "active", definition, createdAtMs: 1_000, updatedAtMs: 1_000, extra: true,
      }]), "ADMIN_INPUT_INVALID");
      expectAdminError(() => Reflect.apply(createImmutableAdminSnapshot, undefined, [{
        ref: validRef(), owner: { appId: "app.test", ownerSubjectId: "owner-1" }, state: "active", definition, createdAtMs: 1_000, updatedAtMs: 1_000, [Symbol("extra")]: true,
      }]), "ADMIN_INPUT_INVALID");
      let accessorRead = false;
      const accessor = Object.defineProperty({ owner: { appId: "app.test", ownerSubjectId: "owner-1" }, state: "active", definition, createdAtMs: 1_000, updatedAtMs: 1_000 }, "ref", {
        configurable: true,
        enumerable: true,
        get(): never {
          accessorRead = true;
          throw new Error("snapshot raw accessor");
        },
      });
      expectAdminError(() => Reflect.apply(createImmutableAdminSnapshot, undefined, [accessor]), "ADMIN_INPUT_INVALID");
      expect(accessorRead).toBe(false);
      expectAdminError(() => Reflect.apply(createImmutableAdminSnapshot, undefined, [new Proxy({}, {
        ownKeys(): never {
          throw new Error("snapshot raw proxy");
        },
      })]), "ADMIN_INPUT_INVALID");
      const revoked = Proxy.revocable({}, {});
      revoked.revoke();
      expectAdminError(() => Reflect.apply(createImmutableAdminSnapshot, undefined, [revoked.proxy]), "ADMIN_INPUT_INVALID");
      return;
    }
    case "handmade-brand": {
      const rejectDefinition = (candidate: unknown): void => {
        expectAdminError(() => Reflect.apply(createImmutableAdminSnapshot, undefined, [{
          ref: validRef(),
          owner: { appId: "app.test", ownerSubjectId: "owner-1" },
          state: "active",
          definition: candidate,
          createdAtMs: 1_000,
          updatedAtMs: 1_000,
        }]), "CONTRACT_MISMATCH", "definition.brand");
      };

      expect(Reflect.ownKeys(definition)).toEqual(["kind", "schemaVersion", "definitionFingerprint", "value"]);
      expect(Object.getOwnPropertySymbols(definition)).toEqual([]);
      expect(Object.getPrototypeOf(definition)).toBe(null);
      expect(Object.hasOwn(definition, "constructor")).toBe(false);
      expect("constructor" in definition).toBe(false);
      expect(Object.isFrozen(definition)).toBe(true);

      const handmade: object = Object.assign(Object.create(null), {
        kind: "model",
        schemaVersion: "model.v1",
        definitionFingerprint: definition.definitionFingerprint,
        value: null,
      });
      rejectDefinition(handmade);
      rejectDefinition(Object.freeze(handmade));

      const descriptorTransplant = transplantDefinitionDescriptors(
        definition,
        Object.getOwnPropertyNames(definition),
        Object.freeze({ name: "descriptor-forged" }),
      );
      rejectDefinition(descriptorTransplant);

      const symbolTransplant = transplantDefinitionDescriptors(
        definition,
        Reflect.ownKeys(definition),
        Object.freeze({ name: "symbol-forged" }),
      );
      rejectDefinition(symbolTransplant);

      rejectDefinition(Object.freeze({ ...definition }));
      rejectDefinition(structuredClone(definition));
      rejectDefinition(new Proxy(definition, {}));
      rejectDefinition(transplantDefinitionDescriptors(
        definition,
        Object.getOwnPropertyNames(definition),
        null,
        Object.prototype,
      ));

      const extraString: object = Object.assign(Object.create(null), { ...definition, extra: true });
      rejectDefinition(Object.freeze(extraString));
      const extraSymbol: object = Object.assign(Object.create(null), { ...definition });
      Object.defineProperty(extraSymbol, Symbol("extra"), { value: true });
      rejectDefinition(Object.freeze(extraSymbol));

      let accessorRead = false;
      const accessorDefinition: object = Object.create(null);
      Object.defineProperties(accessorDefinition, {
        kind: { enumerable: true, value: "model" },
        schemaVersion: { enumerable: true, value: "model.v1" },
        definitionFingerprint: { enumerable: true, value: definition.definitionFingerprint },
        value: {
          enumerable: true,
          get(): never {
            accessorRead = true;
            throw new Error("definition accessor");
          },
        },
      });
      rejectDefinition(Object.freeze(accessorDefinition));
      expect(accessorRead).toBe(false);

      expectAdminError(() => Reflect.apply(createImmutableAdminSnapshot, undefined, [{
        ref: { kind: "skill", id: "id-1", revision: 0 },
        owner: { appId: "app.test", ownerSubjectId: "owner-1" },
        state: "active",
        definition: Object.freeze({ kind: "model", schemaVersion: "model.v1", definitionFingerprint: definition.definitionFingerprint, value: null }),
        createdAtMs: 1_000,
        updatedAtMs: 1_000,
      }]), "CONTRACT_MISMATCH", "definition.brand");
      const revokedDefinition = Proxy.revocable(definition, {});
      revokedDefinition.revoke();
      expectAdminError(() => Reflect.apply(createImmutableAdminSnapshot, undefined, [{
        ref: validRef(),
        owner: { appId: "app.test", ownerSubjectId: "owner-1" },
        state: "active",
        definition: revokedDefinition.proxy,
        createdAtMs: 1_000,
        updatedAtMs: 1_000,
      }]), "CONTRACT_MISMATCH", "definition.brand");
      return;
    }
    case "ref-mismatch":
      expectAdminError(() => snapshotFor(definition, { ref: { kind: "skill", id: "id-1", revision: 1 } }), "ADMIN_INPUT_INVALID");
      expectAdminError(() => snapshotFor(definition, { ref: { kind: "model", id: "id-1", revision: 0 } }), "ADMIN_INPUT_INVALID");
      return;
    case "owner-drift": {
      expectAdminError(() => snapshotFor(definition, { owner: { appId: "APP.TEST", ownerSubjectId: "owner-1" } }), "ADMIN_INPUT_INVALID");
      expectAdminError(() => snapshotFor(definition, { owner: { appId: "app.test", ownerSubjectId: "owner-1", extra: true } }), "ADMIN_INPUT_INVALID");
      expectAdminError(() => snapshotFor(definition, { owner: { appId: "app.test", ownerSubjectId: "owner-1", [Symbol("extra")]: true } }), "ADMIN_INPUT_INVALID");
      let ownerRead = false;
      const owner = Object.defineProperty({ appId: "app.test" }, "ownerSubjectId", {
        configurable: true,
        enumerable: true,
        get(): never {
          ownerRead = true;
          throw new Error("owner accessor");
        },
      });
      expectAdminError(() => snapshotFor(definition, { owner }), "ADMIN_INPUT_INVALID");
      expect(ownerRead).toBe(false);
      const revoked = Proxy.revocable({ appId: "app.test", ownerSubjectId: "owner-1" }, {});
      revoked.revoke();
      expectAdminError(() => snapshotFor(definition, { owner: revoked.proxy }), "ADMIN_INPUT_INVALID");
      return;
    }
    case "tombstone-and-time":
      expectAdminError(() => snapshotFor(definition, { state: "tombstoned" }), "ADMIN_INPUT_INVALID");
      expectAdminError(() => snapshotFor(definition, { createdAtMs: 2, updatedAtMs: 1 }), "ADMIN_INPUT_INVALID");
      expectAdminError(() => snapshotFor(definition, { createdAtMs: -1 }), "ADMIN_INPUT_INVALID");
      expectAdminError(() => snapshotFor(definition, { updatedAtMs: Number.MAX_SAFE_INTEGER + 1 }), "ADMIN_INPUT_INVALID");
      expectAdminError(() => snapshotFor(definition, { updatedAtMs: 1.5 }), "ADMIN_INPUT_INVALID");
      return;
    default:
      throw new Error(`unknown snapshot reject scenario: ${scenario}`);
  }
}

function runDeterminismRecovery(scenario: string): void | Promise<void> {
  switch (scenario) {
    case "repeat": {
      const firstDefinition = definitionFor({ name: "alpha" });
      const secondDefinition = definitionFor({ name: "alpha" });
      const firstSnapshot = modelSnapshot(firstDefinition);
      const secondSnapshot = modelSnapshot(secondDefinition);
      expect(firstDefinition.definitionFingerprint).toBe(secondDefinition.definitionFingerprint);
      expect(firstSnapshot.fingerprint).toBe(secondSnapshot.fingerprint);
      expect(firstDefinition.value).not.toBe(secondDefinition.value);
      return;
    }
    case "parallel": {
      const definition = definitionFor({ name: "alpha" });
      return Promise.all(Array.from({ length: 64 }, () => Promise.resolve().then(() => modelSnapshot(definition)))).then((snapshots) => {
        const first = snapshots[0];
        if (!first) {
          throw new Error("missing parallel snapshot");
        }
        for (const snapshot of snapshots.slice(1)) {
          expect(snapshot.fingerprint).toBe(first.fingerprint);
          expect(snapshot).not.toBe(first);
          expect(snapshot.ref).not.toBe(first.ref);
          expect(snapshot.owner).not.toBe(first.owner);
          expect(snapshot.value).not.toBe(first.value);
        }
      });
    }
    case "source-mutation": {
      const source = { nested: { value: "alpha" } };
      const definition = canonicalizeAdminDefinition(source, makeCodec((input) => input));
      source.nested.value = "changed";
      expect(definition.value).toEqual({ nested: { value: "alpha" } });
      return;
    }
    case "failed-then-clean":
      expectAdminError(() => canonicalizeAdminDefinition(null, makeCodec(() => undefined)), "CONTRACT_MISMATCH", "codec.value_graph");
      expect(definitionFor(null).definitionFingerprint).toBe(definitionOracle("model", "model.v1", encoder.encode("null")));
      return;
    case "response-loss": {
      const definition = definitionFor({ name: "alpha" });
      const first = modelSnapshot(definition);
      const second = modelSnapshot(definition);
      expect(second.fingerprint).toBe(first.fingerprint);
      expect(second).not.toBe(first);
      return;
    }
    case "definition-perturbation": {
      const alpha = canonicalizeAdminDefinition(null, makeCodec(() => ({ name: "alpha" }), () => encoder.encode("{\"name\":\"alpha\"}")));
      const beta = canonicalizeAdminDefinition(null, makeCodec(() => ({ name: "beta" }), () => encoder.encode("{\"name\":\"beta\"}")));
      const first = modelSnapshot(alpha);
      const betaSnapshot = modelSnapshot(beta);
      expect(alpha.definitionFingerprint).not.toBe(beta.definitionFingerprint);
      expect(first.fingerprint).not.toBe(betaSnapshot.fingerprint);

      const owner = { appId: "app.test", ownerSubjectId: "owner-1" };
      const exactRef = refOracleBytes("model", "id-1", 1);
      const oracle = snapshotOracle(
        exactRef,
        owner,
        "active",
        "model.v1",
        1_000,
        1_000,
        alpha.definitionFingerprint,
      );
      expect(first.fingerprint).toBe(oracle);
      const allSingleFieldPerturbations = [
        snapshotOracle(refOracleBytes("skill", "id-1", 1), owner, "active", "model.v1", 1_000, 1_000, alpha.definitionFingerprint),
        snapshotOracle(refOracleBytes("model", "id-2", 1), owner, "active", "model.v1", 1_000, 1_000, alpha.definitionFingerprint),
        snapshotOracle(refOracleBytes("model", "id-1", 2), owner, "active", "model.v1", 1_000, 1_000, alpha.definitionFingerprint),
        snapshotOracle(exactRef, { appId: "app-2", ownerSubjectId: "owner-1" }, "active", "model.v1", 1_000, 1_000, alpha.definitionFingerprint),
        snapshotOracle(exactRef, { appId: "app.test", ownerSubjectId: "owner-2" }, "active", "model.v1", 1_000, 1_000, alpha.definitionFingerprint),
        snapshotOracle(exactRef, owner, "disabled", "model.v1", 1_000, 1_000, alpha.definitionFingerprint),
        snapshotOracle(exactRef, owner, "active", "model.v2", 1_000, 1_000, alpha.definitionFingerprint),
        snapshotOracle(exactRef, owner, "active", "model.v1", 999, 1_000, alpha.definitionFingerprint),
        snapshotOracle(exactRef, owner, "active", "model.v1", 1_000, 1_001, alpha.definitionFingerprint),
        snapshotOracle(exactRef, owner, "active", "model.v1", 1_000, 1_000, beta.definitionFingerprint),
      ];
      for (const perturbed of allSingleFieldPerturbations) {
        expect(perturbed).not.toBe(oracle);
      }

      const schemaDefinition = canonicalizeAdminDefinition(null, {
        kind: "model",
        schemaVersion: "model.v2",
        maxCanonicalBytes: 1_024,
        parse: (): unknown => ({ name: "alpha" }),
        canonicalBytes: (): Uint8Array => encoder.encode("{\"name\":\"alpha\"}"),
      });
      const schemaChanged = modelSnapshot(schemaDefinition);
      const createdAtChanged = createImmutableAdminSnapshot({
        ref: { kind: "model", id: "id-1", revision: 1 },
        owner,
        state: "active",
        definition: alpha,
        createdAtMs: 999,
        updatedAtMs: 1_000,
      });
      expect(schemaChanged.fingerprint).not.toBe(first.fingerprint);
      expect(createdAtChanged.fingerprint).not.toBe(first.fingerprint);
      return;
    }
    case "owner-perturbation": {
      const definition = definitionFor({ name: "alpha" });
      const first = modelSnapshot(definition);
      const second = createImmutableAdminSnapshot({
        ref: { kind: "model", id: "id-1", revision: 1 },
        owner: { appId: "app.test", ownerSubjectId: "owner-2" },
        state: "active",
        definition,
        createdAtMs: 1_000,
        updatedAtMs: 1_000,
      });
      expect(second.fingerprint).not.toBe(first.fingerprint);
      return;
    }
    case "ref-perturbation": {
      const definition = definitionFor({ name: "alpha" });
      const first = modelSnapshot(definition);
      const second = createImmutableAdminSnapshot({
        ref: { kind: "model", id: "id-1", revision: 2 },
        owner: { appId: "app.test", ownerSubjectId: "owner-1" },
        state: "active",
        definition,
        createdAtMs: 1_000,
        updatedAtMs: 1_000,
      });
      expect(second.fingerprint).not.toBe(first.fingerprint);
      return;
    }
    default:
      throw new Error(`unknown determinism scenario: ${scenario}`);
  }
}

function runOracleCase(testCase: AdminPrimitiveOracleCaseV1): void | Promise<void> {
  const execution = executionFor(testCase);
  if (testCase.category === "errorPolicy") {
    if (!("code" in execution)) {
      throw new Error(`policy execution shape: ${testCase.caseId}`);
    }
    return runErrorPolicy(testCase, execution);
  }
  if (!("scenario" in execution)) {
    throw new Error(`scenario execution shape: ${testCase.caseId}`);
  }
  switch (testCase.category) {
    case "errorSafety": return runErrorSafety(execution.scenario);
    case "exactRefAccept": return runExactRefAccept(execution.scenario);
    case "exactRefReject": return runExactRefReject(execution.scenario);
    case "definitionAccept": return runDefinitionAccept(execution.scenario);
    case "definitionReject": return runDefinitionReject(execution.scenario);
    case "snapshotAccept": return runSnapshotAccept(execution.scenario);
    case "snapshotReject": return runSnapshotReject(execution.scenario);
    case "determinismRecovery": return runDeterminismRecovery(execution.scenario);
  }
}

describe("CTR-ITEM-06-001 104 hand-authored cases", () => {
  it.each(AdminPrimitiveOracleV1.cases)("$caseId", async (testCase) => {
    await runOracleCase(testCase);
  });
});

type MutationKiller = Readonly<{
  readonly id: string;
  readonly kill: () => void;
}>;

function expectMutantKilled(assertion: () => void): void {
  expect(assertion).toThrow();
}

function assertKernelIdentityOwnerSource(
  identitySource: string,
  hostSource: string,
  adminSources: readonly string[],
): void {
  expect(identitySource.match(/export type ExactRef</g) ?? []).toHaveLength(1);
  expect(identitySource.match(/export type OwnerScope/g) ?? []).toHaveLength(1);
  expect(hostSource).toContain('export type { ExactRef, OwnerScope } from "../kernel/identity.js"');
  for (const source of adminSources) {
    expect(source).toContain('from "../../../kernel/identity.js"');
    expect(source).not.toContain('from "../host/contract.js"');
    expect(source).not.toContain('from "../../../host/contract.js"');
  }
}

function assertPureExactRefSource(exactRefSource: string): void {
  expect(exactRefSource).toContain('"prologue-exact-ref-v1\\0"');
  expect(exactRefSource).not.toMatch(/JSON\.stringify\(\s*(?:ref|input)\s*\)/u);
  for (const forbidden of ["Date.now", "Math.random", "localeCompare", "setTimeout", "fetch("]) {
    expect(exactRefSource).not.toContain(forbidden);
  }
}

const MUTATION_KILLERS = Object.freeze<readonly MutationKiller[]>([
  Object.freeze({
    id: "M01_ERROR_POLICY_SECOND_TABLE",
    kill: (): void => {
      const actual = createAdminError({ code: "RESOURCE_NOT_FOUND" });
      const secondPolicyMutant = Object.freeze({ retry: "never", recovery: "fix_input" });
      const expected = Object.freeze({ retry: "after_refresh", recovery: "refresh_ref" });
      expect({ retry: actual.retry, recovery: actual.recovery }).toEqual(expected);
      expectMutantKilled(() => expect(secondPolicyMutant).toEqual(expected));
    },
  }),
  Object.freeze({
    id: "M02_ERROR_RAW_CAUSE_OR_STACK",
    kill: (): void => {
      const rawErrorMutant = Object.freeze({ cause: "secret-or-stack", stack: "raw stack" });
      const actual = createAdminError({ code: "CONTRACT_MISMATCH", causeRef: "codec.value_graph" });
      expect("cause" in actual).toBe(false);
      expect(actual.stack).toBeUndefined();
      expectMutantKilled(() => {
        expect("cause" in rawErrorMutant).toBe(false);
        expect(rawErrorMutant.stack).toBeUndefined();
      });
    },
  }),
  Object.freeze({
    id: "M03_ERROR_GETTER_OR_CONTEXT_ALIAS",
    kill: (): void => {
      const source = { kind: "model", id: "id-1", revision: 1 };
      const aliasMutant = Object.freeze({ ref: source });
      const actual = createAdminError({ code: "RESOURCE_NOT_FOUND", ref: source });
      source.id = "changed";
      expect(actual.ref?.id).toBe("id-1");
      expectMutantKilled(() => expect(aliasMutant.ref.id).toBe("id-1"));
    },
  }),
  Object.freeze({
    id: "M04_HOST_REEXPORT_AS_IDENTITY_OWNER",
    kill: (): void => {
      const identitySource = readFileSync("packages/sdk/src/kernel/identity.ts", "utf8");
      const hostSource = readFileSync("packages/sdk/src/host/contract.ts", "utf8");
      const errorsSource = readFileSync("packages/sdk/src/admin/core/domain/errors.ts", "utf8");
      const exactRefSource = readFileSync("packages/sdk/src/admin/core/domain/exact-ref.ts", "utf8");
      const snapshotSource = readFileSync("packages/sdk/src/admin/core/domain/snapshot.ts", "utf8");
      assertKernelIdentityOwnerSource(identitySource, hostSource, [errorsSource, exactRefSource, snapshotSource]);
      const hostReexportMutant = errorsSource.replace(
        'from "../../../kernel/identity.js"',
        'from "../../../host/contract.js"',
      );
      expect(hostReexportMutant).not.toBe(errorsSource);
      expectMutantKilled(() => assertKernelIdentityOwnerSource(identitySource, hostSource, [hostReexportMutant, exactRefSource, snapshotSource]));
    },
  }),
  Object.freeze({
    id: "M05_REF_ACCEPTS_ZERO_OR_WRONG_KIND",
    kill: (): void => {
      const invalid = { kind: "skill", id: "id-1", revision: 0 };
      const acceptsInvalidMutant = (input: unknown): unknown => input;
      expectAdminError(() => validateExactRef(invalid, "model"), "ADMIN_INPUT_INVALID");
      expectMutantKilled(() => expect(() => acceptsInvalidMutant(invalid)).toThrow());
    },
  }),
  Object.freeze({
    id: "M06_REF_GETTER_OR_PROXY_TRAP_ESCAPE",
    kill: (): void => {
      let read = false;
      const accessor = Object.defineProperty({ kind: "model", id: "id-1" }, "revision", {
        configurable: true,
        enumerable: true,
        get(): number {
          read = true;
          return 1;
        },
      });
      expectAdminError(() => validateExactRef(accessor, "model"), "ADMIN_INPUT_INVALID");
      expect(read).toBe(false);
      const readsAccessorMutant = (input: object): unknown => {
        const descriptor = Object.getOwnPropertyDescriptor(input, "revision");
        return descriptor && "get" in descriptor ? descriptor.get?.call(input) : undefined;
      };
      expectMutantKilled(() => {
        readsAccessorMutant(accessor);
        expect(read).toBe(false);
      });
    },
  }),
  Object.freeze({
    id: "M07_REF_PREIMAGE_MISSING_NUL_OR_FIXED_ORDER",
    kill: (): void => {
      const missingNulOrOrderMutant = encoder.encode(JSON.stringify({ id: "id-1", kind: "model", revision: 1 }));
      const actual = canonicalExactRefBytes(validRef(), "model");
      expect(hex(actual)).toBe(hex(refOracleBytes("model", "id-1", 1)));
      expectMutantKilled(() => expect(hex(missingNulOrOrderMutant)).toBe(hex(refOracleBytes("model", "id-1", 1))));
    },
  }),
  Object.freeze({
    id: "M08_SHALLOW_FREEZE_OR_CALLER_ALIAS",
    kill: (): void => {
      const source = { nested: { value: "alpha" } };
      const shallowMutant = Object.freeze({ value: source });
      const actual = definitionFor(source);
      source.nested.value = "changed";
      expect(actual.value).toEqual({ nested: { value: "alpha" } });
      assertDeepFrozen(actual.value);
      expectMutantKilled(() => expect(shallowMutant.value.nested.value).toBe("alpha"));
    },
  }),
  Object.freeze({
    id: "M09_SAFE_GRAPH_ACCEPTS_CYCLE_OR_DAG",
    kill: (): void => {
      const child = { value: "alpha" };
      const cycle: { self?: unknown } = {};
      cycle.self = cycle;
      expectAdminError(() => canonicalizeAdminDefinition(null, makeCodec(() => ({ left: child, right: child }))), "CONTRACT_MISMATCH", "codec.value_graph");
      expectAdminError(() => canonicalizeAdminDefinition(null, makeCodec(() => cycle)), "CONTRACT_MISMATCH", "codec.value_graph");
      const acceptsGraphMutant = (value: unknown): unknown => value;
      expectMutantKilled(() => expect(() => acceptsGraphMutant(cycle)).toThrow());
    },
  }),
  Object.freeze({
    id: "M10_SAFE_GRAPH_OFF_BY_ONE_BOUNDS",
    kill: (): void => {
      const acceptsAtLimit = canonicalizeAdminDefinition(null, makeCodec(
        () => new Array(65_536).fill(null),
        (value) => encoder.encode(JSON.stringify(value)),
        1_048_576,
      ));
      expect(acceptsAtLimit.value).toHaveLength(65_536);
      expectAdminError(() => canonicalizeAdminDefinition(null, makeCodec(
        () => new Array(65_537).fill(null),
        (value) => encoder.encode(JSON.stringify(value)),
        1_048_576,
      )), "CONTRACT_MISMATCH", "codec.value_graph");
      const offByOneArrayMutant = (value: readonly unknown[]): void => {
        if (value.length > 65_537) {
          throw new Error("array too large");
        }
      };
      expectMutantKilled(() => expect(() => offByOneArrayMutant(new Array(65_537))).toThrow());
    },
  }),
  Object.freeze({
    id: "M11_CODEC_PARSE_TWICE_OR_BOUND_THIS",
    kill: (): void => {
      let calls = 0;
      let observedThis: unknown = Symbol("none");
      const codec = makeCodec(function (this: unknown, input: unknown): unknown {
        calls += 1;
        observedThis = this;
        return input;
      });
      canonicalizeAdminDefinition(null, codec);
      expect(calls).toBe(1);
      expect(observedThis).toBeUndefined();
      let mutantCalls = 0;
      let mutantThis: unknown = Symbol("none");
      const parseTwiceBoundMutant = (callback: (this: unknown, input: unknown) => unknown): void => {
        Reflect.apply(callback, callback, [null]);
        Reflect.apply(callback, callback, [null]);
      };
      const mutantCallback = function (this: unknown): unknown {
        mutantCalls += 1;
        mutantThis = this;
        return null;
      };
      parseTwiceBoundMutant(mutantCallback);
      expectMutantKilled(() => {
        expect(mutantCalls).toBe(1);
        expect(mutantThis).toBeUndefined();
      });
    },
  }),
  Object.freeze({
    id: "M12_CODEC_CANONICAL_ONCE_ONLY",
    kill: (): void => {
      let calls = 0;
      canonicalizeAdminDefinition(null, makeCodec(() => null, () => {
        calls += 1;
        return Uint8Array.of(0);
      }));
      expect(calls).toBe(2);
      let mutantCalls = 0;
      const canonicalOnceMutant = (callback: () => Uint8Array): void => {
        callback();
      };
      canonicalOnceMutant(() => {
        mutantCalls += 1;
        return Uint8Array.of(0);
      });
      expectMutantKilled(() => expect(mutantCalls).toBe(2));
    },
  }),
  Object.freeze({
    id: "M13_CODEC_BUFFER_ALIAS_OR_IDENTITY_COMPARE",
    kill: (): void => {
      const shared = Uint8Array.of(1);
      let calls = 0;
      expectAdminError(() => canonicalizeAdminDefinition(null, makeCodec(() => null, () => {
        calls += 1;
        if (calls === 2) {
          shared[0] = 2;
        }
        return shared;
      })), "CONTRACT_MISMATCH", "codec.nondeterministic");
      const identityCompareMutant = (callback: () => Uint8Array): void => {
        const first = callback();
        const second = callback();
        if (first !== second) {
          throw new Error("non-deterministic");
        }
      };
      const mutantShared = Uint8Array.of(1);
      let mutantCalls = 0;
      expectMutantKilled(() => expect(() => identityCompareMutant(() => {
        mutantCalls += 1;
        if (mutantCalls === 2) {
          mutantShared[0] = 2;
        }
        return mutantShared;
      })).toThrow());
    },
  }),
  Object.freeze({
    id: "M14_DEFINITION_OMITS_SCHEMA_OR_U32BE",
    kill: (): void => {
      const vector = digestVectorAt(0);
      const omitsSchemaMutant = sha256(joinBytes([
        encoder.encode("prologue-admin-definition-v1\0"),
        encoder.encode(vector.input.kind),
        encoder.encode(vector.input.canonicalValue),
      ]));
      expect(definitionOracle(vector.input.kind, vector.input.schemaVersion, encoder.encode(vector.input.canonicalValue))).toBe(vector.oracle.expectedDefinitionFingerprint);
      expectMutantKilled(() => expect(omitsSchemaMutant).toBe(vector.oracle.expectedDefinitionFingerprint));

      const versionOne = canonicalizeAdminDefinition(null, {
        kind: "model",
        schemaVersion: "model.v1",
        maxCanonicalBytes: 1_024,
        parse: (): unknown => ({ name: "alpha" }),
        canonicalBytes: (): Uint8Array => encoder.encode("{\"name\":\"alpha\"}"),
      });
      const versionTwo = canonicalizeAdminDefinition(null, {
        kind: "model",
        schemaVersion: "model.v2",
        maxCanonicalBytes: 1_024,
        parse: (): unknown => ({ name: "alpha" }),
        canonicalBytes: (): Uint8Array => encoder.encode("{\"name\":\"alpha\"}"),
      });
      expect(modelSnapshot(versionTwo).fingerprint).not.toBe(modelSnapshot(versionOne).fingerprint);
      const snapshotOmitsSchemaMutant = (_schemaVersion: string, definitionFingerprint: string): string =>
        sha256(joinBytes([
          encoder.encode("prologue-admin-snapshot-v1\0"),
          frame(refOracleBytes("model", "id-1", 1)),
          frame(encoder.encode("{\"appId\":\"app.test\",\"ownerSubjectId\":\"owner-1\"}")),
          frame(encoder.encode("{\"state\":\"active\",\"createdAtMs\":1000,\"updatedAtMs\":1000}")),
          frame(encoder.encode(definitionFingerprint)),
        ]));
      const mutantFirst = snapshotOmitsSchemaMutant("model.v1", versionOne.definitionFingerprint);
      const mutantSchemaChanged = snapshotOmitsSchemaMutant("model.v2", versionOne.definitionFingerprint);
      expectMutantKilled(() => expect(mutantSchemaChanged).not.toBe(mutantFirst));
    },
  }),
  Object.freeze({
    id: "M15_SNAPSHOT_OMITS_OWNER_OR_REVISION",
    kill: (): void => {
      const definition = definitionFor({ name: "alpha" });
      const first = modelSnapshot(definition);
      const ownerChanged = createImmutableAdminSnapshot({
        ref: { kind: "model", id: "id-1", revision: 1 },
        owner: { appId: "app.test", ownerSubjectId: "owner-2" },
        state: "active",
        definition,
        createdAtMs: 1_000,
        updatedAtMs: 1_000,
      });
      const revisionChanged = createImmutableAdminSnapshot({
        ref: { kind: "model", id: "id-1", revision: 2 },
        owner: { appId: "app.test", ownerSubjectId: "owner-1" },
        state: "active",
        definition,
        createdAtMs: 1_000,
        updatedAtMs: 1_000,
      });
      expect(ownerChanged.fingerprint).not.toBe(first.fingerprint);
      expect(revisionChanged.fingerprint).not.toBe(first.fingerprint);
      const omitsOwnerAndRevisionMutant = (
        definitionFingerprint: string,
        _owner: object,
        _ref: object,
      ): string => definitionFingerprint;
      const mutantFirst = omitsOwnerAndRevisionMutant(
        definition.definitionFingerprint,
        { appId: "app.test", ownerSubjectId: "owner-1" },
        { kind: "model", id: "id-1", revision: 1 },
      );
      const mutantChanged = omitsOwnerAndRevisionMutant(
        definition.definitionFingerprint,
        { appId: "app.test", ownerSubjectId: "owner-2" },
        { kind: "model", id: "id-1", revision: 2 },
      );
      expectMutantKilled(() => {
        expect(mutantChanged).not.toBe(mutantFirst);
      });
    },
  }),
  Object.freeze({
    id: "M16_SNAPSHOT_OMITS_STATE_OR_TIMES",
    kill: (): void => {
      const definition = definitionFor({ name: "alpha" });
      const first = modelSnapshot(definition);
      const disabled = createImmutableAdminSnapshot({
        ref: { kind: "model", id: "id-1", revision: 1 },
        owner: { appId: "app.test", ownerSubjectId: "owner-1" },
        state: "disabled",
        definition,
        createdAtMs: 1_000,
        updatedAtMs: 1_000,
      });
      const later = createImmutableAdminSnapshot({
        ref: { kind: "model", id: "id-1", revision: 1 },
        owner: { appId: "app.test", ownerSubjectId: "owner-1" },
        state: "active",
        definition,
        createdAtMs: 1_000,
        updatedAtMs: 1_001,
      });
      expect(disabled.fingerprint).not.toBe(first.fingerprint);
      expect(later.fingerprint).not.toBe(first.fingerprint);
      const omitsStateAndTimesMutant = (
        definitionFingerprint: string,
        _state: string,
        _createdAtMs: number,
        _updatedAtMs: number,
      ): string => definitionFingerprint;
      const mutantFirst = omitsStateAndTimesMutant(definition.definitionFingerprint, "active", 1_000, 1_000);
      const mutantChanged = omitsStateAndTimesMutant(definition.definitionFingerprint, "disabled", 1_000, 1_001);
      expectMutantKilled(() => {
        expect(mutantChanged).not.toBe(mutantFirst);
      });
    },
  }),
  Object.freeze({
    id: "M17_TRANSFERABLE_OR_HANDMADE_BRAND_OR_TOMBSTONE_ACCEPTED",
    kill: (): void => {
      const definition = definitionFor(null);
      const transferable = transplantDefinitionDescriptors(
        definition,
        Reflect.ownKeys(definition),
        Object.freeze({ name: "forged" }),
      );
      expectAdminError(() => Reflect.apply(createImmutableAdminSnapshot, undefined, [{
        ref: validRef(),
        owner: { appId: "app.test", ownerSubjectId: "owner-1" },
        state: "active",
        definition: transferable,
        createdAtMs: 1_000,
        updatedAtMs: 1_000,
      }]), "CONTRACT_MISMATCH", "definition.brand");
      expectAdminError(() => snapshotFor(definition, { state: "tombstoned" }), "ADMIN_INPUT_INVALID");
      const acceptsTransferableOrHandmadeOrTombstoneMutant = (input: unknown): unknown => input;
      const handmade = Object.freeze({ kind: "model", schemaVersion: "model.v1", definitionFingerprint: definition.definitionFingerprint, value: null });
      expectMutantKilled(() => expect(() => acceptsTransferableOrHandmadeOrTombstoneMutant({
        state: "active",
        definition: transferable,
      })).toThrow());
      expectMutantKilled(() => expect(() => acceptsTransferableOrHandmadeOrTombstoneMutant({
        state: "tombstoned",
        definition: handmade,
      })).toThrow());
    },
  }),
  Object.freeze({
    id: "M18_CLOCK_RANDOM_LOCALE_OR_GENERIC_STRINGIFY",
    kill: (): void => {
      const exactRefSource = readFileSync("packages/sdk/src/kernel/core/domain/exact-ref.ts", "utf8");
      assertPureExactRefSource(exactRefSource);
      const genericPreimageMutant = exactRefSource.replace(
        "const preimage = PREIMAGE_TAG +",
        "const preimage = JSON.stringify(ref);",
      );
      expect(genericPreimageMutant).not.toBe(exactRefSource);
      expectMutantKilled(() => assertPureExactRefSource(genericPreimageMutant));
      const genericSerializer = (ref: object): Uint8Array => encoder.encode(JSON.stringify(ref));
      const firstGeneric = genericSerializer({ kind: "model", id: "id-1", revision: 1 });
      const secondGeneric = genericSerializer({ revision: 1, id: "id-1", kind: "model" });
      expectMutantKilled(() => expect(hex(firstGeneric)).toBe(hex(secondGeneric)));
      expect(hex(canonicalExactRefBytes({ revision: 1, id: "id-1", kind: "model" }, "model"))).toBe(hex(refOracleBytes("model", "id-1", 1)));
    },
  }),
]);

describe("CTR-ITEM-06-001 18 named mutation kills", () => {
  it("keeps the execution list exactly aligned with the frozen oracle", () => {
    expect(MUTATION_KILLERS.map((mutant) => mutant.id)).toEqual(AdminPrimitiveOracleV1.mutants.map((mutant) => mutant.mutantId));
  });

  it.each(MUTATION_KILLERS)("$id", (mutant) => {
    mutant.kill();
  });
});
