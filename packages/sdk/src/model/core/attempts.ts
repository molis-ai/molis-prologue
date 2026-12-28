import {
  armBoundedTimeout, createPrologueError, errorFromUnknown, isSafeHttpStatus,
  type ClockReading, type PrologueError, type RandomSource,
} from "../../kernel/core/index.js";
import {
  bareEndpoint, type ModelAnswer, type ModelAnswerFields, type ModelAttemptFailure, type ModelDispatchAttempt, type ModelNetworkHandle,
  type ModelNetworkPort, type ModelNetworkPrepareInput,
} from "../../host/core/index.js";
import type { WireRequest } from "./adapter.js";
import type { ModelAttemptReceipt, ModelEvent, ModelTarget, StartRunInput } from "./types.js";
import { canSendAgain, decideRetry, DEFAULT_MODEL_TIMEOUT_MS, type RetryPolicy, type RetrySignal } from "./retry.js";
import { dispatchedUsage, mergeUsageSnapshot, Utf8ByteCounter, type UsageLedger, type UsageReceipt } from "./usage.js";

/**
 * 一个地址的来源（协议 + 主机 + 端口，规范写法；默认端口省略，`https://a:443` 与 `https://a` 相同）。认不出来，或协议
 * 没有来源（非 http(s) 的 URL 来源是字符串 `"null"`）就是 `undefined`，不和任何来源相等。`localhost` 与 `127.0.0.1`
 * 是两个不同的来源。
 */
function originOf(endpoint: string): string | undefined {
  try {
    const origin = new URL(endpoint).origin;
    return origin === "null" ? undefined : origin;
  } catch {
    return undefined;
  }
}

/**
 * 这个目标用哪把钥匙（C-02：钥匙只送给它绑着的那个来源）。目标自己给了就用它的；没给时**只有和开始那个目标同一个
 * 来源**（协议 + 主机 + 端口，不看模型名）才沿用开始时那把；来源不同就不带钥匙——那样只有 App 放行的回环或点了名的
 * 主机收，别的 Host 在准备时就拒。`withheld` 说的是「开始时那把钥匙有，但没送给这个来源」，好让失败说得清原因。
 */
export function keyFor(
  target: Pick<ModelTarget, "endpoint" | "credentialRef">,
  start: { readonly endpoint: string; readonly credentialRef?: ModelTarget["credentialRef"] },
): { readonly credentialRef: ModelTarget["credentialRef"]; readonly withheld: boolean } {
  if (target.credentialRef !== undefined) return { credentialRef: target.credentialRef, withheld: false };
  if (start.credentialRef === undefined) return { credentialRef: undefined, withheld: false };
  const same = originOf(target.endpoint) !== undefined && originOf(target.endpoint) === originOf(start.endpoint);
  return same ? { credentialRef: start.credentialRef, withheld: false } : { credentialRef: undefined, withheld: true };
}

export interface ModelRetry {
  readonly policy: RetryPolicy;
  readonly random: RandomSource;
}

/**
 * What the App reads from a provider's answer (its own gateway's headers and error codes), and what it makes of a rejection:
 * whether the same request may be sent again without being billed twice. How long to wait, how often, and what is shown
 * stay with the retry policy here.
 */
export interface ModelAnswerReader {
  /** Which calls it reads: `undefined` reads nothing of that target's answers. */
  fieldsFor(target: ModelAnswerTarget): ModelAnswerFields | undefined;
  /**
   * Called once per send that got response headers, an accepted one included. For a rejection, the return decides whether it may be sent
   * again, in place of what the status code alone would say; without `afterMs` the wait is the provider's `Retry-After` or the
   * policy's own. `undefined` leaves all of that as it is. Throwing means it may not.
   */
  read(answer: ModelAnswer & { readonly callId: string; readonly target: ModelAnswerTarget }): { readonly sendAgain: boolean; readonly afterMs?: number } | undefined | void;
}
/** The target of a send, with the key it uses named by reference only. */
export type ModelAnswerTarget = Readonly<Pick<ModelTarget, "protocol" | "endpoint" | "model"> & { credentialRef?: NonNullable<ModelTarget["credentialRef"]> }>;

type Terminal = Extract<ModelEvent, { type: "completed" | "failed" | "cancelled" | "tripped" }>;
type Switch = Extract<ModelEvent, { type: "fallback" }>;

interface Prepared {
  readonly wired: WireRequest;
  readonly attachments: NonNullable<ModelNetworkPrepareInput["attachments"]>;
  /** Agent attaches its scoped context to the same Host preparation. */
  readonly prepareNetwork?: ModelNetworkPort["prepareModelNetwork"];
  readonly beforeDispatch?: () => Promise<() => void>;
  readonly onDispatched?: () => void;
}

interface Call {
  readonly start: StartRunInput;
  readonly primary: ModelTarget;
  readonly host: ModelNetworkPort;
  readonly usage: UsageLedger;
  readonly budget?: { assertCanDispatch(now: ClockReading): void; record(receipt: UsageReceipt): void };
  readonly retry: ModelRetry | undefined;
  readonly answers?: ModelAnswerReader | undefined;
  readonly now: () => Promise<ClockReading>;
  readonly emit: (event: ModelEvent) => void;
  readonly prepare: (target: ModelTarget, emit: (event: ModelEvent) => void) => Prepared;
  readonly setHandle: (handle: ModelNetworkHandle | undefined) => void;
  readonly afterFrame?: () => void;
  readonly cancelled: () => boolean;
  readonly signal?: AbortSignal | undefined;
  readonly subscribe: (wake: () => void) => () => void;
}

interface CallResult {
  readonly terminal: Terminal;
  readonly callId?: string;
  /** For a model transport failure, observed locally even when Host inspection fails. */
  readonly noAnswerBytes?: boolean;
}

interface AttemptResult extends CallResult {
  /** Only known, pre-output transport failures may advance the chain. */
  readonly retrySignal?: RetrySignal & { readonly failure: ModelAttemptFailure };
  readonly skipWait?: boolean;
}

function failureFacts(error: PrologueError, signal: RetrySignal): ModelAttemptFailure {
  return Object.freeze({
    code: error.code, ...(isSafeHttpStatus(error.status) && { status: error.status }),
    dispatched: signal.dispatched, retryable: signal.retryable || error.retryable === true, unanswered: signal.unanswered === true,
  });
}

/** Local gates apply to the Run itself. Changing provider cannot authorize it. */
function localRejection(code: string): boolean {
  return code.startsWith("MEMORY_") || code === "SOURCE_REVISION_REVOKED" || ["CONTEXT_BUDGET_EXCEEDED",
    "CONTEXT_SOURCE_MISSING", "STORAGE_CONFLICT", "EFFECT_NOT_AUTHORIZED", "SKILL_NOT_FOUND", "RESOURCE_NOT_PUBLISHED",
    "RESOURCE_EXPIRED", "RESOURCE_LINEAGE_BROKEN", "AGENT_BUDGET_EXCEEDED", "MODEL_BUDGET_EXCEEDED", "RUNTIME_OPTIONS_INVALID"].includes(code);
}

function networkError(error: PrologueError): PrologueError {
  if (localRejection(error.code) || error.code === "CANCELLED" || error.code === "MODEL_HTTP_ERROR" ||
      error.code === "MODEL_NOT_FOUND" || error.code === "MODEL_NETWORK_FAILED") return error;
  return createPrologueError("MODEL_NETWORK_FAILED", error.safeMessage, error.reason ? { reason: error.reason } : undefined);
}

async function assertBudget(call: Call): Promise<void> {
  call.usage.assertCanDispatch();
  if (call.budget) call.budget.assertCanDispatch(await call.now());
}

/** A cancelled wait must not consume the remaining Retry-After interval. */
function wait(call: Call, ms: number): Promise<void> {
  if (ms <= 0 || call.cancelled() || call.signal?.aborted) return Promise.resolve();
  return new Promise(resolve => {
    let unsubscribe: (() => void) | undefined;
    const finish = () => {
      disarm();
      call.signal?.removeEventListener("abort", finish);
      unsubscribe?.();
      resolve();
    };
    const disarm = armBoundedTimeout(ms, finish);
    call.signal?.addEventListener("abort", finish, { once: true });
    unsubscribe = call.subscribe(() => { if (call.cancelled()) finish(); });
  });
}

/** One owner for the retry budget, switching rule and dispatch order of a logical model call. */
export async function sendModelAttempts(call: Call): Promise<CallResult & { target: ModelTarget }> {
  const targets = [call.primary, ...(call.start.fallback ?? [])];
  const timeoutMs = call.start.timeoutMs ?? DEFAULT_MODEL_TIMEOUT_MS;
  const idleTimeoutMs = call.start.idleTimeoutMs;
  let sequence = 0;
  let previousFailure: ModelAttemptFailure | undefined;
  let pendingSwitch: Switch | undefined;
  const announceSwitch = (callId?: string) => {
    if (!pendingSwitch) return;
    call.emit({ ...pendingSwitch, ...(callId !== undefined && { callId }) });
    pendingSwitch = undefined;
  };
  for (let index = 0; ; index++) {
    const target = targets[index]!;
    let started: number | undefined;
    let ready: ReturnType<typeof prepareTarget> | undefined;
    for (let attempt = 1; ; attempt++) {
      if (call.cancelled()) return { target, terminal: { type: "cancelled" } };
      const kind = attempt > 1 ? "retry" : index === 0 ? "first" : "fallback";
      const route: "primary" | "fallback" = index === 0 ? "primary" : "fallback";
      const fallbackIndex = index === 0 ? undefined : index - 1;
      let result: AttemptResult;
      try {
        await assertBudget(call);
        sequence++;
        ready ??= prepareTarget(call, target);
        if (call.retry && started === undefined) started = (await call.now()).monotonicMs;
        if (call.cancelled()) return { target, terminal: { type: "cancelled" } };
        result = await sendOnce(call, target, ready, timeoutMs, idleTimeoutMs, sequence, kind, route, fallbackIndex, previousFailure, announceSwitch);
      } catch (error) {
        const failure = errorFromUnknown(error);
        const unsent = { dispatched: false, retryable: false, retryAfterMs: undefined };
        result = { terminal: { type: "failed", error: failure },
          ...(!ready && failure.code === "MODEL_NOT_FOUND" && { skipWait: true,
            retrySignal: { ...unsent, failure: failureFacts(failure, unsent) } }) };
      } finally {
        call.setHandle(undefined);
      }
      if (call.cancelled()) return { target, terminal: { type: "cancelled" } };
      const { terminal, retrySignal } = result;
      if (terminal.type !== "failed" || terminal.error.code === "EFFECT_NOT_AUTHORIZED") return { target, ...result };
      const error = terminal.error;
      const canAdvance = retrySignal && canSendAgain(retrySignal);
      previousFailure = retrySignal?.failure;
      if (canAdvance && call.retry && started !== undefined && !result.skipWait) {
        try {
          const now = await call.now();
          if (call.cancelled()) return { target, terminal: { type: "cancelled" } };
          const decision = decideRetry({
            ...call.retry, attempt, signal: retrySignal, remainingMs: timeoutMs - (now.monotonicMs - started),
          });
          if (decision.kind === "retry") {
            await assertBudget(call);
            const retryAtMs = (await call.now()).wallTimeMs + decision.waitMs;
            if (call.cancelled()) return { target, terminal: { type: "cancelled" } };
            const { status } = retrySignal.failure;
            call.emit({ type: "retry-waiting", model: target.model, attempt, waitMs: decision.waitMs, retryAtMs,
              reason: status === 429 ? "rate-limited" : retrySignal.dispatched ? "unavailable" : "not-sent",
              why: error.safeMessage, ...(status !== undefined && { status }) });
            await wait(call, decision.waitMs);
            continue;
          }
        } catch (cause) {
          if (call.cancelled()) return { target, terminal: { type: "cancelled" } };
          announceSwitch();
          return { target, terminal: { type: "failed", error: errorFromUnknown(cause) } };
        }
      }
      // Only leaving an unsent target can settle the switch without a callId.
      announceSwitch();
      const next = canAdvance && targets[index + 1];
      if (!next) return { target, ...result };
      pendingSwitch = { type: "fallback", from: target.model, to: next.model, why: error.safeMessage };
      break;
    }
  }
}

/** What the App makes of a rejection. Only a plain yes sends the request again. */
function readAnswer(reader: ModelAnswerReader | undefined, answer: Parameters<ModelAnswerReader["read"]>[0]): { readonly sendAgain: boolean; readonly afterMs?: number } | undefined {
  try {
    const said = reader?.read(Object.freeze(answer));
    if (!said || answer.status < 400) return undefined;
    const { sendAgain, afterMs } = said;
    return { sendAgain: sendAgain === true, ...(typeof afterMs === "number" && Number.isFinite(afterMs) && afterMs >= 0 && { afterMs }) };
  } catch { return answer.status < 400 ? undefined : { sendAgain: false }; }
}

/** A retry can only follow zero response bytes. Keep the exact prompt, tools and untouched parser
 * together for the entire target. Switching protocols always starts with a new preparation. */
function prepareTarget(call: Call, target: ModelTarget) {
  const response: {
    callId?: string;
    terminal?: Terminal;
    reportedModel?: string;
    usage?: UsageReceipt;
  } = {};
  const prepared = call.prepare(target, event => {
    if (event.type === "failed" || event.type === "completed" || event.type === "cancelled" || event.type === "tripped") {
      response.terminal = event;
      return;
    }
    if (event.type === "usage") {
      response.usage = mergeUsageSnapshot(response.usage, event.receipt);
      call.emit({ type: "usage", ...(response.callId !== undefined && { callId: response.callId }), receipt: response.usage });
    } else if (event.type === "model-reported" && response.callId) {
      response.reportedModel = event.model;
      call.emit({ ...event, callId: response.callId });
    } else call.emit(event);
  });
  return { prepared, response };
}

/** Each try has a fresh handle. Only the Host can establish that it went out. */
async function sendOnce(call: Call, target: ModelTarget, ready: ReturnType<typeof prepareTarget>,
  timeoutMs: number, idleTimeoutMs: number | undefined, sequence: number, kind: ModelDispatchAttempt["kind"],
  route: "primary" | "fallback", fallbackIndex: number | undefined,
  previousFailure: ModelAttemptFailure | undefined, announceSwitch: (callId: string) => void): Promise<AttemptResult> {
  let handle: ModelNetworkHandle | undefined;
  let open = true;
  const frames = new Utf8ByteCounter();
  const { prepared, response } = ready;
  const { wired } = prepared;
  const { credentialRef, withheld } = keyFor(target, call.start);
  const answering: ModelAnswerTarget = Object.freeze({ protocol: target.protocol, endpoint: bareEndpoint(target.endpoint), model: target.model,
    ...(credentialRef !== undefined && { credentialRef: Object.freeze({ ...credentialRef }) }) });
  const answerFields = call.answers?.fieldsFor(answering);
  const request: ModelNetworkPrepareInput = {
    channel: "model", endpoint: target.endpoint, ...(credentialRef !== undefined && { credentialRef }),
    body: wired.body, attachments: prepared.attachments, timeoutMs,
    ...(idleTimeoutMs !== undefined && { idleTimeoutMs }),
    ...(answerFields && { answerFields }),
    authScheme: credentialRef === undefined ? "none" : wired.authScheme, extraHeaders: wired.extraHeaders,
  };
  let confirmed = false;
  const confirm = () => {
    if (confirmed || !handle) return;
    confirmed = true;
    announceSwitch(handle.id);
    prepared.onDispatched?.();
  };
  let outcome: "completed" | "cancelled" | undefined;
  let failure: PrologueError | undefined;
  let authorized = false;
  try {
    handle = await (prepared.prepareNetwork ? prepared.prepareNetwork(request) : call.host.prepareModelNetwork(request));
    response.callId = handle.id;
    call.setHandle(handle);
    if (call.cancelled()) {
      await call.host.cancelModelNetwork(handle);
      return { terminal: { type: "cancelled" } };
    }
    const modelAttempt: ModelDispatchAttempt = Object.freeze({
      callId: handle.id, sequence, kind, route,
      ...(fallbackIndex !== undefined && { fallbackIndex }),
      target: Object.freeze({ protocol: target.protocol, endpoint: bareEndpoint(target.endpoint), model: target.model }),
      ...(previousFailure && { previousFailure }),
    });
    outcome = await call.host.executeModelNetwork({
      handle, modelAttempt,
      ...(prepared.beforeDispatch && { beforeDispatch: async () => {
        const check = await prepared.beforeDispatch!();
        return () => { check(); authorized = true; };
      } }),
      onDispatched: confirm,
      onFrame: chunk => {
        if (!open || !chunk.length) return;
        confirm();
        frames.push(chunk);
        wired.parser.push(chunk);
        call.afterFrame?.();
      },
    });
  } catch (error) {
    failure = errorFromUnknown(error);
  } finally {
    open = false;
  }
  const receivedBytes = frames.bytes > 0;
  const inspected = handle && (answerFields || outcome !== "completed")
    ? await call.host.inspectModelNetwork(handle).catch(() => undefined) : undefined;
  // A Host that does not know `answerFields` (an older native shell) hands over nothing: the App was not asked, so it did not say yes.
  const said = !handle || !answerFields ? undefined
    : inspected?.answer ? readAnswer(call.answers, { ...inspected.answer, callId: handle.id, target: answering })
      : failure?.code === "MODEL_HTTP_ERROR" ? { sendAgain: false } : undefined;
  // A failed inspection cannot turn a pre-send refusal into a billable request or a retry permit.
  const possiblySent = authorized && !(failure && localRejection(failure.code));
  const dispatched = !!handle && (outcome === "completed" || receivedBytes || (inspected?.dispatched ?? possiblySent));
  const idleTimedOut = inspected?.idleTimedOut === true || failure?.reason === "idle-timeout";
  const cancelled = !idleTimedOut && (call.cancelled() || outcome === "cancelled" || failure?.code === "CANCELLED");
  const keylessRefused = !handle && !credentialRef && failure?.code === "MODEL_NETWORK_FAILED";
  if (keylessRefused && withheld) {
    failure = createPrologueError("MODEL_NETWORK_FAILED",
      `"${target.model}" has no key of its own, and this run's key is only sent to the endpoint it started with; ` +
      "this target does not take keyless calls, so nothing was sent. Give this target its own credentialRef.");
  } else if (idleTimedOut && failure?.reason !== "idle-timeout") {
    failure = createPrologueError("MODEL_NETWORK_FAILED",
      failure?.safeMessage ?? "The model stream timed out while idle.",
      { reason: "idle-timeout" });
  }
  const signal: RetrySignal = { dispatched, unanswered: inspected?.unanswered === true, ...(said
    ? { retryable: said.sendAgain, retryAfterMs: said.afterMs ?? inspected?.retryAfterMs }
    : { retryable: inspected?.retryable === true, retryAfterMs: inspected?.retryAfterMs }) };
  const transportFailure = failure && !cancelled && !localRejection(failure.code);
  if (dispatched) confirm();
  try {
    // A Run can halt after the Host received the full response. Flush its last tool call
    // for Agent to mark interrupted, while cancellation still wins settlement below.
    if (outcome !== undefined) wired.parser.finish(outcome);
    else if (cancelled) wired.parser.finish("cancelled");
    else if (receivedBytes && failure) wired.parser.fail(networkError(failure));
  } catch (error) {
    response.terminal = { type: "failed", error: errorFromUnknown(error) };
  }
  const { reportedModel, usage } = response;
  let terminal = response.terminal;
  if (cancelled) terminal = { type: "cancelled" };
  else if (failure) terminal = { type: "failed", error: networkError(failure) };
  terminal ??= { type: "failed", error: createPrologueError("MODEL_NETWORK_FAILED", "The model call ended without a terminal event.") };
  // Preserve preparation codes (e.g. NETWORK_RESOLVE_FAILED) for authorization even when the
  // public Run terminal historically groups them under MODEL_NETWORK_FAILED.
  const result = terminal.type === "failed"
    ? { outcome: "failed" as const, failure: failureFacts(!handle && failure ? failure : terminal.error, signal) }
    : { outcome: terminal.type === "cancelled" ? "cancelled" as const : "completed" as const };
  if (dispatched && handle) {
    const attempt: ModelAttemptReceipt = { sequence, kind, protocol: target.protocol, model: target.model,
      ...(reportedModel !== undefined && { reportedModel }), ...result };
    const raw = dispatchedUsage(usage, wired.body.byteLength, frames.bytes);
    const atMs = await call.now().then(now => now.wallTimeMs, () => undefined);
    let receipt: UsageReceipt;
    try {
      receipt = call.usage.record(raw, atMs, target);
    } catch (error) {
      // An unavailable usage ledger must never fabricate a receipt or cause another send.
      if (call.budget) throw error;
      return { terminal };
    }
    call.budget?.record(receipt);
    call.emit({ type: "usage-recorded", callId: handle.id, receipt, attempt });
  }
  const skipWait = keylessRefused || failure?.code === "MODEL_NOT_FOUND" ||
    (!handle && (failure?.code === "NETWORK_TARGET_DENIED" || failure?.code === "NETWORK_CHANNEL_DENIED"));
  return { terminal, ...(handle && { callId: handle.id }),
    ...(transportFailure && { noAnswerBytes: !receivedBytes }),
    ...(transportFailure && !receivedBytes && (!handle || inspected) && result.outcome === "failed" &&
      { retrySignal: { ...signal, failure: result.failure }, skipWait }) };
}
