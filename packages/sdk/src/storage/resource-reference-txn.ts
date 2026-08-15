import {
  deriveOwnerNamespaceDigest,
  type ExactRef,
  type OwnerScope,
} from "../kernel/identity.js";

export type ResourceUsePurposeV1 =
  | "model-input"
  | "function-input"
  | "tool-input"
  | "artifact-read"
  | "export";

export type ResourceHeadRetentionV1 =
  | Readonly<{ kind: "session" }>
  | Readonly<{ kind: "pinned" }>
  | Readonly<{ kind: "until"; expiresAtMs: number }>;

export interface ResourceUseBindingV1 {
  readonly ref: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly kind: string;
  readonly mediaType: string;
  readonly byteLength: number;
  readonly contentDigest: `sha256:${string}`;
  readonly manifestDigest: `sha256:${string}`;
  readonly useGuardDigest: `sha256:${string}`;
}

export interface OpaqueAtomicPutV1 {
  readonly id: string;
  readonly expectedRevision: number;
  readonly codecId: string;
  readonly codecVersion: 1;
  readonly value: Uint8Array;
}

export type ResourceReferenceTxnErrorCode =
  | "RUNTIME_OPTIONS_INVALID"
  | "CLOCK_UNSAFE"
  | "IDEMPOTENCY_CONFLICT"
  | "RESOURCE_NOT_FOUND"
  | "RESOURCE_EXPIRED"
  | "RESOURCE_IN_USE"
  | "REVISION_CONFLICT"
  | "RECONCILIATION_REQUIRED"
  | "STORAGE_UNAVAILABLE";

export type ResourceReferenceTxnError = Readonly<{
  name: "ResourceReferenceTxnError";
  code: ResourceReferenceTxnErrorCode;
  retryable: false;
  recovery: "none";
  safeContext: Readonly<{ field?: string; resourceRef?: ExactRef<"result-resource"> }>;
}>;

export type ResourceReferenceTxnResult<T> =
  | (T & { readonly status: "ok" })
  | { readonly status: "error"; readonly error: ResourceReferenceTxnError };

export interface ResourceReferenceTxnPort {
  putPublishedHead(input: unknown): Promise<ResourceReferenceTxnResult<{ revision: number }>>;
  commitDispatchedWithUse(input: unknown): Promise<
    ResourceReferenceTxnResult<{ opened: number; aggregateRevision: number }>
  >;
  closeAttemptUses(input: unknown): Promise<
    ResourceReferenceTxnResult<{ closed: number; aggregateRevision?: number }>
  >;
  preparePublishedPurge(input: unknown): Promise<ResourceReferenceTxnResult<{ gate: "closed" }>>;
  inspectOpen(input: unknown): Promise<
    ResourceReferenceTxnResult<{ state: "none" | "in-use" }>
  >;
}

const PURPOSES = Object.freeze([
  "model-input",
  "function-input",
  "tool-input",
  "artifact-read",
  "export",
] as const);

const DIGEST = /^sha256:[a-f0-9]{64}$/;
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const HEAD_KEYS = Object.freeze([
  "ref",
  "sessionRef",
  "retention",
  "manifestDigest",
  "expectedRevision",
  "idempotencyKey",
  "inputFingerprint",
  "acceptedClock",
]);
const FENCE_KEYS = Object.freeze([
  "aggregate",
  "attemptRef",
  "sessionRef",
  "purpose",
  "bindings",
  "batchGuardDigest",
  "idempotencyKey",
  "inputFingerprint",
  "acceptedClock",
]);
const CLOSE_KEYS = Object.freeze([
  "attemptRef",
  "idempotencyKey",
  "inputFingerprint",
  "acceptedClock",
  "aggregate",
]);
const PURGE_KEYS = Object.freeze([
  "ref",
  "idempotencyKey",
  "inputFingerprint",
  "acceptedClock",
  "retentionControl",
  "commandFact",
]);
const INSPECT_KEYS = Object.freeze(["ref"]);
const PUT_KEYS = Object.freeze(["id", "expectedRevision", "codecId", "codecVersion", "value"]);
const CLOCK_KEYS = Object.freeze(["wallTimeMs", "monotonicMs", "clockFingerprint"]);

type ClosedObject = Readonly<{ keys: readonly string[]; values: ReadonlyMap<string, unknown> }>;

class TxnFailure extends Error {
  readonly error: ResourceReferenceTxnError;
  constructor(error: ResourceReferenceTxnError) {
    super(error.code);
    this.error = error;
  }
}

interface HeadRow {
  recordRevision: number;
  resourceRevision: number;
  sessionRef: ExactRef<"session">;
  manifestDigest: `sha256:${string}`;
  retention: ResourceHeadRetentionV1;
}

interface UseRow {
  ref: ExactRef<"result-resource">;
  sessionRef: ExactRef<"session">;
  attemptRef: ExactRef<"attempt">;
  purpose: ResourceUsePurposeV1;
  useGuardDigest: `sha256:${string}`;
  batchGuardDigest: `sha256:${string}`;
  state: "open" | "closed";
}

interface OpaqueRow {
  revision: number;
  codecId: string;
  codecVersion: 1;
  value: Uint8Array;
}

interface MemoryState {
  heads: Map<string, HeadRow>;
  uses: Map<string, UseRow>;
  index: Map<string, "open" | "closed">;
  aggregates: Map<string, OpaqueRow>;
  refgates: Map<string, "open" | "closed">;
  extras: Map<string, OpaqueRow>;
  idempotency: Map<string, { fingerprint: string; receipt: unknown }>;
}

function fail(
  code: ResourceReferenceTxnErrorCode,
  extras?: Readonly<{ field?: string; resourceRef?: ExactRef<"result-resource"> }>,
): never {
  throw new TxnFailure(
    Object.freeze({
      name: "ResourceReferenceTxnError",
      code,
      retryable: false,
      recovery: "none",
      safeContext: Object.freeze({ ...extras }),
    }),
  );
}

function readClosedObject(value: unknown): ClosedObject | undefined {
  if (value === null || typeof value !== "object") return undefined;
  const keys: string[] = [];
  const values = new Map<string, unknown>();
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string") return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || descriptor.get || descriptor.set) {
      return undefined;
    }
    keys.push(key);
    values.set(key, descriptor.value);
  }
  return { keys, values };
}

function requireObject(value: unknown, field: string): ClosedObject {
  const object = readClosedObject(value);
  if (!object) fail("RUNTIME_OPTIONS_INVALID", { field });
  return object;
}

function extraKey(keys: readonly string[], allow: readonly string[]): string | undefined {
  const allowSet = new Set(allow);
  const extras = keys.filter((key) => !allowSet.has(key)).sort((left, right) => (left < right ? -1 : 1));
  return extras[0];
}

function copyRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function decodeExactRef<K extends string>(
  value: unknown,
  field: string,
  expectedKind: K,
): ExactRef<K> {
  const object = requireObject(value, field);
  if (extraKey(object.keys, ["kind", "id", "revision"])) {
    fail("RUNTIME_OPTIONS_INVALID", { field });
  }
  const kind = object.values.get("kind");
  const id = object.values.get("id");
  const revision = object.values.get("revision");
  if (
    kind !== expectedKind
    || typeof id !== "string"
    || !SAFE_ID.test(id)
    || typeof revision !== "number"
    || !Number.isInteger(revision)
    || Object.is(revision, -0)
    || revision < 1
    || revision > 2_147_483_647
  ) {
    fail("RUNTIME_OPTIONS_INVALID", { field });
  }
  return copyRef({ kind: expectedKind, id, revision });
}

function decodeDigest(value: unknown, field: string): `sha256:${string}` {
  if (typeof value !== "string" || !DIGEST.test(value)) {
    fail("RUNTIME_OPTIONS_INVALID", { field });
  }
  return value as `sha256:${string}`;
}

function decodeSafeId(value: unknown, field: string): string {
  if (typeof value !== "string" || !SAFE_ID.test(value)) {
    fail("RUNTIME_OPTIONS_INVALID", { field });
  }
  return value;
}

function decodeRevision(value: unknown, field: string, allowZero: boolean): number {
  if (
    typeof value !== "number"
    || !Number.isInteger(value)
    || Object.is(value, -0)
    || value < (allowZero ? 0 : 1)
    || value > 2_147_483_647
  ) {
    fail("RUNTIME_OPTIONS_INVALID", { field });
  }
  return value;
}

function decodeClock(value: unknown): Readonly<{
  wallTimeMs: number;
  monotonicMs: number;
  clockFingerprint: string;
}> {
  const object = requireObject(value, "/acceptedClock");
  if (extraKey(object.keys, CLOCK_KEYS) || CLOCK_KEYS.some((key) => !object.values.has(key))) {
    fail("CLOCK_UNSAFE", { field: "/acceptedClock" });
  }
  const wallTimeMs = object.values.get("wallTimeMs");
  const monotonicMs = object.values.get("monotonicMs");
  const clockFingerprint = object.values.get("clockFingerprint");
  if (
    typeof wallTimeMs !== "number"
    || typeof monotonicMs !== "number"
    || !Number.isInteger(wallTimeMs)
    || !Number.isInteger(monotonicMs)
    || Object.is(wallTimeMs, -0)
    || Object.is(monotonicMs, -0)
    || wallTimeMs < 0
    || monotonicMs < 0
    || typeof clockFingerprint !== "string"
    || !SAFE_ID.test(clockFingerprint)
  ) {
    fail("CLOCK_UNSAFE", { field: "/acceptedClock" });
  }
  return { wallTimeMs, monotonicMs, clockFingerprint };
}

function decodeRetention(value: unknown): ResourceHeadRetentionV1 {
  const object = requireObject(value, "/retention");
  const kind = object.values.get("kind");
  if (kind === "session" || kind === "pinned") {
    if (object.keys.length !== 1) fail("RUNTIME_OPTIONS_INVALID", { field: "/retention" });
    return Object.freeze({ kind });
  }
  if (kind === "until") {
    if (extraKey(object.keys, ["kind", "expiresAtMs"])) {
      fail("RUNTIME_OPTIONS_INVALID", { field: "/retention" });
    }
    const expiresAtMs = decodeRevision(object.values.get("expiresAtMs"), "/retention/expiresAtMs", true);
    return Object.freeze({ kind: "until", expiresAtMs });
  }
  fail("RUNTIME_OPTIONS_INVALID", { field: "/retention" });
}

function decodeOpaquePut(value: unknown, field: string): OpaqueAtomicPutV1 {
  const object = requireObject(value, field);
  if (extraKey(object.keys, PUT_KEYS) || PUT_KEYS.some((key) => !object.values.has(key))) {
    fail("RUNTIME_OPTIONS_INVALID", { field });
  }
  const bytes = object.values.get("value");
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 1 || bytes.byteLength > 1_048_576) {
    fail("RUNTIME_OPTIONS_INVALID", { field: `${field}/value` });
  }
  const codecVersion = object.values.get("codecVersion");
  if (codecVersion !== 1) fail("RUNTIME_OPTIONS_INVALID", { field: `${field}/codecVersion` });
  return {
    id: decodeSafeId(object.values.get("id"), `${field}/id`),
    expectedRevision: decodeRevision(object.values.get("expectedRevision"), `${field}/expectedRevision`, true),
    codecId: decodeSafeId(object.values.get("codecId"), `${field}/codecId`),
    codecVersion: 1,
    value: bytes,
  };
}

function decodeBinding(value: unknown, field: string): ResourceUseBindingV1 {
  const object = requireObject(value, field);
  const allow = [
    "ref",
    "sessionRef",
    "kind",
    "mediaType",
    "byteLength",
    "contentDigest",
    "manifestDigest",
    "useGuardDigest",
  ];
  if (extraKey(object.keys, allow) || allow.some((key) => !object.values.has(key))) {
    fail("RUNTIME_OPTIONS_INVALID", { field });
  }
  const kind = object.values.get("kind");
  const mediaType = object.values.get("mediaType");
  const byteLength = object.values.get("byteLength");
  if (typeof kind !== "string" || kind.length < 1 || kind.length > 128) {
    fail("RUNTIME_OPTIONS_INVALID", { field: `${field}/kind` });
  }
  if (typeof mediaType !== "string" || mediaType.length < 1 || mediaType.length > 256) {
    fail("RUNTIME_OPTIONS_INVALID", { field: `${field}/mediaType` });
  }
  if (
    typeof byteLength !== "number"
    || !Number.isInteger(byteLength)
    || Object.is(byteLength, -0)
    || byteLength < 0
  ) {
    fail("RUNTIME_OPTIONS_INVALID", { field: `${field}/byteLength` });
  }
  return Object.freeze({
    ref: decodeExactRef(object.values.get("ref"), `${field}/ref`, "result-resource"),
    sessionRef: decodeExactRef(object.values.get("sessionRef"), `${field}/sessionRef`, "session"),
    kind,
    mediaType,
    byteLength,
    contentDigest: decodeDigest(object.values.get("contentDigest"), `${field}/contentDigest`),
    manifestDigest: decodeDigest(object.values.get("manifestDigest"), `${field}/manifestDigest`),
    useGuardDigest: decodeDigest(object.values.get("useGuardDigest"), `${field}/useGuardDigest`),
  });
}

function indexKey(ref: ExactRef<"result-resource">, attemptId: string): string {
  return `${ref.id}\0${ref.revision}\0${attemptId}`;
}

function useId(attemptId: string, ref: ExactRef<"result-resource">): string {
  return `${attemptId}\0${ref.id}\0${ref.revision}`;
}

function replay<T>(stored: unknown): T {
  return stored as T;
}

function cloneMemory(state: MemoryState): MemoryState {
  return {
    heads: new Map(state.heads),
    uses: new Map([...state.uses].map(([key, row]) => [key, { ...row }])),
    index: new Map(state.index),
    aggregates: new Map(state.aggregates),
    refgates: new Map(state.refgates),
    extras: new Map(state.extras),
    idempotency: new Map(state.idempotency),
  };
}

function restoreMemory(target: MemoryState, source: MemoryState): void {
  target.heads = source.heads;
  target.uses = source.uses;
  target.index = source.index;
  target.aggregates = source.aggregates;
  target.refgates = source.refgates;
  target.extras = source.extras;
  target.idempotency = source.idempotency;
}

function casOpaque(row: OpaqueRow | undefined, put: OpaqueAtomicPutV1): OpaqueRow {
  const current = row?.revision ?? 0;
  if (current !== put.expectedRevision) fail("REVISION_CONFLICT");
  return {
    revision: current + 1,
    codecId: put.codecId,
    codecVersion: 1,
    value: put.value.slice(),
  };
}

export function createResourceReferenceMemoryTxn(input: Readonly<{
  owner: OwnerScope;
}>): ResourceReferenceTxnPort {
  deriveOwnerNamespaceDigest(input.owner);
  const state: MemoryState = {
    heads: new Map(),
    uses: new Map(),
    index: new Map(),
    aggregates: new Map(),
    refgates: new Map(),
    extras: new Map(),
    idempotency: new Map(),
  };

  function idempotent<T extends { status: "ok" }>(
    operation: string,
    key: string,
    fingerprint: string,
    run: () => T,
  ): T {
    const slot = `${operation}\0${key}`;
    const existing = state.idempotency.get(slot);
    if (existing) {
      if (existing.fingerprint !== fingerprint) fail("IDEMPOTENCY_CONFLICT");
      return replay(existing.receipt);
    }
    const receipt = run();
    state.idempotency.set(slot, { fingerprint, receipt });
    return receipt;
  }

  function wrap<T extends { readonly status: "ok" }>(run: () => T): ResourceReferenceTxnResult<Omit<T, "status">> {
    try {
      const receipt = run();
      return receipt as ResourceReferenceTxnResult<Omit<T, "status">>;
    } catch (error) {
      if (error instanceof TxnFailure) return { status: "error", error: error.error };
      fail("STORAGE_UNAVAILABLE");
    }
  }

  return {
    async putPublishedHead(raw) {
      return wrap(() => {
        const object = requireObject(raw, "/input");
        const unknown = extraKey(object.keys, HEAD_KEYS);
        if (unknown) fail("RUNTIME_OPTIONS_INVALID", { field: `/${unknown}` });
        for (const key of HEAD_KEYS) {
          if (!object.values.has(key)) fail("RUNTIME_OPTIONS_INVALID", { field: `/${key}` });
        }
        decodeClock(object.values.get("acceptedClock"));
        const ref = decodeExactRef(object.values.get("ref"), "/ref", "result-resource");
        const sessionRef = decodeExactRef(object.values.get("sessionRef"), "/sessionRef", "session");
        const retention = decodeRetention(object.values.get("retention"));
        const manifestDigest = decodeDigest(object.values.get("manifestDigest"), "/manifestDigest");
        const expectedRevision = decodeRevision(
          object.values.get("expectedRevision"),
          "/expectedRevision",
          true,
        );
        const idempotencyKey = decodeSafeId(object.values.get("idempotencyKey"), "/idempotencyKey");
        const inputFingerprint = decodeDigest(object.values.get("inputFingerprint"), "/inputFingerprint");
        return idempotent("resource-reference-head-put-v1", idempotencyKey, inputFingerprint, () => {
          const current = state.heads.get(ref.id);
          const currentRevision = current?.recordRevision ?? 0;
          if (currentRevision !== expectedRevision) fail("REVISION_CONFLICT", { resourceRef: ref });
          state.heads.set(ref.id, {
            recordRevision: currentRevision + 1,
            resourceRevision: ref.revision,
            sessionRef,
            manifestDigest,
            retention,
          });
          return { status: "ok", revision: currentRevision + 1 };
        });
      });
    },

    async commitDispatchedWithUse(raw) {
      return wrap(() => {
        const object = requireObject(raw, "/input");
        const unknown = extraKey(object.keys, FENCE_KEYS);
        if (unknown) fail("RUNTIME_OPTIONS_INVALID", { field: `/${unknown}` });
        for (const key of FENCE_KEYS) {
          if (!object.values.has(key)) fail("RUNTIME_OPTIONS_INVALID", { field: `/${key}` });
        }
        const clock = decodeClock(object.values.get("acceptedClock"));
        const aggregate = decodeOpaquePut(object.values.get("aggregate"), "/aggregate");
        const attemptRef = decodeExactRef(object.values.get("attemptRef"), "/attemptRef", "attempt");
        const sessionRef = decodeExactRef(object.values.get("sessionRef"), "/sessionRef", "session");
        const purpose = object.values.get("purpose");
        if (!PURPOSES.includes(purpose as ResourceUsePurposeV1)) {
          fail("RUNTIME_OPTIONS_INVALID", { field: "/purpose" });
        }
        const bindingsRaw = object.values.get("bindings");
        if (!Array.isArray(bindingsRaw) || bindingsRaw.length < 1 || bindingsRaw.length > 32) {
          fail("RUNTIME_OPTIONS_INVALID", { field: "/bindings" });
        }
        const bindings = bindingsRaw.map((item, index) => decodeBinding(item, `/bindings/${index}`));
        const seen = new Set<string>();
        for (const binding of bindings) {
          const key = `${binding.ref.id}\0${binding.ref.revision}`;
          if (seen.has(key)) fail("RUNTIME_OPTIONS_INVALID", { field: "/bindings" });
          seen.add(key);
        }
        const batchGuardDigest = decodeDigest(object.values.get("batchGuardDigest"), "/batchGuardDigest");
        const idempotencyKey = decodeSafeId(object.values.get("idempotencyKey"), "/idempotencyKey");
        const inputFingerprint = decodeDigest(object.values.get("inputFingerprint"), "/inputFingerprint");
        return idempotent("resource-reference-fence-v1", idempotencyKey, inputFingerprint, () => {
          const snapshot = cloneMemory(state);
          for (const binding of bindings) {
            const head = state.heads.get(binding.ref.id);
            const gate = state.refgates.get(binding.ref.id);
            if (!head || !sameRef(head.sessionRef, binding.sessionRef) || head.resourceRevision !== binding.ref.revision || gate === "closed") {
              fail("RESOURCE_NOT_FOUND", { resourceRef: binding.ref });
            }
            if (head.retention.kind === "until" && head.retention.expiresAtMs <= clock.wallTimeMs) {
              fail("RESOURCE_EXPIRED", { resourceRef: binding.ref });
            }
            if (head.manifestDigest !== binding.manifestDigest || !sameRef(head.sessionRef, sessionRef)) {
              fail("RECONCILIATION_REQUIRED", { resourceRef: binding.ref });
            }
            const slot = indexKey(binding.ref, attemptRef.id);
            if (state.index.get(slot) === "open") fail("REVISION_CONFLICT", { resourceRef: binding.ref });
          }
          for (const binding of bindings) {
            state.index.set(indexKey(binding.ref, attemptRef.id), "open");
            state.uses.set(useId(attemptRef.id, binding.ref), {
              ref: binding.ref,
              sessionRef: binding.sessionRef,
              attemptRef,
              purpose: purpose as ResourceUsePurposeV1,
              useGuardDigest: binding.useGuardDigest,
              batchGuardDigest,
              state: "open",
            });
          }
          try {
            state.aggregates.set(aggregate.id, casOpaque(state.aggregates.get(aggregate.id), aggregate));
          } catch (error) {
            restoreMemory(state, snapshot);
            throw error;
          }
          return {
            status: "ok",
            opened: bindings.length,
            aggregateRevision: aggregate.expectedRevision + 1,
          };
        });
      });
    },

    async closeAttemptUses(raw) {
      return wrap(() => {
        const object = requireObject(raw, "/input");
        const unknown = extraKey(object.keys, CLOSE_KEYS);
        if (unknown) fail("RUNTIME_OPTIONS_INVALID", { field: `/${unknown}` });
        for (const key of ["attemptRef", "idempotencyKey", "inputFingerprint", "acceptedClock"]) {
          if (!object.values.has(key)) fail("RUNTIME_OPTIONS_INVALID", { field: `/${key}` });
        }
        decodeClock(object.values.get("acceptedClock"));
        const attemptRef = decodeExactRef(object.values.get("attemptRef"), "/attemptRef", "attempt");
        const idempotencyKey = decodeSafeId(object.values.get("idempotencyKey"), "/idempotencyKey");
        const inputFingerprint = decodeDigest(object.values.get("inputFingerprint"), "/inputFingerprint");
        const aggregate = object.values.has("aggregate")
          ? decodeOpaquePut(object.values.get("aggregate"), "/aggregate")
          : undefined;
        return idempotent("resource-reference-close-v1", idempotencyKey, inputFingerprint, () => {
          let closed = 0;
          for (const [key, status] of state.index) {
            const parts = key.split("\0");
            if (parts[2] !== attemptRef.id) continue;
            if (status === "open") {
              state.index.set(key, "closed");
              const row = state.uses.get(`${attemptRef.id}\0${parts[0]}\0${parts[1]}`);
              if (row) row.state = "closed";
              closed += 1;
            }
          }
          if (aggregate) {
            const next = casOpaque(state.aggregates.get(aggregate.id), aggregate);
            state.aggregates.set(aggregate.id, next);
            return { status: "ok" as const, closed, aggregateRevision: next.revision };
          }
          return { status: "ok" as const, closed };
        });
      });
    },

    async preparePublishedPurge(raw) {
      return wrap(() => {
        const object = requireObject(raw, "/input");
        const unknown = extraKey(object.keys, PURGE_KEYS);
        if (unknown) fail("RUNTIME_OPTIONS_INVALID", { field: `/${unknown}` });
        for (const key of ["ref", "idempotencyKey", "inputFingerprint", "acceptedClock"]) {
          if (!object.values.has(key)) fail("RUNTIME_OPTIONS_INVALID", { field: `/${key}` });
        }
        decodeClock(object.values.get("acceptedClock"));
        const ref = decodeExactRef(object.values.get("ref"), "/ref", "result-resource");
        const idempotencyKey = decodeSafeId(object.values.get("idempotencyKey"), "/idempotencyKey");
        const inputFingerprint = decodeDigest(object.values.get("inputFingerprint"), "/inputFingerprint");
        const retentionControl = object.values.has("retentionControl")
          ? decodeOpaquePut(object.values.get("retentionControl"), "/retentionControl")
          : undefined;
        const commandFact = object.values.has("commandFact")
          ? decodeOpaquePut(object.values.get("commandFact"), "/commandFact")
          : undefined;
        return idempotent("resource-reference-purge-prepare-v1", idempotencyKey, inputFingerprint, () => {
          const snapshot = cloneMemory(state);
          for (const [key, status] of state.index) {
            const parts = key.split("\0");
            if (parts[0] === ref.id && Number(parts[1]) === ref.revision && status === "open") {
              fail("RESOURCE_IN_USE", { resourceRef: ref });
            }
          }
          state.refgates.set(ref.id, "closed");
          try {
            if (retentionControl) {
              state.extras.set(`retention:${retentionControl.id}`, casOpaque(
                state.extras.get(`retention:${retentionControl.id}`),
                retentionControl,
              ));
            }
            if (commandFact) {
              state.extras.set(`fact:${commandFact.id}`, casOpaque(
                state.extras.get(`fact:${commandFact.id}`),
                commandFact,
              ));
            }
          } catch (error) {
            restoreMemory(state, snapshot);
            throw error;
          }
          return { status: "ok", gate: "closed" as const };
        });
      });
    },

    async inspectOpen(raw) {
      return wrap(() => {
        const object = requireObject(raw, "/input");
        const unknown = extraKey(object.keys, INSPECT_KEYS);
        if (unknown) fail("RUNTIME_OPTIONS_INVALID", { field: `/${unknown}` });
        if (!object.values.has("ref")) fail("RUNTIME_OPTIONS_INVALID", { field: "/ref" });
        const ref = decodeExactRef(object.values.get("ref"), "/ref", "result-resource");
        for (const [key, status] of state.index) {
          const parts = key.split("\0");
          if (parts[0] === ref.id && Number(parts[1]) === ref.revision && status === "open") {
            return { status: "ok" as const, state: "in-use" as const };
          }
        }
        return { status: "ok" as const, state: "none" as const };
      });
    },
  };
}

export function createResourceReferenceTxn(input: Readonly<{
  owner: OwnerScope;
}>): ResourceReferenceTxnPort {
  return createResourceReferenceMemoryTxn(input);
}
