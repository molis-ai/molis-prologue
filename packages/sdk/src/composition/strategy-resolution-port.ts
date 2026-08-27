import type {
  StrategyResolutionPortResultV1,
  StrategyResolutionPortV1,
} from "../agent/core/ports/strategy-resolution.js";
import { resolveStrategiesV1 } from "./strategy-resolution.js";

export type StrategyResolutionPortFactoryResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: StrategyResolutionPortV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "STRATEGY_REGISTRY_INVALID" }>;

const FACTORY_KEYS = Object.freeze(["registry", "capabilityTruth"] as const);
const RESOLVE_KEYS = Object.freeze(["runtimeInstanceId", "runRef", "request"] as const);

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

function registryInvalid(): StrategyResolutionPortResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "STRATEGY_REGISTRY_INVALID" as const,
  });
}

export function createStrategyResolutionPortV1(
  input: unknown,
): StrategyResolutionPortFactoryResultV1 {
  const root = readClosedOwn(input, FACTORY_KEYS);
  if (!root || !root.has("registry") || !root.has("capabilityTruth")) {
    return Object.freeze({
      status: "error" as const,
      code: "STRATEGY_REGISTRY_INVALID" as const,
    });
  }
  const registry = root.get("registry");
  const capabilityTruth = root.get("capabilityTruth");
  const port: StrategyResolutionPortV1 = Object.freeze({
    resolve(resolveInput: unknown): StrategyResolutionPortResultV1 {
      const values = readClosedOwn(resolveInput, RESOLVE_KEYS);
      if (!values || !values.has("runtimeInstanceId") || !values.has("runRef")) {
        return registryInvalid();
      }
      const request = values.has("request")
        ? values.get("request")
        : Object.freeze({ preset: "standard" as const });
      const resolved = resolveStrategiesV1({
        runtimeInstanceId: values.get("runtimeInstanceId"),
        runRef: values.get("runRef"),
        request,
        registry,
        capabilityTruth,
      });
      if (resolved.status !== "ok") return registryInvalid();
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({
          ref: resolved.value.ref,
          refinementAvailable: resolved.value.effective.some((row) => row.slot === "refinement"),
        }),
      });
    },
  });
  return Object.freeze({ status: "ok" as const, value: port });
}
