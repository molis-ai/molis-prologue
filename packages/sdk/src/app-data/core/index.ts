export {
  APP_DATA_SCHEMA_COMPILE_LIMITS_V1,
} from "./application/collection-query.js";
export type {
  AppDataCollectionApplicationSnapshotV1,
  AppDataCollectionQueryPortV1,
} from "./application/collection-query.js";
export {
  createAppDataApplicationError,
} from "./application/errors.js";
export type {
  AppDataApplicationError,
  AppDataApplicationResult,
} from "./application/errors.js";

export { classifyAppDataCollectionStateV1 } from "./domain/collection-state.js";
export {
  parseExactRef,
  validateCanonicalAppDataCollectionDefinitionV1,
} from "./domain/collection.js";
export { canonicalizeAppDataRecordCommandV1 } from "./domain/commands.js";
export { classifyAppDataClassV1 } from "./domain/data-class.js";
export { classifyAppDataQuarantinePolicyV1 } from "./domain/quarantine-policy.js";
export { reduceAppDataRecordV1 } from "./domain/record.js";
export { classifyAppDataRecordStateV1 } from "./domain/record-state.js";

export {
  APP_DATA_RECORD_KIND,
  createAppDataRecordEnvelopeCodecV1,
} from "./ports/record-store-codec.js";
