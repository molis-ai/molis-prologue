export interface TypeSafeRequest { readonly model: string; readonly state: string; readonly questions: Readonly<Record<string, unknown>> }
export interface TypeSafeOutcome { readonly model?: string; readonly answers: Readonly<Record<string, unknown>>; readonly usage?: { readonly input_tokens?: number; readonly output_tokens?: number }; readonly [key: string]: unknown }
export interface TypeSafeAdapter {
  readonly protocol: string;
  buildBody(input: TypeSafeRequest): Uint8Array;
  readOutcome(body: string, reportUsage?: (receipt: import("./usage.js").UsageReceipt) => void): TypeSafeOutcome;
}
