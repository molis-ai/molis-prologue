export type ProductFunctionPreparationStageV1 =
  | "operation_prepared"
  | "function_frozen"
  | "contracts_frozen"
  | "input_persisted"
  | "model_resolved"
  | "ready";

export type ProductFunctionPreparationFactKindV1 =
  | "function_bundle"
  | "contract_bundle"
  | "input_resource"
  | "model_resolution";

export type ProductFunctionPreparationStageEdgeValueV1 = Readonly<{
  readonly currentStage: Exclude<ProductFunctionPreparationStageV1, "ready">;
  readonly nextStage: Exclude<ProductFunctionPreparationStageV1, "ready">;
  readonly factKind: ProductFunctionPreparationFactKindV1;
}>;

export type ProductFunctionPreparationStageEdgeResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: ProductFunctionPreparationStageEdgeValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "OPERATION_INVALID" }>;

const ROOT_KEYS = Object.freeze(["currentStage", "nextStage", "factKind"] as const);
const FORBIDDEN = Object.freeze([
  "binding",
  "fingerprint",
  "callback",
  "execute",
  "lease",
  "facts",
] as const);
const EDGES = Object.freeze([
  Object.freeze({
    currentStage: "operation_prepared",
    nextStage: "function_frozen",
    factKind: "function_bundle",
  }),
  Object.freeze({
    currentStage: "function_frozen",
    nextStage: "contracts_frozen",
    factKind: "contract_bundle",
  }),
  Object.freeze({
    currentStage: "contracts_frozen",
    nextStage: "input_persisted",
    factKind: "input_resource",
  }),
  Object.freeze({
    currentStage: "input_persisted",
    nextStage: "model_resolved",
    factKind: "model_resolution",
  }),
] as const);

function invalid(): ProductFunctionPreparationStageEdgeResultV1 {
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

function matchEdge(
  currentStage: unknown,
  nextStage: unknown,
  factKind: unknown,
): ProductFunctionPreparationStageEdgeValueV1 | undefined {
  for (const edge of EDGES) {
    if (
      edge.currentStage === currentStage &&
      edge.nextStage === nextStage &&
      edge.factKind === factKind
    ) {
      return edge;
    }
  }
  return undefined;
}

export function classifyProductFunctionPreparationStageEdgeV1(
  input: unknown,
): ProductFunctionPreparationStageEdgeResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const edge = matchEdge(root.get("currentStage"), root.get("nextStage"), root.get("factKind"));
    if (!edge) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        currentStage: edge.currentStage,
        nextStage: edge.nextStage,
        factKind: edge.factKind,
      }),
    });
  } catch {
    return invalid();
  }
}
