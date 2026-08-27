import type { AtomicStorePort } from "../../kernel/store.js";
import type { ClockPort } from "../../kernel/clock.js";
import { createRuntimeHostError } from "../../kernel/runtime-error.js";
import type { OwnerScope } from "../../kernel/identity.js";
import type { ExecutableAttachmentRegistry } from "../../admin/core/index.js";
import type { AppDataCollectionCallbackV1 } from "./admin-registration.js";
import {
  createAppDataCollectionRegistryService,
  type AppDataCollectionRegistryServiceV1,
} from "./collection-registry-service.js";
import {
  createAppDataRecordService,
  type AppDataCompatibilityFencePortV1,
  type AppDataRecordServiceV1,
} from "./app-data-service.js";
import {
  createAppDataBatchService,
  createMemoryAppDataAtomicHeaderCommit,
  type AppDataBatchServiceV1,
} from "./app-data-batch-service.js";
import {
  createAppDataCompatibilityService,
  type AppDataCompatibilityServiceV1,
} from "./app-data-compatibility-service.js";
import {
  createAppDataPortabilityService,
  type AppDataPortabilityServiceV1,
} from "./app-data-portability-service.js";
import {
  createAppDataMigrationService,
  type AppDataMigrationServiceV1,
} from "./app-data-migration-service.js";
import {
  createAppDataSecureRecordCommitService,
  type AppDataSecureRecordCommitDepsV1,
  type AppDataSecureRecordCommitServiceV1,
} from "./secure-record-commit-service.js";
import { createMemoryAppDataCommitPort } from "./memory-app-data-commit-port.js";
import type { AppDataCommitPortV1 } from "./app-data-commit-port.js";

export interface AppDataApplicationModuleDepsV1 {
  readonly owner: OwnerScope;
  readonly runtimeInstanceId: string;
  readonly store: AtomicStorePort;
  readonly clock: ClockPort;
  readonly attachments: ExecutableAttachmentRegistry<
    "app-data-collection",
    AppDataCollectionCallbackV1
  >;
  readonly fence?: AppDataCompatibilityFencePortV1;
  readonly secureContent?: AppDataSecureRecordCommitDepsV1["secureContent"];
  readonly memoryCommit?: true;
}

export interface AppDataApplicationModuleV1 {
  readonly collections: AppDataCollectionRegistryServiceV1;
  readonly records: AppDataRecordServiceV1;
  readonly batches: AppDataBatchServiceV1;
  readonly compatibility: AppDataCompatibilityServiceV1;
  readonly portability: AppDataPortabilityServiceV1;
  readonly migration: AppDataMigrationServiceV1;
  readonly secure?: AppDataSecureRecordCommitServiceV1;
  readonly commit?: AppDataCommitPortV1;
}

const REQUIRED = [
  "owner",
  "runtimeInstanceId",
  "store",
  "clock",
  "attachments",
] as const;
const OPTIONAL = ["fence", "secureContent", "memoryCommit"] as const;

function rejectOptions(): never {
  throw createRuntimeHostError("RUNTIME_OPTIONS_INVALID");
}

function readClosedDeps(input: unknown): AppDataApplicationModuleDepsV1 {
  if (typeof input !== "object" || input === null) return rejectOptions();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return rejectOptions();
    const ownKeys = Reflect.ownKeys(input);
    for (const key of ownKeys) {
      if (typeof key !== "string") return rejectOptions();
      if (!(REQUIRED as readonly string[]).includes(key) && !(OPTIONAL as readonly string[]).includes(key)) {
        return rejectOptions();
      }
    }
    for (const required of REQUIRED) {
      if (!ownKeys.includes(required)) return rejectOptions();
    }
    const record = input as Record<string, unknown>;
    const store = record.store;
    const clock = record.clock;
    const attachments = record.attachments;
    if (
      typeof store !== "object" || store === null
      || typeof (store as AtomicStorePort).get !== "function"
      || typeof (store as AtomicStorePort).list !== "function"
      || typeof (store as AtomicStorePort).commit !== "function"
      || typeof clock !== "object" || clock === null
      || typeof (clock as ClockPort).now !== "function"
      || typeof attachments !== "object" || attachments === null
      || typeof (attachments as { attach?: unknown }).attach !== "function"
    ) {
      return rejectOptions();
    }
    const fence = record.fence;
    if (fence !== undefined) {
      if (typeof fence !== "object" || fence === null || typeof (fence as { assertWritable?: unknown }).assertWritable !== "function") {
        return rejectOptions();
      }
    }
    const secureContent = record.secureContent;
    if (secureContent !== undefined) {
      if (
        typeof secureContent !== "object"
        || secureContent === null
        || typeof (secureContent as { beginStage?: unknown }).beginStage !== "function"
        || typeof (secureContent as { publish?: unknown }).publish !== "function"
      ) {
        return rejectOptions();
      }
    }
    const memoryCommit = record.memoryCommit;
    if (memoryCommit !== undefined && memoryCommit !== true) return rejectOptions();
    return Object.freeze({
      owner: record.owner as OwnerScope,
      runtimeInstanceId: record.runtimeInstanceId as string,
      store: store as AtomicStorePort,
      clock: clock as ClockPort,
      attachments: attachments as ExecutableAttachmentRegistry<
        "app-data-collection",
        AppDataCollectionCallbackV1
      >,
      ...(fence !== undefined ? { fence: fence as AppDataCompatibilityFencePortV1 } : {}),
      ...(secureContent !== undefined
        ? { secureContent: secureContent as AppDataSecureRecordCommitDepsV1["secureContent"] }
        : {}),
      ...(memoryCommit === true ? { memoryCommit: true as const } : {}),
    });
  } catch (error) {
    if (error && typeof error === "object" && Reflect.get(error, "code") === "RUNTIME_OPTIONS_INVALID") {
      throw error;
    }
    return rejectOptions();
  }
}

export function createAppDataApplicationModule(
  input: AppDataApplicationModuleDepsV1,
): AppDataApplicationModuleV1 {
  const deps = readClosedDeps(input);
  const collections = createAppDataCollectionRegistryService({
    owner: deps.owner,
    runtimeInstanceId: deps.runtimeInstanceId,
    store: deps.store,
    clock: deps.clock,
    attachments: deps.attachments,
  });
  const atomicBatch = createMemoryAppDataAtomicHeaderCommit({
    store: deps.store,
    capability: "available",
  });
  const records = createAppDataRecordService({
    owner: deps.owner,
    runtimeInstanceId: deps.runtimeInstanceId,
    store: deps.store,
    clock: deps.clock,
    collections,
    ...(deps.fence !== undefined ? { fence: deps.fence } : {}),
  });
  const batches = createAppDataBatchService({
    owner: deps.owner,
    runtimeInstanceId: deps.runtimeInstanceId,
    store: deps.store,
    clock: deps.clock,
    collections,
    atomicBatch,
    ...(deps.fence !== undefined ? { fence: deps.fence } : {}),
  });
  const compatibility = createAppDataCompatibilityService({
    owner: deps.owner,
    runtimeInstanceId: deps.runtimeInstanceId,
    store: deps.store,
    clock: deps.clock,
    collections,
  });
  const portability = createAppDataPortabilityService({
    owner: deps.owner,
    runtimeInstanceId: deps.runtimeInstanceId,
    store: deps.store,
    collections,
    batches,
    ...(deps.fence !== undefined ? { fence: deps.fence } : {}),
  });
  const migration = createAppDataMigrationService({
    owner: deps.owner,
    runtimeInstanceId: deps.runtimeInstanceId,
    store: deps.store,
    clock: deps.clock,
    collections,
    attachments: deps.attachments,
  });
  const secure = deps.secureContent === undefined
    ? undefined
    : createAppDataSecureRecordCommitService({
      owner: deps.owner,
      runtimeInstanceId: deps.runtimeInstanceId,
      store: deps.store,
      clock: deps.clock,
      collections,
      secureContent: deps.secureContent,
      ...(deps.fence !== undefined ? { fence: deps.fence } : {}),
    });
  const commit = deps.memoryCommit === true
    ? createMemoryAppDataCommitPort({
      records,
      batches,
      compatibility,
    })
    : undefined;
  return Object.freeze({
    collections,
    records,
    batches,
    compatibility,
    portability,
    migration,
    ...(secure !== undefined ? { secure } : {}),
    ...(commit !== undefined ? { commit } : {}),
  });
}
