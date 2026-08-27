import type { ExactRef } from "../../kernel/identity.js";
import {
  canonicalizeToolAttachmentDescriptor,
  matchToolAttachment,
  type CanonicalToolAttachmentDescriptorV1,
} from "../core/domain/tool-attachment.js";
import {
  canonicalizeToolManifest,
  type CanonicalToolManifestV1,
} from "../core/domain/tool-manifest.js";
import type { ToolAdminPort, ToolSnapshot } from "./tool-admin.js";
import type { ToolAttachmentService } from "./tool-attachment-service.js";

export type ToolRegistryErrorCode =
  | "TOOL_INPUT_INVALID"
  | "TOOL_NOT_FOUND"
  | "TOOL_VERSION_STALE"
  | "TOOL_IMPLEMENTATION_UNAVAILABLE"
  | "TOOL_ATTACHMENT_MISMATCH";

export type ToolRegistryError = Readonly<{
  name: "ToolRegistryError";
  code: ToolRegistryErrorCode;
  category: "validation" | "conflict" | "unavailable";
  retryable: boolean;
  recovery: "none" | "resume";
}>;

export interface ToolRegisterInput {
  readonly manifest: unknown;
  readonly idempotencyKey: string;
  readonly attachment?: unknown;
}

export interface ToolUpdateInput {
  readonly toolRef: ExactRef<"tool">;
  readonly expectedRevision: number;
  readonly manifest: unknown;
  readonly idempotencyKey: string;
  readonly attachment?: unknown;
}

export interface ToolUnregisterInput {
  readonly toolRef: ExactRef<"tool">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

export interface ToolAttachInput {
  readonly toolRef: ExactRef<"tool">;
  readonly attachment: unknown;
}

export interface ToolUnregisterReceipt {
  readonly toolRef: ExactRef<"tool">;
  readonly operation: "unregister";
  readonly revision: number;
}

export interface ToolRegistry {
  register(input: ToolRegisterInput): Promise<ToolSnapshot>;
  update(input: ToolUpdateInput): Promise<ToolSnapshot>;
  unregister(input: ToolUnregisterInput): Promise<ToolUnregisterReceipt>;
  attach(input: ToolAttachInput): Promise<ToolSnapshot>;
  get(ref: ExactRef<"tool">): Promise<ToolSnapshot>;
}

const ERROR_POLICY = Object.freeze({
  TOOL_INPUT_INVALID: Object.freeze({
    category: "validation",
    retryable: false,
    recovery: "none",
  }),
  TOOL_NOT_FOUND: Object.freeze({
    category: "validation",
    retryable: false,
    recovery: "none",
  }),
  TOOL_VERSION_STALE: Object.freeze({
    category: "conflict",
    retryable: true,
    recovery: "resume",
  }),
  TOOL_IMPLEMENTATION_UNAVAILABLE: Object.freeze({
    category: "unavailable",
    retryable: true,
    recovery: "resume",
  }),
  TOOL_ATTACHMENT_MISMATCH: Object.freeze({
    category: "conflict",
    retryable: true,
    recovery: "resume",
  }),
} as const);

const FACTORY_KEYS = new Set(["code"]);
const CODES = Object.freeze([
  "TOOL_INPUT_INVALID",
  "TOOL_NOT_FOUND",
  "TOOL_VERSION_STALE",
  "TOOL_IMPLEMENTATION_UNAVAILABLE",
  "TOOL_ATTACHMENT_MISMATCH",
] as const satisfies readonly ToolRegistryErrorCode[]);
const KEEP_OWNER = new Set([
  "IDEMPOTENCY_CONFLICT",
  "CONTRACT_MISMATCH",
  "STORAGE_CORRUPT",
  "STORAGE_UNAVAILABLE",
  "CLOCK_UNSAFE",
]);
const MAP_INPUT = new Set(["ADMIN_INPUT_INVALID"]);
const MAP_NOT_FOUND = new Set(["RESOURCE_NOT_FOUND", "RESOURCE_TOMBSTONED"]);
const MAP_MISMATCH = new Set(["ATTACHMENT_MISMATCH", "ATTACHMENT_DUPLICATE"]);
const REGISTER_REQUIRED = Object.freeze(["manifest", "idempotencyKey"] as const);
const REGISTER_OPTIONAL = Object.freeze(["attachment"] as const);
const UPDATE_REQUIRED = Object.freeze([
  "toolRef",
  "expectedRevision",
  "manifest",
  "idempotencyKey",
] as const);
const UPDATE_OPTIONAL = Object.freeze(["attachment"] as const);
const UNREGISTER_KEYS = Object.freeze(["toolRef", "expectedRevision", "idempotencyKey"] as const);
const ATTACH_KEYS = Object.freeze(["toolRef", "attachment"] as const);
const ATTACHMENT_KEYS = Object.freeze([
  "implementationKey",
  "implementationFingerprint",
  "callback",
] as const);
const DEPS_KEYS = Object.freeze(["admin", "attachments"] as const);

function isRegistryCode(value: unknown): value is ToolRegistryErrorCode {
  return typeof value === "string" && (CODES as readonly string[]).includes(value);
}

function fallbackRegistryError(): ToolRegistryError {
  return Object.freeze({
    name: "ToolRegistryError",
    code: "TOOL_INPUT_INVALID",
    category: "validation",
    retryable: false,
    recovery: "none",
  });
}

export function createToolRegistryError(input: unknown): ToolRegistryError {
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) {
      return fallbackRegistryError();
    }
    if (Object.getPrototypeOf(input) !== Object.prototype) return fallbackRegistryError();
    const ownKeys = Reflect.ownKeys(input);
    for (const key of ownKeys) {
      if (typeof key !== "string" || !FACTORY_KEYS.has(key)) return fallbackRegistryError();
    }
    const descriptor = Object.getOwnPropertyDescriptor(input, "code");
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      return fallbackRegistryError();
    }
    if (!isRegistryCode(descriptor.value)) return fallbackRegistryError();
    const policy = ERROR_POLICY[descriptor.value];
    return Object.freeze({
      name: "ToolRegistryError",
      code: descriptor.value,
      category: policy.category,
      retryable: policy.retryable,
      recovery: policy.recovery,
    });
  } catch {
    return fallbackRegistryError();
  }
}

function inputInvalid(): never {
  throw createToolRegistryError({ code: "TOOL_INPUT_INVALID" });
}

function readClosedOptional(
  input: unknown,
  required: readonly string[],
  optional: readonly string[],
): ReadonlyMap<string, unknown> {
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return inputInvalid();
    if (Object.getPrototypeOf(input) !== Object.prototype) return inputInvalid();
    const allowed = new Set<string>([...required, ...optional]);
    const ownKeys = Reflect.ownKeys(input);
    const values = new Map<string, unknown>();
    for (const ownKey of ownKeys) {
      if (typeof ownKey !== "string" || !allowed.has(ownKey)) return inputInvalid();
      const descriptor = Object.getOwnPropertyDescriptor(input, ownKey);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return inputInvalid();
      }
      values.set(ownKey, descriptor.value);
    }
    for (const key of required) {
      if (!values.has(key)) return inputInvalid();
    }
    return values;
  } catch {
    return inputInvalid();
  }
}

function readExactValues(input: unknown, expectedKeys: readonly string[]): readonly unknown[] {
  const values = readClosedOptional(input, expectedKeys, []);
  return Object.freeze(expectedKeys.map((key) => values.get(key)));
}

function readErrorCode(error: unknown): string | undefined {
  try {
    if (typeof error !== "object" || error === null) return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(error, "code");
    if (!descriptor || !("value" in descriptor) || typeof descriptor.value !== "string") {
      return undefined;
    }
    return descriptor.value;
  } catch {
    return undefined;
  }
}

export function mapToolRegistryFailure(error: unknown): never {
  if (
    typeof error === "object" &&
    error !== null &&
    Object.getOwnPropertyDescriptor(error, "name")?.value === "ToolRegistryError"
  ) {
    throw error;
  }
  const code = readErrorCode(error);
  if (code === "TOOL_INPUT_INVALID" || (code !== undefined && MAP_INPUT.has(code))) {
    throw createToolRegistryError({ code: "TOOL_INPUT_INVALID" });
  }
  if (code !== undefined && MAP_NOT_FOUND.has(code)) {
    throw createToolRegistryError({ code: "TOOL_NOT_FOUND" });
  }
  if (code === "REVISION_CONFLICT") {
    throw createToolRegistryError({ code: "TOOL_VERSION_STALE" });
  }
  if (code === "ATTACHMENT_MISSING") {
    throw createToolRegistryError({ code: "TOOL_IMPLEMENTATION_UNAVAILABLE" });
  }
  if (code !== undefined && MAP_MISMATCH.has(code)) {
    throw createToolRegistryError({ code: "TOOL_ATTACHMENT_MISMATCH" });
  }
  if (code !== undefined && KEEP_OWNER.has(code)) {
    throw error;
  }
  throw error;
}

function decodeManifest(input: unknown): CanonicalToolManifestV1 {
  const result = canonicalizeToolManifest(input);
  if (result.status !== "valid") {
    throw createToolRegistryError({ code: "TOOL_INPUT_INVALID" });
  }
  return result.value;
}

function decodeAttachment(input: unknown): Readonly<{
  descriptor: CanonicalToolAttachmentDescriptorV1;
  callback: object | ((...args: never) => unknown);
}> {
  const values = readExactValues(input, ATTACHMENT_KEYS);
  const callback = values[2];
  if (
    typeof callback !== "function" &&
    (typeof callback !== "object" || callback === null)
  ) {
    return inputInvalid();
  }
  const descriptorResult = canonicalizeToolAttachmentDescriptor({
    implementationKey: values[0],
    implementationFingerprint: values[1],
  });
  if (descriptorResult.status !== "valid") {
    throw createToolRegistryError({ code: "TOOL_INPUT_INVALID" });
  }
  return Object.freeze({
    descriptor: descriptorResult.value,
    callback: callback as object | ((...args: never) => unknown),
  });
}

function projectSnapshot(
  ref: ExactRef<"tool">,
  manifest: CanonicalToolManifestV1,
  attachments: ToolAttachmentService,
): ToolSnapshot {
  return Object.freeze({
    ref: Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision }),
    manifest,
    attachmentState: attachments.inspect(ref, manifest),
    revision: ref.revision,
  });
}

function tryAttach(
  attachments: ToolAttachmentService,
  ref: ExactRef<"tool">,
  manifest: CanonicalToolManifestV1,
  rawAttachment: unknown,
): void {
  const decoded = decodeAttachment(rawAttachment);
  try {
    attachments.attach({
      ref,
      version: manifest.semanticVersion,
      descriptor: decoded.descriptor,
      callback: decoded.callback,
    });
  } catch (error) {
    const code = readErrorCode(error);
    if (
      code === "ATTACHMENT_MISSING" ||
      code === "ATTACHMENT_MISMATCH" ||
      code === "ATTACHMENT_DUPLICATE" ||
      code === "TOOL_ATTACHMENT_MISMATCH" ||
      code === "TOOL_IMPLEMENTATION_UNAVAILABLE"
    ) {
      return;
    }
    mapToolRegistryFailure(error);
  }
}

function readDeps(input: unknown): Readonly<{
  admin: ToolAdminPort;
  attachments: ToolAttachmentService;
}> {
  const values = readExactValues(input, DEPS_KEYS);
  const admin = values[0];
  const attachments = values[1];
  if (
    typeof admin !== "object" ||
    admin === null ||
    typeof (admin as ToolAdminPort).create !== "function" ||
    typeof (admin as ToolAdminPort).update !== "function" ||
    typeof (admin as ToolAdminPort).delete !== "function" ||
    typeof (admin as ToolAdminPort).get !== "function" ||
    typeof (admin as ToolAdminPort).list !== "function" ||
    typeof attachments !== "object" ||
    attachments === null ||
    typeof (attachments as ToolAttachmentService).attach !== "function" ||
    typeof (attachments as ToolAttachmentService).detach !== "function" ||
    typeof (attachments as ToolAttachmentService).inspect !== "function" ||
    typeof (attachments as ToolAttachmentService).resolveLease !== "function"
  ) {
    return inputInvalid();
  }
  return Object.freeze({
    admin: admin as ToolAdminPort,
    attachments: attachments as ToolAttachmentService,
  });
}

export function createToolRegistry(input: Readonly<{
  admin: ToolAdminPort;
  attachments: ToolAttachmentService;
}>): ToolRegistry {
  const deps = readDeps(input);

  const register = async (raw: ToolRegisterInput): Promise<ToolSnapshot> => {
    try {
      const values = readClosedOptional(raw, REGISTER_REQUIRED, REGISTER_OPTIONAL);
      if (typeof values.get("idempotencyKey") !== "string") return inputInvalid();
      const manifest = decodeManifest(values.get("manifest"));
      const snapshot = await deps.admin.create({
        definition: manifest,
        idempotencyKey: values.get("idempotencyKey") as string,
      });
      if (values.has("attachment")) {
        tryAttach(deps.attachments, snapshot.ref, snapshot.value, values.get("attachment"));
      }
      return projectSnapshot(snapshot.ref, snapshot.value, deps.attachments);
    } catch (error) {
      return mapToolRegistryFailure(error);
    }
  };

  const update = async (raw: ToolUpdateInput): Promise<ToolSnapshot> => {
    try {
      const values = readClosedOptional(raw, UPDATE_REQUIRED, UPDATE_OPTIONAL);
      const toolRef = values.get("toolRef");
      const expectedRevision = values.get("expectedRevision");
      if (typeof expectedRevision !== "number" || typeof values.get("idempotencyKey") !== "string") {
        return inputInvalid();
      }
      const manifest = decodeManifest(values.get("manifest"));
      const snapshot = await deps.admin.update({
        ref: toolRef as ExactRef<"tool">,
        expectedRevision,
        definition: manifest,
        idempotencyKey: values.get("idempotencyKey") as string,
      });
      if (values.has("attachment")) {
        tryAttach(deps.attachments, snapshot.ref, snapshot.value, values.get("attachment"));
      }
      return projectSnapshot(snapshot.ref, snapshot.value, deps.attachments);
    } catch (error) {
      return mapToolRegistryFailure(error);
    }
  };

  const unregister = async (raw: ToolUnregisterInput): Promise<ToolUnregisterReceipt> => {
    try {
      const values = readExactValues(raw, UNREGISTER_KEYS);
      const toolRef = values[0] as ExactRef<"tool">;
      const expectedRevision = values[1];
      if (typeof expectedRevision !== "number" || typeof values[2] !== "string") {
        return inputInvalid();
      }
      const receipt = await deps.admin.delete({
        ref: toolRef,
        expectedRevision,
        idempotencyKey: values[2],
      });
      deps.attachments.detach(toolRef);
      return Object.freeze({
        toolRef: Object.freeze({
          kind: receipt.previousRef.kind,
          id: receipt.previousRef.id,
          revision: receipt.previousRef.revision,
        }),
        operation: "unregister" as const,
        revision: receipt.tombstoneRef.revision,
      });
    } catch (error) {
      return mapToolRegistryFailure(error);
    }
  };

  const attach = async (raw: ToolAttachInput): Promise<ToolSnapshot> => {
    try {
      const values = readExactValues(raw, ATTACH_KEYS);
      const snapshot = await deps.admin.get(values[0] as ExactRef<"tool">);
      const decoded = decodeAttachment(values[1]);
      if (matchToolAttachment(snapshot.value, decoded.descriptor) !== "attached") {
        throw createToolRegistryError({ code: "TOOL_ATTACHMENT_MISMATCH" });
      }
      deps.attachments.attach({
        ref: snapshot.ref,
        version: snapshot.value.semanticVersion,
        descriptor: decoded.descriptor,
        callback: decoded.callback,
      });
      return projectSnapshot(snapshot.ref, snapshot.value, deps.attachments);
    } catch (error) {
      return mapToolRegistryFailure(error);
    }
  };

  const get = async (ref: ExactRef<"tool">): Promise<ToolSnapshot> => {
    try {
      const snapshot = await deps.admin.get(ref);
      return projectSnapshot(snapshot.ref, snapshot.value, deps.attachments);
    } catch (error) {
      return mapToolRegistryFailure(error);
    }
  };

  return Object.freeze({ register, update, unregister, attach, get });
}

export type { ToolSnapshot };
