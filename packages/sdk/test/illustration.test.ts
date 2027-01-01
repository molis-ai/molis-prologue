import { describe, it, expect } from "vitest";
import {
  illustrationSkill,
  illustrationGuide,
  illustrationTool,
  checkIllustration,
  decodeVisual,
  staticImage,
  validValues,
  restoreValues,
  at,
  motion,
} from "../src/artifact/api/illustration.js";
import type { ToolSpec } from "../src/index.js";
import { motifs } from "../src/artifact/core/illustration/motifs.js";

const block = (metadata: object, source: string) =>
  ["<<<VISUAL>>>", JSON.stringify({ v: 1, alt: "转轴", ...metadata }), source, "<<<END_VISUAL>>>"].join("\n");
const draft = (source: string, medium = "draft") =>
  block({ kind: "illustration", paper: "#eeeeee", medium, height: 260 }, source);
const disk = "part 齿轮\noval #3288cc 108 90 50 50\nend";
const svg = (body: string) =>
  block(
    { kind: "svg", refs: [], parameters: [] },
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 120">' + body + "</svg>",
  );

describe("portable illustration", () => {
  it("the lesson is usable as authored and all finishes preserve the geometry", () => {
    const sample = illustrationSkill.body.match(/<<<VISUAL>>>[\s\S]*?<<<END_VISUAL>>>/)![0];
    const image = decodeVisual(sample, "svg")!;
    expect(image.source).toContain("小舟");
    expect(image.source).toContain("石阶");
    expect(staticImage(image.source)).toBe(true);
    const artworks = new Set<string>();
    for (const medium of ["ink", "paper", "draft", "etch"]) {
      const input = draft(disk + "\nlabel 246 90 轴\nroute #aa0000 齿轮 轴", medium);
      const figure = decodeVisual(input, "svg")!;
      expect(figure.source).toContain("齿轮");
      expect(figure.source).toContain("L246 90");
      expect(figure.source).not.toMatch(/route |<script|href|part /);
      expect(decodeVisual(input, "web")).toEqual(figure);
      expect(figure.kind).toBe("svg");
      artworks.add(figure.source);
    }
    expect(artworks.size).toBe(4);
  });
  it("reports bounded feedback and accepts a revision without returning the input", () => {
    const declaration: ToolSpec = illustrationTool;
    expect(declaration.name).toBe("check_illustration");
    const original = draft(disk + "\nroute #0088ff 齿轮 未知位置");
    const receipt = checkIllustration({ draft: original });
    expect(receipt).toEqual({ status: "invalid", issue: "Ambiguous route anchor" });
    expect(decodeVisual(original, "svg")).toBeUndefined();
    const revised = original.replace("route ", "label 210 110 出口\nroute ").replace("未知位置", "出口");
    expect(checkIllustration({ draft: revised })).toEqual({ status: "valid" });
    expect(decodeVisual(revised, "svg")!.source).toContain("出口");
    for (const bad of [
      original.slice(0, -1),
      "private",
      original + revised,
      draft("repeat 99 1 1 " + disk),
      draft(disk.repeat(900)),
      draft("part 物体\nend"),
      draft("oval #667788 800 60 20 20"),
    ]) {
      const error = checkIllustration({ draft: bad });
      expect(error.status).toBe("invalid");
      expect(JSON.stringify(error)).not.toMatch(/private|未知位置|667788|<<<VISUAL/);
      expect(decodeVisual(bad, "web")).toBeUndefined();
    }
  });
  it("allows a plain plate caption only on static drafts without searching arbitrary input", () => {
    const plate = draft(disk);
    const prefix = (raw: string, line: string) => raw.replace("<<<VISUAL>>>", "<<<VISUAL>>>\n" + line);
    const withCaption = prefix(plate, "一只齿轮。");
    expect(decodeVisual(withCaption, "svg")).toEqual(decodeVisual(plate, "svg"));
    expect(checkIllustration({ draft: withCaption })).toEqual({ status: "valid" });
    const html = block({ kind: "web", refs: [], parameters: [] }, "<script>stop()</script>");
    for (const input of [
      prefix(plate, "<script/>"),
      prefix(plate, "bad {json}"),
      prefix(plate, "a".repeat(301)),
      prefix(withCaption, "前言"),
      prefix(html, "一只齿轮。"),
      prefix(svg('<circle r="4"/>'), "一只齿轮。"),
    ]) {
      expect(decodeVisual(input, "web")).toBeUndefined();
      expect(checkIllustration({ draft: input }).status).toBe("invalid");
    }
  });

  it("a named point on a part preserves the explicit location without a second label", () => {
    const input = draft(disk + "\nlabel 100 90 齿轮\nlabel 240 90 终点\nroute #112233 齿轮 终点");
    expect(decodeVisual(input, "svg")?.source).toContain("M100 90L240 90");
    const distinct = input.replace("label 100 90", "label 301 90");
    expect(checkIllustration({ draft: distinct })).toEqual({
      status: "invalid",
      issue: "Ambiguous route anchor",
    });
  });

  it("counts visible labels after matching points to their own parts", () => {
    const parts = Array.from({ length: 5 }, (_, i) => {
      const x = 40 + 90 * i;
      return `part p${i}\noval #111111 ${x} 90 20 30\nend\nlabel ${x} 90 p${i}`;
    }).join("\n");
    const figure = draft(parts + "\nroute #214244 p0 p4");
    expect(checkIllustration({ draft: figure })).toEqual({ status: "valid" });
    const image = decodeVisual(figure, "svg")!;
    for (let i = 0; i < 5; i++) expect(image.source).toContain(`>p${i}</text>`);
    const over = draft(parts + "\nlabel 20 200 A\nlabel 40 200 B\nlabel 60 200 C\nlabel 80 200 D");
    expect(decodeVisual(over, "svg")).toBeUndefined();
  });

  it("rejects text the XML image decoder cannot read, without excluding normal whitespace", () => {
    const sample = (text: string) => svg('<circle r="6"/><text>' + text + "</text>");
    for (const text of ["a\u0001b", "a\uffffb", "a]]>b"]) {
      expect(decodeVisual(sample(text), "svg")).toBeUndefined();
    }
    expect(decodeVisual(sample("海岸\t\n⚓"), "svg")?.source).toContain("海岸");
  });

  it("restores a saved scene only when its parameter definition still fits", () => {
    const original = illustrationGuide("motion").match(/<<<VISUAL>>>[\s\S]*?<<<END_VISUAL>>>/)![0];
    const figure = decodeVisual(original, "motion")!;
    const option = { type: "option", key: "t", label: "时刻", initial: "早" };
    const range = { type: "number", key: "t", label: "时间", initial: 3, min: 0, max: 2 };
    for (const params of [null, [option], [range], [{ ...option, options: ["子", "午", "子"] }]]) {
      const saved = JSON.parse(JSON.stringify({ ...figure, parameters: params }));
      expect(motion(saved.source, saved.parameters)).toBeUndefined();
      expect(validValues(saved, { t: 1 })).toBe(false);
      expect(restoreValues(saved, { t: 1 })).toEqual({});
    }
    expect(motion(figure.source, figure.parameters)?.count).toBe(3);
  });

  it("legacy shortcuts expand before validation, never persisted as executable content", () => {
    for (const [name, motif] of motifs) {
      const input = svg('<stamp name="' + name + '" x="12" y="8" width="60"/>');
      const figure = decodeVisual(input, "svg")!;
      expect(figure.source).toContain(motif.svg);
      expect(figure.source).not.toMatch(/<stamp|href/);
      expect(decodeVisual(input, "svg", true)).toBeUndefined();
    }
    for (const extra of [
      '<image href="https://invalid.test"/>',
      "<script/>",
      '<path fill="url(foo)"/>',
      '<g onclick="run()"/>',
    ]) {
      expect(decodeVisual(svg('<circle r="4"/>' + extra), "web")).toBeUndefined();
    }
  });
  it("only the explicitly equipped host can receive untrusted HTML, never from a static check", () => {
    const html = block(
      { kind: "web", refs: [], parameters: [] },
      '<script>throw Error("do not execute")</script>',
    );
    expect(decodeVisual(html, "web")?.kind).toBe("web");
    expect(checkIllustration({ draft: html }).status).toBe("invalid");
    for (const offer of [undefined, "svg", "motion"] as const)
      expect(decodeVisual(html, offer)).toBeUndefined();
    expect(decodeVisual(draft(disk))).toBeUndefined();
    expect(illustrationGuide("motion", { webHost: "private bridge" })).not.toContain("private bridge");
  });
  it("decodes declarative motion independently of web and restores only valid whole states", () => {
    const sample = illustrationGuide("motion").match(/<<<VISUAL>>>[\s\S]*?<<<END_VISUAL>>>/)![0];
    const v = decodeVisual(sample, "motion")!;
    expect(v.kind).toBe("motion");
    const plot = motion(v.source, v.parameters)!;
    expect(plot.count).toBe(3);
    for (let i = 0; i <= 10; i++) {
      expect(at([198, 18], i, 11)).toBe(198 - 18 * i);
    }
    expect(at(plot.scene.items[1]!.x!, 1, plot.count)).toBe(180);
    expect(validValues(v, { t: 1.5 })).toBe(false);
    expect(restoreValues(v, { t: 1, other: 3 })).toEqual({ t: 0 });
    const old = { t: 2 };
    const restored = restoreValues(v, old);
    old.t = 0;
    expect(restored).toEqual({ t: 2 });
    expect(decodeVisual(sample, "svg")).toBeUndefined();
  });
});
