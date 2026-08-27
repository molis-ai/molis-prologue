import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import type { ExactRef } from "../../../kernel/identity.js";
import { classifySandboxModeV1, type SandboxModeV1 } from "./sandbox-mode.js";

export type ApplySandboxIntentV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly mode: SandboxModeV1;
  readonly expectedCapabilityDigest: `sha256:${string}`;
  readonly ttlMs: number;
  readonly idempotencyKey: string;
}>;

export type ApplySandboxIntentResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ApplySandboxIntentV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SANDBOX_INPUT_INVALID" }>;

export const APPLY_SANDBOX_TTL_MS_MIN = 1;
export const APPLY_SANDBOX_TTL_MS_MAX = 300000;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "rootRef",
  "mode",
  "expectedCapabilityDigest",
  "ttlMs",
  "idempotencyKey",
] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "dispatch",
  "fetch",
  "origin",
  "path",
  "url",
  "lease",
  "grant",
  "posture",
  "approval",
  "fingerprint",
  "assert",
  "capabilities",
  "revoke",
] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();

function invalid(): ApplySandboxIntentResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SANDBOX_INPUT_INVALID" as const,
  });
}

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
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function isTtl(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= APPLY_SANDBOX_TTL_MS_MIN &&
    value <= APPLY_SANDBOX_TTL_MS_MAX
  );
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isIdempotencyKey(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 256 && IDEMPOTENCY_PATTERN.test(value);
}

function readRootRef(input: unknown): ExactRef<"authorized-root"> | undefined {
  const decoded = decodeExactRefV1(input, "authorized-root");
  return decoded.status === "ok" ? decoded.value : undefined;
}

export function compileApplySandboxIntentV1(input: unknown): ApplySandboxIntentResultV1 {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== 6 || root.get("schemaVersion") !== 1) return invalid();
  const rootRef = readRootRef(root.get("rootRef"));
  if (!rootRef) return invalid();
  const modeResult = classifySandboxModeV1(Object.freeze({
    sandboxMode: root.get("mode"),
  }));
  if (modeResult.status !== "ok") return invalid();
  const expectedCapabilityDigest = root.get("expectedCapabilityDigest");
  const ttlMs = root.get("ttlMs");
  const idempotencyKey = root.get("idempotencyKey");
  if (!isDigest(expectedCapabilityDigest) || !isTtl(ttlMs) || !isIdempotencyKey(idempotencyKey)) {
    return invalid();
  }
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      rootRef,
      mode: modeResult.value.sandboxMode,
      expectedCapabilityDigest,
      ttlMs,
      idempotencyKey,
    }),
  });
}
