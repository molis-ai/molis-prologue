export type ArtifactPublicationV1 = "draft" | "published" | "archived";

export type ArtifactPublicationValueV1 = Readonly<{
  readonly publication: ArtifactPublicationV1;
}>;

export type ArtifactPublicationResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ArtifactPublicationValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "ARTIFACT_SCHEMA_INVALID" }>;

const PUBLICATIONS = Object.freeze(["draft", "published", "archived"] as const);
const ROOT_KEYS = Object.freeze(["publication"] as const);
const FORBIDDEN = Object.freeze([
  "fields",
  "relations",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "typeRef",
] as const);

function invalid(): ArtifactPublicationResultV1 {
  return Object.freeze({ status: "error" as const, code: "ARTIFACT_SCHEMA_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isPublication(value: unknown): value is ArtifactPublicationV1 {
  return typeof value === "string" && (PUBLICATIONS as readonly string[]).includes(value);
}

function readClosed(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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

export function classifyArtifactPublicationV1(input: unknown): ArtifactPublicationResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const publication = root.get("publication");
    if (!isPublication(publication)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ publication }),
    });
  } catch {
    return invalid();
  }
}
