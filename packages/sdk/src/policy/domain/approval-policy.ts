export type ApprovalPolicyV1 = "untrusted" | "on_request" | "never";

export type ApprovalPolicyValueV1 = Readonly<{
  readonly approvalPolicy: ApprovalPolicyV1;
}>;

export type ApprovalPolicyResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ApprovalPolicyValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "POLICY_INPUT_INVALID" }>;

const POLICIES = Object.freeze(["untrusted", "on_request", "never"] as const);
const ROOT_KEYS = Object.freeze(["approvalPolicy"] as const);
const FORBIDDEN = Object.freeze([
  "sandboxMode",
  "posture",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "lease",
  "root",
] as const);

function invalid(): ApprovalPolicyResultV1 {
  return Object.freeze({ status: "error" as const, code: "POLICY_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isPolicy(value: unknown): value is ApprovalPolicyV1 {
  return typeof value === "string" && (POLICIES as readonly string[]).includes(value);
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

export function classifyApprovalPolicyV1(input: unknown): ApprovalPolicyResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const approvalPolicy = root.get("approvalPolicy");
    if (!isPolicy(approvalPolicy)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ approvalPolicy }),
    });
  } catch {
    return invalid();
  }
}
