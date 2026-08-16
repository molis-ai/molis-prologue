export type DstNonexistentLocalTimePolicyV1 = "skip" | "next_valid";

export type DstNonexistentLocalTimePolicyValueV1 = Readonly<{
  readonly dstNonexistentLocalTimePolicy: DstNonexistentLocalTimePolicyV1;
}>;

export type DstNonexistentLocalTimePolicyResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DstNonexistentLocalTimePolicyValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SCHEDULE_INVALID" }>;

const POLICIES = Object.freeze(["skip", "next_valid"] as const);
const ROOT_KEYS = Object.freeze(["dstNonexistentLocalTimePolicy"] as const);
const FORBIDDEN = Object.freeze([
  "missedRunPolicy",
  "dstRepeatedLocalTimePolicy",
  "maxRuns",
  "cron",
  "timezone",
  "tickId",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "tzdb",
] as const);

function invalid(): DstNonexistentLocalTimePolicyResultV1 {
  return Object.freeze({ status: "error" as const, code: "SCHEDULE_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isPolicy(value: unknown): value is DstNonexistentLocalTimePolicyV1 {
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

export function classifyDstNonexistentLocalTimePolicyV1(
  input: unknown,
): DstNonexistentLocalTimePolicyResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const dstNonexistentLocalTimePolicy = root.get("dstNonexistentLocalTimePolicy");
    if (!isPolicy(dstNonexistentLocalTimePolicy)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ dstNonexistentLocalTimePolicy }),
    });
  } catch {
    return invalid();
  }
}
