import { assertSchemaSupported, validateAgainst, type JsonSchema } from "../../model/core/index.js";
import type { ConditionCheckers } from "../../orchestration/core/index.js";
import type { CheckerParams } from "../../tool/core/index.js";

/**
 * 检查器自己说的参数形状，接到两处：`board-wait` 给模型看的 schema，和登记等待时的核对。
 *
 * 放在装配根：形状要用 Model 那一份 schema 子集来核，而 Orchestration 不依赖 Model。
 */

/**
 * App 列出的检查器各收什么参数。没列（没有 `list`）或没给 schema 的不在里面。
 *
 * **开 Runtime 时就核 schema 用不用得了**：核不了的关键字要在这里说清楚，而不是等模型写错了参数，
 * 才发现那条约束从来没生效。
 */
export function checkerParamsOf(checkers: ConditionCheckers | undefined): readonly CheckerParams[] {
  const shapes: CheckerParams[] = [];
  for (const { id, version } of checkers?.list?.() ?? []) {
    const params = checkers?.describe(id, version)?.params;
    if (params === undefined) continue;
    assertSchemaSupported(params as JsonSchema, `checker ${id}@${version}`);
    shapes.push(Object.freeze({ id, version, params }));
  }
  return Object.freeze(shapes);
}

/**
 * 同一份检查器，登记时先按它自己给的 schema 核参数，对上了才轮到它自己的规则（`checkParams`）。
 *
 * 逐项转给 App 的那一份，不展开它：App 的检查器可能是一个类的实例，展开会丢掉原型上的方法。
 */
export function checkedAgainstParams(checkers: ConditionCheckers): ConditionCheckers {
  return {
    describe: (id, version) => {
      const descriptor = checkers.describe(id, version);
      const schema = descriptor?.params;
      if (descriptor === undefined || schema === undefined) return descriptor;
      return {
        readOnly: descriptor.readOnly,
        params: schema,
        checkParams: (params) => {
          const bad = validateAgainst(params, schema as JsonSchema);
          if (bad.length > 0) return bad.slice(0, 3).map((one) => `${one.path}: ${one.why}`).join("; ");
          return descriptor.checkParams(params);
        },
      };
    },
    ...(checkers.list === undefined ? {} : { list: () => checkers.list?.() ?? [] }),
    check: (request, signal) => checkers.check(request, signal),
  };
}
