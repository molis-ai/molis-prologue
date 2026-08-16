export type MemoryArtifactRelationKindV1 = "evidence" | "source" | "derived-from" | "related";

export type MemoryArtifactRelationKindValueV1 = Readonly<{
  readonly relationKind: MemoryArtifactRelationKindV1;
}>;

export type MemoryArtifactRelationKindResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: MemoryArtifactRelationKindValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MEMORY_INVALID_INPUT" }>;

const KINDS = Object.freeze(["evidence", "source", "derived-from", "related"] as const);
const ROOT_KEYS = Object.freeze(["relationKind"] as const);
const FORBIDDEN = Object.freeze([
  "state",
  "artifactRef",
  "memoryRef",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "permissionSnapshotRef",
] as const);

function invalid(): MemoryArtifactRelationKindResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_INVALID_INPUT" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isKind(value: unknown): value is MemoryArtifactRelationKindV1 {
  return typeof value === "string" && (KINDS as readonly string[]).includes(value);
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

export function classifyMemoryArtifactRelationKindV1(
  input: unknown,
): MemoryArtifactRelationKindResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const relationKind = root.get("relationKind");
    if (!isKind(relationKind)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ relationKind }),
    });
  } catch {
    return invalid();
  }
}
