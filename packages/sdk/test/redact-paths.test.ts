import { describe, expect, it } from "vitest";
import { redactRawPaths, redactSecrets } from "../src/kernel/core/index.js";

/** One definition of "real local absolute path" shared by session export, memory export and audit. */
describe("本机绝对路径：一份定义", () => {
  it.each([
    "/Users/a/p",
    "cwd=/srv/app/proj",
    "/opt/work/x",
    "/workspace/repo/src",
    "vscode://file/Users/y/p",
    "/etc/passwd",
    "C:\\x",
    "\\\\server\\share\\f.txt",
    "file:///Users/bob/a.txt",
    'at "/home/carol/notes"',
    "cwd:/tmp/run-7/out.txt",
    "line one\n/var/folders/xy/T/a",
  ])("脱掉 %s", (text) => {
    const { text: out, count } = redactRawPaths(text, "[path]");
    expect(count).toBeGreaterThan(0);
    expect(out).toContain("[path]");
    for (const leaked of ["/Users/", "/srv/app", "/opt/work", "/workspace/repo", "/etc/passwd", "C:\\x", "\\\\server", "/home/carol", "/tmp/run-7", "/var/folders"]) {
      expect(out).not.toContain(leaked);
    }
  });

  it.each([
    "GET /api/v1/users",
    "https://x.dev/home/feed",
    "http://localhost:3000/tmp/upload",
    "src/app",
    "CI/CD/release",
    "/api/v1/tmp/x",
  ])("留下 %s", (text) => {
    expect(redactRawPaths(text, "[path]")).toEqual({ text, count: 0 });
  });
});

describe("高置信密钥格式", () => {
  it.each([
    `sk_live_${"a1".repeat(12)}`,
    `rk_live_${"b2".repeat(12)}`,
    `secret_${"N".repeat(43)}`,
    `key-${"0123456789abcdef".repeat(2)}`,
  ])("脱掉 %s", (secret) => {
    const out = redactSecrets(`token ${secret} end`, "[redacted]");
    expect(out.count).toBe(1);
    expect(out.text).toBe("token [redacted] end");
  });

  it("形状不全的不误脱", () => {
    for (const text of ["secret_sauce", "key-value pairs", "sk_live_short"]) {
      expect(redactSecrets(text).count, text).toBe(0);
    }
  });
});
