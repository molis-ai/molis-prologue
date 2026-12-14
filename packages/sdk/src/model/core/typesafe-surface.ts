import { readReportedUsage, unknownUsage, type UsageLedger } from "./usage.js";
import type { TypeSafeRequest, TypeSafeOutcome, TypeSafeAdapter } from "./typesafe.js";
import type { ExactRef } from "../../kernel/core/index.js";
import type { ModelResponses } from "./model-response.js";
export interface TypeSafeInput extends TypeSafeRequest {
  readonly protocol: string; readonly endpoint: string; readonly credentialRef?: ExactRef<"credential">;
  /** Explicitly unauthenticated local model only (no `credentialRef`); the Host validates origin and allowance. */
  readonly auth?: "none"; readonly timeoutMs?: number; readonly signal?: AbortSignal;
}
export interface TypeSafeSurface { evaluate(input: TypeSafeInput): Promise<TypeSafeOutcome> }
export function createTypeSafeSurface(deps: { responses: ModelResponses; selectAdapter(protocol: string): TypeSafeAdapter; timeoutMs: number; usage: UsageLedger; assertReady(): void; maxResponseBytes: number }): TypeSafeSurface {
  return { evaluate(input) { return deps.responses.run(input.signal, async signal => {
    deps.assertReady(); signal.throwIfAborted();
    const adapter = deps.selectAdapter(input.protocol);
    const body = adapter.buildBody({ model: input.model, state: input.state, questions: input.questions });
    return deps.responses.paid({
      channel: "model", endpoint: input.endpoint,
      ...(input.credentialRef === undefined ? {} : { credentialRef: input.credentialRef }),
      authScheme: input.auth ?? "bearer", body,
      timeoutMs: input.timeoutMs ?? deps.timeoutMs, maxResponseBytes: deps.maxResponseBytes,
    }, { usage: deps.usage, signal, target: { protocol: input.protocol, model: input.model, endpoint: input.endpoint } }, (body, report) => {
      const value = adapter.readOutcome(new TextDecoder().decode(body.bytes), report);
      return { value, receipt: readReportedUsage(value.usage) ?? unknownUsage() };
    });
  }); } };
}
