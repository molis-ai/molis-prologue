import { createPrologueError } from "../../kernel/core/index.js";
import type { ModelEvent } from "../../model/core/index.js";
import { isTerminalEventType, type TerminalRunState } from "../../session/core/index.js";

/** 一次回放该落到哪一类终态。**分类**，不是逐字比对。 */
export type TerminalClass = TerminalRunState;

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
 * 一份夹具能不能用。测试和 CI 在装夹具时调它（开发期检查，不是运行期门）。
 *
 * 合成的直接能用；录制的**带上脱敏许可标记就能用**，不必再另开一道开关。没有许可标记的录制夹具不能用——需求
 * 把「把真实用户正文当默认夹具」直接算成失败。默认回放集里放哪些、录制的要不要进默认 CI，归测试与 CI 的指引
 * （见需求分册「回放夹具」）。
 */
export function assertFixtureUsable(fixture: Fixture): void {
  if (fixture.origin === "synthetic") {
    return;
  }
  if (fixture.consent === undefined) {
    throw createPrologueError(
      "FIXTURE_NOT_USABLE",
      `Fixture "${fixture.id}" is recorded traffic with no consent marker; it cannot be used.`,
    );
  }
}

function terminalEvent(events: readonly ModelEvent[]) {
  return events.find((event): event is Extract<ModelEvent, { type: TerminalClass }> => isTerminalEventType(event.type));
}

/** 把一串事件归到一类终态。没有终态事件就是**没跑完**，不是成功。 */
export function classifyTerminal(events: readonly ModelEvent[]): TerminalClass | undefined {
  return terminalEvent(events)?.type;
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
  const event = terminalEvent(events);
  const terminal = event?.type;
  const code = event?.type === "failed" ? event.error.code : undefined;
  const matched =
    terminal === fixture.expect && (fixture.expectCode === undefined || code === fixture.expectCode);
  return { fixtureId: fixture.id, terminal, code, matched };
}
