import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import type {
  ModelEvent
} from "../../model/core/index.js";
import { RunBlockJournal } from "./run-journal.js";
import {
  startRun,
  type TerminalRunState
} from "./run.js";
import type { SessionDeps } from './session.js';
import type { StorageCommitInput } from '../../host/core/index.js';
export function sessionRunJournal(input: {
  readonly seed: { id: string; ephemeral: boolean }; readonly runRef: ExactRef<'run'>;
  readonly deps: Pick<SessionDeps, 'store' | 'onLedgerFailure' | 'onRunSettled' | 'sealable'>;
  readonly committed: () => void;
  readonly trackPendingCommit: (runId: string, commit: Promise<void>) => void; readonly progressCommits: Set<Promise<void>>;
  readonly isPurged: () => boolean;
  readonly serialize: <T>(work: () => Promise<T>) => Promise<T>;
  readonly consumeInjected: (events: readonly ModelEvent[]) => Promise<StorageCommitInput | undefined>;
  readonly recordTerminal: (id: string, events: readonly ModelEvent[], state: TerminalRunState, mode: 'update' | 'adopt') => Promise<void>;
}): Pick<Parameters<typeof startRun>[0], 'onTerminalPending' | 'onSealable' | 'onProgress' | 'onTerminal'> {
  const { seed, runRef, deps, trackPendingCommit, progressCommits, recordTerminal, isPurged } = input;
  // 并块第一次失败和事件账落不下去同一个出口记一条（只有错误码），并块本身不算写失败。
  const blocks = seed.ephemeral ? undefined : new RunBlockJournal(deps.store, seed.id, runRef.id, (error) => deps.onLedgerFailure?.(runRef, error));
  return {
    onTerminalPending: (settlement) => { trackPendingCommit(runRef.id, settlement); },
    ...(seed.ephemeral || deps.sealable === undefined ? {} : { onSealable: (seal: () => Promise<void>) => deps.sealable!(runRef.id, seal) }),
    onProgress: (_runId, block) => {
        const commit = input.serialize(async () => {
          if (isPurged()) throw createPrologueError("SESSION_NOT_ACTIVE", "A purged session cannot publish more progress.");
          const consumeInjection = await input.consumeInjected(block.events);
          await blocks?.append(block, consumeInjection);
        });
        progressCommits.add(commit);
        void commit.then(() => progressCommits.delete(commit), () => progressCommits.delete(commit));
        return commit;
    },
    onTerminal: (runId, events, runState, unconfirmed) => {
      // An unreadable block may own the only copy of an input. Leave the active journal
      // and any consumed inbox records together for normal recovery.
      const commit = unconfirmed ? Promise.reject<void>(unconfirmed)
        : recordTerminal(runId, events, runState, "update").then(() => blocks?.settle());
      return commit.then(async () => {
        // The observer may read its own Session. Only publication waits for a blocking observer.
        input.committed();
        await deps.onRunSettled?.({
          sessionRef: mintRef("session", seed.id),
          runRef: mintRef("run", runId),
          state: runState,
          events,
        });
      }, (error: unknown) => {
        deps.onLedgerFailure?.(mintRef("run", runId), error);
        throw error;
      });
    }
  };
}
