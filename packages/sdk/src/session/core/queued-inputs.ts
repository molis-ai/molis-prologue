import { type PrologueHost } from "../../host/core/index.js";
import { createPrologueError } from "../../kernel/core/index.js";
import { type ScopedStorage } from "../../runtime/core/index.js";
import {
  assertQueueInput,
  DEFAULT_INPUT_QUEUE_LIMITS,
  EMPTY_INPUT_BOOK,
  inputBookCommit,
  inputQueueView,
  knownKeys,
  locateInput,
  queueDirect,
  readInputBook,
  withdrawQueued,
  type InputBook,
  type InputQueueLimits,
  type InputRecord,
  type QueuedInputCarry,
  type QueuedInputRequest,
  type SessionInputs
} from "./input-queue.js";
/** Owns queued input state; terminal/start batches use the same book and Session write lane. */
export class SessionInputQueue {
  private ephemeralInputs: InputBook = EMPTY_INPUT_BOOK;
  readonly inputLimits: InputQueueLimits;
  constructor(private readonly seed: { id: string; ephemeral: boolean },
    private readonly deps: { store: ScopedStorage; host: Pick<PrologueHost, 'readClock'>; newId: () => string; assertMutable?: () => void; inputLimits?: InputQueueLimits },
    private readonly serialize: <T>(work: () => Promise<T>) => Promise<T>,
    private readonly read: <T>(work: () => Promise<T>) => Promise<T>,
    private readonly settlePending: () => Promise<unknown>,
    private readonly assertActive: () => void, private readonly assertNotPurged: (what: string) => void) { this.inputLimits = deps.inputLimits ?? DEFAULT_INPUT_QUEUE_LIMITS; }
  replaceEphemeral(records: readonly InputRecord[]): void { this.ephemeralInputs = { ...this.ephemeralInputs, records }; }
  get ephemeral(): InputBook { return this.ephemeralInputs; }
  clear(): void { this.ephemeralInputs = EMPTY_INPUT_BOOK; }
  readInputs = (): Promise<InputBook> =>
    this.seed.ephemeral ? Promise.resolve(this.ephemeralInputs) : readInputBook(this.deps.store, this.seed.id);
  writeInputs = async (book: InputBook, next: { readonly carry: QueuedInputCarry; readonly records: readonly InputRecord[] }, settling = false): Promise<void> => {
    if (!settling) this.deps.assertMutable?.();
    if (this.seed.ephemeral) {
      this.ephemeralInputs = { ...next, version: undefined };
      return;
    }
    await this.deps.store.commit(inputBookCommit(this.seed.id, next, book.version));
  };
  readonly surface: SessionInputs = {
    queueInput: async (submitted: QueuedInputRequest) => {
      this.assertActive();
      // 第一次 await 之前复制并校验：调用方事后改自己的对象，改不了这一条。
      const input = assertQueueInput(submitted, this.inputLimits.maxOriginalChars);
      // 这个实例上已经走到终态的那几跑先落定：它们没读到的补充要先进键表，同一个键才认得出来。
      await this.settlePending();
      const atMs = (await this.deps.host.readClock()).wallTimeMs;
      const inputId = `input-${this.deps.newId()}`;
      return this.serialize(async () => {
        this.assertActive();
        const book = await this.readInputs();
        const { next, receipt } = queueDirect(book.records, input, inputId, atMs, this.inputLimits);
        if (next !== undefined) await this.writeInputs(book, { carry: book.carry, records: next });
        return Object.freeze(receipt);
      });
    },
    inputQueue: async () => {
      this.assertNotPurged("read");
      return this.read(async () => {
        await this.settlePending();
        return inputQueueView(await this.readInputs());
      });
    },
    locateInput: async (inputId: string) => {
      this.assertNotPurged("read");
      if (typeof inputId !== "string" || inputId.length < 1) {
        throw createPrologueError("SESSION_INPUT_INVALID", "An input location needs a non-empty input id.");
      }
      return this.read(async () => {
        await this.settlePending();
        this.assertNotPurged("read");
        return locateInput(await this.readInputs(), inputId);
      });
    },
    withdrawQueuedInput: async (inputId: string) => {
      this.assertActive();
      if (typeof inputId !== "string" || inputId.length < 1) {
        throw createPrologueError("SESSION_INPUT_NOT_QUEUED", "This session has no queued input with that id.");
      }
      const atMs = (await this.deps.host.readClock()).wallTimeMs;
      await this.serialize(async () => {
        this.assertActive();
        const book = await this.readInputs();
        const next = withdrawQueued(book.records, inputId, atMs, this.inputLimits);
        if (next !== undefined) await this.writeInputs(book, { carry: book.carry, records: next });
      });
    },
    setQueuedInputCarry: async (carry: QueuedInputCarry) => {
      this.assertActive();
      if (carry !== "ask" && carry !== "auto") {
        throw createPrologueError("SESSION_INPUT_INVALID", `Queued inputs are carried on "ask" or "auto"; "${String(carry)}" is neither.`);
      }
      await this.serialize(async () => {
        this.assertActive();
        const book = await this.readInputs();
        if (book.carry !== carry) await this.writeInputs(book, { carry, records: book.records });
      });
    },
    knownInputKeys: async () => {
      this.assertNotPurged("read");
      return this.read(async () => {
        this.assertActive();
        await this.settlePending();
        return knownKeys((await this.readInputs()).records);
      });
    },
  };
}
