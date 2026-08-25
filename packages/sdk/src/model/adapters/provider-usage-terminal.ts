import type { ClockPort } from "../../kernel/clock.js";
import { validateClockReading } from "../../kernel/clock.js";
import { canonicalExactRefBytes } from "../../kernel/admin/exact-ref.js";
import type { ExactRef } from "../../kernel/identity.js";
import {
  parseModelDefinition,
  parseModelResolutionReceipt,
  validateProviderArtifactFinishedV1,
  type ModelResolutionReceiptV1,
  type ModelSnapshot,
  type ProviderArtifactFinishedV1,
} from "../core/index.js";
import {
  computeUsageReceiptRefV1,
  computeUsageTerminalSourceIdentityV1,
  createTokenUsageObservationV1,
  createUsageDomainError,
  prepareFrozenUsagePricingV1,
  prepareUsageCostV1,
  prepareUsageReceiptV2,
  validateUsageReceiptV2,
  type FrozenUsagePricingV1,
  type TokenUsageObservationV1,
  type UsageCostV1,
  type UsageDomainErrorCode,
  type UsageReceiptV2,
} from "../domain/usage.js";
import type { UsageReceiptCommitApplicationV2 } from "../ports/usage-repository.js";

export type ProviderUsageTerminalCommitInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly artifact: ProviderArtifactFinishedV1;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly resolution: Readonly<{
    readonly receipt: ModelResolutionReceiptV1;
    readonly frozenModel: ModelSnapshot;
  }>;
}>;

export type CreateProviderUsageTerminalSourceInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly clock: Readonly<{ readonly now: ClockPort["now"] }>;
  readonly usage: UsageReceiptCommitApplicationV2;
}>;

export type ProviderUsageTerminalSourceV1 = Readonly<{
  commit(input: ProviderUsageTerminalCommitInputV1): Promise<UsageReceiptV2>;
}>;

type CapturedClock = Readonly<{
  receiver: Readonly<object>;
  now: ClockPort["now"];
}>;

type CapturedUsage = Readonly<{
  receiver: UsageReceiptCommitApplicationV2;
  commit: UsageReceiptCommitApplicationV2["commit"];
  get: UsageReceiptCommitApplicationV2["get"];
  inspect: UsageReceiptCommitApplicationV2["inspect"];
}>;

const FACTORY_KEYS = Object.freeze(["schemaVersion", "clock", "usage"] as const);
const CLOCK_KEYS = Object.freeze(["now"] as const);
const USAGE_KEYS = Object.freeze(["commit", "get", "inspect"] as const);
const COMMIT_KEYS = Object.freeze([
  "schemaVersion", "artifact", "sessionRef", "operationRef", "attemptRef", "resolution",
] as const);
const RESOLUTION_KEYS = Object.freeze(["receipt", "frozenModel"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const MODEL_SNAPSHOT_KEYS = Object.freeze([
  "ref", "fingerprint", "createdAtMs", "updatedAtMs", "modelId", "provider", "credentialRef",
  "providerModelName", "capabilities", "pricing", "enabled",
] as const);
const MODEL_SNAPSHOT_REQUIRED = Object.freeze(MODEL_SNAPSHOT_KEYS.filter((key) => key !== "pricing"));
const MODEL_DEFINITION_KEYS = Object.freeze([
  "modelId", "provider", "credentialRef", "providerModelName", "capabilities", "pricing", "enabled",
] as const);
const MODEL_DEFINITION_REQUIRED = Object.freeze(MODEL_DEFINITION_KEYS.filter((key) => key !== "pricing"));
const DIGEST = /^sha256:[0-9a-f]{64}$/;

function usageError(code: UsageDomainErrorCode): never { throw createUsageDomainError(code); }
function invalid(): never { return usageError("MODEL_INPUT_INVALID"); }
function reconcile(): never { return usageError("RECONCILIATION_REQUIRED"); }
function conflict(): never { return usageError("IDEMPOTENCY_CONFLICT"); }
function unavailable(): never { return usageError("USAGE_UNAVAILABLE"); }

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" && typeof descriptor.set !== "function";
}

function readClosed(
  input: unknown,
  allowed: readonly string[],
  required: readonly string[] = allowed,
  fail: () => never = invalid,
): ReadonlyMap<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return fail();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return fail();
    const allow = new Set(allowed);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key)) return fail();
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
      if (descriptor === undefined || !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true || descriptor.value === undefined) return fail();
      values.set(key, descriptor.value);
    }
    for (const key of required) if (!values.has(key)) return fail();
    return values;
  } catch { return fail(); }
}

function readCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  try {
    const descriptor = Reflect.getOwnPropertyDescriptor(error, "code");
    return descriptor && isDataDescriptor(descriptor) && typeof descriptor.value === "string"
      ? descriptor.value : undefined;
  } catch { return undefined; }
}

function copyRef<K extends string>(input: unknown, kind: K): ExactRef<K> {
  const values = readClosed(input, REF_KEYS);
  const id = values.get("id");
  const revision = values.get("revision");
  if (values.get("kind") !== kind || typeof id !== "string" ||
    typeof revision !== "number") return invalid();
  const ref = Object.freeze({ kind, id, revision });
  try { canonicalExactRefBytes(ref, kind); } catch { return invalid(); }
  return ref;
}

function sameRef(left: ExactRef<string>, right: ExactRef<string>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function isDigest(input: unknown): input is `sha256:${string}` {
  return typeof input === "string" && DIGEST.test(input);
}

function copyModelSnapshot(input: unknown): ModelSnapshot {
  const values = readClosed(input, MODEL_SNAPSHOT_KEYS, MODEL_SNAPSHOT_REQUIRED);
  const definitionInput: Record<string, unknown> = {};
  for (const key of MODEL_DEFINITION_REQUIRED) definitionInput[key] = values.get(key);
  if (values.has("pricing")) definitionInput.pricing = values.get("pricing");
  let definition;
  try { definition = parseModelDefinition(Object.freeze(definitionInput)); }
  catch { return invalid(); }
  const ref = copyRef(values.get("ref"), "model");
  const fingerprint = values.get("fingerprint");
  const createdAtMs = values.get("createdAtMs");
  const updatedAtMs = values.get("updatedAtMs");
  if (!isDigest(fingerprint) || !Number.isSafeInteger(createdAtMs) || !Number.isSafeInteger(updatedAtMs) ||
    typeof createdAtMs !== "number" || typeof updatedAtMs !== "number" ||
    createdAtMs < 0 || updatedAtMs < createdAtMs || Object.is(createdAtMs, -0) || Object.is(updatedAtMs, -0)) {
    return invalid();
  }
  return Object.freeze({ ref, fingerprint, createdAtMs, updatedAtMs, ...definition });
}

function captureClock(input: unknown): CapturedClock {
  const values = readClosed(input, CLOCK_KEYS);
  const now = values.get("now");
  if (typeof now !== "function") return invalid();
  return Object.freeze({ receiver: input as Readonly<object>, now: now as ClockPort["now"] });
}

function captureUsage(input: unknown): CapturedUsage {
  const values = readClosed(input, USAGE_KEYS);
  const commit = values.get("commit");
  const get = values.get("get");
  const inspect = values.get("inspect");
  if (typeof commit !== "function" || typeof get !== "function" || typeof inspect !== "function") return invalid();
  return Object.freeze({
    receiver: input as UsageReceiptCommitApplicationV2,
    commit: commit as UsageReceiptCommitApplicationV2["commit"],
    get: get as UsageReceiptCommitApplicationV2["get"],
    inspect: inspect as UsageReceiptCommitApplicationV2["inspect"],
  });
}

function validateArtifact(input: unknown): ProviderArtifactFinishedV1 {
  try { return validateProviderArtifactFinishedV1(input); }
  catch (error) {
    const code = readCode(error);
    if (code === "PROVIDER_ARTIFACT_INVALID" || code === "PROVIDER_ARTIFACT_TOO_LARGE") return invalid();
    return reconcile();
  }
}

function validateResolution(input: unknown): ModelResolutionReceiptV1 {
  try { return parseModelResolutionReceipt(input); }
  catch (error) { return readCode(error) === "MODEL_INPUT_INVALID" ? invalid() : reconcile(); }
}

function mapTokenUsage(
  artifact: ProviderArtifactFinishedV1,
  adapterDescriptorDigest: `sha256:${string}`,
): TokenUsageObservationV1 {
  if (!artifact.usage.present) {
    return createTokenUsageObservationV1(Object.freeze({
      schemaVersion: 1 as const, provenance: "unknown" as const,
      inputTokens: null, outputTokens: null, reasonCode: "provider_missing" as const,
    }));
  }
  const observation = artifact.usage.observation;
  if (observation.provenance === "unknown" ||
    observation.inputTokens === null || observation.outputTokens === null) {
    return createTokenUsageObservationV1(Object.freeze({
      schemaVersion: 1 as const, provenance: "unknown" as const,
      inputTokens: null, outputTokens: null, reasonCode: "provider_partial" as const,
    }));
  }
  if (observation.provenance === "reported") {
    return createTokenUsageObservationV1(Object.freeze({
      schemaVersion: 1 as const, provenance: "reported" as const,
      inputTokens: observation.inputTokens, outputTokens: observation.outputTokens,
    }));
  }
  return createTokenUsageObservationV1(Object.freeze({
    schemaVersion: 1 as const, provenance: "estimated" as const,
    inputTokens: observation.inputTokens, outputTokens: observation.outputTokens,
    estimateRuleVersion: "provider-adapter-estimate-v1",
    estimatorFingerprint: adapterDescriptorDigest,
  }));
}

function copyPricing(model: ModelSnapshot): FrozenUsagePricingV1 | undefined {
  return model.pricing === undefined ? undefined : prepareFrozenUsagePricingV1(Object.freeze({
    schemaVersion: 1 as const,
    currency: model.pricing.currency,
    inputUsdMicrosPerMillion: model.pricing.inputUsdMicrosPerMillion,
    outputUsdMicrosPerMillion: model.pricing.outputUsdMicrosPerMillion,
    priceVersion: model.pricing.priceVersion,
  }));
}

function costsEqual(left: UsageCostV1, right: UsageCostV1): boolean {
  if (left.status !== right.status || left.amountMicros !== right.amountMicros) return false;
  if (left.status === "unknown" && right.status === "unknown") return left.reasonCode === right.reasonCode;
  if (left.status !== "estimated" || right.status !== "estimated") return false;
  return left.currency === right.currency && left.priceVersion === right.priceVersion &&
    left.pricingSnapshotDigest === right.pricingSnapshotDigest &&
    left.calculationRuleVersion === right.calculationRuleVersion;
}

function receiptMatchesStableFacts(
  receipt: UsageReceiptV2,
  facts: Readonly<{
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    terminalFingerprint: `sha256:${string}`;
    resolution: Readonly<{
      resolutionReceiptDigest: `sha256:${string}`;
      frozenBundleRef: ExactRef<"frozen-resource-bundle">;
      frozenBundleReceiptDigest: `sha256:${string}`;
      modelRef: ExactRef<"model">;
      modelFingerprint: `sha256:${string}`;
      providerId: string;
      adapterRef: ExactRef<"provider-adapter">;
      adapterDescriptorDigest: `sha256:${string}`;
    }>;
    tokenUsage: TokenUsageObservationV1;
    pricing?: FrozenUsagePricingV1;
  }>,
): boolean {
  const expectedCost = prepareUsageCostV1(
    facts.pricing === undefined
      ? Object.freeze({ tokenUsage: facts.tokenUsage })
      : Object.freeze({ tokenUsage: facts.tokenUsage, pricing: facts.pricing }),
  );
  return sameRef(receipt.operationRef, facts.operationRef) && sameRef(receipt.attemptRef, facts.attemptRef) &&
    receipt.terminalFingerprint === facts.terminalFingerprint &&
    receipt.resolutionReceiptDigest === facts.resolution.resolutionReceiptDigest &&
    sameRef(receipt.frozenBundleRef, facts.resolution.frozenBundleRef) &&
    receipt.frozenBundleReceiptDigest === facts.resolution.frozenBundleReceiptDigest &&
    sameRef(receipt.modelRef, facts.resolution.modelRef) &&
    receipt.modelFingerprint === facts.resolution.modelFingerprint &&
    receipt.providerId === facts.resolution.providerId &&
    sameRef(receipt.adapterRef, facts.resolution.adapterRef) &&
    receipt.adapterDescriptorDigest === facts.resolution.adapterDescriptorDigest &&
    receipt.tokenUsage.observationDigest === facts.tokenUsage.observationDigest &&
    receipt.pricing?.pricingSnapshotDigest === facts.pricing?.pricingSnapshotDigest &&
    receipt.pricing?.currency === facts.pricing?.currency &&
    receipt.pricing?.inputUsdMicrosPerMillion === facts.pricing?.inputUsdMicrosPerMillion &&
    receipt.pricing?.outputUsdMicrosPerMillion === facts.pricing?.outputUsdMicrosPerMillion &&
    receipt.pricing?.priceVersion === facts.pricing?.priceVersion && costsEqual(receipt.cost, expectedCost);
}

function inspectInitialError(error: unknown): never {
  const code = readCode(error);
  if (code === "MODEL_INPUT_INVALID") return invalid();
  if (code === "STORAGE_CORRUPT") return usageError("STORAGE_CORRUPT");
  if (code === "USAGE_UNAVAILABLE" || code === "STORAGE_UNAVAILABLE" || code === undefined) return unavailable();
  return reconcile();
}

function inspectPostCommitError(error: unknown): never {
  return readCode(error) === "STORAGE_CORRUPT" ? usageError("STORAGE_CORRUPT") : reconcile();
}

type ClosedInspectResult =
  | Readonly<{ readonly state: "absent" }>
  | Readonly<{ readonly state: "present"; readonly receipt: UsageReceiptV2 }>;

function validateForeignReceipt(input: unknown, fail: () => never): UsageReceiptV2 {
  try { return validateUsageReceiptV2(input); }
  catch { return fail(); }
}

function decodeInspectResult(input: unknown, fail: () => never): ClosedInspectResult {
  const values = readClosed(input, ["state", "receipt"], ["state"], fail);
  if (values.get("state") === "absent") {
    if (values.has("receipt")) return fail();
    return Object.freeze({ state: "absent" as const });
  }
  if (values.get("state") !== "present" || !values.has("receipt")) return fail();
  return Object.freeze({
    state: "present" as const,
    receipt: validateForeignReceipt(values.get("receipt"), fail),
  });
}

export function createProviderUsageTerminalSourceV1(input: unknown): ProviderUsageTerminalSourceV1 {
  const root = readClosed(input, FACTORY_KEYS);
  if (root.get("schemaVersion") !== 1) return invalid();
  const clock = captureClock(root.get("clock"));
  const usage = captureUsage(root.get("usage"));

  const commit = async (raw: ProviderUsageTerminalCommitInputV1): Promise<UsageReceiptV2> => {
    const values = readClosed(raw, COMMIT_KEYS);
    if (values.get("schemaVersion") !== 1) return invalid();
    const artifact = validateArtifact(values.get("artifact"));
    const sessionRef = copyRef(values.get("sessionRef"), "session");
    const operationRef = copyRef(values.get("operationRef"), "operation");
    const attemptRef = copyRef(values.get("attemptRef"), "attempt");
    const resolutionValues = readClosed(values.get("resolution"), RESOLUTION_KEYS);
    const receipt = validateResolution(resolutionValues.get("receipt"));
    const frozenModel = copyModelSnapshot(resolutionValues.get("frozenModel"));

    if (!sameRef(artifact.identity.sessionRef, sessionRef) || !sameRef(receipt.sessionRef, sessionRef) ||
      !sameRef(artifact.identity.operationRef, operationRef) || !sameRef(artifact.identity.attemptRef, attemptRef) ||
      receipt.operationRef === undefined || receipt.operationRef.id !== operationRef.id ||
      receipt.operationRef.revision > operationRef.revision || !sameRef(receipt.modelRef, frozenModel.ref) ||
      receipt.modelFingerprint !== frozenModel.fingerprint || receipt.providerId !== frozenModel.provider.descriptor.providerId ||
      !sameRef(receipt.adapterRef, frozenModel.provider.adapterRef) ||
      receipt.adapterDescriptorDigest !== frozenModel.provider.descriptorDigest) return reconcile();

    const tokenUsage = mapTokenUsage(artifact, receipt.adapterDescriptorDigest);
    const pricing = copyPricing(frozenModel);
    const binding = Object.freeze({
      resolutionReceiptDigest: receipt.receiptDigest,
      frozenBundleRef: receipt.frozenBundleRef,
      frozenBundleReceiptDigest: receipt.frozenBundleReceiptDigest,
      modelRef: receipt.modelRef,
      modelFingerprint: receipt.modelFingerprint,
      providerId: receipt.providerId,
      adapterRef: receipt.adapterRef,
      adapterDescriptorDigest: receipt.adapterDescriptorDigest,
    });
    const stableFacts = Object.freeze({
      operationRef, attemptRef, terminalFingerprint: artifact.artifactFingerprint,
      resolution: binding, tokenUsage, ...(pricing === undefined ? {} : { pricing }),
    });
    const usageRef = computeUsageReceiptRefV1(Object.freeze({ schemaVersion: 1 as const, operationRef, attemptRef }));
    const sourceIdentity = computeUsageTerminalSourceIdentityV1(Object.freeze({
      schemaVersion: 1 as const, sessionRef, operationRef, attemptRef,
      terminalFingerprint: artifact.artifactFingerprint,
      resolutionReceiptDigest: receipt.receiptDigest,
      frozenBundleRef: receipt.frozenBundleRef,
      frozenBundleReceiptDigest: receipt.frozenBundleReceiptDigest,
      modelRef: receipt.modelRef, modelFingerprint: receipt.modelFingerprint,
      providerId: receipt.providerId, adapterRef: receipt.adapterRef,
      adapterDescriptorDigest: receipt.adapterDescriptorDigest,
      observationDigest: tokenUsage.observationDigest,
      ...(pricing === undefined ? {} : { pricing }),
    }));

    let initial;
    try {
      initial = decodeInspectResult(
        await usage.inspect.call(usage.receiver, Object.freeze({ schemaVersion: 1 as const, ref: usageRef })),
        unavailable,
      );
    } catch (error) { return inspectInitialError(error); }
    if (initial.state === "present") {
      return receiptMatchesStableFacts(initial.receipt, stableFacts) ? initial.receipt : conflict();
    }

    let reading;
    try { reading = validateClockReading(clock.now.call(clock.receiver)); }
    catch { return unavailable(); }
    const prepared = prepareUsageReceiptV2(Object.freeze({
      schemaVersion: 2 as const, tokenUsage, operationRef, attemptRef,
      terminalFingerprint: artifact.artifactFingerprint, resolution: binding,
      recordedAtMs: reading.wallTimeMs, recordedMonotonicMs: reading.monotonicMs,
      clockFingerprint: reading.clockFingerprint,
      ...(pricing === undefined ? {} : { pricing }),
    }));
    let committedRaw: unknown;
    try {
      committedRaw = await usage.commit.call(usage.receiver, Object.freeze({
        schemaVersion: 1 as const, receipt: prepared, idempotencyKey: sourceIdentity.idempotencyKey,
      }));
    } catch {
      let post;
      try {
        post = decodeInspectResult(
          await usage.inspect.call(usage.receiver, Object.freeze({ schemaVersion: 1 as const, ref: usageRef })),
          reconcile,
        );
      } catch (error) { return inspectPostCommitError(error); }
      if (post.state !== "present") return reconcile();
      return receiptMatchesStableFacts(post.receipt, stableFacts) ? post.receipt : conflict();
    }
    const committed = validateForeignReceipt(committedRaw, reconcile);
    if (!receiptMatchesStableFacts(committed, stableFacts)) return conflict();
    if (!sameRef(committed.ref, prepared.ref) || committed.receiptDigest !== prepared.receiptDigest) {
      return reconcile();
    }
    return committed;
  };
  return Object.freeze({ commit });
}
