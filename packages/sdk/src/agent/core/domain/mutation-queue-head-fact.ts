import type { ExactRef } from "../../../kernel/identity.js";

export type FileMutationQueueHeadFactV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly queueVersion: "file-mutation-queue-v1";
  readonly ref: ExactRef<"file-mutation-queue-item">;
  readonly status: "queued";
}>;

export type FileMutationQueueHeadFactResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: FileMutationQueueHeadFactV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "QUEUE_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "queueVersion", "ref", "status"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "rootRef",
  "pathIdentityFingerprint",
  "operationRef",
  "expectedTargetFingerprint",
  "queuePosition",
  "proposalRef",
  "started",
  "claim",
  "durable",
  "path",
  "lease",
  "execute",
  "touch",
  "text",
  "bytes",
] as const);
const EMPTY_FORBIDDEN = Object.freeze([]) as readonly string[];
const QUEUE_VERSION = "file-mutation-queue-v1" as const;
const QUEUE_ITEM_KIND = "file-mutation-queue-item" as const;
const QUEUE_ITEM_ID_PREFIX = "qitem:";
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): FileMutationQueueHeadFactResultV1 {
  return Object.freeze({ status: "error" as const, code: "QUEUE_INPUT_INVALID" as const });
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

function readExactRef(input: unknown): ExactRef<"file-mutation-queue-item"> | undefined {
  const ref = readClosedOwn(input, REF_KEYS, EMPTY_FORBIDDEN);
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (refKind !== QUEUE_ITEM_KIND || !isExactId(id) || !id.startsWith(QUEUE_ITEM_ID_PREFIX)) {
    return undefined;
  }
  if (!Object.is(revision, 1)) return undefined;
  return Object.freeze({ kind: QUEUE_ITEM_KIND, id, revision: 1 as const });
}

export function validateFileMutationQueueHeadFactV1(
  input: unknown,
): FileMutationQueueHeadFactResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== ROOT_KEYS.length) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    if (!Object.is(root.get("schemaVersion"), 1)) return invalid();
    if (root.get("queueVersion") !== QUEUE_VERSION) return invalid();
    const ref = readExactRef(root.get("ref"));
    if (!ref) return invalid();
    if (root.get("status") !== "queued") return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        queueVersion: QUEUE_VERSION,
        ref,
        status: "queued" as const,
      }),
    });
  } catch {
    return invalid();
  }
}
