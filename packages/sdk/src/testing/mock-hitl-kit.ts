import {
  bindMockEffectLedgerV1,
  type MockEffectLedgerV1,
} from "./mock-effect-ledger.js";
import {
  bindMockHitlControllerV1,
  type MockHitlControllerV1,
} from "./mock-hitl-controller.js";

export type MockHitlKitV1 = Readonly<{
  readonly persistPrepared: MockEffectLedgerV1["persistPrepared"];
  readonly getPrepared: MockEffectLedgerV1["getPrepared"];
  readonly persistOpen: MockHitlControllerV1["persistOpen"];
  readonly getOpen: MockHitlControllerV1["getOpen"];
  readonly respondOrdinary: MockHitlControllerV1["respondOrdinary"];
  readonly getRecord: MockHitlControllerV1["getRecord"];
}>;

export type BindMockHitlKitResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: MockHitlKitV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "RUNTIME_OPTIONS_INVALID";
    }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "store"] as const);
const FORBIDDEN = Object.freeze(["list", "title", "Date"] as const);

function fail(): BindMockHitlKitResultV1 {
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

export function bindMockHitlKitV1(input: unknown): BindMockHitlKitResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return fail();
    if (root.get("schemaVersion") !== 1) return fail();
    const ledgerBind = bindMockEffectLedgerV1({
      schemaVersion: 1,
      store: root.get("store"),
    });
    const controllerBind = bindMockHitlControllerV1({
      schemaVersion: 1,
      store: root.get("store"),
    });
    if (ledgerBind.status !== "ok" || controllerBind.status !== "ok") return fail();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        persistPrepared: ledgerBind.value.persistPrepared,
        getPrepared: ledgerBind.value.getPrepared,
        persistOpen: controllerBind.value.persistOpen,
        getOpen: controllerBind.value.getOpen,
        respondOrdinary: controllerBind.value.respondOrdinary,
        getRecord: controllerBind.value.getRecord,
      }),
    });
  } catch {
    return fail();
  }
}
