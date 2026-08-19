import { canonicalExactRefBytes } from "../../kernel/admin/exact-ref.js";
import type { ExactRef } from "../../kernel/identity.js";
import { createUsageDomainError } from "./usage.js";

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "candidateRefs",
  "terminalUsageReceiptRefs",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const MAX_REFS = 64;

function invalid(): never {
  throw createUsageDomainError();
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedObject(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key)) return invalid();
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return invalid();
      }
      values.set(key, descriptor.value);
    }
    for (const key of required) {
      if (!values.has(key)) return invalid();
    }
    return values;
  } catch {
    return invalid();
  }
}

function copyUsageReceiptRef(input: unknown): ExactRef<"usage-receipt"> {
  const values = readClosedObject(input, REF_KEYS);
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== "usage-receipt" || typeof id !== "string") return invalid();
  if (typeof revision !== "number" || Object.is(revision, -0) || revision !== 1) {
    return invalid();
  }
  const ref = Object.freeze({
    kind: "usage-receipt" as const,
    id,
    revision: 1 as const,
  });
  try {
    canonicalExactRefBytes(ref, "usage-receipt");
  } catch {
    return invalid();
  }
  return ref;
}

function copyUsageReceiptRefs(input: unknown): readonly ExactRef<"usage-receipt">[] {
  if (!Array.isArray(input)) return invalid();
  try {
    if (Object.getPrototypeOf(input) !== Array.prototype) return invalid();
    const lengthDescriptor = Reflect.getOwnPropertyDescriptor(input, "length");
    if (
      lengthDescriptor === undefined ||
      !isDataDescriptor(lengthDescriptor)
    ) {
      return invalid();
    }
    const length = lengthDescriptor.value;
    if (
      typeof length !== "number" ||
      !Number.isInteger(length) ||
      Object.is(length, -0) ||
      length < 0 ||
      length > MAX_REFS
    ) {
      return invalid();
    }
    const keys = Reflect.ownKeys(input);
    if (keys.length !== length + 1) return invalid();
    const items: ExactRef<"usage-receipt">[] = [];
    for (const key of keys) {
      if (key === "length") continue;
      if (typeof key !== "string") return invalid();
      const index = Number(key);
      if (!Number.isInteger(index) || String(index) !== key || index < 0 || index >= length) {
        return invalid();
      }
      const descriptor = Reflect.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return invalid();
      }
      items[index] = copyUsageReceiptRef(descriptor.value);
    }
    if (items.length !== length) return invalid();
    for (let index = 0; index < length; index += 1) {
      if (items[index] === undefined) return invalid();
    }
    return items;
  } catch {
    return invalid();
  }
}

function tupleKey(ref: ExactRef<"usage-receipt">): string {
  return `${ref.kind}\0${ref.id}\0${String(ref.revision)}`;
}

export function selectBudgetVisibleUsageReceiptsV1(
  input: unknown,
): readonly ExactRef<"usage-receipt">[] {
  const root = readClosedObject(input, ROOT_KEYS);
  if (root.get("schemaVersion") !== 1) return invalid();
  const candidateRefs = copyUsageReceiptRefs(root.get("candidateRefs"));
  const terminalUsageReceiptRefs = copyUsageReceiptRefs(root.get("terminalUsageReceiptRefs"));
  const terminal = new Set<string>();
  for (const ref of terminalUsageReceiptRefs) {
    terminal.add(tupleKey(ref));
  }
  const seen = new Set<string>();
  const visible: ExactRef<"usage-receipt">[] = [];
  for (const ref of candidateRefs) {
    const key = tupleKey(ref);
    if (seen.has(key)) continue;
    seen.add(key);
    if (terminal.has(key)) visible.push(ref);
  }
  for (const ref of visible) {
    Object.freeze(ref);
  }
  return Object.freeze(visible);
}
