export type ToolOutputKindV1 = "json" | "text" | "binary" | "multimodal";
export type ToolOutputPlacementV1 = "inline" | "resource";
export type ToolOutputPlacementErrorCodeV1 =
  | "TOOL_OUTPUT_PLACEMENT_INVALID"
  | "TOOL_OUTPUT_INVALID";

export type ToolOutputPlacementValueV1 = Readonly<{
  readonly placement: ToolOutputPlacementV1;
}>;

export type ToolOutputPlacementResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ToolOutputPlacementValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: ToolOutputPlacementErrorCodeV1 }>;

export const TOOL_OUTPUT_INLINE_LIMIT_BYTES = 32768;

const ROOT_KEYS = Object.freeze(["kind", "bytes", "schemaOk", "redacted"] as const);
const KINDS = Object.freeze(["json", "text", "binary", "multimodal"] as const);
const INLINE_KINDS = Object.freeze(["json", "text"] as const);

function invalid(): ToolOutputPlacementResultV1 {
  return Object.freeze({ status: "error" as const, code: "TOOL_OUTPUT_PLACEMENT_INVALID" as const });
}

function outputInvalid(): ToolOutputPlacementResultV1 {
  return Object.freeze({ status: "error" as const, code: "TOOL_OUTPUT_INVALID" as const });
}

function ok(placement: ToolOutputPlacementV1): ToolOutputPlacementResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ placement }),
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isBytes(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0
  );
}

function isKind(value: unknown): value is ToolOutputKindV1 {
  return typeof value === "string" && (KINDS as readonly string[]).includes(value);
}

function isInlineKind(kind: ToolOutputKindV1): boolean {
  return (INLINE_KINDS as readonly string[]).includes(kind);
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
      if (typeof key !== "string" || !allow.has(key)) return undefined;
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

export function classifyToolOutputPlacementV1(input: unknown): ToolOutputPlacementResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const kind = root.get("kind");
    const bytes = root.get("bytes");
    const schemaOk = root.get("schemaOk");
    const redacted = root.get("redacted");
    if (!isKind(kind) || !isBytes(bytes) || typeof schemaOk !== "boolean" || typeof redacted !== "boolean") {
      return invalid();
    }
    if (!isInlineKind(kind)) return ok("resource");
    if (schemaOk !== true || redacted !== true) return outputInvalid();
    if (bytes > TOOL_OUTPUT_INLINE_LIMIT_BYTES) return ok("resource");
    return ok("inline");
  } catch {
    return invalid();
  }
}
