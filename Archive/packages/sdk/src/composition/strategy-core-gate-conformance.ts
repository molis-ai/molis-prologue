import {
  createStrategyCoreGateInputV1,
  type StrategyCoreGateInputV1,
} from "./strategy-core-gate-input.js";

export type StrategyCoreGateConformanceResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: StrategyCoreGateInputV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "CAPABILITY_COVERAGE_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "gateInput",
  "receipt",
  "coreProfile",
  "coreProfileDigest",
] as const);
const GATE_KEYS = Object.freeze([
  "schemaVersion",
  "gateProfile",
  "coreProfileDigest",
  "strategyResolutionFingerprint",
  "effectiveSlots",
  "unavailableSlots",
  "inputDigest",
] as const);

function invalid(): StrategyCoreGateConformanceResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "CAPABILITY_COVERAGE_INPUT_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key)) return undefined;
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
    return values;
  } catch {
    return undefined;
  }
}

function readDenseStringArray(input: unknown): readonly string[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const values: string[] = [];
  for (let index = 0; index < input.length; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(input, index)) return undefined;
    const row = input[index];
    if (typeof row !== "string") return undefined;
    values.push(row);
  }
  return values;
}

function sameSlots(left: unknown, right: readonly string[]): boolean {
  const parsed = readDenseStringArray(left);
  if (!parsed || parsed.length !== right.length) return false;
  for (let index = 0; index < right.length; index += 1) {
    if (parsed[index] !== right[index]) return false;
  }
  return true;
}

export function validateStrategyCoreGateInputV1(
  input: unknown,
): StrategyCoreGateConformanceResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (
      !root ||
      !root.has("gateInput") ||
      !root.has("receipt") ||
      !root.has("coreProfile") ||
      !root.has("coreProfileDigest")
    ) {
      return invalid();
    }
    const claimed = readClosedOwn(root.get("gateInput"), GATE_KEYS);
    if (
      !claimed ||
      claimed.size !== 7 ||
      !claimed.has("schemaVersion") ||
      !claimed.has("gateProfile") ||
      !claimed.has("coreProfileDigest") ||
      !claimed.has("strategyResolutionFingerprint") ||
      !claimed.has("effectiveSlots") ||
      !claimed.has("unavailableSlots") ||
      !claimed.has("inputDigest")
    ) {
      return invalid();
    }
    const recomputed = createStrategyCoreGateInputV1({
      receipt: root.get("receipt"),
      coreProfile: root.get("coreProfile"),
      coreProfileDigest: root.get("coreProfileDigest"),
    });
    if (recomputed.status !== "ok") return invalid();
    if (
      claimed.get("schemaVersion") !== recomputed.value.schemaVersion ||
      claimed.get("gateProfile") !== recomputed.value.gateProfile ||
      claimed.get("coreProfileDigest") !== recomputed.value.coreProfileDigest ||
      claimed.get("strategyResolutionFingerprint") !== recomputed.value.strategyResolutionFingerprint ||
      claimed.get("inputDigest") !== recomputed.value.inputDigest ||
      !sameSlots(claimed.get("effectiveSlots"), recomputed.value.effectiveSlots) ||
      !sameSlots(claimed.get("unavailableSlots"), recomputed.value.unavailableSlots)
    ) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: recomputed.value,
    });
  } catch {
    return invalid();
  }
}
