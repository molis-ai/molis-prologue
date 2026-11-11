import { setImmediate } from "node:timers/promises";
import { createPrologueError, isPrologueError } from "../../kernel/core/index.js";
import { NodeStorageInspection } from "./node-storage-inspection.js";
import { recoveryCloseFailure } from "./node-indexed-records.js";

export interface NodeStorageVerificationOptions {
  /** Existing absolute archived SDK data root. The App holds its offline owner window. */
  readonly storageRoot: string;
  /** Trusted original Home key-root location. It must exist when a sealed record needs its key, never selected by an unverified archive. */
  readonly keyRoot: string;
  /** Synchronous fence: throw when the App's owner window or trusted mapping is no longer current. */
  readonly assertCurrent: () => void;
  readonly signal?: AbortSignal;
}

/** Authenticate every sealed record without opening a Runtime or returning data, keys or storage handles. */
export async function verifyNodeStorageContents(options: NodeStorageVerificationOptions): Promise<void> {
  const { storageRoot, keyRoot, assertCurrent: fence, signal } = options;
  const assertCurrent = (): void => {
    if (signal?.aborted) throw createPrologueError("CANCELLED", "The storage verification was cancelled.");
    try {
      const result: unknown = fence();
      if (result !== null && (typeof result === "object" || typeof result === "function") && "then" in result && typeof result.then === "function") {
        void Promise.resolve(result).catch(() => undefined);
        throw new Error();
      }
    } catch { throw createPrologueError("EFFECT_NOT_AUTHORIZED", "The App did not confirm current offline storage ownership."); }
    if (signal?.aborted) throw createPrologueError("CANCELLED", "The storage verification was cancelled.");
  };
  let reader: NodeStorageInspection | undefined;
  const close = async (): Promise<void> => {
    try { reader?.close(); }
    catch { throw recoveryCloseFailure(close); }
  };
  try {
    assertCurrent();
    reader = new NodeStorageInspection(storageRoot, keyRoot);
    for (const kind of reader.recordKinds()) {
      let cursor: string | undefined;
      do {
        await setImmediate();
        assertCurrent();
        const page = await reader.list({ kind, limit: 1000, ...(cursor === undefined ? {} : { cursor }) });
        assertCurrent();
        for (const record of page.records) {
          assertCurrent();
          if (record.hasSecureBody) {
            const plaintext = await reader.readSecure(record);
            try { assertCurrent(); } finally { plaintext.fill(0); }
          }
        }
        cursor = page.cursor;
      } while (cursor !== undefined);
    }
    reader.assertStable();
    assertCurrent();
  } catch (error) {
    if (isPrologueError(error)) throw error;
    throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The offline store could not be verified without reconciliation.");
  } finally {
    try { reader?.close(); }
    catch { throw recoveryCloseFailure(close); }
  }
}
