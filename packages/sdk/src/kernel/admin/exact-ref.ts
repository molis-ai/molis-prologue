import type { ExactRef } from "../identity.js";
import { createAdminError } from "./errors.js";

type ExactRefValues = Readonly<{
  readonly kind: unknown;
  readonly id: unknown;
  readonly revision: unknown;
}>;

const KIND_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);

function hasUtf8Length(value: string, minimum: number, maximum: number): boolean {
  const length = new TextEncoder().encode(value).byteLength;
  return length >= minimum && length <= maximum;
}

function isExactKind(value: unknown): value is string {
  return typeof value === "string" && hasUtf8Length(value, 1, 64) && KIND_PATTERN.test(value);
}

function isExactId(value: unknown): value is string {
  return typeof value === "string" && hasUtf8Length(value, 1, 256) && ID_PATTERN.test(value);
}

function isExactRevision(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 2_147_483_647;
}

function readExactRefValues(input: unknown): ExactRefValues | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }

  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const keys = Reflect.ownKeys(input);
    if (keys.length !== REF_KEYS.length) {
      return undefined;
    }
    for (const key of keys) {
      if (
        typeof key !== "string" ||
        (key !== "kind" && key !== "id" && key !== "revision")
      ) {
        return undefined;
      }
    }

    const kind = Object.getOwnPropertyDescriptor(input, "kind");
    const id = Object.getOwnPropertyDescriptor(input, "id");
    const revision = Object.getOwnPropertyDescriptor(input, "revision");
    if (
      !kind || !("value" in kind) || kind.enumerable !== true ||
      !id || !("value" in id) || id.enumerable !== true ||
      !revision || !("value" in revision) || revision.enumerable !== true
    ) {
      return undefined;
    }
    return Object.freeze({ kind: kind.value, id: id.value, revision: revision.value });
  } catch {
    return undefined;
  }
}

function rejectInput(): never {
  throw createAdminError({ code: "ADMIN_INPUT_INVALID" });
}

export function validateExactRef<K extends string>(input: unknown, expectedKind: K): ExactRef<K> {
  if (!isExactKind(expectedKind)) {
    return rejectInput();
  }

  const values = readExactRefValues(input);
  if (
    !values ||
    values.kind !== expectedKind ||
    !isExactId(values.id) ||
    !isExactRevision(values.revision)
  ) {
    return rejectInput();
  }

  return Object.freeze({ kind: expectedKind, id: values.id, revision: values.revision });
}

export function canonicalExactRefBytes<K extends string>(ref: ExactRef<K>, expectedKind: K): Uint8Array {
  const validated = validateExactRef(ref, expectedKind);
  const preimage = "prologue-exact-ref-v1\0" +
    `{"kind":${JSON.stringify(validated.kind)},"id":${JSON.stringify(validated.id)},"revision":${validated.revision}}`;
  return new TextEncoder().encode(preimage);
}
