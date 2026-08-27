import { requireExactRef } from "../domain/exact-ref.js";
import {
  decodeEffectRecordV1,
  type EffectStateV1,
} from "../domain/effect.js";
import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import type {
  StoreGet,
  StoredEnvelope,
} from "../../../kernel/store.js";
import {
  EFFECT_RECORD_KIND,
  EFFECT_RECORD_STORE_CODEC,
  type EffectRecordStoreEnvelopeV1,
} from "./persist-effect.js";

export type EffectCurrentLineageInspectionInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly originalPreparedEffectRef: ExactRef<"effect">;
}>;

export type EffectCurrentLineageSnapshotV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly originalPreparedEffectRef: ExactRef<"effect">;
  readonly currentEffectRef: ExactRef<"effect">;
  readonly state: EffectStateV1;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly inputHash: `sha256:${string}`;
  readonly policyReceiptRef?: ExactRef<"policy-receipt">;
  readonly fenceRef?: ExactRef<"dispatch-fence">;
  readonly terminalReceiptRef?: ExactRef<"effect-receipt">;
  readonly storeRevision: number;
}>;

export type EffectCurrentLineageInspectionResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: EffectCurrentLineageSnapshotV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "EFFECT_INVALID" | "EFFECT_NOT_FOUND";
    }>;

export type EffectCurrentLineagePortV1 = Readonly<{
  readonly inspectCurrent: (
    input: unknown,
  ) => Promise<EffectCurrentLineageInspectionResultV1>;
}>;

type CapturedEffectGet = (
  input: StoreGet<EffectRecordStoreEnvelopeV1>,
) => Promise<StoredEnvelope<EffectRecordStoreEnvelopeV1> | null>;

const FACTORY_KEYS = Object.freeze(["store", "runtimeOwner"] as const);
const INSPECTION_KEYS = Object.freeze([
  "schemaVersion",
  "originalPreparedEffectRef",
] as const);
const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);
const STORED_ENVELOPE_KEYS = Object.freeze([
  "ref",
  "ownerDigest",
  "codecVersion",
  "value",
  "valueDigest",
] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== allow.length) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of ownKeys) {
      if (typeof key !== "string" || !allowSet.has(key)) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true ||
        descriptor.value === undefined
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    return values.size === allow.length ? values : undefined;
  } catch {
    return undefined;
  }
}

function factoryInvalid(): never {
  throw Object.freeze({ code: "EFFECT_INVALID" as const });
}

function invalid(): EffectCurrentLineageInspectionResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "EFFECT_INVALID" as const,
  });
}

function notFound(): EffectCurrentLineageInspectionResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "EFFECT_NOT_FOUND" as const,
  });
}

function copyExactRef<K extends string>(
  input: unknown,
  kind: K,
): ExactRef<K> | undefined {
  try {
    const ref = requireExactRef(input, kind);
    return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
  } catch {
    return undefined;
  }
}

function readOwner(input: unknown): Readonly<{
  readonly owner: OwnerScope;
  readonly digest: `sha256:${string}`;
}> | undefined {
  const values = readClosedOwn(input, OWNER_KEYS);
  if (!values) return undefined;
  const appId = values.get("appId");
  const ownerSubjectId = values.get("ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") {
    return undefined;
  }
  try {
    const owner = Object.freeze({ appId, ownerSubjectId });
    const digest = deriveOwnerNamespaceDigest(owner);
    if (!DIGEST_PATTERN.test(digest)) return undefined;
    return Object.freeze({ owner, digest });
  } catch {
    return undefined;
  }
}

function captureStoreGet(input: unknown): CapturedEffectGet | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(input, "get");
    if (
      descriptor === undefined ||
      !isDataDescriptor(descriptor) ||
      descriptor.enumerable !== true ||
      typeof descriptor.value !== "function"
    ) {
      return undefined;
    }
    const get = descriptor.value;
    const receiver = input;
    const captured: CapturedEffectGet = (request) =>
      Reflect.apply(get, receiver, [request]) as Promise<
        StoredEnvelope<EffectRecordStoreEnvelopeV1> | null
      >;
    return Object.freeze(captured);
  } catch {
    return undefined;
  }
}

function readInspectionInput(
  input: unknown,
): EffectCurrentLineageInspectionInputV1 | undefined {
  const values = readClosedOwn(input, INSPECTION_KEYS);
  if (!values || values.get("schemaVersion") !== 1) return undefined;
  const originalPreparedEffectRef = copyExactRef(
    values.get("originalPreparedEffectRef"),
    "effect",
  );
  if (!originalPreparedEffectRef || originalPreparedEffectRef.revision !== 1) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    originalPreparedEffectRef,
  });
}

function readStoredEnvelope(
  input: unknown,
  originalPreparedEffectRef: ExactRef<"effect">,
  expectedOwnerDigest: `sha256:${string}`,
): Readonly<{
  readonly storeRevision: number;
  readonly value: unknown;
  readonly valueDigest: `sha256:${string}`;
}> | undefined {
  const values = readClosedOwn(input, STORED_ENVELOPE_KEYS);
  if (!values) return undefined;
  const ref = copyExactRef(values.get("ref"), EFFECT_RECORD_KIND);
  const ownerDigest = values.get("ownerDigest");
  const codecVersion = values.get("codecVersion");
  const valueDigest = values.get("valueDigest");
  if (
    !ref ||
    ref.id !== originalPreparedEffectRef.id ||
    ownerDigest !== expectedOwnerDigest ||
    codecVersion !== EFFECT_RECORD_STORE_CODEC.codecVersion ||
    typeof valueDigest !== "string" ||
    !DIGEST_PATTERN.test(valueDigest)
  ) {
    return undefined;
  }
  return Object.freeze({
    storeRevision: ref.revision,
    value: values.get("value"),
    valueDigest: valueDigest as `sha256:${string}`,
  });
}

function sameOwner(left: OwnerScope, right: OwnerScope): boolean {
  return left.appId === right.appId && left.ownerSubjectId === right.ownerSubjectId;
}

function validatedEnvelope(
  value: unknown,
  expectedValueDigest: `sha256:${string}`,
): EffectRecordStoreEnvelopeV1 | undefined {
  try {
    const encoded = EFFECT_RECORD_STORE_CODEC.encode(
      value as Readonly<EffectRecordStoreEnvelopeV1>,
    );
    if (sha256Digest(encoded) !== expectedValueDigest) return undefined;
    return EFFECT_RECORD_STORE_CODEC.decode(encoded);
  } catch {
    return undefined;
  }
}

function projectSnapshot(
  originalPreparedEffectRef: ExactRef<"effect">,
  record: EffectRecordStoreEnvelopeV1["record"],
  storeRevision: number,
): EffectCurrentLineageSnapshotV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    originalPreparedEffectRef: Object.freeze({ ...originalPreparedEffectRef }),
    currentEffectRef: Object.freeze({ ...record.ref }),
    state: record.state,
    sessionRef: Object.freeze({ ...record.sessionRef }),
    operationRef: Object.freeze({ ...record.operationRef }),
    inputHash: record.inputHash,
    ...(record.policyReceiptRef
      ? { policyReceiptRef: Object.freeze({ ...record.policyReceiptRef }) }
      : {}),
    ...(record.fenceRef
      ? { fenceRef: Object.freeze({ ...record.fenceRef }) }
      : {}),
    ...(record.terminalReceiptRef
      ? { terminalReceiptRef: Object.freeze({ ...record.terminalReceiptRef }) }
      : {}),
    storeRevision,
  });
}

export function createEffectCurrentLineagePortV1(
  input: unknown,
): EffectCurrentLineagePortV1 {
  const root = readClosedOwn(input, FACTORY_KEYS);
  if (!root) return factoryInvalid();
  const capturedGet = captureStoreGet(root.get("store"));
  const ownerFact = readOwner(root.get("runtimeOwner"));
  if (!capturedGet || !ownerFact) return factoryInvalid();

  const inspectCurrent = async (
    inspectionInput: unknown,
  ): Promise<EffectCurrentLineageInspectionResultV1> => {
    const inspected = readInspectionInput(inspectionInput);
    if (!inspected) return invalid();

    let row: StoredEnvelope<EffectRecordStoreEnvelopeV1> | null;
    try {
      row = await capturedGet(Object.freeze({
        owner: ownerFact.owner,
        kind: EFFECT_RECORD_KIND,
        id: inspected.originalPreparedEffectRef.id,
        codec: EFFECT_RECORD_STORE_CODEC,
      }));
    } catch {
      return invalid();
    }
    if (row === null) return notFound();

    const stored = readStoredEnvelope(
      row,
      inspected.originalPreparedEffectRef,
      ownerFact.digest,
    );
    if (!stored) return invalid();
    const envelope = validatedEnvelope(stored.value, stored.valueDigest);
    if (
      !envelope ||
      !sameOwner(envelope.owner, ownerFact.owner) ||
      envelope.effectId !== inspected.originalPreparedEffectRef.id
    ) {
      return invalid();
    }
    const decoded = decodeEffectRecordV1(envelope.record);
    if (
      decoded.status !== "ok" ||
      decoded.value.ref.id !== inspected.originalPreparedEffectRef.id
    ) {
      return invalid();
    }

    return Object.freeze({
      status: "ok" as const,
      value: projectSnapshot(
        inspected.originalPreparedEffectRef,
        decoded.value,
        stored.storeRevision,
      ),
    });
  };
  Object.freeze(inspectCurrent);
  return Object.freeze({ inspectCurrent });
}
