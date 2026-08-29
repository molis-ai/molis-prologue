import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-01/m3-clean-consumer-execution.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-01-046"; cases: readonly { id: string }[] };
const CONSUMER_SOURCE = readFileSync(
  new URL("../../../../../scripts/test-clean-consumer.mjs", import.meta.url),
  "utf8",
);
const M3_SOURCE = readFileSync(
  new URL("../../../src/composition/m3-runtime.ts", import.meta.url),
  "utf8",
);

describe("WO-ITEM-01-040 clean-consumer execution-set", () => {
  it("fixture identity and leftover-pin join", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-046");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "no-four-key-join",
      "implemented-filter-join",
      "source-scan",
    ]);
    expect(CONSUMER_SOURCE).not.toContain(
      "`${PACKAGE_NAME}\\0${FUNCTION_SPECIFIER}\\0${MODEL_SPECIFIER}\\0${SESSION_SPECIFIER}`",
    );
    expect(CONSUMER_SOURCE).toContain("EXPECTED_SPECIFIERS.filter(isImplementedSpecifier).join(\"\\0\")");
    expect(M3_SOURCE.split("createM3ToolBrokerSourceV1").length - 1).toBe(2);
  });
});
