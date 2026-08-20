import {
  validateMcpProcessLocalTransportV1,
  type McpProcessLocalTransportV1,
} from "./process-local-transport.js";
import {
  validateMcpServerConfigCoreV1,
  type McpServerConfigCoreV1,
} from "./server-config-core.js";

export type McpProcessLocalConfigV1 = Readonly<{
  readonly name: McpServerConfigCoreV1["name"];
  readonly enabled: McpServerConfigCoreV1["enabled"];
  readonly limits: McpServerConfigCoreV1["limits"];
  readonly toolPolicy: McpServerConfigCoreV1["toolPolicy"];
  readonly transport: McpProcessLocalTransportV1;
}>;

export type McpProcessLocalConfigResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: McpProcessLocalConfigV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MCP_INVALID_CONFIG" }>;

const ROOT_KEYS = Object.freeze(["name", "enabled", "limits", "toolPolicy", "transport"] as const);
const FORBIDDEN = Object.freeze([
  "authRef",
  "protocolRevisions",
  "autoAllow",
  "expectedFingerprint",
  "argv",
  "executableRef",
  "endpointRef",
  "fingerprint",
  "snapshot",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);

function invalid(): McpProcessLocalConfigResultV1 {
  return Object.freeze({ status: "error" as const, code: "MCP_INVALID_CONFIG" as const });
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
      if (typeof key !== "string" || !allowSet.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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
    return values;
  } catch {
    return undefined;
  }
}

export function validateMcpProcessLocalConfigV1(input: unknown): McpProcessLocalConfigResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 5) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const core = validateMcpServerConfigCoreV1(
      Object.freeze({
        name: root.get("name"),
        enabled: root.get("enabled"),
        limits: root.get("limits"),
        toolPolicy: root.get("toolPolicy"),
      }),
    );
    if (core.status === "error") return core;
    const local = validateMcpProcessLocalTransportV1(
      Object.freeze({
        transport: root.get("transport"),
      }),
    );
    if (local.status === "error") return local;
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        name: core.value.name,
        enabled: core.value.enabled,
        limits: core.value.limits,
        toolPolicy: core.value.toolPolicy,
        transport: local.value,
      }),
    });
  } catch {
    return invalid();
  }
}
