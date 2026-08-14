export type SandboxMode =
  | "read_only"
  | "workspace_write"
  | "danger_full_access";

export type ApprovalPolicy = "untrusted" | "on_request" | "never";

export type CapabilityDescriptor =
  | Readonly<{
      readonly kind: "path";
      readonly operation: "read" | "list" | "search" | "create" | "write" | "delete";
    }>
  | Readonly<{ readonly kind: "process"; readonly operation: "execute" }>
  | Readonly<{ readonly kind: "network"; readonly operation: "connect" }>
  | Readonly<{ readonly kind: "tool"; readonly operation: "invoke" }>;

export type PolicyDomainErrorReason =
  | "invalid_shape"
  | "invalid_value"
  | "noncanonical_target"
  | "capability_target_mismatch"
  | "rule_collision";

export interface PolicyDomainError extends Error {
  readonly name: "PolicyDomainError";
  readonly code: "POLICY_INPUT_INVALID";
  readonly category: "validation";
  readonly retryable: false;
  readonly recovery: "none";
  readonly reasonCode: PolicyDomainErrorReason;
}

const CAPABILITY_KEYS = ["kind", "operation"] as const;
const ERROR_INPUT_KEYS = ["reasonCode"] as const;
const ERROR_REASONS = new Set<PolicyDomainErrorReason>([
  "invalid_shape",
  "invalid_value",
  "noncanonical_target",
  "capability_target_mismatch",
  "rule_collision",
]);

class PolicyDomainErrorValue extends Error implements PolicyDomainError {
  readonly code = "POLICY_INPUT_INVALID" as const;
  readonly category = "validation" as const;
  readonly retryable = false as const;
  readonly recovery = "none" as const;
  readonly reasonCode: PolicyDomainErrorReason;

  override get name(): "PolicyDomainError" {
    return "PolicyDomainError";
  }

  constructor(reasonCode: PolicyDomainErrorReason) {
    super("POLICY_INPUT_INVALID");
    this.reasonCode = reasonCode;
    Object.defineProperty(this, "stack", {
      configurable: false,
      enumerable: false,
      value: undefined,
      writable: false,
    });
    Object.freeze(this);
  }
}

function readExactDataValues(
  input: unknown,
  expectedKeys: readonly string[],
): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const keys = Reflect.ownKeys(input);
    if (keys.length !== expectedKeys.length) return undefined;
    for (const key of keys) {
      if (typeof key !== "string" || !expectedKeys.includes(key)) return undefined;
    }
    const values: unknown[] = [];
    for (const key of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

export function createPolicyDomainError(input: unknown): PolicyDomainError {
  const values = readExactDataValues(input, ERROR_INPUT_KEYS);
  const candidate = values?.[0];
  const reasonCode = typeof candidate === "string" && ERROR_REASONS.has(candidate as PolicyDomainErrorReason)
    ? candidate as PolicyDomainErrorReason
    : "invalid_shape";
  return new PolicyDomainErrorValue(reasonCode);
}

function invalid(reasonCode: PolicyDomainErrorReason): never {
  throw createPolicyDomainError({ reasonCode });
}

export function canonicalizeCapabilityDescriptor(input: unknown): CapabilityDescriptor {
  const values = readExactDataValues(input, CAPABILITY_KEYS);
  if (!values) return invalid("invalid_shape");
  const kind = values[0];
  const operation = values[1];
  switch (kind) {
    case "path": {
      if (
        operation !== "read"
        && operation !== "list"
        && operation !== "search"
        && operation !== "create"
        && operation !== "write"
        && operation !== "delete"
      ) return invalid("invalid_value");
      return Object.freeze({ kind, operation });
    }
    case "process": {
      if (operation !== "execute") return invalid("invalid_value");
      return Object.freeze({ kind, operation });
    }
    case "network": {
      if (operation !== "connect") return invalid("invalid_value");
      return Object.freeze({ kind, operation });
    }
    case "tool": {
      if (operation !== "invoke") return invalid("invalid_value");
      return Object.freeze({ kind, operation });
    }
    default:
      return invalid("invalid_value");
  }
}
