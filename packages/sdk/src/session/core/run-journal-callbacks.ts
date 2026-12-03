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
    onTerminal: (runId, events, runState) => {
      // 落盘是异步的，而事件是同步发出来的。失败要看得见——
      // 悄悄吞掉就等于「回放不了但没人知道」。
      //
      // **先记下这份提交再发终态给订阅者**：下一轮若立刻读历史，
      // 必须能等到这一份，而不是看见终态就当已经落盘。
      // 整本账落下之后这一跑的过程块就都是旧的了：删完再发终态，删不掉的不影响终态（留给清除会话）。
      const commit = recordTerminal(runId, events, runState, "update").then(() => blocks?.settle());
      void commit.then(
        () => {
          /*
           * **终态告诉 App。**
           *
           * 接在这里而不是在循环里：这一处每次终态**恰好走一遍**——
           * 取消那条路不经过循环的正常出口，接在循环上会漏掉它。
           *
           * 通知发不出去不改 Run 的终态，那一条在通知器自己那侧兜着；
           * 这里连 `await` 都不用等——等它的话，一个慢落点会把「这一
           * 跑结束了」这件事拖住。
           */
          void deps.onRunSettled?.({
            // **会话身份从这儿带过去**：装配根那一份 deps 是所有会话
            // 共用的，它自己认不出这一条是哪一个。
            sessionRef: mintRef("session", seed.id),
            runRef: mintRef("run", runId),
            state: runState,
            events,
          });
        },
        (error: unknown) => {
          deps.onLedgerFailure?.(mintRef("run", runId), error);
        },
      );
      return commit;
    }
  };
}
