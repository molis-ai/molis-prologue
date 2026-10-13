import type { ExactRef } from "../../kernel/core/index.js";

/**
 * 工具跑完之后，**引擎主动**把几件模型该知道的事写成有界提醒。
 *
 * 不拥有：打包本身、压缩、钩子、通知 App。
 *
 * **它是确定性的**：条件成立就一定附上，不靠模型记得问。参考做法多是
 * 在系统提示里写一句「记得检查诊断」——那句话在第二十轮上早就被挤没了，
 * 而且它是一句请求，不是一条保证。
 */

/**
 * 来源闭集。**不在这几种里的东西不许塞进来。**
 *
 * 开成一个任意字符串的口子，下一步就是有人拿它往模型眼前塞话——而
 * 提醒是以引擎的身份出现的，看起来比工具输出可信。
 */
export type ReminderKind =
  /** 刚写完的东西上报出来的新诊断。 */
  | "diagnostic"
  /** 新发现**而且已启用**的 Skill。没启用的提了也用不了。 */
  | "skill"
  /** 后台命令或子任务走到终态。 */
  | "background"
  /** 被打断的工具占位：那一次没跑完。 */
  | "interrupted"
  /** 读到了的输入还没被说明（只附在一批工具的最后一条观察上，只写编号，不带正文）。 */
  | "unacknowledged-input";

export const REMINDER_KINDS: readonly ReminderKind[] = Object.freeze([
  "diagnostic",
  "skill",
  "background",
  "interrupted",
  "unacknowledged-input",
]);

export interface Reminder {
  readonly kind: ReminderKind;
  readonly text: string;
  /** 它引用的那件真实事件。**事件账里记的是这个**，不是提醒正文。 */
  readonly ref?: ExactRef<"resource"> | undefined;
}

export interface ReminderLimits {
  /** 一条最多多长。 */
  readonly maxCharsPerReminder: number;
  /** 全部加起来最多多长。 */
  readonly maxTotalChars: number;
  /** 最多几条。 */
  readonly maxCount: number;
}

export const DEFAULT_REMINDER_LIMITS: ReminderLimits = {
  maxCharsPerReminder: 500,
  maxTotalChars: 2_000,
  maxCount: 8,
};

/**
 * 拼出来的那一段。**空的时候是 `undefined`**，不是一个空字符串——
 * 后者会在观察后面留一截空白，看起来像内容没了。
 */
export interface ReminderBlock {
  readonly text: string;
  readonly used: readonly Reminder[];
  /** 有几条没放下。**说出来**，不当只有这么几条。 */
  readonly dropped: number;
  /** 有没有哪一条被截断了。 */
  readonly truncated: boolean;
}

function clip(text: string, max: number): { readonly text: string; readonly cut: boolean } {
  if (text.length <= max) {
    return { text, cut: false };
  }
  /*
   * **截断要标明。**
   *
   * 一段悄悄截短的诊断看起来和完整的一样，而模型会照着「就这两条」
   * 往下走——真正要紧的那条可能在被切掉的那一半里。
   */
  return { text: `${text.slice(0, max)}… [truncated]`, cut: true };
}

/**
 * 把提醒拼成一段。
 *
 * **有界在这里执行**：每条和总量都有上限，超了截断并标明，不是把整段
 * 输出搬过来。
 */
export function buildReminders(
  reminders: readonly Reminder[],
  limits: ReminderLimits = DEFAULT_REMINDER_LIMITS,
): ReminderBlock | undefined {
  const used: Reminder[] = [];
  const lines: string[] = [];
  let total = 0;
  let truncated = false;
  let dropped = 0;

  for (const one of reminders) {
    // **闭集之外的一律不要。** 这一条是这一册的门。
    if (!REMINDER_KINDS.includes(one.kind)) {
      dropped += 1;
      continue;
    }
    if (used.length >= limits.maxCount) {
      dropped += 1;
      continue;
    }
    const clipped = clip(one.text, limits.maxCharsPerReminder);
    const line = `[${one.kind}] ${clipped.text}`;
    if (total + line.length > limits.maxTotalChars) {
      /*
       * 总量到顶了。**剩下的整条不放**，不是把最后一条切一半——
       * 半条提醒读起来像一条完整的、只是内容很短的提醒。
       */
      dropped += 1;
      continue;
    }
    total += line.length;
    truncated = truncated || clipped.cut;
    lines.push(line);
    used.push(one);
  }

  if (lines.length === 0 && dropped === 0) {
    return undefined;
  }
  const tail = dropped > 0 ? [`[${dropped} more not shown]`] : [];
  return {
    text: ["<system-reminder>", ...lines, ...tail, "</system-reminder>"].join("\n"),
    used: Object.freeze(used),
    dropped,
    truncated,
  };
}

/** 这一轮的提醒从哪儿来。**装配根接上**——这一册不认识那几个主人。 */
export interface ReminderSources {
  /** 刚才那一次工具调用之后**新出现**的诊断。 */
  diagnostics?: () => readonly string[];
  /** 新发现**而且已启用**的 Skill 名字。 */
  skills?: () => readonly string[];
  /** 走到终态的后台命令或子任务。 */
  background?: () => readonly string[];
  /** 被打断的工具占位。 */
  interrupted?: () => readonly string[];
}

/**
 * 收一轮。
 *
 * **拼提醒失败不影响工具结果本身。** 每个来源单独兜住：一个来源抛了，
 * 少的是那一类提醒，而不是这一次工具观察——提醒是附加物，不是主体。
 */
export function collectReminders(sources: ReminderSources): readonly Reminder[] {
  const out: Reminder[] = [];
  const take = (kind: ReminderKind, from: (() => readonly string[]) | undefined): void => {
    if (from === undefined) {
      return;
    }
    try {
      for (const text of from()) {
        out.push({ kind, text });
      }
    } catch {
      /*
       * **吞在这里，而且只吞这一类。**
       *
       * 往上抛的话，一个坏掉的诊断源会把这次工具结果整个吃掉；不分
       * 来源地吞，则一个坏掉的源会连累另外三类。
       */
    }
  };
  take("diagnostic", sources.diagnostics);
  take("skill", sources.skills);
  take("background", sources.background);
  take("interrupted", sources.interrupted);
  return Object.freeze(out);
}

/**
 * 附在观察后面。
 *
 * **拼提醒本身失败不能让这次工具结果丢掉。** 所以这一句吞得彻底：
 * 出了任何事，回的都是原样那份观察。
 */
export function withReminders(
  observation: string,
  sources: ReminderSources,
  limits: ReminderLimits = DEFAULT_REMINDER_LIMITS,
): string {
  try {
    const block = buildReminders(collectReminders(sources), limits);
    return block === undefined ? observation : `${observation}\n${block.text}`;
  } catch {
    // 提醒是附加物，不是主体。
    return observation;
  }
}

/**
 * 把已经拼好的几条提醒附在观察后面（不经 `ReminderSources` 的每条观察各算一次那条路）。
 * 同样有界、同样吞掉失败：附不上，回的就是原样那份观察。
 */
export function withReminderTexts(
  observation: string,
  kind: ReminderKind,
  texts: readonly string[],
  limits: ReminderLimits = DEFAULT_REMINDER_LIMITS,
): string {
  try {
    const block = buildReminders(texts.map((text) => ({ kind, text })), limits);
    return block === undefined ? observation : `${observation}\n${block.text}`;
  } catch {
    return observation;
  }
}
