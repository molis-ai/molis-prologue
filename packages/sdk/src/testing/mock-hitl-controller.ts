import {
  getOpenPendingV1,
  getPendingRecordV1,
  type GetOpenPendingResultV1,
  type GetPendingRecordResultV1,
} from "../agent/core/application/get-pending.js";
import {
  persistOpenPendingV1,
  type PersistOpenPendingResultV1,
} from "../agent/core/application/persist-pending.js";
import {
  persistOrdinaryPendingRespondV1,
  type PersistOrdinaryPendingRespondResultV1,
} from "../agent/core/application/persist-pending-respond.js";

export type MockHitlControllerV1 = Readonly<{
  readonly persistOpen: (raw: unknown) => Promise<PersistOpenPendingResultV1>;
  readonly getOpen: (raw: unknown) => Promise<GetOpenPendingResultV1>;
  readonly respondOrdinary: (raw: unknown) => Promise<PersistOrdinaryPendingRespondResultV1>;
  readonly getRecord: (raw: unknown) => Promise<GetPendingRecordResultV1>;
}>;

export type BindMockHitlControllerResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: MockHitlControllerV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "RUNTIME_OPTIONS_INVALID";
    }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "store"] as const);
const FORBIDDEN = Object.freeze(["list", "title", "Date"] as const);

function fail(): BindMockHitlControllerResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RUNTIME_OPTIONS_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(ROOT_KEYS);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (FORBIDDEN as readonly string[]).includes(key)
      ) {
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
    for (const key of ROOT_KEYS) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function captureStore(value: unknown): Readonly<{
  readonly get: (...args: readonly unknown[]) => unknown;
  readonly commit: (...args: readonly unknown[]) => unknown;
}> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
    const getDescriptor = Object.getOwnPropertyDescriptor(value, "get");
    const commitDescriptor = Object.getOwnPropertyDescriptor(value, "commit");
    if (
      getDescriptor === undefined ||
      commitDescriptor === undefined ||
      !isDataDescriptor(getDescriptor) ||
      !isDataDescriptor(commitDescriptor) ||
      getDescriptor.enumerable !== true ||
      commitDescriptor.enumerable !== true ||
      typeof getDescriptor.value !== "function" ||
      typeof commitDescriptor.value !== "function"
    ) {
      return undefined;
    }
    return Object.freeze({
      get: Function.prototype.bind.call(getDescriptor.value, value),
      commit: Function.prototype.bind.call(commitDescriptor.value, value),
    });
  } catch {
    return undefined;
  }
}

function spreadable(raw: unknown): object {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  return raw;
}

export function bindMockHitlControllerV1(input: unknown): BindMockHitlControllerResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return fail();
    if (root.get("schemaVersion") !== 1) return fail();
    const captured = captureStore(root.get("store"));
    if (!captured) return fail();
    const persistOpen = (raw: unknown): Promise<PersistOpenPendingResultV1> =>
      persistOpenPendingV1({ store: captured, ...spreadable(raw) });
    const getOpen = (raw: unknown): Promise<GetOpenPendingResultV1> =>
      getOpenPendingV1({ store: captured, ...spreadable(raw) });
    const respondOrdinary = (
      raw: unknown,
    ): Promise<PersistOrdinaryPendingRespondResultV1> =>
      persistOrdinaryPendingRespondV1({ store: captured, ...spreadable(raw) });
    const getRecord = (raw: unknown): Promise<GetPendingRecordResultV1> =>
      getPendingRecordV1({ store: captured, ...spreadable(raw) });
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ persistOpen, getOpen, respondOrdinary, getRecord }),
    });
  } catch {
    return fail();
  }
}
