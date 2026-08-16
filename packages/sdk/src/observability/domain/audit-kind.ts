export type CriticalAuditKindV1 =
  | "host_handshake"
  | "credential_lifecycle"
  | "policy_deny"
  | "policy_grant"
  | "approval_decision"
  | "effect_prepare"
  | "effect_dispatch"
  | "effect_terminal"
  | "effect_reconcile"
  | "secret_scan_decision"
  | "secret_scan_override"
  | "secure_delete"
  | "key_destroy"
  | "migration_cutover"
  | "release_verdict";

export type CriticalAuditKindValueV1 = Readonly<{
  readonly auditKind: CriticalAuditKindV1;
}>;

export type CriticalAuditKindResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CriticalAuditKindValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "OBS_EVENT_INVALID" }>;

const KINDS = Object.freeze([
  "host_handshake",
  "credential_lifecycle",
  "policy_deny",
  "policy_grant",
  "approval_decision",
  "effect_prepare",
  "effect_dispatch",
  "effect_terminal",
  "effect_reconcile",
  "secret_scan_decision",
  "secret_scan_override",
  "secure_delete",
  "key_destroy",
  "migration_cutover",
  "release_verdict",
] as const);
const ROOT_KEYS = Object.freeze(["auditKind"] as const);
const FORBIDDEN = Object.freeze([
  "privacy",
  "event",
  "auditGate",
  "payload",
  "fingerprint",
  "callback",
  "execute",
  "content",
  "digest",
  "sourceEventRef",
  "projectionKind",
  "kind",
] as const);

function invalid(): CriticalAuditKindResultV1 {
  return Object.freeze({ status: "error" as const, code: "OBS_EVENT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isKind(value: unknown): value is CriticalAuditKindV1 {
  return typeof value === "string" && (KINDS as readonly string[]).includes(value);
}

function readClosed(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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
    for (const key of required) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

export function classifyCriticalAuditKindV1(input: unknown): CriticalAuditKindResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const auditKind = root.get("auditKind");
    if (!isKind(auditKind)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ auditKind }),
    });
  } catch {
    return invalid();
  }
}
