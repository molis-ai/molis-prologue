import type { ExactRef } from "../../kernel/identity.js";

const OPERATION_REF_KEYS: readonly string[] = ["kind", "id", "revision"];
const OPERATION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;

export type OperationRefValidationResult =
  | Readonly<{ readonly status: "valid"; readonly ref: ExactRef<"operation"> }>
  | Readonly<{ readonly status: "invalid" }>;

function readExactDataValues(input: unknown): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }

  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }

    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== OPERATION_REF_KEYS.length) {
      return undefined;
    }
    for (const ownKey of ownKeys) {
      if (typeof ownKey !== "string" || !OPERATION_REF_KEYS.includes(ownKey)) {
        return undefined;
      }
    }

    const values: unknown[] = [];
    for (const expectedKey of OPERATION_REF_KEYS) {
      const descriptor = Object.getOwnPropertyDescriptor(input, expectedKey);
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

function isOperationId(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  const byteLength = new TextEncoder().encode(value).byteLength;
  return byteLength >= 1 && byteLength <= 256 && OPERATION_ID_PATTERN.test(value);
}

function isRevision(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= 2_147_483_647;
}

function invalidVerdict(): OperationRefValidationResult {
  return Object.freeze({ status: "invalid" as const });
}

export function validateOperationRef(input: unknown): OperationRefValidationResult {
  const values = readExactDataValues(input);
  if (!values || values[0] !== "operation" || !isOperationId(values[1]) || !isRevision(values[2])) {
    return invalidVerdict();
  }

  const ref: ExactRef<"operation"> = Object.freeze({
    kind: "operation" as const,
    id: values[1],
    revision: values[2],
  });
  return Object.freeze({ status: "valid" as const, ref });
}
