export type ModelReadinessOutcomeV1 =
  | "eligible"
  | "model_revision_missing"
  | "model_disabled"
  | "provider_binding_invalid"
  | "credential_missing"
  | "credential_reauth_required"
  | "credential_unavailable"
  | "credential_provider_mismatch"
  | "adapter_not_attached"
  | "adapter_descriptor_mismatch"
  | "model_source_unavailable"
  | "credential_source_unavailable"
  | "attachment_source_unavailable"
  | "source_contract_violation";

export type ModelAvailabilityState = "ready" | "missing" | "disabled" | "error" | "unknown";

export type ModelAvailabilityReasonCode =
  | "configuration_ready"
  | "model_revision_missing"
  | "credential_missing"
  | "adapter_not_attached"
  | "model_disabled"
  | "provider_binding_invalid"
  | "credential_reauth_required"
  | "credential_unavailable"
  | "credential_provider_mismatch"
  | "adapter_descriptor_mismatch"
  | "source_contract_violation"
  | "model_source_unavailable"
  | "credential_source_unavailable"
  | "attachment_source_unavailable";

export interface ModelAvailabilityClassificationV1 {
  readonly state: ModelAvailabilityState;
  readonly reasonCode: ModelAvailabilityReasonCode;
}

export type AvailabilityDomainErrorCode = "MODEL_INPUT_INVALID";

export interface AvailabilityDomainError extends Error {
  readonly name: "ModelDomainError";
  readonly code: AvailabilityDomainErrorCode;
  readonly retry: "never";
  readonly recovery: "fix_input";
}

const ROOT_KEYS = Object.freeze(["outcome"] as const);

const CLASSIFICATION = Object.freeze({
  eligible: Object.freeze({ state: "ready", reasonCode: "configuration_ready" }),
  model_revision_missing: Object.freeze({ state: "missing", reasonCode: "model_revision_missing" }),
  credential_missing: Object.freeze({ state: "missing", reasonCode: "credential_missing" }),
  adapter_not_attached: Object.freeze({ state: "missing", reasonCode: "adapter_not_attached" }),
  model_disabled: Object.freeze({ state: "disabled", reasonCode: "model_disabled" }),
  provider_binding_invalid: Object.freeze({ state: "error", reasonCode: "provider_binding_invalid" }),
  credential_reauth_required: Object.freeze({ state: "error", reasonCode: "credential_reauth_required" }),
  credential_unavailable: Object.freeze({ state: "error", reasonCode: "credential_unavailable" }),
  credential_provider_mismatch: Object.freeze({
    state: "error",
    reasonCode: "credential_provider_mismatch",
  }),
  adapter_descriptor_mismatch: Object.freeze({
    state: "error",
    reasonCode: "adapter_descriptor_mismatch",
  }),
  source_contract_violation: Object.freeze({ state: "error", reasonCode: "source_contract_violation" }),
  model_source_unavailable: Object.freeze({
    state: "unknown",
    reasonCode: "model_source_unavailable",
  }),
  credential_source_unavailable: Object.freeze({
    state: "unknown",
    reasonCode: "credential_source_unavailable",
  }),
  attachment_source_unavailable: Object.freeze({
    state: "unknown",
    reasonCode: "attachment_source_unavailable",
  }),
} as const satisfies Record<ModelReadinessOutcomeV1, ModelAvailabilityClassificationV1>);

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

export function createAvailabilityDomainError(): AvailabilityDomainError {
  const error = new Error("MODEL_INPUT_INVALID") as AvailabilityDomainError;
  Object.defineProperties(error, {
    name: { configurable: false, enumerable: true, value: "ModelDomainError", writable: false },
    message: { configurable: false, enumerable: false, value: "MODEL_INPUT_INVALID", writable: false },
    stack: { configurable: false, enumerable: false, value: undefined, writable: false },
    code: { configurable: false, enumerable: true, value: "MODEL_INPUT_INVALID", writable: false },
    retry: { configurable: false, enumerable: true, value: "never", writable: false },
    recovery: { configurable: false, enumerable: true, value: "fix_input", writable: false },
  });
  return Object.freeze(error);
}

function invalid(): never {
  throw createAvailabilityDomainError();
}

function isOutcome(value: unknown): value is ModelReadinessOutcomeV1 {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(CLASSIFICATION, value);
}

export function classifyModelAvailabilityV1(input: unknown): ModelAvailabilityClassificationV1 {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
    const keys = Reflect.ownKeys(input);
    if (keys.length !== ROOT_KEYS.length || keys[0] !== ROOT_KEYS[0]) return invalid();
    const descriptor = Reflect.getOwnPropertyDescriptor(input, "outcome");
    if (
      descriptor === undefined ||
      !isDataDescriptor(descriptor) ||
      descriptor.enumerable !== true
    ) {
      return invalid();
    }
    if (!isOutcome(descriptor.value)) return invalid();
    return CLASSIFICATION[descriptor.value];
  } catch {
    return invalid();
  }
}
