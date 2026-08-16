export type AuditGateV1 = "auditBeforeCommit" | "auditAfterCommitRecoverable";

export type AuditGateValueV1 = Readonly<{
  readonly auditGate: AuditGateV1;
}>;

export type AuditGateResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: AuditGateValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "OBS_EVENT_INVALID" }>;

const GATES = Object.freeze(["auditBeforeCommit", "auditAfterCommitRecoverable"] as const);
const ROOT_KEYS = Object.freeze(["auditGate"] as const);
const FORBIDDEN = Object.freeze([
  "privacy",
  "event",
  "auditKind",
  "payload",
  "fingerprint",
  "callback",
  "execute",
  "content",
  "digest",
  "sourceEventRef",
  "projectionKind",
] as const);

function invalid(): AuditGateResultV1 {
  return Object.freeze({ status: "error" as const, code: "OBS_EVENT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isGate(value: unknown): value is AuditGateV1 {
  return typeof value === "string" && (GATES as readonly string[]).includes(value);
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

export function classifyAuditGateV1(input: unknown): AuditGateResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const auditGate = root.get("auditGate");
    if (!isGate(auditGate)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ auditGate }),
    });
  } catch {
    return invalid();
  }
}
