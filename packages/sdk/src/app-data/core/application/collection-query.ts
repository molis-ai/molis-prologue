import type { ExactRef } from "../../../kernel/identity.js";
import type { AppDataCollectionStateSnapshotV1 } from "../domain/collection.js";
import type { AppDataDigest, AppDataSchemaVersion } from "../domain/errors.js";
import type { AppDataApplicationResult } from "./errors.js";

export const APP_DATA_SCHEMA_COMPILE_LIMITS_V1 = Object.freeze({
  maxSchemaBytes: 262144,
  maxSchemaDepth: 64,
  maxSchemaNodes: 4096,
  maxSchemaProperties: 4096,
  maxValueBytes: 262144,
  maxDepth: 64,
  maxNodes: 4096,
  maxObjectProperties: 4096,
  maxArrayItems: 4096,
  maxStringUtf8Bytes: 262144,
  maxIssues: 16,
});

export type AppDataAttachmentStatusV1 = "resolved" | "missing";

export interface AppDataCollectionApplicationSnapshotV1 {
  readonly snapshot: AppDataCollectionStateSnapshotV1;
  readonly adminState: "active" | "disabled";
  readonly attachment: Readonly<{
    validator: AppDataAttachmentStatusV1;
    migratorsResolved: number;
    migratorsMissing: number;
  }>;
  readonly mutationReceiptRef?: ExactRef<"admin-mutation-receipt">;
}

export interface AppDataCollectionInspectionV1 {
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly definitionFingerprint: AppDataDigest;
  readonly recordSchemaVersion: AppDataSchemaVersion;
  readonly state: "registered" | "ready";
  readonly adminState: "active" | "disabled";
  readonly attachment: AppDataCollectionApplicationSnapshotV1["attachment"];
  readonly readable: boolean;
  readonly writable: boolean;
  readonly isolatedRecordCount: 0;
}

export interface AppDataCollectionQueryPortV1 {
  get(
    ref: ExactRef<"app-data-collection">,
  ): Promise<AppDataApplicationResult<AppDataCollectionApplicationSnapshotV1>>;
  getLive(
    ref: ExactRef<"app-data-collection">,
  ): Promise<AppDataApplicationResult<AppDataCollectionApplicationSnapshotV1>>;
  inspect(
    ref: ExactRef<"app-data-collection">,
  ): Promise<AppDataApplicationResult<AppDataCollectionInspectionV1>>;
}
