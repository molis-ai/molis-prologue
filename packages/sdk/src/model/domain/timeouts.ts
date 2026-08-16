export type ModelCallTimeoutsValueV1 = Readonly<{
  readonly connectMs: number;
  readonly idleMs: number;
  readonly totalMs: number;
}>;

export type ModelCallTimeoutsResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ModelCallTimeoutsValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MODEL_INPUT_INVALID" }>;

export const MODEL_CALL_CONNECT_MS_MIN = 100;
export const MODEL_CALL_CONNECT_MS_MAX = 120000;
export const MODEL_CALL_IDLE_MS_MIN = 100;
export const MODEL_CALL_IDLE_MS_MAX = 300000;
export const MODEL_CALL_TOTAL_MS_MIN = 100;
export const MODEL_CALL_TOTAL_MS_MAX = 1800000;

const ROOT_KEYS = Object.freeze(["connectMs", "idleMs", "totalMs"] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "callback",
  "execute",
  "signal",
  "abort",
  "clock",
] as const);

function invalid(): ModelCallTimeoutsResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "MODEL_INPUT_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isLimitInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0)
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

export function classifyModelCallTimeoutsV1(input: unknown): ModelCallTimeoutsResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const connectMs = root.get("connectMs");
    const idleMs = root.get("idleMs");
    const totalMs = root.get("totalMs");
    if (!isLimitInteger(connectMs) || !isLimitInteger(idleMs) || !isLimitInteger(totalMs)) {
      return invalid();
    }
    if (
      connectMs < MODEL_CALL_CONNECT_MS_MIN ||
      connectMs > MODEL_CALL_CONNECT_MS_MAX ||
      idleMs < MODEL_CALL_IDLE_MS_MIN ||
      idleMs > MODEL_CALL_IDLE_MS_MAX ||
      totalMs < MODEL_CALL_TOTAL_MS_MIN ||
      totalMs > MODEL_CALL_TOTAL_MS_MAX ||
      connectMs > totalMs ||
      idleMs > totalMs
    ) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ connectMs, idleMs, totalMs }),
    });
  } catch {
    return invalid();
  }
}
