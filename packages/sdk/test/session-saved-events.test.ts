import { expect, it } from "vitest";
import type { ModelEvent } from "../src/index.js";
import { deserializeEvents, serializeEvents } from "../src/session/core/index.js";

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
