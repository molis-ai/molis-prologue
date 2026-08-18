export type SessionDirectoryP0FilterValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly unsupported: false;
}>;

export type SessionDirectoryP0FilterResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryP0FilterValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "SESSION_FILTER_UNSUPPORTED" | "SESSION_INVALID";
    }>;

const UNSUPPORTED_KEYS = Object.freeze(["tagsAny", "favorite"] as const);

function fail(
  code: "SESSION_FILTER_UNSUPPORTED" | "SESSION_INVALID",
): SessionDirectoryP0FilterResultV1 {
  return Object.freeze({
    status: "error" as const,
    code,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

export function classifySessionDirectoryP0FilterV1(
  input: unknown,
): SessionDirectoryP0FilterResultV1 {
  try {
    if (typeof input !== "object" || input === null || Array.isArray(input)) {
      return fail("SESSION_INVALID");
    }
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return fail("SESSION_INVALID");
    }
    let unsupported = false;
    for (const key of Reflect.ownKeys(input)) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor)
      ) {
        return fail("SESSION_INVALID");
      }
      if (typeof key !== "string") continue;
      if (descriptor.enumerable !== true) continue;
      if ((UNSUPPORTED_KEYS as readonly string[]).includes(key)) {
        unsupported = true;
      }
    }
    if (unsupported) return fail("SESSION_FILTER_UNSUPPORTED");
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        unsupported: false as const,
      }),
    });
  } catch {
    return fail("SESSION_INVALID");
  }
}
