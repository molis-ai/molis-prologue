import type { ExactRef } from "../../../kernel/identity.js";
import type {
  CanonicalModelEvent,
  CanonicalModelRequest,
  CanonicalModelResult,
  ProviderCancellationReason,
  ProviderFailure,
  ProviderWireFrame,
  ProviderWireRequest,
} from "../domain/canonical-model.js";
import type { ProviderAdapterDescriptor, ProviderDigest } from "../domain/provider.js";

export interface ProviderStreamState {
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly callId: string;
  readonly phase:
    | "awaiting_response"
    | "streaming"
    | "ended"
    | "failed"
    | "cancelled";
  readonly nextWireSequence: number;
  readonly bufferedBytes: number;
  readonly terminalEventEmitted: boolean;
  readonly stateDigest: ProviderDigest;
}

export interface PreparedProviderCall<
  State extends ProviderStreamState = ProviderStreamState,
> {
  readonly request: ProviderWireRequest;
  readonly state: State;
}

export interface ProviderTransition<
  State extends ProviderStreamState = ProviderStreamState,
> {
  readonly state: State;
  readonly events: readonly CanonicalModelEvent[];
}

export interface ProviderAdapter<
  State extends ProviderStreamState = ProviderStreamState,
> {
  readonly descriptor: Readonly<ProviderAdapterDescriptor>;
  prepare(input: CanonicalModelRequest): PreparedProviderCall<State>;
  consume(frame: ProviderWireFrame, state: State): ProviderTransition<State>;
  cancel(reason: ProviderCancellationReason, state: State): ProviderTransition<State>;
  finalize(state: State): CanonicalModelResult;
  classify(error: unknown): ProviderFailure;
}
