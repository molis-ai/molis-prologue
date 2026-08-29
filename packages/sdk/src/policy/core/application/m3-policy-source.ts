import type { ExactRef } from "../../../kernel/identity.js";
import { evaluatePolicy } from "./policy-evaluator.js";
import { getCurrentHardDenyCorpus } from "../domain/hard-deny.js";
import {
  computeM3PolicyDecisionHandleDigestV1,
  type M3PolicyDecisionResultV1,
  type M3PolicySourceV1,
} from "../domain/m3-policy.js";

const FACTORY_REQUIRED = Object.freeze(["schemaVersion"]);
const EVALUATE_REQUIRED = Object.freeze([
  "schemaVersion",
  "preparedHandle",
  "approvalPolicy",
  "capability",
  "target",
  "rules",
]);
const PREPARED_REQUIRED = Object.freeze([
  "schemaVersion",
  "kind",
  "effectRef",
  "state",
  "inputHash",
  "storeRevision",
  "handleDigest",
]);
const SHA_PATTERN = /^sha256:[0-9a-f]{64}$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const UTF8 = new TextEncoder();

function isOrdinary(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  try {
    return Object.getPrototypeOf(value) === Object.prototype;
  } catch {
    return false;
  }
}

function factoryInvalid(): never {
  throw Object.freeze({ code: "RUNTIME_OPTIONS_INVALID" as const });
}

function closedMap(value: unknown, required: readonly string[]): Map<string, unknown> | undefined {
  if (!isOrdinary(value)) return undefined;
  const allowed = new Set(required);
  const keys = Reflect.ownKeys(value);
  if (keys.some((key) => typeof key !== "string")) return undefined;
  const values = new Map<string, unknown>();
  for (const key of keys as string[]) {
    if (!allowed.has(key)) return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
      return undefined;
    }
    values.set(key, descriptor.value);
  }
  for (const name of required) {
    if (!values.has(name)) return undefined;
  }
  return values;
}

function copyEffectRef(value: unknown): ExactRef<"effect"> | undefined {
  const snapshot = closedMap(value, ["kind", "id", "revision"]);
  if (!snapshot || snapshot.get("kind") !== "effect") return undefined;
  const id = snapshot.get("id");
  const revision = snapshot.get("revision");
  if (typeof id !== "string" || !ID_PATTERN.test(id) || UTF8.encode(id).byteLength > 256) return undefined;
  if (
    typeof revision !== "number" ||
    !Number.isInteger(revision) ||
    !Number.isSafeInteger(revision) ||
    Object.is(revision, -0) ||
    revision < 1 ||
    revision > REVISION_MAX
  ) {
    return undefined;
  }
  return Object.freeze({ kind: "effect" as const, id, revision });
}

function asDigest(value: unknown): `sha256:${string}` | undefined {
  return typeof value === "string" && SHA_PATTERN.test(value) ? value as `sha256:${string}` : undefined;
}

function copyPreparedHandle(value: unknown): Readonly<{
  effectRef: ExactRef<"effect">;
  inputHash: `sha256:${string}`;
  storeRevision: number;
  handleDigest: `sha256:${string}`;
}> | undefined {
  const snapshot = closedMap(value, PREPARED_REQUIRED);
  if (!snapshot || !Object.is(snapshot.get("schemaVersion"), 1)) return undefined;
  if (snapshot.get("kind") !== "m3-prepared-effect" || snapshot.get("state") !== "prepared") return undefined;
  const effectRef = copyEffectRef(snapshot.get("effectRef"));
  const inputHash = asDigest(snapshot.get("inputHash"));
  const handleDigest = asDigest(snapshot.get("handleDigest"));
  const storeRevision = snapshot.get("storeRevision");
  if (
    !effectRef ||
    !inputHash ||
    !handleDigest ||
    typeof storeRevision !== "number" ||
    !Number.isInteger(storeRevision) ||
    !Number.isSafeInteger(storeRevision) ||
    Object.is(storeRevision, -0) ||
    storeRevision < 1 ||
    storeRevision > REVISION_MAX
  ) {
    return undefined;
  }
  return Object.freeze({ effectRef, inputHash, storeRevision, handleDigest });
}

function invalid(): M3PolicyDecisionResultV1 {
  return Object.freeze({ status: "error" as const, code: "POLICY_INPUT_INVALID" as const });
}

export function createM3PolicySourceV1(input: unknown): M3PolicySourceV1 {
  const factory = closedMap(input, FACTORY_REQUIRED);
  if (!factory || !Object.is(factory.get("schemaVersion"), 1)) factoryInvalid();
  return Object.freeze({
    async evaluate(raw: unknown): Promise<M3PolicyDecisionResultV1> {
      const request = closedMap(raw, EVALUATE_REQUIRED);
      if (!request || !Object.is(request.get("schemaVersion"), 1)) return invalid();
      const prepared = copyPreparedHandle(request.get("preparedHandle"));
      if (!prepared) return invalid();
      let evaluation;
      try {
        evaluation = evaluatePolicy({
          schemaVersion: 1,
          approvalPolicy: request.get("approvalPolicy") as never,
          capability: request.get("capability") as never,
          target: request.get("target") as never,
          rules: request.get("rules") as never,
        });
      } catch {
        return invalid();
      }
      const hardDenyContentDigest = getCurrentHardDenyCorpus().contentDigest;
      const handleDigest = computeM3PolicyDecisionHandleDigestV1({
        effectRef: prepared.effectRef,
        inputHash: prepared.inputHash,
        preparedHandleDigest: prepared.handleDigest,
        storeRevision: prepared.storeRevision,
        decision: evaluation.decision,
        reasonCode: evaluation.reasonCode,
        hard: evaluation.hard,
        targetFingerprint: evaluation.targetFingerprint,
        hardDenyContentDigest,
      });
      if (!handleDigest) return invalid();
      return Object.freeze({
        status: "ok" as const,
        handle: Object.freeze({
          schemaVersion: 1 as const,
          kind: "m3-policy-decision" as const,
          effectRef: prepared.effectRef,
          inputHash: prepared.inputHash,
          decision: evaluation.decision,
          reasonCode: evaluation.reasonCode,
          hard: evaluation.hard,
          targetFingerprint: evaluation.targetFingerprint,
          handleDigest,
        }),
      });
    },
  });
}
