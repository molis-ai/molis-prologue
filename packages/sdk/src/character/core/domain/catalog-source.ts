import type { ExactRef } from "../../../kernel/identity.js";
import { validateCharacterListLimitV1 } from "./list-limit.js";

export type CharacterCatalogSourceErrorCodeV1 =
  | "CHARACTER_INPUT_INVALID"
  | "CHARACTER_CATALOG_ENTRY_INVALID"
  | "CHARACTER_CATALOG_UNAVAILABLE";

export type CharacterCatalogSourceEntryV1 = Readonly<{
  readonly ref: ExactRef<"character-catalog-entry">;
  readonly semanticVersion: string;
  readonly safeMetadata: Readonly<{
    readonly name: string;
    readonly role?: string;
    readonly description?: string;
  }>;
  readonly draft?: Readonly<{
    readonly name: string;
    readonly role?: string;
    readonly description?: string;
    readonly promptRef?: unknown;
    readonly developerInstructionsRef?: unknown;
    readonly skillRefs: readonly unknown[];
    readonly toolRefs: readonly unknown[];
    readonly mcpServerRefs: readonly unknown[];
    readonly memoryPolicyRef?: unknown;
  }>;
  readonly contentDigest: `sha256:${string}`;
  readonly provenance: string;
  readonly licenseId: string;
}>;

export type CharacterCatalogSourceOkV1 =
  | Readonly<{
      readonly status: "ok";
      readonly command: "list";
      readonly assembled: true;
      readonly items: readonly CharacterCatalogSourceEntryV1[];
    }>
  | Readonly<{
      readonly status: "ok";
      readonly command: "resolve";
      readonly assembled: true;
      readonly entry: CharacterCatalogSourceEntryV1;
    }>;

export type CharacterCatalogSourceResultV1 =
  | CharacterCatalogSourceOkV1
  | Readonly<{ readonly status: "error"; readonly code: CharacterCatalogSourceErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["catalog", "command", "list", "resolve"] as const);
const CATALOG_KEYS = Object.freeze(["assembled", "entries"] as const);
const LIST_KEYS = Object.freeze(["limit"] as const);
const RESOLVE_KEYS = Object.freeze(["ref"] as const);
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
  "expectedDigest",
  "idempotencyKey",
  "install",
  "runtimeOwner",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const TEXT_ENCODER = new TextEncoder();
const CATALOG_KIND = "character-catalog-entry";
const ENTRY_LIMIT = 200;
const BINDING_LIMIT = 128;

function invalid(): CharacterCatalogSourceResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHARACTER_INPUT_INVALID" as const });
}

function entryInvalid(): CharacterCatalogSourceResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "CHARACTER_CATALOG_ENTRY_INVALID" as const,
  });
}

function unavailable(): CharacterCatalogSourceResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "CHARACTER_CATALOG_UNAVAILABLE" as const,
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

function readDenseArray(value: unknown, maxLength: number): readonly unknown[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  if (value.length > maxLength) return undefined;
  try {
    const ownKeys = Reflect.ownKeys(value);
    const expectedKeys = Array.from({ length: value.length }, (_, index) => String(index));
    expectedKeys.push("length");
    if (
      ownKeys.length !== expectedKeys.length ||
      ownKeys.some((key) => !expectedKeys.includes(String(key)))
    ) {
      return undefined;
    }
    const items: unknown[] = [];
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      items.push(descriptor.value);
    }
    return items;
  } catch {
    return undefined;
  }
}

function readExactRef<K extends string>(
  input: unknown,
  expectedKind: K,
): ExactRef<K> | undefined {
  const values = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== expectedKind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: expectedKind, id, revision });
}

function refKey(ref: ExactRef<"character-catalog-entry">): string {
  return `${ref.id}\0${String(ref.revision)}`;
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

function freezeMetadata(
  metadata: ReadonlyMap<string, unknown>,
  name: string,
): CharacterCatalogSourceEntryV1["safeMetadata"] {
  const frozen: {
    name: string;
    role?: string;
    description?: string;
  } = { name };
  if (metadata.has("role")) frozen.role = metadata.get("role") as string;
  if (metadata.has("description")) frozen.description = metadata.get("description") as string;
  return Object.freeze(frozen);
}

function freezeDraft(
  draft: ReadonlyMap<string, unknown>,
  name: string,
  skillRefs: readonly unknown[],
  toolRefs: readonly unknown[],
  mcpServerRefs: readonly unknown[],
): NonNullable<CharacterCatalogSourceEntryV1["draft"]> {
  const frozen: {
    name: string;
    role?: string;
    description?: string;
    promptRef?: unknown;
    developerInstructionsRef?: unknown;
    skillRefs: readonly unknown[];
    toolRefs: readonly unknown[];
    mcpServerRefs: readonly unknown[];
    memoryPolicyRef?: unknown;
  } = {
    name,
    skillRefs: Object.freeze(skillRefs.slice()),
    toolRefs: Object.freeze(toolRefs.slice()),
    mcpServerRefs: Object.freeze(mcpServerRefs.slice()),
  };
  if (draft.has("role")) frozen.role = draft.get("role") as string;
  if (draft.has("description")) frozen.description = draft.get("description") as string;
  if (draft.has("promptRef")) frozen.promptRef = draft.get("promptRef");
  if (draft.has("developerInstructionsRef")) {
    frozen.developerInstructionsRef = draft.get("developerInstructionsRef");
  }
  if (draft.has("memoryPolicyRef")) frozen.memoryPolicyRef = draft.get("memoryPolicyRef");
  return Object.freeze(frozen);
}

function readEntry(input: unknown): CharacterCatalogSourceEntryV1 | undefined {
  const entry = readClosedOwn(input, ENTRY_KEYS);
  if (!entry) return undefined;
  if (
    !entry.has("ref") ||
    !entry.has("semanticVersion") ||
    !entry.has("safeMetadata") ||
    !entry.has("contentDigest") ||
    !entry.has("provenance") ||
    !entry.has("licenseId")
  ) {
    return undefined;
  }
  const ref = readExactRef(entry.get("ref"), CATALOG_KIND);
  if (!ref || ref.id === "latest") return undefined;
  const semanticVersion = entry.get("semanticVersion");
  if (!isBoundedText(semanticVersion, 1, 64) || semanticVersion === "latest") {
    return undefined;
  }
  const contentDigest = entry.get("contentDigest");
  if (!isDigest(contentDigest)) return undefined;
  const provenance = entry.get("provenance");
  const licenseId = entry.get("licenseId");
  if (!isBoundedText(provenance, 1, 1024) || !isBoundedText(licenseId, 1, 64)) {
    return undefined;
  }
  const metadata = readClosedOwn(entry.get("safeMetadata"), METADATA_KEYS);
  if (!metadata || !metadata.has("name")) return undefined;
  const metadataName = metadata.get("name");
  if (!isBoundedText(metadataName, 1, 256)) return undefined;
  if (metadata.has("role") && !isBoundedText(metadata.get("role"), 0, 1024)) {
    return undefined;
  }
  if (metadata.has("description") && !isBoundedText(metadata.get("description"), 0, 1024)) {
    return undefined;
  }
  const base = Object.freeze({
    ref,
    semanticVersion,
    safeMetadata: freezeMetadata(metadata, metadataName),
    contentDigest,
    provenance,
    licenseId,
  });
  if (!entry.has("draft")) return base;
  const draft = readClosedOwn(entry.get("draft"), DRAFT_KEYS);
  if (
    !draft ||
    !draft.has("name") ||
    !draft.has("skillRefs") ||
    !draft.has("toolRefs") ||
    !draft.has("mcpServerRefs")
  ) {
    return undefined;
  }
  const draftName = draft.get("name");
  if (!isBoundedText(draftName, 1, 256) || draftName !== metadataName) return undefined;
  if (!optionalTextEquals(metadata, draft, "role")) return undefined;
  if (!optionalTextEquals(metadata, draft, "description")) return undefined;
  const skillRefs = readDenseArray(draft.get("skillRefs"), BINDING_LIMIT);
  const toolRefs = readDenseArray(draft.get("toolRefs"), BINDING_LIMIT);
  const mcpServerRefs = readDenseArray(draft.get("mcpServerRefs"), BINDING_LIMIT);
  if (!skillRefs || !toolRefs || !mcpServerRefs) return undefined;
  return Object.freeze({
    ...base,
    draft: freezeDraft(draft, draftName, skillRefs, toolRefs, mcpServerRefs),
  });
}

function readAssembledEntries(
  raw: unknown,
): readonly CharacterCatalogSourceEntryV1[] | undefined {
  const rows = readDenseArray(raw, ENTRY_LIMIT);
  if (rows === undefined) return undefined;
  const entries: CharacterCatalogSourceEntryV1[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const entry = readEntry(row);
    if (!entry) return undefined;
    const key = refKey(entry.ref);
    if (seen.has(key)) return undefined;
    seen.add(key);
    entries.push(entry);
  }
  return Object.freeze(entries);
}

export function queryCharacterCatalogSourceV1(
  input: unknown,
): CharacterCatalogSourceResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || !root.has("catalog") || !root.has("command")) return invalid();
    const command = root.get("command");
    if (command !== "list" && command !== "resolve") return invalid();
    if (command === "list") {
      if (!root.has("list") || root.has("resolve")) return invalid();
    } else if (!root.has("resolve") || root.has("list")) {
      return invalid();
    }

    const catalog = readClosedOwn(root.get("catalog"), CATALOG_KEYS);
    if (!catalog || !catalog.has("assembled")) return invalid();
    const assembled = catalog.get("assembled");
    if (assembled !== true && assembled !== false) return invalid();
    if (assembled === false && catalog.has("entries")) return invalid();
    if (assembled === true && !catalog.has("entries")) return invalid();

    let entries: readonly CharacterCatalogSourceEntryV1[] = Object.freeze([]);
    if (assembled === true) {
      const decoded = readAssembledEntries(catalog.get("entries"));
      if (!decoded) return entryInvalid();
      entries = decoded;
    }

    if (command === "list") {
      const list = readClosedOwn(root.get("list"), LIST_KEYS);
      if (!list || list.size !== 1 || !list.has("limit")) return invalid();
      const limitResult = validateCharacterListLimitV1(Object.freeze({ limit: list.get("limit") }));
      if (limitResult.status !== "ok") return invalid();
      if (assembled === false) return unavailable();
      return Object.freeze({
        status: "ok" as const,
        command: "list" as const,
        assembled: true as const,
        items: Object.freeze(entries.slice(0, limitResult.value.limit)),
      });
    }

    const resolve = readClosedOwn(root.get("resolve"), RESOLVE_KEYS);
    if (!resolve || resolve.size !== 1 || !resolve.has("ref")) return invalid();
    const queryRef = readExactRef(resolve.get("ref"), CATALOG_KIND);
    if (!queryRef) return invalid();
    if (queryRef.id === "latest") return entryInvalid();
    if (assembled === false) return unavailable();
    const hit = entries.find((row) => refKey(row.ref) === refKey(queryRef));
    if (!hit) return unavailable();
    return Object.freeze({
      status: "ok" as const,
      command: "resolve" as const,
      assembled: true as const,
      entry: hit,
    });
  } catch {
    return invalid();
  }
}
