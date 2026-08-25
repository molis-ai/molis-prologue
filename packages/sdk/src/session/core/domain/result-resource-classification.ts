import type {
  ResultResourceKind,
  ResultResourceUsePurpose,
} from "./result-resource.js";

export type { ResultResourceKind, ResultResourceUsePurpose } from "./result-resource.js";

export type ResultResourceKindValueV1 = Readonly<{
  readonly kind: ResultResourceKind;
}>;

export type ResultResourceKindResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ResultResourceKindValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "RESOURCE_INVALID" }>;

export type ResultResourceUsePurposeValueV1 = Readonly<{
  readonly purpose: ResultResourceUsePurpose;
}>;

export type ResultResourceUsePurposeResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ResultResourceUsePurposeValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "RESOURCE_INVALID" }>;

const KINDS = Object.freeze(["text", "binary", "json", "multimodal", "evidence"] as const);
const PURPOSES = Object.freeze([
  "model-input",
  "function-input",
  "tool-input",
  "artifact-read",
  "export",
] as const);

function readExactSingleField(input: unknown, key: string): unknown {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const keys = Reflect.ownKeys(input);
    if (keys.length !== 1 || keys[0] !== key) return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (
      descriptor === undefined ||
      !Object.prototype.hasOwnProperty.call(descriptor, "value") ||
      typeof descriptor.get === "function" ||
      typeof descriptor.set === "function" ||
      descriptor.enumerable !== true
    ) {
      return undefined;
    }
    return descriptor.value;
  } catch {
    return undefined;
  }
}

function invalidKind(): ResultResourceKindResultV1 {
  return Object.freeze({ status: "error" as const, code: "RESOURCE_INVALID" as const });
}

function invalidPurpose(): ResultResourceUsePurposeResultV1 {
  return Object.freeze({ status: "error" as const, code: "RESOURCE_INVALID" as const });
}

export function classifyResultResourceKindV1(input: unknown): ResultResourceKindResultV1 {
  try {
    const kind = readExactSingleField(input, "kind");
    if (typeof kind !== "string" || !(KINDS as readonly string[]).includes(kind)) {
      return invalidKind();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ kind: kind as ResultResourceKind }),
    });
  } catch {
    return invalidKind();
  }
}

export function classifyResultResourceUsePurposeV1(
  input: unknown,
): ResultResourceUsePurposeResultV1 {
  try {
    const purpose = readExactSingleField(input, "purpose");
    if (typeof purpose !== "string" || !(PURPOSES as readonly string[]).includes(purpose)) {
      return invalidPurpose();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ purpose: purpose as ResultResourceUsePurpose }),
    });
  } catch {
    return invalidPurpose();
  }
}
