import { createPrologueError } from "../../kernel/core/index.js";
import type { ModelEvent } from "../../model/core/index.js";

/** 一次回放该落到哪一类终态。**分类**，不是逐字比对。 */
export type TerminalClass = "completed" | "failed" | "cancelled";

export interface Fixture {
  readonly id: string;
  /**
   * 夹具是合成的还是录的。
   *
   * **默认合成。** 录制的必须脱敏并带许可标记——把真实用户对话原样
   * 检进 CI 是合同失败。
   */
  readonly origin: "synthetic" | "recorded";
  /** 录制的必须有这个。合成的不需要。 */
  readonly consent?: { readonly grantedBy: string; readonly redacted: true };
  /** 喂给状态机的帧。 */
  readonly frames: readonly string[];
  /** 期望落到哪一类终态。 */
  readonly expect: TerminalClass;
  /** 期望的稳定机器码。失败类夹具该有。 */
  readonly expectCode?: string;
}

/**
 * 一份夹具能不能用。
 *
 * 录制的夹具**没有许可标记就不能用**，而且默认不进 CI——需求把「把真实
 * 用户正文当默认夹具」直接算成失败。这条不是提醒，是拦截。
 */
export function assertFixtureUsable(
  fixture: Fixture,
  options: { readonly allowRecorded?: boolean } = {},
): void {
  if (fixture.origin === "synthetic") {
    return;
  }
  if (fixture.consent === undefined) {
    throw createPrologueError(
      "FIXTURE_NOT_USABLE",
      `Fixture "${fixture.id}" is recorded traffic with no consent marker; it cannot be used.`,
    );
  }
  if (options.allowRecorded !== true) {
    // CI 默认只用合成的。要用录的得显式打开，而且打开的人知道自己在干什么。
    throw createPrologueError(
      "FIXTURE_NOT_USABLE",
      `Fixture "${fixture.id}" is recorded traffic; enable recorded fixtures explicitly to use it.`,
    );
  }
}

/** 把一串事件归到一类终态。没有终态事件就是**没跑完**，不是成功。 */
export function classifyTerminal(events: readonly ModelEvent[]): TerminalClass | undefined {
  for (const event of events) {
    if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
      return event.type;
    }
  }
  return undefined;
}

export interface ReplayOutcome {
  readonly fixtureId: string
  readonly terminal: TerminalClass | undefined;
  readonly code: string | undefined;
  readonly matched: boolean;
}

/**
 * 核一次回放。
 *
 * 只比**终态分类和机器码**，不比逐字输出——模型的字每次都可能不一样，
 * 而「这类输入应该落到类型化失败」是稳定的。
 */
export function checkReplay(fixture: Fixture, events: readonly ModelEvent[]): ReplayOutcome {
  const terminal = classifyTerminal(events);
  const failed = events.find((event) => event.type === "failed") as
    | { readonly error?: { readonly code?: string } }
    | undefined;
  const code = failed?.error?.code;
  const matched =
    terminal === fixture.expect && (fixture.expectCode === undefined || code === fixture.expectCode);
  return { fixtureId: fixture.id, terminal, code, matched };
}
