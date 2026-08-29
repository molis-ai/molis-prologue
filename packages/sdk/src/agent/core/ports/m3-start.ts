import type { AgentResolutionError, AgentResolutionReceiptV1 } from "../domain/resolution-receipt.js";
import type { M3StartBootstrapRequestV1 } from "../domain/m3-start.js";

export type { M3StartBootstrapRequestV1 };

export type M3StartPrepareResultV1 =
  | Readonly<{ status: "prepared"; bootstrap: M3StartBootstrapRequestV1 }>
  | Readonly<{ status: "rejected"; error: AgentResolutionError }>;

export type M3StartSourceV1 = Readonly<{
  prepare(input: unknown): Promise<M3StartPrepareResultV1>;
}>;

export type { AgentResolutionReceiptV1 };
