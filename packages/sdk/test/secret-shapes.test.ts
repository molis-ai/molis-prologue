import { describe, expect, it } from "vitest";
import { SECRET_TOKEN_SHAPES } from "../src/index.js";
import { hasSecretLike, redactSecrets } from "../src/kernel/core/index.js";
import { HARD_SECRET_PATTERNS } from "../src/workspace/core/secrets.js";

/** Made up here and joined at run time, so that no scanner takes this file for a leak. */
const token = (prefix: string, length: number, from = "Ab3") => prefix + from.repeat(length).slice(0, length);
const SAMPLES: Record<string, readonly string[]> = {
  GITHUB_PAT: [token("github_pat_", 30)],
  GITHUB_TOKEN: ["p", "o", "u", "s", "r"].map(kind => token(`gh${kind}_`, 36)),
  HUGGINGFACE_TOKEN: [token("hf_", 30)],
  SLACK_TOKEN: ["a", "b", "p", "r", "s"].map(kind => token(`xox${kind}-`, 20)),
  GOOGLE_OAUTH_TOKEN: [token("ya29.", 40)],
  GOOGLE_API_KEY: [token("AIza", 35)],
  API_TOKEN: ["sk-", "sk-proj-", "sk-ant-", "pk-", "rk-", "tvly-"].map(prefix => token(prefix, 24)),
  AWS_ACCESS_KEY_ID: ["AKIA", "ASIA"].map(prefix => token(prefix, 16, "A7Q")),
  STRIPE_LIVE_KEY: ["sk", "rk", "pk"].map(kind => token(`${kind}_live_`, 24)),
  NPM_TOKEN: [token("npm_", 36)],
  NOTION_SECRET: [token("secret_", 43)],
  API_KEY_HEX: [token("key-", 32, "a1f")],
};

describe("one list of secret token shapes", () => {
  it.each(SECRET_TOKEN_SHAPES.map(shape => [shape.label] as const))("%s is hidden wherever this SDK hides text", label => {
    expect(SAMPLES[label]?.length).toBeGreaterThan(0);
    for (const sample of SAMPLES[label]!) {
      expect(redactSecrets(`before ${sample}, after`).text).toBe("before [redacted], after");
    }
  });

  it("whatever may not be written into a file is hidden as well", () => {
    const every = [...Object.values(SAMPLES).flat(), `-----BEGIN RSA PRIVATE ${"KEY"}-----`, `${token("sk-", 20)}T3BlbkFJ${token("", 20)}`, token("sk-admin-", 30), token("sk-", 32, "a1f")];
    for (const { kind, pattern } of HARD_SECRET_PATTERNS) {
      const blocked = every.filter(sample => pattern.test(sample));
      expect([kind, blocked.length > 0]).toEqual([kind, true]);
      for (const sample of blocked) expect(hasSecretLike(sample)).toBe(true);
    }
  });

  it("of two tokens joined together neither is left in part", () => {
    for (const first of [token("xoxb-", 20), token("AIza", 35)]) {
      expect(redactSecrets(`before ${first}-${token("sk-proj-", 12)}_${token("", 6)}.${token("", 12)} after`).text).toMatch(/^before (?:\[redacted\]-?)+ after$/);
    }
  });

  it("ordinary words that only begin alike stay", () => {
    for (const text of ["npm_config_cache", "task-management", "pk-PK", "secret_name", "key-value", "risk-averse planning"]) expect(redactSecrets(text).text).toBe(text);
  });
});
