import type {
  CredentialAdminService,
  CredentialCreateInput,
  CredentialDeleteInput,
  CredentialMutationReceipt,
  CredentialReplaceInput,
  CredentialSnapshot,
} from "../core/application/credential-admin.js";

export type {
  CredentialCreateInput,
  CredentialDeleteInput,
  CredentialMutationReceipt,
  CredentialReplaceInput,
  CredentialSnapshot,
};

export interface CredentialP0ApiV1 {
  create(input: CredentialCreateInput): Promise<CredentialMutationReceipt>;
  replace(input: CredentialReplaceInput): Promise<CredentialMutationReceipt>;
  inspect(ref: Parameters<CredentialAdminService["inspect"]>[0]): Promise<CredentialSnapshot>;
  delete(input: CredentialDeleteInput): Promise<CredentialMutationReceipt>;
}
