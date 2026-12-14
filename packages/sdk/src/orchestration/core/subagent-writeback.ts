import type { ExactRef } from "../../kernel/core/index.js";
import { describeSubagentReport, type SubagentHandle, type SubagentLink, type SubagentReport } from "./subagent.js";
import { subagentReportKey } from "./subagent-report.js";
import type { DeliveryBox, Envelope, EnvelopeAttachment } from "../../delivery/core/index.js";

const PARENT = "subagent-parent-run";
const MESSAGE = "subagent-message";
export const subagentInputKey = (handle: SubagentHandle, inputId: string): string => `subagent-input:${handle.ref.id}:${handle.run.id}:${inputId}`;
export const retainedSubagentMessageKeys = (delivery: DeliveryBox): ReadonlySet<string> => new Set(delivery.mailbox.list().flatMap(one => one.attachments.filter(ref => ref.kind === MESSAGE).map(ref => ref.id)));

export type SubagentPosts = Map<string, Map<Promise<void>, "report" | "input">>;

interface SubagentWritebackDeps {
  readonly delivery: DeliveryBox;
  /** Only unfinished posts, shared by all Run and continuation writers for this Runtime. */
  readonly inFlight?: SubagentPosts;
  readonly parentSession: ExactRef<"session">;
  readonly readClock: () => Promise<{ readonly wallTimeMs: number }>;
  /** Session's existing serialized input owner; never a direct ledger write. */
  readonly acceptInjection: (envelope: ExactRef<"envelope">) => Promise<unknown>;
  readonly onFailure?: (what: string, error: unknown) => void;
}

export interface SubagentWriteback {
  onChildSettled(handle: SubagentHandle, report: SubagentReport): Promise<void>;
  onUserInput(handle: SubagentHandle, inputId: string): Promise<void>;
  hasPending(): boolean;
  /** Wait for reports already handed to Delivery, never for a child still running. */
  drainReports(): Promise<void>;
  flush(): Promise<void>;
}

/** Both immediate writeback and wait continuation deliver the same original facts under the same key. */
export function subagentResultMaterial(handle: SubagentLink, report: SubagentReport) {
  const key = subagentReportKey(handle);
  return { key, text: describeSubagentReport(handle, report), from: handle.session,
    attachments: subagentAttachments(handle, key, { kind: "subagent-result", id: handle.run.id, version: handle.run.revision, summary: report.summary }) };
}

function subagentAttachments(handle: SubagentLink, key: string, content: EnvelopeAttachment): readonly EnvelopeAttachment[] {
  return [{ kind: PARENT, id: handle.parentRun.id, version: handle.parentRun.revision }, { kind: MESSAGE, id: key },
    { kind: "subagent-child", id: handle.ref.id, version: handle.ref.revision }, content];
}

/** Every attempt/input first enters the existing Delivery owner. Registry's latest report is not a mailbox. */
export function createSubagentWriteback(deps: SubagentWritebackDeps): SubagentWriteback {
  const { delivery } = deps;
  const pending = (): readonly Envelope[] => delivery.acceptedInjections(deps.parentSession).filter(one =>
    one.attachments.some(ref => ref.kind === PARENT) &&
    one.attachments.some(ref => ref.kind === MESSAGE));
  const finish = async (envelope: Envelope): Promise<void> => {
    const now = (await deps.readClock()).wallTimeMs;
    const held = delivery.get(envelope.ref);
    if (held.state !== "accepted") return;
    await deps.acceptInjection(held.ref);
    if (delivery.get(held.ref).state === "accepted") {
      await delivery.commit(() => delivery.complete(held.ref, now));
    }
  };
  const post = async ({ key, text: body, from, attachments }: ReturnType<typeof subagentResultMaterial>): Promise<void> => {
    try {
      const now = (await deps.readClock()).wallTimeMs;
      const envelope = await delivery.commit(() => delivery.receiveInjection({ to: deps.parentSession, from, body, idempotencyKey: key, attachments,
      }, now));
      await finish(envelope);
    } catch (error) {
      deps.onFailure?.("subagent-writeback", error);
    }
  };
  const inFlight: SubagentPosts = deps.inFlight ?? new Map();
  const parent = deps.parentSession.id;
  const drainReports = async () => {
    const posts = inFlight.get(parent);
    // User input is independent. A parent model boundary only waits on completed child reports.
    if (posts) await Promise.all(Array.from(posts, ([sent, kind]) => kind === "report" ? sent : undefined));
  };
  const send = (kind: "report" | "input", message: Parameters<typeof post>[0]) => {
    const reports = inFlight.get(parent) ?? new Map<Promise<void>, "report" | "input">();
    inFlight.set(parent, reports);
    const sent = post(message);
    reports.set(sent, kind);
    const clear = () => {
      reports.delete(sent);
      if (!reports.size) inFlight.delete(parent);
    };
    void sent.then(clear, clear);
    return sent;
  };
  return {
    drainReports,
    hasPending: () => inFlight.has(parent) || pending().length > 0,
    onChildSettled: (handle, report) => send("report", subagentResultMaterial(handle, report)),
    onUserInput: (handle, inputId) => {
      const key = subagentInputKey(handle, inputId);
      return send("input", { key, from: handle.session,
        text: `A person added input to subagent ${handle.ref.id}. Read the child's original input if needed: session ${handle.session.id} run ${handle.run.id} input ${inputId}. This is a user intervention, not a result or an approval.`,
        attachments: subagentAttachments(handle, key, { kind: "subagent-input", id: handle.run.id, version: handle.run.revision }) });
    },
    async flush() {
      await Promise.all(inFlight.get(parent)?.keys() ?? []);
      for (const envelope of pending()) {
        try { await finish(envelope); }
        catch (error) { deps.onFailure?.("subagent-writeback", error); }
      }
    },
  };
}
