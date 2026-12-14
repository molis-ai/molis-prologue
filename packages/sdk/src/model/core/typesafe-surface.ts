import { readReportedUsage, unknownUsage, type UsageLedger } from "./usage.js";
import type { TypeSafeRequest, TypeSafeOutcome, TypeSafeAdapter } from "./typesafe.js";
import type { ExactRef } from "../../kernel/core/index.js";
import type { ModelResponses } from "./model-response.js";
export interface TypeSafeInput extends TypeSafeRequest {
  readonly protocol: "typesafe"; readonly endpoint: string; readonly credentialRef?: ExactRef<"credential">;
  /** Explicitly unauthenticated local model only (no `credentialRef`); the Host validates origin and allowance. */
  readonly auth?: "none"; readonly timeoutMs?: number; readonly signal?: AbortSignal;
}
export interface TypeSafeSurface { evaluate(input: TypeSafeInput): Promise<TypeSafeOutcome> }
export function createTypeSafeSurface(deps: { responses: ModelResponses; adapter: TypeSafeAdapter; usage: UsageLedger; assertReady(): void; maxResponseBytes: number }): TypeSafeSurface {
  return { evaluate(input) { return deps.responses.run(input.signal, async signal => {
    deps.assertReady(); signal.throwIfAborted();
    return deps.responses.paid({
      channel: "model", endpoint: input.endpoint,
      ...(input.credentialRef === undefined ? {} : { credentialRef: input.credentialRef }),
      authScheme: input.auth ?? "bearer", body: deps.adapter.buildBody(input),
      timeoutMs: input.timeoutMs ?? 30_000, maxResponseBytes: deps.maxResponseBytes,
    }, { usage: deps.usage, signal, target: { protocol: input.protocol, model: input.model, endpoint: input.endpoint } }, (body, report) => {
      const value = deps.adapter.readOutcome(new TextDecoder().decode(body.bytes), report);
      return { value, receipt: readReportedUsage(value.usage) ?? unknownUsage() };
    });
  }); } };
}
