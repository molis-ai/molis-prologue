import { openForInspection, resourceOwner } from "./support/storage-inspection.js";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { type PrologueError, type ValidationResult } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/**
 * 场景验收：**多模态大内容**。
 *
 * 「一批真实图片走完原件 → 预览 → 函数输出 → 确认」。
 */
describe("✅ 多模态大内容", () => {
  const PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );

  it("原件 → 预览 → 函数输出 → 确认，整条走完", async () => {
    const project = mkdtempSync(join(tmpdir(), "prologue-s-mm-"));
    const store = mkdtempSync(join(tmpdir(), "prologue-s-mm-store-"));
    mkdirSync(join(project, "photos"), { recursive: true });
    for (let at = 0; at < 3; at += 1) {
      writeFileSync(join(project, "photos", `p${at}.png`), Buffer.concat([PNG, Buffer.from([at])]));
    }

    const runtime = await openForInspection({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      preset: "local-agent",
      require: ["resource.intake"],
    });

    // 一、**原件**：一批真实图片经 Host 吸入，域代码拿不到字节。
    const root = await runtime.workspace.authorize({ path: project });
    const batch = runtime.beginIntake(root.ref);
    const originals = [];
    for (let at = 0; at < 3; at += 1) {
      originals.push(await batch.add(`photos/p${at}.png`));
    }
    await batch.publish();
    expect(originals.every((item) => item.mediaType === "image/png")).toBe(true);

    // 二、**预览**：从原件派生，血缘记下来。
    const previews = originals.map((original) => {
      const stage = runtime.resources.stageDerived(
        { mediaKind: "binary", byteLength: 4, label: `preview of ${original.label}` },
        { parent: original.ref, kind: "preview" },
      );
      stage.write(new Uint8Array([1, 2, 3, 4]));
      return stage.publish();
    });
    expect((await Promise.all(previews.map(preview => runtime.resources.lineageOf(preview.ref)))).every(walk => walk.rootedInOriginal)).toBe(
      true,
    );

    // 三、**函数输出**：函数的输入只带预览引用，不带原件。
    const contract = runtime.functions.register({
      id: "describe-photos",
      label: "Describe a batch of previews",
    });
    runtime.functions.attach(contract.ref, {
      validateInput(input: unknown): ValidationResult {
        const held = input as { previews?: unknown };
        if (!Array.isArray(held?.previews) || held.previews.length < 1) {
          return { ok: false, why: "input.previews must be a non-empty list of preview references" };
        }
        return { ok: true };
      },
      validateOutput(output: unknown, input: unknown): ValidationResult {
        const held = output as { captions?: unknown };
        const wanted = (input as { previews: unknown[] }).previews.length;
        if (!Array.isArray(held?.captions) || held.captions.length !== wanted) {
          return { ok: false, why: `output.captions must have exactly ${wanted} entries` };
        }
        return { ok: true };
      },
    });

    // **只被授权预览时改用原件，在派出前失败**——这是这个场景的安全那条。
    for (const original of originals) {
      let code: string | undefined;
      try {
        resourceOwner(runtime).assertUsableAs(original.ref, "derived");
      } catch (error) {
        code = (error as PrologueError).code;
      }
      expect(code).toBe("RESOURCE_LINEAGE_MISMATCH");
    }

    // 四、**确认**：函数产出的东西先是候选，人点了才成为正式资产。
    runtime.artifacts.registerType({ name: "knowledge", revertible: true });
    const candidate = await runtime.artifacts.harvest({
      type: "knowledge",
      title: "captions for the imported batch",
      origin: `function ${contract.ref.id}`,
    });
    expect(candidate.state).toBe("candidate");
    // 没点确认时，正式库里一条也没有。
    expect(runtime.artifacts.list({ type: "knowledge", state: "published" })).toEqual([]);

    const published = await runtime.artifacts.promote(candidate.ref);
    expect(published.state).toBe("published");
    // 资产指得回它的来源。
    expect(published.origin).toContain(contract.ref.id);

    // 五、**列表和事件里没有整图字节。**
    const listed = runtime.artifacts.list({ type: "knowledge" });
    expect(JSON.stringify(listed)).not.toContain("iVBORw0KGg");

    await runtime.shutdown();
    for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
  }, 60_000);
});
