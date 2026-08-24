import type { ExactRef } from "../../../kernel/identity.js";
import type {
  SessionCoreRecord,
  SessionPersistence,
  SessionState,
} from "../domain/session-lifecycle.js";

type SessionAcceptedClock = Readonly<{
  wallTimeMs: number;
  monotonicMs: number;
  clockFingerprint: string;
}>;

type SessionDestroyReceipt = Readonly<{
  ref: ExactRef<"secure-content">;
  keyDestroyed: true;
  cleanup: "pending" | "complete";
  idempotencyKey: string;
}>;

export type SessionCommandKind =
  | "create" | "set-archive-state" | "begin-purge" | "finish-purge";

export type SessionCommandStage =
  | "prepared"
  | "key-scope-dispatched" | "key-scope-recorded"
  | "destroy-dispatched" | "destroy-outcome-unknown" | "destroy-recorded"
  | "proposal-recorded" | "session-committed" | "completed";

export interface SessionStoredRecord {
  readonly schemaVersion: 1;
  readonly core: SessionCoreRecord;
  readonly acceptedClock: SessionAcceptedClock;
}

export interface SessionCommandRecord {
  readonly schemaVersion: 1;
  readonly commandId: string;
  readonly commandFingerprint: `sha256:${string}`;
  readonly kind: SessionCommandKind;
  readonly sessionId: string;
  readonly requestedRevision: number;
  readonly persistence: SessionPersistence | null;
  readonly targetState: "active" | "archived" | null;
  readonly acceptedClock: SessionAcceptedClock;
  readonly stage: SessionCommandStage;
  readonly keyScopeRef: ExactRef<"secure-content"> | null;
  readonly keyScopeReceiptDigest: `sha256:${string}` | null;
  readonly destroyReceipt: SessionDestroyReceipt | null;
  readonly proposal: SessionStoredRecord | null;
  readonly resultRef: ExactRef<"session"> | null;
  readonly resultState: SessionState | null;
  readonly resultChangedFieldsDigest: `sha256:${string}` | null;
}

export interface SessionCreateClaim {
  readonly schemaVersion: 1;
  readonly sessionId: string;
  readonly commandId: string;
  readonly commandFingerprint: `sha256:${string}`;
  readonly status: "reserved" | "committed";
}

export interface SessionStoredEnvelope {
  readonly ref: ExactRef<"session">;
  readonly valueDigest: `sha256:${string}`;
  readonly record: SessionStoredRecord;
}

export interface SessionCommandEnvelope {
  readonly revision: number;
  readonly valueDigest: `sha256:${string}`;
  readonly record: SessionCommandRecord;
}

export interface SessionRepository {
  getSession(sessionId: string): Promise<SessionStoredEnvelope | null>;
  getCommand(commandId: string): Promise<SessionCommandEnvelope | null>;
  getCreateClaim(sessionId: string): Promise<Readonly<SessionCreateClaim> | null>;
  reserveCreateClaim(input: Readonly<SessionCreateClaim>): Promise<Readonly<SessionCreateClaim>>;
  commitCreateClaim(input: Readonly<{ sessionId: string; commandId: string; commandFingerprint: `sha256:${string}` }>): Promise<Readonly<SessionCreateClaim>>;
  reserveCommand(input: Readonly<SessionCommandRecord>): Promise<SessionCommandEnvelope>;
  advanceCommand(input: Readonly<{ current: SessionCommandEnvelope; next: SessionCommandRecord }>): Promise<SessionCommandEnvelope>;
  commitSession(input: Readonly<{ command: SessionCommandEnvelope; record: SessionStoredRecord; expectedRevision: number }>): Promise<SessionStoredEnvelope>;
}
