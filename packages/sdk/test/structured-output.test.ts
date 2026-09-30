import { describe, expect, it } from "vitest";
import {
  ALL_KNOBS,
  assertParamsSupported,
  assertStructuredSupported,
  checkLocalStructure,
  decodeJsonOutput,
  prepareWire,
  BUILT_IN_ADAPTERS,
  validateAgainst,
  type JsonSchema,
  type PrologueError,
  type ProtocolAdapter,
} from "../src/index.js";

function failure(run: () => unknown): PrologueError {
  try {
    run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
}

const SHAPE: JsonSchema = {
  type: "object",
  properties: {
    title: { type: "string" },
    bullets: { type: "array", items: { type: "string" } },
    rank: { type: "integer" },
  },
  required: ["title", "bullets"],
  additionalProperties: false,
};

const adapterFor = (protocol: string): ProtocolAdapter =>
  BUILT_IN_ADAPTERS.find((one) => one.protocol === protocol) as ProtocolAdapter;

describe("三档结构化", () => {
  it("`native` 在不支持的协议上**发出前失败**", () => {
    // 降级成「在提示里求求它」会让调用方以为拿到的是保证。
    const failed = failure(() =>
      assertParamsSupported(adapterFor("anthropic-compatible"), {
        structured: { mode: "native", schema: SHAPE },
      }),
    );
    expect(failed.code).toBe("MODEL_STRUCTURED_UNSUPPORTED");
    // 而且说得出还有别的路可走。
    expect(failed.message).toContain("local");
  });

  it("`native` 在支持的协议上过得去，并且真的进了请求体", () => {
    const wire = prepareWire(adapterFor("openai-compatible"), {
      model: "m",
      messages: [{ role: "user", text: "hi" }],
      params: { structured: { mode: "native", schema: SHAPE, name: "summary" } },
    }, () => {});
    const body = JSON.parse(new TextDecoder().decode(wire.body)) as {
      response_format?: { type: string; json_schema?: { name: string; strict: boolean } };
    };
    expect(body.response_format?.type).toBe("json_schema");
    expect(body.response_format?.json_schema?.name).toBe("summary");
    expect(body.response_format?.json_schema?.strict).toBe(true);
  });

  it("`local` 在**哪条协议上都成立**——它不用原生能力", () => {
    // 按普通旋钮判的话，一条 local 请求会在不支持原生的协议上被拒，
    // 而它本来就没打算用原生。
    for (const protocol of ["anthropic-compatible", "openai-compatible"]) {
      assertParamsSupported(adapterFor(protocol), {
        structured: { mode: "local", schema: SHAPE },
      });
    }
  });

  it("`local` 不把 schema 塞进请求体", () => {
    // 塞了就成了两道，而调用方只要了一道。
    const wire = prepareWire(adapterFor("openai-compatible"), {
      model: "m",
      messages: [{ role: "user", text: "hi" }],
      params: { structured: { mode: "local", schema: SHAPE } },
    }, () => {});
    const text = new TextDecoder().decode(wire.body);
    expect(text).not.toContain("response_format");
    expect(text).not.toContain("bullets");
  });

  it("`none` 时提示和请求体里都不出现 schema", () => {
    const wire = prepareWire(adapterFor("openai-compatible"), {
      model: "m",
      messages: [{ role: "user", text: "hi" }],
      params: { structured: { mode: "none" } },
    }, () => {});
    const text = new TextDecoder().decode(wire.body);
    expect(text).not.toContain("response_format");
    expect(text).not.toContain("json_schema");
  });

  it("`none` 带 schema 是配错了，不是「顺手验一下」", () => {
    expect(
      failure(() => assertStructuredSupported({ mode: "none", schema: SHAPE }, true)).code,
    ).toBe("MODEL_STRUCTURED_UNSUPPORTED");
  });

  it("要结构却不给 schema 也失败", () => {
    for (const mode of ["native", "local"] as const) {
      expect(failure(() => assertStructuredSupported({ mode }, true)).code).toBe(
        "MODEL_STRUCTURED_UNSUPPORTED",
      );
    }
  });

  it("结构化那一档不在普通旋钮的闭集判定里绕过去", () => {
    // 名字仍在闭集里——加旋钮必须改闭集这条不松。
    expect(ALL_KNOBS).toContain("structuredOutput");
  });
});

describe("验不了的 schema 当场说", () => {
  it("用不了的关键字明确拒，不是当它不存在", () => {
    // 静默忽略一条 `pattern`，调用方会以为验过了。
    const failed = failure(() =>
      assertStructuredSupported(
        { mode: "local", schema: { type: "string", pattern: "^a" } as unknown as JsonSchema },
        true,
      ),
    );
    expect(failed.code).toBe("MODEL_STRUCTURED_UNSUPPORTED");
    expect(failed.message).toContain("pattern");
  });

  it("嵌套里的也查得出来，而且说得出在哪一层", () => {
    const failed = failure(() =>
      assertStructuredSupported(
        {
          mode: "local",
          schema: {
            type: "object",
            properties: { inner: { type: "string", format: "email" } as unknown as JsonSchema },
          },
        },
        true,
      ),
    );
    expect(failed.message).toContain("$.inner");
  });

  it("说明性的关键字带着不影响", () => {
    assertStructuredSupported(
      {
        mode: "local",
        schema: { type: "string", description: "a title", title: "Title" } as JsonSchema,
      },
      true,
    );
  });
});

describe("本地校验", () => {
  it("对得上就把值给回来", () => {
    const { value } = checkLocalStructure('{"title":"t","bullets":["a","b"]}', SHAPE);
    expect(value).toEqual({ title: "t", bullets: ["a", "b"] });
  });

  it("对不上就失败，**带字段路径**", () => {
    const failed = failure(() => checkLocalStructure('{"bullets":["a"]}', SHAPE));
    expect(failed.code).toBe("MODEL_STRUCTURED_INVALID");
    expect(failed.message).toContain("$.title is required");
  });

  it("不带正文全文——正文可能很长，也可能带着不该进日志的东西", () => {
    const secret = "SECRET_TOKEN=must-not-be-seen";
    const failed = failure(() =>
      checkLocalStructure(JSON.stringify({ title: 1, bullets: [], note: secret }), SHAPE),
    );
    expect(failed.message).not.toContain(secret);
    expect(failed.message).toContain("$.title must be string");
  });

  it("不是 JSON 也是这次失败，不是「大概对」", () => {
    expect(failure(() => checkLocalStructure("Sure! Here you go.", SHAPE)).code).toBe(
      "MODEL_STRUCTURED_INVALID",
    );
  });

  it("一次报全部违规，不是第一条", () => {
    // 一条一条试出来要来回好几次。
    const failed = failure(() => checkLocalStructure('{"rank":1.5,"extra":true}', SHAPE));
    for (const part of ["$.title", "$.bullets", "$.rank", "$.extra"]) {
      expect(failed.message).toContain(part);
    }
  });
});

describe("类型判定", () => {
  it("`integer` 不收小数", () => {
    // 一个 `1.5` 不该悄悄通过一条要整数的约束——只比 JS 类型是不够的，
    // `typeof 1.5` 就是 `"number"`。
    expect(validateAgainst(1, { type: "integer" })).toHaveLength(0);
    expect(validateAgainst(1.5, { type: "integer" })[0]?.why).toContain("must be integer");
    expect(validateAgainst("1", { type: "integer" })[0]?.why).toContain("must be integer");
  });

  it("数组和对象分得开", () => {
    expect(validateAgainst([], { type: "object" })[0]?.why).toContain("got array");
    expect(validateAgainst(null, { type: "object" })[0]?.why).toContain("got null");
  });

  it("`enum` 只认名单里的", () => {
    const schema: JsonSchema = { type: "string", enum: ["a", "b"] };
    expect(validateAgainst("a", schema)).toHaveLength(0);
    expect(validateAgainst("c", schema)[0]?.why).toContain("one of a, b");
  });

  it("数组里每一项的路径带下标", () => {
    const schema: JsonSchema = { type: "array", items: { type: "string" } };
    expect(validateAgainst(["ok", 2], schema)[0]?.path).toBe("$[1]");
  });
});


describe("shared JSON syntax decoder", () => {
  it("keeps strict schema parsing and makes whole-response fence tolerance explicit", () => {
    const fenced = '```json\n{"title":"source"}\n```';
    expect(decodeJsonOutput(fenced)).toEqual({ ok: false });
    expect(decodeJsonOutput(fenced, { allowCodeFence: true })).toEqual({ ok: true, value: { title: "source" } });
    expect(decodeJsonOutput('```\n[1,2]\n```', { allowCodeFence: true })).toEqual({ ok: true, value: [1, 2] });
    expect(failure(() => checkLocalStructure(fenced, { type: "object" })).code).toBe("MODEL_STRUCTURED_INVALID");
    expect(decodeJsonOutput('before ' + fenced, { allowCodeFence: true })).toEqual({ ok: false });
    expect(decodeJsonOutput(fenced + ' after', { allowCodeFence: true })).toEqual({ ok: false });
    expect(decodeJsonOutput('{"secret":"invalid', { allowCodeFence: true })).toEqual({ ok: false });
  });
  it("does not mistake JSON syntax for domain validation", () => {
    expect(decodeJsonOutput('null')).toEqual({ ok: true, value: null });
    expect(decodeJsonOutput('{"title":3}')).toEqual({ ok: true, value: { title: 3 } });
    expect(failure(() => checkLocalStructure('{"title":3}', { type: "object", properties: { title: { type: "string" } } })).code).toBe("MODEL_STRUCTURED_INVALID");
  });
});
