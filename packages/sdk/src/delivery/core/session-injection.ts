import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { DeliveryBox, Envelope, EnvelopeAttachment, WaitNoticeSource } from "./envelope.js";
import { sessionCommands, type InjectionReceipt, type Session, type createSessionChildAccess } from "../../session/core/index.js";

type DeliveryEffect = (write: () => Envelope) => Promise<Envelope>;

/** Wait material uses the original Session fence; only bounded Delivery writes hold its lane. */
export function createContinuationMaterial(input: {
  readonly delivery: DeliveryBox;
  readonly sessions: { open(ref: ExactRef<"session">): Promise<Session | undefined> };
  readonly access: Pick<ReturnType<typeof createSessionChildAccess>, "authorize" | "effect">;
  readonly clockMs: () => Promise<number>;
}) {
  return async function material(session: ExactRef<"session">, key: string, text: string, from?: ExactRef<"session">, attachments?: readonly EnvelopeAttachment[], waitNotice?: WaitNoticeSource): Promise<void> {
    const current = await input.access.authorize(session);
    const target = await input.sessions.open(session); current();
    if (target === undefined) throw createPrologueError("SESSION_NOT_ACTIVE", "The session that goes on from the wait is gone.");
    const now = await input.clockMs(); current();
    const deliveryEffect: DeliveryEffect = write => input.access.effect(session, async () => {
      current();
      // Even a partial synchronous change has queued writes. Drain them before purge may acquire the lane.
      return input.delivery.commit(write);
    });
    const delivered = await deliveryEffect(() => {
      const sent = input.delivery.send({ to: session, from: from ?? session, kind: "inject", body: text, idempotencyKey: key, ...(waitNotice && { waitNotice }), ...(attachments ? { attachments } : {}) }, now);
      return sent.state === "queued" ? input.delivery.markDelivered(sent.ref, now) : sent;
    });
    // An accepted child report is repaired by SubagentWriteback.flush at Run
    // admission. A wait notice has no other writer and must be retried here.
    if (delivered.state === "delivered" || (waitNotice && delivered.state === "accepted")) {
      await acceptSessionInjection({ delivery: input.delivery, session: target, envelope: delivered.ref, nowMs: now, deliveryEffect });
    }
  };
}

/** 接受是投递事实；注入提交确认后才完成。补交只走原 Session 写入口。 */
export async function acceptSessionInjection(input: {
  readonly delivery: Pick<DeliveryBox, "get" | "respond" | "complete" | "commit">;
  readonly session: Session;
  readonly envelope: ExactRef<"envelope">;
  readonly nowMs: number;
  /** Internal wait material only: drain Delivery writes under its captured Session fence, never the Session injection. */
  readonly assertCurrent?: () => void;
  readonly deliveryEffect?: DeliveryEffect;
}): Promise<InjectionReceipt> {
  const accept = () => {
    input.assertCurrent?.();
    const current = input.delivery.get(input.envelope);
    return current.state === "queued" || current.state === "delivered" ? input.delivery.respond(current.ref, true, input.nowMs, undefined, input.assertCurrent) : current;
  };
  const commit = input.deliveryEffect ?? ((write: () => Envelope) => input.delivery.commit(write));
  const accepted = await commit(accept);
  if (accepted.state !== "accepted" && accepted.state !== "completed") {
    throw createPrologueError("DELIVERY_CONFLICT", "Only an accepted injection can be committed to its Session.");
  }
  const receipt = await sessionCommands(input.session).acceptInjected({ envelope: accepted.ref, from: accepted.from, text: accepted.body }, input.assertCurrent);
  if (accepted.state !== "completed") {
    const complete = () => {
      // Starting a run can repair this same accepted envelope while the
      // original delivery is awaiting the Session commit.
      const current = input.delivery.get(accepted.ref);
      return current.state === "completed" ? current : input.delivery.complete(accepted.ref, input.nowMs, undefined, input.assertCurrent);
    };
    await commit(complete);
  }
  return receipt;
}
