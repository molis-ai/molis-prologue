import type {
  SessionApplicationService,
  SessionArchiveInput,
  SessionCreateInput,
  SessionMutationReceipt,
  SessionSnapshot,
} from "../application/session-service.js";

export type {
  SessionArchiveInput,
  SessionCreateInput,
  SessionMutationReceipt,
  SessionSnapshot,
};

export interface SessionP0ApiV1 {
  create(input: SessionCreateInput): Promise<SessionSnapshot>;
  get(ref: Parameters<SessionApplicationService["get"]>[0]): Promise<SessionSnapshot>;
  setArchiveState(input: SessionArchiveInput): Promise<SessionMutationReceipt>;
}
