import type { ExactRef } from "../../../kernel/identity.js";

import {
  validateMcpToolSnapshotCoreV1,
  type McpToolSnapshotCoreV1,
} from "./tool-snapshot-core.js";

export type McpToolSnapshotCapabilityV1 = Readonly<{
  readonly ref: McpToolSnapshotCoreV1["ref"];
  readonly serverRef: McpToolSnapshotCoreV1["serverRef"];
  readonly remoteName: string;
  readonly capabilityReceiptRef: ExactRef<"mcp-capability-receipt">;
}>;

export type McpToolSnapshotCapabilityResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: McpToolSnapshotCapabilityV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MCP_INVALID_CONFIG" }>;

const ROOT_KEYS = Object.freeze([
  "ref",
  "serverRef",
  "remoteName",
  "capabilityReceiptRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "inputSchema",
  "schemaFingerprint",
  "autoAllow",
  "argv",
  "expectedFingerprint",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const CAPABILITY_KIND = "mcp-capability-receipt";

function invalid(): McpToolSnapshotCapabilityResultV1 {
  return Object.freeze({ status: "error" as const, code: "MCP_INVALID_CONFIG" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isExactId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT &&
    ID_PATTERN.test(value)
  );
}

function isExactRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= REVISION_MAX
  );
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
  forbidden: readonly string[] = FORBIDDEN,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || forbidden.includes(key)) {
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

function readCapabilityRef(input: unknown): ExactRef<"mcp-capability-receipt"> | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const kind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (kind !== CAPABILITY_KIND || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: CAPABILITY_KIND, id, revision });
}

export function validateMcpToolSnapshotCapabilityV1(
  input: unknown,
): McpToolSnapshotCapabilityResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 4) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const tool = validateMcpToolSnapshotCoreV1(
      Object.freeze({
        ref: root.get("ref"),
        serverRef: root.get("serverRef"),
        remoteName: root.get("remoteName"),
      }),
    );
    if (tool.status === "error") return tool;
    const capabilityReceiptRef = readCapabilityRef(root.get("capabilityReceiptRef"));
    if (!capabilityReceiptRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ref: tool.value.ref,
        serverRef: tool.value.serverRef,
        remoteName: tool.value.remoteName,
        capabilityReceiptRef,
      }),
    });
  } catch {
    return invalid();
  }
}
