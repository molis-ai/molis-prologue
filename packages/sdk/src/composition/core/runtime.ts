import {
  createPrologueError,
  validateAppIdentity,
  type AppIdentity,
  type RuntimeIdentity,
} from "../../kernel/core/index.js";
import type {
  CredentialSnapshot,
  CredentialWriteInput,
  PrologueHost,
  WorkspaceGrant,
} from "../../host/core/index.js";
import { createSession, type Session } from "../../session/core/session.js";

export type RuntimeState = "starting" | "ready" | "failed" | "stopped";

export interface Runtime {
  readonly identity: RuntimeIdentity;
  readonly state: RuntimeState;
  readonly credentials: {
    write(input: CredentialWriteInput): Promise<CredentialSnapshot>;
  };
  readonly sessions: {
    create(): Promise<Session>;
  };
  readonly workspace: {
    authorize(input: { readonly path: string }): Promise<WorkspaceGrant>;
  };
  shutdown(): Promise<void>;
}

export interface CreateRuntimeInput {
  readonly app: AppIdentity;
  readonly host: PrologueHost;
}

export async function createRuntime(input: CreateRuntimeInput): Promise<Runtime> {
  const app = validateAppIdentity(input.app);
  if (input.host === undefined || input.host === null) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A Host is required.");
  }
  const receipt = await input.host.handshake({ app });
  const identity: RuntimeIdentity = {
    app,
    ownerSubjectId: receipt.ownerSubjectId,
    runtimeInstanceId: receipt.runtimeInstanceId,
  };
  let state: RuntimeState = "ready";
  const runtime: Runtime = {
    get identity() {
      return identity;
    },
    get state() {
      return state;
    },
    credentials: {
      async write(writeInput: CredentialWriteInput): Promise<CredentialSnapshot> {
        assertReady(state);
        return input.host.writeCredential(writeInput);
      },
    },
    sessions: {
      async create(): Promise<Session> {
        assertReady(state);
        return createSession({ host: input.host });
      },
    },
    workspace: {
      async authorize(authorizeInput: { readonly path: string }): Promise<WorkspaceGrant> {
        assertReady(state);
        return input.host.authorizeRoot(authorizeInput);
      },
    },
    async shutdown(): Promise<void> {
      state = "stopped";
    },
  };
  return runtime;
}

function assertReady(state: RuntimeState): void {
  if (state !== "ready") {
    throw createPrologueError("RUNTIME_NOT_READY", "Runtime is not ready.");
  }
}
