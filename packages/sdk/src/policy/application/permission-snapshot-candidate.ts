import {
  compilePermissionSnapshotPersistIntentV1,
  readPermissionSnapshotExactRefV1,
  type PermissionSnapshotContentResultV1,
  type PermissionSnapshotV1,
  type PublishedPermissionSnapshotV1,
} from "../domain/permission-snapshot-content.js";

export type PermissionSnapshotCandidatePersistValueV1 = Readonly<{
  readonly publication: PublishedPermissionSnapshotV1;
  readonly storeReceipt: object;
}>;

export type PermissionSnapshotCandidatePersistResultV1 =
  PermissionSnapshotContentResultV1<PermissionSnapshotCandidatePersistValueV1>;

export type PermissionSnapshotCandidateGetResultV1 =
  PermissionSnapshotContentResultV1<PermissionSnapshotV1>;

export type PermissionSnapshotCandidateStoreV1 = Readonly<{
  readonly persist: (raw: unknown) => Promise<PermissionSnapshotCandidatePersistResultV1>;
  readonly get: (raw: unknown) => Promise<PermissionSnapshotCandidateGetResultV1>;
}>;

export type BindPermissionSnapshotCandidateStoreResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: PermissionSnapshotCandidateStoreV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "RUNTIME_OPTIONS_INVALID";
    }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "port"] as const);
const GET_KEYS = Object.freeze(["schemaVersion", "ref", "codec"] as const);

function bindFail(): BindPermissionSnapshotCandidateStoreResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RUNTIME_OPTIONS_INVALID" as const,
  });
}

function invalid<T>(): PermissionSnapshotContentResultV1<T> {
  return Object.freeze({
    status: "error" as const,
    code: "SNAPSHOT_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(
  input: unknown,
  allow: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key)) {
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
    for (const key of allow) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function asObject(value: unknown): object | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  return value;
}

function ownData(input: object, key: string): unknown {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (
      descriptor === undefined ||
      !isDataDescriptor(descriptor) ||
      descriptor.enumerable !== true
    ) {
      return undefined;
    }
    return descriptor.value;
  } catch {
    return undefined;
  }
}

function capturePort(value: unknown): Readonly<{
  readonly publish: (...args: readonly unknown[]) => unknown;
  readonly get: (...args: readonly unknown[]) => unknown;
}> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
    const publishDescriptor = Object.getOwnPropertyDescriptor(value, "publish");
    const getDescriptor = Object.getOwnPropertyDescriptor(value, "get");
    if (
      publishDescriptor === undefined ||
      getDescriptor === undefined ||
      !isDataDescriptor(publishDescriptor) ||
      !isDataDescriptor(getDescriptor) ||
      publishDescriptor.enumerable !== true ||
      getDescriptor.enumerable !== true ||
      typeof publishDescriptor.value !== "function" ||
      typeof getDescriptor.value !== "function"
    ) {
      return undefined;
    }
    return Object.freeze({
      publish: Function.prototype.bind.call(publishDescriptor.value, value),
      get: Function.prototype.bind.call(getDescriptor.value, value),
    });
  } catch {
    return undefined;
  }
}

export function bindPermissionSnapshotCandidateStoreV1(
  input: unknown,
): BindPermissionSnapshotCandidateStoreResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return bindFail();
    if (root.get("schemaVersion") !== 1) return bindFail();
    const captured = capturePort(root.get("port"));
    if (!captured) return bindFail();
    const persist = async (
      raw: unknown,
    ): Promise<PermissionSnapshotCandidatePersistResultV1> => {
      try {
        const compiled = compilePermissionSnapshotPersistIntentV1(raw);
        if (compiled.status !== "ok") return compiled;
        const published = await captured.publish(Object.freeze({
          snapshotCommit: compiled.value.snapshotCommit,
          ruleSetBindings: compiled.value.ruleSetBindings,
        }));
        const wrapper = asObject(published);
        if (!wrapper) return invalid();
        const storeReceipt = asObject(ownData(wrapper, "storeReceipt"));
        if (!storeReceipt) return invalid();
        return Object.freeze({
          status: "ok" as const,
          value: Object.freeze({
            publication: compiled.value.publication,
            storeReceipt,
          }),
        });
      } catch {
        return invalid();
      }
    };
    const get = async (
      raw: unknown,
    ): Promise<PermissionSnapshotCandidateGetResultV1> => {
      try {
        const closed = readClosed(raw, GET_KEYS);
        if (!closed || closed.get("schemaVersion") !== 1) return invalid();
        const record = await captured.get(Object.freeze({
          snapshotRef: closed.get("ref"),
          codec: closed.get("codec"),
        }));
        const wrapper = asObject(record);
        if (!wrapper) return invalid();
        return readPermissionSnapshotExactRefV1(Object.freeze({
          schemaVersion: 1,
          ref: closed.get("ref"),
          snapshot: ownData(wrapper, "snapshot"),
        }));
      } catch {
        return invalid();
      }
    };
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ persist, get }),
    });
  } catch {
    return bindFail();
  }
}
