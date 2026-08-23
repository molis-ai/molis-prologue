import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import { canonicalExactRefBytes } from "../../kernel/admin/exact-ref.js";
import type {
  FrozenResourceReceipt,
  FrozenResourceUseLease,
} from "../../kernel/admin/freeze-service.js";
import type { ExactRef } from "../../kernel/identity.js";
import type { CanonicalToolManifestV1 } from "../domain/tool-manifest.js";

export type FreezeModelToolBundleErrorCodeV1 =
  | "TOOL_INPUT_INVALID"
  | "MODEL_TOOL_DEFINITION_STALE"
  | "IDEMPOTENCY_CONFLICT";

export interface FrozenModelToolEntryV1 {
  readonly ref: ExactRef<"tool">;
  readonly revision: number;
  readonly name: string;
  readonly description: string;
  readonly inputSchemaFingerprint: `sha256:${string}`;
  readonly outputSchemaFingerprint: `sha256:${string}`;
  readonly snapshotDigest: `sha256:${string}`;
  readonly useDigest: `sha256:${string}`;
}

export interface FrozenModelToolBundleV1 {
  readonly schemaVersion: 1;
  readonly bundleRef: ExactRef<"frozen-resource-bundle">;
  readonly receiptDigest: `sha256:${string}`;
  readonly capabilityContextDigest: `sha256:${string}`;
  readonly entries: readonly FrozenModelToolEntryV1[];
}

export type FreezeModelToolBundleResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: FrozenModelToolBundleV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: FreezeModelToolBundleErrorCodeV1;
    }>;

const INPUT_REQUIRED = Object.freeze([
  "freeze",
  "sessionRef",
  "tools",
  "capabilityContextDigest",
  "idempotencyKey",
] as const);
const INPUT_OPTIONAL = Object.freeze(["operationRef"] as const);
const FORBIDDEN = Object.freeze([
  "origin",
  "path",
  "callback",
  "execute",
  "attachment",
  "Date",
  "grant",
  "host",
  "fetch",
] as const);
const TOOL_KEYS = Object.freeze(["ref", "expectedFingerprint"] as const);
const TOOL_FORBIDDEN = Object.freeze([
  "origin",
  "name",
  "callback",
  "execute",
  "attachment",
  "Date",
] as const);
const STALE_CODES = Object.freeze([
  "FINGERPRINT_MISMATCH",
  "REF_STALE",
  "RESOURCE_TOMBSTONED",
  "RESOURCE_REVOKED",
  "ATTACHMENT_MISSING",
  "RESOURCE_DISABLED",
] as const);
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();
const MAX_TOOLS = 128;
const TOOL_KIND = "tool";

type FreezeHost = Readonly<{
  freeze: (input: unknown) => Promise<FrozenResourceReceipt<"tool", CanonicalToolManifestV1>>;
  resolveForUse: (
    input: unknown,
  ) => Promise<FrozenResourceUseLease<"tool", CanonicalToolManifestV1>>;
  host: object;
}>;

type ToolSpec = Readonly<{
  ref: ExactRef<"tool">;
  expectedFingerprint: `sha256:${string}`;
}>;

function failed(code: FreezeModelToolBundleErrorCodeV1): FreezeModelToolBundleResultV1 {
  return Object.freeze({ status: "error" as const, code });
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
  optional: readonly string[] = [],
  forbidden: readonly string[] = FORBIDDEN,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>([...required, ...optional]);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || forbidden.includes(key)) {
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

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isIdempotencyKey(value: unknown): value is string {
  if (typeof value !== "string" || !KEY_PATTERN.test(value)) return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 256;
}

function ownMethod(
  input: unknown,
  key: string,
): ((payload: unknown) => Promise<unknown>) | undefined {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    return undefined;
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return descriptor && "value" in descriptor && typeof descriptor.value === "function"
      ? (descriptor.value as (payload: unknown) => Promise<unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function copyRef<K extends "session" | "operation" | "tool" | "frozen-resource-bundle">(
  input: unknown,
  kind: K,
): ExactRef<K> {
  canonicalExactRefBytes(input as never, kind);
  const snapshot = input as {
    readonly kind: K;
    readonly id: string;
    readonly revision: number;
  };
  return Object.freeze({
    kind,
    id: snapshot.id,
    revision: snapshot.revision,
  });
}

function refKey(ref: ExactRef<string>): string {
  return `${ref.kind}\0${ref.id}\0${ref.revision}`;
}

function decodeTools(input: unknown): readonly ToolSpec[] | undefined {
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_TOOLS) return undefined;
  const seen = new Set<string>();
  const tools: ToolSpec[] = [];
  for (let index = 0; index < input.length; index += 1) {
    if (!(index in input)) return undefined;
    const row = readClosed(input[index], TOOL_KEYS, [], TOOL_FORBIDDEN);
    if (!row) return undefined;
    const fingerprint = row.get("expectedFingerprint");
    if (!isDigest(fingerprint)) return undefined;
    let ref: ExactRef<"tool">;
    try {
      ref = copyRef(row.get("ref"), TOOL_KIND);
    } catch {
      return undefined;
    }
    const key = refKey(ref);
    if (seen.has(key)) return undefined;
    seen.add(key);
    tools.push(Object.freeze({ ref, expectedFingerprint: fingerprint }));
  }
  return Object.freeze(tools);
}

function captureHost(input: unknown): FreezeHost | undefined {
  const freeze = ownMethod(input, "freeze");
  const resolveForUse = ownMethod(input, "resolveForUse");
  if (!freeze || !resolveForUse || input === null || typeof input !== "object") {
    return undefined;
  }
  const host = input;
  return Object.freeze({
    freeze: Function.prototype.bind.call(freeze, host) as FreezeHost["freeze"],
    resolveForUse: Function.prototype.bind.call(resolveForUse, host) as FreezeHost["resolveForUse"],
    host,
  });
}

function codeOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(error, "code");
    return descriptor && "value" in descriptor && typeof descriptor.value === "string"
      ? descriptor.value
      : undefined;
  } catch {
    return undefined;
  }
}

function mapFreezeCode(code: string | undefined): FreezeModelToolBundleErrorCodeV1 {
  if (code !== undefined && (STALE_CODES as readonly string[]).includes(code)) {
    return "MODEL_TOOL_DEFINITION_STALE";
  }
  if (code === "IDEMPOTENCY_CONFLICT") return "IDEMPOTENCY_CONFLICT";
  return "TOOL_INPUT_INVALID";
}

function projectEntry(
  spec: ToolSpec,
  receipt: FrozenResourceReceipt<"tool", CanonicalToolManifestV1>,
  lease: FrozenResourceUseLease<"tool", CanonicalToolManifestV1>,
): FrozenModelToolEntryV1 | undefined {
  const match = receipt.resources.find((entry) => refKey(entry.snapshot.ref) === refKey(spec.ref));
  if (match === undefined) return undefined;
  if (match.attachment !== undefined) return undefined;
  const manifest = match.snapshot.value;
  if (manifest.id !== spec.ref.id) return undefined;
  if (refKey(lease.resourceRef) !== refKey(spec.ref)) return undefined;
  if (lease.attachment !== undefined) return undefined;
  return Object.freeze({
    ref: spec.ref,
    revision: spec.ref.revision,
    name: manifest.id,
    description: manifest.title,
    inputSchemaFingerprint: manifest.inputSchema.schemaFingerprint,
    outputSchemaFingerprint: manifest.outputSchema.schemaFingerprint,
    snapshotDigest: match.snapshot.fingerprint,
    useDigest: lease.useDigest,
  });
}

export async function freezeModelToolBundleV1(
  input: unknown,
): Promise<FreezeModelToolBundleResultV1> {
  const root = readClosed(input, INPUT_REQUIRED, INPUT_OPTIONAL);
  if (!root) return failed("TOOL_INPUT_INVALID");
  const host = captureHost(root.get("freeze"));
  if (!host) {
    throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
  }
  const capabilityContextDigest = root.get("capabilityContextDigest");
  const idempotencyKey = root.get("idempotencyKey");
  const tools = decodeTools(root.get("tools"));
  if (!isDigest(capabilityContextDigest) || !isIdempotencyKey(idempotencyKey) || !tools) {
    return failed("TOOL_INPUT_INVALID");
  }
  let sessionRef: ExactRef<"session">;
  try {
    sessionRef = copyRef(root.get("sessionRef"), "session");
  } catch {
    return failed("TOOL_INPUT_INVALID");
  }
  let operationRef: ExactRef<"operation"> | undefined;
  if (root.has("operationRef")) {
    try {
      operationRef = copyRef(root.get("operationRef"), "operation");
    } catch {
      return failed("TOOL_INPUT_INVALID");
    }
  }
  const resources = Object.freeze(
    tools.map((tool) => Object.freeze({
      ref: tool.ref,
      expectedFingerprint: tool.expectedFingerprint,
    })),
  );
  const freezeInput = operationRef === undefined
    ? Object.freeze({
        sessionRef,
        resources,
        capabilityContextDigest,
        idempotencyKey,
      })
    : Object.freeze({
        sessionRef,
        operationRef,
        resources,
        capabilityContextDigest,
        idempotencyKey,
      });
  let receipt: FrozenResourceReceipt<"tool", CanonicalToolManifestV1>;
  try {
    receipt = await host.freeze(freezeInput);
  } catch (error) {
    return failed(mapFreezeCode(codeOf(error)));
  }
  if (receipt.resources.length !== tools.length) return failed("TOOL_INPUT_INVALID");
  const names = new Set<string>();
  const entries: FrozenModelToolEntryV1[] = [];
  for (const tool of tools) {
    const useInput = operationRef === undefined
      ? Object.freeze({
          bundleRef: receipt.bundleRef,
          expectedReceiptDigest: receipt.receiptDigest,
          sessionRef,
          resourceRef: tool.ref,
          capabilityContextDigest,
        })
      : Object.freeze({
          bundleRef: receipt.bundleRef,
          expectedReceiptDigest: receipt.receiptDigest,
          sessionRef,
          operationRef,
          resourceRef: tool.ref,
          capabilityContextDigest,
        });
    let lease: FrozenResourceUseLease<"tool", CanonicalToolManifestV1>;
    try {
      lease = await host.resolveForUse(useInput);
    } catch (error) {
      return failed(mapFreezeCode(codeOf(error)));
    }
    const entry = projectEntry(tool, receipt, lease);
    if (entry === undefined) return failed("TOOL_INPUT_INVALID");
    if (names.has(entry.name)) return failed("TOOL_INPUT_INVALID");
    names.add(entry.name);
    entries.push(entry);
  }
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      bundleRef: Object.freeze({
        kind: receipt.bundleRef.kind,
        id: receipt.bundleRef.id,
        revision: receipt.bundleRef.revision,
      }),
      receiptDigest: receipt.receiptDigest,
      capabilityContextDigest,
      entries: Object.freeze(entries),
    }),
  });
}
