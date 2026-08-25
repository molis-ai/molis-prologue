import type { OwnerScope } from "../contract.js";
import type { RuntimeHostError } from "../errors.js";
import type { TauriBridge } from "./bridge.js";
import {
  computeResultResourceManifestDigest,
  RESULT_RESOURCE_CHUNK_BYTES,
  validateResultResourcePublishedManifest,
  validateResultResourceRetentionControl,
} from "../../session/core/domain/result-resource.js";
import type {
  ResultResourcePublishedManifestV1,
  ResultResourceRetentionControlV1,
  Sha256Digest,
} from "../../session/core/domain/result-resource.js";
import type {
  ResultResourceStageRef,
  ResultResourceStorePort,
  ResultResourceWriteInspection,
} from "../../session/core/ports/result-resource-store.js";

export const ITEM04_RESULT_RESOURCE_STORE_SOURCE = Symbol("prologue.item04-result-resource-store-source");

const COMMANDS = Object.freeze({
  capabilities: "plugin:prologue-host|item04_result_resource_capabilities_v1",
  inspectWrite: "plugin:prologue-host|item04_result_resource_inspect_write_v1",
  beginStage: "plugin:prologue-host|item04_result_resource_begin_stage_v1",
  appendChunk: "plugin:prologue-host|item04_result_resource_append_chunk_v1",
  finalizeIndex: "plugin:prologue-host|item04_result_resource_finalize_index_v1",
  publish: "plugin:prologue-host|item04_result_resource_publish_v1",
  getPublished: "plugin:prologue-host|item04_result_resource_get_published_v1",
  getControl: "plugin:prologue-host|item04_result_resource_get_control_v1",
  listPublished: "plugin:prologue-host|item04_result_resource_list_published_v1",
  readChunk: "plugin:prologue-host|item04_result_resource_read_chunk_v1",
});

type Command = typeof COMMANDS[keyof typeof COMMANDS];
type ResultResourceBridge = Pick<TauriBridge,
  | "item04ResultResourceCapabilities" | "item04ResultResourceInspectWrite"
  | "item04ResultResourceBeginStage" | "item04ResultResourceAppendChunk"
  | "item04ResultResourceFinalizeIndex" | "item04ResultResourcePublish"
  | "item04ResultResourceGetPublished" | "item04ResultResourceGetControl"
  | "item04ResultResourceListPublished" | "item04ResultResourceReadChunk"
>;

export type Item04ResultResourceStoreSource = Readonly<{
  getOwner(): OwnerScope;
  getBridge(): ResultResourceBridge;
  requireCommand(command: Command): void;
  quarantine(error: RuntimeHostError): never;
}>;

type Exact = ReadonlyMap<string, unknown>;
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const MAX_REVISION = 2_147_483_647;
const MAX_RESOURCE_BYTES = 67_108_864;
const MAX_LIST_LIMIT = 200;
const KINDS = Object.freeze(["text", "binary", "json", "multimodal", "evidence"] as const);
const RETENTION_KINDS = Object.freeze(["session", "until", "pinned"] as const);

function invalid(): never { throw new TypeError("RESOURCE_INVALID"); }

function exact(input: unknown, required: readonly string[], optional: readonly string[] = []): Exact | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const keys = Reflect.ownKeys(input);
    if (keys.length < required.length || keys.length > required.length + optional.length) return undefined;
    const values = new Map<string, unknown>();
    for (const key of keys) {
      if (typeof key !== "string" || (!required.includes(key) && !optional.includes(key))) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) return undefined;
      values.set(key, descriptor.value);
    }
    if (required.some((key) => !values.has(key))) return undefined;
    return values;
  } catch { return undefined; }
}

function integer(input: unknown, minimum = 0, maximum = Number.MAX_SAFE_INTEGER): input is number {
  return typeof input === "number" && Number.isInteger(input) && !Object.is(input, -0) && input >= minimum && input <= maximum;
}

function digest(input: unknown): input is Sha256Digest { return typeof input === "string" && DIGEST.test(input); }
function id(input: unknown): input is string { return typeof input === "string" && ID.test(input) && new TextEncoder().encode(input).byteLength <= 256; }

function closedCopy(input: unknown, depth = 0): unknown {
  if (depth > 12) return invalid();
  if (input === null || typeof input === "string" || typeof input === "boolean") return input;
  if (typeof input === "number") return Number.isSafeInteger(input) && !Object.is(input, -0) ? input : invalid();
  if (input instanceof Uint8Array && Object.getPrototypeOf(input) === Uint8Array.prototype) return new Uint8Array(input);
  if (Array.isArray(input)) {
    if (Object.getPrototypeOf(input) !== Array.prototype || Reflect.ownKeys(input).length !== input.length + 1) return invalid();
    const values: unknown[] = [];
    for (let index = 0; index < input.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return invalid();
      values.push(closedCopy(descriptor.value, depth + 1));
    }
    return Object.freeze(values);
  }
  if (typeof input !== "object" || Object.getPrototypeOf(input) !== Object.prototype) return invalid();
  const output: Record<string, unknown> = {};
  for (const key of Reflect.ownKeys(input)) {
    if (typeof key !== "string") return invalid();
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) return invalid();
    output[key] = closedCopy(descriptor.value, depth + 1);
  }
  return Object.freeze(output);
}

function base64(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let output = "";
  for (let index = 0; index < bytes.byteLength; index += 3) {
    const first = bytes[index] ?? 0;
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    output += alphabet[first >>> 2] ?? "";
    output += alphabet[((first & 3) << 4) | ((second ?? 0) >>> 4)] ?? "";
    output += second === undefined ? "=" : alphabet[((second & 15) << 2) | ((third ?? 0) >>> 6)] ?? "";
    output += third === undefined ? "=" : alphabet[third & 63] ?? "";
  }
  return output;
}

function decodeBase64(input: unknown, maximum: number): Uint8Array | undefined {
  if (typeof input !== "string" || input.length > Math.ceil(maximum / 3) * 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(input)) return undefined;
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const bytes: number[] = [];
  for (let index = 0; index < input.length; index += 4) {
    const a = alphabet.indexOf(input[index] ?? ""); const b = alphabet.indexOf(input[index + 1] ?? "");
    const c = input[index + 2] === "=" ? 0 : alphabet.indexOf(input[index + 2] ?? "");
    const d = input[index + 3] === "=" ? 0 : alphabet.indexOf(input[index + 3] ?? "");
    if (a < 0 || b < 0 || c < 0 || d < 0) return undefined;
    bytes.push((a << 2) | (b >>> 4));
    if (input[index + 2] !== "=") bytes.push(((b & 15) << 4) | (c >>> 2));
    if (input[index + 3] !== "=") bytes.push(((c & 3) << 6) | d);
  }
  if (bytes.length > maximum) return undefined;
  const output = new Uint8Array(bytes);
  return base64(output) === input ? output : undefined;
}

function binaryCursorSnapshot(input: unknown): number | undefined {
  if (typeof input !== "string" || input.length !== 76 || !/^[A-Za-z0-9_-]{76}$/.test(input)) return undefined;
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const bytes: number[] = [];
  for (let index = 0; index < input.length; index += 4) {
    const a = alphabet.indexOf(input[index] ?? "");
    const b = alphabet.indexOf(input[index + 1] ?? "");
    const c = alphabet.indexOf(input[index + 2] ?? "");
    const d = alphabet.indexOf(input[index + 3] ?? "");
    if (a < 0 || b < 0 || c < 0 || d < 0) return undefined;
    bytes.push((a << 2) | (b >>> 4), ((b & 15) << 4) | (c >>> 2), ((c & 3) << 6) | d);
  }
  if (bytes.length !== 57 || bytes[0] !== 1) return undefined;
  let snapshot = 0;
  for (let index = 1; index <= 8; index += 1) snapshot = snapshot * 256 + (bytes[index] ?? 0);
  return Number.isSafeInteger(snapshot) ? snapshot : undefined;
}

function runtimeError(input: unknown): RuntimeHostError | undefined {
  if (typeof input !== "object" || input === null || !Object.isFrozen(input)) return undefined;
  try {
    const code = Object.getOwnPropertyDescriptor(input, "code")?.value;
    return typeof code === "string" ? input as RuntimeHostError : undefined;
  } catch { return undefined; }
}

function resourceError(error: unknown, source: Item04ResultResourceStoreSource): never {
  const host = runtimeError(error);
  if (!host) throw error;
  if (host.code === "HOST_TRANSPORT_UNAVAILABLE" || host.code === "HOST_RESPONSE_INVALID") return source.quarantine(host);
  if (host.code === "REVISION_CONFLICT" && integer(host.currentRevision, 1, 2_147_483_647)) {
    throw Object.freeze({code: "REVISION_CONFLICT" as const, retry: "new_operation" as const, recovery: "refresh_ref" as const, currentRevision: host.currentRevision});
  }
  if (host.code === "NOT_FOUND") throw Object.freeze({code: "RESOURCE_NOT_FOUND" as const, retry: "never" as const, recovery: "fix_input" as const});
  if (host.code === "IDEMPOTENCY_CONFLICT") throw Object.freeze({code: "IDEMPOTENCY_CONFLICT" as const, retry: "never" as const, recovery: "fix_input" as const});
  throw host;
}

function responseInvalid(source: Item04ResultResourceStoreSource): never {
  return source.quarantine(Object.freeze(Object.assign(new Error("HOST_RESPONSE_INVALID"), {
    name: "RuntimeHostError", code: "HOST_RESPONSE_INVALID", retry: "after_restart", recovery: "reopen_runtime", stack: undefined,
  })) as unknown as RuntimeHostError);
}

function owner(source: Item04ResultResourceStoreSource): OwnerScope { return source.getOwner(); }
async function call(source: Item04ResultResourceStoreSource, command: Command, operation: keyof ResultResourceBridge, payload: unknown): Promise<unknown> {
  try {
    source.requireCommand(command);
    return await source.getBridge()[operation](payload);
  } catch (error) { return resourceError(error, source); }
}

function manifest(input: unknown, source: Item04ResultResourceStoreSource): ResultResourcePublishedManifestV1 {
  try { return validateResultResourcePublishedManifest(input); } catch { return responseInvalid(source); }
}

function control(input: unknown, source: Item04ResultResourceStoreSource): ResultResourceRetentionControlV1 {
  try { return validateResultResourceRetentionControl(input); } catch { return responseInvalid(source); }
}

function clock(input: unknown): Readonly<{wallTimeMs: number; monotonicMs: number; clockFingerprint: string}> | undefined {
  const values = exact(input, ["wallTimeMs", "monotonicMs", "clockFingerprint"]);
  if (!values || !integer(values.get("wallTimeMs")) || !integer(values.get("monotonicMs")) || !id(values.get("clockFingerprint"))) return undefined;
  return Object.freeze({wallTimeMs: values.get("wallTimeMs") as number, monotonicMs: values.get("monotonicMs") as number, clockFingerprint: values.get("clockFingerprint") as string});
}

function exactRef(input: unknown, kind: "session" | "result-resource"): Readonly<{kind: typeof kind; id: string; revision: number}> | undefined {
  const values = exact(input, ["kind", "id", "revision"]);
  if (!values || values.get("kind") !== kind || !id(values.get("id")) || !integer(values.get("revision"), 1, MAX_REVISION)) return undefined;
  return Object.freeze({kind, id: values.get("id") as string, revision: values.get("revision") as number});
}

function readAborted(input: unknown): boolean | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const aborted = Reflect.get(input, "aborted");
    return typeof aborted === "boolean" ? aborted : undefined;
  } catch {
    return undefined;
  }
}

function stringSet(input: unknown, allowed: readonly string[]): readonly string[] | undefined {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype || input.length < 1 || input.length > allowed.length || Reflect.ownKeys(input).length !== input.length + 1) return undefined;
  const output: string[] = [];
  for (let index = 0; index < input.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || typeof descriptor.value !== "string" || !allowed.includes(descriptor.value) || output.includes(descriptor.value)) return undefined;
    output.push(descriptor.value);
  }
  return Object.freeze(output);
}

function unpublishedManifest(input: unknown): Omit<ResultResourcePublishedManifestV1, "manifestDigest"> | undefined {
  try {
    const copy = closedCopy(input) as Omit<ResultResourcePublishedManifestV1, "manifestDigest">;
    const manifestDigest = computeResultResourceManifestDigest(copy);
    const published = validateResultResourcePublishedManifest(Object.freeze({...copy, manifestDigest}));
    const {manifestDigest: _manifestDigest, ...withoutDigest} = published;
    return Object.freeze(withoutDigest);
  } catch {
    return undefined;
  }
}

function inspectInput(input: unknown): Readonly<{idempotencyKey: string; commandFingerprint: Sha256Digest}> | undefined {
  const values = exact(input, ["idempotencyKey", "commandFingerprint"]);
  if (!values || !id(values.get("idempotencyKey")) || !digest(values.get("commandFingerprint"))) return undefined;
  return Object.freeze({idempotencyKey: values.get("idempotencyKey") as string, commandFingerprint: values.get("commandFingerprint") as Sha256Digest});
}

function beginInput(input: unknown) {
  const values = exact(input, ["idempotencyKey", "commandFingerprint", "resourceId", "sessionRef", "expectedHeadRevision", "maxBytes", "clockReading", "sessionFenceDigest"], ["attemptFenceDigest"]);
  const sessionRef = values ? exactRef(values.get("sessionRef"), "session") : undefined;
  const clockReading = values ? clock(values.get("clockReading")) : undefined;
  const attemptFenceDigest = values?.get("attemptFenceDigest");
  if (!values || !id(values.get("idempotencyKey")) || !digest(values.get("commandFingerprint")) || !id(values.get("resourceId")) || !sessionRef || !integer(values.get("expectedHeadRevision"), 0, MAX_REVISION - 1) || !integer(values.get("maxBytes"), 1, MAX_RESOURCE_BYTES) || !clockReading || !digest(values.get("sessionFenceDigest")) || (values.has("attemptFenceDigest") && !digest(attemptFenceDigest))) return undefined;
  return Object.freeze({
    idempotencyKey: values.get("idempotencyKey") as string,
    commandFingerprint: values.get("commandFingerprint") as Sha256Digest,
    resourceId: values.get("resourceId") as string,
    sessionRef,
    expectedHeadRevision: values.get("expectedHeadRevision") as number,
    maxBytes: values.get("maxBytes") as number,
    clockReading,
    sessionFenceDigest: values.get("sessionFenceDigest") as Sha256Digest,
    ...(digest(attemptFenceDigest) ? {attemptFenceDigest} : {}),
  });
}

function finalizeInput(input: unknown) {
  const values = exact(input, ["stageRef", "commandFingerprint", "chunkCount", "byteLength"]);
  if (!values || !id(values.get("stageRef")) || !digest(values.get("commandFingerprint")) || !integer(values.get("chunkCount"), 0, MAX_REVISION) || !integer(values.get("byteLength"), 0, MAX_RESOURCE_BYTES)) return undefined;
  return Object.freeze({stageRef: values.get("stageRef") as ResultResourceStageRef, commandFingerprint: values.get("commandFingerprint") as Sha256Digest, chunkCount: values.get("chunkCount") as number, byteLength: values.get("byteLength") as number});
}

function publishInput(input: unknown) {
  const values = exact(input, ["stageRef", "idempotencyKey", "commandFingerprint", "expectedHeadRevision", "expectedByteLength", "expectedContentDigest", "manifest"]);
  const unpublished = values ? unpublishedManifest(values.get("manifest")) : undefined;
  if (!values || !id(values.get("stageRef")) || !id(values.get("idempotencyKey")) || !digest(values.get("commandFingerprint")) || !integer(values.get("expectedHeadRevision"), 0, MAX_REVISION - 1) || !integer(values.get("expectedByteLength"), 0, MAX_RESOURCE_BYTES) || !digest(values.get("expectedContentDigest")) || !unpublished || unpublished.byteLength !== values.get("expectedByteLength") || unpublished.contentDigest !== values.get("expectedContentDigest")) return undefined;
  return Object.freeze({stageRef: values.get("stageRef") as ResultResourceStageRef, idempotencyKey: values.get("idempotencyKey") as string, commandFingerprint: values.get("commandFingerprint") as Sha256Digest, expectedHeadRevision: values.get("expectedHeadRevision") as number, expectedByteLength: values.get("expectedByteLength") as number, expectedContentDigest: values.get("expectedContentDigest") as Sha256Digest, manifest: unpublished});
}

function listInput(input: unknown) {
  const values = exact(input, ["sessionRef", "limit", "snapshotWallTimeMs"], ["kinds", "retentionKinds", "cursor"]);
  const sessionRef = values ? exactRef(values.get("sessionRef"), "session") : undefined;
  const kinds = values?.has("kinds") ? stringSet(values.get("kinds"), KINDS) : undefined;
  const retentionKinds = values?.has("retentionKinds") ? stringSet(values.get("retentionKinds"), RETENTION_KINDS) : undefined;
  const cursor = values?.get("cursor");
  const cursorSnapshot = cursor === undefined ? undefined : binaryCursorSnapshot(cursor);
  if (!values || !sessionRef || !integer(values.get("limit"), 1, MAX_LIST_LIMIT) || !integer(values.get("snapshotWallTimeMs")) || (values.has("kinds") && !kinds) || (values.has("retentionKinds") && !retentionKinds) || (values.has("cursor") && cursorSnapshot === undefined)) return undefined;
  return Object.freeze({sessionRef, ...(kinds ? {kinds} : {}), ...(retentionKinds ? {retentionKinds} : {}), limit: values.get("limit") as number, ...(typeof cursor === "string" ? {cursor} : {}), snapshotWallTimeMs: cursorSnapshot ?? values.get("snapshotWallTimeMs") as number});
}

export function createTauriItem04ResultResourceStorePort(source: Item04ResultResourceStoreSource): ResultResourceStorePort {
  const sourceValues = exact(source, ["getOwner", "getBridge", "requireCommand", "quarantine"]);
  if (!sourceValues || [...sourceValues.values()].some((value) => typeof value !== "function")) return invalid();
  return Object.freeze({
    async capabilities() {
      const raw = await call(source, COMMANDS.capabilities, "item04ResultResourceCapabilities", Object.freeze({owner: owner(source)}));
      const values = exact(raw, ["schemaVersion", "maxResourceBytes", "maxOpenStages"]);
      if (!values || values.get("schemaVersion") !== 1 || !integer(values.get("maxResourceBytes"), 1) || !integer(values.get("maxOpenStages"), 1)) return responseInvalid(source);
      return Object.freeze({schemaVersion: 1 as const, maxResourceBytes: values.get("maxResourceBytes") as number, maxOpenStages: values.get("maxOpenStages") as number});
    },
    async inspectWrite(input) {
      const copy = inspectInput(input);
      if (!copy) return invalid();
      const raw = await call(source, COMMANDS.inspectWrite, "item04ResultResourceInspectWrite", Object.freeze({owner: owner(source), ...copy}));
      const kindValue = exact(raw, ["kind"], ["commandFingerprint","stageRef","nextChunkIndex","durableBytes","acceptedClock","manifest","replayed"]);
      if (!kindValue) return responseInvalid(source);
      if (kindValue.get("kind") === "absent" && kindValue.size === 1) return Object.freeze({kind:"absent" as const});
      if (kindValue.get("kind") === "staging" && kindValue.size === 6 && digest(kindValue.get("commandFingerprint")) && id(kindValue.get("stageRef")) && integer(kindValue.get("nextChunkIndex")) && integer(kindValue.get("durableBytes"))) {
        const acceptedClock = clock(kindValue.get("acceptedClock"));
        if (acceptedClock) return Object.freeze({kind:"staging" as const,commandFingerprint:kindValue.get("commandFingerprint") as Sha256Digest,stageRef:kindValue.get("stageRef") as ResultResourceStageRef,nextChunkIndex:kindValue.get("nextChunkIndex") as number,durableBytes:kindValue.get("durableBytes") as number,acceptedClock});
      }
      if (kindValue.get("kind") === "published" && kindValue.size === 4 && digest(kindValue.get("commandFingerprint")) && kindValue.get("replayed") === true) return Object.freeze({kind:"published" as const,commandFingerprint:kindValue.get("commandFingerprint") as Sha256Digest,manifest:manifest(kindValue.get("manifest"),source),replayed:true as const});
      return responseInvalid(source);
    },
    async beginStage(input) {
      const copy = beginInput(input);
      if (!copy) return invalid();
      const raw = await call(source, COMMANDS.beginStage, "item04ResultResourceBeginStage", Object.freeze({owner: owner(source), ...copy}));
      const values = exact(raw, ["stageRef","nextChunkIndex","acceptedClock","replayed"]);
      const acceptedClock = values ? clock(values.get("acceptedClock")) : undefined;
      if (!values || !id(values.get("stageRef")) || values.get("nextChunkIndex") !== 0 || !acceptedClock || typeof values.get("replayed") !== "boolean") return responseInvalid(source);
      return Object.freeze({stageRef:values.get("stageRef") as ResultResourceStageRef,nextChunkIndex:0 as const,acceptedClock,replayed:values.get("replayed") as boolean});
    },
    async appendChunk(input) {
      const values = exact(input, ["stageRef","commandFingerprint","chunkIndex","expectedDurableBytes","bytes"]);
      const bytes = values?.get("bytes");
      if (!values || !id(values.get("stageRef")) || !digest(values.get("commandFingerprint")) || !integer(values.get("chunkIndex"), 0, MAX_REVISION) || !integer(values.get("expectedDurableBytes"), 0, MAX_RESOURCE_BYTES) || !(bytes instanceof Uint8Array) || Object.getPrototypeOf(bytes) !== Uint8Array.prototype || bytes.byteLength < 1 || bytes.byteLength > RESULT_RESOURCE_CHUNK_BYTES) return invalid();
      const raw = await call(source, COMMANDS.appendChunk, "item04ResultResourceAppendChunk", Object.freeze({owner:owner(source),stageRef:values.get("stageRef"),commandFingerprint:values.get("commandFingerprint"),chunkIndex:values.get("chunkIndex"),expectedDurableBytes:values.get("expectedDurableBytes"),bytesBase64:base64(new Uint8Array(bytes))}));
      const receipt = exact(raw, ["chunkIndex","chunkDigest","durableBytes","replayed"]);
      if (!receipt || !integer(receipt.get("chunkIndex")) || !digest(receipt.get("chunkDigest")) || !integer(receipt.get("durableBytes")) || typeof receipt.get("replayed") !== "boolean") return responseInvalid(source);
      return Object.freeze({chunkIndex:receipt.get("chunkIndex") as number,chunkDigest:receipt.get("chunkDigest") as Sha256Digest,durableBytes:receipt.get("durableBytes") as number,replayed:receipt.get("replayed") as boolean});
    },
    async finalizeIndex(input) {
      const copy = finalizeInput(input);
      if (!copy) return invalid();
      const raw = await call(source, COMMANDS.finalizeIndex, "item04ResultResourceFinalizeIndex", Object.freeze({owner:owner(source),...copy}));
      const values = exact(raw, ["chunkIndexRootDigest","contentDigest","indexPageCount","replayed"]);
      if (!values || !digest(values.get("chunkIndexRootDigest")) || !digest(values.get("contentDigest")) || !integer(values.get("indexPageCount")) || typeof values.get("replayed") !== "boolean") return responseInvalid(source);
      return Object.freeze({chunkIndexRootDigest:values.get("chunkIndexRootDigest") as Sha256Digest,contentDigest:values.get("contentDigest") as Sha256Digest,indexPageCount:values.get("indexPageCount") as number,replayed:values.get("replayed") as boolean});
    },
    async publish(input) {
      const copy = publishInput(input);
      if (!copy) return invalid();
      const raw = await call(source, COMMANDS.publish, "item04ResultResourcePublish", Object.freeze({owner:owner(source),...copy}));
      const values = exact(raw, ["manifest","replayed"]);
      if (!values || typeof values.get("replayed") !== "boolean") return responseInvalid(source);
      return Object.freeze({manifest:manifest(values.get("manifest"),source),replayed:values.get("replayed") as boolean});
    },
    async getPublished(ref) {
      const copy = exactRef(ref, "result-resource");
      if (!copy) return invalid();
      const raw = await call(source, COMMANDS.getPublished, "item04ResultResourceGetPublished", Object.freeze({owner:owner(source),ref:copy}));
      return raw === null ? null : manifest(raw,source);
    },
    async getControl(ref) {
      const copy = exactRef(ref, "result-resource");
      if (!copy) return invalid();
      const raw = await call(source, COMMANDS.getControl, "item04ResultResourceGetControl", Object.freeze({owner:owner(source),ref:copy}));
      return raw === null ? null : control(raw,source);
    },
    async listPublished(input) {
      const copy = listInput(input);
      if (!copy) return invalid();
      const raw = await call(source, COMMANDS.listPublished, "item04ResultResourceListPublished", Object.freeze({owner:owner(source),...copy}));
      const values = exact(raw, ["manifests"], ["nextCursor"]);
      const rawManifests = values?.get("manifests");
      if (!values || !Array.isArray(rawManifests) || Object.getPrototypeOf(rawManifests) !== Array.prototype || rawManifests.length > input.limit) return responseInvalid(source);
      const manifests: ResultResourcePublishedManifestV1[] = [];
      for (const item of rawManifests) manifests.push(manifest(item,source));
      const nextCursor = values.get("nextCursor");
      if (nextCursor !== undefined && (typeof nextCursor !== "string" || new TextEncoder().encode(nextCursor).byteLength < 1 || new TextEncoder().encode(nextCursor).byteLength > 256 || binaryCursorSnapshot(nextCursor) === undefined)) return responseInvalid(source);
      return Object.freeze({manifests:Object.freeze(manifests),...(nextCursor === undefined ? {} : {nextCursor})});
    },
    openVerifiedRead(input) {
      const values = exact(input, ["manifest","offset","length"], ["signal"]);
      if (!values || !integer(values.get("offset")) || !integer(values.get("length"),1)) return invalid();
      const expectedManifest = validateResultResourcePublishedManifest(closedCopy(values.get("manifest")));
      const offset = values.get("offset") as number;
      const length = values.get("length") as number;
      if (offset + length > expectedManifest.byteLength) return invalid();
      const signal = values.get("signal");
      if (values.has("signal") && readAborted(signal) === undefined) return invalid();
      let consumed = 0;
      let closed = false;
      let pending = false;
      const iterator: AsyncIterableIterator<Readonly<{chunkIndex:number;absoluteOffset:number;bytes:Uint8Array;chunkDigest:Sha256Digest;chunkIndexRootDigest:Sha256Digest}>> = {
        [Symbol.asyncIterator]() { return this; },
        async next() {
          const aborted = signal === undefined ? false : readAborted(signal);
          if (aborted === undefined) return invalid();
          if (closed || consumed >= length || aborted) { closed = true; return Object.freeze({done:true as const,value:undefined}); }
          if (pending) return invalid();
          pending = true;
          try {
            const requestLength = Math.min(RESULT_RESOURCE_CHUNK_BYTES, length - consumed);
            const raw = await call(source, COMMANDS.readChunk, "item04ResultResourceReadChunk", Object.freeze({owner:owner(source),manifest:expectedManifest,offset:offset+consumed,length:requestLength,responseChunkIndex:Math.floor(consumed/RESULT_RESOURCE_CHUNK_BYTES)}));
            const receipt = exact(raw, ["chunkIndex","absoluteOffset","bytesBase64","chunkDigest","chunkIndexRootDigest"]);
            const bytes = receipt ? decodeBase64(receipt.get("bytesBase64"), RESULT_RESOURCE_CHUNK_BYTES) : undefined;
            if (!receipt || !integer(receipt.get("chunkIndex")) || receipt.get("absoluteOffset") !== offset+consumed || !bytes || bytes.byteLength !== requestLength || !digest(receipt.get("chunkDigest")) || receipt.get("chunkIndexRootDigest") !== expectedManifest.chunkIndexRootDigest) return responseInvalid(source);
            const value = Object.freeze({chunkIndex:receipt.get("chunkIndex") as number,absoluteOffset:receipt.get("absoluteOffset") as number,bytes,chunkDigest:receipt.get("chunkDigest") as Sha256Digest,chunkIndexRootDigest:receipt.get("chunkIndexRootDigest") as Sha256Digest});
            consumed += bytes.byteLength;
            return Object.freeze({done:false as const,value});
          } finally { pending = false; }
        },
        async return() { closed = true; return Object.freeze({done:true as const,value:undefined}); },
      };
      return Object.freeze(iterator);
    },
  } satisfies ResultResourceStorePort);
}
