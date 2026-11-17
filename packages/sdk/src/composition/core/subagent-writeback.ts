import type { ExactRef } from "../../kernel/core/index.js";
import { describeSubagentReport, subagentReportKey, type SubagentHandle, type SubagentReport } from "../../orchestration/core/index.js";
import type { DeliveryBox, Envelope } from "../../delivery/core/index.js";

const PARENT = "subagent-parent-run";
const MESSAGE = "subagent-message";
export const subagentInputKey = (handle: SubagentHandle, inputId: string): string => `subagent-input:${handle.ref.id}:${handle.run.id}:${inputId}`;
export const retainedSubagentMessageKeys = (delivery: DeliveryBox): ReadonlySet<string> => new Set(delivery.list().flatMap(one => one.attachments.filter(ref => ref.kind === MESSAGE).map(ref => ref.id)));

interface SubagentWritebackDeps {
  readonly delivery: DeliveryBox;
  readonly parentSession: ExactRef<"session">;
  readonly readClock: () => Promise<{ readonly wallTimeMs: number }>;
  /** Session's existing serialized input owner; never a direct ledger write. */
  readonly acceptInjection: (envelope: ExactRef<"envelope">) => Promise<unknown>;
  readonly onFailure?: (what: string, error: unknown) => void;
}

export interface SubagentWriteback {
  onChildSettled(handle: SubagentHandle, report: SubagentReport): Promise<void>;
  onUserInput(handle: SubagentHandle, inputId: string): Promise<void>;
  flush(): Promise<void>;
}

/** Every attempt/input first enters the existing Delivery owner. Registry's latest report is not a mailbox. */
export function createSubagentWriteback(deps: SubagentWritebackDeps): SubagentWriteback {
  const { delivery } = deps;
  const pending = (): readonly Envelope[] => delivery.list({ to: deps.parentSession }).filter(one =>
    one.kind === "inject" && ["queued", "delivered", "accepted"].includes(one.state) &&
    one.attachments.some(ref => ref.kind === PARENT) &&
    one.attachments.some(ref => ref.kind === MESSAGE));
  const finish = async (envelope: Envelope): Promise<void> => {
    const now = (await deps.readClock()).wallTimeMs;
    let held = delivery.get(envelope.ref);
    if (held.state === "queued") held = delivery.markDelivered(held.ref, now);
    if (!["delivered", "accepted"].includes(held.state)) return;
    await deps.acceptInjection(held.ref);
    if (delivery.get(held.ref).state === "accepted") delivery.complete(held.ref, now);
    await delivery.flush();
  };
  const post = async (handle: SubagentHandle, key: string, body: string): Promise<void> => {
    try {
      const now = (await deps.readClock()).wallTimeMs;
      const envelope = delivery.receiveInjection({ to: deps.parentSession, from: handle.session, body, idempotencyKey: key,
        attachments: [{ kind: PARENT, id: handle.parentRun.id, version: handle.parentRun.revision }, { kind: MESSAGE, id: key }],
      }, now);
      await delivery.flush();
      await finish(envelope);
    } catch (error) {
      deps.onFailure?.("subagent-writeback", error);
    }
  };
  return {
    onChildSettled: (handle, report) => post(handle, subagentReportKey(handle), describeSubagentReport(handle, report)),
    onUserInput: (handle, inputId) => post(handle, subagentInputKey(handle, inputId),
      `A person added input to subagent ${handle.ref.id}. Read the child's original input if needed: session ${handle.session.id} run ${handle.run.id} input ${inputId}. This is a user intervention, not a result or an approval.`),
    async flush() {
      for (const envelope of pending()) {
        try { await finish(envelope); }
        catch (error) { deps.onFailure?.("subagent-writeback", error); }
      }
    },
  };
}
