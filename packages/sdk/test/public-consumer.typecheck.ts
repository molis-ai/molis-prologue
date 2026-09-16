import { describe, it } from "vitest";
import {
  createPrologueError,
  isPrologueError,
  type ClockReading,
  type ExactRef,
  type PrologueError,
  type PrologueErrorCode,
  type PrologueHost,
  type ProtocolAdapter,
  type SubagentReport,
  type ToolSpec,
  type WireMessage,
} from "../src/index.js";

/**
 * Named imports from the public root, assigned onto Host clock and
 * protocol-adapter request shapes already used by those signatures.
 */
describe("public consumer can name Host clock and protocol request types", () => {
  it("ClockReading is PrologueHost.readClock's result", () => {
    const clock: ClockReading = { wallTimeMs: 1, monotonicMs: 0 };
    const fromHost: Awaited<ReturnType<PrologueHost["readClock"]>> = clock;
    void fromHost;
  });

  it("ToolSpec and WireMessage are ProtocolAdapter.buildBody inputs", () => {
    type Body = Parameters<ProtocolAdapter["buildBody"]>[0];
    const spec: ToolSpec = {
      name: "read",
      description: "Read a file.",
      parameters: { type: "object", properties: {} },
    };
    const wire: WireMessage = { kind: "text", role: "user", text: "hello" };
    const body: Body = {
      model: "m",
      messages: [{ role: "user", text: "hello" }],
      params: {},
      tools: [spec],
      transcript: [wire],
    };
    void body;
  });

  it("createPrologueError is the public factory for existing codes", () => {
    const error: PrologueError = createPrologueError(
      "CONTEXT_COMPACTION_INVALID",
      "The summary had no body.",
    );
    const named: PrologueError = error;
    void isPrologueError(named);
  });

  it("SubagentReport may carry a historical error code", () => {
    const sessionRef: ExactRef<"session"> = { kind: "session", id: "s", revision: 1 };
    const report: SubagentReport = {
      sessionRef,
      state: "failed",
      summary: "the subagent ended as failed without saying anything",
      refs: [],
      terminal: true,
      error: { code: "EFFECT_RECONCILE_REQUIRED" },
    };
    const code: PrologueErrorCode | undefined = report.error?.code;
    void code;
  });
});
