export type FiniteStepBindingFromV1 =
  | Readonly<{ readonly kind: "args" }>
  | Readonly<{ readonly kind: "step"; readonly stepId: string }>;

export type FiniteStepBindingFromValueV1 = Readonly<{
  readonly from: FiniteStepBindingFromV1;
}>;

export type FiniteStepBindingFromResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: FiniteStepBindingFromValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SKILL_INVALID_MANIFEST" }>;

const ARGS_KEYS = Object.freeze(["kind"] as const);
const STEP_KEYS = Object.freeze(["kind", "stepId"] as const);
const FORBIDDEN = Object.freeze([
  "sourcePointer",
  "targetPointer",
  "dependsOn",
  "fingerprint",
  "callback",
  "execute",
  "grant",
] as const);

function invalid(): FiniteStepBindingFromResultV1 {
  return Object.freeze({ status: "error" as const, code: "SKILL_INVALID_MANIFEST" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isStepId(value: unknown): value is string {
  return typeof value === "string" && value.length >= 1 && !value.includes("\0");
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

function decodeFrom(input: unknown): FiniteStepBindingFromV1 | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const kindDescriptor = Object.getOwnPropertyDescriptor(input, "kind");
    if (
      kindDescriptor === undefined ||
      !isDataDescriptor(kindDescriptor) ||
      kindDescriptor.enumerable !== true
    ) {
      return undefined;
    }
    const kind = kindDescriptor.value;
    if (kind === "args") {
      const values = readClosed(input, ARGS_KEYS);
      if (!values) return undefined;
      return Object.freeze({ kind: "args" as const });
    }
    if (kind === "step") {
      const values = readClosed(input, STEP_KEYS);
      if (!values) return undefined;
      const stepId = values.get("stepId");
      if (!isStepId(stepId)) return undefined;
      return Object.freeze({ kind: "step" as const, stepId });
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function classifyFiniteStepBindingFromV1(input: unknown): FiniteStepBindingFromResultV1 {
  try {
    const from = decodeFrom(input);
    if (!from) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ from }),
    });
  } catch {
    return invalid();
  }
}
