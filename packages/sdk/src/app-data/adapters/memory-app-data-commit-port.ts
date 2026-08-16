import { createRuntimeHostError } from "../../host/errors.js";
import type { AppDataBatchServiceV1 } from "../application/app-data-batch-service.js";
import type { AppDataCompatibilityServiceV1 } from "../application/app-data-compatibility-service.js";
import type { AppDataRecordServiceV1 } from "../application/app-data-service.js";
import {
  applicationResultFromDomain,
  createAppDataApplicationError,
  errorApplication,
  type AppDataApplicationResult,
} from "../application/errors.js";
import {
  extraIssuePath,
  inspectPlainObject,
  ownStringKeys,
  wrapDomain,
} from "../domain/errors.js";
import type { AppDataCommitPortV1, AppDataRecordCommitInputV1 } from "../ports/app-data-commit-port.js";

export interface AppDataMemoryCommitPortDepsV1 {
  readonly records: Pick<AppDataRecordServiceV1, "create" | "update" | "delete">;
  readonly batches: Pick<AppDataBatchServiceV1, "commit">;
  readonly compatibility: Pick<AppDataCompatibilityServiceV1, "scan" | "isolate">;
}

const FAIL = "APP_DATA_RECORD_INVALID" as const;
const REQUIRED = ["records", "batches", "compatibility"] as const;
const CREATE_KEYS = ["kind", "collectionRef", "recordId", "metadata", "idempotencyKey"] as const;
const UPDATE_KEYS = ["kind", "recordRef", "expectedRevision", "metadata", "idempotencyKey"] as const;
const DELETE_KEYS = ["kind", "recordRef", "expectedRevision", "idempotencyKey"] as const;

function rejectOptions(): never {
  throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
}

function readClosedDeps(input: unknown): AppDataMemoryCommitPortDepsV1 {
  if (typeof input !== "object" || input === null) return rejectOptions();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return rejectOptions();
    const ownKeys = Reflect.ownKeys(input);
    for (const key of ownKeys) {
      if (typeof key !== "string") return rejectOptions();
      if (!(REQUIRED as readonly string[]).includes(key)) return rejectOptions();
    }
    for (const required of REQUIRED) {
      if (!ownKeys.includes(required)) return rejectOptions();
    }
    const record = input as Record<string, unknown>;
    const records = record.records;
    const batches = record.batches;
    const compatibility = record.compatibility;
    if (
      typeof records !== "object" || records === null
      || typeof (records as { create?: unknown }).create !== "function"
      || typeof (records as { update?: unknown }).update !== "function"
      || typeof (records as { delete?: unknown }).delete !== "function"
      || typeof batches !== "object" || batches === null
      || typeof (batches as { commit?: unknown }).commit !== "function"
      || typeof compatibility !== "object" || compatibility === null
      || typeof (compatibility as { scan?: unknown }).scan !== "function"
      || typeof (compatibility as { isolate?: unknown }).isolate !== "function"
    ) {
      return rejectOptions();
    }
    return Object.freeze({
      records: records as AppDataMemoryCommitPortDepsV1["records"],
      batches: batches as AppDataMemoryCommitPortDepsV1["batches"],
      compatibility: compatibility as AppDataMemoryCommitPortDepsV1["compatibility"],
    });
  } catch (error) {
    if (error && typeof error === "object" && Reflect.get(error, "code") === "RUNTIME_OPTIONS_INVALID") {
      throw error;
    }
    return rejectOptions();
  }
}

function failInvalid(path: string): AppDataApplicationResult<never> {
  return errorApplication(createAppDataApplicationError(FAIL, {
    issueCode: "FIELD_INVALID",
    issuePath: path,
  }));
}

function parseCommitRecord(
  input: unknown,
): AppDataApplicationResult<AppDataRecordCommitInputV1> {
  const parsed = applicationResultFromDomain(wrapDomain(FAIL, () => {
    const objectValue = inspectPlainObject(input, FAIL, "");
    const keys = ownStringKeys(objectValue, FAIL);
    if (!keys.includes("kind")) {
      return { extra: "/kind" as const };
    }
    const kind = Reflect.get(objectValue, "kind");
    const allowed = kind === "create"
      ? CREATE_KEYS
      : kind === "update"
        ? UPDATE_KEYS
        : kind === "delete"
          ? DELETE_KEYS
          : undefined;
    if (allowed === undefined) {
      return { extra: "/kind" as const };
    }
    const extras = keys.filter((key) => !allowed.includes(key)).sort();
    if (extras[0] !== undefined) {
      return { extra: extraIssuePath("") };
    }
    for (const requiredKey of allowed) {
      if (!keys.includes(requiredKey)) {
        return { extra: `/${requiredKey}` as const };
      }
    }
    return { value: objectValue as AppDataRecordCommitInputV1 };
  }));
  if (parsed.status === "error") return errorApplication(parsed.error);
  if ("extra" in parsed.value) return failInvalid(parsed.value.extra);
  return { status: "ok", value: parsed.value.value };
}

export function createMemoryAppDataCommitPort(
  input: AppDataMemoryCommitPortDepsV1,
): AppDataCommitPortV1 {
  const deps = readClosedDeps(input);

  const commitRecord: AppDataCommitPortV1["commitRecord"] = async (raw) => {
    const command = parseCommitRecord(raw);
    if (command.status === "error") return errorApplication(command.error);
    if (command.value.kind === "create") {
      const { kind: _kind, ...rest } = command.value;
      return deps.records.create(rest);
    }
    if (command.value.kind === "update") {
      const { kind: _kind, ...rest } = command.value;
      return deps.records.update(rest);
    }
    const { kind: _kind, ...rest } = command.value;
    return deps.records.delete(rest);
  };

  return Object.freeze({
    hostAdapter: "unavailable" as const,
    commitRecord,
    commitBatch: (raw) => deps.batches.commit(raw),
    scan: (raw) => deps.compatibility.scan(raw),
    quarantine: (raw) => deps.compatibility.isolate(raw),
  });
}
