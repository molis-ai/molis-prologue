import type { ExactRef } from "../../../kernel/identity.js";

import { classifyPluginSecretKindV1, type PluginSecretKindV1 } from "./secret-kind.js";

export type PluginSecretPluginSourceV1 = Readonly<{
  readonly kind: "plugin";
}>;

export type PluginSecretSkillSourceV1 = Readonly<{
  readonly skillRef: ExactRef<"skill">;
  readonly requirementId: string;
}>;

export type PluginSecretSourceV1 = PluginSecretPluginSourceV1 | PluginSecretSkillSourceV1;

export type PluginSecretRequirementV1 = Readonly<{
  readonly id: string;
  readonly source: PluginSecretSourceV1;
  readonly kind: PluginSecretKindV1;
  readonly injectionName: string;
  readonly required: boolean;
  readonly setupHintCode: string;
}>;

export type PluginSecretRequirementResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PluginSecretRequirementV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "PLUGIN_INVALID_MANIFEST" }>;

const ROOT_KEYS = Object.freeze([
  "id",
  "source",
  "kind",
  "injectionName",
  "required",
  "setupHintCode",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "value",
  "path",
  "callback",
  "execute",
  "grant",
  "fingerprint",
  "status",
  "secret",
  "binding",
  "credentialRef",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): PluginSecretRequirementResultV1 {
  return Object.freeze({ status: "error" as const, code: "PLUGIN_INVALID_MANIFEST" as const });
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

function isExactId(value: unknown): value is string {
  return isIdentityString(value) && ID_PATTERN.test(value);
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

function decodeSkillRef(input: unknown): ExactRef<"skill"> | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const kind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (kind !== "skill" || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: "skill" as const, id, revision });
}

function decodeSource(input: unknown): PluginSecretSourceV1 | undefined {
  const source = readClosedOwn(input, Object.freeze(["kind", "skillRef", "requirementId"]));
  if (!source) return undefined;
  if (source.size === 1 && source.has("kind")) {
    if (source.get("kind") !== "plugin") return undefined;
    return Object.freeze({ kind: "plugin" as const });
  }
  if (source.size === 2 && source.has("skillRef") && source.has("requirementId")) {
    const skillRef = decodeSkillRef(source.get("skillRef"));
    const requirementId = source.get("requirementId");
    if (!skillRef || !isIdentityString(requirementId)) return undefined;
    return Object.freeze({ skillRef, requirementId });
  }
  return undefined;
}

export function validatePluginSecretRequirementV1(
  input: unknown,
): PluginSecretRequirementResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 6) return invalid();
    const kindResult = classifyPluginSecretKindV1({ kind: root.get("kind") });
    if (kindResult.status === "error") return kindResult;
    const id = root.get("id");
    const injectionName = root.get("injectionName");
    const setupHintCode = root.get("setupHintCode");
    const required = root.get("required");
    if (
      !isIdentityString(id) ||
      !isIdentityString(injectionName) ||
      !isIdentityString(setupHintCode) ||
      typeof required !== "boolean"
    ) {
      return invalid();
    }
    const source = decodeSource(root.get("source"));
    if (!source) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        id,
        source,
        kind: kindResult.value.kind,
        injectionName,
        required,
        setupHintCode,
      }),
    });
  } catch {
    return invalid();
  }
}
