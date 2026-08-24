import { encodeCanonicalJsonValueV1 } from "../../kernel/canonical-json.js";
import type { ExactRef } from "../../kernel/identity.js";
import { sha256Digest } from "../../kernel/sha256.js";

export const RESULT_RESOURCE_CHUNK_BYTES = 262_144;
export const RESULT_RESOURCE_INDEX_ENTRIES_PER_PAGE = 512;
export const RESULT_RESOURCE_MAX_RANGE_BYTES = 4_194_304;
export const RESULT_RESOURCE_MAX_MANIFEST_BYTES = 65_536;
export const RESULT_RESOURCE_MAX_LINEAGE_REFS = 64;
export const RESULT_RESOURCE_MAX_LIST_LIMIT = 200;
export const RESULT_RESOURCE_MAX_SOURCE_YIELD_BYTES = 1_048_576;
export const RESULT_RESOURCE_MAX_BIND_REFS = 32;

export const RESULT_RESOURCE_USE_GUARD_CANONICAL_LIMITS_V1 = Object.freeze({
  maxDepth: 8,
  maxNodes: 256,
  maxObjectProperties: 16,
  maxArrayItems: 32,
  maxStringUtf8Bytes: 512,
  maxCanonicalBytes: 16384,
});

export type ResultResourceUsePurpose =
  | "model-input"
  | "function-input"
  | "tool-input"
  | "artifact-read"
  | "export";

export type Sha256Digest = `sha256:${string}`;
export type ResultResourceKind = "text" | "binary" | "json" | "multimodal" | "evidence";
export type ResultResourceRetention =
  | Readonly<{ kind: "session" }>
  | Readonly<{ kind: "until"; expiresAtMs: number }>
  | Readonly<{ kind: "pinned" }>;

interface RetentionControlBaseV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly manifestDigest: Sha256Digest;
  readonly retentionRevision: number;
  readonly retention: ResultResourceRetention;
  readonly updatedAtMs: number;
}

export type ResultResourceRetentionControlV1 =
  | Readonly<RetentionControlBaseV1 & { readonly state: "available" }>
  | Readonly<RetentionControlBaseV1 & {
      readonly state: "purging";
      readonly purgeCommandFingerprint: Sha256Digest;
      readonly purgeGuardDigest: Sha256Digest;
      readonly preparedAtMs: number;
      readonly keyDestruction: "pending" | "unknown";
    }>
  | Readonly<RetentionControlBaseV1 & {
      readonly state: "purged";
      readonly purgeCommandFingerprint: Sha256Digest;
      readonly purgeGuardDigest: Sha256Digest;
      readonly keyDestroyed: true;
      readonly cleanup: "pending" | "complete";
      readonly purgedAtMs: number;
    }>;

export interface ResultResourcePublishedManifestV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly kind: ResultResourceKind;
  readonly mediaType: string;
  readonly byteLength: number;
  readonly contentDigest: Sha256Digest;
  readonly chunkSize: 262_144;
  readonly chunkCount: number;
  readonly chunkIndexRootDigest: Sha256Digest;
  readonly lineage: readonly ExactRef<"result-resource">[];
  readonly producedByAttemptRef?: ExactRef<"attempt">;
  readonly retention: ResultResourceRetention;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly sessionFenceDigest: Sha256Digest;
  readonly attemptFenceDigest?: Sha256Digest;
  readonly manifestDigest: Sha256Digest;
}

export interface ResultResourceSnapshot {
  readonly ref: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly state: "published";
  readonly kind: ResultResourceKind;
  readonly mediaType: string;
  readonly byteLength: number;
  readonly contentDigest: Sha256Digest;
  readonly lineage: readonly ExactRef<"result-resource">[];
  readonly producedByAttemptRef?: ExactRef<"attempt">;
  readonly retention: ResultResourceRetention;
  readonly retentionRevision: number;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

type ClosedSnapshot = ReadonlyMap<string, unknown>;
const ENCODER = new TextEncoder();
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const MEDIA_TYPE = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+(?:;[a-z0-9!#$&^_.+-]+=[a-z0-9!#$&^_.+-]+)*$/;
const KINDS = Object.freeze(["text", "binary", "json", "multimodal", "evidence"] as const);

function invalid(): never {
  throw new TypeError("RESOURCE_INVALID");
}

function readClosed(input: unknown, required: readonly string[], optional: readonly string[] = []): ClosedSnapshot | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const keys = Reflect.ownKeys(input);
    if (keys.length < required.length || keys.length > required.length + optional.length) return undefined;
    const output = new Map<string, unknown>();
    for (const key of keys) {
      if (typeof key !== "string" || (!required.includes(key) && !optional.includes(key))) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || !descriptor.enumerable || descriptor.value === undefined) return undefined;
      output.set(key, descriptor.value);
    }
    if (required.some((key) => !output.has(key))) return undefined;
    return output;
  } catch {
    return undefined;
  }
}

function safeInteger(input: unknown, minimum = 0, maximum = Number.MAX_SAFE_INTEGER): input is number {
  return typeof input === "number" && Number.isInteger(input) && !Object.is(input, -0) && input >= minimum && input <= maximum;
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const value = readClosed(input, ["kind", "id", "revision"]);
  if (!value || value.get("kind") !== kind) return undefined;
  const id = value.get("id");
  const revision = value.get("revision");
  if (typeof id !== "string" || ENCODER.encode(id).byteLength > 256 || !ID.test(id) || !safeInteger(revision, 1, 2_147_483_647)) return undefined;
  return Object.freeze({ kind, id, revision });
}

function copyRefList(input: unknown): readonly ExactRef<"result-resource">[] | undefined {
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype || input.length > RESULT_RESOURCE_MAX_LINEAGE_REFS) return undefined;
    const keys = Reflect.ownKeys(input);
    if (keys.length !== input.length + 1 || !keys.includes("length")) return undefined;
    const output: ExactRef<"result-resource">[] = [];
    const seen = new Set<string>();
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) return undefined;
      const ref = copyRef(descriptor.value, "result-resource");
      if (!ref) return undefined;
      const key = `${ref.id}\0${ref.revision}`;
      if (seen.has(key)) return undefined;
      seen.add(key);
      output.push(ref);
    }
    return Object.freeze(output);
  } catch {
    return undefined;
  }
}

function copyRetention(input: unknown): ResultResourceRetention | undefined {
  const base = readClosed(input, ["kind"], ["expiresAtMs"]);
  if (!base) return undefined;
  const kind = base.get("kind");
  if (kind === "session" || kind === "pinned") return base.size === 1 ? Object.freeze({ kind }) : undefined;
  if (kind === "until" && base.size === 2 && safeInteger(base.get("expiresAtMs"))) {
    return Object.freeze({ kind, expiresAtMs: base.get("expiresAtMs") as number });
  }
  return undefined;
}

function digest(input: unknown): input is Sha256Digest {
  return typeof input === "string" && DIGEST.test(input);
}

function kind(input: unknown): input is ResultResourceKind {
  return typeof input === "string" && KINDS.includes(input as ResultResourceKind);
}

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function canonical(value: unknown): string {
  try {
    if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
    if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
    if (Array.isArray(value)) {
      if (Object.getPrototypeOf(value) !== Array.prototype) return invalid();
      const keys = Reflect.ownKeys(value);
      if (keys.length !== value.length + 1 || !keys.includes("length")) return invalid();
      const items: string[] = [];
      for (let index = 0; index < value.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) return invalid();
        items.push(canonical(descriptor.value));
      }
      return `[${items.join(",")}]`;
    }
    if (typeof value !== "object" || value === null || Object.getPrototypeOf(value) !== Object.prototype) return invalid();
    const keys = Reflect.ownKeys(value);
    if (keys.some((key) => typeof key !== "string")) return invalid();
    const fields: Array<readonly [string, unknown]> = [];
    for (const key of keys) {
      if (typeof key !== "string") return invalid();
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) return invalid();
      fields.push(Object.freeze([key, descriptor.value] as const));
    }
    fields.sort((left, right) => compareCodeUnits(left[0], right[0]));
    return `{${fields.map(([key, fieldValue]) => `${JSON.stringify(key)}:${canonical(fieldValue)}`).join(",")}}`;
  } catch {
    return invalid();
  }
}

function copyManifestList(input: unknown): readonly ResultResourcePublishedManifestV1[] | undefined {
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype || input.length > RESULT_RESOURCE_MAX_LINEAGE_REFS) return undefined;
    const keys = Reflect.ownKeys(input);
    if (keys.length !== input.length + 1 || !keys.includes("length")) return undefined;
    const output: ResultResourcePublishedManifestV1[] = [];
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) return undefined;
      output.push(validateResultResourcePublishedManifest(descriptor.value));
    }
    return Object.freeze(output);
  } catch {
    return undefined;
  }
}

function hash(domain: string, input: unknown): Sha256Digest {
  return sha256Digest(ENCODER.encode(`${domain}\0${canonical(input)}`));
}

function manifestBody(manifest: Omit<ResultResourcePublishedManifestV1, "manifestDigest">): unknown {
  return manifest;
}

export function validateResultResourcePublishedManifest(input: unknown): ResultResourcePublishedManifestV1 {
  const value = readClosed(input, [
    "schemaVersion", "ref", "sessionRef", "kind", "mediaType", "byteLength", "contentDigest",
    "chunkSize", "chunkCount", "chunkIndexRootDigest", "lineage", "retention", "createdAtMs",
    "updatedAtMs", "sessionFenceDigest", "manifestDigest",
  ], ["producedByAttemptRef", "attemptFenceDigest"]);
  if (!value || value.get("schemaVersion") !== 1 || value.get("chunkSize") !== RESULT_RESOURCE_CHUNK_BYTES) return invalid();
  const ref = copyRef(value.get("ref"), "result-resource");
  const sessionRef = copyRef(value.get("sessionRef"), "session");
  const resourceKind = value.get("kind");
  const mediaType = value.get("mediaType");
  const lineage = copyRefList(value.get("lineage"));
  const retention = copyRetention(value.get("retention"));
  const producedByAttemptRef = value.has("producedByAttemptRef") ? copyRef(value.get("producedByAttemptRef"), "attempt") : undefined;
  if (!ref || !sessionRef || !kind(resourceKind) || typeof mediaType !== "string" || ENCODER.encode(mediaType).byteLength > 256 || !MEDIA_TYPE.test(mediaType) || !lineage || !retention) return invalid();
  if (value.has("producedByAttemptRef") && !producedByAttemptRef) return invalid();
  const byteLength = value.get("byteLength");
  const chunkCount = value.get("chunkCount");
  const createdAtMs = value.get("createdAtMs");
  const updatedAtMs = value.get("updatedAtMs");
  const contentDigest = value.get("contentDigest");
  const chunkIndexRootDigest = value.get("chunkIndexRootDigest");
  const sessionFenceDigest = value.get("sessionFenceDigest");
  const attemptFenceDigest = value.get("attemptFenceDigest");
  const manifestDigest = value.get("manifestDigest");
  if (!safeInteger(byteLength) || !safeInteger(chunkCount) || !safeInteger(createdAtMs) || !safeInteger(updatedAtMs) || updatedAtMs < createdAtMs || !digest(contentDigest) || !digest(chunkIndexRootDigest) || !digest(sessionFenceDigest) || (value.has("attemptFenceDigest") && !digest(attemptFenceDigest)) || !digest(manifestDigest)) return invalid();
  if (chunkCount !== (byteLength === 0 ? 0 : Math.ceil(byteLength / RESULT_RESOURCE_CHUNK_BYTES))) return invalid();
  if ((producedByAttemptRef === undefined) !== (attemptFenceDigest === undefined)) return invalid();
  const outputWithoutDigest = Object.freeze({ schemaVersion: 1 as const, ref, sessionRef, kind: resourceKind, mediaType, byteLength, contentDigest, chunkSize: RESULT_RESOURCE_CHUNK_BYTES, chunkCount, chunkIndexRootDigest, lineage, ...(producedByAttemptRef ? { producedByAttemptRef } : {}), retention, createdAtMs, updatedAtMs, sessionFenceDigest, ...(digest(attemptFenceDigest) ? { attemptFenceDigest } : {}) });
  if (ENCODER.encode(canonical(manifestBody(outputWithoutDigest))).byteLength > RESULT_RESOURCE_MAX_MANIFEST_BYTES) return invalid();
  if (hash("prologue.resource.manifest.v1", manifestBody(outputWithoutDigest)) !== manifestDigest) return invalid();
  return Object.freeze({ ...outputWithoutDigest, manifestDigest });
}

function copyControlBase(value: ClosedSnapshot): Omit<RetentionControlBaseV1, never> | undefined {
  if (value.get("schemaVersion") !== 1) return undefined;
  const ref = copyRef(value.get("ref"), "result-resource");
  const sessionRef = copyRef(value.get("sessionRef"), "session");
  const manifestDigest = value.get("manifestDigest");
  const retentionRevision = value.get("retentionRevision");
  const retention = copyRetention(value.get("retention"));
  const updatedAtMs = value.get("updatedAtMs");
  if (!ref || !sessionRef || !digest(manifestDigest) || !safeInteger(retentionRevision, 1, 2_147_483_647) || !retention || !safeInteger(updatedAtMs)) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    ref,
    sessionRef,
    manifestDigest,
    retentionRevision,
    retention,
    updatedAtMs,
  });
}

export function validateResultResourceRetentionControl(input: unknown): ResultResourceRetentionControlV1 {
  const available = readClosed(input, ["schemaVersion", "ref", "sessionRef", "manifestDigest", "retentionRevision", "retention", "updatedAtMs", "state"]);
  if (available && available.get("state") === "available") {
    const base = copyControlBase(available);
    if (base) return Object.freeze({ ...base, state: "available" as const });
  }
  const purging = readClosed(input, ["schemaVersion", "ref", "sessionRef", "manifestDigest", "retentionRevision", "retention", "updatedAtMs", "state", "purgeCommandFingerprint", "purgeGuardDigest", "preparedAtMs", "keyDestruction"]);
  if (purging && purging.get("state") === "purging") {
    const base = copyControlBase(purging);
    const purgeCommandFingerprint = purging.get("purgeCommandFingerprint");
    const purgeGuardDigest = purging.get("purgeGuardDigest");
    const preparedAtMs = purging.get("preparedAtMs");
    const keyDestruction = purging.get("keyDestruction");
    if (base && digest(purgeCommandFingerprint) && digest(purgeGuardDigest) && safeInteger(preparedAtMs) && (keyDestruction === "pending" || keyDestruction === "unknown")) {
      return Object.freeze({ ...base, state: "purging" as const, purgeCommandFingerprint, purgeGuardDigest, preparedAtMs, keyDestruction });
    }
  }
  const purged = readClosed(input, ["schemaVersion", "ref", "sessionRef", "manifestDigest", "retentionRevision", "retention", "updatedAtMs", "state", "purgeCommandFingerprint", "purgeGuardDigest", "keyDestroyed", "cleanup", "purgedAtMs"]);
  if (purged && purged.get("state") === "purged") {
    const base = copyControlBase(purged);
    const purgeCommandFingerprint = purged.get("purgeCommandFingerprint");
    const purgeGuardDigest = purged.get("purgeGuardDigest");
    const cleanup = purged.get("cleanup");
    const purgedAtMs = purged.get("purgedAtMs");
    if (base && digest(purgeCommandFingerprint) && digest(purgeGuardDigest) && purged.get("keyDestroyed") === true && (cleanup === "pending" || cleanup === "complete") && safeInteger(purgedAtMs)) {
      return Object.freeze({ ...base, state: "purged" as const, purgeCommandFingerprint, purgeGuardDigest, keyDestroyed: true as const, cleanup, purgedAtMs });
    }
  }
  return invalid();
}

export function projectResultResourceSnapshot(
  input: ResultResourcePublishedManifestV1,
  currentRetention: ResultResourceRetention,
  retentionRevision: number,
): ResultResourceSnapshot {
  const manifest = validateResultResourcePublishedManifest(input);
  const retention = copyRetention(currentRetention);
  if (!retention) return invalid();
  if (!safeInteger(retentionRevision, 1, 2_147_483_647)) return invalid();
  return Object.freeze({
    ref: manifest.ref,
    sessionRef: manifest.sessionRef,
    state: "published",
    kind: manifest.kind,
    mediaType: manifest.mediaType,
    byteLength: manifest.byteLength,
    contentDigest: manifest.contentDigest,
    lineage: manifest.lineage,
    ...(manifest.producedByAttemptRef ? { producedByAttemptRef: manifest.producedByAttemptRef } : {}),
    retention,
    retentionRevision,
    createdAtMs: manifest.createdAtMs,
    updatedAtMs: manifest.updatedAtMs,
  });
}

export function proposeResultResourceCreate(input: Readonly<{
  resourceId: string;
  sessionRef: ExactRef<"session">;
  kind: ResultResourceKind;
  mediaType: string;
  declaredBytes: number;
  contentDigest: Sha256Digest;
  lineage: readonly ResultResourcePublishedManifestV1[];
  producedByAttemptRef?: ExactRef<"attempt">;
  retention: ResultResourceRetention;
  createdAtMs: number;
  sessionFenceDigest: Sha256Digest;
  attemptFenceDigest?: Sha256Digest;
}>): Readonly<{ resourceId: string; expectedHeadRevision: 0; manifestFieldsDigest: Sha256Digest }> {
  const value = readClosed(input, ["resourceId","sessionRef","kind","mediaType","declaredBytes","contentDigest","lineage","retention","createdAtMs","sessionFenceDigest"], ["producedByAttemptRef","attemptFenceDigest"]);
  if (!value) return invalid();
  const resourceId = value.get("resourceId");
  const sessionRef = copyRef(value.get("sessionRef"), "session");
  const resourceKind = value.get("kind");
  const mediaType = value.get("mediaType");
  const declaredBytes = value.get("declaredBytes");
  const contentDigest = value.get("contentDigest");
  const retention = copyRetention(value.get("retention"));
  const createdAtMs = value.get("createdAtMs");
  const sessionFenceDigest = value.get("sessionFenceDigest");
  const producedByAttemptRef = value.has("producedByAttemptRef") ? copyRef(value.get("producedByAttemptRef"), "attempt") : undefined;
  const attemptFenceDigest = value.has("attemptFenceDigest") ? value.get("attemptFenceDigest") : undefined;
  if (typeof resourceId !== "string" || ENCODER.encode(resourceId).byteLength > 256 || !ID.test(resourceId) || !sessionRef || !kind(resourceKind) || typeof mediaType !== "string" || ENCODER.encode(mediaType).byteLength > 256 || !MEDIA_TYPE.test(mediaType) || !safeInteger(declaredBytes) || !digest(contentDigest) || !retention || !safeInteger(createdAtMs) || !digest(sessionFenceDigest) || (producedByAttemptRef === undefined) !== (attemptFenceDigest === undefined) || (attemptFenceDigest !== undefined && !digest(attemptFenceDigest))) return invalid();
  const lineageManifests = copyManifestList(value.get("lineage"));
  if (!lineageManifests) return invalid();
  const lineageRefs: ExactRef<"result-resource">[] = [];
  const seenLineage = new Set<string>();
  for (const manifest of lineageManifests) {
    const key = `${manifest.ref.id}\0${manifest.ref.revision}`;
    if (!seenLineage.has(key)) {
      seenLineage.add(key);
      lineageRefs.push(manifest.ref);
    }
  }
  const lineage = Object.freeze(lineageRefs);
  return Object.freeze({ resourceId, expectedHeadRevision: 0 as const, manifestFieldsDigest: hash("prologue.resource.manifest-fields.v1", { resourceId, sessionRef, kind: resourceKind, mediaType, declaredBytes, contentDigest, lineage, ...(producedByAttemptRef ? { producedByAttemptRef, attemptFenceDigest } : {}), retention, createdAtMs, sessionFenceDigest }) });
}

export function proposeResultResourceRegeneration(input: Readonly<{
  source: ResultResourcePublishedManifestV1;
  expectedRevision: number;
  regenerationAttemptRef: ExactRef<"attempt">;
  attemptFenceDigest: Sha256Digest;
  additionalLineage: readonly ResultResourcePublishedManifestV1[];
  createdAtMs: number;
}>): Readonly<{ ref: ExactRef<"result-resource">; expectedHeadRevision: number; lineage: readonly ExactRef<"result-resource">[]; manifestFieldsDigest: Sha256Digest }> {
  const value = readClosed(input, ["source","expectedRevision","regenerationAttemptRef","attemptFenceDigest","additionalLineage","createdAtMs"]);
  if (!value) return invalid();
  const source = validateResultResourcePublishedManifest(value.get("source"));
  const expectedRevision = value.get("expectedRevision");
  const regenerationAttemptRef = copyRef(value.get("regenerationAttemptRef"), "attempt");
  const attemptFenceDigest = value.get("attemptFenceDigest");
  const createdAtMs = value.get("createdAtMs");
  if (!safeInteger(expectedRevision, 1, 2_147_483_647) || expectedRevision !== source.ref.revision || expectedRevision === 2_147_483_647 || !regenerationAttemptRef || !digest(attemptFenceDigest) || !safeInteger(createdAtMs)) return invalid();
  if (source.producedByAttemptRef && source.producedByAttemptRef.id === regenerationAttemptRef.id && source.producedByAttemptRef.revision === regenerationAttemptRef.revision) return invalid();
  const additional = copyManifestList(value.get("additionalLineage"));
  if (!additional) return invalid();
  const lineage: ExactRef<"result-resource">[] = [source.ref];
  const seen = new Set([`${source.ref.id}\0${source.ref.revision}`]);
  for (const item of additional) {
    const ref = validateResultResourcePublishedManifest(item).ref;
    const key = `${ref.id}\0${ref.revision}`;
    if (!seen.has(key)) { seen.add(key); lineage.push(ref); }
  }
  if (lineage.length > RESULT_RESOURCE_MAX_LINEAGE_REFS) return invalid();
  const ref = Object.freeze({ kind: "result-resource" as const, id: source.ref.id, revision: expectedRevision + 1 });
  return Object.freeze({ ref, expectedHeadRevision: expectedRevision, lineage: Object.freeze(lineage), manifestFieldsDigest: hash("prologue.resource.regeneration-fields.v1", { ref, source: source.ref, lineage, regenerationAttemptRef, attemptFenceDigest, createdAtMs }) });
}

export function computeResultResourceManifestDigest(input: Omit<ResultResourcePublishedManifestV1, "manifestDigest">): Sha256Digest {
  if (ENCODER.encode(canonical(manifestBody(input))).byteLength > RESULT_RESOURCE_MAX_MANIFEST_BYTES) return invalid();
  return hash("prologue.resource.manifest.v1", manifestBody(input));
}

export function computeResultResourceCommandFingerprint(input: unknown): Sha256Digest {
  return hash("prologue.result-resource.command.v1", input);
}

const USE_PURPOSES = Object.freeze([
  "model-input",
  "function-input",
  "tool-input",
  "artifact-read",
  "export",
] as const);

function digestUseGuardValue(value: unknown): Sha256Digest {
  const encoded = encodeCanonicalJsonValueV1(Object.freeze({
    schemaVersion: 1,
    value,
    limits: RESULT_RESOURCE_USE_GUARD_CANONICAL_LIMITS_V1,
  }));
  if (encoded.status !== "valid") return invalid();
  return sha256Digest(encoded.bytes);
}

export function computeResultResourceUseGuardDigest(input: Readonly<{
  manifestDigest: Sha256Digest;
  ownerScopeDigest: Sha256Digest;
  ref: ExactRef<"result-resource">;
  retention: ResultResourceRetention;
  sessionRef: ExactRef<"session">;
}>): Sha256Digest {
  const ref = copyRef(input.ref, "result-resource");
  const sessionRef = copyRef(input.sessionRef, "session");
  const retention = copyRetention(input.retention);
  if (!ref || !sessionRef || !retention || !digest(input.manifestDigest) || !digest(input.ownerScopeDigest)) return invalid();
  return digestUseGuardValue(Object.freeze({
    domain: "prologue.result-resource.use-guard.v1",
    manifestDigest: input.manifestDigest,
    ownerScopeDigest: input.ownerScopeDigest,
    ref,
    retention,
    schemaVersion: 1,
    sessionRef,
  }));
}

export function computeResultResourceBatchGuardDigest(input: Readonly<{
  ownerScopeDigest: Sha256Digest;
  purpose: ResultResourceUsePurpose;
  sessionRef: ExactRef<"session">;
  useGuardDigests: readonly Sha256Digest[];
}>): Sha256Digest {
  const sessionRef = copyRef(input.sessionRef, "session");
  if (!sessionRef || !digest(input.ownerScopeDigest) || !USE_PURPOSES.includes(input.purpose)) return invalid();
  try {
    if (!Array.isArray(input.useGuardDigests) || Object.getPrototypeOf(input.useGuardDigests) !== Array.prototype) return invalid();
    if (input.useGuardDigests.length < 1 || input.useGuardDigests.length > RESULT_RESOURCE_MAX_BIND_REFS) return invalid();
    const keys = Reflect.ownKeys(input.useGuardDigests);
    if (keys.length !== input.useGuardDigests.length + 1 || !keys.includes("length")) return invalid();
    const useGuardDigests: Sha256Digest[] = [];
    for (let index = 0; index < input.useGuardDigests.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input.useGuardDigests, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || !digest(descriptor.value)) return invalid();
      useGuardDigests.push(descriptor.value);
    }
    return digestUseGuardValue(Object.freeze({
      domain: "prologue.result-resource.use-batch.v1",
      ownerScopeDigest: input.ownerScopeDigest,
      purpose: input.purpose,
      schemaVersion: 1,
      sessionRef,
      useGuardDigests: Object.freeze(useGuardDigests),
    }));
  } catch {
    return invalid();
  }
}
