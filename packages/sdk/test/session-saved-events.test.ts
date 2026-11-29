import { expect, it } from "vitest";
import { createRuntime, type ModelEvent } from "../src/index.js";
import { buildExport, deserializeEvents, readExport, serializeEvents } from "../src/session/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const cost = { recallerCalls: 0, directoryEntries: 2, directoryEnumerations: 1, directoryTraversal: "bounded" as const, metadataReads: 2,
  bodyReads: 1, recordsScanned: 2, candidatesExposed: 1, complete: true };
const recalled = (elapsedMs?: number): ModelEvent => ({ type: "memory-recalled", method: "recall", segmentation: "given", injected: [{ id: "m1", version: 1 }],
  omitted: [], unavailable: [], retrieval: { receiptId: "r1", outcome: "ready", cost: { ...cost, ...(elapsedMs === undefined ? {} : { elapsedMs }) } } });

it("a saved or exported Run leaves out the measured recall time, so the same Run saves the same bytes", () => {
  const live = [recalled(0.44), recalled(2.33)], again = [recalled(0.45), recalled(2.36)];
  const saved = serializeEvents(live);
  expect(saved).not.toContain("elapsedMs");
  expect(saved).toBe(serializeEvents(again));
  expect(deserializeEvents(saved)).toEqual([recalled(), recalled()]);
  // The live events keep it: only the saved copy is shaped.
  expect(live.map(event => event.type === "memory-recalled" ? event.retrieval?.cost?.elapsedMs : undefined)).toEqual([0.44, 2.33]);
});

it("every other part of a recall event is saved as it was", () => {
  const event = recalled(1);
  const [back] = deserializeEvents(serializeEvents([event]));
  expect(back).toEqual({ ...event, retrieval: { receiptId: "r1", outcome: "ready", cost } });
});

it("an export made in the same process leaves it out too, so the package does not depend on a restart", () => {
  const exported = buildExport({ sessionId: "s1", runs: [{ runId: "r1", events: [recalled(0.44)] }] });
  const again = buildExport({ sessionId: "s1", runs: [{ runId: "r1", events: [recalled(2.36)] }] });
  expect(JSON.stringify(exported)).not.toContain("elapsedMs");
  expect(exported.digest).toBe(again.digest);
  // After a restart the same Run is read back from disk, which already has no elapsedMs: same package.
  const restarted = buildExport({ sessionId: "s1", runs: [{ runId: "r1", events: deserializeEvents(serializeEvents([recalled(0.44)])) }] });
  expect(restarted).toEqual(exported);
});

it("a Run saved by an older SDK still reads back: its retired input-acknowledgement events are dropped, the rest is kept", () => {
  const steerRead: ModelEvent = { type: "steer-read", steerIds: ["steer-1"], callId: "call-1" };
  const saved = JSON.stringify({
    formatVersion: (JSON.parse(serializeEvents([])) as { formatVersion: unknown }).formatVersion,
    events: [
      steerRead,
      { type: "inputs-acknowledged", callId: "call-1", items: [{ steerId: "steer-1", treatment: "noted", targets: [], impacts: [] }] },
      { type: "model-response-repair", reason: "input-unacknowledged" },
      { type: "model-response-repair", reason: "stop-held" },
      { type: "completed" },
    ],
  });
  expect(deserializeEvents(saved)).toEqual([steerRead, { type: "model-response-repair", reason: "stop-held" }, { type: "completed" }]);
  // Anything else unknown still makes the ledger unreadable: only the named retired events are let go.
  expect(() => deserializeEvents(saved.replace('"stop-held"', '"made-up"'))).toThrow(expect.objectContaining({ code: "RUN_NOT_REPLAYABLE" }));
});

it("an export package from an older SDK imports without its retired events: replay and re-export in the same process never see them", async () => {
  const steerRead: ModelEvent = { type: "steer-read", steerIds: ["steer-1"], callId: "call-1" };
  const retired = [
    { type: "inputs-acknowledged", callId: "call-1", items: [{ steerId: "steer-1", treatment: "noted", targets: [], impacts: [] }] },
    { type: "model-response-repair", reason: "input-unacknowledged" },
  ] as unknown as ModelEvent[];
  const pkg = buildExport({ sessionId: "s-old", runs: [{ runId: "r-old", events: [steerRead, ...retired, { type: "completed" }] }] });
  // Reading a package is idempotent: it is checked as the current events but returned unchanged; import adopts the current ones.
  expect(readExport(readExport(pkg))).toEqual(readExport(pkg));

  const runtime = await createRuntime({ app: { appId: "prologue.saved-events", appVersion: "0.1.0" }, host: createMemoryHost(), preset: "local-agent", network: { model: true } });
  try {
    const imported = await runtime.sessions.import(JSON.parse(JSON.stringify(pkg)));
    const [run] = await imported.terminalRuns();
    const seen = JSON.stringify([await imported.replay(run!), await imported.exportPackage()]);
    expect(seen).not.toContain("inputs-acknowledged");
    expect(seen).not.toContain("input-unacknowledged");
    expect(await imported.replay(run!)).toEqual([steerRead, { type: "completed" }]);
  } finally {
    await runtime.shutdown();
  }
});
