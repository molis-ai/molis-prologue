import { describe, expect, it } from "vitest";
import { resolveNestedRules, type NestedRule } from "../src/index.js";

const text = (result: ReturnType<typeof resolveNestedRules>) =>
  result.items.map((one) => one.text).join("\n");

describe("四种生效方式", () => {
  const at = (rule: NestedRule, extra: Partial<Parameters<typeof resolveNestedRules>[0]> = {}) =>
    resolveNestedRules({ rules: [rule], workingDirectory: "packages/web", ...extra });

  it("`always`：目录对上就带", () => {
    const got = at({ directory: "packages/web", text: "use vitest" });
    expect(text(got)).toContain("use vitest");
    expect(got.skipped).toHaveLength(0);
  });

  it("不写生效方式就是 `always`——一条不说什么时候生效的规则一直生效", () => {
    const spelled = at({ directory: ".", text: "x", activation: { when: "always" } });
    const silent = at({ directory: ".", text: "x" });
    expect(text(silent)).toBe(text(spelled));
  });

  it("`path`：通配配上才带，配不上说得出为什么", () => {
    const rule: NestedRule = {
      directory: ".",
      text: "write a migration note",
      activation: { when: "path", globs: ["**/*.sql"] },
    };
    // 两个星**跨目录**：埋在几层下面的那份也算。
    expect(text(at(rule, { paths: ["db/migrations/2026/0001_init.sql"] }))).toContain(
      "migration note",
    );

    const missed = at(rule, { paths: ["src/app.ts"] });
    expect(missed.items).toHaveLength(0);
    // **不进包，也不报成已经生效。**
    expect(missed.skipped[0]?.why).toContain("**/*.sql");
  });

  it("`path`：没给路径时按工作目录判，不当成整仓", () => {
    // 手上没有具体文件，一条按文件类型挑的规则就没有依据。
    const missed = at({
      directory: ".",
      text: "sql rules",
      activation: { when: "path", globs: ["**/*.sql"] },
    });
    expect(missed.items).toHaveLength(0);

    // 但配得上工作目录本身的照样生效——默认是「这一层」，不是「什么都算」。
    expect(
      text(
        at({
          directory: ".",
          text: "web rules",
          activation: { when: "path", globs: ["packages/**"] },
        }),
      ),
    ).toContain("web rules");
  });

  it("`path`：写坏的通配单条跳过，不炸整轮；理由里点名是哪一条", () => {
    const rules: NestedRule[] = [
      { directory: ".", text: "climbs out", activation: { when: "path", globs: ["../secrets/*"] } },
      { directory: ".", text: "empty glob", activation: { when: "path", globs: [""] } },
      { directory: ".", text: "mixed globs", activation: { when: "path", globs: ["", "**/*.sql"] } },
      { directory: ".", text: "plain rule" },
    ];
    const got = resolveNestedRules({ rules, workingDirectory: ".", paths: ["db/0001.sql"] });
    // 越根的通配永远配不上，根外的文件不会因此把规则带进来。
    expect(text(got)).not.toContain("climbs out");
    expect(text(got)).not.toContain("empty glob");
    // 同一条里写对的那个通配照常生效，别的规则也照常生效。
    expect(text(got)).toContain("mixed globs");
    expect(text(got)).toContain("plain rule");
    expect(got.skipped.map((one) => one.why)).toEqual([
      'unusable glob skipped: "../secrets/*"',
      'unusable glob skipped: ""',
    ]);
  });

  it("`auto`：没装判官就一条都不选", () => {
    // 默认带上等于把 `auto` 写成 `always`，那四种就只剩三种了。
    const missed = at({ directory: ".", text: "maybe", activation: { when: "auto" } });
    expect(missed.items).toHaveLength(0);
    expect(missed.skipped[0]?.why).toContain("relevance judge");
  });

  it("`auto`：装了判官就听它的，两个方向都听", () => {
    const rule: NestedRule = { directory: ".", text: "maybe", activation: { when: "auto" } };
    expect(text(at(rule, { judge: () => true }))).toContain("maybe");
    expect(at(rule, { judge: () => false }).items).toHaveLength(0);
  });

  it("`auto`：判官看得到整条规则", () => {
    const seen: NestedRule[] = [];
    at({ directory: ".", text: "maybe", name: "sql", activation: { when: "auto" } }, {
      judge: (rule) => {
        seen.push(rule);
        return false;
      },
    });
    expect(seen[0]?.name).toBe("sql");
    expect(seen[0]?.text).toBe("maybe");
  });

  it("`manual`：点名才带，没点名进包次数为零", () => {
    const rule: NestedRule = {
      directory: ".",
      text: "the dangerous-operation checklist",
      name: "danger",
      activation: { when: "manual" },
    };
    expect(at(rule).items).toHaveLength(0);
    expect(at(rule, { named: ["danger"] }).items).toHaveLength(1);
    // 点了别的名字不算。
    expect(at(rule, { named: ["other"] }).items).toHaveLength(0);
  });

  it("`manual`：没名字的永远点不到", () => {
    const nameless: NestedRule = { directory: ".", text: "x", activation: { when: "manual" } };
    expect(at(nameless, { named: ["x"] }).items).toHaveLength(0);
  });
});

describe("生效方式和深浅覆盖的先后", () => {
  const parent: NestedRule = { directory: ".", text: "parent rule" };
  const child: NestedRule = {
    directory: "packages/web",
    text: "child rule",
    name: "web",
    activation: { when: "manual" },
  };

  it("先过生效方式，再比深浅", () => {
    // 反过来的话，更深但这一轮没被点名的那条会把父级挤掉，于是两条
    // 都不在包里——而父级那条本该生效。
    const got = resolveNestedRules({
      rules: [parent, child],
      workingDirectory: "packages/web",
    });
    expect(text(got)).toContain("parent rule");
    expect(got.skipped.map((one) => one.directory)).toEqual(["packages/web"]);
  });

  it("点名之后，更深那条照常覆盖父级并留痕", () => {
    const got = resolveNestedRules({
      rules: [parent, child],
      workingDirectory: "packages/web",
      named: ["web"],
    });
    expect(text(got)).toContain("child rule");
    expect(text(got)).not.toContain("parent rule");
    expect(got.overridden).toEqual(["."]);
  });

  it("同级两份一起生效，按名字排成确定的先后，不拒跑", () => {
    const rules = [
      { directory: "packages/web", text: "b-rule", name: "b" },
      { directory: "packages/web", text: "a-rule", name: "a" },
    ];
    const got = resolveNestedRules({ rules, workingDirectory: "packages/web" });
    expect(got.items.map((item) => item.text)).toEqual(["packages/web\na-rule", "packages/web\nb-rule"]);
    // 换个给定顺序，出来的先后不变——指纹靠它稳。
    const again = resolveNestedRules({ rules: [...rules].reverse(), workingDirectory: "packages/web" });
    expect(again.items.map((item) => item.text)).toEqual(got.items.map((item) => item.text));
  });

  it("被生效方式挡掉的那条不参与同级冲突", () => {
    // 只有一条真的生效，就不该报「两份打架」。
    const got = resolveNestedRules({
      rules: [
        { directory: "packages/web", text: "a" },
        { directory: "packages/web", text: "b", name: "b", activation: { when: "manual" } },
      ],
      workingDirectory: "packages/web",
    });
    expect(text(got)).toContain("a");
  });

  it("目录对不上的规则连生效方式都不判", () => {
    // 它压根不在这一层，报一条「没被点名」只会让回执变成噪音。
    const got = resolveNestedRules({
      rules: [{ directory: "packages/api", text: "x", activation: { when: "manual" } }],
      workingDirectory: "packages/web",
    });
    expect(got.skipped).toHaveLength(0);
    expect(got.items).toHaveLength(0);
  });
});
