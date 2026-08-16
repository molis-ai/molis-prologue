import {
  createErrorCatalogService,
  type ErrorCatalogServiceV1,
} from "../application/error-catalog-service.js";
import { createRedactionService } from "../application/redaction-service.js";
import type { AuditSinkPort } from "../ports/audit-sink.js";
import type { RedactorPort } from "../ports/redactor.js";
import type { SecretScannerPort } from "../ports/secret-scanner.js";
import { createMemorySecretScanner } from "../ports/secret-scanner.js";
import type { TelemetrySinkPort } from "../ports/telemetry-sink.js";
import { createMemoryAuditSinkV1 } from "./memory-audit-sink.js";
import { createMemoryTelemetrySinkV1 } from "./memory-telemetry-sink.js";

export interface MemoryObservabilityModuleV1 {
  readonly redactor: RedactorPort;
  readonly catalog: ErrorCatalogServiceV1;
  readonly audit: AuditSinkPort;
  readonly telemetry: TelemetrySinkPort;
  readonly secretScanner: SecretScannerPort;
}

export function createMemoryObservabilityModule(): MemoryObservabilityModuleV1 {
  return Object.freeze({
    redactor: createRedactionService(),
    catalog: createErrorCatalogService(),
    audit: createMemoryAuditSinkV1(),
    telemetry: createMemoryTelemetrySinkV1(),
    secretScanner: createMemorySecretScanner(),
  });
}
