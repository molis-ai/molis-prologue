import { classifyContextClassificationV1 } from "../domain/classification.js";
import {
  reduceContextPackV1,
  type ContextPackOmissionV1,
  type ContextProvenanceKindV1,
} from "../domain/context-pack.js";
import { classifyContextProvenanceKindV1 } from "../domain/provenance-kind.js";
import {
  validateTokenCountResultV1,
  type TokenCountQualityV1,
} from "../domain/token-count-result.js";
import { requireExactRef, requireCanonicalExactRefBytes } from "../domain/exact-ref.js";
import { sha256Digest } from "../../../kernel/sha256.js";

export type PreparedContextPackExactRefV1<K extends string> = Readonly<{
  readonly kind: K;
  readonly id: string;
  readonly revision: number;
}>;

export type PreparedContextPackCandidateV1 = Readonly<{
  readonly sourceRef: PreparedContextPackExactRefV1<"context-source">;
  readonly resourceRef: PreparedContextPackExactRefV1<"result-resource">;
  readonly tier: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  readonly required: boolean;
  readonly priority: number;
  readonly provenanceKind: ContextProvenanceKindV1;
  readonly provenanceCode: string;
  readonly classification: "system" | "private" | "untrusted" | "public";
  readonly tokenCount: Readonly<{
    readonly tokens: number;
    readonly quality: TokenCountQualityV1;
    readonly tokenizerFingerprint: string;
  }>;
}>;

export type PreparedContextPackEntryV1 = Readonly<
  PreparedContextPackCandidateV1 & {
    readonly ref: PreparedContextPackExactRefV1<"context-entry">;
  }
>;

export type PreparedContextPackV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly entries: readonly PreparedContextPackEntryV1[];
  readonly omitted: readonly ContextPackOmissionV1[];
  readonly totalTokens: number;
  readonly inputFingerprint: `sha256:${string}`;
  readonly preparedPackFingerprint: `sha256:${string}`;
}>;

export type PreparedContextPackBuildErrorCodeV1 =
  | "CONTEXT_PACK_INPUT_INVALID"
  | "CONTEXT_BUDGET_INVALID"
  | "CONTEXT_REQUIRED_ENTRY_TOO_LARGE"
  | "TOKEN_COUNT_OVERFLOW";

export type PreparedContextPackBuildResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PreparedContextPackV1 }>
  | Readonly<{ readonly status: "error"; readonly code: PreparedContextPackBuildErrorCodeV1 }>;

type PreparedContextPackBuildErrorV1 = Extract<
  PreparedContextPackBuildResultV1,
  { status: "error" }
>;

type ClosedValues = ReadonlyMap<string, unknown>;
type DecodedBudget = Readonly<{
  readonly maxTokens: unknown;
  readonly reservedOutputTokens: unknown;
}>;
type CandidateRecord = Readonly<{
  readonly candidate: PreparedContextPackCandidateV1;
  readonly candidateBytes: Uint8Array;
  readonly entryRef: PreparedContextPackExactRefV1<"context-entry">;
}>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "candidates", "budget"] as const);
const BUDGET_KEYS = Object.freeze(["maxTokens", "reservedOutputTokens"] as const);
const CANDIDATE_KEYS = Object.freeze([
  "sourceRef",
  "resourceRef",
  "tier",
  "required",
  "priority",
  "provenanceKind",
  "provenanceCode",
  "classification",
  "tokenCount",
] as const);
const TOKEN_COUNT_KEYS = Object.freeze([
  "tokens",
  "quality",
  "tokenizerFingerprint",
] as const);
const TIERS = Object.freeze([1, 2, 3, 4, 5, 6, 7] as const);
const MAX_CANDIDATES = 512;
const MAX_FRAME_BYTES = 0xffff_ffff;
const TEXT_ENCODER = new TextEncoder();
const CANDIDATE_TAG = TEXT_ENCODER.encode("prologue-context-pack-prepared-entry-v1\0");
const INPUT_TAG = TEXT_ENCODER.encode("prologue-context-pack-prepared-input-v1\0");
const OUTPUT_TAG = TEXT_ENCODER.encode("prologue-context-pack-prepared-output-v1\0");

function error(code: PreparedContextPackBuildErrorCodeV1): PreparedContextPackBuildErrorV1 {
  return Object.freeze({ status: "error" as const, code });
}

function invalid(): PreparedContextPackBuildErrorV1 {
  return error("CONTEXT_PACK_INPUT_INVALID");
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedObject(input: unknown, keys: readonly string[]): ClosedValues | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== keys.length) return undefined;
    const allowed = new Set(keys);
    const values = new Map<string, unknown>();
    for (const key of ownKeys) {
      if (typeof key !== "string" || !allowed.has(key)) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        descriptor.enumerable !== true ||
        !isDataDescriptor(descriptor)
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of keys) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function readDenseArray(input: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Array.prototype) return undefined;
    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (
      lengthDescriptor === undefined ||
      !isDataDescriptor(lengthDescriptor) ||
      lengthDescriptor.enumerable !== false ||
      typeof lengthDescriptor.value !== "number" ||
      !Number.isSafeInteger(lengthDescriptor.value) ||
      lengthDescriptor.value < 0 ||
      lengthDescriptor.value > MAX_CANDIDATES
    ) {
      return undefined;
    }
    const length = lengthDescriptor.value;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== length + 1) return undefined;
    const values: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (
        descriptor === undefined ||
        descriptor.enumerable !== true ||
        !isDataDescriptor(descriptor)
      ) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    for (const key of ownKeys) {
      if (key === "length") continue;
      if (typeof key !== "string") return undefined;
      const index = Number(key);
      if (!Number.isInteger(index) || index < 0 || index >= length || String(index) !== key) {
        return undefined;
      }
    }
    return values;
  } catch {
    return undefined;
  }
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function isProvenanceCode(value: unknown): value is string {
  if (typeof value !== "string" || value.includes("\0") || hasUnpairedSurrogate(value)) {
    return false;
  }
  const length = TEXT_ENCODER.encode(value).byteLength;
  return length >= 1 && length <= 256;
}

function isTier(value: unknown): value is PreparedContextPackCandidateV1["tier"] {
  return typeof value === "number" && (TIERS as readonly number[]).includes(value);
}

function isPriority(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0)
  );
}

function bytes(value: string): Uint8Array {
  return TEXT_ENCODER.encode(value);
}

function concatenate(parts: readonly Uint8Array[]): Uint8Array {
  let length = 0;
  for (const part of parts) {
    if (length > Number.MAX_SAFE_INTEGER - part.byteLength) throw new RangeError("byte overflow");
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

function frame(value: string | Uint8Array): Uint8Array {
  const payload = typeof value === "string" ? bytes(value) : value;
  if (payload.byteLength > MAX_FRAME_BYTES) throw new RangeError("frame overflow");
  const prefix = new Uint8Array(4);
  new DataView(prefix.buffer).setUint32(0, payload.byteLength, false);
  return concatenate([prefix, payload]);
}

function canonicalCandidateBytes(candidate: PreparedContextPackCandidateV1): Uint8Array {
  return concatenate([
    CANDIDATE_TAG,
    frame(requireCanonicalExactRefBytes(candidate.sourceRef, "context-source")),
    frame(requireCanonicalExactRefBytes(candidate.resourceRef, "result-resource")),
    frame(String(candidate.tier)),
    frame(String(candidate.required)),
    frame(String(candidate.priority)),
    frame(candidate.provenanceKind),
    frame(candidate.provenanceCode),
    frame(candidate.classification),
    frame(String(candidate.tokenCount.tokens)),
    frame(candidate.tokenCount.quality),
    frame(candidate.tokenCount.tokenizerFingerprint),
  ]);
}

function decodeBudget(input: unknown): DecodedBudget | undefined {
  const values = readClosedObject(input, BUDGET_KEYS);
  if (!values) return undefined;
  return Object.freeze({
    maxTokens: values.get("maxTokens"),
    reservedOutputTokens: values.get("reservedOutputTokens"),
  });
}

function decodeCandidate(
  input: unknown,
): PreparedContextPackCandidateV1 | PreparedContextPackBuildErrorV1 {
  const values = readClosedObject(input, CANDIDATE_KEYS);
  if (!values) return invalid();
  const tier = values.get("tier");
  const required = values.get("required");
  const priority = values.get("priority");
  const provenanceCode = values.get("provenanceCode");
  if (
    !isTier(tier) ||
    typeof required !== "boolean" ||
    !isPriority(priority) ||
    !isProvenanceCode(provenanceCode) ||
    ((tier === 1 || tier === 2 || tier === 3) && required !== true)
  ) {
    return invalid();
  }

  const tokenValues = readClosedObject(values.get("tokenCount"), TOKEN_COUNT_KEYS);
  if (!tokenValues) return invalid();
  let sourceRef: ReturnType<typeof requireExactRef<"context-source">>;
  let resourceRef: ReturnType<typeof requireExactRef<"result-resource">>;
  try {
    sourceRef = requireExactRef(values.get("sourceRef"), "context-source");
    resourceRef = requireExactRef(values.get("resourceRef"), "result-resource");
  } catch {
    return invalid();
  }

  const classification = classifyContextClassificationV1({
    classification: values.get("classification"),
  });
  if (classification.status === "error") return error(classification.code);
  const provenance = classifyContextProvenanceKindV1({
    provenanceKind: values.get("provenanceKind"),
  });
  if (provenance.status === "error") return error(provenance.code);
  const tokenCount = validateTokenCountResultV1({
    tokens: tokenValues.get("tokens"),
    quality: tokenValues.get("quality"),
    tokenizerFingerprint: tokenValues.get("tokenizerFingerprint"),
  });
  if (tokenCount.status === "error") return error(tokenCount.code);

  return Object.freeze({
    sourceRef,
    resourceRef,
    tier,
    required,
    priority,
    provenanceKind: provenance.value.provenanceKind,
    provenanceCode,
    classification: classification.value.classification,
    tokenCount: tokenCount.value,
  });
}

function isBuildError(
  value: PreparedContextPackCandidateV1 | PreparedContextPackBuildErrorV1,
): value is PreparedContextPackBuildErrorV1 {
  return Object.prototype.hasOwnProperty.call(value, "status");
}

function makeRecord(candidate: PreparedContextPackCandidateV1): CandidateRecord {
  const candidateBytes = canonicalCandidateBytes(candidate);
  const digest = sha256Digest(candidateBytes);
  const entryRef = Object.freeze({
    kind: "context-entry" as const,
    id: `entry:${digest.slice("sha256:".length)}`,
    revision: 1,
  });
  return Object.freeze({ candidate, candidateBytes, entryRef });
}

function inputFingerprint(
  records: readonly CandidateRecord[],
  maxTokens: number,
  reservedOutputTokens: number,
): `sha256:${string}` {
  const ordered = records.slice().sort((left, right) => {
    if (left.entryRef.id < right.entryRef.id) return -1;
    if (left.entryRef.id > right.entryRef.id) return 1;
    return 0;
  });
  return sha256Digest(
    concatenate([
      INPUT_TAG,
      frame(String(maxTokens)),
      frame(String(reservedOutputTokens)),
      ...ordered.map((record) => frame(record.candidateBytes)),
    ]),
  );
}

function outputFingerprint(
  fingerprint: `sha256:${string}`,
  entries: readonly PreparedContextPackEntryV1[],
  omitted: readonly ContextPackOmissionV1[],
  totalTokens: number,
): `sha256:${string}` {
  const parts: Uint8Array[] = [OUTPUT_TAG, frame(fingerprint)];
  for (const entry of entries) {
    parts.push(frame(requireCanonicalExactRefBytes(entry.ref, "context-entry")));
  }
  for (const omission of omitted) {
    parts.push(
      frame(String(omission.tier)),
      frame(omission.reasonCode),
      frame(String(omission.count)),
      frame(String(omission.tokens)),
    );
  }
  parts.push(frame(String(totalTokens)));
  return sha256Digest(concatenate(parts));
}

function freezeEntry(record: CandidateRecord): PreparedContextPackEntryV1 {
  return Object.freeze({
    sourceRef: record.candidate.sourceRef,
    resourceRef: record.candidate.resourceRef,
    tier: record.candidate.tier,
    required: record.candidate.required,
    priority: record.candidate.priority,
    provenanceKind: record.candidate.provenanceKind,
    provenanceCode: record.candidate.provenanceCode,
    classification: record.candidate.classification,
    tokenCount: record.candidate.tokenCount,
    ref: record.entryRef,
  });
}

export function buildPreparedContextPackV1(input: unknown): PreparedContextPackBuildResultV1 {
  try {
    const root = readClosedObject(input, ROOT_KEYS);
    if (!root || root.get("schemaVersion") !== 1) return invalid();
    const candidates = readDenseArray(root.get("candidates"));
    const budget = decodeBudget(root.get("budget"));
    if (!candidates || !budget) return invalid();

    const records: CandidateRecord[] = [];
    const seenRefs = new Set<string>();
    for (const inputCandidate of candidates) {
      const candidate = decodeCandidate(inputCandidate);
      if (isBuildError(candidate)) return candidate;
      const record = makeRecord(candidate);
      if (seenRefs.has(record.entryRef.id)) return invalid();
      seenRefs.add(record.entryRef.id);
      records.push(record);
    }

    const reduced = reduceContextPackV1({
      entries: records.map((record) => ({
        tier: record.candidate.tier,
        required: record.candidate.required,
        tokens: record.candidate.tokenCount.tokens,
        priority: record.candidate.priority,
        provenanceKind: record.candidate.provenanceKind,
        ref: record.entryRef.id,
      })),
      budget: {
        maxTokens: budget.maxTokens,
        reservedOutputTokens: budget.reservedOutputTokens,
      },
    });
    if (reduced.status === "error") return error(reduced.code);

    const byRef = new Map(records.map((record) => [record.entryRef.id, record]));
    const entries: PreparedContextPackEntryV1[] = [];
    for (const packed of reduced.value.packed) {
      const record = byRef.get(packed.ref);
      if (record === undefined) return invalid();
      entries.push(freezeEntry(record));
    }
    const frozenEntries = Object.freeze(entries);
    const omitted = Object.freeze(
      reduced.value.omitted.map((item) =>
        Object.freeze({
          tier: item.tier,
          reasonCode: item.reasonCode,
          count: item.count,
          tokens: item.tokens,
        }),
      ),
    );
    const maxTokens = budget.maxTokens;
    const reservedOutputTokens = budget.reservedOutputTokens;
    if (typeof maxTokens !== "number" || typeof reservedOutputTokens !== "number") {
      return invalid();
    }
    const inputDigest = inputFingerprint(records, maxTokens, reservedOutputTokens);
    const preparedDigest = outputFingerprint(
      inputDigest,
      frozenEntries,
      omitted,
      reduced.value.totalTokens,
    );
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        entries: frozenEntries,
        omitted,
        totalTokens: reduced.value.totalTokens,
        inputFingerprint: inputDigest,
        preparedPackFingerprint: preparedDigest,
      }),
    });
  } catch {
    return invalid();
  }
}
