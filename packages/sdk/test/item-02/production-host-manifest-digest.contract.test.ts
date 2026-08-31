import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

import {
  deriveHostManifestDigest,
  validateHostManifest,
} from "../../src/host/manifest.js";

type CapabilityRow = {
  id: string;
  major: number;
  minor: number;
  commandIds: string[];
};

type Fixture = {
  schemaVersion: number;
  hostInstanceId: string;
  platform: string;
  attestationRef: string;
  protocol: { major: number; minor: number };
  expectedDigest: string;
  capabilities: CapabilityRow[];
};

describe("production host manifest digest", () => {
  it("matches CTR canonical bytes used by handshake_v1", async () => {
    const fixture = JSON.parse(
      await readFile(
        new URL("../fixtures/item-02/production-host-manifest-digest-v1.json", import.meta.url),
        "utf8",
      ),
    ) as Fixture;
    const preimage = Object.freeze({
      schemaVersion: fixture.schemaVersion,
      protocol: Object.freeze({
        major: fixture.protocol.major,
        minor: fixture.protocol.minor,
      }),
      hostInstanceId: fixture.hostInstanceId,
      platform: fixture.platform,
      capabilities: fixture.capabilities.map((row) =>
        Object.freeze({
          id: row.id,
          major: row.major,
          minor: row.minor,
          commandIds: Object.freeze([...row.commandIds]),
        }),
      ),
      attestationRef: fixture.attestationRef,
    });
    const digest = deriveHostManifestDigest(preimage);
    expect(digest).toBe(fixture.expectedDigest);
    const manifest = validateHostManifest(
      Object.freeze({
        ...preimage,
        manifestDigest: digest,
      }),
    );
    expect(manifest.manifestDigest).toBe(fixture.expectedDigest);
    expect(manifest.capabilities).toHaveLength(20);
  });
});
