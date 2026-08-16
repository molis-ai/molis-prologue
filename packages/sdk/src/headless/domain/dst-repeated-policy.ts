export type DstRepeatedLocalTimePolicyV1 = "first" | "second" | "both";

export type DstRepeatedLocalTimePolicyValueV1 = Readonly<{
  readonly dstRepeatedLocalTimePolicy: DstRepeatedLocalTimePolicyV1;
}>;

export type DstRepeatedLocalTimePolicyResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DstRepeatedLocalTimePolicyValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SCHEDULE_INVALID" }>;

const POLICIES = Object.freeze(["first", "second", "both"] as const);
const ROOT_KEYS = Object.freeze(["dstRepeatedLocalTimePolicy"] as const);
const FORBIDDEN = Object.freeze([
  "missedRunPolicy",
  "maxRuns",
  "cron",
  "timezone",
  "tickId",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "tzdb",
  "dstNonexistentLocalTimePolicy",
] as const);

function invalid(): DstRepeatedLocalTimePolicyResultV1 {
  return Object.freeze({ status: "error" as const, code: "SCHEDULE_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isPolicy(value: unknown): value is DstRepeatedLocalTimePolicyV1 {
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

export function classifyDstRepeatedLocalTimePolicyV1(
  input: unknown,
): DstRepeatedLocalTimePolicyResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const dstRepeatedLocalTimePolicy = root.get("dstRepeatedLocalTimePolicy");
    if (!isPolicy(dstRepeatedLocalTimePolicy)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ dstRepeatedLocalTimePolicy }),
    });
  } catch {
    return invalid();
  }
}
