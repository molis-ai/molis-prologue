import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { DeliveryBox, EnvelopeAttachment } from "../../delivery/core/index.js";
import type { InjectionReceipt, Session, createSessionChildAccess } from "../../session/core/index.js";

type DeliveryEffect = <T>(write: () => T) => Promise<T>;

/** Wait material uses the original Session fence; only bounded Delivery writes hold its lane. */
export function createContinuationMaterial(input: {
  readonly delivery: DeliveryBox;
  readonly sessions: { open(ref: ExactRef<"session">): Promise<Session | undefined> };
  readonly access: Pick<ReturnType<typeof createSessionChildAccess>, "authorize" | "effect">;
  readonly clockMs: () => Promise<number>;
}) {
  return async function material(session: ExactRef<"session">, key: string, text: string, from?: ExactRef<"session">, attachments?: readonly EnvelopeAttachment[]): Promise<void> {
    const current = await input.access.authorize(session);
    const target = await input.sessions.open(session); current();
    if (target === undefined) throw createPrologueError("SESSION_NOT_ACTIVE", "The session that goes on from the wait is gone.");
    const now = await input.clockMs(); current();
    const deliveryEffect: DeliveryEffect = write => input.access.effect(session, async () => {
      current();
      // Even a partial synchronous change has queued writes. Drain them before purge may acquire the lane.
      try { return write(); } finally { await input.delivery.flush(); }
    });
    const delivered = await deliveryEffect(() => {
      const sent = input.delivery.send({ to: session, from: from ?? session, kind: "inject", body: text, idempotencyKey: key, ...(attachments ? { attachments } : {}) }, now);
      return sent.state === "queued" ? input.delivery.markDelivered(sent.ref, now) : sent;
    });
    if (delivered.state === "delivered") {
      await acceptSessionInjection({ delivery: input.delivery, session: target, envelope: delivered.ref, nowMs: now, deliveryEffect });
    }
  };
}

/** 接受是投递事实；注入提交确认后才完成。补交只走原 Session 写入口。 */
export async function acceptSessionInjection(input: {
  readonly delivery: Pick<DeliveryBox, "get" | "respond" | "complete">;
  readonly session: Pick<Session, "acceptInjected">;
  readonly envelope: ExactRef<"envelope">;
  readonly nowMs: number;
  /** Internal wait material only: drain Delivery writes under its captured Session fence, never the Session injection. */
  readonly deliveryEffect?: DeliveryEffect;
}): Promise<InjectionReceipt> {
  const accept = () => {
    const current = input.delivery.get(input.envelope);
    return current.state === "delivered" ? input.delivery.respond(current.ref, true, input.nowMs) : current;
  };
  const accepted = input.deliveryEffect === undefined ? accept() : await input.deliveryEffect(accept);
  if (accepted.state !== "accepted" && accepted.state !== "completed") {
    throw createPrologueError("DELIVERY_CONFLICT", "Only an accepted injection can be committed to its Session.");
  }
  const receipt = await input.session.acceptInjected({ envelope: accepted.ref, from: accepted.from, text: accepted.body });
  if (accepted.state !== "completed") {
    const complete = () => input.delivery.complete(accepted.ref, input.nowMs);
    if (input.deliveryEffect === undefined) complete(); else await input.deliveryEffect(complete);
  }
  return receipt;
}
