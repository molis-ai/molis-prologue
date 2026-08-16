import { canonicalSafeIntegerDecimalBytes } from "../../kernel/canonical-integer.js";

export type ProductFunctionPreparationDeadlineOutcomeV1 = "active" | "expired";

export type ProductFunctionPreparationDeadlineValueV1 = Readonly<{
  readonly outcome: ProductFunctionPreparationDeadlineOutcomeV1;
}>;

export type ProductFunctionPreparationDeadlineResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparationDeadlineValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "OPERATION_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "startedAtMonotonicMs",
  "expiresAtMonotonicMs",
  "nowMonotonicMs",
] as const);
const FORBIDDEN = Object.freeze([
  "Date",
  "clock",
  "callback",
  "execute",
  "timer",
  "operationTotalMs",
] as const);

function invalid(): ProductFunctionPreparationDeadlineResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "OPERATION_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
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

function asSafeInteger(value: unknown): number | undefined {
  if (canonicalSafeIntegerDecimalBytes(value) === undefined) return undefined;
  return typeof value === "number" ? value : undefined;
}

export function classifyProductFunctionPreparationDeadlineV1(
  input: unknown,
): ProductFunctionPreparationDeadlineResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const started = asSafeInteger(root.get("startedAtMonotonicMs"));
    const expires = asSafeInteger(root.get("expiresAtMonotonicMs"));
    const now = asSafeInteger(root.get("nowMonotonicMs"));
    if (started === undefined || expires === undefined || now === undefined) return invalid();
    if (expires < started) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        outcome: now < expires ? ("active" as const) : ("expired" as const),
      }),
    });
  } catch {
    return invalid();
  }
}
