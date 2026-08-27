import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import {
  intersectAndPrepareCharacterWriteV1,
  type CharacterPersistIntentV1,
} from "./owner-cas.js";

export type CharacterCatalogInstallErrorCodeV1 =
  | "CHARACTER_INPUT_INVALID"
  | "CHARACTER_CATALOG_ENTRY_INVALID"
  | "CHARACTER_CATALOG_ENTRY_STALE"
  | "IDEMPOTENCY_CONFLICT";

export type CharacterCatalogInstallAcceptedV1 = Readonly<{
  readonly status: "accepted";
  readonly owner: OwnerScope;
  readonly state: "active";
  readonly revision: number;
  readonly inputFingerprint: `sha256:${string}`;
  readonly persistIntent: CharacterPersistIntentV1;
  readonly catalogEntryRef: ExactRef<"character-catalog-entry">;
  readonly contentDigest: `sha256:${string}`;
}>;

export type CharacterCatalogInstallResultV1 =
  | CharacterCatalogInstallAcceptedV1
  | Readonly<{ readonly status: "error"; readonly code: CharacterCatalogInstallErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["runtimeOwner", "command", "install", "catalogEntry"] as const);
const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);
const INSTALL_KEYS = Object.freeze([
  "catalogEntryRef",
  "expectedDigest",
  "idempotencyKey",
] as const);
const ENTRY_KEYS = Object.freeze([
  "ref",
  "semanticVersion",
  "safeMetadata",
  "draft",
  "contentDigest",
  "provenance",
  "licenseId",
] as const);
const METADATA_KEYS = Object.freeze(["name", "role", "description"] as const);
const DRAFT_KEYS = Object.freeze([
  "name",
  "role",
  "description",
  "promptRef",
  "developerInstructionsRef",
  "skillRefs",
  "toolRefs",
  "mcpServerRefs",
  "memoryPolicyRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "cursor",
  "permissionSnapshot",
  "createdAt",
  "updatedAt",
  "queryFingerprint",
  "owner",
  "appId",
  "subjectId",
  "ownerFingerprint",
  "latest",
  "current",
  "modelBinding",
  "modelReasoningEffort",
  "sandboxMode",
  "permissionProfileRef",
  "callback",
  "credential",
  "grant",
  "autoEnable",
  "uiCopy",
  "productCopy",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const TEXT_ENCODER = new TextEncoder();
const CATALOG_KIND = "character-catalog-entry";

function invalid(): CharacterCatalogInstallResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHARACTER_INPUT_INVALID" as const });
}

function entryInvalid(): CharacterCatalogInstallResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "CHARACTER_CATALOG_ENTRY_INVALID" as const,
  });
}

function entryStale(): CharacterCatalogInstallResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "CHARACTER_CATALOG_ENTRY_STALE" as const,
  });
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

function isOwnerPart(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= 256
  );
}

function isBoundedText(
  value: unknown,
  minimum: number,
  maximum: number,
): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= minimum &&
    utf8Length(value) <= maximum
  );
}

function isExactId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= 256 &&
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

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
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

function readOwner(input: unknown): OwnerScope | undefined {
  const values = readClosedOwn(input, OWNER_KEYS, Object.freeze([]));
  if (!values || values.size !== 2) return undefined;
  const appId = values.get("appId");
  const ownerSubjectId = values.get("ownerSubjectId");
  if (!isOwnerPart(appId) || !isOwnerPart(ownerSubjectId)) return undefined;
  return Object.freeze({ appId, ownerSubjectId });
}

function readExactRef<K extends string>(input: unknown, expectedKind: K): ExactRef<K> | undefined {
  const values = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== expectedKind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: expectedKind, id, revision });
}

function sameRef(
  left: ExactRef<"character-catalog-entry">,
  right: ExactRef<"character-catalog-entry">,
): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function optionalTextEquals(
  left: ReadonlyMap<string, unknown>,
  right: ReadonlyMap<string, unknown>,
  key: "role" | "description",
): boolean {
  const leftHas = left.has(key);
  const rightHas = right.has(key);
  if (leftHas !== rightHas) return false;
  if (!leftHas) return true;
  return left.get(key) === right.get(key);
}

export function intersectAndPrepareCharacterCatalogInstallV1(
  input: unknown,
): CharacterCatalogInstallResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || !root.has("runtimeOwner") || !root.has("command")) return invalid();
    if (!root.has("install") || !root.has("catalogEntry")) return invalid();
    const runtimeOwner = readOwner(root.get("runtimeOwner"));
    if (!runtimeOwner) return invalid();
    if (root.get("command") !== "install") return invalid();

    const install = readClosedOwn(root.get("install"), INSTALL_KEYS);
    if (!install || install.size !== 3) return entryInvalid();
    const catalogEntryRef = readExactRef(install.get("catalogEntryRef"), CATALOG_KIND);
    const expectedDigest = install.get("expectedDigest");
    const idempotencyKey = install.get("idempotencyKey");
    if (!isOwnerPart(idempotencyKey)) return invalid();
    if (!catalogEntryRef) return entryInvalid();
    if (catalogEntryRef.id === "latest") return entryInvalid();
    if (!isDigest(expectedDigest)) return entryInvalid();

    const entry = readClosedOwn(root.get("catalogEntry"), ENTRY_KEYS);
    if (!entry) return entryInvalid();
    if (
      !entry.has("ref") ||
      !entry.has("semanticVersion") ||
      !entry.has("safeMetadata") ||
      !entry.has("contentDigest") ||
      !entry.has("provenance") ||
      !entry.has("licenseId")
    ) {
      return entryInvalid();
    }
    if (!entry.has("draft")) return entryInvalid();

    const entryRef = readExactRef(entry.get("ref"), CATALOG_KIND);
    if (!entryRef || !sameRef(entryRef, catalogEntryRef)) return entryInvalid();
    if (entryRef.id === "latest") return entryInvalid();

    const semanticVersion = entry.get("semanticVersion");
    if (!isBoundedText(semanticVersion, 1, 64) || semanticVersion === "latest") {
      return entryInvalid();
    }
    const contentDigest = entry.get("contentDigest");
    if (!isDigest(contentDigest)) return entryInvalid();
    if (contentDigest !== expectedDigest) return entryStale();

    const provenance = entry.get("provenance");
    const licenseId = entry.get("licenseId");
    if (!isBoundedText(provenance, 1, 1024) || !isBoundedText(licenseId, 1, 64)) {
      return entryInvalid();
    }

    const metadata = readClosedOwn(entry.get("safeMetadata"), METADATA_KEYS);
    if (!metadata || !metadata.has("name")) return entryInvalid();
    const metadataName = metadata.get("name");
    if (!isOwnerPart(metadataName)) return entryInvalid();
    if (metadata.has("role") && !isBoundedText(metadata.get("role"), 0, 1024)) {
      return entryInvalid();
    }
    if (metadata.has("description") && !isBoundedText(metadata.get("description"), 0, 1024)) {
      return entryInvalid();
    }

    const draft = readClosedOwn(entry.get("draft"), DRAFT_KEYS);
    if (
      !draft ||
      !draft.has("name") ||
      !draft.has("skillRefs") ||
      !draft.has("toolRefs") ||
      !draft.has("mcpServerRefs")
    ) {
      return entryInvalid();
    }
    const draftName = draft.get("name");
    if (!isOwnerPart(draftName) || draftName !== metadataName) return entryInvalid();
    if (!optionalTextEquals(metadata, draft, "role")) return entryInvalid();
    if (!optionalTextEquals(metadata, draft, "description")) return entryInvalid();

    const create: Record<string, unknown> = { idempotencyKey };
    for (const key of DRAFT_KEYS) {
      if (draft.has(key)) create[key] = draft.get(key);
    }
    const ownerResult = intersectAndPrepareCharacterWriteV1(Object.freeze({
      runtimeOwner,
      command: "create",
      create: Object.freeze(create),
    }));
    if (ownerResult.status !== "accepted") {
      if (ownerResult.code === "CHARACTER_STALE_REVISION") return invalid();
      return Object.freeze({ status: "error" as const, code: ownerResult.code });
    }
    if (ownerResult.persistIntent.command !== "create" || ownerResult.revision !== 1) {
      return invalid();
    }
    return Object.freeze({
      status: "accepted" as const,
      owner: ownerResult.owner,
      state: "active" as const,
      revision: 1,
      inputFingerprint: ownerResult.inputFingerprint,
      persistIntent: ownerResult.persistIntent,
      catalogEntryRef,
      contentDigest,
    });
  } catch {
    return invalid();
  }
}
