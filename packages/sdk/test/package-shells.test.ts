import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const ARCHIVE_SRC = join(ROOT, "Archive/packages/sdk/src");
const LIVE_SRC = join(ROOT, "packages/sdk/src");

const FILLER = new Set([
  "index",
  "core",
  "domain",
  "application",
  "ports",
  "adapters",
  "public",
  "testing",
  "extensions",
  "src",
  "api",
  "plugin",
]);

function listArchivePackages(): string[] {
  return readdirSync(ARCHIVE_SRC)
    .filter((name) => statSync(join(ARCHIVE_SRC, name)).isDirectory())
    .sort();
}

function walkFiles(dir: string, acc: string[]): void {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const target = join(dir, name);
    const st = statSync(target);
    if (st.isDirectory()) walkFiles(target, acc);
    else acc.push(target);
  }
}

function archiveStems(packageName: string): string[] {
  const files: string[] = [];
  walkFiles(join(ARCHIVE_SRC, packageName), files);
  const stems: string[] = [];
  const seen = new Set<string>();
  for (const abs of files) {
    if (!/\.(ts|rs)$/.test(abs)) continue;
    const stem = abs.split("/").pop()!.replace(/\.(ts|rs)$/, "").toLowerCase();
    if (FILLER.has(stem) || stem === packageName) continue;
    if (stem.length < 6) continue;
    if (seen.has(stem)) continue;
    seen.add(stem);
    stems.push(stem);
  }
  return stems;
}

function implementationFiles(dir: string): string[] {
  const files: string[] = [];
  walkFiles(dir, files);
  return files
    .filter((abs) => /\.(ts|js|rs)$/.test(abs))
    .map((abs) => relative(LIVE_SRC, abs));
}

describe("live SDK package shells", () => {
  it("restores every Archive package with core/api/plugin and a specific README", () => {
    const packages = listArchivePackages();
    expect(packages.length).toBeGreaterThan(20);

    const stemOwners = new Map<string, string[]>();
    for (const name of packages) {
      for (const stem of archiveStems(name)) {
        const owners = stemOwners.get(stem) ?? [];
        owners.push(name);
        stemOwners.set(stem, owners);
      }
    }

    for (const name of packages) {
      const live = join(LIVE_SRC, name);
      expect(existsSync(join(live, "README.md")), `${name} README.md`).toBe(true);
      expect(existsSync(join(live, "core")), `${name}/core`).toBe(true);
      expect(existsSync(join(live, "api")), `${name}/api`).toBe(true);
      expect(existsSync(join(live, "plugin")), `${name}/plugin`).toBe(true);
      expect(implementationFiles(live), `${name} must not hold migrated implementation`).toEqual([]);

      const readme = readFileSync(join(live, "README.md"), "utf8");
      expect(readme.includes("`core/`"), `${name} README must describe core`).toBe(true);
      expect(readme.includes("`api/`"), `${name} README must describe api`).toBe(true);
      expect(readme.includes("`plugin/`"), `${name} README must describe plugin`).toBe(true);

      const local = archiveStems(name);
      const unique = local.filter((stem) => (stemOwners.get(stem) ?? []).length <= 2);
      const candidates = unique.length >= 2 ? unique : local;
      const hits = candidates.filter((stem) => {
        const compact = stem.replaceAll("-", "");
        const spaced = stem.replaceAll("-", " ");
        const text = readme.toLowerCase();
        return text.includes(stem) || text.includes(spaced) || text.includes(compact);
      });
      expect(
        hits.length,
        `${name} README must mention package-specific capabilities from Archive (candidates=${candidates.slice(0, 12).join(",")})`,
      ).toBeGreaterThanOrEqual(2);
    }
  });
});
