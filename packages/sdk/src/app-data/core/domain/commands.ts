import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import {
  type AppDataDigest,
  type AppDataDomainResult,
  type AppDataPresence,
  type AppDataRevision,
  type AppDataSchemaVersion,
  type CanonicalJson,
  childIssuePath,
  deepFreeze,
  failIssue,
  inspectPlainObject,
  isRfc6901Path,
  ownStringKeys,
  readClosedObject,
  readDataValue,
  readDigest,
  readRevision,
  readSchemaVersion,
  readUtf8Pattern,
  rejectClosedKeys,
  wrapDomain,
} from "./errors.js";
import {
  COMMAND_FINGERPRINT_PREFIX,
  computeOwnerDigest,
  computeRefBinding,
  detachCanonicalJson,
  parseExactRef,
  parseOwner,
  parseSecureBodyBinding,
  projectionFingerprint,
} from "./collection.js";

export { COMMAND_FINGERPRINT_PREFIX };

export type AppDataSecureActionV1 =
  | Readonly<{ kind: "preserve" }>
  | Readonly<{ kind: "replace"; secureBodyRef: ExactRef<"secure-content"> }>
  | Readonly<{ kind: "purge" }>;

export interface AppDataRecordCommandBaseV1 {
  readonly commandSchemaVersion: 1;
  readonly collectionRef: ExactRef<"app-data-collection">;
  readonly owner: OwnerScope;
  readonly definitionFingerprint: AppDataDigest;
  readonly recordSchemaVersion: AppDataSchemaVersion;
  readonly idempotencyKey: string;
}

export interface AppDataCreateRecordCommandV1 extends AppDataRecordCommandBaseV1 {
  readonly kind: "create";
  readonly recordId: string;
  readonly expectedRevision: 0;
  readonly metadata: CanonicalJson;
  readonly secureBody: AppDataPresence<{ readonly ref: ExactRef<"secure-content"> }>;
}

export interface AppDataUpdateRecordCommandV1 extends AppDataRecordCommandBaseV1 {
  readonly kind: "update";
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
  readonly metadata: CanonicalJson;
  readonly secureAction: AppDataSecureActionV1;
}

export interface AppDataDeleteRecordCommandV1 extends AppDataRecordCommandBaseV1 {
  readonly kind: "delete";
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
}

export interface AppDataQuarantineIssueV1 {
  readonly code: string;
  readonly path: string;
}

export interface AppDataQuarantineRecordCommandV1 extends AppDataRecordCommandBaseV1 {
  readonly kind: "quarantine";
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
  readonly sourceValueDigest: AppDataDigest;
  readonly issues: readonly AppDataQuarantineIssueV1[];
}

export interface AppDataRepairRecordCommandV1 extends AppDataRecordCommandBaseV1 {
  readonly kind: "repair";
  readonly recordRef: ExactRef<"app-data-record">;
  readonly expectedRevision: AppDataRevision;
  readonly metadata: CanonicalJson;
  readonly secureBody: AppDataPresence<{ readonly ref: ExactRef<"secure-content"> }>;
}

export type AppDataRecordCommandV1 =
  | AppDataCreateRecordCommandV1
  | AppDataUpdateRecordCommandV1
  | AppDataDeleteRecordCommandV1
  | AppDataQuarantineRecordCommandV1
  | AppDataRepairRecordCommandV1;

const FAIL = "APP_DATA_RECORD_INVALID" as const;
const EXACT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const ISSUE_CODE_RE = /^[A-Z][A-Z0-9_]*$/;
const BASE_KEYS = [
  "commandSchemaVersion",
  "collectionRef",
  "owner",
  "definitionFingerprint",
  "recordSchemaVersion",
  "idempotencyKey",
  "kind",
] as const;
const CREATE_KEYS = [...BASE_KEYS, "recordId", "expectedRevision", "metadata", "secureBody"] as const;
const UPDATE_KEYS = [...BASE_KEYS, "recordRef", "expectedRevision", "metadata", "secureAction"] as const;
const DELETE_KEYS = [...BASE_KEYS, "recordRef", "expectedRevision"] as const;
const QUARANTINE_KEYS = [
  ...BASE_KEYS,
  "recordRef",
  "expectedRevision",
  "sourceValueDigest",
  "issues",
] as const;
const REPAIR_KEYS = [...BASE_KEYS, "recordRef", "expectedRevision", "metadata", "secureBody"] as const;

function parseSecureAction(input: unknown, parentPath: string): AppDataSecureActionV1 {
  const objectValue = inspectPlainObject(input, FAIL, parentPath);
  const keys = ownStringKeys(objectValue, FAIL);
  if (!keys.includes("kind")) failIssue(FAIL, childIssuePath(parentPath, "kind"));
  const kind = readDataValue(objectValue, "kind", FAIL, childIssuePath(parentPath, "kind"));
  if (kind === "preserve" || kind === "purge") {
    rejectClosedKeys(keys, ["kind"], FAIL, parentPath);
    return Object.freeze({ kind });
  }
  if (kind === "replace") {
    rejectClosedKeys(keys, ["kind", "secureBodyRef"], FAIL, parentPath);
    const secureBodyRef = parseExactRef(
      readDataValue(objectValue, "secureBodyRef", FAIL, childIssuePath(parentPath, "secureBodyRef")),
      "secure-content",
      FAIL,
      childIssuePath(parentPath, "secureBodyRef"),
    );
    return Object.freeze({ kind: "replace", secureBodyRef });
  }
  failIssue(FAIL, childIssuePath(parentPath, "kind"));
}

function parseIssues(input: unknown, parentPath: string): readonly AppDataQuarantineIssueV1[] {
  if (!Array.isArray(input)) failIssue(FAIL, parentPath);
  const values = input as readonly unknown[];
  if (values.length < 1 || values.length > 16) failIssue(FAIL, parentPath);
  const issues: AppDataQuarantineIssueV1[] = [];
  for (let index = 0; index < values.length; index += 1) {
    const path = childIssuePath(parentPath, String(index));
    const objectValue = readClosedObject(values[index], ["code", "path"], FAIL, path);
    const code = readUtf8Pattern(
      readDataValue(objectValue, "code", FAIL, childIssuePath(path, "code")),
      1,
      64,
      ISSUE_CODE_RE,
      FAIL,
      childIssuePath(path, "code"),
    );
    const issuePath = readDataValue(objectValue, "path", FAIL, childIssuePath(path, "path"));
    if (typeof issuePath !== "string" || !isRfc6901Path(issuePath)) {
      failIssue(FAIL, childIssuePath(path, "path"));
    }
    issues.push(Object.freeze({ code, path: issuePath }));
  }
  return Object.freeze(issues);
}

function parseBase(objectValue: object): Omit<AppDataRecordCommandBaseV1, never> & { kind: unknown } {
  const commandSchemaVersion = readDataValue(objectValue, "commandSchemaVersion", FAIL, "/commandSchemaVersion");
  if (commandSchemaVersion !== 1) failIssue(FAIL, "/commandSchemaVersion");
  return {
    commandSchemaVersion: 1 as const,
    collectionRef: parseExactRef(
      readDataValue(objectValue, "collectionRef", FAIL, "/collectionRef"),
      "app-data-collection",
      FAIL,
      "/collectionRef",
    ),
    owner: parseOwner(readDataValue(objectValue, "owner", FAIL, "/owner"), FAIL, "/owner"),
    definitionFingerprint: readDigest(
      readDataValue(objectValue, "definitionFingerprint", FAIL, "/definitionFingerprint"),
      FAIL,
      "/definitionFingerprint",
    ),
    recordSchemaVersion: readSchemaVersion(
      readDataValue(objectValue, "recordSchemaVersion", FAIL, "/recordSchemaVersion"),
      FAIL,
      "/recordSchemaVersion",
    ),
    idempotencyKey: readUtf8Pattern(
      readDataValue(objectValue, "idempotencyKey", FAIL, "/idempotencyKey"),
      1,
      256,
      EXACT_ID_RE,
      FAIL,
      "/idempotencyKey",
    ),
    kind: readDataValue(objectValue, "kind", FAIL, "/kind"),
  };
}

function projectSecureAction(action: AppDataSecureActionV1): unknown {
  if (action.kind === "preserve" || action.kind === "purge") return action.kind;
  return {
    kind: "replace",
    refBinding: computeRefBinding(action.secureBodyRef, "secure-content", FAIL, "/secureAction/secureBodyRef"),
  };
}

function projectSecureBody(
  secureBody: AppDataPresence<{ readonly ref: ExactRef<"secure-content"> }>,
): unknown {
  if (secureBody.presence === "absent") return { presence: "absent" };
  return {
    presence: "present",
    ref: {
      kind: secureBody.ref.kind,
      id: secureBody.ref.id,
      revision: secureBody.ref.revision,
    },
  };
}

export function commandProjection(command: AppDataRecordCommandV1): unknown {
  const shared = {
    collectionRefBinding: computeRefBinding(
      command.collectionRef,
      "app-data-collection",
      FAIL,
      "/collectionRef",
    ),
    commandSchemaVersion: 1,
    definitionFingerprint: command.definitionFingerprint,
    idempotencyKey: command.idempotencyKey,
    kind: command.kind,
    ownerDigest: computeOwnerDigest(command.owner, FAIL, "/owner"),
    recordSchemaVersion: command.recordSchemaVersion,
  };
  if (command.kind === "create") {
    return {
      ...shared,
      expectedRevision: 0,
      metadata: command.metadata,
      recordId: command.recordId,
      secureBody: projectSecureBody(command.secureBody),
    };
  }
  if (command.kind === "update") {
    return {
      ...shared,
      expectedRevision: command.expectedRevision,
      metadata: command.metadata,
      recordRefBinding: computeRefBinding(command.recordRef, "app-data-record", FAIL, "/recordRef"),
      secureAction: projectSecureAction(command.secureAction),
    };
  }
  if (command.kind === "delete") {
    return {
      ...shared,
      expectedRevision: command.expectedRevision,
      recordRefBinding: computeRefBinding(command.recordRef, "app-data-record", FAIL, "/recordRef"),
    };
  }
  if (command.kind === "quarantine") {
    return {
      ...shared,
      expectedRevision: command.expectedRevision,
      issues: command.issues.map((issue) => ({ code: issue.code, path: issue.path })),
      recordRefBinding: computeRefBinding(command.recordRef, "app-data-record", FAIL, "/recordRef"),
      sourceValueDigest: command.sourceValueDigest,
    };
  }
  return {
    ...shared,
    expectedRevision: command.expectedRevision,
    metadata: command.metadata,
    recordRefBinding: computeRefBinding(command.recordRef, "app-data-record", FAIL, "/recordRef"),
    secureBody: projectSecureBody(command.secureBody),
  };
}

export function parseRecordCommand(input: unknown): AppDataRecordCommandV1 {
  const objectValue = inspectPlainObject(input, FAIL, "");
  const keys = ownStringKeys(objectValue, FAIL);
  if (!keys.includes("kind")) failIssue(FAIL, "/kind");
  const kind = readDataValue(objectValue, "kind", FAIL, "/kind");
  const allowed =
    kind === "create" ? CREATE_KEYS
    : kind === "update" ? UPDATE_KEYS
    : kind === "delete" ? DELETE_KEYS
    : kind === "quarantine" ? QUARANTINE_KEYS
    : kind === "repair" ? REPAIR_KEYS
    : undefined;
  if (allowed === undefined) failIssue(FAIL, "/kind");
  rejectClosedKeys(keys, allowed, FAIL, "");
  const base = parseBase(objectValue);
  if (kind === "create") {
    const expectedRevision = readDataValue(objectValue, "expectedRevision", FAIL, "/expectedRevision");
    if (expectedRevision !== 0) failIssue(FAIL, "/expectedRevision");
    return deepFreeze({
      ...base,
      kind: "create" as const,
      recordId: readUtf8Pattern(
        readDataValue(objectValue, "recordId", FAIL, "/recordId"),
        1,
        256,
        EXACT_ID_RE,
        FAIL,
        "/recordId",
      ),
      expectedRevision: 0 as const,
      metadata: detachCanonicalJson(readDataValue(objectValue, "metadata", FAIL, "/metadata"), FAIL, "/metadata"),
      secureBody: parseSecureBodyBinding(
        readDataValue(objectValue, "secureBody", FAIL, "/secureBody"),
        FAIL,
        "/secureBody",
      ),
    });
  }
  const recordRef = parseExactRef(
    readDataValue(objectValue, "recordRef", FAIL, "/recordRef"),
    "app-data-record",
    FAIL,
    "/recordRef",
  );
  const expectedRevision = readRevision(
    readDataValue(objectValue, "expectedRevision", FAIL, "/expectedRevision"),
    FAIL,
    "/expectedRevision",
  );
  if (expectedRevision !== recordRef.revision) failIssue(FAIL, "/expectedRevision");
  if (kind === "update") {
    return deepFreeze({
      ...base,
      kind: "update" as const,
      recordRef,
      expectedRevision,
      metadata: detachCanonicalJson(readDataValue(objectValue, "metadata", FAIL, "/metadata"), FAIL, "/metadata"),
      secureAction: parseSecureAction(
        readDataValue(objectValue, "secureAction", FAIL, "/secureAction"),
        "/secureAction",
      ),
    });
  }
  if (kind === "delete") {
    return deepFreeze({
      ...base,
      kind: "delete" as const,
      recordRef,
      expectedRevision,
    });
  }
  if (kind === "quarantine") {
    return deepFreeze({
      ...base,
      kind: "quarantine" as const,
      recordRef,
      expectedRevision,
      sourceValueDigest: readDigest(
        readDataValue(objectValue, "sourceValueDigest", FAIL, "/sourceValueDigest"),
        FAIL,
        "/sourceValueDigest",
      ),
      issues: parseIssues(readDataValue(objectValue, "issues", FAIL, "/issues"), "/issues"),
    });
  }
  return deepFreeze({
    ...base,
    kind: "repair" as const,
    recordRef,
    expectedRevision,
    metadata: detachCanonicalJson(readDataValue(objectValue, "metadata", FAIL, "/metadata"), FAIL, "/metadata"),
    secureBody: parseSecureBodyBinding(
      readDataValue(objectValue, "secureBody", FAIL, "/secureBody"),
      FAIL,
      "/secureBody",
    ),
  });
}

export function canonicalizeAppDataRecordCommandV1(
  input: unknown,
): AppDataDomainResult<Readonly<{
  command: AppDataRecordCommandV1;
  commandFingerprint: AppDataDigest;
}>> {
  return wrapDomain(FAIL, () => {
    const command = parseRecordCommand(input);
    return deepFreeze({
      command,
      commandFingerprint: projectionFingerprint(COMMAND_FINGERPRINT_PREFIX, commandProjection(command), FAIL),
    });
  });
}
