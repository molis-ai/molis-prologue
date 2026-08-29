import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-01/m3-rc-compile-expected.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-01-045"; cases: readonly { id: string }[] };
const RC_SOURCE = readFileSync(
  new URL("../../../../../scripts/build-sdk-rc.mjs", import.meta.url),
  "utf8",
);
const M3_SOURCE = readFileSync(
  new URL("../../../src/composition/m3-runtime.ts", import.meta.url),
  "utf8",
);

describe("WO-ITEM-01-039 RC compile expected-set", () => {
  it("fixture identity and expected.add leftover-pin", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-045");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "expected-agent-p0",
      "expected-tool-p0",
      "expected-permissions-p0",
      "keep-app-data-p0",
      "source-scan",
    ]);
    expect(RC_SOURCE).toContain('expected.add("agent-p0.js")');
    expect(RC_SOURCE).toContain('expected.add("agent-p0.d.ts")');
    expect(RC_SOURCE).toContain('expected.add("tool-p0.js")');
    expect(RC_SOURCE).toContain('expected.add("tool-p0.d.ts")');
    expect(RC_SOURCE).toContain('expected.add("permissions-p0.js")');
    expect(RC_SOURCE).toContain('expected.add("permissions-p0.d.ts")');
    expect(RC_SOURCE).toContain('expected.add("app-data-p0.js")');
    expect(RC_SOURCE).toContain('expected.add("app-data-p0.d.ts")');
    expect(RC_SOURCE).toContain('expected.add("function-p0.js")');
    expect(RC_SOURCE).toContain('expected.add("model-p0.js")');
    expect(RC_SOURCE).toContain('expected.add("session-p0.js")');
    expect(RC_SOURCE).toContain('expected.add("package-info.js")');
    expect(M3_SOURCE.split("createM3ToolBrokerSourceV1").length - 1).toBe(2);
  });
});
