import {
  persistHitlPairV1,
  type PersistHitlPairResultV1,
} from "../agent/core/application/persist-hitl-pair.js";
import {
  listEffectSessionIndexV1,
  type ListEffectSessionIndexResultV1,
} from "../agent/core/application/list-effect-session-index.js";
import {
  listPendingSessionIndexV1,
  type ListPendingSessionIndexResultV1,
} from "../agent/core/application/list-pending-session-index.js";

export type MockHitlPairV1 = Readonly<{
  readonly persistPair: (raw: unknown) => Promise<PersistHitlPairResultV1>;
  readonly listEffects: (raw: unknown) => Promise<ListEffectSessionIndexResultV1>;
  readonly listPendings: (raw: unknown) => Promise<ListPendingSessionIndexResultV1>;
}>;

export type BindMockHitlPairResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: MockHitlPairV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "RUNTIME_OPTIONS_INVALID";
    }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "store"] as const);
const FORBIDDEN = Object.freeze(["origin", "list", "title", "Date", "Grant"] as const);

function fail(): BindMockHitlPairResultV1 {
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

function captureFn(
  value: object,
  key: string,
): ((...args: readonly unknown[]) => unknown) | undefined {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  if (
    descriptor === undefined ||
    !isDataDescriptor(descriptor) ||
    descriptor.enumerable !== true ||
    typeof descriptor.value !== "function"
  ) {
    return undefined;
  }
  return Function.prototype.bind.call(descriptor.value, value);
}

function captureStore(value: unknown): Readonly<{
  readonly get: (...args: readonly unknown[]) => unknown;
  readonly commit: (...args: readonly unknown[]) => unknown;
  readonly list?: (...args: readonly unknown[]) => unknown;
}> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
    const get = captureFn(value, "get");
    const commit = captureFn(value, "commit");
    if (get === undefined || commit === undefined) return undefined;
    const list = captureFn(value, "list");
    if (list === undefined) {
      return Object.freeze({ get, commit });
    }
    return Object.freeze({ get, commit, list });
  } catch {
    return undefined;
  }
}

function spreadable(raw: unknown): object {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  return raw;
}

export function bindMockHitlPairV1(input: unknown): BindMockHitlPairResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return fail();
    if (root.get("schemaVersion") !== 1) return fail();
    const captured = captureStore(root.get("store"));
    if (!captured) return fail();
    const persistPair = (raw: unknown): Promise<PersistHitlPairResultV1> =>
      persistHitlPairV1({ store: captured, ...spreadable(raw) });
    const listEffects = (raw: unknown): Promise<ListEffectSessionIndexResultV1> =>
      listEffectSessionIndexV1({ store: captured, ...spreadable(raw) });
    const listPendings = (raw: unknown): Promise<ListPendingSessionIndexResultV1> =>
      listPendingSessionIndexV1({ store: captured, ...spreadable(raw) });
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ persistPair, listEffects, listPendings }),
    });
  } catch {
    return fail();
  }
}
