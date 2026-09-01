import {
  issueSecretScanDecisionV1,
  type SecretScanDecisionReceiptV1,
  type SecretScanErrorCodeV1,
} from "../domain/secret-scan.js";

type SecretScannerVerdict =
  | Readonly<{ readonly status: "ok"; readonly value: SecretScanDecisionReceiptV1 }>
  | Readonly<{ readonly status: "error"; readonly code: SecretScanErrorCodeV1 }>;

export interface SecretScannerPort {
  scan(input: unknown): Promise<SecretScannerVerdict>;
}

export function createMemorySecretScanner(): SecretScannerPort {
  return Object.freeze({
    scan(input: unknown): Promise<SecretScannerVerdict> {
      return Promise.resolve(issueSecretScanDecisionV1(input));
    },
  });
}
