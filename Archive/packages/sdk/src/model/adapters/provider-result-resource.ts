import {
  validateProviderArtifactFinishedV1,
  type ProviderArtifactDigestV1,
  type ProviderArtifactFinishedV1,
} from "../core/index.js";
import type {
  ResultResourceApi,
  ResultResourceCreateInput,
  ResultResourceSnapshot,
} from "../../session/core/index.js";

export interface ProviderArtifactResultResourceWriteInputV1 {
  readonly schemaVersion: 1;
  readonly artifact: ProviderArtifactFinishedV1;
  readonly signal?: AbortSignal;
}

export interface ProviderArtifactResultResourceReceiptV1 {
  readonly schemaVersion: 1;
  readonly resourceRef: ResultResourceSnapshot["ref"];
  readonly artifactFingerprint: ProviderArtifactDigestV1;
  readonly contentDigest: ProviderArtifactDigestV1;
  readonly byteLength: number;
}

export interface ProviderArtifactResultResourceWriterV1 {
  create(input: unknown): Promise<ProviderArtifactResultResourceReceiptV1>;
}

type Values = ReadonlyMap<string, unknown>;

const ENCODER = new TextEncoder();
const CHUNK_BYTES = 262_144;
const GENERATED_ERRORS = new WeakSet<object>();
const EXACT_ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;

function artifactError(code: "PROVIDER_ARTIFACT_INVALID" | "RECONCILIATION_REQUIRED"): Error & Readonly<{
  code: "PROVIDER_ARTIFACT_INVALID" | "RECONCILIATION_REQUIRED";
  retry: "never" | "after_reconcile";
  recovery: "fix_input" | "reconcile";
}> {
  const error = Object.create(Error.prototype) as Error & {
    code: "PROVIDER_ARTIFACT_INVALID" | "RECONCILIATION_REQUIRED";
    retry: "never" | "after_reconcile";
    recovery: "fix_input" | "reconcile";
  };
  const reconciliation = code === "RECONCILIATION_REQUIRED";
  Object.defineProperties(error, {
    name: { value: "ProviderArtifactError", enumerable: false },
    message: { value: code, enumerable: false },
    stack: { value: undefined, enumerable: false },
    code: { value: code, enumerable: true },
    retry: { value: reconciliation ? "after_reconcile" : "never", enumerable: true },
    recovery: { value: reconciliation ? "reconcile" : "fix_input", enumerable: true },
  });
  GENERATED_ERRORS.add(error);
  return Object.freeze(error);
}

function invalid(): never {
  throw artifactError("PROVIDER_ARTIFACT_INVALID");
}

function reconciliation(): never {
  throw artifactError("RECONCILIATION_REQUIRED");
}

function preflightWriteGraph(input: unknown): void {
  const clone = globalThis.structuredClone;
  if (typeof clone !== "function") return invalid();
  const active = new WeakSet<object>();
  const visit = (value: unknown): void => {
    if (value === null || (typeof value !== "object" && typeof value !== "function")) return;
    if (typeof value === "function" || active.has(value)) return invalid();
    if (typeof AbortSignal !== "undefined" && value instanceof AbortSignal) return;
    active.add(value);
    try {
      const prototype = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== Array.prototype) return invalid();
      for (const key of Reflect.ownKeys(value)) {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (!descriptor || !("value" in descriptor)) return invalid();
        visit(descriptor.value);
      }
      active.delete(value);
    } catch {
      return invalid();
    }
  };
  visit(input);
  try {
    clone(input);
  } catch {
    return invalid();
  }
}

function preflightPublishedGraph(input: unknown): void {
  const clone = globalThis.structuredClone;
  if (typeof clone !== "function") return reconciliation();
  const active = new WeakSet<object>();
  const visit = (value: unknown): void => {
    if (value === null || (typeof value !== "object" && typeof value !== "function")) return;
    if (typeof value === "function" || active.has(value)) return reconciliation();
    active.add(value);
    try {
      const prototype = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== Array.prototype) return reconciliation();
      for (const key of Reflect.ownKeys(value)) {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (!descriptor || !("value" in descriptor)) return reconciliation();
        visit(descriptor.value);
      }
      active.delete(value);
    } catch (error) {
      if (typeof error === "object" && error !== null && GENERATED_ERRORS.has(error)) throw error;
      return reconciliation();
    }
  };
  visit(input);
  try {
    clone(input);
  } catch {
    return reconciliation();
  }
}

function readExact(input: unknown, required: readonly string[], optional: readonly string[] = []): Values {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
    const keys = Reflect.ownKeys(input);
    if (keys.length < required.length || keys.length > required.length + optional.length) return invalid();
    const values = new Map<string, unknown>();
    for (const key of keys) {
      if (typeof key !== "string" || (!required.includes(key) && !optional.includes(key))) return invalid();
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) return invalid();
      values.set(key, descriptor.value);
    }
    if (required.some((key) => !values.has(key))) return invalid();
    return values;
  } catch (error) {
    if (typeof error === "object" && error !== null && GENERATED_ERRORS.has(error)) throw error;
    return invalid();
  }
}

function copyRef<K extends string>(input: unknown, kind: K): Readonly<{ kind: K; id: string; revision: number }> {
  let values: Values;
  try {
    values = readExact(input, ["kind", "id", "revision"]);
  } catch {
    return reconciliation();
  }
  const id = values.get("id");
  const revision = values.get("revision");
  if (
    values.get("kind") !== kind
    || typeof id !== "string"
    || ENCODER.encode(id).byteLength < 1
    || ENCODER.encode(id).byteLength > 256
    || !EXACT_ID.test(id)
    || typeof revision !== "number"
    || !Number.isInteger(revision)
    || revision < 1
    || revision > 2_147_483_647
  ) {
    return reconciliation();
  }
  return Object.freeze({ kind, id, revision });
}

function sameRef<K extends string>(
  left: Readonly<{ kind: K; id: string; revision: number }>,
  right: Readonly<{ kind: K; id: string; revision: number }>,
): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function chunksFor(text: string): AsyncIterable<Uint8Array> {
  const privateBytes = ENCODER.encode(text);
  return Object.freeze({
    async *[Symbol.asyncIterator](): AsyncGenerator<Uint8Array, void, undefined> {
      for (let offset = 0; offset < privateBytes.byteLength; offset += CHUNK_BYTES) {
        const end = Math.min(offset + CHUNK_BYTES, privateBytes.byteLength);
        yield new Uint8Array(privateBytes.slice(offset, end));
      }
    },
  });
}

function captureWriteInput(input: unknown): Readonly<{
  artifact: ProviderArtifactFinishedV1;
  signal?: AbortSignal;
}> {
  preflightWriteGraph(input);
  const values = readExact(input, ["schemaVersion", "artifact"], ["signal"]);
  if (values.get("schemaVersion") !== 1) return invalid();
  let signal: AbortSignal | undefined;
  if (values.has("signal")) {
    const rawSignal = values.get("signal");
    if (typeof AbortSignal === "undefined" || !(rawSignal instanceof AbortSignal)) return invalid();
    signal = rawSignal;
  }
  const artifact = validateProviderArtifactFinishedV1(values.get("artifact"));
  return Object.freeze({ artifact, ...(signal ? { signal } : {}) });
}

function mapValidated(input: Readonly<{
  artifact: ProviderArtifactFinishedV1;
  signal?: AbortSignal;
}>): ResultResourceCreateInput {
  const artifact = input.artifact;
  return Object.freeze({
    resourceId: artifact.resourceId,
    sessionRef: artifact.identity.sessionRef,
    kind: "text",
    mediaType: "text/plain",
    chunks: chunksFor(artifact.text.text),
    declaredBytes: artifact.text.utf8Bytes,
    maxBytes: 1_048_576,
    expectedContentDigest: artifact.text.contentDigest,
    lineage: Object.freeze([]),
    producedByOperationRef: artifact.identity.operationRef,
    producedByAttemptRef: artifact.identity.attemptRef,
    retention: Object.freeze({ kind: "session" }),
    idempotencyKey: artifact.idempotencyKey,
    ...(input.signal ? { signal: input.signal } : {}),
  });
}

export function mapProviderArtifactToResultResourceCreateInputV1(input: unknown): ResultResourceCreateInput {
  return mapValidated(captureWriteInput(input));
}

function captureCreate(resources: unknown): ResultResourceApi["create"] {
  if ((typeof resources !== "object" && typeof resources !== "function") || resources === null) return invalid();
  try {
    const descriptor = Object.getOwnPropertyDescriptor(resources, "create");
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || typeof descriptor.value !== "function") return invalid();
    return descriptor.value as ResultResourceApi["create"];
  } catch {
    return invalid();
  }
}

function safeInteger(input: unknown): input is number {
  return typeof input === "number" && Number.isSafeInteger(input) && !Object.is(input, -0) && input >= 0;
}

function validatePublishedSnapshot(
  input: unknown,
  mapped: ResultResourceCreateInput,
): ResultResourceSnapshot["ref"] {
  let values: Values;
  try {
    preflightPublishedGraph(input);
    values = readExact(input, [
      "ref", "sessionRef", "state", "kind", "mediaType", "byteLength", "contentDigest", "lineage",
      "producedByAttemptRef", "retention", "retentionRevision", "createdAtMs", "updatedAtMs",
    ]);
  } catch {
    return reconciliation();
  }
  try {
    const ref = copyRef(values.get("ref"), "result-resource");
    const sessionRef = copyRef(values.get("sessionRef"), "session");
    const attemptRef = copyRef(values.get("producedByAttemptRef"), "attempt");
    const lineage = values.get("lineage");
    const retention = values.get("retention");
    if (!Array.isArray(lineage) || Object.getPrototypeOf(lineage) !== Array.prototype || Reflect.ownKeys(lineage).length !== 1 || lineage.length !== 0) return reconciliation();
    const retentionValues = readExact(retention, ["kind"]);
    const expectedRef = Object.freeze({ kind: "result-resource" as const, id: mapped.resourceId, revision: 1 });
    if (
      !sameRef(ref, expectedRef)
      || !sameRef(sessionRef, mapped.sessionRef)
      || !mapped.producedByAttemptRef
      || !sameRef(attemptRef, mapped.producedByAttemptRef)
      || values.get("state") !== "published"
      || values.get("kind") !== mapped.kind
      || values.get("mediaType") !== mapped.mediaType
      || values.get("byteLength") !== mapped.declaredBytes
      || values.get("contentDigest") !== mapped.expectedContentDigest
      || retentionValues.get("kind") !== "session"
      || !safeInteger(values.get("retentionRevision"))
      || (values.get("retentionRevision") as number) < 1
      || !safeInteger(values.get("createdAtMs"))
      || !safeInteger(values.get("updatedAtMs"))
      || (values.get("updatedAtMs") as number) < (values.get("createdAtMs") as number)
    ) {
      return reconciliation();
    }
    return ref;
  } catch {
    return reconciliation();
  }
}

export function createProviderArtifactResultResourceWriterV1(input: unknown): ProviderArtifactResultResourceWriterV1 {
  const values = readExact(input, ["resources"]);
  const create = captureCreate(values.get("resources"));
  return Object.freeze({
    async create(raw: unknown): Promise<ProviderArtifactResultResourceReceiptV1> {
      const captured = captureWriteInput(raw);
      const mapped = mapValidated(captured);
      const snapshot = await create(mapped);
      const resourceRef = validatePublishedSnapshot(snapshot, mapped);
      return Object.freeze({
        schemaVersion: 1,
        resourceRef,
        artifactFingerprint: captured.artifact.artifactFingerprint,
        contentDigest: captured.artifact.text.contentDigest,
        byteLength: captured.artifact.text.utf8Bytes,
      });
    },
  });
}
