export const PACKAGE_NAME = "@prologue/sdk";
export const SDK_VERSION = "1.0.0-rc.3";

export type AssembledModuleIdV1 =
  | "agent"
  | "app-data"
  | "artifact"
  | "character"
  | "function"
  | "hooks"
  | "mcp"
  | "memory"
  | "model"
  | "permissions"
  | "plugin"
  | "session"
  | "skill"
  | "tool"
  | "ui-control";

export type AssembledModuleInspectReceiptV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly module: AssembledModuleIdV1;
  readonly status: "unavailable";
  readonly code: "CAPABILITY_UNAVAILABLE";
}>;

export type AssembledModuleInspectResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: AssembledModuleInspectReceiptV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "CAPABILITY_MODULE_UNKNOWN";
    }>;

const MODULES = Object.freeze([
  "agent",
  "app-data",
  "artifact",
  "character",
  "function",
  "hooks",
  "mcp",
  "memory",
  "model",
  "permissions",
  "plugin",
  "session",
  "skill",
  "tool",
  "ui-control",
] as const satisfies readonly AssembledModuleIdV1[]);
const INPUT_KEYS = ["schemaVersion", "module"] as const;

function inspectInvalid(): AssembledModuleInspectResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "CAPABILITY_MODULE_UNKNOWN" as const,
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
    if (values.size !== allow.length) return undefined;
    return values;
  } catch {
    return undefined;
  }
}

export function inspectAssembledModuleV1(input: unknown): AssembledModuleInspectResultV1 {
  const values = readClosedOwn(input, INPUT_KEYS);
  if (values === undefined) return inspectInvalid();
  const schemaVersion = values.get("schemaVersion");
  const module = values.get("module");
  if (schemaVersion !== 1 || Object.is(schemaVersion, -0)) return inspectInvalid();
  if (typeof module !== "string") return inspectInvalid();
  if (!(MODULES as readonly string[]).includes(module)) return inspectInvalid();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      module: module as AssembledModuleIdV1,
      status: "unavailable" as const,
      code: "CAPABILITY_UNAVAILABLE" as const,
    }),
  });
}
