import {
  validateMcpServerLimitsV1,
  type McpServerLimitsV1,
} from "./server-limits.js";
import {
  classifyMcpToolPolicyDefaultV1,
  type McpToolPolicyDefaultV1,
} from "./tool-policy-default.js";

export type McpServerConfigCoreV1 = Readonly<{
  readonly name: string;
  readonly enabled: boolean;
  readonly limits: McpServerLimitsV1;
  readonly toolPolicy: Readonly<{ readonly default: McpToolPolicyDefaultV1 }>;
}>;

export type McpServerConfigCoreResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: McpServerConfigCoreV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MCP_INVALID_CONFIG" }>;

const ROOT_KEYS = Object.freeze(["name", "enabled", "limits", "toolPolicy"] as const);
const POLICY_KEYS = Object.freeze(["default"] as const);
const FORBIDDEN = Object.freeze([
  "transport",
  "authRef",
  "protocolRevisions",
  "autoAllow",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): McpServerConfigCoreResultV1 {
  return Object.freeze({ status: "error" as const, code: "MCP_INVALID_CONFIG" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isIdentityString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT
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

export function validateMcpServerConfigCoreV1(input: unknown): McpServerConfigCoreResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 4) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const policy = readClosedOwn(root.get("toolPolicy"), POLICY_KEYS);
    if (!policy || policy.size !== 1 || !policy.has("default")) return invalid();
    const defaultResult = classifyMcpToolPolicyDefaultV1(
      Object.freeze({ default: policy.get("default") }),
    );
    if (defaultResult.status === "error") return defaultResult;
    const limitsResult = validateMcpServerLimitsV1(root.get("limits"));
    if (limitsResult.status === "error") return limitsResult;
    const name = root.get("name");
    const enabled = root.get("enabled");
    if (!isIdentityString(name) || typeof enabled !== "boolean") return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        name,
        enabled,
        limits: limitsResult.value,
        toolPolicy: Object.freeze({ default: defaultResult.value.default }),
      }),
    });
  } catch {
    return invalid();
  }
}
