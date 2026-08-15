import {
  indexErrorCatalog,
  listOwnedErrorCatalogEntries,
  type ErrorCatalogEntryV1,
  type ErrorCatalogIndexV1,
  type ObservabilityDomainVerdict,
} from "../domain/schemas.js";
import type { RedactionReceiptV1 } from "../ports/redactor.js";
import { redactSync } from "./redaction-service.js";

export type ErrorCatalogServiceErrorCode = "OBS_EVENT_INVALID" | "OBS_PAYLOAD_REDACTED";

export function listOwnedCatalogSync(): ObservabilityDomainVerdict<readonly ErrorCatalogEntryV1[]> {
  return listOwnedErrorCatalogEntries();
}

export function indexOwnedCatalogSync(): ObservabilityDomainVerdict<ErrorCatalogIndexV1> {
  const listed = listOwnedCatalogSync();
  if (listed.status === "error") {
    return listed;
  }
  return indexErrorCatalog(listed.value);
}

export function indexCatalogSync(input: unknown): ObservabilityDomainVerdict<ErrorCatalogIndexV1> {
  const indexed = indexErrorCatalog(input);
  if (indexed.status === "error") {
    return indexed;
  }
  const listed = listOwnedCatalogSync();
  if (listed.status === "error") {
    return Object.freeze({ status: "error", code: "OBS_EVENT_INVALID" });
  }
  const ownedCodes: ReadonlySet<string> = new Set(listed.value.map((row) => row.code));
  for (const code of Object.keys(indexed.value.byCode)) {
    const entry = indexed.value.byCode[code];
    if (!entry || entry.ownerItem !== "ITEM-24" || !ownedCodes.has(entry.code)) {
      return Object.freeze({ status: "error", code: "OBS_EVENT_INVALID" });
    }
  }
  return indexed;
}

export function projectErrorSync(input: unknown): ObservabilityDomainVerdict<RedactionReceiptV1> {
  return redactSync(input);
}

export type ErrorCatalogServiceV1 = Readonly<{
  readonly listOwned: typeof listOwnedCatalogSync;
  readonly indexOwned: typeof indexOwnedCatalogSync;
  readonly index: typeof indexCatalogSync;
  readonly projectError: typeof projectErrorSync;
}>;

export function createErrorCatalogService(): ErrorCatalogServiceV1 {
  return Object.freeze({
    listOwned: listOwnedCatalogSync,
    indexOwned: indexOwnedCatalogSync,
    index: indexCatalogSync,
    projectError: projectErrorSync,
  });
}
