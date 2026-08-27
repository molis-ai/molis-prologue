import type { ExactRef } from "../../../kernel/identity.js";

import { classifyMcpTransportKindV1 } from "./transport-kind.js";

export type McpProcessLocalTransportV1 = Readonly<{
  readonly kind: "process-local";
  readonly attachmentRef: ExactRef<"mcp-transport-attachment">;
}>;

export type McpProcessLocalTransportResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: McpProcessLocalTransportV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MCP_INVALID_CONFIG" }>;

const ROOT_KEYS = Object.freeze(["transport"] as const);
const TRANSPORT_KEYS = Object.freeze(["kind", "attachmentRef"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "expectedFingerprint",
  "argv",
  "executableRef",
  "endpointRef",
  "autoAllow",
  "authRef",
  "protocolRevisions",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const ATTACHMENT_KIND = "mcp-transport-attachment";
const LOCAL_KIND = "process-local";

function invalid(): McpProcessLocalTransportResultV1 {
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

export function validateMcpProcessLocalTransportV1(
  input: unknown,
): McpProcessLocalTransportResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 1 || !root.has("transport")) return invalid();
    const transport = readClosedOwn(root.get("transport"), TRANSPORT_KEYS);
    if (!transport || transport.size !== 2) return invalid();
    for (const key of TRANSPORT_KEYS) {
      if (!transport.has(key)) return invalid();
    }
    const kindResult = classifyMcpTransportKindV1(Object.freeze({ kind: transport.get("kind") }));
    if (kindResult.status === "error") return kindResult;
    if (kindResult.value.kind !== LOCAL_KIND) return invalid();
    const attachmentRef = readClosedOwn(transport.get("attachmentRef"), REF_KEYS);
    if (!attachmentRef || attachmentRef.size !== 3) return invalid();
    const refKind = attachmentRef.get("kind");
    const id = attachmentRef.get("id");
    const revision = attachmentRef.get("revision");
    if (refKind !== ATTACHMENT_KIND || !isExactId(id) || !isExactRevision(revision)) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        kind: LOCAL_KIND,
        attachmentRef: Object.freeze({
          kind: ATTACHMENT_KIND,
          id,
          revision,
        }),
      }),
    });
  } catch {
    return invalid();
  }
}
