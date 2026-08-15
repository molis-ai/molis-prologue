import type { ExactRef } from "../../kernel/identity.js";
import {
  createExecutableAttachmentRegistry,
  type AttachmentReceipt,
  type ExecutableAttachmentDescriptor,
  type ExecutableAttachmentRegistry,
} from "../../kernel/admin/attachment-registry.js";
import {
  matchToolAttachment,
  type CanonicalToolAttachmentDescriptorV1,
  type ToolAttachmentState,
} from "../domain/tool-attachment.js";
import type { CanonicalToolManifestV1 } from "../domain/tool-manifest.js";
import { createToolRegistryError } from "./tool-registry.js";

export type ToolCallback = object | ((...args: never) => unknown);

export interface ToolAttachRequest {
  readonly ref: ExactRef<"tool">;
  readonly version: string;
  readonly descriptor: CanonicalToolAttachmentDescriptorV1;
  readonly callback: ToolCallback;
}

export interface ToolAttachmentService {
  attach(input: ToolAttachRequest): AttachmentReceipt<"tool"> | undefined;
  detach(ref: ExactRef<"tool">): void;
  inspect(ref: ExactRef<"tool">, manifest: CanonicalToolManifestV1): ToolAttachmentState;
  resolveLease(ref: ExactRef<"tool">, manifest: CanonicalToolManifestV1): void;
}

type LocalSlot = Readonly<{
  descriptor: CanonicalToolAttachmentDescriptorV1;
  item06: ExecutableAttachmentDescriptor<"tool">;
  receipt: AttachmentReceipt<"tool"> | undefined;
}>;

const FACTORY_KEYS = Object.freeze(["runtimeInstanceId"] as const);
const ATTACH_KEYS = Object.freeze(["ref", "version", "descriptor", "callback"] as const);

function inputInvalid(): never {
  throw createToolRegistryError({ code: "TOOL_INPUT_INVALID" });
}

function readExactValues(input: unknown, expectedKeys: readonly string[]): readonly unknown[] {
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) return inputInvalid();
    if (Object.getPrototypeOf(input) !== Object.prototype) return inputInvalid();
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== expectedKeys.length) return inputInvalid();
    for (const ownKey of ownKeys) {
      if (typeof ownKey !== "string" || !expectedKeys.includes(ownKey)) return inputInvalid();
    }
    const values: unknown[] = [];
    for (const expectedKey of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, expectedKey);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return inputInvalid();
      }
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return inputInvalid();
  }
}

function slotKey(ref: ExactRef<"tool">): string {
  return `${ref.kind}\0${ref.id}`;
}

function freezeRef(ref: ExactRef<"tool">): ExactRef<"tool"> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

function freezeDescriptor(
  descriptor: CanonicalToolAttachmentDescriptorV1,
): CanonicalToolAttachmentDescriptorV1 {
  return Object.freeze({
    implementationKey: descriptor.implementationKey,
    implementationFingerprint: descriptor.implementationFingerprint,
  });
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

function mapAttachmentFailure(error: unknown): never {
  const code = readErrorCode(error);
  if (code === "TOOL_INPUT_INVALID" || code === "ADMIN_INPUT_INVALID") {
    throw createToolRegistryError({ code: "TOOL_INPUT_INVALID" });
  }
  if (code === "ATTACHMENT_MISSING") {
    throw createToolRegistryError({ code: "TOOL_IMPLEMENTATION_UNAVAILABLE" });
  }
  if (code === "ATTACHMENT_MISMATCH" || code === "ATTACHMENT_DUPLICATE") {
    throw createToolRegistryError({ code: "TOOL_ATTACHMENT_MISMATCH" });
  }
  throw error;
}

export function createToolAttachmentService(input: Readonly<{
  runtimeInstanceId: string;
}>): ToolAttachmentService {
  const values = readExactValues(input, FACTORY_KEYS);
  if (typeof values[0] !== "string") return inputInvalid();
  let registry: ExecutableAttachmentRegistry<"tool", ToolCallback>;
  try {
    registry = createExecutableAttachmentRegistry<"tool", ToolCallback>({
      runtimeInstanceId: values[0],
    });
  } catch (error) {
    return mapAttachmentFailure(error);
  }
  const slots = new Map<string, LocalSlot>();

  const attach = (raw: ToolAttachRequest): AttachmentReceipt<"tool"> | undefined => {
    const attachValues = readExactValues(raw, ATTACH_KEYS);
    const ref = attachValues[0] as ExactRef<"tool">;
    const version = attachValues[1];
    const descriptor = attachValues[2] as CanonicalToolAttachmentDescriptorV1;
    const callback = attachValues[3];
    if (typeof version !== "string") return inputInvalid();
    if (
      typeof callback !== "function" &&
      (typeof callback !== "object" || callback === null)
    ) {
      return inputInvalid();
    }
    const localDescriptor = freezeDescriptor(descriptor);
    const item06 = Object.freeze({
      ref: freezeRef(ref),
      key: localDescriptor.implementationKey,
      version,
      fingerprint: localDescriptor.implementationFingerprint,
    });
    let receipt: AttachmentReceipt<"tool"> | undefined;
    try {
      receipt = registry.attach({
        descriptor: item06,
        callback: callback as ToolCallback,
      });
    } catch (error) {
      const code = readErrorCode(error);
      if (
        code !== "ATTACHMENT_MISMATCH" &&
        code !== "ATTACHMENT_DUPLICATE" &&
        code !== "ADMIN_INPUT_INVALID"
      ) {
        mapAttachmentFailure(error);
      }
    }
    slots.set(slotKey(ref), Object.freeze({
      descriptor: localDescriptor,
      item06,
      receipt,
    }));
    return receipt;
  };

  const detach = (ref: ExactRef<"tool">): void => {
    const key = slotKey(ref);
    const existing = slots.get(key);
    slots.delete(key);
    if (existing === undefined || existing.receipt === undefined) return;
    try {
      registry.detach({
        descriptor: existing.item06,
        expectedAttachmentReceiptDigest: existing.receipt.receiptDigest,
      });
    } catch (error) {
      const code = readErrorCode(error);
      if (code !== "ATTACHMENT_MISSING" && code !== "ATTACHMENT_MISMATCH") {
        mapAttachmentFailure(error);
      }
    }
  };

  const inspect = (
    ref: ExactRef<"tool">,
    manifest: CanonicalToolManifestV1,
  ): ToolAttachmentState => {
    const existing = slots.get(slotKey(ref));
    if (existing === undefined) return "missing";
    return matchToolAttachment(manifest, existing.descriptor);
  };

  const resolveLease = (
    ref: ExactRef<"tool">,
    manifest: CanonicalToolManifestV1,
  ): void => {
    const existing = slots.get(slotKey(ref));
    if (existing === undefined) {
      throw createToolRegistryError({ code: "TOOL_IMPLEMENTATION_UNAVAILABLE" });
    }
    if (matchToolAttachment(manifest, existing.descriptor) !== "attached") {
      throw createToolRegistryError({ code: "TOOL_ATTACHMENT_MISMATCH" });
    }
    if (existing.receipt === undefined) {
      throw createToolRegistryError({ code: "TOOL_IMPLEMENTATION_UNAVAILABLE" });
    }
    try {
      registry.resolveUseLease({ descriptor: existing.item06 });
    } catch (error) {
      mapAttachmentFailure(error);
    }
  };

  return Object.freeze({ attach, detach, inspect, resolveLease });
}
