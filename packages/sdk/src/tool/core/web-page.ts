import type { ModelNetworkPort } from "../../host/core/index.js";
import { awaitWhileActive, createPrologueError, type PrologueError } from "../../kernel/core/index.js";

type PageBudget =
  | { readonly maxBytes: number }
  | { readonly indexChars: number };

/** Web reads have no credential or custom headers. The Host owns URL and redirect policy.
 * Indexing can use a partial document. A tool result must never claim a partial page is the original. */
export async function fetchWebPage(
  host: Pick<ModelNetworkPort, "prepareModelNetwork" | "executeModelNetwork" | "cancelModelNetwork">,
  url: string,
  budget: PageBudget,
  timeoutMs: number,
  signal?: AbortSignal,
  assertCurrent?: () => void,
): Promise<{ readonly text: string; readonly truncated: boolean }> {
  const cancelled = () => createPrologueError("CANCELLED", "The page request was cancelled.");
  if (signal?.aborted) throw cancelled();
  const handle = await awaitWhileActive(host.prepareModelNetwork({
    channel: "web", method: "GET", endpoint: url, body: new Uint8Array(0), timeoutMs, authScheme: "none",
  }), signal, late => host.cancelModelNetwork(late)).catch(error => {
    if (signal?.aborted) throw cancelled();
    throw error;
  });
  let stopping: Promise<void> | undefined;
  const stop = () => { stopping ??= host.cancelModelNetwork(handle).catch(() => undefined); };
  let text = "";
  let bytes = 0;
  let truncated = false;
  let failure: PrologueError | undefined;
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const nonText = () => {
    failure = createPrologueError("MODEL_RESPONSE_INVALID", "The web page was not UTF-8 text.");
    stop();
  };
  const append = (chunk: string, size?: number) => {
    if (stopping || signal?.aborted) return;
    if (chunk.includes("\0")) { nonText(); return; }
    if ("indexChars" in budget) {
      if (text.length + chunk.length > budget.indexChars) {
        let take = budget.indexChars - text.length;
        const unit = chunk.charCodeAt(take - 1);
        if (unit >= 0xd800 && unit <= 0xdbff) take--;
        text += chunk.slice(0, take);
        truncated = true;
      }
    } else {
      bytes += size ?? new TextEncoder().encode(chunk).byteLength;
      if (bytes > budget.maxBytes) {
        failure = createPrologueError("RESOURCE_LIMIT_EXCEEDED", "The page is too large for both the observation and full resource storage.");
      }
    }
    if (truncated || failure) stop();
    else text += chunk;
  };
  const decode = (chunk?: Uint8Array) => {
    if (stopping || signal?.aborted) return;
    let decoded: string;
    try { decoded = decoder.decode(chunk, { stream: chunk !== undefined }); }
    catch { nonText(); return; }
    append(decoded, chunk?.byteLength ?? 0);
  };
  signal?.addEventListener("abort", stop, { once: true });
  try {
    if (signal?.aborted) { stop(); throw cancelled(); }
    if (assertCurrent) {
      try { assertCurrent(); } catch (error) { stop(); throw error; }
    }
    const status = await awaitWhileActive(host.executeModelNetwork({
      handle,
      ...(assertCurrent && { beforeDispatch: async () => assertCurrent }),
      onResponse(info) {
        // A full-page GET cannot use a server-selected range as a complete document.
        if (info.status < 200 || info.status >= 300 || info.status === 206) {
          failure = createPrologueError("MODEL_NETWORK_FAILED", `The web page returned HTTP ${info.status}.`);
          stop();
          return;
        }
        const mime = info.contentType?.split(";", 1)[0]?.trim().toLowerCase();
        // Missing labels and generic downloads may still contain ordinary text. The stream
        // decoder decides those cases. Explicit binary formats do not go into the index.
        if (mime && !mime.endsWith("+xml") && (/^(image|audio|video|font)\//.test(mime) || mime === "application/pdf")) nonText();
      },
      onFrame: chunk => append(chunk),
      onBytes: decode,
    }), signal).catch(error => {
      if (!stopping && !signal?.aborted) throw error;
      return "cancelled";
    });
    if (signal?.aborted) throw cancelled();
    decode();
    if (failure) throw failure;
    if (status === "cancelled" && !truncated) throw cancelled();
    return { text, truncated };
  } finally {
    signal?.removeEventListener("abort", stop);
    if (stopping && !signal?.aborted) await stopping;
  }
}
