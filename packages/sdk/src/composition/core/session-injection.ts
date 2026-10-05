import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { DeliveryBox } from "../../delivery/core/index.js";
import type { InjectionReceipt, Session } from "../../session/core/index.js";

/** 接受是投递事实；注入提交确认后才完成。补交只走原 Session 写入口。 */
export async function acceptSessionInjection(input: {
  readonly delivery: Pick<DeliveryBox, "get" | "respond" | "complete">;
  readonly session: Pick<Session, "acceptInjected">;
  readonly envelope: ExactRef<"envelope">;
  readonly nowMs: number;
}): Promise<InjectionReceipt> {
  const current = input.delivery.get(input.envelope);
  const accepted = current.state === "delivered" ? input.delivery.respond(current.ref, true, input.nowMs) : current;
  if (accepted.state !== "accepted" && accepted.state !== "completed") {
    throw createPrologueError("DELIVERY_CONFLICT", "Only an accepted injection can be committed to its Session.");
  }
  const receipt = await input.session.acceptInjected({ envelope: accepted.ref, from: accepted.from, text: accepted.body });
  if (accepted.state !== "completed") input.delivery.complete(accepted.ref, input.nowMs);
  return receipt;
}
