import type { StrategyDescriptorV1 } from "./strategy-registry.js";

export type StandardPresetDescriptorsResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: readonly StrategyDescriptorV1[] }>
  | Readonly<{ readonly status: "error"; readonly code: "STRATEGY_DESCRIPTOR_INVALID" }>;

const STANDARD_ROWS = Object.freeze([
  Object.freeze({
    slot: "agent-loop-driver",
    ownerItemId: "ITEM-08",
    requiredModule: "agent",
    id: "std-agent-loop-driver",
  }),
  Object.freeze({
    slot: "background-scheduler",
    ownerItemId: "ITEM-25",
    requiredModule: "session",
    id: "std-background-scheduler",
  }),
  Object.freeze({
    slot: "compaction",
    ownerItemId: "ITEM-11",
    requiredModule: "agent",
    id: "std-compaction",
  }),
  Object.freeze({
    slot: "context-pack-assembler",
    ownerItemId: "ITEM-11",
    requiredModule: "agent",
    id: "std-context-pack-assembler",
  }),
  Object.freeze({
    slot: "model-resolution",
    ownerItemId: "ITEM-03",
    requiredModule: "model",
    id: "std-model-resolution",
  }),
  Object.freeze({
    slot: "refinement",
    ownerItemId: "ITEM-08",
    requiredModule: "agent",
    id: "std-refinement",
  }),
  Object.freeze({
    slot: "taskboard-plan-ingestion",
    ownerItemId: "ITEM-09",
    requiredModule: "agent",
    id: "std-taskboard-plan-ingestion",
  }),
  Object.freeze({
    slot: "tool-scheduler",
    ownerItemId: "ITEM-14",
    requiredModule: "tool",
    id: "std-tool-scheduler",
  }),
  Object.freeze({
    slot: "ui-control",
    ownerItemId: "ITEM-31",
    requiredModule: "ui-control",
    id: "std-ui-control",
  }),
] as const);

function descriptorInvalid(): StandardPresetDescriptorsResultV1 {
  return Object.freeze({ status: "error" as const, code: "STRATEGY_DESCRIPTOR_INVALID" as const });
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

function cloneDescriptor(row: (typeof STANDARD_ROWS)[number]): StrategyDescriptorV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: Object.freeze({
      kind: "strategy" as const,
      id: row.id,
      revision: 1,
    }),
    slot: row.slot,
    ownerItemId: row.ownerItemId,
    sourceContractRef: Object.freeze({
      kind: "contract" as const,
      id: "CTR-ITEM-01-026",
      revision: 1,
    }),
    version: "1.0.0",
    availability: "unavailable" as const,
    unavailableReasonCode: "STANDARD_STRATEGY_NOT_ASSEMBLED",
    requiredModules: Object.freeze([row.requiredModule]),
    presetTags: Object.freeze(["standard"] as const),
  });
}

export function createStandardPresetDescriptorsV1(
  input?: unknown,
): StandardPresetDescriptorsResultV1 {
  try {
    if (arguments.length !== 0 && input !== undefined) {
      const closed = readClosedOwn(input, []);
      if (closed === undefined) return descriptorInvalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze(STANDARD_ROWS.map(cloneDescriptor)),
    });
  } catch {
    return descriptorInvalid();
  }
}
