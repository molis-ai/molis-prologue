import type { AppDataBatchCommitInputV1, AppDataAtomicBatchReceiptV1 } from "../application/app-data-batch-service.js";
import type {
  AppDataCompatibilityScanInputV1,
  AppDataCompatibilityScanReceiptV1,
  AppDataIsolateInputV1,
  AppDataIsolateReceiptV1,
} from "../application/app-data-compatibility-service.js";
import type {
  AppDataRecordCreateInputV1,
  AppDataRecordDeleteInputV1,
  AppDataRecordMutationReceiptV1,
  AppDataRecordUpdateInputV1,
} from "../application/app-data-service.js";
import type { AppDataApplicationResult } from "../application/errors.js";

export type AppDataCommitHostAdapterV1 = "unavailable";

export type AppDataRecordCommitInputV1 =
  | Readonly<{ kind: "create" } & AppDataRecordCreateInputV1>
  | Readonly<{ kind: "update" } & AppDataRecordUpdateInputV1>
  | Readonly<{ kind: "delete" } & AppDataRecordDeleteInputV1>;

export interface AppDataCommitPortV1 {
  readonly hostAdapter: AppDataCommitHostAdapterV1;
  commitRecord(
    input: AppDataRecordCommitInputV1,
  ): Promise<AppDataApplicationResult<AppDataRecordMutationReceiptV1>>;
  commitBatch(
    input: AppDataBatchCommitInputV1,
  ): Promise<AppDataApplicationResult<AppDataAtomicBatchReceiptV1>>;
  scan(
    input: AppDataCompatibilityScanInputV1,
  ): Promise<AppDataApplicationResult<AppDataCompatibilityScanReceiptV1>>;
  quarantine(
    input: AppDataIsolateInputV1,
  ): Promise<AppDataApplicationResult<AppDataIsolateReceiptV1>>;
}
