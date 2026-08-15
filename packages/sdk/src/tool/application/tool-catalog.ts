import type {
  ToolAdminPort,
  ToolCapabilityKind,
  ToolCatalogFilterV1,
  ToolCatalogPage,
  ToolCatalogQuery,
  ToolSnapshot,
} from "../ports/tool-admin.js";
import type { EffectClass } from "../domain/tool-manifest.js";
import type { ToolAttachmentService } from "./tool-attachment-service.js";
import {
  createToolRegistryError,
  mapToolRegistryFailure,
} from "./tool-registry.js";

export interface ToolCatalog {
  list(input: ToolCatalogQuery): Promise<ToolCatalogPage>;
}

const DEPS_KEYS = Object.freeze(["admin", "attachments"] as const);
const QUERY_REQUIRED = Object.freeze(["limit"] as const);
const QUERY_OPTIONAL = Object.freeze([
  "effectClasses",
  "requiredCapabilityKinds",
  "afterCursor",
] as const);
const EFFECT_CLASSES = Object.freeze([
  "safe_read",
  "mutating_local",
  "mutating_external",
  "user_visible_effect",
  "unknown",
] as const satisfies readonly EffectClass[]);
const CAPABILITY_KINDS = Object.freeze([
  "path",
  "process",
  "network",
  "tool",
] as const satisfies readonly ToolCapabilityKind[]);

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

function readClosedArray(value: unknown): readonly unknown[] | undefined {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return undefined;
    const lengthDescriptor = Reflect.getOwnPropertyDescriptor(value, "length");
    if (
      lengthDescriptor === undefined ||
      !("value" in lengthDescriptor) ||
      typeof lengthDescriptor.value !== "number" ||
      !Number.isSafeInteger(lengthDescriptor.value) ||
      lengthDescriptor.value < 0
    ) {
      return undefined;
    }
    const length = lengthDescriptor.value;
    const items: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Reflect.getOwnPropertyDescriptor(value, String(index));
      if (descriptor === undefined || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      items.push(descriptor.value);
    }
    return items;
  } catch {
    return undefined;
  }
}

function decodeUniqueSorted<T extends string>(
  value: unknown,
  allowed: readonly T[],
  maximum: number,
): readonly T[] {
  const items = readClosedArray(value);
  if (items === undefined || items.length > maximum) return inputInvalid();
  const decoded: T[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (typeof item !== "string" || !(allowed as readonly string[]).includes(item)) {
      return inputInvalid();
    }
    if (seen.has(item)) return inputInvalid();
    seen.add(item);
    decoded.push(item as T);
  }
  decoded.sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
  return Object.freeze(decoded);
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
    typeof (admin as ToolAdminPort).list !== "function" ||
    typeof attachments !== "object" ||
    attachments === null ||
    typeof (attachments as ToolAttachmentService).inspect !== "function"
  ) {
    return inputInvalid();
  }
  return Object.freeze({
    admin: admin as ToolAdminPort,
    attachments: attachments as ToolAttachmentService,
  });
}

function buildFilter(values: ReadonlyMap<string, unknown>): ToolCatalogFilterV1 {
  const filter: {
    schemaVersion: 1;
    effectClasses?: readonly EffectClass[];
    requiredCapabilityKinds?: readonly ToolCapabilityKind[];
  } = { schemaVersion: 1 };
  if (values.has("effectClasses")) {
    const effectClasses = decodeUniqueSorted(values.get("effectClasses"), EFFECT_CLASSES, 5);
    if (effectClasses.length > 0) filter.effectClasses = effectClasses;
  }
  if (values.has("requiredCapabilityKinds")) {
    const requiredCapabilityKinds = decodeUniqueSorted(
      values.get("requiredCapabilityKinds"),
      CAPABILITY_KINDS,
      4,
    );
    if (requiredCapabilityKinds.length > 0) {
      filter.requiredCapabilityKinds = requiredCapabilityKinds;
    }
  }
  return Object.freeze(filter);
}

export function createToolCatalog(input: Readonly<{
  admin: ToolAdminPort;
  attachments: ToolAttachmentService;
}>): ToolCatalog {
  const deps = readDeps(input);

  const list = async (raw: ToolCatalogQuery): Promise<ToolCatalogPage> => {
    try {
      const values = readClosedOptional(raw, QUERY_REQUIRED, QUERY_OPTIONAL);
      const limit = values.get("limit");
      if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 500) {
        return inputInvalid();
      }
      const filter = buildFilter(values);
      if (values.has("afterCursor") && typeof values.get("afterCursor") !== "string") {
        return inputInvalid();
      }
      const afterCursor = values.get("afterCursor");
      const page = typeof afterCursor === "string"
        ? await deps.admin.list({ filter, limit, cursor: afterCursor })
        : await deps.admin.list({ filter, limit });
      const items: ToolSnapshot[] = [];
      let snapshotRevision = 0;
      for (const summary of page.items) {
        const ref = Object.freeze({
          kind: summary.ref.kind,
          id: summary.ref.id,
          revision: summary.ref.revision,
        });
        if (ref.revision > snapshotRevision) snapshotRevision = ref.revision;
        items.push(Object.freeze({
          ref,
          manifest: summary.manifest,
          attachmentState: deps.attachments.inspect(ref, summary.manifest),
          revision: ref.revision,
        }));
      }
      const output: {
        items: readonly ToolSnapshot[];
        snapshotRevision: number;
        nextCursor?: string;
      } = {
        items: Object.freeze(items),
        snapshotRevision,
      };
      const nextCursorDescriptor = Object.getOwnPropertyDescriptor(page, "nextCursor");
      if (
        nextCursorDescriptor !== undefined &&
        "value" in nextCursorDescriptor &&
        typeof nextCursorDescriptor.value === "string"
      ) {
        output.nextCursor = nextCursorDescriptor.value;
      }
      return Object.freeze(output);
    } catch (error) {
      return mapToolRegistryFailure(error);
    }
  };

  return Object.freeze({ list });
}

export type { ToolCatalogPage, ToolCatalogQuery, ToolSnapshot };
